import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { AWAY_KEY, normalizeAwayPeriods } from '../lib/awayPeriods'

// Načíta obdobia „sme preč" z app_settings (pri chybe ostane prázdny zoznam —
// diár sa zobrazí bez podfarbenia).
export function useAwayPeriods() {
  const [periods, setPeriods] = useState([])

  useEffect(() => {
    let alive = true
    supabase
      .from('app_settings')
      .select('value')
      .eq('key', AWAY_KEY)
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) console.error('[awayPeriods] fetch error:', error.message)
        if (alive) setPeriods(normalizeAwayPeriods(data?.value))
      })
    return () => { alive = false }
  }, [])

  return periods
}
