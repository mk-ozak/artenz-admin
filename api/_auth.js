// Kontrola prihlásenia pre /api — bez nej by funkcie mohol volať ktokoľvek
// z internetu (kalendár, Gemini). Appka posiela token prihláseného
// používateľa (Authorization: Bearer …, src/lib/apiFetch.js); overí ho
// Supabase Auth a rolu prečíta z profiles s tokenom používateľa (RLS mu
// dovolí čítať vlastný profil — service role kľúč tu netreba).
// Súbor s „_" na začiatku Vercel nezverejní ako samostatnú funkciu.

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY

// Pustí volanie len prihlásenému používateľovi s jednou z rolí `roles` a vráti
// ho ({ id, email } — napr. pre zápis do logov). Inak sám odpovie
// 401 / 403 / 500 a vráti false — handler potom len skončí:
//   if (!(await requireRole(req, res, ['admin']))) return
export async function requireRole(req, res, roles) {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    res.status(500).json({ error: 'Kontrola prihlásenia nie je nastavená' })
    return false
  }
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '').trim()
  if (!token) {
    res.status(401).json({ error: 'Nie ste prihlásený — prihláste sa znova.' })
    return false
  }

  const headers = { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` }
  try {
    const u = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers })
    const user = u.ok ? await u.json() : null
    if (!user?.id) {
      res.status(401).json({ error: 'Prihlásenie vypršalo — prihláste sa znova.' })
      return false
    }
    const p = await fetch(
      `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(user.id)}&select=role`,
      { headers },
    )
    const rows = p.ok ? await p.json() : []
    if (!roles.includes(rows?.[0]?.role)) {
      res.status(403).json({ error: 'Na túto akciu nemáte oprávnenie.' })
      return false
    }
    return { id: user.id, email: user.email ?? null }
  } catch (e) {
    res.status(500).json({ error: `Kontrola prihlásenia zlyhala: ${e.message}` })
    return false
  }
}
