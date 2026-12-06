import { useMemo, useState } from 'react'
import {
  IconArrowBackUp, IconLoader2, IconMessage, IconPhoto, IconPlus, IconPrinter, IconX,
} from '@tabler/icons-react'
import { supabase } from '../../lib/supabase'
import { parseAmount } from '../../lib/ingredients'
import { buildMenuSections } from '../../lib/menuCalc'
import { COLD_BLOCK, detailsFromRow, drinksOnOf, hiddenBlocksOf, menuSummaryConfig } from '../../lib/menuSummary'
import { selLabel, selListPrice } from '../../lib/menuVariants'
import { SETTLEMENT_METHOD_LABEL, eurText, settlementOf } from '../../lib/settlement'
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

// Číselné pole, ktoré ukladá až pri opustení (alebo Enter). Neplatný text
// (písmená, desatinné číslo v počte, mínus kde nesmie byť) sa vráti späť.
function NumField({ value, onCommit, integer = false, negative = false, invalid = false,
                    highlight = false, className = '', label }) {
  const [draft, setDraft] = useState(null)   // null = pole sa práve neupravuje
  const shown = draft ?? numText(value)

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
                  ${invalid ? 'border-[#e5484d] bg-[#fdecec]'
                    : highlight ? 'border-[#e8c98a] bg-[#fff5e6]'
                    : 'border-gray-300 bg-white'} ${className}`}
    />
  )
}

// Riadok vyúčtovania: názov (môže sa zalomiť) · počet × cena · suma
function Row({ label, hint, children, sum, onRemove }) {
  return (
    <div className="flex items-center gap-1.5 py-1">
      <div className="flex-1 min-w-0">
        <p className="text-[13px] leading-tight text-[#3a5160]">{label}</p>
        {hint}
      </div>
      {children}
      <span className="w-[68px] shrink-0 text-right text-sm font-semibold text-[#1a2830]">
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
// Rozpis účtu podľa menu: hostia × jednotková cena (deti s jedlom × 0,7),
// studená kuchyňa s cenou zadanou tu, réžia, ďalšie položky; odpočet
// zaplatených záloh a zvyšok na doplatenie. Výpočet: settlementOf (lib/settlement).
//   booking — riadok bookings (detail ho drží v stave)
//   menu    — { categories, selections } z MenuEditoru (null = menu nie je načítané)
//   onPatch(patch) — zlúčenie zmeneného stĺpca do stavu detailu
//   onSmsSent() — odišla SMS (detail obnoví Históriu rezervácie)
// Ukladá sa hneď: jednotková cena do estimated_price (Cena na osobu),
// ostatné do bookings.settlement. Menu, lístky ani Očakávaných hostí nemení.
// Pre zákazníka: ODOSLAŤ SMS (rozpis, dlhý sa delí na viac správ), PNG a tlač
// A4 (s QR kódom na doplatok) — len keď majú všetky riadky cenu.
export default function SettlementCard({ booking, menu, onPatch, onSmsSent }) {
  const [error, setError]   = useState('')
  const [smsText, setSmsText] = useState(null)   // otvorené okno SMS
  const [busy, setBusy]     = useState(null)     // 'png' | 'a4'
  const [adding, setAdding] = useState(false)
  const [newLabel, setNewLabel]   = useState('')
  const [newAmount, setNewAmount] = useState('')

  // Položky studenej kuchyne z menu — rovnaké sekcie ako kalkulácia (zamrazené
  // menu minulej akcie aj skryté bloky rieši buildMenuSections)
  const cold = useMemo(() => {
    if (!menu || !booking.menu_created) return []
    const mainOn = booking.main_enabled !== false
    const rautOn = booking.raut_enabled !== false
    const { sections } = buildMenuSections({
      categories:   menu.categories,
      selections:   menu.selections,
      summary:      menuSummaryConfig(detailsFromRow(booking), { mainOn, rautOn }),
      hiddenBlocks: hiddenBlocksOf({ mainOn, rautOn, drinksOn: drinksOnOf(booking) }),
    })
    const sec = sections.find(s => s.block === COLD_BLOCK)
    return (sec?.items ?? []).map(({ sel, cat }) => ({
      id:        sel.id,
      label:     selLabel(sel),
      qty:       Number(sel.quantity) || 0,
      unit:      cat.qty_unit || 'ks',
      listPrice: selListPrice(sel),
    }))
  }, [menu, booking])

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

  const extras = Array.isArray(data.extras) ? data.extras : []
  const addAmount = parseEur(newAmount)
  const canAdd = newLabel.trim() !== '' && addAmount != null && addAmount !== 0

  function addExtra() {
    if (!canAdd) return
    savePart('extras', [...extras, { label: newLabel.trim(), amount: addAmount }])
    setNewLabel('')
    setNewAmount('')
    setAdding(false)
  }

  const removeExtra = i => savePart('extras', extras.filter((_, idx) => idx !== i))

  const depositAgreed = booking.deposit_amount != null ? Number(booking.deposit_amount) : null

  // ── Výstupy pre zákazníka (SMS, PNG, A4) ──
  const typeLabel = EVENT_LABEL[booking.event_type] ?? booking.event_type ?? 'Akcia'
  const hallLabel = HALL_LABEL[booking.hall] ?? booking.hall
  const phone     = cleanPhone(booking.customer_phone)
  // bez ceny by rozpis klamal; počas načítania menu chýba studená kuchyňa
  const missing   = st.missingPrice || st.missingColdPrice
  const blocked   = missing || (booking.menu_created && !menu)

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
    <div className="rounded-card bg-white border border-[#e0e8ec] overflow-hidden">
      <p className="text-[10px] text-[#8aaabb] tracking-widest uppercase px-4 pt-3 pb-1">
        Vyúčtovanie
      </p>
      <div className="px-4 pb-4">
        {/* Hostia × jednotková cena */}
        {st.guests.map(g => {
          // plnú cenu (dospelí, raut) zadáva admin, cena detí je odvodená
          const paying = g.factor === 1
          return (
            <Row
              key={g.key}
              label={g.label}
              sum={g.sum}
              hint={g.overridden && (
                <span className="flex items-center gap-1 text-[10px] text-[#a87d20]">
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
          )
        })}
        {st.missingPrice && (
          <p className="text-[11px] text-[#c53a3f]">Chýba jednotková cena (Cena na osobu).</p>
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
                  <span className="flex items-center gap-1 text-[10px] text-[#a87d20]">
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
                  <span className="block text-[10px] text-[#c53a3f]">bez ceny v cenníku</span>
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
          <Row key={`${e.label}-${i}`} label={e.label} sum={Number(e.amount)} onRemove={() => removeExtra(i)} />
        ))}

        {adding ? (
          <div className="flex items-center gap-1.5 py-1">
            <input
              autoFocus
              type="text"
              value={newLabel}
              onChange={e => setNewLabel(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') addExtra() }}
              placeholder="Názov (napr. Bar, Zľava)"
              className="flex-1 min-w-0 border border-gray-300 rounded-md px-2 py-1 text-sm
                         focus:outline-none focus:ring-2 focus:ring-[#4cbfb3]"
            />
            <input
              type="text"
              inputMode="decimal"
              value={newAmount}
              onChange={e => setNewAmount(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') addExtra() }}
              placeholder="€"
              aria-label="Suma položky (mínus = zľava)"
              className="w-[76px] shrink-0 border border-gray-300 rounded-md px-1.5 py-1 text-sm text-right
                         focus:outline-none focus:ring-2 focus:ring-[#4cbfb3]"
            />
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
              onClick={() => { setAdding(false); setNewLabel(''); setNewAmount('') }}
              title="Zrušiť"
              aria-label="Zrušiť"
              className="-mr-1 p-1 rounded text-gray-400 hover:text-gray-700 transition-colors"
            >
              <IconX size={15} />
            </button>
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
          <p className="text-[10px] text-[#9ab0ba]">Zľavu zadaj s mínusom, napr. -50.</p>
        )}

        {/* Spolu, zálohy, doplatok */}
        <div className="mt-3 pt-2 border-t border-[#eef3f6] flex items-center justify-between">
          <span className="text-sm font-semibold text-[#3a5160]">Spolu</span>
          <span className="text-sm font-bold text-[#1a2830]">{eurText(st.total)}</span>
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
              <span className="text-[15px] font-bold text-[#1a2830]">Zostáva doplatiť</span>
              <span className="text-[17px] font-bold text-[#c53a3f]">—</span>
            </>
          ) : st.remaining >= 0 ? (
            <>
              <span className="text-[15px] font-bold text-[#1a2830]">Zostáva doplatiť</span>
              <span className="text-[17px] font-bold text-[#2a8d83]">{eurText(st.remaining)}</span>
            </>
          ) : (
            <>
              <span className="text-[15px] font-bold text-[#a87d20]">Preplatok — vrátiť</span>
              <span className="text-[17px] font-bold text-[#a87d20]">{eurText(-st.remaining)}</span>
            </>
          )}
        </div>

        {/* Pre zákazníka: SMS (najväčšie), PNG, tlač A4 */}
        <div className="mt-4 space-y-2">
          {missing && (
            <p className="text-[11px] text-[#c53a3f]">
              Doplň chýbajúce ceny — potom sa vyúčtovanie dá poslať aj vytlačiť.
            </p>
          )}
          <button
            type="button"
            onClick={openSms}
            disabled={blocked || !phone}
            className="w-full py-3.5 rounded-lg flex items-center justify-center gap-2 text-sm font-bold
                       tracking-wide transition-opacity hover:opacity-90 disabled:opacity-40
                       disabled:cursor-not-allowed"
            style={{ background: '#4cbfb3', color: '#0a2d2a' }}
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
  )
}
