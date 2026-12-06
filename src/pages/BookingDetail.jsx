import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  IconArrowLeft, IconCalendar, IconChevronDown, IconCopy, IconKey, IconMessage, IconPencil, IconPhone,
} from '@tabler/icons-react'
import { supabase } from '../lib/supabase'
import { usersApi } from '../lib/usersApi'
import { formatDateSk } from '../utils/format'
import { EVENT_LABEL } from '../lib/eventTypes'
import { useBookingsStore } from '../store/bookings'
import { useAuthStore } from '../store/auth'
import { toISO } from '../utils/diaryWeeks'
import BottomNav from '../components/layout/BottomNav'
import BookingModal from '../components/BookingModal'
import BookingMenu from '../components/booking/BookingMenu'
import SettlementPanel from '../components/SettlementPanel'
import SettlementCard from '../components/booking/SettlementCard'
import BookingHistory from '../components/booking/BookingHistory'
import DetailSection from '../components/booking/DetailSection'
import { bookingPhase, daysLabel } from '../lib/bookingPhase'
import { eurText } from '../lib/settlement'
import { useScrollRestore } from '../hooks/useScrollRestore'
import { hallShortOf, salaInfoOf } from '../utils/kitchenTicket'
import { drinksOnOf, hiddenBlocksOf, menuGuestsMode } from '../lib/menuSummary'
import { VO_COLOR, voCustomName, voLabel, voLabelWithName, voTitle } from '../lib/vo'
import VoStatusToggle from '../components/vo/VoStatusToggle'
import SmsDialog from '../components/SmsDialog'
import { contactSmsText, smsHref } from '../lib/sms'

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

const HALL_VENUE = {
  ARTENZ_PLUS: 'artenzPlus',
  ARTENZ:      'artenz',
  LUNA:        'luna',
  CATERING:    'catering',
}

const STATUSES = [
  { value: 'dopyt',     label: 'Nezáväzný dopyt' },
  { value: 'zaloha',    label: 'Čakajúca záloha' },
  { value: 'potvrdene', label: 'Potvrdené' },
]

const STATUS_STYLE = {
  dopyt:     { background: '#f0f2f4', color: '#5a7a8c' },
  zaloha:    { background: '#fff5e6', color: '#a87d20' },
  potvrdene: { background: '#eaf7f0', color: '#2a8d83' },
}

// Suma v €, prázdne → pomlčka
const eur = v => (v !== '' && v != null && Number(v) > 0) ? `${Number(v)} €` : '—'

// Informačný údaj v banneri (popis + hodnota); alert = hodnota načerveno
function Fact({ label, value, alert = false, title }) {
  return (
    <div className="flex flex-col" title={title}>
      <span className="text-[10px] uppercase tracking-wider text-[#9ab0ba]">{label}</span>
      <span className={`text-sm font-semibold ${alert ? 'text-[#e5484d]' : 'text-[#3a5160]'}`}>{value}</span>
    </div>
  )
}

// Bloky detailu otvorené predvolene podľa fázy akcie (lib/bookingPhase);
// ručné prepnutie sa pamätá pre rezerváciu do zavretia appky (sessionStorage)
const SECTION_DEFAULTS = {
  plan: { info: true,  settlement: false, menu: true,  reports: false, access: false, logs: false },
  prep: { info: true,  settlement: false, menu: true,  reports: true,  access: false, logs: false },
  day:  { info: false, settlement: false, menu: true,  reports: true,  access: false, logs: false },
  past: { info: false, settlement: true,  menu: false, reports: false, access: false, logs: false },
}
const openKey = id => `bookingDetail:open:${id}`
function readOpen(id) {
  try { return JSON.parse(sessionStorage.getItem(openKey(id))) ?? {} } catch { return {} }
}

// „1 položka", „3 položky", „7 položiek"
const plural = (n, one, few, many) => `${n} ${n === 1 ? one : n >= 2 && n <= 4 ? few : many}`

// Detail rezervácie – dizajn ako dashboard. Základné údaje rezervácie sú tu
// len informačne (editujú sa cez modál „Upraviť"); priamo sa editujú detaily
// (výzdoba, rozpis hostí, požiadavky) a menu.
export default function BookingDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { openEditModal, modalState } = useBookingsStore()
  const isAdmin = useAuthStore(s => s.role) === 'admin'
  // Okno SMS (admin — brána BulkGate); smsSent obnoví Históriu rezervácie
  const [smsOpen, setSmsOpen] = useState(false)
  const [smsSent, setSmsSent] = useState(0)

  const [booking, setBooking] = useState(undefined) // undefined = načítava, null = nenašlo sa
  const [form, setForm] = useState(null)

  // Prístup zákazníka
  const [access, setAccess]             = useState(null)  // { email, password? } po vytvorení
  const [accessBusy, setAccessBusy]     = useState(false)
  const [accessError, setAccessError]   = useState('')
  const [confirmRevoke, setConfirmRevoke] = useState(false)
  const [copied, setCopied]             = useState('')    // 'link' | 'password'
  // Miesto v bloku Prehľady — Sumár pre kuchyňu, Suroviny a Zhrnutie vykresľuje menu
  const [reportsSlot, setReportsSlot] = useState(null)
  // Zhrnutia v lištách blokov: doplatok z Vyúčtovania, počet záznamov v Logoch
  const [settleSum, setSettleSum] = useState(null)   // { remaining, missing }
  const [logCount, setLogCount]   = useState(null)
  // Ručne prepnuté bloky { kľúč: true/false } — zvyšok podľa fázy akcie
  const [openOverrides, setOpenOverrides] = useState(() => readOpen(id))
  // Výbery menu a katalóg kategórií z editora menu — studená kuchyňa vo Vyúčtovaní
  const [menuData, setMenuData] = useState(null)
  const revokeTimer = useRef(null)
  const prevModal   = useRef(modalState)

  // Načíta rezerváciu do stavu (booking + form). Volá sa pri otvorení detailu
  // a po zavretí modálu „Upraviť", aby sa zmeny prejavili.
  function loadBooking() {
    return supabase
      .from('bookings')
      .select('*')
      .eq('id', id)
      .single()
      .then(({ data, error }) => {
        if (error) { console.error('[BookingDetail] fetch error:', error.message); setBooking(null); return null }
        setBooking(data)
        setForm({
          customerName: data.customer_name,
          phone:        data.customer_phone ?? '',
          date:         data.date,
          venue:        HALL_VENUE[data.hall] ?? data.hall.toLowerCase(),
          type:         data.event_type ?? 'oslava',
          status:       data.status ?? 'dopyt',
          expectedGuests: data.expected_guests != null ? data.expected_guests : '',
          estimatedPrice: data.estimated_price != null ? Number(data.estimated_price) : '',
          guestCount:   data.guest_count ?? '',
          guestsAdults:     data.guests_adults ?? '',
          guestsSpecials:   data.guests_specials ?? '',
          guestsKidsMeal:   data.guests_kids_meal ?? '',
          guestsKidsNoMeal: data.guests_kids_no_meal ?? '',
          decoration:   data.decoration ?? '',
          deposit:      data.deposit_amount != null ? Number(data.deposit_amount) : '',
          deposits:     Array.isArray(data.deposit_payments) ? data.deposit_payments : [],
          notes:        data.notes ?? '',
        })
        return data
      })
  }

  // Po zmene v menu (počty, prepínače blokov, vytvorenie): Očakávaných hostí
  // prepočítala databáza → načítaj novú hodnotu (a režim menu pre modál „Upraviť")
  // + počty hostí pre Vyúčtovanie
  function refreshGuests() {
    supabase
      .from('bookings')
      .select('expected_guests, menu_created, main_enabled, raut_enabled, raut_by_kg, ' +
        'guests_adults, guests_adults_no_meal, guests_specials, guests_kids_meal, guests_kids_no_meal')
      .eq('id', id)
      .single()
      .then(({ data }) => {
        if (!data) return
        setBooking(b => b && ({ ...b, ...data }))
        setForm(f => f && ({ ...f, expectedGuests: data.expected_guests != null ? data.expected_guests : '' }))
      })
  }

  useEffect(() => {
    loadBooking().then(data => {
      // Existujúci zákaznícky prístup → načítaj email pre opätovné zobrazenie linku
      if (data?.user_id) {
        supabase
          .from('profiles')
          .select('email')
          .eq('id', data.user_id)
          .single()
          .then(({ data: prof }) => {
            if (prof?.email) setAccess({ email: prof.email })
          })
      }
    })
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Iná rezervácia (rovnaká stránka) → jej zapamätané bloky
  useEffect(() => { setOpenOverrides(readOpen(id)) }, [id])

  // Nový príchod hore; návrat „Späť" (napr. z Nastavení menu) na rovnaké
  // miesto — až keď je načítané aj menu (inak je stránka ešte nízka)
  useScrollRestore(`bookingDetail:scroll:${id}`, !!booking && (!booking.menu_created || !!menuData))

  // Po zavretí modálu „Upraviť" (uloženie/vymazanie v BookingModal) refetchni detail
  useEffect(() => {
    if (prevModal.current !== null && modalState === null) loadBooking()
    prevModal.current = modalState
  }, [modalState]) // eslint-disable-line react-hooks/exhaustive-deps

  // Zmena z bloku Vyúčtovanie (už uložená) → stav detailu; Cena na osobu
  // aj do hornej karty
  function patchBooking(patch) {
    setBooking(b => b && ({ ...b, ...patch }))
    if ('estimated_price' in patch) {
      setForm(f => f && ({
        ...f,
        estimatedPrice: patch.estimated_price != null ? Number(patch.estimated_price) : '',
      }))
    }
  }

  // Otvorí modál „Editovať rezerváciu" (rovnaký ako z diára) s aktuálnymi údajmi.
  // Počty hostí a požiadavky ku strave vlastní sekcia Menu (auto-uloženie),
  // preto sa do modálu neposielajú.
  function openEdit() {
    openEditModal({
      id:             booking.id,
      customerName:   form.customerName,
      phone:          form.phone,
      date:           form.date,
      venue:          form.venue,
      type:           form.type,
      status:         form.status,
      expectedGuests: form.expectedGuests,
      estimatedPrice: form.estimatedPrice,
      decoration:     form.decoration,
      deposit:        form.deposit,
      deposits:       form.deposits,
      googleEventId:  booking.google_calendar_event_id,
      menuGuests:     menuGuestsMode(booking),
      isVo:           !!booking.is_vo,
      voOrderNo:      booking.vo_order_no ?? null,
      voStatus:       booking.vo_status ?? null,
    })
  }

  const customerLink = access?.email
    ? `${window.location.origin}/login?u=${encodeURIComponent(access.email)}`
    : ''

  async function handleCreateAccess() {
    setAccessBusy(true)
    setAccessError('')
    const { data, error } = await usersApi({ action: 'create_customer', bookingId: id })
    setAccessBusy(false)
    if (error) { setAccessError(error); return }
    setAccess({ email: data.email, password: data.password })
    setBooking(b => ({ ...b, user_id: data.userId }))
  }

  // Prvý klik = potvrdenie (~4 s), druhý = odobratie prístupu (zmazanie účtu)
  async function handleRevokeAccess() {
    if (!confirmRevoke) {
      setConfirmRevoke(true)
      clearTimeout(revokeTimer.current)
      revokeTimer.current = setTimeout(() => setConfirmRevoke(false), 4000)
      return
    }
    clearTimeout(revokeTimer.current)
    setConfirmRevoke(false)
    setAccessBusy(true)
    setAccessError('')
    const { error } = await usersApi({ action: 'revoke', userId: booking.user_id })
    setAccessBusy(false)
    if (error) { setAccessError(error); return }
    setAccess(null)
    setBooking(b => ({ ...b, user_id: null }))
  }

  // Prepínač „Zákazník môže upravovať menu" — ukladá sa hneď (optimisticky
  // + návrat pri chybe). Vypnutý = zákazník menu na svojej stránke len vidí.
  async function toggleCustomerMenu() {
    const next = !customerMenuOpen
    setBooking(b => ({ ...b, customer_menu_open: next }))
    setAccessError('')
    const { error } = await supabase
      .from('bookings')
      .update({ customer_menu_open: next })
      .eq('id', id)
    if (error) {
      setAccessError(error.message)
      setBooking(b => ({ ...b, customer_menu_open: !next }))
    }
  }

  // Nové heslo pre zákazníka, ktorý to svoje stratil
  async function handleResetPassword() {
    setAccessBusy(true)
    setAccessError('')
    const { data, error } = await usersApi({ action: 'reset_password', userId: booking.user_id })
    setAccessBusy(false)
    if (error) { setAccessError(error); return }
    setAccess(a => ({ ...a, password: data.password }))
  }

  function copyText(text, key) {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(key)
      setTimeout(() => setCopied(''), 2000)
    })
  }

  // Rezervácia v minulosti sa už nedá upravovať (ani adminom).
  // Lokálny dátum (toISO), nie UTC — inak by sa okolo polnoci posúvala hranica.
  const isPastBooking = !!booking && booking.date < toISO(new Date())
  const editable      = isAdmin && !isPastBooking
  // Doklad a Spôsob platby (panel vyúčtovania) sa vypĺňajú už v deň akcie
  const canSettle     = !!booking && booking.date <= toISO(new Date())
  // Očakávaných hostí z menu vyšiel prázdny/nulový → načerveno (do dňa akcie)
  const guestsAlert   = !!booking && !!form && !isPastBooking && !!menuGuestsMode(booking)
    && !(Number(form.expectedGuests) > 0)

  // Objednávka VO (veľkoobchod): vlastná farba, číslo namiesto typu akcie,
  // Koncept/FINAL namiesto stavu rezervácie, bez prístupu zákazníka
  const isVo      = !!booking?.is_vo
  // Zákazník môže upravovať menu (prepínač v karte Prístup zákazníka)
  const customerMenuOpen = booking?.customer_menu_open ?? true
  const color     = booking ? (isVo ? VO_COLOR : (HALL_COLOR[booking.hall] ?? '#4cbfb3')) : '#4cbfb3'
  const typeLabel = form ? (isVo ? voLabel(booking) : (EVENT_LABEL[form.type] ?? form.type ?? 'Akcia')) : ''
  // Kontaktná SMS — začiatok textu, zvyšok sa dopíše
  const contactText = form
    ? contactSmsText({ hallLabel: HALL_LABEL[booking.hall] ?? booking.hall, typeLabel, dateISO: booking.date })
    : ''

  // ── Zbaľovacie bloky ──
  const phase  = booking ? bookingPhase(booking.date) : 'plan'
  const isOpen = key => openOverrides[key] ?? SECTION_DEFAULTS[phase][key]
  function toggle(key) {
    setOpenOverrides(prev => {
      const next = { ...prev, [key]: !(prev[key] ?? SECTION_DEFAULTS[phase][key]) }
      try { sessionStorage.setItem(openKey(id), JSON.stringify(next)) } catch { /* bez úložiska len do obnovenia */ }
      return next
    })
  }
  const sec = key => ({ open: isOpen(key), onToggle: () => toggle(key) })

  // Zhrnutia v lištách
  const settleText = !settleSum ? ''
    : settleSum.missing ? 'chýba cena'
    : settleSum.remaining >= 0 ? `doplatiť ${eurText(settleSum.remaining)}`
    : `preplatok ${eurText(-settleSum.remaining)}`
  const menuSum = (() => {
    if (!booking) return {}
    if (!booking.menu_created) return { text: 'nevytvorené' }
    if (!menuData) return { text: '' }
    if (menuData.incomplete > 0) {
      return { text: plural(menuData.incomplete, 'nedokončená', 'nedokončené', 'nedokončených'), alert: true }
    }
    // položky vo vypnutých blokoch (hlavné jedlo, raut, nápoje) sa nerátajú
    const hidden  = hiddenBlocksOf({
      mainOn: booking.main_enabled !== false,
      rautOn: booking.raut_enabled !== false,
      drinksOn: drinksOnOf(booking),
    })
    const blockOf = Object.fromEntries(menuData.categories.map(c => [c.id, c.block]))
    const n = menuData.selections.filter(s => !hidden.includes(blockOf[s.category_id])).length
    return { text: n ? plural(n, 'položka', 'položky', 'položiek') : 'prázdne' }
  })()
  const logsText = logCount == null ? '' : logCount ? plural(logCount, 'záznam', 'záznamy', 'záznamov') : 'žiadne'

  // Vyúčtovanie — rozpis účtu podľa menu, zálohy, doplatok, výstupy pre zákazníka
  // (nie VO); Doklad a spôsob platby od dňa akcie (aj VO), vždy editovateľné.
  // Pred dňom akcie (zajtra a neskôr) je menej výrazné (šedé) a až pod Prehľadmi.
  const settleMuted = phase === 'plan' || phase === 'prep'
  const settlementSection = booking && form && (
    isAdmin && (!isVo || canSettle) && (
      <DetailSection
        title={isVo ? 'Doklad a platba' : 'Vyúčtovanie'}
        summary={isVo ? '' : settleText}
        summaryAlert={!isVo && !settleMuted && !!settleSum?.missing}
        {...sec('settlement')}
      >
        {!isVo && (
          <SettlementCard
            booking={booking}
            menu={menuData}
            onPatch={patchBooking}
            onSmsSent={() => setSmsSent(n => n + 1)}
            onSummary={setSettleSum}
            bare
            muted={settleMuted}
          />
        )}
        {canSettle && <SettlementPanel bookingId={id} />}
      </DetailSection>
    )
  )

  return (
    <div className="flex flex-col min-h-screen bg-white">
      {/* Hlavička */}
      <header className="px-4 py-4 flex items-center gap-3" style={{ background: '#354d5d' }}>
        <button
          onClick={() => navigate(-1)}
          aria-label="Späť"
          className="w-9 h-9 rounded flex items-center justify-center transition-opacity
                     opacity-70 hover:opacity-100"
          style={{ color: '#ddeef6' }}
        >
          <IconArrowLeft size={22} stroke={2} />
        </button>
        <p className="text-[16px] font-bold" style={{ color: '#ddeef6' }}>Detail rezervácie</p>
      </header>

      <div className="w-full max-w-2xl mx-auto flex-1 flex flex-col gap-3 px-4 py-4">
        {booking === undefined && (
          <p className="text-sm text-[#8aaabb] italic">Načítavam…</p>
        )}
        {booking === null && (
          <p className="text-sm text-red-600">Rezervácia sa nenašla.</p>
        )}

        {booking && form && (
          <>
            {/* Základné info — zbalené: meno, stav, dátum, sála, kontakt;
                rozbalené aj poznámky, údaje rezervácie a Upraviť */}
            <div className="relative rounded-card bg-white border border-[#e0e8ec] px-4 py-3 pl-5 overflow-hidden">
              <div className="absolute left-0 inset-y-0 w-1" style={{ background: color }} />
              <div onClick={() => toggle('info')} className="cursor-pointer select-none">
                <div className="flex items-start justify-between gap-3">
                  {/* Objednávka VO: „ČIERNE - 261017004" namiesto názvu od VO (číslo je v názve) */}
                  <p className="text-[17px] font-semibold text-[#1a2830]">
                    {isVo ? voTitle(booking) : form.customerName}
                    {!isVo && (
                      <span className="ml-2 text-[12px] font-normal uppercase tracking-wider text-[#9ab0ba]">
                        {typeLabel}
                      </span>
                    )}
                  </p>
                  <div className="shrink-0 flex items-center gap-2">
                    {!isVo && (
                    <span className="text-[11px] font-bold px-2.5 py-1 rounded-full"
                          style={STATUS_STYLE[form.status ?? 'dopyt']}>
                      {STATUSES.find(s => s.value === form.status)?.label ?? form.status}
                    </span>
                    )}
                    {/* klik spracuje karta — tlačidlo pre klávesnicu/čítačky */}
                    <button
                      type="button"
                      aria-expanded={isOpen('info')}
                      aria-label="Základné info"
                      className="-mr-1 p-0.5 rounded text-[#8aaabb] hover:text-[#3a5160] transition-colors"
                    >
                      <IconChevronDown
                        size={18}
                        className={`transition-transform ${isOpen('info') ? 'rotate-180' : ''}`}
                      />
                    </button>
                  </div>
                </div>
                <div className="flex gap-x-4 gap-y-2 mt-2 items-center flex-wrap">
                  <span className="flex items-center gap-1 text-xs text-[#6a8898]">
                    <IconCalendar size={14} />
                    {formatDateSk(booking.date)}
                  </span>
                  <span className="text-xs font-bold" style={{ color }}>
                    {isVo ? 'VO' : (HALL_LABEL[booking.hall] ?? booking.hall)}
                  </span>
                  <span className="text-xs text-[#9ab0ba]">{daysLabel(booking.date)}</span>
                  {form.phone?.trim() && (
                    <span className="flex items-center gap-2 ml-auto" onClick={e => e.stopPropagation()}>
                      <span className="text-xs font-medium text-[#3a5160]">{form.phone}</span>
                      <a
                        href={`tel:${form.phone.replace(/\s+/g, '')}`}
                        title={`Zavolať ${form.phone}`}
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
                          onClick={() => setSmsOpen(true)}
                          title={`SMS na ${form.phone}`}
                          aria-label="Poslať SMS"
                          className="w-9 h-9 rounded-lg border border-[#d5e2e9] bg-white flex items-center
                                     justify-center text-[#3a5160] hover:bg-[#eef2fa] hover:text-[#4a6bb8]
                                     transition-colors"
                        >
                          <IconMessage size={16} />
                        </button>
                      ) : (
                        <a
                          href={smsHref(form.phone, contactText)}
                          title={`SMS na ${form.phone}`}
                          aria-label="Poslať SMS"
                          className="w-9 h-9 rounded-lg border border-[#d5e2e9] bg-white flex items-center
                                     justify-center text-[#3a5160] hover:bg-[#eef2fa] hover:text-[#4a6bb8]
                                     transition-colors"
                        >
                          <IconMessage size={16} />
                        </a>
                      )}
                    </span>
                  )}
                </div>
              </div>

              {isOpen('info') && (
                <>
                  {/* Poznámky z modálu */}
                  {form.decoration?.trim() && (
                    <p className="mt-2 text-sm text-[#3a5160] whitespace-pre-wrap">
                      <span className="font-semibold text-[#6a8898]">Poznámky: </span>
                      {form.decoration}
                    </p>
                  )}

                  {/* Základné údaje rezervácie — informačne; editujú sa cez „Upraviť" */}
                  <div className="flex items-end gap-x-5 gap-y-2 mt-3 pt-3 border-t border-[#eef3f6] flex-wrap">
                    <Fact
                      label="Očakávaných hostí"
                      value={form.expectedGuests || '—'}
                      alert={guestsAlert}
                      title={guestsAlert ? 'Z menu vyšiel prázdny alebo nulový počet hostí — skontroluj menu' : undefined}
                    />
                    <Fact label="Cena na osobu" value={eur(form.estimatedPrice)} />
                    <Fact
                      label="Záloha"
                      value={form.deposit !== '' && form.deposit != null && Number(form.deposit) === 0
                        ? 'Bez zálohy'
                        : eur(form.deposit)}
                    />
                    {editable && (
                      <button
                        onClick={openEdit}
                        className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold
                                   transition-opacity hover:opacity-90"
                        style={{ background: '#4cbfb3', color: '#0a2d2a' }}
                      >
                        <IconPencil size={14} stroke={2.2} /> Upraviť
                      </button>
                    )}
                  </div>

                  {/* Objednávka VO — Koncept / FINAL (FINAL zamyká objednávku pre VO) */}
                  {isVo && (
                    <div className="mt-3 sm:w-72">
                      <VoStatusToggle
                        bookingId={booking.id}
                        value={booking.vo_status ?? 'koncept'}
                        disabled={!editable}
                        onChange={next => setBooking(b => ({ ...b, vo_status: next }))}
                      />
                    </div>
                  )}
                </>
              )}
            </div>

            {isPastBooking && (
              <p className="text-xs text-gray-500 bg-gray-50 border border-gray-200 px-3 py-2 rounded-lg">
                Rezervácia sa už uskutočnila — nedá sa upravovať ani vymazať.
              </p>
            )}

            {/* Vyúčtovanie navrchu od dňa akcie */}
            {!settleMuted && settlementSection}

            {/* Menu — počty hostí, požiadavky ku strave a jedálny lístok;
                všetko sa ukladá samo. Zbalené ostáva pripojené (dáta pre
                Vyúčtovanie a Prehľady). */}
            <BookingMenu
              bookingId={id}
              editable={editable}
              printSubtitle={`${isVo
                ? [voCustomName(booking), typeLabel].filter(Boolean).join(' — ')
                : `${form.customerName} — ${typeLabel}`}, ${formatDateSk(booking.date)}`}
              ticketInfo={{
                title: isVo ? voLabelWithName(booking) : `${typeLabel} – ${form.customerName}`,
                date:  booking.date,
                // čas v hlavičke lístka doplní menu (hlavné jedlo / raut)
                hall:  isVo ? hallShortOf(booking) : (HALL_LABEL[booking.hall] ?? booking.hall),
                hallShort: hallShortOf(booking),
                notes: form.decoration,
                // LUNA A5 tlačí do dolnej polovice aj INFO PRE SÁLU (PLUS, ARTENZ)
                sala:  salaInfoOf(booking),
              }}
              reportsTarget={reportsSlot}
              drinks={drinksOnOf(booking)}
              onGuestsChange={refreshGuests}
              onMenuChange={setMenuData}
              section={{ ...sec('menu'), summary: menuSum.text, summaryAlert: menuSum.alert }}
            />

            {/* Prehľady — Sumár pre kuchyňu, Suroviny, Zhrnutie pre zákazníka;
                obsah s kartami dodá menu (portál do slotu) */}
            <DetailSection
              title="Prehľady"
              summary={booking.menu_created ? '' : 'bez menu'}
              {...sec('reports')}
            >
              <div ref={setReportsSlot} className="peer empty:hidden" />
              <p className="hidden peer-empty:block px-1 text-sm text-gray-500">
                {!booking.menu_created ? 'Menu nie je vytvorené.' : menuData ? 'Menu je prázdne.' : 'Načítavam…'}
              </p>
            </DetailSection>

            {/* Vyúčtovanie pred dňom akcie — až pod Prehľadmi */}
            {settleMuted && settlementSection}

            {/* Prístup zákazníka – len admin (objednávka VO ho nemá — VO má vlastné prihlásenie) */}
            {isAdmin && !isVo && (
            <DetailSection
              title="Prístup zákazníka"
              summary={!booking.user_id ? 'bez prístupu' : customerMenuOpen ? 'menu odomknuté' : 'menu zamknuté'}
              {...sec('access')}
            >
            <div className="rounded-card bg-white border border-[#e0e8ec] overflow-hidden">
              <div className="px-4 py-4 space-y-3">
                {!booking.user_id ? (
                  <>
                    <p className="text-sm text-gray-500">
                      Zákazník zatiaľ nemá prístup k detailu tejto rezervácie.
                    </p>
                    <button
                      onClick={handleCreateAccess}
                      disabled={accessBusy}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-bold
                                 transition-opacity hover:opacity-90 disabled:opacity-50"
                      style={{ background: '#4cbfb3', color: '#0a2d2a' }}
                    >
                      <IconKey size={16} />
                      {accessBusy ? 'Vytváram…' : 'Vytvoriť prístup pre zákazníka'}
                    </button>
                  </>
                ) : (
                  <>
                    <p className="text-sm text-gray-700">
                      Zákazník má prístup k detailu tejto rezervácie.
                    </p>

                    {/* Úprava menu zákazníkom — po stretnutí vypnúť */}
                    <div className="flex items-center justify-between gap-3 rounded-lg border
                                    border-[#e0e8ec] bg-[#f6f8f9] px-3 py-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-gray-800">Zákazník môže upravovať menu</p>
                        <p className="text-[11px] text-[#5d7d8e]">
                          {customerMenuOpen
                            ? 'Vyberá jedlá z ponuky, počty hostí a stravu. Po stretnutí vypni.'
                            : 'Menu má zamknuté — len ho vidí.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={customerMenuOpen}
                        aria-label="Zákazník môže upravovať menu"
                        onClick={toggleCustomerMenu}
                        className={`relative w-11 h-6 shrink-0 rounded-full transition-colors
                                    ${customerMenuOpen ? 'bg-[#4cbfb3]' : 'bg-[#cfdbe2]'}`}
                      >
                        <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow
                                          transition-transform ${customerMenuOpen ? 'translate-x-5' : ''}`} />
                      </button>
                    </div>

                    {/* Link */}
                    {customerLink && (
                      <div className="flex items-center gap-2">
                        <div className="flex-1 min-w-0 bg-gray-50 border border-gray-200 rounded-lg
                                        px-3 py-2 text-xs text-gray-700 truncate">
                          {customerLink}
                        </div>
                        <button
                          onClick={() => copyText(customerLink, 'link')}
                          className="shrink-0 px-3 py-2 rounded-lg text-xs font-bold border border-gray-300
                                     text-gray-700 bg-white hover:bg-gray-50 transition-colors
                                     flex items-center gap-1"
                        >
                          <IconCopy size={14} />
                          {copied === 'link' ? 'Skopírované ✓' : 'Kopírovať link'}
                        </button>
                      </div>
                    )}

                    {/* Heslo – zobrazí sa len hneď po vytvorení */}
                    {access?.password ? (
                      <div className="flex items-center gap-2">
                        <div className="flex-1 min-w-0 bg-amber-50 border border-amber-200 rounded-lg
                                        px-3 py-2 text-sm font-mono font-bold tracking-widest text-amber-800">
                          {access.password}
                        </div>
                        <button
                          onClick={() => copyText(access.password, 'password')}
                          className="shrink-0 px-3 py-2 rounded-lg text-xs font-bold border border-gray-300
                                     text-gray-700 bg-white hover:bg-gray-50 transition-colors
                                     flex items-center gap-1"
                        >
                          <IconCopy size={14} />
                          {copied === 'password' ? 'Skopírované ✓' : 'Kopírovať heslo'}
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-xs text-gray-400">
                          Heslo bolo zobrazené pri vytvorení prístupu. Ak sa stratilo,
                          vygeneruj nové.
                        </p>
                        <button
                          onClick={handleResetPassword}
                          disabled={accessBusy}
                          className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-bold
                                     border border-gray-300 text-gray-700 bg-white hover:bg-gray-50
                                     transition-colors disabled:opacity-50"
                        >
                          <IconKey size={16} />
                          {accessBusy ? 'Generujem…' : 'Vygenerovať nové heslo'}
                        </button>
                      </div>
                    )}
                    {access?.password && (
                      <p className="text-xs text-amber-600">
                        Heslo si ulož — po opustení stránky sa už nezobrazí.
                        Link a heslo pošli zákazníkovi napr. cez SMS.
                      </p>
                    )}

                    <button
                      onClick={handleRevokeAccess}
                      disabled={accessBusy}
                      className={`px-4 py-2 rounded-lg text-sm font-bold border transition-colors
                                  disabled:opacity-50
                                  ${confirmRevoke
                                    ? 'bg-red-600 border-red-600 text-white hover:bg-red-700'
                                    : 'border-red-300 text-red-600 bg-white hover:bg-red-50'}`}
                    >
                      {accessBusy ? 'Odoberám…' : confirmRevoke ? 'Naozaj odobrať prístup?' : 'Odobrať prístup'}
                    </button>
                  </>
                )}

                {accessError && (
                  <p className="text-sm text-red-600 bg-red-50 border border-red-200 px-3 py-2 rounded-lg">
                    {accessError}
                  </p>
                )}
              </div>
            </div>
            </DetailSection>
            )}

            {/* Logy — história rezervácie, len admin */}
            {isAdmin && (
              <DetailSection title="Logy" summary={logsText} {...sec('logs')}>
                <BookingHistory
                  bookingId={id}
                  booking={booking}
                  access={access}
                  vo={isVo}
                  reloadKey={smsSent}
                  bare
                  onCount={setLogCount}
                />
              </DetailSection>
            )}
          </>
        )}

        <div className="flex-1" />
      </div>

      <div className="xl:hidden">
        <BottomNav />
      </div>

      {/* Modál „Editovať rezerváciu" — rovnaký ako z diára */}
      <BookingModal />

      {smsOpen && form && (
        <SmsDialog
          title="Poslať SMS"
          phone={form.phone?.replace(/\s+/g, '')}
          text={contactText}
          bookingId={id}
          customerName={form.customerName}
          kind="contact"
          onClose={() => setSmsOpen(false)}
          onSent={() => setSmsSent(n => n + 1)}
        />
      )}
    </div>
  )
}
