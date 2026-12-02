import { apiFetch } from './apiFetch'
import { formatDateSkYear } from '../utils/format'

// SMS pre zákazníkov — texty, počítadlo častí a odoslanie cez bránu
// (api/sms.js → BulkGate, z firemného čísla). Texty navrhol user — meniť
// len na jeho pokyn. Odosiela sa vždy cez okno SmsDialog (kontrola a úprava).

// Platobné údaje — IBAN bez medzier (ľahšie kopírovanie do bankovej appky)
const PAYMENT_ACCOUNT = 'MARTENZ, s.r.o., IBAN SK0909000000005144434708'
const AUTO_NOTE       = '[Toto je automatická správa.]'

// Najdlhšia SMS s diakritikou, ktorú brána pošle (BulkGate, Unicode)
export const SMS_MAX = 268

// Dátum číselne bez medzier: 2027-06-12 → „12.6.2027" (kratšia SMS)
function numericDate(dateISO) {
  const [y, m, d] = (dateISO ?? '').split('-')
  return y && m && d ? `${Number(d)}.${Number(m)}.${y}` : ''
}

// Výzva na zálohu — skrátená, aby sa vždy zmestila do 3 SMS (najdlhšia 187
// znakov z 201); variabilný symbol = dátum akcie ako RRRRMMDD
export function paymentSmsText({ typeLabel, dateISO, amount, hallLabel }) {
  const vs = (dateISO ?? '').replaceAll('-', '')
  return (
    `Dobrý deň, k rezervácii v ${hallLabel || 'Artenz'} (${typeLabel}, ${numericDate(dateISO)}) ` +
    `prosíme o zálohu ${amount} €. ${PAYMENT_ACCOUNT}, VS ${vs}. Ďakujeme. ${AUTO_NOTE}`
  )
}

// Potvrdenie rezervácie; „prijali sme zálohu" len pri zapísanej zaplatenej zálohe
export function confirmSmsText({ typeLabel, dateISO, hallLabel, paid }) {
  const what = paid ? 'prijali sme zálohu a potvrdzujeme' : 'potvrdzujeme'
  return `Dobrý deň, ${what} rezerváciu v ${hallLabel || 'Artenz'} (${typeLabel}, ${formatDateSkYear(dateISO)}). ${AUTO_NOTE}`
}

// Kontaktná SMS — len začiatok, zvyšok sa dopíše (preto medzera na konci)
export function contactSmsText({ hallLabel, typeLabel, dateISO }) {
  return `Dobrý deň, kontaktujeme Vás ohľadom Vašej rezervácie v ${hallLabel} (${typeLabel}, ${formatDateSkYear(dateISO)}). `
}

export const cleanPhone = phone => (phone ?? '').replace(/\s+/g, '')

// SMS appka mobilu s predvyplneným textom (?body= funguje na Androide aj novšom iOS)
export function smsHref(phone, text) {
  return `sms:${cleanPhone(phone)}?body=${encodeURIComponent(text ?? '')}`
}

// Počet častí SMS s diakritikou (Unicode): jedna časť 70 znakov, dlhšia po 67
export function smsParts(text) {
  const n = [...(text ?? '')].length
  return n <= 70 ? 1 : Math.ceil(n / 67)
}

// „otvoriť v mobile" má zmysel len na mobile so SIM (firemný Samsung)
export const isAndroid = () =>
  typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)

// Odoslanie cez bránu → { parts, logged }; pri chybe vyhodí Error s textom pre používateľa
export async function sendSms({ phone, text, bookingId = null, customerName = '', kind = 'other' }) {
  let res
  try {
    res = await apiFetch('/api/sms', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ phone, text, bookingId, customerName, kind }),
    })
  } catch {
    throw new Error('SMS sa neodoslala — skontroluj pripojenie na internet.')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error ?? `SMS sa neodoslala (chyba ${res.status}).`)
  }
  return data
}
