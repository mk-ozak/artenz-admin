import { useEffect, useState } from 'react'
import { IconCalendar, IconChevronRight } from '@tabler/icons-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/auth'
import { useOpenBooking } from '../../hooks/useOpenBooking'
import { formatDateSk } from '../../utils/format'
import { toISO } from '../../utils/diaryWeeks'
import { EVENT_LABEL } from '../../lib/eventTypes'
import { VO_COLOR, bookingTitle } from '../../lib/vo'
import { daysLabel } from '../../lib/bookingPhase'

const STRIPE = {
  ARTENZ_PLUS: '#4cbfb3',
  ARTENZ:      '#d4a036',
  LUNA:        '#b55db8',
  CATERING:    '#7aaaca',
}

const HALL_LABEL = {
  ARTENZ_PLUS: 'ARTENZ PLUS',
  ARTENZ:      'ARTENZ',
  LUNA:        'LUNA',
  CATERING:    'CATERING',
}

// Sekcia „Akcie na vyúčtovanie" (len admin) — včerajšie a staršie akcie,
// ktorým chýba Doklad alebo Spôsob platby (panel Doklad a platba v bloku
// Vyúčtovanie). Najstaršie navrchu. Klik → detail rezervácie (po akcii je
// blok Vyúčtovanie otvorený). Bez takých akcií sa sekcia nezobrazí.
export default function PendingSettlements({ refreshKey }) {
  const isAdmin = useAuthStore(s => s.role) === 'admin'
  const openBooking = useOpenBooking()
  const [rows, setRows] = useState([])

  useEffect(() => {
    if (!isAdmin) return
    supabase
      .from('bookings')
      .select('id, date, hall, customer_name, event_type, is_vo, vo_order_no, settlement_document, settlement_method')
      .is('deleted_at', null)
      .lt('date', toISO(new Date()))
      .or('settlement_document.is.null,settlement_method.is.null')
      .order('date')
      .then(({ data, error }) => {
        if (error) console.error('[PendingSettlements] fetch error:', error.message)
        setRows(data ?? [])
      })
  }, [refreshKey, isAdmin])

  if (!isAdmin || rows.length === 0) return null

  return (
    <div className="rounded-card bg-white border border-[#e8c98a] overflow-hidden">
      <p className="text-[10px] text-[#a87d20] tracking-widest uppercase px-4 pt-3 pb-1">
        Akcie na vyúčtovanie
        <span className="ml-1.5 font-bold">{rows.length}</span>
      </p>

      <ul className="divide-y divide-[#eef3f6]">
        {rows.map(e => {
          const color     = e.is_vo ? VO_COLOR : (STRIPE[e.hall] ?? '#4cbfb3')
          const typeLabel = e.is_vo ? '' : (EVENT_LABEL[e.event_type] ?? e.event_type ?? '')
          // obe chýbajú = bežný stav, netreba písať; jedno → ktoré
          const missing   = !e.settlement_document && e.settlement_method ? 'chýba doklad'
            : e.settlement_document && !e.settlement_method ? 'chýba spôsob platby'
            : ''
          return (
            <li key={e.id}
                onClick={() => openBooking(e.id, e.date)}
                className="relative px-4 py-2.5 pl-5 cursor-pointer hover:bg-[#f6f9fb] transition-colors
                           flex items-center gap-3">
              <div className="absolute left-0 inset-y-0 w-1" style={{ background: color }} />
              <div className="flex-1 min-w-0">
                <p className="text-[14px] font-semibold text-[#1a2830] truncate">
                  {bookingTitle(e)}
                  {typeLabel && (
                    <span className="ml-2 text-[11px] font-normal uppercase tracking-wider text-[#9ab0ba]">
                      {typeLabel}
                    </span>
                  )}
                </p>
                <div className="flex gap-3 mt-1 items-center flex-wrap">
                  <span className="flex items-center gap-1 text-xs text-[#6a8898]">
                    <IconCalendar size={13} />
                    {formatDateSk(e.date)}
                  </span>
                  <span className="text-xs font-bold" style={{ color }}>
                    {e.is_vo ? 'VO' : (HALL_LABEL[e.hall] ?? e.hall)}
                  </span>
                  <span className="text-xs text-[#9ab0ba]">{daysLabel(e.date)}</span>
                  {missing && <span className="text-xs font-medium text-[#a87d20]">{missing}</span>}
                </div>
              </div>
              <IconChevronRight size={18} className="shrink-0 text-[#b6c8d2]" />
            </li>
          )
        })}
      </ul>
    </div>
  )
}
