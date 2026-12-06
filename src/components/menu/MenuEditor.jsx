import { Fragment, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  IconAlertTriangle, IconArrowLeft, IconCheck, IconChevronRight, IconMinus, IconPhoto, IconPlus, IconPrinter,
  IconReceipt, IconSettings, IconTag, IconX,
} from '@tabler/icons-react'
import { supabase } from '../../lib/supabase'
import {
  groupVariantsByItem, incompleteMessage, needsVariant, selLabel, variantGroupLabel,
} from '../../lib/menuVariants'
import {
  SOUP_CATEGORY, SPECIAL_SOUP_CATEGORY, buildMenuSections, calcCount, calcLine, fmtQty, sectionHeadCount,
} from '../../lib/menuCalc'
import {
  buildKitchenTicket, buildRautLabels, buildSalaTicket, buildSummaryTicket, downloadPng, renderKitchenA5,
  renderKitchenPng, renderKitchenTickets, renderRautLabels, renderSalaA5, renderSummaryTicket,
} from '../../utils/kitchenTicket'
import { COLD_BLOCK } from '../../lib/menuSummary'
import TicketPreview from './TicketPreview'
import ItemPriceDialog from './ItemPriceDialog'
import MenuSettings from '../settings/MenuSettings'
import IngredientCalcCard from './IngredientCalcCard'
import Segmented from '../Segmented'

const esc = s => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// Strana A5 otočená o 90° v smere hodín (na šírku) — vrch strany je pri pravom
// okraji. Presná matica (bez sínusov), body sa len presunú, nič sa nerozmaže.
function rotateA5(page) {
  const c = document.createElement('canvas')
  c.width = page.height
  c.height = page.width
  const ctx = c.getContext('2d')
  ctx.setTransform(0, 1, -1, 0, c.width, 0)
  ctx.drawImage(page, 0, 0)
  return c
}

// Predvolené množstvo pri pridaní položky: 1, orezané do rozsahu kategórie
function defaultQty(cat) {
  if (cat.qty_step == null) return 1
  return Math.min(Math.max(1, Number(cat.qty_min)), Number(cat.qty_max))
}

// Stĺpce výberu: k riadku sa doťahuje živý názov položky (+ nastavenie
// variantov) a názov zvoleného variantu
const SEL_COLS =
  '*, menu_items(name, category_id, has_variants, variant_group_name, price), variant:menu_item_variants(name)'

// Stmavenie hex farby (×factor) — pásik vo výbere nech je výraznejší
function darken(hex, f = 0.6) {
  const n = parseInt(hex.slice(1), 16)
  const r = Math.round(((n >> 16) & 255) * f)
  const g = Math.round(((n >> 8)  & 255) * f)
  const b = Math.round(( n        & 255) * f)
  return `rgb(${r}, ${g}, ${b})`
}

// Štítok vlastnej položky — dopísaná textom, nie je v katalógu (VO)
function CustomBadge() {
  return (
    <span
      title="Dopísaná položka — nie je v katalógu"
      className="shrink-0 text-[10px] font-semibold text-[#a87d20] bg-[#fdf3dc] rounded px-1 py-px"
    >
      vlastná
    </span>
  )
}

const X_BTN = `w-8 h-8 shrink-0 rounded-lg bg-[#cc8e8e] flex items-center justify-center
  text-white hover:bg-[#bd7c7c] active:bg-[#ad6b6b] transition-colors`

// Editor menu — kategórie ako klikateľné pásiky, okno výberu položiek,
// množstvá ako v košíku. Zmeny sa ukladajú okamžite (bez Uložiť).
// Generický nad „vlastníkom" výberov: menu rezervácie (booking_menu_items /
// booking_id) aj šablóna menu (menu_template_items / template_id).
// extraBeforeBlock: { [číslo bloku]: ReactNode } — vloží sa navrch daného bloku.
// aboveBlock: { [číslo bloku]: ReactNode } — samostatne nad kartou bloku (aj keď je skrytý).
// hiddenBlocks: [čísla blokov] — skryté v menu, kalkulácii aj tlači (napr. vypnutý
//   raut); vybraté položky v nich ostávajú uložené.
// summary: konfigurácia zhrnutia (sekcie podľa blokov + množstvá); null = jednoduché zhrnutie
// customerPrintTarget: DOM prvok, kam sa vykreslí blok „Zhrnutie pre zákazníka"
//   (v detaile rezervácie úplne naspodu, pod prístupom zákazníka)
// printMode: 'all' | 'summary-a4' — len tlač zhrnutia na A4 (objednávky VO)
// customerPrintTitle: nadpis bloku zhrnutia a tlače (predvolene „Zhrnutie pre zákazníka")
// lockedQtyBlocks: [čísla blokov] — množstvá len na čítanie (VO nemení kg rautu)
// canAddCatalog: false = v okne výberu sa nedá pridať nová položka do katalógu
//   ani otvoriť nastavenia kategórie (koliesko) — VO
// canAddCustom: true = (bez katalógu) v okne výberu sa dá dopísať vlastná položka —
//   len text v tomto menu (item_id = null), do katalógu ju pridá admin (VO)
// showIngredients: true = pod Sumárom pre kuchyňu karta Kalkulácia surovín tohto
//   menu (detail rezervácie; VO nie — suroviny a receptúry sú naše)
// showKitchen: false = bez karty Sumár pre kuchyňu (množstvá a tlač) — zákazník
// onMenuChange({ categories, selections, incomplete }): aktuálny katalóg kategórií,
//   výbery a počet nedokončených položiek pre rodiča (detail rezervácie — studená
//   kuchyňa vo Vyúčtovaní, zhrnutie v lište Menu); hlási sa po načítaní a po
//   každej zmene výberu, null keď editor zmizne
// reportsTarget: DOM uzol bloku Prehľady v detaile rezervácie — Sumár pre kuchyňu,
//   Kalkulácia surovín a Zhrnutie pre zákazníka sa vykreslia tam pod prepínačom
//   kariet (namiesto pod menu a do customerPrintTarget)
export default function MenuEditor({
  table, ownerColumn, ownerId, editable, extraBeforeBlock, aboveBlock, hiddenBlocks, summary,
  customerPrintTarget, printMode = 'all', customerPrintTitle, lockedQtyBlocks, canAddCatalog = true,
  canAddCustom = false, showIngredients = false, showKitchen = true, onMenuChange, reportsTarget,
}) {
  const [categories, setCategories] = useState([])
  const [items, setItems]           = useState([])   // aktívne položky katalógu
  const [variants, setVariants]     = useState([])   // aktívne možnosti variantov
  const [selections, setSelections] = useState([])
  const [loading, setLoading]       = useState(true)
  const [error, setError]           = useState('')
  const [pickerCatId, setPickerCatId] = useState(null)
  // Okno výberu: 'select' = výber položiek, 'settings' = nastavenia kategórie (koliesko)
  const [pickerView, setPickerView]   = useState('select')
  // Karta Kalkulácia surovín — zvýšením sa receptúry načítajú znova
  const [recipesKey, setRecipesKey]   = useState(0)
  // Pridanie novej položky do katalógu (alebo vlastnej položky) priamo z výberu
  const [newItemName, setNewItemName] = useState('')
  const [addingItem, setAddingItem]   = useState(false)
  // Náhľad lístka pre termotlačiareň { title, ticket, render, file }, null = zavretý
  const [ticketPreview, setTicketPreview] = useState(null)
  // Nová položka studenej kuchyne čaká na cenu — okno ItemPriceDialog { cat, name }
  const [pricePrompt, setPricePrompt] = useState(null)
  // Karta v bloku Prehľady (reportsTarget): 'kitchen' | 'ingredients' | 'customer'
  const [reportTab, setReportTab] = useState('kitchen')

  // Katalóg a výbery tohto menu (aj po návrate z nastavení kategórie —
  // názvy, varianty a porcie sa mohli zmeniť)
  function loadAll() {
    return Promise.all([
      supabase.from('menu_categories').select('*').order('block').order('position'),
      supabase.from('menu_items').select('*').is('archived_at', null).order('position'),
      supabase.from('menu_item_variants').select('*').is('archived_at', null).order('position'),
      supabase.from(table)
        .select(SEL_COLS)
        .eq(ownerColumn, ownerId)
        .order('created_at'),
    ]).then(([c, i, v, s]) => {
      const err = c.error || i.error || v.error || s.error
      if (err) { setError(err.message); setLoading(false); return }
      setCategories(c.data ?? [])
      setItems(i.data ?? [])
      setVariants(v.data ?? [])
      setSelections(s.data ?? [])
      setLoading(false)
    })
  }

  useEffect(() => { loadAll() }, [table, ownerColumn, ownerId])

  // Výber a katalóg pre rodiča (onMenuChange) — aj optimistické zmeny množstva
  useEffect(() => {
    if (!loading) onMenuChange?.({ categories, selections, incomplete: incomplete.length })
  }, [loading, categories, selections]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onMenuChange?.(null), []) // eslint-disable-line react-hooks/exhaustive-deps

  // Pri otvorení/zatvorení výberu vyčisti rozpísaný názov novej položky
  // a vráť okno na výber
  useEffect(() => { setNewItemName(''); setPickerView('select') }, [pickerCatId])

  // Z nastavení kategórie späť na výber — katalóg sa načíta znova
  // (aj receptúry pre kartu Kalkulácia surovín)
  async function backToPicker() {
    await loadAll()
    setRecipesKey(k => k + 1)
    setPickerView('select')
  }

  // Výbery po kategóriách a sekciách — spoločné so sumárom jedál (lib/menuCalc).
  // Výbery v skrytých blokoch sa nezobrazujú, nepočítajú ani netlačia.
  // menuCats = katalóg, pri zamrazenom menu (akcia už prebehla) s kategóriami v čase akcie
  const { selsByCat, activeSelections, visibleCats, sections: summarySections, categories: menuCats } =
    buildMenuSections({ categories, selections, summary, hiddenBlocks })

  // Možnosti variantov podľa položky + nedokončené výbery (zaškrtnutá
  // položka s variantmi, ktorá zatiaľ nemá zvolený variant)
  const variantsByItem = groupVariantsByItem(variants)
  const incomplete = activeSelections.filter(sel => needsVariant(sel, variantsByItem))

  // Reálne vykreslené kategórie (v read-only sa prázdne vynechávajú) —
  // potrebné na oddeľovač medzi blokmi
  const renderCats = visibleCats.filter(c => editable || (selsByCat[c.id]?.length > 0))

  const pickerCat = pickerCatId ? menuCats.find(c => c.id === pickerCatId) : null
  // Vlastná položka (VO) sa nad limit kategórie nepridá — do katalógu áno
  const customFull = !canAddCatalog && pickerCat?.max_items != null &&
    (selsByCat[pickerCat.id] ?? []).length >= pickerCat.max_items

  // Vráti true, keď sa výber uložil
  async function addItem(cat, item) {
    const { data, error } = await supabase
      .from(table)
      .insert({
        [ownerColumn]: ownerId,
        category_id:   cat.id,
        item_id:       item.id,
        item_name:     item.name,
        quantity:      defaultQty(cat),
      })
      .select(SEL_COLS)
      .single()
    if (error) { setError(error.message); return false }
    setSelections(s => [...s, data])
    return true
  }

  // Nová položka do katalógu (menu_items) pre práve otvorenú kategóriu.
  // Zaradí sa na koniec kategórie a hneď sa predvyberie do tohto menu,
  // ak to limit kategórie dovolí.
  // Studená kuchyňa: položka vznikne až po zadaní ceny (okno ItemPriceDialog).
  async function addCatalogItem(e) {
    e.preventDefault()
    const name = newItemName.trim()
    if (!name || !pickerCat) return
    if (pickerCat.block === COLD_BLOCK) { setPricePrompt({ cat: pickerCat, name }); return }
    await createCatalogItem(pickerCat, name, null)
  }

  async function createCatalogItem(cat, name, price) {
    setAddingItem(true)
    const catItems = items.filter(i => i.category_id === cat.id)
    const position = Math.max(0, ...catItems.map(i => i.position)) + 1
    const { data, error } = await supabase
      .from('menu_items')
      .insert({ category_id: cat.id, name, position, ...(price != null ? { price } : {}) })
      .select()
      .single()
    if (error) { setError(error.message); setAddingItem(false); return }
    setItems(is => [...is, data])
    setNewItemName('')
    const limitFull = cat.max_items != null &&
      (selsByCat[cat.id] ?? []).length >= cat.max_items
    if (!limitFull) await addItem(cat, data)
    setAddingItem(false)
  }

  // Vlastná položka (VO) — len text v tomto menu, katalóg sa nemení
  async function addCustomItem(e) {
    e.preventDefault()
    const name = newItemName.trim()
    if (!name || !pickerCat) return
    setAddingItem(true)
    if (await addItem(pickerCat, { id: null, name })) setNewItemName('')
    setAddingItem(false)
  }

  // Zvolený variant — vždy práve jeden (radio), ukladá sa okamžite
  // so snapshotom názvu. Optimisticky + rollback pri chybe.
  async function setVariant(sel, variant) {
    if (sel.variant_id === variant.id) return
    const prev = {
      variant_id:   sel.variant_id ?? null,
      variant_name: sel.variant_name ?? null,
      variant:      sel.variant ?? null,
    }
    setSelections(s => s.map(x => x.id === sel.id
      ? { ...x, variant_id: variant.id, variant_name: variant.name, variant: { name: variant.name } }
      : x))
    const { error } = await supabase
      .from(table)
      .update({ variant_id: variant.id, variant_name: variant.name })
      .eq('id', sel.id)
    if (error) {
      setError(error.message)
      setSelections(s => s.map(x => x.id === sel.id ? { ...x, ...prev } : x))
    }
  }

  async function removeSelection(sel) {
    setSelections(s => s.filter(x => x.id !== sel.id))
    const { error } = await supabase.from(table).delete().eq('id', sel.id)
    if (error) { setError(error.message); setSelections(s => [...s, sel]) }
  }

  // Najnižšie množstvo pri stepovaní — na nulu sa mínusom nedá dostať,
  // položka sa odoberá len krížikom
  function minQty(cat) {
    const min = Number(cat.qty_min)
    return min > 0 ? min : Number(cat.qty_step)
  }

  // Uloženie množstva (optimisticky + rollback pri chybe)
  async function saveQty(sel, next) {
    if (next === Number(sel.quantity)) return
    const prev = sel.quantity
    setSelections(s => s.map(x => x.id === sel.id ? { ...x, quantity: next } : x))
    const { error } = await supabase
      .from(table)
      .update({ quantity: next })
      .eq('id', sel.id)
    if (error) {
      setError(error.message)
      setSelections(s => s.map(x => x.id === sel.id ? { ...x, quantity: prev } : x))
    }
  }

  function changeQty(sel, cat, dir) {
    const step = Number(cat.qty_step)
    const next = Math.round((Number(sel.quantity) + dir * step) * 100) / 100
    if (next > Number(cat.qty_max) || next < minQty(cat)) return
    saveQty(sel, next)
  }

  // Zadanie množstva z klávesnice — počas písania drží draft, commit pri opustení
  const [qtyDraft, setQtyDraft] = useState({})

  function commitQty(sel, cat) {
    const raw = qtyDraft[sel.id]
    setQtyDraft(d => { const n = { ...d }; delete n[sel.id]; return n })
    if (raw == null || raw === '') return
    let n = Number(String(raw).replace(',', '.'))
    if (!Number.isFinite(n)) return
    const step = Number(cat.qty_step)
    n = Math.round(n / step) * step
    n = Math.min(Math.max(n, minQty(cat)), Number(cat.qty_max))
    n = Math.round(n * 100) / 100
    saveQty(sel, n)
  }

  const hasAnySelection = activeSelections.length > 0

  // Reálne vykreslené čísla blokov (v poradí)
  const blockNums = [...new Set(renderCats.map(c => c.block))]
  // Poradie kariet aj s obsahom nad blokom (aboveBlock), ktorý ostáva aj pri skrytom bloku
  const slotBlocks = [...new Set([...blockNums, ...Object.keys(aboveBlock ?? {}).map(Number)])]
    .sort((a, b) => a - b)

  // Zoskupenie sekcií do riadkov — pár blokov (napr. 4+5) ide vedľa seba
  function buildRows(sections) {
    const pair = summary?.pairBlocks
    if (!pair) return sections.map(s => [s])
    const rows = []
    const used = new Set()
    for (const sec of sections) {
      if (used.has(sec.block)) continue
      if (sec.block === pair[0]) {
        const second = sections.find(s => s.block === pair[1])
        if (second) { rows.push([sec, second]); used.add(pair[1]); continue }
      }
      if (sec.block === pair[1] && sections.some(s => s.block === pair[0])) continue
      rows.push([sec])
    }
    return rows
  }

  // Obsah jednej sekcie kalkulácie (nadpis + položky so stĺpcami)
  function renderCalcSectionInner(sec) {
    const title = summary.titles?.[sec.block]
    const count = summary.calc.countByBlock?.[sec.block]  // ním sa násobí porcia
    const head = sectionHeadCount(summary, sec.block)     // počet osôb v nadpise
    return (
      <>
        {title && (
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#5d7d8e] mb-1">
            {sec.block}. {title}
            {head != null && (
              <span className="normal-case font-medium text-[#9ab0ba]"> — pre {head} osôb</span>
            )}
          </p>
        )}
        {sec.items.map(({ sel, cat }) => {
          // Výpočet zdieľa s lístkom do kuchyne (lib/menuCalc)
          const line = calcLine(sel, cat, selsByCat[cat.id] ?? [], calcCount(summary, sec.block, cat))
          const splitBadge = line.split ? `1/${line.split}` : null
          const dash = count != null ? '—' : ''
          const jedn = line.jedn ? `${line.jedn}${line.jednNote ? ` (${line.jednNote})` : ''}` : dash
          const mnozstvo = line.mnozstvo ?? dash
          return (
            <div key={sel.id} className="flex items-center gap-2 text-[13px] text-[#3a5160] py-px">
              <span className="flex-1 min-w-0 flex items-center gap-2">
                {splitBadge && (
                  <span className="shrink-0 text-[10px] font-semibold text-[#5d7d8e]
                                   bg-[#eef3f6] rounded px-1 py-px">
                    {splitBadge}
                  </span>
                )}
                <span className="truncate">{selLabel(sel)}</span>
              </span>
              {jedn && <span className="min-w-14 text-right whitespace-nowrap text-[#5d7d8e] shrink-0">{jedn}</span>}
              <span className="w-20 text-right font-semibold text-[#1a2830] shrink-0">{mnozstvo}</span>
            </div>
          )
        })}
      </>
    )
  }

  // Tlač zhrnutia pre zákazníka na A4 — systémový print dialóg.
  // Nedokončený výber (chýbajúci variant) tlač neprepustí.
  function printSummary() {
    if (incomplete.length > 0) {
      setError(incompleteMessage(incomplete))
      return
    }
    const win = window.open('', '_blank')
    if (!win) { setError('Prehliadač zablokoval okno tlače.'); return }
    const titleText = customerPrintTitle ?? 'Zhrnutie'
    const sub = summary?.printSubtitle ? `<p class="sub">${esc(summary.printSubtitle)}</p>` : ''
    const sections = summarySections.map(sec => {
      const title = summary.titles?.[sec.block]
      const head = sectionHeadCount(summary, sec.block)
      const heading = title
        ? `<h2>${sec.block}. ${esc(title)}${head != null ? ` <span class="cnt">— pre ${head} osôb</span>` : ''}</h2>`
        : ''
      const lines = sec.items.map(({ sel, cat }) => {
        const catSels = selsByCat[cat.id] ?? []
        const badge = cat.split_portions && catSels.length > 1
          ? `<span class="b">1/${catSels.length}</span> ` : ''
        const name = esc(selLabel(sel))
        const showQty = summary.qtyBlocks?.includes(sec.block) && cat.qty_step != null
        const qty = showQty ? ` — ${fmtQty(sel.quantity)}${cat.qty_unit ? ` ${esc(cat.qty_unit)}` : ''}` : ''
        return `<tr><td>${badge}${name}${qty}</td></tr>`
      }).join('')
      return `<section>${heading}<table>${lines}</table></section>`
    }).join('')

    win.document.write(`<!doctype html><html lang="sk"><head><meta charset="utf-8"><title>${titleText}</title>
<style>
  body { font-family: 'Segoe UI', Roboto, Arial, sans-serif; color: #1a2830; margin: 32px; }
  h1 { font-size: 18px; letter-spacing: .16em; text-transform: uppercase; margin: 0 0 4px; }
  .sub { color: #5d7d8e; font-size: 13px; margin: 0 0 18px; }
  section { margin-bottom: 14px; page-break-inside: avoid; }
  h2 { font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: #5d7d8e;
       border-bottom: 1px solid #d5e2e9; padding-bottom: 3px; margin: 0 0 4px; }
  h2 .cnt { font-weight: 400; text-transform: none; letter-spacing: 0; color: #9ab0ba; }
  table { width: 100%; border-collapse: collapse; }
  td { font-size: 13px; padding: 2px 0; vertical-align: top; }
  .b { font-size: 10px; background: #eef3f6; color: #5d7d8e; border-radius: 3px; padding: 0 3px; }
</style></head><body>
<h1>${titleText}</h1>${sub}${sections || '<p>Prázdne.</p>'}
</body></html>`)
    win.document.close()
    win.focus()
    win.print()
  }

  // Termotlačiareň (RawBT) — náhľad lístka do kuchyne, zhrnutia pre zákazníka
  // alebo štítkov na plechy rautu. Lístky berú tie isté sekcie ako kalkulácia;
  // nedokončený výber neprepustí ako A4 tlač.
  function openThermal(kind) {
    if (incomplete.length > 0) {
      setError(incompleteMessage(incomplete))
      return
    }
    const data = { sections: summarySections, selsByCat, summary }
    setTicketPreview({
      kitchen: { title: 'Tlač do kuchyne', ticket: buildKitchenTicket(data), render: renderKitchenTickets, file: 'kuchyna' },
      summary: { title: 'Zhrnutie pre zákazníka', ticket: buildSummaryTicket(data), render: renderSummaryTicket, file: 'zhrnutie' },
      raut:    { title: 'Štítky – raut', ticket: buildRautLabels(data), render: renderRautLabels, file: 'raut_stitky' },
    }[kind])
  }

  // Kuchyňa na strany A5 (grafika ako termo lístok, sekcie v dvoch stĺpcoch,
  // pevné písmo — dlhé menu pokračuje na ďalšej strane)
  function kitchenA5() {
    return renderKitchenA5(buildKitchenTicket({ sections: summarySections, selsByCat, summary }))
  }

  // BOLD PNG — kuchyňa ako jeden obrázok: strana A5, dlhé menu sa nedelí
  // (šírka A5, výška podľa obsahu)
  async function downloadKitchenPng() {
    if (incomplete.length > 0) {
      setError(incompleteMessage(incomplete))
      return
    }
    const canvas = await renderKitchenPng(buildKitchenTicket({ sections: summarySections, selsByCat, summary }))
    downloadPng(canvas, `${summary.ticket.date}_kuchyna_A5.png`)
  }

  // LUNA A5 — tlač do kuchyne na A4 na výšku (predvolené v tlačiarni, netreba
  // prepínať): strana A5 otočená na šírku v hornej polovici, pokračovanie
  // dlhého menu v dolnej (ďalší hárok A4 až pri 3+ stranách). Hárok otočený
  // doľava = strana 1 vľavo, strana 2 vpravo. Pri PLUS a ARTENZ (ticket.sala)
  // ide hneď za kuchyňu do najbližšej voľnej polovice INFO PRE SÁLU.
  // Okno sa otvára pred vykreslením, aby ho prehliadač nezablokoval ako popup.
  async function printKitchenA5() {
    if (incomplete.length > 0) {
      setError(incompleteMessage(incomplete))
      return
    }
    const win = window.open('', '_blank')
    if (!win) { setError('Prehliadač zablokoval okno tlače.'); return }
    const pages = await kitchenA5()
    if (summary.ticket.sala) {
      pages.push(...await renderSalaA5(buildSalaTicket({ sections: summarySections, selsByCat, summary })))
    }
    const imgs = pages.map(c => `<img src="${rotateA5(c).toDataURL('image/png')}" alt="">`)
    const sheets = []
    for (let i = 0; i < imgs.length; i += 2) sheets.push(`<div class="sheet">${imgs.slice(i, i + 2).join('')}</div>`)
    win.document.write(`<!doctype html><html lang="sk"><head><meta charset="utf-8"><title>Tlač do kuchyne</title>
<style>
  @page { size: A4 portrait; margin: 0; }
  html, body { margin: 0; }
  .sheet + .sheet { break-before: page; }
  img { display: block; width: 210mm; height: 148mm; }
</style></head><body>${sheets.join('')}</body></html>`)
    win.document.close()
    await Promise.all([...win.document.images].map(img => img.decode().catch(() => {})))
    win.focus()
    win.print()
  }

  // Riadok tlače v karte kalkulácie: popis + tlačidlá [{ icon, text, title, onClick, accent }];
  // accent = zelené (hlavná akcia, ako tlačidlo menu v Najbližších akciách).
  // Keď sa tlačidlá vedľa popisu nezmestia (mobil), zalomia sa pod neho.
  function printRow(label, actions) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
        <span className="text-[11px] font-bold uppercase tracking-wider text-[#5d7d8e]">{label}</span>
        {printButtons(actions)}
      </div>
    )
  }

  // Tlačidlá tlače [{ icon, text, title, onClick, accent }]
  function printButtons(actions) {
    const btn = `h-7 px-2 rounded-lg border flex items-center gap-1 whitespace-nowrap
      text-[11px] font-bold transition-colors`
    const plain  = 'border-[#d5e2e9] bg-white text-[#3a5160] hover:bg-[#eaf4f2]'
    const accent = 'border-[#a8d9d3] bg-[#cdeae6] text-[#1a2830] hover:bg-[#b9e2dd]'
    return (
      <div className="flex flex-wrap items-center justify-end gap-1.5 ml-auto">
        {actions.map(({ icon: Icon, text, title, onClick, accent: isAccent }) => (
          <button key={text} type="button" onClick={onClick} title={title}
                  className={`${btn} ${isAccent ? accent : plain}`}>
            <Icon size={14} />
            {text}
          </button>
        ))}
      </div>
    )
  }

  // Jedna kategória (pásik + vybraté položky)
  function renderCategory(cat) {
    const sels      = selsByCat[cat.id] ?? []
    const hasQty    = cat.qty_step != null
    const qtyLocked = !!lockedQtyBlocks?.includes(cat.block)
    const clickable = editable && !cat.archived_at
    // Podiel porcie (Mäso, Príloha): pri 2+ položkách príznak „1/2"…
    const splitBadge = cat.split_portions && sels.length > 1 ? `1/${sels.length}` : null
    const header = (
      <>
        <p className="text-[10px] uppercase tracking-[.16em] text-[#5d7d8e]">
          {cat.name}
        </p>
        {clickable && (
          <IconChevronRight size={16} className="shrink-0 text-[#b6c8d2]" />
        )}
      </>
    )
    return (
      <div key={cat.id} className="border-t border-white first:border-t-0">
        {clickable ? (
          <button
            type="button"
            onClick={() => setPickerCatId(cat.id)}
            aria-label={`Vybrať položky — ${cat.name}`}
            className="w-full flex items-end justify-between gap-3 px-4 pt-5 pb-1.5 text-left
                       bg-[#f0f6f9] hover:bg-[#e4eff4] active:bg-[#daeaf1] transition-colors"
          >
            {header}
          </button>
        ) : (
          <div className="flex items-end justify-between gap-3 px-4 pt-5 pb-1.5 bg-[#f0f6f9]">
            {header}
          </div>
        )}

        {sels.length > 0 && (
        <div className="px-4 py-1.5">
        {sels.map(sel => {
          const missingVariant = needsVariant(sel, variantsByItem)
          const nameContent = (
            <>
              {splitBadge && (
                <span className="shrink-0 text-[10px] font-semibold text-[#5d7d8e]
                                 bg-[#eef3f6] rounded px-1 py-px">
                  {splitBadge}
                </span>
              )}
              <span className={`text-sm font-medium ${missingVariant ? 'text-[#c0393d]' : 'text-[#1a2830]'}`}>
                {selLabel(sel)}
              </span>
              {!sel.item_id && <CustomBadge />}
            </>
          )
          return (
          <div key={sel.id} className="py-2">
          <div className="flex items-center justify-between gap-3">
            {/* Klik na položku otvorí výber jej kategórie */}
            {clickable ? (
              <button
                type="button"
                onClick={() => setPickerCatId(cat.id)}
                className="flex items-center gap-2 flex-1 min-w-0 text-left"
              >
                {nameContent}
              </button>
            ) : (
              <div className="flex items-center gap-2 flex-1 min-w-0">
                {nameContent}
              </div>
            )}

            {hasQty ? (
              editable && qtyLocked ? (
                // Množstvo určuje kuchyňa — zašednuté, položka sa dá len odobrať
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => removeSelection(sel)}
                    aria-label="Odobrať položku"
                    className={X_BTN}
                  >
                    <IconX size={15} stroke={2.5} />
                  </button>
                  <span
                    title="Množstvo určuje kuchyňa"
                    className="rounded-lg border border-[#e3e9ed] bg-[#f3f5f7] px-3 py-2
                               text-sm font-semibold text-[#9aa7b0]"
                  >
                    {fmtQty(sel.quantity)}{cat.qty_unit ? ` ${cat.qty_unit}` : ''}
                  </span>
                </div>
              ) : editable ? (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => removeSelection(sel)}
                    aria-label="Odobrať položku"
                    className={X_BTN}
                  >
                    <IconX size={15} stroke={2.5} />
                  </button>
                  <div className="flex items-center gap-0.5 rounded-lg border
                                  border-[#d9ebe8] bg-[#f1f8f7] p-1">
                  <button
                    type="button"
                    onClick={() => changeQty(sel, cat, -1)}
                    disabled={Number(sel.quantity) <= minQty(cat)}
                    aria-label="Menej"
                    className="w-8 h-8 rounded-lg bg-[#cdeae6] flex items-center justify-center
                               text-[#1f7d74] hover:bg-[#b9e2dd] active:bg-[#a8d9d3]
                               transition-colors disabled:opacity-30"
                  >
                    <IconMinus size={15} stroke={2.5} />
                  </button>
                  <div className="flex items-center">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={qtyDraft[sel.id] ?? fmtQty(sel.quantity)}
                      onFocus={e => { setQtyDraft(d => ({ ...d, [sel.id]: fmtQty(sel.quantity) })); e.target.select() }}
                      onChange={e => setQtyDraft(d => ({ ...d, [sel.id]: e.target.value }))}
                      onBlur={() => commitQty(sel, cat)}
                      onKeyDown={e => { if (e.key === 'Enter') e.target.blur() }}
                      className="w-10 text-center text-sm font-bold text-[#1a2830] bg-transparent
                                 rounded focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#4cbfb3]"
                    />
                    {cat.qty_unit && (
                      <span className="text-xs font-medium text-[#5d7d8e] pr-0.5">{cat.qty_unit}</span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => changeQty(sel, cat, 1)}
                    disabled={Number(sel.quantity) >= Number(cat.qty_max)}
                    aria-label="Viac"
                    className="w-8 h-8 rounded-lg bg-[#cdeae6] flex items-center justify-center
                               text-[#1f7d74] hover:bg-[#b9e2dd] active:bg-[#a8d9d3]
                               transition-colors disabled:opacity-30"
                  >
                    <IconPlus size={15} stroke={2.5} />
                  </button>
                  </div>
                </div>
              ) : (
                <span className="shrink-0 text-sm font-semibold text-[#3a5160]">
                  {fmtQty(sel.quantity)}{cat.qty_unit ? ` ${cat.qty_unit}` : ''}
                </span>
              )
            ) : editable ? (
              <button
                type="button"
                onClick={() => removeSelection(sel)}
                aria-label="Odobrať"
                className={X_BTN}
              >
                <IconX size={15} stroke={2.5} />
              </button>
            ) : null}
          </div>

          {/* Chýbajúci povinný variant — klik otvorí výber kategórie */}
          {missingVariant && (
            clickable ? (
              <button
                type="button"
                onClick={() => setPickerCatId(cat.id)}
                className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-[#c0393d]
                           hover:underline text-left"
              >
                <IconAlertTriangle size={13} className="shrink-0" />
                Chýba {variantGroupLabel(sel)} — doplň kliknutím
              </button>
            ) : (
              <p className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-[#c0393d]">
                <IconAlertTriangle size={13} className="shrink-0" />
                Chýba {variantGroupLabel(sel)}
              </p>
            )
          )}
          </div>
          )
        })}
        </div>
        )}
      </div>
    )
  }

  // ── Prehľady: Sumár pre kuchyňu, Kalkulácia surovín, Zhrnutie pre zákazníka ──
  // V detaile rezervácie (reportsTarget) sú v bloku Prehľady pod prepínačom
  // kariet a bez vlastných nadpisov; inde pod menu ako doteraz.
  const inTabs = !!reportsTarget

  // Sumár pre kuchyňu — sekcie + stĺpce jednotkové/množstvo
  const kitchenCard = showKitchen && summary?.calc && hasAnySelection && (
    <div className="rounded-card border border-[#e0e8ec] overflow-hidden bg-white">
      {!inTabs && (
      <div className="px-4 py-2 bg-[#8fa6b2]">
        <p className="text-[10px] font-bold uppercase tracking-[.16em] text-white">
          Sumár pre kuchyňu
        </p>
      </div>
      )}
      {/* Tlač: do kuchyne (s množstvami) a zhrnutie pre zákazníka (bez nich) */}
      {printMode !== 'summary-a4' && (
      <div className="px-4 py-2 bg-[#f4f7f9] border-b border-[#e0e8ec] flex flex-col gap-1.5">
        {summary.ticket && printRow('Tlač do kuchyne', [
          { icon: IconPrinter, text: 'LUNA A5', title: 'Tlač na A4 na výšku — strana A5 na šírku v hornej polovici', onClick: printKitchenA5, accent: true },
          { icon: IconPhoto, text: 'BOLD PNG', title: 'Obrázok A5 — dlhé menu v jednom obrázku', onClick: downloadKitchenPng },
          { icon: IconReceipt, text: 'TERMO', title: 'Termotlačiareň LUNA (RawBT)', onClick: () => openThermal('kitchen') },
          // Štítky na plechy — len keď je v raute niečo vybraté
          ...(buildRautLabels({ sections: summarySections, selsByCat, summary }).labels.length
            ? [{ icon: IconTag, text: 'RAUT', title: 'Štítky na plechy rautu (termotlačiareň)', onClick: () => openThermal('raut') }]
            : []),
        ])}
      </div>
      )}
      <div className="px-4 py-2.5 space-y-3">
        {/* Raut + Prílohy pre raut vedľa seba od tabletu; na mobile pod sebou (celé názvy) */}
        {buildRows(summarySections).map((row, i) =>
          row.length === 2 ? (
            <div key={`r${i}`} className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <div>{renderCalcSectionInner(row[0])}</div>
              <div>{renderCalcSectionInner(row[1])}</div>
            </div>
          ) : (
            <div key={row[0].block}>{renderCalcSectionInner(row[0])}</div>
          )
        )}
      </div>
    </div>
  )

  // Kalkulácia surovín tohto menu — množstvá jedál × receptúry
  const ingredientsCard = showIngredients && summary?.calc && summary.ticket && hasAnySelection && (
    <IngredientCalcCard
      ticket={buildKitchenTicket({ sections: summarySections, selsByCat, summary })}
      reloadKey={recipesKey}
      hideTitle={inTabs}
    />
  )

  // Zhrnutie pre zákazníka (bez množstiev) — tlač TERMO / A4
  const customerCard = summary?.calc && hasAnySelection && (
    <div className="rounded-card bg-white border border-[#e0e8ec] overflow-hidden">
      {!inTabs && (
        <p className="text-[10px] text-[#8aaabb] tracking-widest uppercase px-4 pt-3 pb-1">
          {customerPrintTitle ?? 'Zhrnutie pre zákazníka'}
        </p>
      )}
      <div className={`px-4 pb-4 flex flex-wrap items-center justify-between gap-2 ${inTabs ? 'pt-4' : ''}`}>
        <p className="text-sm text-gray-500">Menu bez množstiev pre kuchyňu.</p>
        {printButtons([
          ...(summary.ticket && printMode !== 'summary-a4'
            ? [{ icon: IconReceipt, text: 'TERMO PRINT', title: 'Termotlačiareň LUNA (RawBT)', onClick: () => openThermal('summary') }]
            : []),
          { icon: IconPrinter, text: 'A4', title: 'Tlač na A4', onClick: printSummary },
        ])}
      </div>
      {!inTabs && error && (
        <p className="mx-4 mb-3 text-sm text-red-600 bg-red-50 border border-red-200 px-3 py-2 rounded-lg">
          {error}
        </p>
      )}
    </div>
  )

  // Karty bloku Prehľady (len existujúce); zvolená karta zmizla → prvá
  const reportTabs = [
    // krátke názvy — tri karty sa musia zmestiť na mobil (393 px)
    kitchenCard     && { value: 'kitchen',     label: 'Pre kuchyňu', node: kitchenCard },
    ingredientsCard && { value: 'ingredients', label: 'Suroviny',    node: ingredientsCard },
    customerCard    && { value: 'customer',    label: customerPrintTitle ?? 'Pre zákazníka', node: customerCard },
  ].filter(Boolean)
  const activeReport = reportTabs.some(t => t.value === reportTab) ? reportTab : reportTabs[0]?.value

  return (
    <>
      {loading && (
        <p className="px-4 py-3 text-sm text-[#8aaabb] italic">Načítavam…</p>
      )}

      {!loading && !editable && !hasAnySelection && (
        <p className="px-4 py-3 text-sm text-gray-500">Menu nie je vytvorené.</p>
      )}

      {!loading && (
        <div className="py-3 space-y-3">
          {/* Nedokončený výber — položka s variantmi bez zvoleného variantu */}
          {incomplete.length > 0 && (
            <div className="rounded-card border border-red-200 bg-red-50 px-4 py-2.5">
              <p className="text-sm font-bold text-red-700 flex items-center gap-1.5">
                <IconAlertTriangle size={16} className="shrink-0" />
                {incomplete.length === 1
                  ? 'Nedokončená položka'
                  : `Nedokončené položky (${incomplete.length})`}
              </p>
              {incomplete.map(sel => (
                <p key={sel.id} className="mt-0.5 text-[13px] text-red-700">
                  {selLabel(sel)} — chýba {variantGroupLabel(sel)}
                </p>
              ))}
              {(editable || showKitchen) && (
                <p className="mt-1 text-[11px] text-red-600">
                  {editable
                    ? `Klikni na položku, vyber variant — alebo ju odškrtni.${showKitchen ? ' Kým to nedoplníš, lístok sa nedá vytlačiť.' : ''}`
                    : 'Kým sa variant nedoplní, lístok sa nedá vytlačiť.'}
                </p>
              )}
            </div>
          )}
          {slotBlocks.map(block => {
            if (!blockNums.includes(block)) return <Fragment key={block}>{aboveBlock?.[block]}</Fragment>
            // Kontrola súčtu množstiev v bloku — pod jedlami bloku
            let check = null
            if (summary && summary.checkBlock === block) {
              // Špeciály: súčet naklikaných množstiev vs počet špeciálov — jedlá
              // a Polievka špeciál zvlášť; polievka len keď je v menu polievka
              // dospelých alebo je nejaká polievka špeciál vybratá
              const qtyOf = c => (selsByCat[c.id] ?? []).reduce((a, x) => a + (Number(x.quantity) || 0), 0)
              const cats = renderCats.filter(c => c.block === block)
              const soupCat = visibleCats.find(c => c.block === block && c.id === SPECIAL_SOUP_CATEGORY)
              const withSoup = !!soupCat && (qtyOf(soupCat) > 0 || (selsByCat[SOUP_CATEGORY]?.length ?? 0) > 0)
              const rows = [
                { label: withSoup ? 'Jedlá' : 'Súčet', sum: cats.filter(c => c.id !== SPECIAL_SOUP_CATEGORY).reduce((s, c) => s + qtyOf(c), 0), target: 'Špeciály' },
                ...(withSoup ? [{ label: soupCat.name, sum: qtyOf(soupCat), target: 'Špeciálna polievka' }] : []),
              ]
              check = (
                <div className="px-4 pb-2 space-y-0.5">
                  {rows.map(({ label, sum, target }) => {
                    const ok = sum === summary.checkTarget
                    return (
                      <p key={label} className={`text-[11px] font-medium ${ok ? 'text-[#2a8d83]' : 'text-[#a87d20]'}`}>
                        {label}: {sum} / {target}: {summary.checkTarget}{ok ? ' ✓' : ' — nesedí'}
                      </p>
                    )
                  })}
                </div>
              )
            } else if (summary?.weightCheck?.blocks?.includes(block) && !lockedQtyBlocks?.includes(block)) {
              // Raut: súčet naklikaných kg vs cieľ (počet ľudí na raut × gramáž,
              // alebo zadaná celková hmotnosť — lib/menuSummary)
              const wc = summary.weightCheck
              const sumKg = renderCats
                .filter(c => c.block === block && c.qty_unit === 'kg')
                .reduce((s, c) => s + (selsByCat[c.id] ?? []).reduce((a, x) => a + (Number(x.quantity) || 0), 0), 0)
              const target = Math.round(wc.target * 100) / 100
              const diff   = Math.round((target - sumKg) * 100) / 100
              const status = diff > 0
                ? `treba ešte ${fmtQty(diff)} kg`
                : diff < 0
                  ? `nad limit o ${fmtQty(-diff)} kg`
                  : '✓'
              const color = diff === 0 ? 'text-[#2a8d83]' : diff < 0 ? 'text-[#c0564a]' : 'text-[#a87d20]'
              check = (
                <p className={`px-4 pb-2 text-[11px] font-medium ${color}`}>
                  Raut: {fmtQty(sumKg)} / {fmtQty(target)} kg — {status}
                </p>
              )
            }
            // Poznámka o zrkadlenej polievke (napr. pre deti rovnaká ako pre dospelých)
            let mirrorNote = null
            if (summary?.mirror?.toBlock === block) {
              const soupNames = menuCats
                .filter(c => c.name === summary.mirror.fromCategory)
                .flatMap(c => (selsByCat[c.id] ?? []).map(selLabel))
              if (soupNames.length) {
                mirrorNote = (
                  <p className="px-4 pb-2 text-[11px] text-[#5d7d8e]">
                    Polievka (ako pre dospelých):{' '}
                    <span className="font-medium text-[#3a5160]">{soupNames.join(', ')}</span>
                  </p>
                )
              }
            }
            return (
              <Fragment key={block}>
                {aboveBlock?.[block]}
                <div className="rounded-card border border-[#e0e8ec] overflow-hidden bg-white">
                  <div className="h-3 bg-[#8fa6b2]" />
                  {extraBeforeBlock?.[block]}
                  {mirrorNote}
                  {renderCats.filter(c => c.block === block).map(renderCategory)}
                  {check}
                  <div className="h-2" />
                </div>
              </Fragment>
            )
          })}

          {/* Zhrnutie — živý sumár vybratých položiek; len v šablónach menu
              (v rezervácii všetko ukazuje kalkulácia nižšie) */}
          {hasAnySelection && !summary && (
            <div className="rounded-card border border-[#e0e8ec] overflow-hidden bg-white">
              <div className="px-4 py-2 bg-[#8fa6b2]">
                <p className="text-[10px] font-bold uppercase tracking-[.16em] text-white">
                  Zhrnutie
                </p>
              </div>
              <div className="px-4 py-2.5 space-y-3">
                {visibleCats.map(cat => {
                  const sels = selsByCat[cat.id] ?? []
                  if (sels.length === 0) return null
                  return (
                    <div key={cat.id}>
                      {sels.map(sel => (
                        <p key={sel.id} className="text-[13px] leading-snug text-[#3a5160] py-px">
                          {selLabel(sel)}
                          {cat.qty_step != null &&
                            ` — ${fmtQty(sel.quantity)}${cat.qty_unit ? ` ${cat.qty_unit}` : ''}`}
                          {cat.split_portions && sels.length > 1 && ` (1/${sels.length})`}
                        </p>
                      ))}
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* Sumár pre kuchyňu a Kalkulácia surovín — pod menu, ak ich detail
              rezervácie nedáva do bloku Prehľady */}
          {!reportsTarget && kitchenCard}
          {!reportsTarget && ingredientsCard}
        </div>
      )}

      {error && (
        <p className="mx-4 mb-3 text-sm text-red-600 bg-red-50 border border-red-200 px-3 py-2 rounded-lg">
          {error}
        </p>
      )}

      {/* Zhrnutie pre zákazníka — samostatný blok na spodku stránky (VO) */}
      {customerPrintTarget && !reportsTarget && customerCard && createPortal(customerCard, customerPrintTarget)}

      {/* Prehľady v detaile rezervácie — karty Sumár pre kuchyňu / Suroviny / Zhrnutie */}
      {reportsTarget && reportTabs.length > 0 && createPortal(
        <div className="space-y-3">
          {reportTabs.length > 1 && (
            <Segmented
              options={reportTabs}
              value={activeReport}
              onChange={v => { if (v) setReportTab(v) }}
            />
          )}
          {/* neaktívne karty len skryté — suroviny sa nenačítavajú pri každom prepnutí */}
          {reportTabs.map(t => (
            <div key={t.value} className={t.value === activeReport ? '' : 'hidden'}>{t.node}</div>
          ))}
          {error && (
            <p className="text-sm text-red-600 bg-red-50 border border-red-200 px-3 py-2 rounded-lg">
              {error}
            </p>
          )}
        </div>,
        reportsTarget,
      )}

      {/* Náhľad lístka pre termotlačiareň */}
      {/* V detaile rezervácie do body — tlač sa spúšťa z bloku Prehľady
          a blok Menu môže byť zbalený (skrytý) */}
      {ticketPreview && (reportsTarget
        ? createPortal(<TicketPreview {...ticketPreview} onClose={() => setTicketPreview(null)} />, document.body)
        : <TicketPreview {...ticketPreview} onClose={() => setTicketPreview(null)} />
      )}

      {/* Okno výberu položiek — bez potvrdzovania, klik mimo / Hotovo zatvorí.
          Koliesko (len admin) prepne okno na nastavenia tejto kategórie. */}
      {pickerCat && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm"
          onClick={e => { if (e.target === e.currentTarget) setPickerCatId(null) }}
        >
          <div className={`bg-white rounded-xl shadow-2xl w-full mx-4 overflow-hidden flex flex-col max-h-[85vh]
                           ${pickerView === 'settings' ? 'max-w-2xl' : 'max-w-md'}`}>
            <div className="px-5 py-4 flex items-center justify-between gap-2 shrink-0"
                 style={{ background: '#354d5d' }}>
              <h2 className="font-semibold text-sm min-w-0" style={{ color: '#ddeef6' }}>
                {pickerCat.name}
                {pickerView === 'settings'
                  ? <span className="ml-2 font-normal opacity-70">· nastavenia</span>
                  : pickerCat.max_items != null && (
                    <span className="ml-2 font-normal opacity-70">
                      {(selsByCat[pickerCat.id] ?? []).length} / {pickerCat.max_items}
                    </span>
                  )}
              </h2>
              <div className="flex items-center gap-1.5 shrink-0">
                {canAddCatalog && pickerView === 'select' && (
                  <button
                    type="button"
                    onClick={() => setPickerView('settings')}
                    title="Upraviť kategóriu — položky, varianty, porcia, receptúry"
                    aria-label="Upraviť kategóriu"
                    className="w-8 h-8 rounded-full flex items-center justify-center
                               bg-white/10 hover:bg-white/20 transition-colors"
                  >
                    <IconSettings size={16} style={{ color: '#ddeef6' }} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPickerCatId(null)}
                  aria-label="Zavrieť"
                  className="w-8 h-8 rounded-full flex items-center justify-center
                             bg-white/10 hover:bg-white/20 transition-colors"
                >
                  <IconX size={16} style={{ color: '#ddeef6' }} />
                </button>
              </div>
            </div>

            {pickerView === 'settings' ? (
              <div className="overflow-y-auto flex-1 px-4 py-3 space-y-3 bg-[#f7fbfc]">
                <button
                  type="button"
                  onClick={backToPicker}
                  className="flex items-center gap-1.5 text-sm font-bold text-[#2a8d83] hover:underline"
                >
                  <IconArrowLeft size={16} stroke={2.5} />
                  Späť na výber
                </button>
                <MenuSettings categoryId={pickerCat.id} />
              </div>
            ) : (
            <div className="overflow-y-auto divide-y divide-gray-100 flex-1">
              {items.filter(i => i.category_id === pickerCat.id).map(item => {
                const sel = selections.find(s => s.item_id === item.id)
                const limitFull = pickerCat.max_items != null &&
                  (selsByCat[pickerCat.id] ?? []).length >= pickerCat.max_items
                // Možnosti variantu — rozbalia sa až po zaškrtnutí položky
                const opts = item.has_variants ? (variantsByItem[item.id] ?? []) : []
                const group = item.variant_group_name?.trim() || 'Variant'
                return (
                  <div
                    key={item.id}
                    style={{ borderLeft: `6px solid ${(item.color && !sel) ? darken(item.color) : 'transparent'}` }}
                    className={sel ? 'bg-[#eaf7f5]' : ''}
                  >
                    <button
                      type="button"
                      onClick={() => sel ? removeSelection(sel) : addItem(pickerCat, item)}
                      disabled={!sel && limitFull}
                      className={`w-full flex items-center justify-between gap-3 px-5 py-3 text-left
                                  text-sm transition-colors disabled:opacity-40
                                  ${sel ? '' : 'hover:bg-gray-50'}`}
                    >
                      <span className={sel ? 'text-[#1a6e66] font-medium' : 'text-gray-700'}>
                        {item.name}
                      </span>
                      <span className={`w-7 h-7 shrink-0 rounded-full border flex items-center justify-center
                                        ${sel
                                          ? 'bg-[#4cbfb3] border-[#4cbfb3] text-white'
                                          : 'border-[#d5e2e9] text-[#2a8d83]'}`}>
                        {sel ? <IconCheck size={15} stroke={2.5} /> : <IconPlus size={15} stroke={2.5} />}
                      </span>
                    </button>

                    {/* Výber variantu — vždy práve jeden, povinný */}
                    {sel && opts.length > 0 && (
                      <div className="px-5 pb-3">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[#5d7d8e] mb-1.5">
                          {group} <span className="text-[#c0393d]">*</span>
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {opts.map(v => {
                            const active = sel.variant_id === v.id
                            return (
                              <button
                                key={v.id}
                                type="button"
                                onClick={() => setVariant(sel, v)}
                                aria-pressed={active}
                                className={`px-2.5 py-1.5 rounded-lg text-xs border transition-colors
                                            ${active
                                              ? 'bg-[#4cbfb3] border-[#4cbfb3] text-[#0a2d2a] font-bold'
                                              : 'bg-white border-[#d5e2e9] text-gray-700 hover:border-[#4cbfb3]'}`}
                              >
                                {v.name}
                              </button>
                            )
                          })}
                        </div>
                        {!sel.variant_id && (
                          <p className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold text-[#c0393d]">
                            <IconAlertTriangle size={13} className="shrink-0" />
                            Vyber {group.toLowerCase()} — inak je položka nedokončená.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
              {/* Vlastné položky (mimo katalógu) — klik ich odoberie */}
              {(selsByCat[pickerCat.id] ?? []).filter(sel => !sel.item_id).map(sel => (
                <button
                  key={sel.id}
                  type="button"
                  onClick={() => removeSelection(sel)}
                  className="w-full flex items-center justify-between gap-3 px-5 py-3 text-left text-sm
                             bg-[#eaf7f5] border-l-[6px] border-transparent"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="text-[#1a6e66] font-medium">{selLabel(sel)}</span>
                    <CustomBadge />
                  </span>
                  <span className="w-7 h-7 shrink-0 rounded-full border flex items-center justify-center
                                   bg-[#4cbfb3] border-[#4cbfb3] text-white">
                    <IconCheck size={15} stroke={2.5} />
                  </span>
                </button>
              ))}
              {items.filter(i => i.category_id === pickerCat.id).length === 0 &&
                !(selsByCat[pickerCat.id] ?? []).some(sel => !sel.item_id) && (
                <p className="px-5 py-6 text-sm text-gray-400 text-center">
                  {canAddCatalog
                    ? 'Kategória zatiaľ nemá žiadne položky — pridajte novú vyššie.'
                    : canAddCustom
                      ? 'Kategória zatiaľ nemá žiadne položky — jedlo môžete dopísať nižšie.'
                      : 'Kategória zatiaľ nemá žiadne položky.'}
                </p>
              )}
            </div>
            )}

            {/* Pridať novú položku rovno do katalógu tejto kategórie; VO len
                vlastnú položku do tohto menu (text, katalóg sa nemení) */}
            {pickerView === 'select' && (canAddCatalog || canAddCustom) && (
            <form
              onSubmit={canAddCatalog ? addCatalogItem : addCustomItem}
              className="flex gap-2 px-5 py-3 bg-gray-50 border-t border-gray-100 shrink-0"
            >
              <input
                value={newItemName}
                onChange={e => setNewItemName(e.target.value)}
                placeholder={canAddCatalog ? 'Nová položka do katalógu…' : 'Iné jedlo — napíšte názov…'}
                disabled={addingItem || customFull}
                className="flex-1 min-w-0 border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white
                           focus:outline-none focus:ring-2 focus:ring-[#4cbfb3]
                           disabled:bg-field-locked disabled:border-field-locked-border"
              />
              <button
                type="submit"
                disabled={!newItemName.trim() || addingItem || customFull}
                className="flex items-center gap-1 px-3 py-2 rounded-lg text-sm font-bold shrink-0
                           transition-opacity hover:opacity-90 disabled:opacity-50"
                style={{ background: '#4cbfb3', color: '#0a2d2a' }}
              >
                <IconPlus size={15} stroke={2.5} />
                Pridať
              </button>
            </form>
            )}

            <div className="px-5 py-3 border-t border-gray-100 shrink-0">
              <button
                type="button"
                onClick={pickerView === 'settings' ? backToPicker : () => setPickerCatId(null)}
                className="w-full flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-bold rounded-lg
                           transition-opacity hover:opacity-90"
                style={{ background: '#4cbfb3', color: '#0a2d2a' }}
              >
                {pickerView === 'settings' && <IconArrowLeft size={16} stroke={2.5} />}
                {pickerView === 'settings' ? 'Späť na výber' : 'Hotovo'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cena novej položky studenej kuchyne — povinná, Zrušiť = položka nevznikne */}
      {pricePrompt && (
        <ItemPriceDialog
          name={pricePrompt.name}
          unit={pricePrompt.cat.qty_unit}
          busy={addingItem}
          onConfirm={async price => {
            await createCatalogItem(pricePrompt.cat, pricePrompt.name, price)
            setPricePrompt(null)
          }}
          onCancel={() => setPricePrompt(null)}
        />
      )}
    </>
  )
}
