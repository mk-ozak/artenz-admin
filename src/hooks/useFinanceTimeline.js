import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { toISO } from '../utils/diaryWeeks'
import { coldItemsOf, paidDepositsOf, settlementOf, usesSettlement } from '../lib/settlement'
import { COLD_BLOCK } from '../lib/menuSummary'

// Výbery menu ako v MenuEditor (živý názov, kategória a cena z katalógu, variant)
const SEL_COLS =
  '*, menu_items(name, category_id, has_variants, variant_group_name, price), variant:menu_item_variants(name)'

// Všetky riadky dopytu po 1000 (Supabase vráti najviac 1000 naraz)
async function fetchAll(build) {
  const out = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build().range(from, from + 999)
    if (error) throw error
    out.push(...(data ?? []))
    if (!data || data.length < 1000) return out
  }
}

// Výbery studenej kuchyne pre akcie s tržbou z Vyúčtovania →
// { categories, selsOf(bookingId) }. Výber patrí studenej kuchyni podľa
// kategórie riadku alebo podľa položky katalógu (položka presunutá do
// studenej kuchyne); presnú príslušnosť určí coldItemsOf.
async function loadColdMenus(bookings) {
  const withMenu = bookings.filter(b => b.menu_created)
  if (!withMenu.length) return null
  const { data: categories, error } = await supabase.from('menu_categories').select('*')
  if (error) throw error
  const coldIds = (categories ?? []).filter(c => c.block === COLD_BLOCK).map(c => c.id)
  if (!coldIds.length) return { categories, selsOf: () => [] }
  const items = await fetchAll(() => supabase.from('menu_items').select('id').in('category_id', coldIds).order('id'))
  const orFilter = [
    `category_id.in.(${coldIds.join(',')})`,
    ...(items.length ? [`item_id.in.(${items.map(i => i.id).join(',')})`] : []),
  ].join(',')
  const dates = withMenu.map(b => b.date).sort()
  const sels = await fetchAll(() => supabase
    .from('booking_menu_items')
    .select(`${SEL_COLS}, bookings!inner(date)`)
    .or(orFilter)
    .gte('bookings.date', dates[0])
    .lte('bookings.date', dates[dates.length - 1])
    .order('id'))
  const byBooking = {}
  for (const sel of sels) (byBooking[sel.booking_id] ??= []).push(sel)
  return { categories, selsOf: id => byBooking[id] ?? [] }
}

// Farba podľa sály — zhodné s „Najbližšie akcie" a diárom
export const HALL_COLOR = {
  ARTENZ_PLUS: '#4cbfb3',
  ARTENZ:      '#d4a036',
  LUNA:        '#b55db8',
  CATERING:    '#7aaaca',
}

// Fixné poradie sál v grafe zľava doprava — odvodené z poradia kľúčov HALL_COLOR
const HALL_ORDER = Object.fromEntries(Object.keys(HALL_COLOR).map((k, i) => [k, i]))

const MONTHS_NOM = ['Január', 'Február', 'Marec', 'Apríl', 'Máj', 'Jún',
                    'Júl', 'August', 'September', 'Október', 'November', 'December']

// Očakávaná tržba akcie = suma Spolu z Vyúčtovania (settlementOf) pri akciách
// od SETTLEMENT_FROM a pri starších s upraveným Vyúčtovaním (usesSettlement);
// inak (staršie akcie, VO) očakávaní hostia × cena na osobu.
// Čistá tržba = tržba − zaplatené zálohy.
// Vracia budúce akcie (od dnešného dňa) zoskupené po dňoch a mesiacoch,
// s dennými a mesačnými súčtami a s maximom dňa (na škálovanie grafu).
export function useFinanceTimeline(mode = 'future') {
  const [months, setMonths]           = useState([])
  const [maxDayTotal, setMaxDay]      = useState(0)
  const [grandTotal, setGrandTotal]   = useState(0)
  const [grandDeposit, setGrandDep]   = useState(0)
  const [missingCount, setMissing]    = useState(0)
  const [loading, setLoading]         = useState(true)

  const load = useCallback(() => {
    const todayISO = toISO(new Date())
    // celý riadok — Vyúčtovanie potrebuje počty hostí, menu a settlement
    let query = supabase
      .from('bookings')
      .select('*')
      .is('deleted_at', null)
    // budúce (od dnes, vzostupne) alebo minulé (do včera, zostupne)
    query = mode === 'past'
      ? query.lt('date', todayISO)
             .order('date', { ascending: false })
             .order('main_time', { ascending: false, nullsFirst: false })
      : query.gte('date', todayISO)
             .order('date')
             .order('main_time', { ascending: true, nullsFirst: false })
    query
      .then(async ({ data, error }) => {
        if (error) console.error('[useFinanceTimeline] fetch error:', error.message)
        const rows = data ?? []

        // Studená kuchyňa pre akcie s tržbou z Vyúčtovania; pri chybe sa
        // tržba ráta bez nej (Financie sa aj tak zobrazia)
        let menus = null
        try {
          menus = await loadColdMenus(rows.filter(usesSettlement))
        } catch (e) {
          console.error('[useFinanceTimeline] cold kitchen fetch error:', e.message)
        }

        // Booking → udalosť s vypočítanou tržbou
        const events = rows.map(b => {
          const price   = Number(b.estimated_price) || 0
          const deposit = paidDepositsOf(b.deposit_payments)
          let guests  = Number(b.expected_guests) || 0
          let revenue = guests * price
          let extra   = 0                    // studená kuchyňa, réžia, položky (raut v kg)
          let kgLabel = null                 // „8 kg×12" pri raute len v kilách
          let missingPrice = price === 0
          let missingGuests = guests === 0
          if (usesSettlement(b)) {
            const cold = coldItemsOf({ booking: b, categories: menus?.categories, selections: menus?.selsOf(b.id) })
            const st   = settlementOf(b, cold)
            const base = st.guests.reduce((t, g) => t + g.sum, 0)
            // bez sumy za osoby (raut len v kilách) sa na bloku ukážu kilá × cena
            const kgSum = st.kg?.sum ?? 0
            if (base === 0 && kgSum !== 0) kgLabel = `${String(st.kg.count).replace('.', ',')} kg×${String(st.kg.unitPrice).replace('.', ',')}`
            revenue       = st.total
            extra         = Math.round((st.total - base - (kgLabel ? kgSum : 0)) * 100) / 100
            // hostia na bloku: koľko osôb za plnú cenu vychádza z Vyúčtovania
            // (deti × 0,7, celé číslo ako Očakávaných hostí; prepísané počty
            // platia), bez ceny súčet osôb
            guests = price > 0 ? Math.round(base / price) : st.guests.reduce((t, g) => t + g.count, 0)
            missingPrice  = st.missingPrice
            missingGuests = st.guests.every(g => !g.count)
          }
          return {
            id: b.id,
            date: b.date,
            hall: b.hall,
            color: HALL_COLOR[b.hall] ?? '#4cbfb3',
            guests,
            price,
            extra,
            kgLabel,
            revenue,
            deposit,
            net: revenue - deposit,          // čistá tržba (po odrátaní zálohy)
            // niečo nevyplnené → tržba je nula (pri Vyúčtovaní aj chýbajúca cena)
            missing:       revenue === 0 || (usesSettlement(b) && missingPrice),
            missingGuests,
            missingPrice,
          }
        })

        // Zoskupenie po dňoch (Map zachová poradie z dopytu = podľa dátumu a času)
        const byDay = new Map()
        for (const ev of events) {
          if (!byDay.has(ev.date)) byDay.set(ev.date, [])
          byDay.get(ev.date).push(ev)
        }
        const days = [...byDay.entries()].map(([date, evs]) => {
          const total   = evs.reduce((s, e) => s + e.revenue, 0)
          const deposit = evs.reduce((s, e) => s + e.deposit, 0)
          return {
            date,
            // fixné poradie sál (plus → artenz → luna → catering),
            // nulové (červené) vždy na koniec riadka
            events: [...evs].sort((a, b) =>
              a.missing !== b.missing
                ? (a.missing ? 1 : -1)
                : (HALL_ORDER[a.hall] ?? 99) - (HALL_ORDER[b.hall] ?? 99)
            ),
            total,
            deposit,
            net: total - deposit,
          }
        })

        // Zoskupenie po mesiacoch — len mesiace, ktoré majú akcie
        const byMonth = new Map()
        for (const d of days) {
          const key = d.date.slice(0, 7)   // YYYY-MM
          if (!byMonth.has(key)) byMonth.set(key, [])
          byMonth.get(key).push(d)
        }
        const monthList = [...byMonth.entries()].map(([key, ds]) => {
          const m = Number(key.slice(5, 7)) - 1
          const total   = ds.reduce((s, d) => s + d.total, 0)
          const deposit = ds.reduce((s, d) => s + d.deposit, 0)
          return {
            key,
            label: `${MONTHS_NOM[m]} ${key.slice(0, 4)}`,
            days: ds,
            total,
            deposit,
            net: total - deposit,
          }
        })

        setMonths(monthList)
        setMaxDay(days.reduce((mx, d) => Math.max(mx, d.total), 0))
        setGrandTotal(days.reduce((s, d) => s + d.total, 0))
        setGrandDep(days.reduce((s, d) => s + d.deposit, 0))
        setMissing(events.filter(e => e.missing).length)
        setLoading(false)
      })
  }, [mode])

  useEffect(() => { load() }, [load])

  return { months, maxDayTotal, grandTotal, grandDeposit, missingCount, loading, reload: load }
}
