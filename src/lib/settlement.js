// Vyúčtovanie — kľúč/label v rovnakom štýle ako stav rezervácie.
// Uložená hodnota = kľúč (settlement_document / settlement_method).

import {
  COLD_BLOCK, detailsFromRow, drinksOnOf, hiddenBlocksOf, menuGuestsMode, menuSummaryConfig,
} from './menuSummary'
import { buildMenuSections } from './menuCalc'
import { selLabel, selListPrice } from './menuVariants'

export const SETTLEMENT_DOCUMENTS = [
  { value: 'kasa',    label: 'Kasa' },
  { value: 'faktura', label: 'Faktúra' },
  { value: 'dohoda',  label: 'Dohoda' },
]

export const SETTLEMENT_METHODS = [
  { value: 'cash',   label: 'Cash' },
  { value: 'prevod', label: 'Prevod' },
]

export const SETTLEMENT_DOCUMENT_LABEL =
  Object.fromEntries(SETTLEMENT_DOCUMENTS.map(o => [o.value, o.label]))
export const SETTLEMENT_METHOD_LABEL =
  Object.fromEntries(SETTLEMENT_METHODS.map(o => [o.value, o.label]))

// ── Výpočet vyúčtovania akcie (blok „Vyúčtovanie" v detaile) ──────────────
// Jediné miesto výpočtu — obrazovka, SMS/PNG/A4 aj Financie berú sumy odtiaľto.

// Financie berú tržbu zo Vyúčtovania (Spolu) pri akciách od dňa, keď
// Vyúčtovanie pribudlo, a pri starších, kde sa v ňom niečo zadalo. Staršie
// akcie majú tržbu doladenú ručne cez Očakávaných hostí × Cenu na osobu
// a ostávajú tak; VO objednávky Vyúčtovanie nemajú (user 10. 12. 2026).
export const SETTLEMENT_FROM = '2026-12-05'

export function usesSettlement(booking) {
  if (!booking || booking.is_vo) return false
  const s = booking.settlement
  const edited = !!s && typeof s === 'object' && Object.keys(s).length > 0
  return edited || (booking.date ?? '') >= SETTLEMENT_FROM
}

// Dieťa s jedlom platí 0,7 ceny dospelého — rovnaké číslo ako v triggeri
// Očakávaných hostí (bookings_zz_expected_guests, migrácia
// 20261114000001_expected_guests_from_menu); menia sa spolu
export const KIDS_PRICE_FACTOR = 0.7

// Na centy (aby 0,1 + 0,2 nevyšlo 0,30000000000000004)
const round2 = v => Math.round(v * 100) / 100

// Suma € na zobrazenie: celé bez desatinných miest, inak na 2 („17,50 €")
const nf = new Intl.NumberFormat('sk-SK', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
const nfCents = new Intl.NumberFormat('sk-SK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const eurText = v => `${Number.isInteger(round2(v)) ? nf.format(round2(v)) : nfCents.format(v)} €`

// Zaplatené zálohy — len platby, ktoré majú dátum aj kladnú sumu
export function paidPaymentsOf(payments) {
  return (Array.isArray(payments) ? payments : [])
    .filter(p => p && p.date && Number(p.amount) > 0)
}

// Suma zaplatených záloh
export function paidDepositsOf(payments) {
  return paidPaymentsOf(payments).reduce((s, p) => s + Number(p.amount), 0)
}

// Položky studenej kuchyne z menu akcie → vstup `cold` pre settlementOf.
// Rovnaké sekcie ako kalkulácia (zamrazené menu minulej akcie aj skryté
// bloky rieši buildMenuSections). selections stačia výbery studenej kuchyne.
export function coldItemsOf({ booking, categories, selections }) {
  if (!booking?.menu_created || !categories || !selections) return []
  const mainOn = booking.main_enabled !== false
  const rautOn = booking.raut_enabled !== false
  const { sections } = buildMenuSections({
    categories,
    selections,
    summary:      menuSummaryConfig(detailsFromRow(booking), { mainOn, rautOn }),
    hiddenBlocks: hiddenBlocksOf({ mainOn, rautOn, drinksOn: drinksOnOf(booking) }),
  })
  const sec = sections.find(x => x.block === COLD_BLOCK)
  return (sec?.items ?? []).map(({ sel, cat }) => ({
    id:        sel.id,
    label:     selLabel(sel),
    qty:       Number(sel.quantity) || 0,
    unit:      cat.qty_unit || 'ks',
    listPrice: selListPrice(sel),
  }))
}

// Riadky hostí: kľúč v settlement.counts, názov, počet z menu (riadok bookings)
// a podiel jednotkovej ceny (1 plná, 0,7 deti). Špeciály sú
// zarátané v dospelých. optional = riadok sa ukáže, len keď má počet.
const GUEST_ROWS = [
  { key: 'adults',       label: 'Dospelí',           factor: 1,
    fromMenu: b => (Number(b.guests_adults) || 0) + (Number(b.guests_specials) || 0) },
  // Len raut: osoby navyše/menej (pri cateringu sa sem často píše celý počet
  // osôb) — Očakávaných hostí ich ráta tiež, preto platia plnú cenu
  { key: 'rautExtra',    label: 'Raut navyše/menej', factor: 1, optional: true,
    fromMenu: b => (menuGuestsMode(b) === 'raut' ? Number(b.raut_extra) || 0 : 0) },
  { key: 'kidsMeal',     label: 'Deti s jedlom',     factor: KIDS_PRICE_FACTOR,
    fromMenu: b => Number(b.guests_kids_meal) || 0 },
  // Dospelí bez jedla sa do vyúčtovania nedávajú (user 5. 12. 2026); Deti bez
  // jedla len ako informačný riadok × 0 € (kidsNoMeal, user 6. 12. 2026)
]

// Raut zadaný v kilách (s hlavným jedlom aj bez neho): popri riadkoch na
// osobu vlastný riadok kilá × cena za kg. Kilá z menu (raut_kg), prepis
// v settlement.counts.kg; cena za kg len vo Vyúčtovaní (settlement.kgPrice),
// prázdna = 0 € (user 14. 12. 2026)
const rautKgOn = b => !!b?.menu_created && b.raut_enabled !== false && !!b.raut_by_kg

// Počet hostí, s ktorým počíta menu (pred prepisom vo vyúčtovaní).
// Bez vytvoreného menu: dospelí = Očakávaných hostí (zadané ručne), ostatní 0.
function menuCountOf(row, booking) {
  if (!booking.menu_created) return row.key === 'adults' ? (Number(booking.expected_guests) || 0) : 0
  return row.fromMenu(booking)
}

// Vyúčtovanie akcie.
//   booking — riadok bookings (počty hostí, estimated_price, zálohy, settlement)
//   cold    — položky studenej kuchyne z menu: [{ id, label, qty, unit, listPrice }]
//             (listPrice = cena z cenníka, viď selListPrice v lib/menuVariants)
// Vracia riadky na zobrazenie a súčty:
//   price      jednotková cena (Cena na osobu), null = nezadaná
//   guests     [{ key, label, factor, menuCount, count, overridden, unitPrice, sum }]
//   kg         raut v kg { key 'kg', menuCount, count, overridden, unitPrice (cena
//              za kg, null = nezadaná), sum } alebo null (raut nie je v kilách)
//   kgOnly     len raut v kg (bez hlavného jedla) — stačí cena na osobu ALEBO za kg
//   cold       [{ id, label, qty, unit, listPrice, overridden, unitPrice, sum }]
//              (unitPrice null = cena nie je ani v cenníku, ani prepísaná)
//   kidsNoMeal deti bez jedla z menu — len na zobrazenie (× 0 €), pri raute v kg 0
//   overhead   réžia € (null = nezadaná)
//   extras     ďalšie položky [{ label, qty, price, sum }] (mínusová cena = zľava)
//   total, payments, paid, remaining (záporné = preplatok), missingPrice,
//   missingColdPrice (položka studenej kuchyne bez ceny)
export function settlementOf(booking, cold = []) {
  const s      = booking?.settlement && typeof booking.settlement === 'object' ? booking.settlement : {}
  const counts = s.counts ?? {}
  const price  = booking?.estimated_price != null && booking.estimated_price !== ''
    ? Number(booking.estimated_price) : null
  const p      = price ?? 0
  const kgOnly = menuGuestsMode(booking) === 'kg'

  const guests = GUEST_ROWS
    .map(row => {
      const menuCount  = menuCountOf(row, booking)
      const override   = counts[row.key]
      const overridden = override != null && override !== '' && Number(override) !== menuCount
      const count      = overridden ? Number(override) : menuCount
      const unitPrice  = round2(p * row.factor)
      return { key: row.key, label: row.label, factor: row.factor, menuCount, count, overridden,
               unitPrice, sum: round2(count * unitPrice), optional: !!row.optional }
    })
    .filter(g => !g.optional || g.count !== 0 || g.menuCount !== 0)

  // Cena studenej kuchyne: z cenníka (listPrice), prepis pre túto akciu
  // v settlement.cold (rovnaký ako cenník = bez prepisu)
  const coldPrices = s.cold ?? {}
  const coldRows = cold.map(c => {
    const raw        = coldPrices[c.id]
    const listPrice  = c.listPrice != null ? Number(c.listPrice) : null
    const overridden = raw != null && raw !== '' && Number(raw) !== listPrice
    const unitPrice  = overridden ? Number(raw) : listPrice
    return { ...c, listPrice, overridden, unitPrice,
             sum: round2((Number(c.qty) || 0) * (unitPrice ?? 0)) }
  })

  let kg = null
  if (rautKgOn(booking)) {
    const menuCount  = Number(booking.raut_kg) || 0
    const override   = counts.kg
    const overridden = override != null && override !== '' && Number(override) !== menuCount
    const count      = overridden ? Number(override) : menuCount
    const unitPrice  = s.kgPrice != null && s.kgPrice !== '' ? Number(s.kgPrice) : null
    kg = { key: 'kg', label: 'Raut v kg', menuCount, count, overridden, unitPrice,
           sum: round2(count * (unitPrice ?? 0)) }
  }

  const kidsNoMeal = !booking?.menu_created ? 0 : Number(booking.guests_kids_no_meal) || 0

  const overhead = s.overhead != null && s.overhead !== '' ? Number(s.overhead) : null
  const extras   = extrasOf(s)

  const total = round2(
    guests.reduce((t, g) => t + g.sum, 0)
    + (kg?.sum ?? 0)
    + coldRows.reduce((t, c) => t + c.sum, 0)
    + (overhead ?? 0)
    + extras.reduce((t, e) => t + e.sum, 0)
  )
  const payments = Array.isArray(booking?.deposit_payments) ? booking.deposit_payments : []
  const paid     = paidDepositsOf(payments)

  return {
    price, guests, kg, kgOnly, kidsNoMeal, cold: coldRows, overhead, extras,
    total, payments, paid,
    remaining: round2(total - paid),
    // len raut v kg: stačí jedna z cien; inak treba cenu na osobu
    missingPrice: kgOnly ? !(price > 0) && !(kg?.unitPrice > 0) : !(price > 0),
    missingColdPrice: coldRows.some(c => c.unitPrice == null),
  }
}

// Ďalšie položky (settlement.extras): množstvo × jednotková cena. Staršie
// položky mali len sumu { label, amount } → 1 × amount.
export function extrasOf(settlement) {
  const list = Array.isArray(settlement?.extras) ? settlement.extras : []
  return list
    .map(e => {
      const qty   = e?.qty != null && e.qty !== '' ? Number(e.qty) : 1
      const price = Number(e?.price ?? e?.amount)
      return { label: String(e?.label ?? '').trim(), qty, price, sum: round2(qty * price) }
    })
    .filter(e => e.label !== '' && Number.isFinite(e.qty) && Number.isFinite(e.price))
}

// Počet do textu: 2.5 → „2,5"
const qtyText = v => String(v).replace('.', ',')

// Riadky vyúčtovania pre zákazníka (SMS, PNG, tlač A4) z výsledku settlementOf:
// len riadky s počtom alebo sumou → [{ label, detail, sum, minor }]
//   detail „45 × 25 €" / „30 ks × 1,20 €", pri réžii prázdny
//   minor  vedľajší riadok menším písmom (Deti bez jedla × 0 €)
// Riadky bez ceny (raut v kg bez ceny za kg, osoby bez ceny pri raute len
// v kilách) sa zákazníkovi nevypíšu.
export function settlementLines(st) {
  const lines = []
  for (const g of st.guests) {
    if (g.count && g.unitPrice) {
      lines.push({ label: g.label, detail: `${qtyText(g.count)} × ${eurText(g.unitPrice)}`, sum: g.sum })
    }
    if (g.key === 'kidsMeal' && st.kidsNoMeal) {
      lines.push({ label: 'Deti bez jedla', detail: `${qtyText(st.kidsNoMeal)} × 0 €`, sum: 0, minor: true })
    }
  }
  if (st.kg?.count && st.kg.unitPrice > 0) {
    lines.push({ label: 'Raut', detail: `${qtyText(st.kg.count)} kg × ${eurText(st.kg.unitPrice)}`, sum: st.kg.sum })
  }
  for (const c of st.cold) {
    if (!c.qty) continue
    lines.push({ label: c.label, detail: `${qtyText(c.qty)} ${c.unit} × ${eurText(c.unitPrice ?? 0)}`, sum: c.sum })
  }
  if (st.overhead) lines.push({ label: 'Réžia', detail: '', sum: st.overhead })
  for (const e of st.extras) {
    lines.push({ label: e.label, detail: `${qtyText(e.qty)} × ${eurText(e.price)}`, sum: e.sum })
  }
  return lines
}
