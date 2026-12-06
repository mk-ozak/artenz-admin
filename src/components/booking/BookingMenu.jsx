import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { IconEraser, IconMicrophone, IconPlus, IconSettings, IconTemplate, IconX } from '@tabler/icons-react'
import { supabase } from '../../lib/supabase'
import MenuEditor from '../menu/MenuEditor'
import TimeSelect from '../TimeSelect'
import VoiceMenuDialog from './VoiceMenuDialog'
import VoiceMenuSummary from './VoiceMenuSummary'
import { SectionBar } from './DetailSection'
import {
  DRINKS_BLOCK, detailsFromRow, hiddenBlocksOf, kgText, menuSummaryConfig, rautKgValue, rautTotalOf, timeOf,
} from '../../lib/menuSummary'
import { buildVoiceCatalog, planVoiceMenu } from '../../lib/voiceMenu'
import { postVoice, useVoiceRecorder } from '../../hooks/useVoiceRecorder'
import { VO_HIDDEN_GUEST_FIELDS, VO_LOCKED_QTY_BLOCKS } from '../../lib/vo'

const headerBtnCls = `w-9 h-9 rounded-lg flex items-center justify-center
  transition-colors hover:bg-white/10`

// Hlasové zadanie menu — najdlhšia nahrávka (potom sa sama zastaví a spracuje)
const VOICE_MAX_MS = 4 * 60_000

// Počty hostí — pole vo formulári → stĺpec v bookings
const DETAIL_COLS = {
  guestsAdults:       'guests_adults',
  guestsAdultsNoMeal: 'guests_adults_no_meal',
  guestsSpecials:     'guests_specials',
  guestsKidsMeal:     'guests_kids_meal',
  guestsKidsNoMeal:   'guests_kids_no_meal',
  rautExtra:          'raut_extra',
  rautGrams:          'raut_grams',
  rautKg:             'raut_kg',
  notes:              'notes',
  mainNotes:          'main_notes',
  rautNotes:          'raut_notes',
}
// Textové polia (prázdne → NULL), ostatné sú čísla (kilá rautu aj s čiarkou)
const TEXT_DETAILS = ['notes', 'mainNotes', 'rautNotes']
// Editovateľné pole je biele, zamknuté šedé
const detailInputCls = `w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white
  focus:outline-none focus:ring-2 focus:ring-indigo-500
  disabled:bg-field-locked disabled:border-field-locked-border disabled:text-gray-500`
// Vypočítané pole (len na čítanie) — šedé ako zamknuté
const computedInputCls = `w-full border border-field-locked-border rounded-lg px-3 py-2 text-sm
  bg-field-locked text-gray-600 focus:outline-none`

// MENU rezervácie: hlavička s akciami (načítať šablónu, reset, tlač)
// + spoločný editor menu. Zmeny sa ukladajú okamžite.
// ticketInfo: údaje akcie pre lístok do kuchyne { title, date, time, hall, notes }
// customerPrintTarget: miesto pre blok „Zhrnutie pre zákazníka" (spodok detailu)
// vo: menu upravuje VO (veľkoobchod) — len tlač sumáru A4, bez nastavení menu
//   a pridávania do katalógu, kg rautu a gramáž rautu len na čítanie
// onGuestsChange: zavolá sa po každom uložení údajov menu (počty, prepínače
//   blokov, vytvorenie menu) — databáza vtedy prepočíta Očakávaných hostí
//   (viď menuGuestsMode v lib/menuSummary)
// drinks: false = akcia nemá blok Nápoje (catering, VO — drinksOnOf v lib/menuSummary);
//   výbery v ňom ostávajú uložené, ale nezobrazujú sa, netlačia ani nediktujú
// customer: menu si vyberá zákazník (stránka Moja rezervácia) — len jedlá
//   z ponuky, počty hostí, strava, čas a poznámky; bez akcií v hlavičke,
//   bez množstiev rautu (kilá, gramáž, navyše/menej) a bez sumáru pre kuchyňu
// onMenuChange: výbery menu pre rodiča (viď MenuEditor) — Vyúčtovanie v detaile
// reportsTarget: blok Prehľady v detaile rezervácie (viď MenuEditor)
// section: { open, onToggle, summary, summaryAlert } — zbaľovací blok detailu
//   rezervácie (lišta DetailSection); bez neho hlavička MENU ako doteraz
export default function BookingMenu({
  bookingId, editable, printSubtitle = '', ticketInfo, customerPrintTarget, vo = false, drinks = true,
  customer = false, onGuestsChange, onMenuChange, reportsTarget, section,
}) {
  // Po hromadnej zmene (šablóna / reset) editor remountneme — načíta sa nanovo
  const [refreshKey, setRefreshKey] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy]   = useState(false)

  const [showTemplates, setShowTemplates] = useState(false)
  const [templates, setTemplates]         = useState(null)  // null = načítava

  // Prvý klik = potvrdenie (~4 s), druhý = vymazanie všetkých položiek
  const [confirmReset, setConfirmReset] = useState(false)
  const resetTimer = useRef(null)

  // Počty hostí + požiadavky ku strave — vlastní táto sekcia, ukladá sa samo (onBlur)
  const [details, setDetails] = useState(null)
  // Je pre rezerváciu vytvorené menu? (null = načítava)
  const [menuCreated, setMenuCreated] = useState(null)
  // Hlavné jedlo a raut — predvolene zapnuté; vypnuté skryje svoje bloky
  // (menu, kalkulácia aj tlač). Každý má svoj čas podávania ("HH:MM" | '').
  const [mainOn, setMainOn]     = useState(true)
  const [rautOn, setRautOn]     = useState(true)
  const [mainTime, setMainTime] = useState('')
  const [rautTime, setRautTime] = useState('')
  // Hlasové zadanie menu: otvorené okno nahrávania, zhrnutie posledného diktovania
  const [voiceOpen, setVoiceOpen]       = useState(false)
  const [voiceSummary, setVoiceSummary] = useState(null)

  // Počty hostí, príznak vytvoreného menu a raut (znova aj po hlasovom zadaní)
  function loadDetails() {
    return supabase
      .from('bookings')
      .select('guests_adults, guests_adults_no_meal, guests_specials, guests_kids_meal, guests_kids_no_meal, raut_extra, raut_grams, raut_by_kg, raut_kg, notes, menu_created, raut_enabled, main_enabled, main_time, raut_time, main_notes, raut_notes')
      .eq('id', bookingId)
      .single()
      .then(({ data }) => {
        setDetails(detailsFromRow(data))
        setMenuCreated(!!data?.menu_created)
        setMainOn(data?.main_enabled ?? true)
        setRautOn(data?.raut_enabled ?? true)
        setMainTime(timeOf(data?.main_time))
        setRautTime(timeOf(data?.raut_time))
      })
  }

  useEffect(() => { loadDetails() }, [bookingId])

  // Hlasové zadanie menu: nahrávka + katalóg → /api/parse-menu → plán zmien
  // (lib/voiceMenu) → zápis. Len pridáva, nič nemaže; nevytvorené menu vytvorí.
  const voice = useVoiceRecorder(async function handleVoiceAudio(audio) {
    const [c, i, v, s, b] = await Promise.all([
      supabase.from('menu_categories').select('*').is('archived_at', null).order('block').order('position'),
      supabase.from('menu_items').select('*').is('archived_at', null).order('position'),
      supabase.from('menu_item_variants').select('*').is('archived_at', null).order('position'),
      supabase.from('booking_menu_items')
        .select('*, menu_items(category_id), variant:menu_item_variants(name)')
        .eq('booking_id', bookingId),
      supabase.from('bookings').select('notes, raut_enabled, main_enabled, menu_created').eq('id', bookingId).single(),
    ])
    const loadErr = c.error || i.error || v.error || s.error || b.error
    if (loadErr) throw new Error(loadErr.message)

    // Bez bloku Nápoje (catering, VO) sa nápoje nediktujú — v katalógu nie sú
    const cats = (c.data ?? []).filter(cat => drinks || cat.block !== DRINKS_BLOCK)
    const { catalog, byRef } = buildVoiceCatalog(cats, i.data ?? [], v.data ?? [])
    const parsed = await postVoice('/api/parse-menu', { ...audio, catalog })

    // Vytvorenie menu začína od prázdneho (ako prázdne menu / šablóna)
    const creating = !b.data?.menu_created
    const plan = planVoiceMenu(parsed, {
      byRef,
      selections: creating ? [] : (s.data ?? []),
      booking: b.data ?? {},
      lockedQtyBlocks: vo ? VO_LOCKED_QTY_BLOCKS : [],
      skipGuestFields: vo ? VO_HIDDEN_GUEST_FIELDS : [],
    })
    if (!plan.recognized) {
      const missing = plan.summary.unmatched
      throw new Error(missing.length
        ? `V katalógu som nenašiel nič z nadiktovaného (${missing.join(', ')}). Skús to znova alebo jedlá pridaj ručne.`
        : 'Nerozpoznal som žiadne jedlá ani počty hostí. Skús to znova.')
    }

    setBusy(true)
    const errors = []
    try {
      if (creating) {
        const { error } = await supabase.from('booking_menu_items').delete().eq('booking_id', bookingId)
        if (error) throw new Error(error.message)
      }
      if (plan.inserts.length > 0) {
        const { error } = await supabase
          .from('booking_menu_items')
          .insert(plan.inserts.map(row => ({ ...row, booking_id: bookingId })))
        if (error) throw new Error(error.message)
      }
      for (const u of plan.updates) {
        const { error } = await supabase.from('booking_menu_items').update(u.patch).eq('id', u.id)
        if (error) errors.push(error.message)
      }
      const { error } = await supabase
        .from('bookings')
        .update({ ...plan.bookingPatch, menu_created: true })
        .eq('id', bookingId)
      if (error) errors.push(error.message)
    } finally {
      setBusy(false)
    }

    setError(errors.join(' · '))
    setVoiceOpen(false)
    setVoiceSummary(plan.summary)
    await loadDetails()
    setRefreshKey(k => k + 1)
    onGuestsChange?.()
  }, { maxMs: VOICE_MAX_MS })

  // Okno diktovania — nahrávanie štartuje hneď, v rámci kliknutia
  function openVoice() {
    setShowTemplates(false)
    setVoiceSummary(null)
    setVoiceOpen(true)
    voice.toggle()
  }

  // Zrušenie zahodí rozbehnutú nahrávku bez spracovania
  function closeVoice() {
    voice.reset()
    setVoiceOpen(false)
  }

  // Vytvorenie prázdneho menu — nastaví príznak, položky ostanú prázdne
  async function createEmptyMenu() {
    setBusy(true)
    setError('')
    await supabase.from('booking_menu_items').delete().eq('booking_id', bookingId)
    const { error } = await supabase
      .from('bookings')
      .update({ menu_created: true })
      .eq('id', bookingId)
    setBusy(false)
    if (error) { setError(error.message); return }
    setMenuCreated(true)
    setShowTemplates(false)
    setRefreshKey(k => k + 1)
    onGuestsChange?.()
  }

  async function saveDetail(field) {
    const raw = details[field]
    const value = TEXT_DETAILS.includes(field)
      ? (raw.trim() || null)
      : field === 'rautKg'
        ? rautKgValue(raw)
        : (raw === '' ? null : Number(raw))
    // V poli kíl ostane uložené číslo (12,50 → 12,5; neplatné → prázdne)
    if (field === 'rautKg') setDetails(d => ({ ...d, rautKg: kgText(value) }))
    const { error } = await supabase
      .from('bookings')
      .update({ [DETAIL_COLS[field]]: value })
      .eq('id', bookingId)
    if (error) { setError(error.message); return }
    // Počty hostí aj raut navyše/menej menia Očakávaných hostí (prepočíta databáza)
    onGuestsChange?.()
  }

  // Zapnutie / vypnutie hlavného jedla, rautu alebo ZADAŤ KILÁ — ukladá sa hneď
  // (optimisticky + návrat pri chybe)
  async function toggleBlock(column, value, setValue) {
    const next = !value
    setValue(next)
    const { error } = await supabase
      .from('bookings')
      .update({ [column]: next })
      .eq('id', bookingId)
    if (error) { setError(error.message); setValue(!next); return }
    // Hlavné jedlo / raut / kilá menia, z čoho sa počíta Očakávaných hostí
    onGuestsChange?.()
  }

  // Čas podávania (hlavné jedlo / raut) — ukladá sa hneď po výbere
  async function saveTime(column, value, setValue) {
    const prev = column === 'main_time' ? mainTime : rautTime
    setValue(value)
    const { error } = await supabase
      .from('bookings')
      .update({ [column]: value || null })
      .eq('id', bookingId)
    if (error) { setError(error.message); setValue(prev) }
  }

  // Číselné okienko počtu hostí
  function numField(field, label) {
    return (
      <div className="min-w-0">
        <label className="block text-xs font-medium text-gray-700 mb-1.5">{label}</label>
        <input
          type="number"
          min="0"
          placeholder="0"
          value={details[field]}
          disabled={!editable}
          onChange={e => setDetails(d => ({ ...d, [field]: e.target.value }))}
          onBlur={() => saveDetail(field)}
          className={detailInputCls}
        />
      </div>
    )
  }

  // Počet ľudí na raut = (dospelí + špeciály) + zaokrúhlené nahor(deti s jedlom / 2) + navyše/menej
  const rautTotal = rautTotalOf(details)

  // Požiadavky ku strave (alergény) — pri špeciáloch, pri vypnutom hlavnom
  // jedle v bloku Hlavné jedlo (nesmú sa stratiť, tlačia sa vždy)
  function notesField() {
    return (
      <div className="flex-1 min-w-0">
        <label className="block text-xs font-medium text-gray-700 mb-1.5">
          Špeciálne požiadavky ku strave
        </label>
        <input
          type="text"
          value={details.notes}
          disabled={!editable}
          onChange={e => setDetails(d => ({ ...d, notes: e.target.value }))}
          onBlur={() => saveDetail('notes')}
          placeholder="Alergény, diéty, bezlepkové…"
          className={detailInputCls}
        />
      </div>
    )
  }

  // Poznámky k bloku Hlavné jedlo / Raut (na celú šírku karty)
  function blockNotesField(field, placeholder) {
    return (
      <div>
        <label className="block text-xs font-medium text-gray-700 mb-1.5">Poznámky</label>
        <textarea
          rows={2}
          value={details[field]}
          disabled={!editable}
          onChange={e => setDetails(d => ({ ...d, [field]: e.target.value }))}
          onBlur={() => saveDetail(field)}
          placeholder={placeholder}
          className={`${detailInputCls} resize-y`}
        />
      </div>
    )
  }

  // Čas podávania s popisom
  function timeField(label, value, column, setValue) {
    return (
      <div className="min-w-0">
        <label className="block text-xs font-medium text-gray-700 mb-1.5">{label}</label>
        <TimeSelect
          value={value}
          disabled={!editable}
          onChange={v => saveTime(column, v, setValue)}
        />
      </div>
    )
  }

  // Zvýraznený blok s prepínačom (Hlavné jedlo / Raut) a jeho údajmi;
  // action = ďalší prepínač naľavo od vypínača (Raut: ZADAŤ KILÁ)
  function toggleCard({ title, on, onToggle, subtitle, action, children }) {
    return (
      <div className={`rounded-card border-2 overflow-hidden transition-colors
                       ${on ? 'border-[#a8d9d3] bg-[#f1f9f8]' : 'border-[#e0e8ec] bg-[#f6f8f9]'}`}>
        <div className="px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[15px] font-bold text-[#1a2830]">{title}</p>
            <p className="text-[11px] text-[#5d7d8e]">{subtitle}</p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {action}
            <button
              type="button"
              role="switch"
              aria-checked={on}
              aria-label={title}
              onClick={onToggle}
              disabled={!editable}
              className={`relative w-11 h-6 shrink-0 rounded-full transition-colors disabled:opacity-60
                          ${on ? 'bg-[#4cbfb3]' : 'bg-[#cfdbe2]'}`}
            >
              <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow
                                transition-transform ${on ? 'translate-x-5' : ''}`} />
            </button>
          </div>
        </div>
        {children && <div className="px-4 pb-3">{children}</div>}
      </div>
    )
  }

  // Bloky Hlavné jedlo (nad blokom 1) a Raut (nad blokom 4) — zobrazujú sa
  // aj pri vypnutí (s prepínačom), bloky jedál pod nimi sa skryjú.
  // Pri vypnutom hlavnom jedle ostávajú počty hostí (počíta s nimi raut)
  // a požiadavky ku strave.
  const toggleBlocks = details ? {
    1: toggleCard({
      title: 'Hlavné jedlo',
      on: mainOn,
      onToggle: () => toggleBlock('main_enabled', mainOn, setMainOn),
      subtitle: mainOn
        ? 'Hlavné jedlo (dospelí, deti, špeciály) je v menu'
        : 'Bez hlavného jedla — nezobrazuje sa ani netlačí; počty hostí ostávajú pre raut',
      children: mainOn ? (
        <div className="space-y-3">
          <div className={`grid gap-3 items-end ${vo ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3'}`}>
            {numField('guestsAdults', 'Dospelí (bez špeciálov a bez detí)')}
            {!vo && numField('guestsAdultsNoMeal', 'Dospelí bez jedla')}
            {timeField('Čas', mainTime, 'main_time', setMainTime)}
          </div>
          {blockNotesField('mainNotes', 'Poznámky k hlavnému jedlu…')}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-3 items-end">
            {numField('guestsAdults', 'Dospelí (bez špeciálov a bez detí)')}
            {numField('guestsKidsMeal', 'Deti s jedlom')}
            {numField('guestsSpecials', 'Špeciály')}
          </div>
          {notesField()}
        </div>
      ),
    }),
    4: toggleCard({
      title: 'Raut s prílohami',
      on: rautOn,
      onToggle: () => toggleBlock('raut_enabled', rautOn, setRautOn),
      subtitle: rautOn
        ? 'Raut a prílohy pre raut sú v menu'
        : 'Bez rautu — raut sa nezobrazuje ani netlačí',
      // ZADAŤ KILÁ: namiesto počtu ľudí × gramáž sa zadá rovno celková hmotnosť
      // rautu (len pri zapnutom raute; VO ani zákazník ho nemajú — množstvá
      // rautu určuje kuchyňa)
      action: rautOn && !vo && !customer && (
        <button
          type="button"
          aria-pressed={details.rautByKg}
          onClick={() => toggleBlock('raut_by_kg', details.rautByKg,
            v => setDetails(d => ({ ...d, rautByKg: v })))}
          disabled={!editable}
          className={`h-8 px-3 rounded-full border text-[11px] font-bold tracking-[.06em]
                      whitespace-nowrap transition-colors disabled:opacity-60
                      ${details.rautByKg
                        ? 'bg-[#4cbfb3] border-[#4cbfb3] text-[#0a2d2a]'
                        : 'bg-white border-[#a8d9d3] text-[#2a8d83] enabled:hover:bg-[#eaf7f5]'}`}
        >
          ZADAŤ KILÁ
        </button>
      ),
      children: rautOn && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
            {details.rautByKg ? (
              // Raut v kilách — len celková hmotnosť (počet ľudí a gramáž sa nepočítajú)
              <div className="min-w-0">
                <label className="block text-xs font-medium text-gray-700 mb-1.5">Celková hmotnosť (kg)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="0"
                  value={details.rautKg}
                  disabled={!editable || vo || customer}
                  onChange={e => setDetails(d => ({ ...d, rautKg: e.target.value }))}
                  onBlur={() => saveDetail('rautKg')}
                  className={detailInputCls}
                />
              </div>
            ) : (
              <>
                <div className="min-w-0">
                  <label className="block text-xs font-medium text-gray-700 mb-1.5">Počet ľudí na raut</label>
                  <input type="text" readOnly value={rautTotal} className={computedInputCls} />
                </div>
                {/* Raut navyše/menej a gramáž sú na nás — zákazník ich nevidí */}
                {!customer && (<>
                <div className="min-w-0">
                  <label className="block text-xs font-medium text-gray-700 mb-1.5">Raut navyše/menej</label>
                  <input
                    type="number"
                    placeholder="0"
                    value={details.rautExtra}
                    disabled={!editable}
                    onChange={e => setDetails(d => ({ ...d, rautExtra: e.target.value }))}
                    onBlur={() => saveDetail('rautExtra')}
                    className={detailInputCls}
                  />
                </div>
                <div className="min-w-0">
                  <label className="block text-xs font-medium text-gray-700 mb-1.5">Gramáž rautu (g)</label>
                  <input
                    type="number"
                    min="1"
                    placeholder="200"
                    value={details.rautGrams}
                    disabled={!editable || vo}
                    onChange={e => setDetails(d => ({ ...d, rautGrams: e.target.value }))}
                    onBlur={() => saveDetail('rautGrams')}
                    className={detailInputCls}
                  />
                </div>
                </>)}
              </>
            )}
            {timeField('Čas rautu', rautTime, 'raut_time', setRautTime)}
          </div>
          {blockNotesField('rautNotes', 'Poznámky k rautu…')}
        </div>
      ),
    }),
  } : undefined

  // Polia napevno navrchu blokov jedál: deti → blok 2, špeciály + požiadavky → blok 3
  // (dospelí sú v bloku Hlavné jedlo, raut v bloku Raut; VO nemá „Deti bez jedla")
  const menuBlockSlots = details ? {
    2: (
      <div className="px-4 py-3 grid grid-cols-2 gap-3">
        {numField('guestsKidsMeal', 'Deti s jedlom')}
        {!vo && numField('guestsKidsNoMeal', 'Deti bez jedla')}
      </div>
    ),
    3: (
      <div className="px-4 py-3 flex gap-3 items-end">
        <div className="w-20 shrink-0">
          {numField('guestsSpecials', 'Špeciály')}
        </div>
        {notesField()}
      </div>
    ),
  } : undefined

  // Konfigurácia zhrnutia/kalkulácie — spoločná s dashboardom (lib/menuSummary).
  // Na lístku do kuchyne je v hlavičke čas hlavného jedla (bez hlavného jedla
  // čas rautu), čas rautu je aj v nadpise sekcie Raut. Poznámky blokov idú
  // na lístok len pri zapnutom bloku. Počet prípitkov podľa prepínačov.
  const menuSummary = details
    ? menuSummaryConfig(details, {
        printSubtitle,
        ticketInfo: ticketInfo && { ...ticketInfo, time: mainOn ? mainTime : rautTime },
        rautTime: rautOn ? rautTime : '',
        mainNotes: mainOn ? details.mainNotes : '',
        rautNotes: rautOn ? details.rautNotes : '',
        mainOn,
        rautOn,
      })
    : undefined

  async function openTemplates() {
    setShowTemplates(true)
    setTemplates(null)
    const { data, error } = await supabase
      .from('menu_templates')
      .select('*, menu_template_items(count)')
      .order('name')
    if (error) { setError(error.message); setShowTemplates(false); return }
    setTemplates(data ?? [])
  }

  // Načítanie šablóny nahradí doterajší výber kópiou položiek šablóny
  async function applyTemplate(tpl) {
    setBusy(true)
    setError('')
    const { data: tplItems, error: tErr } = await supabase
      .from('menu_template_items')
      .select('*')
      .eq('template_id', tpl.id)
    if (tErr) { setError(tErr.message); setBusy(false); return }

    const { error: delErr } = await supabase
      .from('booking_menu_items')
      .delete()
      .eq('booking_id', bookingId)
    if (delErr) { setError(delErr.message); setBusy(false); return }

    if (tplItems.length > 0) {
      const rows = tplItems.map(t => ({
        booking_id:   bookingId,
        category_id:  t.category_id,
        item_id:      t.item_id,
        item_name:    t.item_name,
        quantity:     t.quantity,
        variant_id:   t.variant_id ?? null,
        variant_name: t.variant_name ?? null,
      }))
      const { error: insErr } = await supabase.from('booking_menu_items').insert(rows)
      if (insErr) setError(insErr.message)
    }
    await supabase.from('bookings').update({ menu_created: true }).eq('id', bookingId)
    setMenuCreated(true)
    setBusy(false)
    setShowTemplates(false)
    setRefreshKey(k => k + 1)
    onGuestsChange?.()
  }

  async function handleReset() {
    if (!confirmReset) {
      setConfirmReset(true)
      clearTimeout(resetTimer.current)
      resetTimer.current = setTimeout(() => setConfirmReset(false), 4000)
      return
    }
    clearTimeout(resetTimer.current)
    setConfirmReset(false)
    setBusy(true)
    const { error } = await supabase
      .from('booking_menu_items')
      .delete()
      .eq('booking_id', bookingId)
    setBusy(false)
    if (error) { setError(error.message); return }
    setRefreshKey(k => k + 1)
  }

  // Akcie v hlavičke MENU: šablóna a vymazanie len keď je menu vytvorené; nastavenia
  // menu vždy pri úprave (tlač je v karte Sumár pre kuchyňu); zákazník nemá žiadne
  // v nízkej lište zbaľovacieho bloku (detail rezervácie) menšie tlačidlá
  const btnCls = section ? headerBtnCls.replace('w-9 h-9', 'w-8 h-8') : headerBtnCls
  const headerActions = editable && !customer && (
    <div className="flex items-center gap-1">
      {menuCreated && (
        <>
          <button
            type="button"
            onClick={openVoice}
            disabled={busy}
            title="Nadiktovať do menu hlasom"
            aria-label="Nadiktovať do menu hlasom"
            className={btnCls}
            style={{ color: '#ddeef6' }}
          >
            <IconMicrophone size={18} />
          </button>
          <button
            type="button"
            onClick={openTemplates}
            disabled={busy}
            title="Načítať šablónu / prázdne menu"
            aria-label="Načítať šablónu / prázdne menu"
            className={btnCls}
            style={{ color: '#ddeef6' }}
          >
            <IconTemplate size={18} />
          </button>
          <button
            type="button"
            onClick={handleReset}
            disabled={busy}
            title={confirmReset ? 'Naozaj vymazať všetky položky?' : 'Vymazať všetky položky menu'}
            aria-label="Vymazať všetky položky menu"
            className={`${btnCls} ${confirmReset ? 'bg-red-600 hover:bg-red-700' : ''}`}
            style={{ color: confirmReset ? '#fff' : '#ddeef6' }}
          >
            <IconEraser size={18} />
          </button>
        </>
      )}
      {!vo && (
      <Link
        to="/settings?tab=menu"
        title="Nastavenia menu (kategórie a položky)"
        aria-label="Nastavenia menu"
        className={btnCls}
        style={{ color: '#ddeef6' }}
      >
        <IconSettings size={18} />
      </Link>
      )}
    </div>
  )

  return (
    <div>
      {/* Hlavička MENU vo farbe top baru, s akciami; v detaile rezervácie
          zbaľovacia lišta (akcie len pri otvorenom bloku) */}
      {section ? (
        <SectionBar
          title="Menu"
          summary={section.summary}
          summaryAlert={section.summaryAlert}
          open={section.open}
          onToggle={section.onToggle}
          actions={headerActions || null}
        />
      ) : (
      <div className="px-4 py-2.5 flex items-center justify-between gap-2 rounded-card"
           style={{ background: '#354d5d' }}>
        <p className="text-[13px] font-bold tracking-[.18em] uppercase" style={{ color: '#ddeef6' }}>
          Menu
        </p>
        {headerActions}
      </div>
      )}

      {/* Obsah — v zbalenom bloku len skrytý (editor ostáva pripojený) */}
      <div className={section && !section.open ? 'hidden' : ''}>
      {error && (
        <p className="mx-4 mt-3 text-sm text-red-600 bg-red-50 border border-red-200 px-3 py-2 rounded-lg">
          {error}
        </p>
      )}

      {voiceSummary && (
        <VoiceMenuSummary summary={voiceSummary} onClose={() => setVoiceSummary(null)} />
      )}

      {/* Menu ešte nevytvorené → ponuka na vytvorenie */}
      {menuCreated === false && (
        editable && customer ? (
          // Zákazník začína vždy od prázdneho menu (šablóny sú naše)
          <div className="py-3">
            <button
              type="button"
              onClick={createEmptyMenu}
              disabled={busy}
              className="w-full flex items-center justify-center gap-1.5 px-4 py-3 rounded-card
                         text-sm font-bold transition-opacity hover:opacity-90 disabled:opacity-50"
              style={{ background: '#4cbfb3', color: '#0a2d2a' }}
            >
              <IconPlus size={18} stroke={2.5} /> Začať vyberať menu
            </button>
          </div>
        ) : editable ? (
          <div className="py-3">
            <button
              type="button"
              onClick={openTemplates}
              disabled={busy}
              className="w-full flex items-center justify-center gap-1.5 px-4 py-3 rounded-card
                         text-sm font-bold transition-opacity hover:opacity-90 disabled:opacity-50"
              style={{ background: '#4cbfb3', color: '#0a2d2a' }}
            >
              <IconPlus size={18} stroke={2.5} /> Vytvoriť menu
            </button>
          </div>
        ) : (
          <p className="px-4 py-4 text-sm text-gray-500">
            {customer ? 'Menu zatiaľ nie je pripravené.' : 'Menu nie je vytvorené.'}
          </p>
        )
      )}

      {menuCreated && (
        <MenuEditor
          key={refreshKey}
          table="booking_menu_items"
          ownerColumn="booking_id"
          ownerId={bookingId}
          editable={editable && !busy}
          extraBeforeBlock={menuBlockSlots}
          aboveBlock={toggleBlocks}
          hiddenBlocks={hiddenBlocksOf({ mainOn, rautOn, drinksOn: drinks })}
          summary={menuSummary}
          customerPrintTarget={customerPrintTarget}
          printMode={vo ? 'summary-a4' : 'all'}
          customerPrintTitle={vo ? 'Sumár objednávky' : undefined}
          lockedQtyBlocks={vo || customer ? VO_LOCKED_QTY_BLOCKS : undefined}
          canAddCatalog={!vo && !customer}
          canAddCustom={vo}
          showIngredients={!vo && !customer}
          showKitchen={!customer}
          onMenuChange={onMenuChange}
          reportsTarget={reportsTarget}
        />
      )}
      </div>

      {/* Výber šablóny menu */}
      {showTemplates && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm"
          onClick={e => { if (e.target === e.currentTarget && !busy) setShowTemplates(false) }}
        >
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-md mx-4 overflow-hidden
                          flex flex-col max-h-[85vh]">
            <div className="px-5 py-4 flex items-center justify-between shrink-0"
                 style={{ background: '#354d5d' }}>
              <h2 className="font-semibold text-sm" style={{ color: '#ddeef6' }}>
                Vytvoriť menu
              </h2>
              <button
                type="button"
                onClick={() => setShowTemplates(false)}
                disabled={busy}
                aria-label="Zavrieť"
                className="w-8 h-8 rounded-full flex items-center justify-center
                           bg-white/10 hover:bg-white/20 transition-colors"
              >
                <IconX size={16} style={{ color: '#ddeef6' }} />
              </button>
            </div>

            <div className="overflow-y-auto divide-y divide-gray-100 flex-1">
              {/* Hlasové zadanie — len pri vytváraní menu (vytvorené menu má
                  mikrofón v hlavičke; diktovanie pridáva, šablóna nahrádza) */}
              {menuCreated === false && (
                <button
                  type="button"
                  onClick={openVoice}
                  disabled={busy}
                  className="w-full flex items-center gap-2 px-5 py-3 text-left
                             text-sm font-bold text-[#2a8d83] hover:bg-[#eaf7f5]
                             transition-colors disabled:opacity-50"
                >
                  <IconMicrophone size={16} stroke={2.5} />
                  Nadiktovať menu
                </button>
              )}

              {/* Prázdne menu */}
              <button
                type="button"
                onClick={createEmptyMenu}
                disabled={busy}
                className="w-full flex items-center gap-2 px-5 py-3 text-left
                           text-sm font-bold text-[#2a8d83] hover:bg-[#eaf7f5]
                           transition-colors disabled:opacity-50"
              >
                <IconPlus size={16} stroke={2.5} />
                Načítať prázdne menu
              </button>

              {templates === null && (
                <p className="px-5 py-6 text-sm text-[#8aaabb] italic">Načítavam…</p>
              )}
              {templates?.length === 0 && (
                <p className="px-5 py-6 text-sm text-gray-400 text-center">
                  Zatiaľ žiadne šablóny — vytvoríte ich v Nastaveniach → Menu.
                </p>
              )}
              {templates?.map(tpl => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => applyTemplate(tpl)}
                  disabled={busy}
                  className="w-full flex items-center justify-between gap-3 px-5 py-3 text-left
                             text-sm hover:bg-gray-50 transition-colors disabled:opacity-50"
                >
                  <span className="font-medium text-gray-800">{tpl.name}</span>
                  <span className="text-xs text-gray-400 shrink-0">
                    {tpl.menu_template_items?.[0]?.count ?? 0} pol.
                  </span>
                </button>
              ))}
            </div>

            <div className="px-5 py-3 border-t border-gray-100 shrink-0">
              <p className="text-xs text-gray-400 mb-2">
                Načítanie šablóny nahradí doterajšie položky menu.
              </p>
              <button
                type="button"
                onClick={() => setShowTemplates(false)}
                disabled={busy}
                className="w-full px-4 py-2.5 border border-gray-300 text-gray-700 text-sm
                           font-medium rounded-lg hover:bg-gray-50 transition-colors"
              >
                Zrušiť
              </button>
            </div>
          </div>
        </div>
      )}

      {voiceOpen && (
        <VoiceMenuDialog voice={voice} onClose={closeVoice} />
      )}
    </div>
  )
}
