import { Fragment, createContext, useContext, useEffect, useMemo, useState } from 'react'
import {
  IconArrowBackUp, IconLoader2, IconMessage, IconPhoto, IconPlus, IconPrinter, IconX,
} from '@tabler/icons-react'
import { supabase } from '../../lib/supabase'
import { parseAmount } from '../../lib/ingredients'
import { SETTLEMENT_METHOD_LABEL, coldItemsOf, eurText, settlementOf } from '../../lib/settlement'
import { EVENT_LABEL } from '../../lib/eventTypes'
import { HALL_LABEL } from '../../lib/activityLog'
import { cleanPhone, settlementSmsText } from '../../lib/sms'
import { formatDateSkYear } from '../../utils/format'
import { downloadPng } from '../../utils/kitchenTicket'
import { renderSettlementPng, settlementDocOf } from '../../utils/settlementDoc'
import { settlementA4Html } from '../../utils/a4Print'
import SmsDialog from '../SmsDialog'

// Číslo do poľa: 17.5 → „17,5", prázdne → ''
const numText = v => (v == null || v === '' ? '' : String(v).replace('.', ','))

// Odvodená cena (deti × 0,7): celé bez desatinných miest, inak na centy („11,90")
const priceText = v => (Number.isInteger(v) ? String(v) : Number(v).toFixed(2).replace('.', ','))

// Text poľa → číslo (berie čiarku aj typografické mínus „−"), neplatné → null
const parseEur = v => parseAmount(String(v ?? '').replace('\u2212', '-'))

// Akcia je až zajtra a neskôr → vyúčtovanie menej výrazné: texty, sumy
// aj upozornenia (chýbajúca cena) šedé, ODOSLAŤ SMS ako bežné tlačidlo
const MutedCtx = createContext(false)
const MUTED_TEXT = 'text-[#8aa3af]'
// farba textu: bežná trieda, pri tlmenom vyúčtovaní šedá
const tone = (muted, cls) => (muted ? MUTED_TEXT : cls)

// Číselné pole, ktoré ukladá až pri opustení (alebo Enter). Neplatný text
// (písmená, desatinné číslo v počte, mínus kde nesmie byť) sa vráti späť.
function NumField({ value, onCommit, integer = false, negative = false, invalid = false,
                    highlight = false, className = '', label }) {
  const [draft, setDraft] = useState(null)   // null = pole sa práve neupravuje
  const shown = draft ?? numText(value)
  const muted = useContext(MutedCtx)

  function commit() {
    if (draft == null) return
    const text = draft.trim()
    setDraft(null)
    const n = text === '' ? null : parseEur(text)
    if (text !== '' && (n == null || (integer && !Number.isInteger(n)) || (!negative && n < 0))) return
    const cur = value == null || value === '' ? null : Number(value)
    if (n === cur) return
    onCommit(n)
  }

  return (
    <input
      type="text"
      inputMode={integer ? 'numeric' : 'decimal'}
      aria-label={label}
      value={shown}
      onFocus={e => { setDraft(shown); const el = e.target; setTimeout(() => el.select(), 0) }}
      onChange={e => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={e => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') { setDraft(null); e.currentTarget.blur() }
      }}
      className={`border rounded-md px-1.5 py-1 text-sm text-right focus:outline-none
                  focus:ring-2 focus:ring-[#4cbfb3]
                  ${muted ? `border-gray-200 bg-white ${MUTED_TEXT}`
                    : invalid ? 'border-[#e5484d] bg-[#fdecec]'
                    : highlight ? 'border-[#e8c98a] bg-[#fff5e6]'
                    : 'border-gray-300 bg-white'} ${className}`}
    />
  )
}

// Riadok vyúčtovania: názov (môže sa zalomiť) · počet × cena · suma
function Row({ label, hint, children, sum, onRemove }) {
  const muted = useContext(MutedCtx)
  return (
    <div className="flex items-center gap-1.5 py-1">
      <div className="flex-1 min-w-0">
        <p className={`text-[13px] leading-tight ${tone(muted, 'text-[#3a5160]')}`}>{label}</p>
        {hint}
      </div>
      {children}
      <span className={`w-[68px] shrink-0 text-right text-sm font-semibold ${tone(muted, 'text-[#1a2830]')}`}>
        {eurText(sum)}
      </span>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          title="Odstrániť položku"
          aria-label="Odstrániť položku"
          className="-mr-1 p-1 rounded text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors"
        >
          <IconX size={15} />
        </button>
      )}
    </div>
  )
}

const SectionTitle = ({ children }) => (
  <p className="pt-2 text-[10px] uppercase tracking-wider text-[#9ab0ba]">{children}</p>
)

// Blok „Vyúčtovanie" v detaile rezervácie (admin, nie objednávka VO).
// Rozpis účtu podľa menu: hostia × jednotková cena (deti s jedlom × 0,7,
// deti bez jedla informačne × 0 €), studená kuchyňa s cenou z cenníka,
// réžia, ďalšie položky (množstvo × jednotková cena); odpočet
// zaplatených záloh a zvyšok na doplatenie. Výpočet: settlementOf (lib/settlement).
//   booking — riadok bookings (detail ho drží v stave)
//   menu    — { categories, selections } z MenuEditoru (null = menu nie je načítané)
//   onPatch(patch) — zlúčenie zmeneného stĺpca do stavu detailu
//   onSmsSent() — odišla SMS (detail obnoví Históriu rezervácie)
//   onSummary({ remaining, missing }) — doplatok pre lištu bloku Vyúčtovanie
//     (remaining záporné = preplatok, missing = chýba cena → doplatok neurčený)
//   bare — v zbaľovacom bloku detailu: bez vlastného nadpisu „Vyúčtovanie"
//   muted — akcia je až zajtra a neskôr: všetko šedé (aj chýbajúca cena)
// Ukladá sa hneď: jednotková cena do estimated_price (Cena na osobu),
// ostatné do bookings.settlement. Menu, lístky ani Očakávaných hostí nemení.
// Pre zákazníka: ODOSLAŤ SMS (rozpis, dlhý sa delí na viac správ), PNG a tlač
// A4 (s QR kódom na doplatok) — len keď majú všetky riadky cenu.
export default function SettlementCard({
  booking, menu, onPatch, onSmsSent, onSummary, bare = false, muted = false,
}) {
  const [error, setError]   = useState('')
  const [smsText, setSmsText] = useState(null)   // otvorené okno SMS
  const [busy, setBusy]     = useState(null)     // 'png' | 'a4'
  const [adding, setAdding] = useState(false)
  const [newLabel, setNewLabel]   = useState('')
  const [newQty, setNewQty]       = useState('1')
  const [newPrice, setNewPrice]   = useState('')

  // Položky studenej kuchyne z menu (rovnaký výpočet ako vo Financiách)
  const cold = useMemo(() => coldItemsOf({
    booking, categories: menu?.categories, selections: menu?.selections,
  }), [menu, booking])

  const st   = settlementOf(booking, cold)
  const data = booking.settlement && typeof booking.settlement === 'object' ? booking.settlement : {}

  // Uloženie stĺpca (optimisticky + návrat pri chybe)
  async function save(column, value) {
    const prev = booking[column]
    setError('')
    onPatch({ [column]: value })
    const { error } = await supabase.from('bookings').update({ [column]: value }).eq('id', booking.id)
    if (error) { setError(error.message); onPatch({ [column]: prev }) }
  }

  // Časť settlement: prázdna hodnota (null, {}, []) sa z objektu vynechá
  function savePart(key, value) {
    const next = { ...data }
    const empty = value == null
      || (Array.isArray(value) ? value.length === 0 : typeof value === 'object' && !Object.keys(value).length)
    if (empty) delete next[key]
    else next[key] = value
    save('settlement', next)
  }

  // Prepis počtu: rovnaký ako v menu (alebo prázdny) = späť na počet z menu
  function saveCount(row, n) {
    const counts = { ...(data.counts ?? {}) }
    if (n == null || n === row.menuCount) delete counts[row.key]
    else counts[row.key] = n
    savePart('counts', counts)
  }

  // Prepis ceny studenej kuchyne pre túto akciu: rovnaká ako v cenníku (alebo
  // prázdna) = späť na cenník; prepisy už odobratých položiek sa zahodia
  function saveColdPrice(row, n) {
    const ids = new Set(cold.map(c => c.id))
    const prices = Object.fromEntries(Object.entries(data.cold ?? {}).filter(([k]) => ids.has(k)))
    if (n == null || n === row.listPrice) delete prices[row.id]
    else prices[row.id] = n
    savePart('cold', prices)
  }

  // Ďalšie položky: množstvo × jednotková cena (mínusová cena = zľava).
  // Ukladajú sa v tvare { label, qty, price } (staršie { label, amount }
  // prevedie extrasOf na 1 × amount a pri prvej zmene sa prepíšu).
  const extras    = st.extras
  const plain     = list => list.map(({ label, qty, price }) => ({ label, qty, price }))
  const addQty    = parseEur(newQty)
  const addPrice  = parseEur(newPrice)
  const addValid  = addQty != null && addQty > 0 && addPrice != null && addPrice !== 0
  const canAdd    = newLabel.trim() !== '' && addValid

  function resetAdd() {
    setNewLabel('')
    setNewQty('1')
    setNewPrice('')
    setAdding(false)
  }

  function addExtra() {
    if (!canAdd) return
    savePart('extras', [...plain(extras), { label: newLabel.trim(), qty: addQty, price: addPrice }])
    resetAdd()
  }

  const saveExtra   = (i, patch) => savePart('extras', plain(extras.map((e, idx) => (idx === i ? { ...e, ...patch } : e))))
  const removeExtra = i => savePart('extras', plain(extras.filter((_, idx) => idx !== i)))

  const depositAgreed = booking.deposit_amount != null ? Number(booking.deposit_amount) : null

  // ── Výstupy pre zákazníka (SMS, PNG, A4) ──
  const typeLabel = EVENT_LABEL[booking.event_type] ?? booking.event_type ?? 'Akcia'
  const hallLabel = HALL_LABEL[booking.hall] ?? booking.hall
  const phone     = cleanPhone(booking.customer_phone)
  // bez ceny by rozpis klamal; počas načítania menu chýba studená kuchyňa
  const missing   = st.missingPrice || st.missingColdPrice
  const blocked   = missing || (booking.menu_created && !menu)

  // Doplatok pre lištu bloku (detail rezervácie)
  useEffect(() => {
    onSummary?.({ remaining: st.remaining, missing })
  }, [st.remaining, missing]) // eslint-disable-line react-hooks/exhaustive-deps

  const openSms = () => setSmsText(settlementSmsText({ typeLabel, dateISO: booking.date, hallLabel, st }))
  const docOf   = () => settlementDocOf({ booking, st, typeLabel, hallLabel })

  async function makePng() {
    setBusy('png')
    setError('')
    try {
      downloadPng(await renderSettlementPng(await docOf()), `${booking.date}_vyuctovanie.png`)
    } catch (e) {
      setError(`PNG sa nepodarilo vytvoriť: ${e.message}`)
    } finally {
      setBusy(null)
    }
  }

  // Okno tlače sa otvorí hneď pri ťuknutí (po await by ho prehliadač
  // zablokoval), obsah sa doň zapíše po vytvorení QR kódu
  async function printA4() {
    const win = window.open('', '_blank')
    if (!win) { setError('Prehliadač zablokoval okno tlače.'); return }
    win.document.write('<p style="font-family:sans-serif;padding:24px;color:#5d7d8e">Pripravujem…</p>')
    win.document.close()
    setBusy('a4')
    setError('')
    try {
      const html = settlementA4Html(await docOf())
      win.document.open()
      win.document.write(html)
      win.document.close()
      win.focus()
      win.print()
    } catch (e) {
      win.close()
      setError(`Tlač sa nepodarila: ${e.message}`)
    } finally {
      setBusy(null)
    }
  }

  return (
    <MutedCtx.Provider value={muted}>
    <div className="rounded-card bg-white border border-[#e0e8ec] overflow-hidden">
      {!bare && (
        <p className="text-[10px] text-[#8aaabb] tracking-widest uppercase px-4 pt-3 pb-1">
          Vyúčtovanie
        </p>
      )}
      <div className={`px-4 pb-4 ${bare ? 'pt-2' : ''}`}>
        {/* Hostia × jednotková cena */}
        {st.guests.map(g => {
          // plnú cenu (dospelí, raut) zadáva admin, cena detí je odvodená
          const paying = g.factor === 1
          return (
            <Fragment key={g.key}>
              <Row
                label={g.label}
                sum={g.sum}
                hint={g.overridden && (
                  <span className={`flex items-center gap-1 text-[10px] ${tone(muted, 'text-[#a87d20]')}`}>
                    v menu {g.menuCount}
                    <button
                      type="button"
                      onClick={() => saveCount(g, null)}
                      title="Vrátiť počet z menu"
                      aria-label="Vrátiť počet z menu"
                      className="p-0.5 rounded hover:bg-[#fff5e6]"
                    >
                      <IconArrowBackUp size={12} />
                    </button>
                  </span>
                )}
              >
                <NumField
                  label={`Počet — ${g.label}`}
                  value={g.count}
                  integer
                  negative={g.key === 'rautExtra'}
                  highlight={g.overridden}
                  onCommit={n => saveCount(g, n)}
                  className="w-11 shrink-0"
                />
                <span className="text-xs text-[#9ab0ba]">×</span>
                {paying ? (
                  <NumField
                    label="Jednotková cena"
                    value={st.price}
                    invalid={st.missingPrice}
                    onCommit={n => save('estimated_price', n)}
                    className="w-[60px] shrink-0"
                  />
                ) : (
                  <span className="w-[60px] shrink-0 text-right text-sm text-[#6a8898]">
                    {priceText(g.unitPrice)}
                  </span>
                )}
                <span className="text-xs text-[#9ab0ba]">€</span>
              </Row>
              {/* Deti bez jedla — len informačne, menším písmom a za 0 € */}
              {g.key === 'kidsMeal' && st.kidsNoMeal > 0 && (
                <div className="flex items-center gap-1.5 -mt-0.5 pb-1 text-[11px] text-[#9ab0ba]">
                  <span className="flex-1 min-w-0">Deti bez jedla</span>
                  <span className="w-11 shrink-0 text-right pr-[7px]">{st.kidsNoMeal}</span>
                  <span>×</span>
                  <span className="w-[60px] shrink-0 text-right pr-[7px]">0</span>
                  <span>€</span>
                  <span className="w-[68px] shrink-0 text-right">0 €</span>
                </div>
              )}
            </Fragment>
          )
        })}
        {/* Raut v kg — kilá z menu × cena za kg (zadáva sa len tu) */}
        {st.kg && (
          <Row
            label="Raut v kg"
            sum={st.kg.sum}
            hint={st.kg.overridden && (
              <span className={`flex items-center gap-1 text-[10px] ${tone(muted, 'text-[#a87d20]')}`}>
                v menu {numText(st.kg.menuCount)} kg
                <button
                  type="button"
                  onClick={() => saveCount(st.kg, null)}
                  title="Vrátiť kilá z menu"
                  aria-label="Vrátiť kilá z menu"
                  className="p-0.5 rounded hover:bg-[#fff5e6]"
                >
                  <IconArrowBackUp size={12} />
                </button>
              </span>
            )}
          >
            <NumField
              label="Kilá rautu"
              value={st.kg.count}
              highlight={st.kg.overridden}
              onCommit={n => saveCount(st.kg, n)}
              className="w-11 shrink-0"
            />
            <span className="text-xs text-[#9ab0ba]">×</span>
            <NumField
              label="Cena za kg"
              value={st.kg.unitPrice}
              invalid={st.kgOnly && st.missingPrice}
              onCommit={n => savePart('kgPrice', n)}
              className="w-[60px] shrink-0"
            />
            <span className="text-xs text-[#9ab0ba]">€</span>
          </Row>
        )}
        {st.missingPrice && (
          <p className={`text-[11px] ${tone(muted, 'text-[#c53a3f]')}`}>
            {st.kgOnly ? 'Chýba cena na osobu aj cena za kg.' : 'Chýba jednotková cena (Cena na osobu).'}
          </p>
        )}

        {/* Studená kuchyňa — počet z menu, cena z cenníka (Nastavenia → Menu);
            prepísaná platí len pre túto akciu */}
        {st.cold.length > 0 && (
          <>
            <SectionTitle>Studená kuchyňa</SectionTitle>
            {st.cold.map(c => (
              <Row
                key={c.id}
                label={c.label}
                sum={c.sum}
                hint={c.overridden ? (
                  <span className={`flex items-center gap-1 text-[10px] ${tone(muted, 'text-[#a87d20]')}`}>
                    v cenníku {c.listPrice != null ? eurText(c.listPrice) : 'bez ceny'}
                    <button
                      type="button"
                      onClick={() => saveColdPrice(c, null)}
                      title="Vrátiť cenu z cenníka"
                      aria-label="Vrátiť cenu z cenníka"
                      className="p-0.5 rounded hover:bg-[#fff5e6]"
                    >
                      <IconArrowBackUp size={12} />
                    </button>
                  </span>
                ) : c.listPrice == null && (
                  <span className={`block text-[10px] ${tone(muted, 'text-[#c53a3f]')}`}>bez ceny v cenníku</span>
                )}
              >
                <span className="shrink-0 text-right text-sm text-[#6a8898] whitespace-nowrap">
                  {numText(c.qty)} {c.unit}
                </span>
                <span className="text-xs text-[#9ab0ba]">×</span>
                <NumField
                  label={`Cena — ${c.label}`}
                  value={c.unitPrice}
                  invalid={c.unitPrice == null}
                  highlight={c.overridden}
                  onCommit={n => saveColdPrice(c, n)}
                  className="w-[60px] shrink-0"
                />
                <span className="text-xs text-[#9ab0ba]">€</span>
              </Row>
            ))}
          </>
        )}

        {/* Réžia + ďalšie položky */}
        <SectionTitle>Ďalšie</SectionTitle>
        <Row label="Réžia" sum={st.overhead ?? 0}>
          <NumField
            label="Réžia"
            value={st.overhead}
            onCommit={n => savePart('overhead', n)}
            className="w-[76px] shrink-0"
          />
          <span className="text-xs text-[#9ab0ba]">€</span>
        </Row>
        {extras.map((e, i) => (
          <Row key={`${e.label}-${i}`} label={e.label} sum={e.sum} onRemove={() => removeExtra(i)}>
            <NumField
              label={`Množstvo — ${e.label}`}
              value={e.qty}
              onCommit={n => { if (n != null && n > 0) saveExtra(i, { qty: n }) }}
              className="w-11 shrink-0"
            />
            <span className="text-xs text-[#9ab0ba]">×</span>
            <NumField
              label={`Jednotková cena — ${e.label}`}
              value={e.price}
              negative
              onCommit={n => { if (n != null && n !== 0) saveExtra(i, { price: n }) }}
              className="w-[60px] shrink-0"
            />
            <span className="text-xs text-[#9ab0ba]">€</span>
          </Row>
        ))}

        {adding ? (
          <div className="py-1 space-y-1.5">
            <input
              autoFocus
              type="text"
              value={newLabel}
              onChange={e => setNewLabel(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') addExtra() }}
              placeholder="Názov (napr. Víno, Zľava)"
              className="w-full border border-gray-300 rounded-md px-2 py-1 text-sm
                         focus:outline-none focus:ring-2 focus:ring-[#4cbfb3]"
            />
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                inputMode="decimal"
                value={newQty}
                onChange={e => setNewQty(e.target.value)}
                onFocus={e => e.target.select()}
                onKeyDown={e => { if (e.key === 'Enter') addExtra() }}
                aria-label="Množstvo"
                className="w-11 shrink-0 border border-gray-300 rounded-md px-1.5 py-1 text-sm text-right
                           focus:outline-none focus:ring-2 focus:ring-[#4cbfb3]"
              />
              <span className="text-xs text-[#9ab0ba]">×</span>
              <input
                type="text"
                inputMode="decimal"
                value={newPrice}
                onChange={e => setNewPrice(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') addExtra() }}
                placeholder="cena"
                aria-label="Jednotková cena (mínus = zľava)"
                className="w-[60px] shrink-0 border border-gray-300 rounded-md px-1.5 py-1 text-sm text-right
                           focus:outline-none focus:ring-2 focus:ring-[#4cbfb3]"
              />
              <span className="text-xs text-[#9ab0ba]">€</span>
              <span className={`flex-1 min-w-0 text-right text-sm font-semibold ${tone(muted, 'text-[#1a2830]')}`}>
                {addValid ? eurText(Math.round(addQty * addPrice * 100) / 100) : ''}
              </span>
              <button
                type="button"
                onClick={addExtra}
                disabled={!canAdd}
                className="shrink-0 px-2.5 py-1 rounded-md text-xs font-bold transition-opacity
                           hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
                style={{ background: '#4cbfb3', color: '#0a2d2a' }}
              >
                Pridať
              </button>
              <button
                type="button"
                onClick={resetAdd}
                title="Zrušiť"
                aria-label="Zrušiť"
                className="-mr-1 p-1 rounded text-gray-400 hover:text-gray-700 transition-colors"
              >
                <IconX size={15} />
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="mt-1 flex items-center gap-1 text-xs font-semibold text-[#2a8d83] hover:underline"
          >
            <IconPlus size={14} /> Pridať položku
          </button>
        )}
        {adding && (
          <p className="text-[10px] text-[#9ab0ba]">Zľavu zadaj s mínusovou cenou, napr. 1 × -50.</p>
        )}

        {/* Spolu, zálohy, doplatok */}
        <div className="mt-3 pt-2 border-t border-[#eef3f6] flex items-center justify-between">
          <span className={`text-sm font-semibold ${tone(muted, 'text-[#3a5160]')}`}>Spolu</span>
          <span className={`text-sm font-bold ${tone(muted, 'text-[#1a2830]')}`}>{eurText(st.total)}</span>
        </div>

        {st.payments.length > 0 ? (
          st.payments.map((p, i) => (
            <div key={`${p.date}-${i}`} className="flex items-center justify-between py-0.5">
              <span className="text-[13px] text-[#6a8898]">
                Záloha {p.date ? formatDateSkYear(p.date) : ''}
                {p.method ? ` · ${SETTLEMENT_METHOD_LABEL[p.method] ?? p.method}` : ''}
              </span>
              <span className="text-sm text-[#6a8898]">−{eurText(Number(p.amount) || 0)}</span>
            </div>
          ))
        ) : (
          <p className="py-0.5 text-[13px] text-[#9ab0ba]">
            {depositAgreed > 0
              ? `Dohodnutá záloha ${eurText(depositAgreed)} — zatiaľ nezaplatená`
              : depositAgreed === 0 ? 'Bez zálohy' : 'Žiadna zaplatená záloha'}
          </p>
        )}

        <div className="mt-2 pt-2 border-t border-[#eef3f6] flex items-center justify-between">
          {st.missingPrice ? (
            // bez ceny sa doplatok nedá určiť (inak by zálohy vyzerali ako preplatok)
            <>
              <span className={`text-[15px] font-bold ${tone(muted, 'text-[#1a2830]')}`}>Zostáva doplatiť</span>
              <span className={`text-[17px] font-bold ${tone(muted, 'text-[#c53a3f]')}`}>—</span>
            </>
          ) : st.remaining >= 0 ? (
            <>
              <span className={`text-[15px] font-bold ${tone(muted, 'text-[#1a2830]')}`}>Zostáva doplatiť</span>
              <span className={`text-[17px] font-bold ${tone(muted, 'text-[#2a8d83]')}`}>{eurText(st.remaining)}</span>
            </>
          ) : (
            <>
              <span className={`text-[15px] font-bold ${tone(muted, 'text-[#a87d20]')}`}>Preplatok — vrátiť</span>
              <span className={`text-[17px] font-bold ${tone(muted, 'text-[#a87d20]')}`}>{eurText(-st.remaining)}</span>
            </>
          )}
        </div>

        {/* Pre zákazníka: SMS (najväčšie), PNG, tlač A4 */}
        <div className="mt-4 space-y-2">
          {missing && (
            <p className={`text-[11px] ${tone(muted, 'text-[#c53a3f]')}`}>
              Doplň chýbajúce ceny — potom sa vyúčtovanie dá poslať aj vytlačiť.
            </p>
          )}
          <button
            type="button"
            onClick={openSms}
            disabled={blocked || !phone}
            className={`w-full py-3.5 rounded-lg flex items-center justify-center gap-2 text-sm font-bold
                       tracking-wide transition-opacity hover:opacity-90 disabled:opacity-40
                       disabled:cursor-not-allowed
                       ${muted ? 'border border-[#d5e2e9] bg-white text-[#6a8898]' : ''}`}
            style={muted ? undefined : { background: '#4cbfb3', color: '#0a2d2a' }}
          >
            <IconMessage size={18} />
            ODOSLAŤ SMS
          </button>
          {!phone && (
            <p className="text-[11px] text-[#9ab0ba]">Rezervácia nemá telefónne číslo — SMS sa nedá poslať.</p>
          )}
          <div className="grid grid-cols-2 gap-2">
            {[
              { key: 'png', label: 'Vytvoriť PNG', Icon: IconPhoto,   onClick: makePng,
                title: 'Vyúčtovanie ako obrázok (stiahne sa)' },
              { key: 'a4',  label: 'Tlač A4',      Icon: IconPrinter, onClick: printA4,
                title: 'Vyúčtovanie na A4 (tlačiareň alebo PDF)' },
            ].map(({ key, label, Icon, onClick, title }) => (
              <button
                key={key}
                type="button"
                onClick={onClick}
                disabled={blocked || busy != null}
                title={title}
                className="h-10 rounded-lg border border-[#d5e2e9] bg-white text-[#3a5160] text-xs font-bold
                           flex items-center justify-center gap-1.5 transition-colors hover:bg-[#eaf4f2]
                           disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {busy === key ? <IconLoader2 size={16} className="animate-spin" /> : <Icon size={16} />}
                {label}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <p className="mt-3 text-sm text-red-600 bg-red-50 border border-red-200 px-3 py-2 rounded-lg">
            {error}
          </p>
        )}
      </div>

      {smsText != null && (
        <SmsDialog
          title="SMS s vyúčtovaním"
          phone={phone}
          text={smsText}
          bookingId={booking.id}
          customerName={booking.customer_name}
          kind="settlement"
          split
          onClose={() => setSmsText(null)}
          onSent={() => onSmsSent?.()}
        />
      )}
    </div>
    </MutedCtx.Provider>
  )
}
