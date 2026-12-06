import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { IconCalendar, IconMessage, IconPhone, IconToolsKitchen2 } from '@tabler/icons-react'
import { supabase } from '../../lib/supabase'
import { useOpenBooking } from '../../hooks/useOpenBooking'
import { useAuthStore } from '../../store/auth'
import { formatDateSk } from '../../utils/format'
import { EVENT_LABEL } from '../../lib/eventTypes'
import { toISO } from '../../utils/diaryWeeks'
import { VO_COLOR, bookingTitle } from '../../lib/vo'
import { ticketTimeOf } from '../../lib/menuSummary'
import { contactSmsText, smsHref } from '../../lib/sms'
import SmsDialog from '../SmsDialog'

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

// Čas akcie z menu: čas hlavného jedla, pri vypnutom hlavnom jedle čas rautu;
// bez vytvoreného menu žiadny
const eventTimeOf = e => (e.menu_created ? ticketTimeOf(e) : '')

// Všetky akcie na najbližších 30 dní (vrátane dneška),
// zoradené podľa dátumu a v rámci dňa podľa času z menu (bez času na konci dňa).
// Klik na položku otvorí modál „Upraviť rezerváciu", ikona menu detail s tvorbou menu
// (zelené tlačidlo = menu je už vytvorené; zelená ako tlačidlá +/− v menu).
export default function UpcomingEvents({ refreshKey }) {
  const navigate = useNavigate()
  // > 14 dní pred akciou modál, inak rovno detail rezervácie
  const openBooking = useOpenBooking()
  const isAdmin = useAuthStore(s => s.role) === 'admin'
  const [events, setEvents] = useState([])
  // Okno SMS (admin — brána BulkGate); ostatní majú SMS appku mobilu
  const [sms, setSms] = useState(null)

  useEffect(() => {
    const today = new Date()
    const end   = new Date(today)
    end.setDate(today.getDate() + 29)
    supabase
      .from('bookings')
      .select('id, date, hall, customer_name, event_type, customer_phone, menu_created, is_vo, vo_order_no, main_enabled, main_time, raut_time')
      .is('deleted_at', null)
      .gte('date', toISO(today))
      .lte('date', toISO(end))
      .order('date')
      .then(({ data }) => {
        // v rámci dňa podľa času; čas je "HH:MM" → stačí porovnať text
        const rows = (data ?? []).map(e => ({ ...e, time: eventTimeOf(e) }))
        rows.sort((a, b) =>
          a.date.localeCompare(b.date) ||
          (!a.time - !b.time) ||
          a.time.localeCompare(b.time))
        setEvents(rows)
      })
  }, [refreshKey])

  return (
    <div className="rounded-card bg-white border border-[#e0e8ec] overflow-hidden">
      <p className="text-[10px] text-[#8aaabb] tracking-widest uppercase px-4 pt-3 pb-1">
        Najbližšie akcie
      </p>

      {events.length === 0 ? (
        <p className="px-4 pb-3 text-sm text-[#8aaabb] italic">
          Žiadne akcie v najbližších 30 dňoch
        </p>
      ) : (
        <ul className="divide-y divide-[#eef3f6]">
          {events.map(e => {
            // Objednávka VO: farba VO, názov „ČIERNE - 12" (číslo je v názve, typ akcie netreba)
            const color     = e.is_vo ? VO_COLOR : (STRIPE[e.hall] ?? '#4cbfb3')
            const typeLabel = e.is_vo ? '' : (EVENT_LABEL[e.event_type] ?? e.event_type ?? '')
            const phone     = e.customer_phone?.replace(/\s+/g, '')
            const hallLabel = HALL_LABEL[e.hall] ?? e.hall
            const smsText   = contactSmsText({ hallLabel, typeLabel, dateISO: e.date })
            return (
              <li key={e.id}
                  onClick={() => openBooking(e.id, e.date)}
                  className="relative px-4 py-2.5 pl-5 cursor-pointer hover:bg-[#f6f9fb] transition-colors
                             flex items-center gap-3">
                <div className="absolute left-0 inset-y-0 w-1" style={{ background: color }} />
                <div className="flex-1 min-w-0">
                  <p className="text-[14px] font-semibold text-[#1a2830] truncate">
                    {/* čas pred menom — v riadku s dátumom a sálou na mobile nie je miesto */}
                    {e.time && (
                      <span className="inline-block align-[1px] mr-2 px-1.5 py-px rounded-md bg-[#e8eef2]
                                       text-[11px] font-semibold text-[#3a5160] tabular-nums">
                        {e.time}
                      </span>
                    )}
                    {bookingTitle(e)}
                    <span className="ml-2 text-[11px] font-normal uppercase tracking-wider text-[#9ab0ba]">
                      {typeLabel}
                    </span>
                  </p>
                  <div className="flex gap-3 mt-1 items-center">
                    <span className="flex items-center gap-1 text-xs text-[#6a8898]">
                      <IconCalendar size={13} />
                      {formatDateSk(e.date)}
                    </span>
                    <span className="text-xs font-bold" style={{ color }}>
                      {e.is_vo ? 'VO' : (HALL_LABEL[e.hall] ?? e.hall)}
                    </span>
                  </div>
                </div>
                <div className="flex gap-2 shrink-0">
                  {phone && (
                    <>
                      <a
                        href={`tel:${phone}`}
                        onClick={ev => ev.stopPropagation()}
                        title={`Zavolať ${e.customer_phone}`}
                        aria-label="Zavolať"
                        className="w-9 h-9 rounded-lg border border-[#d5e2e9] bg-white flex items-center
                                   justify-center text-[#3a5160] hover:bg-[#eaf4f2] hover:text-[#2a8d83]
                                   transition-colors"
                      >
                        <IconPhone size={16} />
                      </a>
                      {isAdmin ? (
                        <button
                          type="button"
                          onClick={ev => {
                            ev.stopPropagation()
                            setSms({ phone, text: smsText, bookingId: e.id, customerName: e.customer_name })
                          }}
                          title={`SMS na ${e.customer_phone}`}
                          aria-label="Poslať SMS"
                          className="w-9 h-9 rounded-lg border border-[#d5e2e9] bg-white flex items-center
                                     justify-center text-[#3a5160] hover:bg-[#eef2fa] hover:text-[#4a6bb8]
                                     transition-colors"
                        >
                          <IconMessage size={16} />
                        </button>
                      ) : (
                        <a
                          href={smsHref(phone, smsText)}
                          onClick={ev => ev.stopPropagation()}
                          title={`SMS na ${e.customer_phone}`}
                          aria-label="Poslať SMS"
                          className="w-9 h-9 rounded-lg border border-[#d5e2e9] bg-white flex items-center
                                     justify-center text-[#3a5160] hover:bg-[#eef2fa] hover:text-[#4a6bb8]
                                     transition-colors"
                        >
                          <IconMessage size={16} />
                        </a>
                      )}
                    </>
                  )}
                  <button
                    type="button"
                    onClick={ev => { ev.stopPropagation(); navigate(`/booking/${e.id}`) }}
                    title={e.menu_created ? 'Detail rezervácie a menu (menu je vytvorené)' : 'Detail rezervácie a menu'}
                    aria-label="Detail rezervácie a menu"
                    className={`w-9 h-9 rounded-lg border flex items-center justify-center transition-colors
                                ${e.menu_created
                                  ? 'border-[#a8d9d3] bg-[#cdeae6] text-[#1a2830] hover:bg-[#b9e2dd]'
                                  : 'border-[#d5e2e9] bg-white text-[#3a5160] hover:bg-[#f6efe2] hover:text-[#b3862a]'}`}
                  >
                    <IconToolsKitchen2 size={16} />
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {sms && (
        <SmsDialog
          title="Poslať SMS"
          phone={sms.phone}
          text={sms.text}
          bookingId={sms.bookingId}
          customerName={sms.customerName}
          kind="contact"
          onClose={() => setSms(null)}
        />
      )}
    </div>
  )
}
