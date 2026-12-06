import { toISO } from '../utils/diaryWeeks'

// Fázy rezervácie podľa dátumu akcie (lokálny dátum, nie UTC):
//   plan — viac ako DETAIL_FROM_DAYS dní pred akciou (stačí modál)
//   prep — DETAIL_FROM_DAYS dní a menej pred akciou (práca na menu v detaile)
//   day  — deň akcie
//   past — po akcii
// Podľa fázy sa otvára klik na rezerváciu (modál / detail) a predvolene
// rozbaľujú bloky detailu rezervácie.
export const DETAIL_FROM_DAYS = 14

// 'RRRR-MM-DD' → poradové číslo dňa (Date.UTC — bez posunu letného času)
function dayNo(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86400000
}

// Počet dní do akcie: 0 = dnes, záporné = po akcii
export function daysUntil(dateISO) {
  return dayNo(dateISO) - dayNo(toISO(new Date()))
}

export function bookingPhase(dateISO) {
  const d = daysUntil(dateISO)
  if (d < 0) return 'past'
  if (d === 0) return 'day'
  return d <= DETAIL_FROM_DAYS ? 'prep' : 'plan'
}

// Klik na rezerváciu vedie rovno do detailu (inak modál)
export const opensInDetail = dateISO => !!dateISO && bookingPhase(dateISO) !== 'plan'

// „dnes", „zajtra", „o 3 dni", „o 9 dní", „včera", „pred 5 dňami"
export function daysLabel(dateISO) {
  const d = daysUntil(dateISO)
  if (d === 0) return 'dnes'
  if (d === 1) return 'zajtra'
  if (d === -1) return 'včera'
  if (d > 0) return `o ${d} ${d <= 4 ? 'dni' : 'dní'}`
  return `pred ${-d} dňami`
}
