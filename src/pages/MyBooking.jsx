import { useEffect, useState } from 'react'
import { IconCalendar, IconLock, IconLogout, IconUsers } from '@tabler/icons-react'
import { supabase } from '../lib/supabase'
import { useAuthStore } from '../store/auth'
import { formatDateSk } from '../utils/format'
import { toISO } from '../utils/diaryWeeks'
import { EVENT_LABEL } from '../lib/eventTypes'
import { drinksOnOf } from '../lib/menuSummary'
import BookingMenu from '../components/booking/BookingMenu'

const HALL_COLOR = {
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

const STATUS_LABEL = {
  dopyt:     'Nezáväzný dopyt',
  zaloha:    'Čakajúca záloha',
  potvrdene: 'Potvrdené',
}

const STATUS_STYLE = {
  dopyt:     { background: '#f0f2f4', color: '#5a7a8c' },
  zaloha:    { background: '#fff5e6', color: '#a87d20' },
  potvrdene: { background: '#eaf7f0', color: '#2a8d83' },
}

// Zákaznícky pohľad — RLS vráti iba jeho rezerváciu. Údaje rezervácie len
// na čítanie; menu si zákazník vyberá sám z našej ponuky, kým mu to admin
// nezamkne (customer_menu_open, prepínač v karte Prístup zákazníka) a kým
// akcia neprebehla. Databáza mu dovolí meniť len menu (migrácia zakaznik_menu).
export default function MyBooking() {
  const { fullName, signOut } = useAuthStore()
  const [booking, setBooking] = useState(undefined)

  // Pri otvorení a po každej zmene počtov v menu (Očakávaný počet osôb
  // prepočíta databáza)
  function loadBooking() {
    return supabase
      .from('bookings')
      .select('*')
      .is('deleted_at', null)
      .order('date')
      .limit(1)
      .then(({ data, error }) => {
        if (error) { console.error('[MyBooking] fetch error:', error.message); setBooking(null); return }
        setBooking(data?.[0] ?? null)
      })
  }

  useEffect(() => { loadBooking() }, [])

  const color = booking ? (HALL_COLOR[booking.hall] ?? '#4cbfb3') : '#4cbfb3'
  // Lokálny dátum (toISO), nie UTC — ako v detaile rezervácie
  const isPast   = !!booking && booking.date < toISO(new Date())
  const menuOpen = booking?.customer_menu_open !== false
  const canEditMenu = !!booking && menuOpen && !isPast

  return (
    <div className="flex flex-col min-h-screen bg-white">
      {/* Hlavička */}
      <header className="px-5 pt-3 pb-4" style={{ background: '#354d5d' }}>
        <div className="flex justify-between items-center">
          <div>
            <p className="text-[10px] tracking-[.16em] uppercase"
               style={{ color: 'rgba(255,255,255,.4)' }}>ARTENZ</p>
            <p className="text-[22px] font-bold leading-tight" style={{ color: '#ddeef6' }}>
              Moja rezervácia
            </p>
            {fullName?.trim() && (
              <p className="text-[13px] mt-1" style={{ color: '#8aaabb' }}>
                Dobrý deň vážený zákazník{' '}
                <span className="font-semibold" style={{ color: '#b0ccd8' }}>{fullName.trim()}</span>
              </p>
            )}
          </div>
          <button
            onClick={signOut}
            title="Odhlásiť sa"
            aria-label="Odhlásiť sa"
            className="w-10 h-10 rounded-full flex items-center justify-center
                       transition-opacity hover:opacity-80"
            style={{ background: 'rgba(255,255,255,.1)' }}
          >
            <IconLogout size={19} style={{ color: '#7a9aac' }} />
          </button>
        </div>
      </header>

      <div className="w-full max-w-2xl mx-auto flex-1 px-4 py-4 space-y-4">
        {booking === undefined && (
          <p className="text-sm text-[#8aaabb] italic">Načítavam…</p>
        )}
        {booking === null && (
          <p className="text-sm text-[#8aaabb]">
            Nenašla sa žiadna rezervácia. Kontaktujte prosím Artenz.
          </p>
        )}

        {booking && (
          <div className="relative rounded-card bg-white border border-[#e0e8ec] px-5 py-4 pl-6 overflow-hidden">
            <div className="absolute left-0 inset-y-0 w-1.5" style={{ background: color }} />

            <div className="flex items-start justify-between gap-3">
              <p className="text-[18px] font-semibold text-[#1a2830]">
                {booking.customer_name}
                <span className="ml-2 text-[12px] font-normal uppercase tracking-wider text-[#9ab0ba]">
                  {EVENT_LABEL[booking.event_type] ?? booking.event_type ?? 'Akcia'}
                </span>
              </p>
              <span className="shrink-0 text-[11px] font-bold px-2.5 py-1 rounded-full"
                    style={STATUS_STYLE[booking.status ?? 'dopyt']}>
                {STATUS_LABEL[booking.status ?? 'dopyt']}
              </span>
            </div>

            <div className="mt-4 space-y-2.5 text-sm text-[#3a5160]">
              <p className="flex items-center gap-2">
                <IconCalendar size={16} className="text-[#8aaabb]" />
                {formatDateSk(booking.date)}
              </p>
              <p>
                <span className="text-xs font-bold" style={{ color }}>
                  {HALL_LABEL[booking.hall] ?? booking.hall}
                </span>
              </p>
              {booking.expected_guests > 0 && (
                <p className="flex items-center gap-2">
                  <IconUsers size={16} className="text-[#8aaabb]" />
                  Očakávaný počet osôb: <span className="font-semibold">{booking.expected_guests}</span>
                </p>
              )}
              {booking.estimated_price > 0 && (
                <p>
                  Cena na osobu:{' '}
                  <span className="font-semibold">{Number(booking.estimated_price)} €</span>
                </p>
              )}
              {booking.deposit_amount != null && Number(booking.deposit_amount) > 0 && (
                <p>
                  Záloha: <span className="font-semibold">{Number(booking.deposit_amount)} €</span>
                </p>
              )}
            </div>
          </div>
        )}

        {/* Menu — zákazník si vyberá z našej ponuky */}
        {booking && (
          <>
            {canEditMenu ? (
              <p className="rounded-card border border-[#a8d9d3] bg-[#f1f9f8] px-4 py-3 text-sm text-[#3a5160]">
                Vyberte si menu z našej ponuky: kliknite na kategóriu a zaškrtnite jedlá.
                Zmeny sa ukladajú hneď, menu spolu doladíme na stretnutí.
              </p>
            ) : !menuOpen && !isPast && (
              <p className="rounded-card border border-[#e0e8ec] bg-[#f6f8f9] px-4 py-3 text-sm text-[#5d7d8e]
                            flex items-center gap-2">
                <IconLock size={16} className="shrink-0" />
                Menu je uzavreté. Zmeny dohodnite priamo s nami.
              </p>
            )}
            <BookingMenu
              key={booking.id}
              bookingId={booking.id}
              editable={canEditMenu}
              customer
              drinks={drinksOnOf(booking)}
              onGuestsChange={loadBooking}
            />
          </>
        )}
      </div>
    </div>
  )
}
