import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

// Maps DB hall values (ARTENZ_PLUS) to stat keys (ap)
const HALL_KEY = {
  ARTENZ_PLUS: 'ap',
  ARTENZ:      'a',
  LUNA:        'luna',
  CATERING:    'cat',
}

export function useStatsThisMonth() {
  const [data, setData] = useState(undefined)

  useEffect(() => {
    // Mesiac podľa miestneho času (nie UTC — inak 1. v mesiaci po polnoci
    // ešte počíta predchádzajúci mesiac)
    const now   = new Date()
    const y     = now.getFullYear()
    const m     = now.getMonth() + 1
    const ym    = `${y}-${String(m).padStart(2, '0')}`
    const start = `${ym}-01`
    // Posledný deň mesiaca (30., 31., vo februári 28./29.) — neexistujúci
    // dátum (napr. 31. 11.) databáza odmietne a počet by sa nenačítal
    const end   = `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`
    const today = `${ym}-${String(now.getDate()).padStart(2, '0')}`

    supabase
      .from('bookings')
      .select('hall, date')
      .is('deleted_at', null)
      .gte('date', start)
      .lte('date', end)
      .then(({ data }) => {
        // remaining = akcie od dnes do konca mesiaca (dnešné sa ešte
        // nepovažujú za zrealizované)
        const counts = { ap: 0, a: 0, luna: 0, cat: 0, remaining: 0 }
        data?.forEach(r => {
          const k = HALL_KEY[r.hall]
          if (!k) return
          counts[k]++
          if (r.date >= today) counts.remaining++
        })
        setData(counts)
      })
  }, [])

  return { data }
}
