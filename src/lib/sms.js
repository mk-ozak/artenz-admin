import { apiFetch } from './apiFetch'
import { formatDateSkYear } from '../utils/format'
import { PAYEE_IBAN, PAYEE_NAME, variableSymbolOf } from './payment'
import { eurText, paidPaymentsOf, settlementLines } from './settlement'

// SMS pre zákazníkov — texty, počítadlo častí a odoslanie cez bránu
// (api/sms.js → BulkGate, z firemného čísla). Texty navrhol user — meniť
// len na jeho pokyn. Odosiela sa vždy cez okno SmsDialog (kontrola a úprava).

// Platobné údaje — IBAN bez medzier (ľahšie kopírovanie do bankovej appky)
const PAYMENT_ACCOUNT = `${PAYEE_NAME}, IBAN ${PAYEE_IBAN}`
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
  const vs = variableSymbolOf(dateISO)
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

// Vyúčtovanie akcie — rozpis po riadkoch (settlementLines), súčet, zálohy
// a doplatok s platobnými údajmi (hotovosť alebo prevod). Býva dlhšie ako
// jedna SMS brány → pri odoslaní sa delí na viac správ (splitSms).
//   st = settlementOf(booking, cold)
export function settlementSmsText({ typeLabel, dateISO, hallLabel, st }) {
  const rows = settlementLines(st).map(l =>
    l.detail ? `${l.label} ${l.detail} = ${eurText(l.sum)}` : `${l.label} ${eurText(l.sum)}`)
  const paid = paidPaymentsOf(st.payments)
  const rem  = st.remaining
  const end  = rem > 0
    ? `Zostáva doplatiť ${eurText(rem)} — v hotovosti alebo prevodom: ${PAYMENT_ACCOUNT}, VS ${variableSymbolOf(dateISO)}.`
    : rem < 0 ? `Preplatok ${eurText(-rem)} Vám vrátime.` : 'Všetko je uhradené.'
  return [
    `Dobrý deň, posielame vyúčtovanie akcie v ${hallLabel || 'Artenz'} (${typeLabel}, ${numericDate(dateISO)}):`,
    ...rows,
    `Spolu ${eurText(st.total)}`,
    ...(paid.length ? [`${paid.length > 1 ? 'Zaplatené zálohy' : 'Zaplatená záloha'} −${eurText(st.paid)}`] : []),
    `${end} Ďakujeme. ${AUTO_NOTE}`,
  ].join('\n')
}

// Dlhý text → správy po najviac SMS_MAX znakov, delené na koncoch riadkov
// (riadok dlhší ako správa po slovách), každá s poradím „(1/2) ".
// Krátky text ostane jedna správa bez poradia.
export function splitSms(text, max = SMS_MAX) {
  const len = s => [...s].length
  if (len(text) <= max) return [text]
  for (let n = 2; n < 100; n++) {
    const room   = max - len(`(${n}/${n}) `)
    const chunks = packLines(text.split('\n'), room, len)
    if (chunks.length <= n) return chunks.map((c, i) => `(${i + 1}/${chunks.length}) ${c}`)
  }
  return [text]
}

// Riadky do kúskov po najviac room znakov (riadky spája „\n")
function packLines(lines, room, len) {
  const pieces = lines.flatMap(l => (len(l) <= room ? [l] : splitWords(l, room, len)))
  const chunks = []
  let cur = null
  for (const p of pieces) {
    if (cur != null && len(cur) + 1 + len(p) <= room) cur += `\n${p}`
    else { if (cur != null) chunks.push(cur); cur = p }
  }
  if (cur != null) chunks.push(cur)
  return chunks
}

// Príliš dlhý riadok → kúsky po slovách (slovo dlhšie ako room sa seká)
function splitWords(line, room, len) {
  const out = []
  let cur = ''
  for (const word of line.split(' ')) {
    const next = cur ? `${cur} ${word}` : word
    if (len(next) <= room) { cur = next; continue }
    if (cur) out.push(cur)
    cur = word
    while (len(cur) > room) { out.push([...cur].slice(0, room).join('')); cur = [...cur].slice(room).join('') }
  }
  if (cur) out.push(cur)
  return out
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
