import { supabase } from './supabase'

// fetch na naše /api s tokenom prihláseného používateľa (Authorization: Bearer …).
// Funkcie na Verceli bez neho odpovedia 401 (api/_auth.js, api/generate-pdf.py).
// Volať z akcie používateľa, nie z callbacku onAuthStateChange (zámok auth, viď store/auth).
export async function apiFetch(url, options = {}) {
  const { data: { session } } = await supabase.auth.getSession()
  const headers = { ...(options.headers ?? {}) }
  if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`
  return fetch(url, { ...options, headers })
}
