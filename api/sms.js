import { createClient } from '@supabase/supabase-js'
import { requireRole } from './_auth.js'

// Odoslanie SMS zákazníkovi cez bránu BulkGate (Simple API, transakčná SMS).
// Odosielateľ = overené firemné číslo (typ gOwn, BULKGATE_SENDER) — zákazník
// vidí známe číslo a odpovede chodia na firemný mobil; bez BULKGATE_SENDER
// ide SMS zo systémového čísla brány. Len admin (SMS sa platia).
// Odoslaná SMS sa zapíše do activity_logs (História rezervácie + Logy) cez
// service role; entity 'sms' → VO odberateľ ju nevidí (politika logs_select_vo
// púšťa len entity 'booking').
//   POST { phone, text, bookingId?, customerName?, kind } → { ok, parts } | { error }
// Env: BULKGATE_APP_ID, BULKGATE_APP_TOKEN, BULKGATE_SENDER (firemné číslo).

const BULKGATE_URL = 'https://portal.bulkgate.com/api/1.0/simple/transactional'
const SMS_MAX      = 268   // BulkGate: najdlhšia SMS s diakritikou (Unicode)

// Rovnaký výpočet ako src/lib/sms.js: Unicode 1 časť = 70 znakov, dlhšia po 67
const smsParts = text => {
  const n = [...text].length
  return n <= 70 ? 1 : Math.ceil(n / 67)
}

// Číslo v medzinárodnom tvare bez „+": 0905… / +421905… / 00421905… → 421905…
// (slovenské číslo bez nuly „905…" tiež). Zahraničné s predvoľbou ostanú.
function internationalNumber(value) {
  let d = String(value ?? '').trim()
  const plus = d.startsWith('+')
  d = d.replace(/\D/g, '')
  if (!d) return ''
  if (plus) return d
  if (d.startsWith('00')) return d.slice(2)
  if (d.startsWith('0')) return '421' + d.slice(1)
  if (d.length === 9 && d.startsWith('9')) return '421' + d
  return d
}

// Firemné číslo pre gOwn v tvare z dokumentácie BulkGate („421 905 123 456")
function ownSender(value) {
  const d = internationalNumber(value)
  if (!d) return ''
  return [d.slice(0, 3), ...(d.slice(3).match(/.{1,3}/g) ?? [])].join(' ')
}

// Chyby brány (pole `type`) → text pre používateľa
const ERRORS = {
  invalid_phone_number: 'Neplatné telefónne číslo zákazníka.',
  invalid_sender:       'Firemné číslo nie je v BulkGate overené (Nastavenia → Moje čísla).',
  unknown_identity:     'SMS brána odmietla prihlásenie — skontroluj kľúče BulkGate vo Verceli.',
  duplicity_message:    'Rovnaká SMS na toto číslo odišla pred chvíľou — druhýkrát sa neposiela.',
  blacklisted_number:   'Číslo je v BulkGate na čiernej listine.',
  banned:               'Účet BulkGate je zablokovaný.',
  empty_message:        'Text SMS je prázdny.',
  disabled_country:     'Do krajiny tohto čísla je posielanie v BulkGate vypnuté.',
  an_hourly_transaction_messages_quota_has_been_exhausted:
    'Vyčerpaný hodinový limit SMS nového účtu BulkGate — skús neskôr.',
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  const user = await requireRole(req, res, ['admin'])
  if (!user) return

  const appId = process.env.BULKGATE_APP_ID
  const token = process.env.BULKGATE_APP_TOKEN
  if (!appId || !token) {
    return res.status(500).json({ error: 'SMS brána nie je nastavená (chýbajú kľúče BulkGate vo Verceli).' })
  }

  const { phone, text, bookingId = null, customerName = '', kind = 'other' } = req.body ?? {}
  const number = internationalNumber(phone)
  const body   = String(text ?? '').trim()
  if (!number) return res.status(400).json({ error: 'Chýba telefónne číslo zákazníka.' })
  if (!body)   return res.status(400).json({ error: 'Text SMS je prázdny.' })
  if ([...body].length > SMS_MAX) {
    return res.status(400).json({ error: `SMS je dlhšia ako ${SMS_MAX} znakov — skráť ju.` })
  }

  const sender = ownSender(process.env.BULKGATE_SENDER)
  let data
  try {
    const r = await fetch(BULKGATE_URL, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        application_id:    appId,
        application_token: token,
        number,
        text:             body,
        unicode:          true,
        duplicates_check: 'on',   // dvojklik nepošle tú istú SMS dvakrát
        ...(sender
          ? { sender_id: 'gOwn', sender_id_value: sender }
          : { sender_id: 'gSystem' }),
      }),
    })
    data = await r.json().catch(() => null)
  } catch (e) {
    return res.status(502).json({ error: `SMS brána nie je dostupná: ${e.message}` })
  }

  if (!data?.data) {
    console.error('[sms] BulkGate error', data)
    const error = ERRORS[data?.type]
      ?? `SMS sa neodoslala: ${data?.error ?? 'neznáma chyba brány'} (skontroluj aj kredit v BulkGate).`
    return res.status(400).json({ error })
  }

  const parts = smsParts(body)

  // Záznam do logov — SMS už odišla, chyba zápisu odoslanie nezruší
  let logged = false
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      const sb = createClient(
        process.env.SUPABASE_URL,
        process.env.SUPABASE_SERVICE_ROLE_KEY,
        { auth: { persistSession: false, autoRefreshToken: false } },
      )
      const { error } = await sb.from('activity_logs').insert({
        user_id:    user.id,
        user_email: user.email,
        action:     'sms_send',
        entity:     'sms',
        details: {
          booking_id:    bookingId || null,
          customer_name: customerName || null,
          phone:         number,
          text:          body,
          parts,
          kind,
          sender:        sender ? 'own' : 'system',
          sms_id:        data.data.sms_id ?? null,
        },
      })
      if (error) throw error
      logged = true
    } catch (e) {
      console.error('[sms] log failed', e.message)
    }
  }

  return res.status(200).json({ ok: true, parts, logged })
}
