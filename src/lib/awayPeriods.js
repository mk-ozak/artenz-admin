// Obdobia „sme preč" — dni, keď nie sme k dispozícii. V diári sa podfarbia
// bledomodrou (len dnešok a budúcnosť, minulé dni ostávajú šedé), na zadávanie
// rezervácií nemajú žiadny vplyv.
// Uložené v tabuľke app_settings pod kľúčom AWAY_KEY ako jsonb
// [{ from: 'RRRR-MM-DD', to: 'RRRR-MM-DD' }] (oba dni vrátane).
export const AWAY_KEY = 'away_periods'

// Hodnota z DB → platné obdobia zoradené podľa začiatku
export function normalizeAwayPeriods(value) {
  if (!Array.isArray(value)) return []
  return value
    .filter(p => p && typeof p.from === 'string' && typeof p.to === 'string' && p.from <= p.to)
    .map(p => ({ from: p.from, to: p.to }))
    .sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to))
}

// Patrí deň (ISO 'RRRR-MM-DD') do niektorého obdobia?
export function isAwayDay(periods, iso) {
  return periods.some(p => p.from <= iso && iso <= p.to)
}
