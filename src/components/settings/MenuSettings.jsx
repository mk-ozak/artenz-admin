import { Fragment, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  IconChefHat, IconChevronDown, IconChevronRight, IconPlus, IconSearch, IconTrash, IconX,
  IconFileSpreadsheet, IconListCheck, IconLoader2,
} from '@tabler/icons-react'
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core'
import { SortableContext, arrayMove, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { supabase } from '../../lib/supabase'
import { MENU_COLORS } from '../../lib/menuColors'
import { fetchAllRows, normText } from '../../lib/ingredients'
import { COLD_BLOCK } from '../../lib/menuSummary'
import { exportMenuCatalog } from '../../utils/exportMenu'
import ItemPriceDialog, { parsePrice } from '../menu/ItemPriceDialog'
import BlurInput from './BlurInput'
import RecipeModal from './RecipeModal'
import { DragHandle, SortableRow } from './Sortable'

// Pravidlá množstva kategórie — predvoľby podľa biznis pravidiel.
// „split" = bez množstva, pri 2+ vybratých položkách príznak podielu (1/2…)
const QTY_PRESETS = [
  { key: 'none',     label: 'Bez množstva',                 qty_min: null, qty_max: null, qty_step: null, qty_unit: null, split_portions: false },
  { key: 'split',    label: 'Bez množstva + podiel (1/2…)', qty_min: null, qty_max: null, qty_step: null, qty_unit: null, split_portions: true },
  { key: 'ks_1_20',  label: '1 – 20 ks',                    qty_min: 1,    qty_max: 20,   qty_step: 1,    qty_unit: 'ks', split_portions: false },
  { key: 'ks_1_250', label: '1 – 250 ks',                   qty_min: 1,    qty_max: 250,  qty_step: 1,    qty_unit: 'ks', split_portions: false },
  { key: 'kg_05_20', label: '0,5 – 20 kg (krok 0,5)',       qty_min: 0.5,  qty_max: 20,   qty_step: 0.5,  qty_unit: 'kg', split_portions: false },
]

function presetKey(cat) {
  if (cat.split_portions) return 'split'
  if (cat.qty_step == null) return 'none'
  const p = QTY_PRESETS.find(p =>
    p.qty_step != null &&
    Number(p.qty_min)  === Number(cat.qty_min) &&
    Number(p.qty_max)  === Number(cat.qty_max) &&
    Number(p.qty_step) === Number(cat.qty_step) &&
    p.qty_unit === cat.qty_unit
  )
  return p?.key ?? 'custom'
}

// Výber farebného pásika položky — kruh s aktuálnou farbou, klik otvorí
// paletu (9 farieb + „bez farby")
function ColorPicker({ value, onChange }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        title="Farebný pásik"
        aria-label="Farebný pásik"
        className="w-7 h-7 rounded-full border border-gray-200 flex items-center justify-center
                   hover:border-gray-300"
      >
        {value
          ? <span className="w-4 h-4 rounded-full" style={{ background: value }} />
          : <span className="w-4 h-4 rounded-full border border-dashed border-gray-300" />}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} />
          <div className="absolute z-30 top-9 right-0 bg-white rounded-xl shadow-xl border border-gray-100
                          p-2 grid grid-cols-5 gap-1.5 w-max">
            {MENU_COLORS.map(c => (
              <button
                key={c}
                type="button"
                onClick={() => { onChange(c); setOpen(false) }}
                aria-label={c}
                className={`w-6 h-6 rounded-full transition-transform hover:scale-110
                            ${value === c ? 'ring-2 ring-offset-1 ring-gray-400' : ''}`}
                style={{ background: c }}
              />
            ))}
            <button
              type="button"
              onClick={() => { onChange(null); setOpen(false) }}
              title="Bez farby"
              aria-label="Bez farby"
              className={`w-6 h-6 rounded-full border border-dashed border-gray-300 flex items-center
                          justify-center text-gray-400 hover:text-gray-600
                          ${!value ? 'ring-2 ring-offset-1 ring-gray-400' : ''}`}
            >
              <IconX size={13} />
            </button>
          </div>
        </>
      )}
    </div>
  )
}

// Administrácia MENU: kategórie (poradie ťahaním, premenovanie, max. výber,
// množstvo) a ich položky (poradie ťahaním, premenovanie, presun medzi
// kategóriami). Mazanie = archivácia, takže menu vytvorené v minulosti
// ostávajú nedotknuté. Hľadanie položky podľa názvu alebo variantu ako v surovinách.
// categoryId = len táto kategória, rozbalená (okno výberu v menu → koliesko):
//   bez hľadania, novej kategórie, mazania kategórie a exportu
// Cena položky studenej kuchyne (cenník pre Vyúčtovanie) — ukladá sa pri
// opustení poľa; cena je povinná, prázdna alebo neplatná sa vráti späť
function PriceField({ value, unit, onSave }) {
  const [draft, setDraft] = useState(null)   // null = pole sa neupravuje
  const shown = draft ?? (value != null ? String(value).replace('.', ',') : '')
  function commit() {
    if (draft == null) return
    const price = parsePrice(draft)
    setDraft(null)
    if (price == null || price === (value != null ? Number(value) : null)) return
    onSave(price)
  }
  return (
    <label
      className="flex items-center gap-1 shrink-0 text-xs text-gray-400"
      title="Cena za jednotku — ťahá sa do Vyúčtovania akcií"
    >
      <input
        type="text"
        inputMode="decimal"
        value={shown}
        placeholder="cena"
        onFocus={e => { setDraft(shown); const el = e.target; setTimeout(() => el.select(), 0) }}
        onChange={e => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
        className={`w-16 border rounded-md px-1.5 py-1 text-sm text-right text-gray-800
                    focus:outline-none focus:ring-2 focus:ring-indigo-500
                    ${value == null ? 'border-[#e5484d] bg-[#fdecec] placeholder:text-[#e5484d]' : 'border-gray-200'}`}
      />
      € / {unit || 'ks'}
    </label>
  )
}

export default function MenuSettings({ categoryId = null }) {
  const [categories, setCategories] = useState([])
  const [items, setItems]           = useState([])
  const [variants, setVariants]     = useState([])
  const [loading, setLoading]       = useState(true)
  const [error, setError]           = useState(null)

  const [expandedId, setExpandedId] = useState(categoryId)
  const [search, setSearch]         = useState('')
  const [newCatName, setNewCatName]   = useState('')
  const [newItemName, setNewItemName] = useState('')
  // Rozpísaná nová možnosť variantu — zvlášť pre každú položku
  const [newVariantName, setNewVariantName] = useState({})

  // Prvý klik = potvrdenie (~4 s), druhý = archivácia
  const [confirmDelete, setConfirmDelete] = useState(null) // 'cat:<id>' | 'item:<id>' | 'variant:<id>'
  const confirmTimer = useRef(null)

  // Export katalógu menu do Excelu
  const [exporting, setExporting] = useState(false)
  const [exportErr, setExportErr] = useState('')

  // Receptúry: stav pre ikonu pri položke (item_id → { lines, isIngredient })
  // a otvorené okno receptúry
  const [recipeStatus, setRecipeStatus] = useState({})
  const [recipeItemId, setRecipeItemId] = useState(null)
  // Nová položka studenej kuchyne čaká na cenu — okno ItemPriceDialog { cat, name }
  const [pricePrompt, setPricePrompt] = useState(null)
  const [addingItem, setAddingItem]   = useState(false)

  async function handleExport() {
    setExportErr('')
    setExporting(true)
    try {
      await exportMenuCatalog()
    } catch (e) {
      setExportErr('Export zlyhal: ' + e.message)
    } finally {
      setExporting(false)
    }
  }

  // Ťahanie sa spustí až po pohybe o pár px — klik na úchytku nič nepresúva
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))

  useEffect(() => { fetchAll(); loadRecipeStatus() }, [])

  // Stav receptúr pre ikonu pri položke (počet surovín, „surovina" — selfReady =
  // má riadok so svojou samo-surovinou). Bez migrácie surovín tabuľky ešte nie
  // sú — ikona ostane sivá, menu funguje ďalej.
  async function loadRecipeStatus() {
    const [r, l, s] = await Promise.all([
      supabase.from('menu_item_recipes').select('item_id, is_ingredient'),
      fetchAllRows((from, to) =>
        supabase.from('menu_item_recipe_lines').select('id, item_id, ingredient_id').order('id').range(from, to)),
      supabase.from('ingredients').select('id, menu_item_id').not('menu_item_id', 'is', null),
    ])
    if (r.error || l.error || s.error) return
    const selfItemOf = Object.fromEntries((s.data ?? []).map(x => [x.id, x.menu_item_id]))
    const status = {}
    const of = id => (status[id] ??= { lines: 0, isIngredient: false, selfReady: false })
    for (const x of l.data) {
      of(x.item_id).lines++
      if (selfItemOf[x.ingredient_id] === x.item_id) of(x.item_id).selfReady = true
    }
    for (const x of r.data ?? []) of(x.item_id).isIngredient = x.is_ingredient
    setRecipeStatus(status)
  }

  async function fetchAll() {
    setLoading(true)
    setError(null)
    const [c, i, v] = await Promise.all([
      supabase.from('menu_categories').select('*').is('archived_at', null).order('block').order('position'),
      supabase.from('menu_items').select('*').is('archived_at', null).order('position'),
      supabase.from('menu_item_variants').select('*').is('archived_at', null).order('position'),
    ])
    if (c.error || i.error || v.error) setError((c.error || i.error || v.error).message)
    else {
      setCategories(c.data ?? [])
      setItems(i.data ?? [])
      setVariants(v.data ?? [])
    }
    setLoading(false)
  }

  async function patch(table, id, fields, applyLocal) {
    const { error } = await supabase.from(table).update(fields).eq('id', id)
    if (error) { setError(error.message); return false }
    applyLocal?.()
    return true
  }

  // Po pretiahnutí prečísluje pozície 1..n a uloží len zmenené riadky
  async function persistOrder(table, prevRows, nextRows, onFail) {
    const changed = nextRows.filter(r =>
      r.position !== prevRows.find(p => p.id === r.id)?.position)
    const results = await Promise.all(changed.map(r =>
      supabase.from(table).update({ position: r.position }).eq('id', r.id)))
    const failed = results.find(r => r.error)
    if (failed) { setError(failed.error.message); onFail?.() }
  }

  // ---- kategórie ----

  async function addCategory(e) {
    e.preventDefault()
    const name = newCatName.trim()
    if (!name) return
    // Nová kategória ide do posledného bloku
    const block = Math.max(1, ...categories.map(c => c.block))
    const position = Math.max(0, ...categories.filter(c => c.block === block).map(c => c.position)) + 1
    const { data, error } = await supabase
      .from('menu_categories')
      .insert({ name, position, block })
      .select()
      .single()
    if (error) { setError(error.message); return }
    setCategories(cs => [...cs, data])
    setNewCatName('')
  }

  // Preusporiadanie ťahaním — len v rámci jedného bloku
  function onCategoryDragEnd(block, { active, over }) {
    if (!over || active.id === over.id) return
    const blockCats = categories.filter(c => c.block === block)
    const oldIdx = blockCats.findIndex(c => c.id === active.id)
    const newIdx = blockCats.findIndex(c => c.id === over.id)
    const reordered = arrayMove(blockCats, oldIdx, newIdx).map((c, i) => ({ ...c, position: i + 1 }))
    const prev = categories
    setCategories(cs => cs
      .map(c => reordered.find(r => r.id === c.id) ?? c)
      .sort((a, b) => a.block - b.block || a.position - b.position))
    persistOrder('menu_categories', prev, reordered, fetchAll)
  }

  // Presun kategórie do iného bloku — zaradí sa na koniec cieľového bloku
  function moveCategoryToBlock(cat, block) {
    if (block === cat.block) return
    const position = Math.max(0, ...categories.filter(c => c.block === block).map(c => c.position)) + 1
    patch('menu_categories', cat.id, { block, position }, () =>
      setCategories(cs => cs
        .map(c => c.id === cat.id ? { ...c, block, position } : c)
        .sort((a, b) => a.block - b.block || a.position - b.position)))
  }

  function setQtyPreset(cat, key) {
    const p = QTY_PRESETS.find(p => p.key === key)
    if (!p) return
    const fields = {
      qty_min: p.qty_min, qty_max: p.qty_max, qty_step: p.qty_step,
      qty_unit: p.qty_unit, split_portions: p.split_portions,
    }
    patch('menu_categories', cat.id, fields, () =>
      setCategories(cs => cs.map(c => c.id === cat.id ? { ...c, ...fields } : c)))
  }

  async function deleteCategory(cat) {
    if (confirmDelete !== `cat:${cat.id}`) {
      setConfirmDelete(`cat:${cat.id}`)
      clearTimeout(confirmTimer.current)
      confirmTimer.current = setTimeout(() => setConfirmDelete(null), 4000)
      return
    }
    clearTimeout(confirmTimer.current)
    setConfirmDelete(null)
    await patch('menu_categories', cat.id, { archived_at: new Date().toISOString() }, () =>
      setCategories(cs => cs.filter(c => c.id !== cat.id)))
  }

  // ---- položky ----

  // Studená kuchyňa: položka vznikne až po zadaní ceny (okno ItemPriceDialog)
  async function addItem(e, cat) {
    e.preventDefault()
    const name = newItemName.trim()
    if (!name) return
    if (cat.block === COLD_BLOCK) { setPricePrompt({ cat, name }); return }
    await insertItem(cat, name, null)
  }

  async function insertItem(cat, name, price) {
    setAddingItem(true)
    const catItems = items.filter(i => i.category_id === cat.id)
    const position = Math.max(0, ...catItems.map(i => i.position)) + 1
    const { data, error } = await supabase
      .from('menu_items')
      .insert({ category_id: cat.id, name, position, ...(price != null ? { price } : {}) })
      .select()
      .single()
    setAddingItem(false)
    if (error) { setError(error.message); return }
    setItems(is => [...is, data])
    setNewItemName('')
  }

  function onItemDragEnd(cat, { active, over }) {
    if (!over || active.id === over.id) return
    const catItems = items.filter(i => i.category_id === cat.id)
    const oldIdx = catItems.findIndex(i => i.id === active.id)
    const newIdx = catItems.findIndex(i => i.id === over.id)
    const reordered = arrayMove(catItems, oldIdx, newIdx).map((it, i) => ({ ...it, position: i + 1 }))
    const prev = items
    setItems(is => is
      .map(i => reordered.find(r => r.id === i.id) ?? i)
      .sort((a, b) => a.position - b.position))
    persistOrder('menu_items', prev, reordered, fetchAll)
  }

  // Presun do inej kategórie — zaradí sa na koniec cieľovej kategórie.
  // V minulosti vytvorené menu ostávajú zoskupené podľa pôvodnej kategórie (snapshot).
  function moveItemToCategory(item, categoryId) {
    if (!categoryId || categoryId === item.category_id) return
    const position = Math.max(0, ...items.filter(i => i.category_id === categoryId).map(i => i.position)) + 1
    patch('menu_items', item.id, { category_id: categoryId, position }, () =>
      setItems(is => is.map(i => i.id === item.id ? { ...i, category_id: categoryId, position } : i)))
  }

  async function deleteItem(item) {
    if (confirmDelete !== `item:${item.id}`) {
      setConfirmDelete(`item:${item.id}`)
      clearTimeout(confirmTimer.current)
      confirmTimer.current = setTimeout(() => setConfirmDelete(null), 4000)
      return
    }
    clearTimeout(confirmTimer.current)
    setConfirmDelete(null)
    await patch('menu_items', item.id, { archived_at: new Date().toISOString() }, () =>
      setItems(is => is.filter(i => i.id !== item.id)))
  }

  // ---- varianty položiek (podkategórie — napr. Náplň / Obal) ----

  // Zaklikávatko „má varianty". Vypnutie možnosti nemaže, len prestanú
  // byť povinné — dá sa to kedykoľvek vrátiť.
  function toggleVariants(item) {
    const has_variants = !item.has_variants
    patch('menu_items', item.id, { has_variants }, () =>
      setItems(is => is.map(i => i.id === item.id ? { ...i, has_variants } : i)))
  }

  async function addVariant(e, item) {
    e.preventDefault()
    const name = (newVariantName[item.id] ?? '').trim()
    if (!name) return
    const opts = variants.filter(v => v.item_id === item.id)
    const position = Math.max(0, ...opts.map(v => v.position)) + 1
    const { data, error } = await supabase
      .from('menu_item_variants')
      .insert({ item_id: item.id, name, position })
      .select()
      .single()
    if (error) { setError(error.message); return }
    setVariants(vs => [...vs, data])
    setNewVariantName(d => ({ ...d, [item.id]: '' }))
  }

  function onVariantDragEnd(item, { active, over }) {
    if (!over || active.id === over.id) return
    const opts = variants.filter(v => v.item_id === item.id)
    const oldIdx = opts.findIndex(v => v.id === active.id)
    const newIdx = opts.findIndex(v => v.id === over.id)
    const reordered = arrayMove(opts, oldIdx, newIdx).map((v, i) => ({ ...v, position: i + 1 }))
    const prev = variants
    setVariants(vs => vs
      .map(v => reordered.find(r => r.id === v.id) ?? v)
      .sort((a, b) => a.position - b.position))
    persistOrder('menu_item_variants', prev, reordered, fetchAll)
  }

  async function deleteVariant(v) {
    if (confirmDelete !== `variant:${v.id}`) {
      setConfirmDelete(`variant:${v.id}`)
      clearTimeout(confirmTimer.current)
      confirmTimer.current = setTimeout(() => setConfirmDelete(null), 4000)
      return
    }
    clearTimeout(confirmTimer.current)
    setConfirmDelete(null)
    await patch('menu_item_variants', v.id, { archived_at: new Date().toISOString() }, () =>
      setVariants(vs => vs.filter(x => x.id !== v.id)))
  }

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <div className="w-6 h-6 border-2 border-[#4cbfb3] border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  // Bloky kategórií — zoradené čísla blokov; medzi nimi sa kreslí oddeľovač
  const blocks = [...new Set(categories.map(c => c.block))].sort((a, b) => a - b)
  const maxBlock = blocks.length ? blocks[blocks.length - 1] : 1
  // Vyhľadávanie: kategórie s nájdenými položkami (podľa názvu alebo variantu,
  // ktorý sa pri položke zobrazuje), rozbalené, bez ťahania (poradie sa mení
  // len v celom zozname). Varianty nájdenej položky sa ukážu všetky, nájdené
  // sú zvýraznené.
  const q = normText(search.trim())
  const searching = q !== ''
  const matches = text => normText(text).includes(q)
  const itemsOf = cat => items.filter(i => i.category_id === cat.id && (!searching || matches(i.name)
    || (i.has_variants && variants.some(v => v.item_id === i.id && matches(v.name)))))
  // Zobrazené kategórie a ich bloky (pri categoryId len jedna; výber bloku
  // v karte ponúka ďalej všetky bloky)
  const shownCats = categoryId
    ? categories.filter(c => c.id === categoryId)
    : searching ? categories.filter(c => itemsOf(c).length) : categories
  const shownBlocks = blocks.filter(b => shownCats.some(c => c.block === b))

  return (
    <div className="space-y-3">
      {error && (
        <p className="text-sm text-red-600 bg-red-50 border border-red-200 px-3 py-2 rounded-lg">
          {error}
        </p>
      )}

      {categoryId && !shownCats.length && (
        <p className="text-sm text-gray-500 py-4 text-center">
          Táto kategória je v katalógu vymazaná — upraviť sa už nedá.
        </p>
      )}

      {/* Hľadanie položky (aj podľa variantu) */}
      {!categoryId && (
        <div className="relative">
          <IconSearch size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Hľadať položku alebo variant"
            className="w-full border border-gray-300 rounded-lg pl-9 pr-9 py-2 text-sm bg-white
                       focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Zrušiť hľadanie"
              className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded flex items-center
                         justify-center text-gray-400 hover:text-gray-600"
            >
              <IconX size={15} />
            </button>
          )}
        </div>
      )}

      {searching && !shownCats.length && (
        <p className="text-sm text-gray-500 py-4 text-center">Nič sa nenašlo.</p>
      )}

      {/* Nová kategória */}
      {!categoryId && !searching && (
      <form onSubmit={addCategory} className="flex gap-2">
        <input
          value={newCatName}
          onChange={e => setNewCatName(e.target.value)}
          placeholder="Názov novej kategórie"
          className="flex-1 min-w-0 border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white
                     focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        <button
          type="submit"
          disabled={!newCatName.trim()}
          className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-bold
                     transition-opacity hover:opacity-90 disabled:opacity-50"
          style={{ background: '#4cbfb3', color: '#0a2d2a' }}
        >
          <IconPlus size={16} stroke={2.5} />
          Pridať
        </button>
      </form>
      )}

      <div className="space-y-3">
        {shownBlocks.map((block, bIdx) => (
          <Fragment key={block}>
            {bIdx > 0 && <div className="h-1.5 bg-[#8fa6b2] rounded-full" />}
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={e => onCategoryDragEnd(block, e)}>
              <SortableContext items={shownCats.filter(c => c.block === block).map(c => c.id)} strategy={verticalListSortingStrategy}>
                <div className="space-y-3">
                  {shownCats.filter(c => c.block === block).map(cat => {
              const catItems = itemsOf(cat)
              const expanded = searching || expandedId === cat.id
              const pKey     = presetKey(cat)
              return (
                <SortableRow
                  key={cat.id}
                  id={cat.id}
                  className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden"
                >
                  {handleProps => (
                    <>
                      {/* Hlavička kategórie; pri hľadaní bez úchytky */}
                      <div className="px-3 py-2 flex items-center gap-1.5 flex-wrap">
                        {searching ? <span className="w-7 shrink-0" /> : <DragHandle {...handleProps} />}

                        <button
                          onClick={() => { setExpandedId(expanded ? null : cat.id); setNewItemName('') }}
                          disabled={searching}
                          aria-label={expanded ? 'Zbaliť' : 'Rozbaliť'}
                          className="w-7 h-7 shrink-0 rounded flex items-center justify-center
                                     text-gray-400 hover:text-gray-600 hover:bg-gray-50 disabled:opacity-40"
                        >
                          {expanded ? <IconChevronDown size={16} /> : <IconChevronRight size={16} />}
                        </button>

                        <BlurInput
                          value={cat.name}
                          onSave={name => {
                            if (!name.trim()) return
                            patch('menu_categories', cat.id, { name: name.trim() }, () =>
                              setCategories(cs => cs.map(c => c.id === cat.id ? { ...c, name: name.trim() } : c)))
                          }}
                          className="flex-1 min-w-[120px] font-semibold text-gray-900"
                        />

                        <span className="text-xs text-gray-400 shrink-0">{catItems.length} pol.</span>

                        <label className="flex items-center gap-1 text-xs text-gray-500 shrink-0"
                               title="Max. počet položiek pri tvorbe menu">
                          max
                          <BlurInput
                            type="number"
                            min="1"
                            value={cat.max_items ?? ''}
                            placeholder="∞"
                            onSave={v => {
                              const max_items = v === '' ? null : Math.max(1, Number(v))
                              patch('menu_categories', cat.id, { max_items }, () =>
                                setCategories(cs => cs.map(c => c.id === cat.id ? { ...c, max_items } : c)))
                            }}
                            className="w-14 text-center border-gray-200"
                          />
                        </label>

                        <label className="flex items-center gap-1 text-xs text-gray-500 shrink-0"
                               title="Sumár pre kuchyňu — množstvo na osobu + jednotka">
                          jedn.
                          <BlurInput
                            type="number"
                            min="0"
                            step="any"
                            value={cat.default_amount ?? ''}
                            placeholder="0"
                            onSave={v => {
                              const default_amount = v === '' ? null : Number(v)
                              patch('menu_categories', cat.id, { default_amount }, () =>
                                setCategories(cs => cs.map(c => c.id === cat.id ? { ...c, default_amount } : c)))
                            }}
                            className="w-14 text-center border-gray-200"
                          />
                          <BlurInput
                            value={cat.default_unit ?? ''}
                            placeholder="ks"
                            onSave={v => {
                              const default_unit = v.trim() || null
                              patch('menu_categories', cat.id, { default_unit }, () =>
                                setCategories(cs => cs.map(c => c.id === cat.id ? { ...c, default_unit } : c)))
                            }}
                            className="w-12 text-center border-gray-200"
                          />
                        </label>

                        <select
                          value={pKey}
                          onChange={e => setQtyPreset(cat, e.target.value)}
                          title="Pravidlá množstva položiek"
                          className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white text-gray-700
                                     shrink-0 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        >
                          {QTY_PRESETS.map(p => (
                            <option key={p.key} value={p.key}>{p.label}</option>
                          ))}
                          {pKey === 'custom' && (
                            <option value="custom" disabled>
                              Vlastné ({cat.qty_min}–{cat.qty_max} {cat.qty_unit})
                            </option>
                          )}
                        </select>

                        <select
                          value={cat.block}
                          onChange={e => moveCategoryToBlock(cat, Number(e.target.value))}
                          title="Blok kategórie"
                          className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white text-gray-700
                                     shrink-0 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        >
                          {blocks.map(b => <option key={b} value={b}>Blok {b}</option>)}
                          <option value={maxBlock + 1}>+ nový blok</option>
                        </select>

                        {!categoryId && (
                        <button
                          onClick={() => deleteCategory(cat)}
                          title="Vymazať kategóriu (archivuje sa — staré menu ostanú)"
                          aria-label="Vymazať kategóriu"
                          className={`px-2 py-1.5 rounded-md text-xs font-bold border transition-colors
                                      inline-flex items-center gap-1 shrink-0
                                      ${confirmDelete === `cat:${cat.id}`
                                        ? 'bg-red-600 border-red-600 text-white hover:bg-red-700'
                                        : 'border-gray-200 text-gray-400 hover:text-red-600 hover:border-red-300 hover:bg-red-50'}`}
                        >
                          <IconTrash size={14} />
                          {confirmDelete === `cat:${cat.id}` && 'Naozaj?'}
                        </button>
                        )}
                      </div>

                      {/* Položky kategórie */}
                      {expanded && (
                        <div className="border-t border-gray-100">
                          <DndContext
                            sensors={sensors}
                            collisionDetection={closestCenter}
                            onDragEnd={e => onItemDragEnd(cat, e)}
                          >
                            <SortableContext items={catItems.map(i => i.id)} strategy={verticalListSortingStrategy}>
                              {catItems.map(item => {
                                const itemVariants = variants.filter(v => v.item_id === item.id)
                                return (
                                <SortableRow
                                  key={item.id}
                                  id={item.id}
                                  className="border-b border-gray-50 bg-white"
                                >
                                  {itemHandleProps => (
                                    <>
                                      <div className="px-3 py-1.5 flex items-center gap-1.5 flex-wrap">
                                      {searching ? <span className="w-7 shrink-0" /> : <DragHandle {...itemHandleProps} />}

                                      <BlurInput
                                        value={item.name}
                                        onSave={name => {
                                          if (!name.trim()) return
                                          patch('menu_items', item.id, { name: name.trim() }, () =>
                                            setItems(is => is.map(i => i.id === item.id ? { ...i, name: name.trim() } : i)))
                                        }}
                                        className="flex-1 min-w-[160px] text-gray-800"
                                      />

                                      {/* Cena — len studená kuchyňa (cenník pre Vyúčtovanie) */}
                                      {cat.block === COLD_BLOCK && (
                                        <PriceField
                                          value={item.price}
                                          unit={cat.qty_unit}
                                          onSave={price =>
                                            patch('menu_items', item.id, { price }, () =>
                                              setItems(is => is.map(i => i.id === item.id ? { ...i, price } : i)))}
                                        />
                                      )}

                                      <button
                                        onClick={() => toggleVariants(item)}
                                        title="Varianty položky — podkategória s možnosťami (napr. Náplň, Obal)"
                                        aria-pressed={!!item.has_variants}
                                        className={`px-2 py-1.5 rounded-md text-xs font-bold border transition-colors
                                                    inline-flex items-center gap-1 shrink-0
                                                    ${item.has_variants
                                                      ? 'border-[#4cbfb3] bg-[#eaf7f5] text-[#1a6e66]'
                                                      : 'border-gray-200 text-gray-400 hover:text-gray-600 hover:border-gray-300'}`}
                                      >
                                        <IconListCheck size={14} />
                                        {item.has_variants
                                          ? (item.variant_group_name?.trim() || 'Varianty')
                                          : 'Varianty'}
                                        {item.has_variants && (
                                          <span className="font-normal opacity-60">{itemVariants.length}</span>
                                        )}
                                      </button>

                                      {/* Receptúra — sivá = bez receptúry, zelená = počet
                                          surovín alebo „Surovina" (položka je sama surovinou),
                                          oranžová = sama surovinou, ešte bez kategórie surovín */}
                                      {(() => {
                                        const st = recipeStatus[item.id]
                                        const filled = st?.isIngredient || st?.lines > 0
                                        const pending = st?.isIngredient && !st.selfReady
                                        return (
                                          <button
                                            onClick={() => setRecipeItemId(item.id)}
                                            title={pending
                                              ? 'Položka je sama surovinou, ale nemá kategóriu surovín — v kalkulácii surovín je bez receptúry'
                                              : 'Receptúra — suroviny pre kalkuláciu surovín'}
                                            className={`px-2 py-1.5 rounded-md text-xs font-bold border transition-colors
                                                        inline-flex items-center gap-1 shrink-0
                                                        ${pending
                                                          ? 'border-[#e0a43a] bg-[#fdf4e3] text-[#a87d20]'
                                                          : filled
                                                            ? 'border-[#4cbfb3] bg-[#eaf7f5] text-[#1a6e66]'
                                                            : 'border-gray-200 text-gray-400 hover:text-gray-600 hover:border-gray-300'}`}
                                          >
                                            <IconChefHat size={14} />
                                            {st?.isIngredient ? 'Surovina' : 'Receptúra'}
                                            {!st?.isIngredient && st?.lines > 0 && (
                                              <span className="font-normal opacity-60">{st.lines}</span>
                                            )}
                                          </button>
                                        )
                                      })()}

                                      <ColorPicker
                                        value={item.color ?? null}
                                        onChange={color =>
                                          patch('menu_items', item.id, { color }, () =>
                                            setItems(is => is.map(i => i.id === item.id ? { ...i, color } : i)))}
                                      />

                                      <select
                                        value={item.category_id}
                                        onChange={e => moveItemToCategory(item, e.target.value)}
                                        title="Presunúť do inej kategórie"
                                        className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white
                                                   text-gray-500 shrink-0 max-w-[140px]
                                                   focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                      >
                                        {categories.map(c => (
                                          <option key={c.id} value={c.id}>{c.name}</option>
                                        ))}
                                      </select>

                                      <button
                                        onClick={() => deleteItem(item)}
                                        title="Vymazať položku (archivuje sa — staré menu ostanú)"
                                        aria-label="Vymazať položku"
                                        className={`px-2 py-1.5 rounded-md text-xs font-bold border transition-colors
                                                    inline-flex items-center gap-1 shrink-0
                                                    ${confirmDelete === `item:${item.id}`
                                                      ? 'bg-red-600 border-red-600 text-white hover:bg-red-700'
                                                      : 'border-gray-200 text-gray-400 hover:text-red-600 hover:border-red-300 hover:bg-red-50'}`}
                                      >
                                        <IconTrash size={14} />
                                        {confirmDelete === `item:${item.id}` && 'Naozaj?'}
                                      </button>
                                      </div>

                                      {/* Varianty položky — názov skupiny + možnosti
                                          (poradie ťahaním, mazanie = archivácia) */}
                                      {item.has_variants && (
                                        <div className="px-3 pb-2.5 pl-10 bg-[#f7fbfc] border-t border-gray-50">
                                          <div className="flex items-center gap-2 pt-2 pb-1.5 flex-wrap">
                                            <span className="text-[11px] font-bold uppercase tracking-wider
                                                             text-[#5d7d8e] shrink-0">
                                              Názov skupiny
                                            </span>
                                            <BlurInput
                                              value={item.variant_group_name ?? ''}
                                              placeholder="Náplň"
                                              onSave={v => {
                                                const variant_group_name = v.trim() || null
                                                patch('menu_items', item.id, { variant_group_name }, () =>
                                                  setItems(is => is.map(i =>
                                                    i.id === item.id ? { ...i, variant_group_name } : i)))
                                              }}
                                              className="w-40 border-gray-200 bg-white"
                                            />
                                            <span className="text-[11px] text-gray-400">
                                              vo výbere povinné, vždy práve jedna možnosť
                                            </span>
                                          </div>

                                          <DndContext
                                            sensors={sensors}
                                            collisionDetection={closestCenter}
                                            onDragEnd={e => onVariantDragEnd(item, e)}
                                          >
                                            <SortableContext
                                              items={itemVariants.map(v => v.id)}
                                              strategy={verticalListSortingStrategy}
                                            >
                                              <div className="space-y-1">
                                                {itemVariants.map(v => (
                                                  <SortableRow
                                                    key={v.id}
                                                    id={v.id}
                                                    className={`flex items-center gap-1 rounded-lg border pr-1
                                                                ${searching && matches(v.name)
                                                                  ? 'bg-[#eaf7f5] border-[#4cbfb3]'
                                                                  : 'bg-white border-gray-100'}`}
                                                  >
                                                    {vHandleProps => (
                                                      <>
                                                        <DragHandle {...vHandleProps} />
                                                        <BlurInput
                                                          value={v.name}
                                                          onSave={name => {
                                                            if (!name.trim()) return
                                                            patch('menu_item_variants', v.id, { name: name.trim() }, () =>
                                                              setVariants(vs => vs.map(x =>
                                                                x.id === v.id ? { ...x, name: name.trim() } : x)))
                                                          }}
                                                          className="flex-1 min-w-[120px] text-gray-800"
                                                        />
                                                        <button
                                                          onClick={() => deleteVariant(v)}
                                                          title="Vymazať možnosť (archivuje sa — staré menu ostanú)"
                                                          aria-label="Vymazať možnosť"
                                                          className={`px-2 py-1 rounded-md text-xs font-bold border
                                                                      transition-colors inline-flex items-center gap-1 shrink-0
                                                                      ${confirmDelete === `variant:${v.id}`
                                                                        ? 'bg-red-600 border-red-600 text-white hover:bg-red-700'
                                                                        : 'border-gray-200 text-gray-400 hover:text-red-600 hover:border-red-300 hover:bg-red-50'}`}
                                                        >
                                                          <IconTrash size={13} />
                                                          {confirmDelete === `variant:${v.id}` && 'Naozaj?'}
                                                        </button>
                                                      </>
                                                    )}
                                                  </SortableRow>
                                                ))}
                                              </div>
                                            </SortableContext>
                                          </DndContext>

                                          {itemVariants.length === 0 && (
                                            <p className="text-[11px] text-[#a87d20] py-1">
                                              Zatiaľ žiadna možnosť — kým tu nič nie je, variant sa vo výbere nevyžaduje.
                                            </p>
                                          )}

                                          <form
                                            onSubmit={e => addVariant(e, item)}
                                            className="flex gap-2 pt-1.5"
                                          >
                                            <input
                                              value={newVariantName[item.id] ?? ''}
                                              onChange={e => setNewVariantName(d => ({ ...d, [item.id]: e.target.value }))}
                                              placeholder="Nová možnosť (napr. oštiepok)"
                                              className="flex-1 min-w-0 border border-gray-300 rounded-lg px-3 py-1.5
                                                         text-sm bg-white focus:outline-none focus:ring-2
                                                         focus:ring-indigo-500"
                                            />
                                            <button
                                              type="submit"
                                              disabled={!(newVariantName[item.id] ?? '').trim()}
                                              className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold
                                                         transition-opacity hover:opacity-90 disabled:opacity-50"
                                              style={{ background: '#4cbfb3', color: '#0a2d2a' }}
                                            >
                                              <IconPlus size={14} stroke={2.5} />
                                              Pridať
                                            </button>
                                          </form>
                                        </div>
                                      )}
                                    </>
                                  )}
                                </SortableRow>
                                )
                              })}
                            </SortableContext>
                          </DndContext>

                          {/* Nová položka */}
                          {!searching && (
                          <form onSubmit={e => addItem(e, cat)} className="px-3 py-2 flex gap-2 bg-gray-50/60">
                            <input
                              value={newItemName}
                              onChange={e => setNewItemName(e.target.value)}
                              placeholder="Názov novej položky"
                              className="flex-1 min-w-0 border border-gray-300 rounded-lg px-3 py-1.5 text-sm bg-white
                                         focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                            <button
                              type="submit"
                              disabled={!newItemName.trim()}
                              className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold
                                         transition-opacity hover:opacity-90 disabled:opacity-50"
                              style={{ background: '#4cbfb3', color: '#0a2d2a' }}
                            >
                              <IconPlus size={14} stroke={2.5} />
                              Pridať
                            </button>
                          </form>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </SortableRow>
              )
                  })}
                </div>
              </SortableContext>
            </DndContext>
          </Fragment>
        ))}
      </div>

      {/* Export katalógu do Excelu */}
      {!categoryId && (
      <div className="pt-2 border-t border-gray-100">
        <button
          type="button"
          onClick={handleExport}
          disabled={exporting}
          className="inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-bold
                     transition-opacity hover:opacity-90 disabled:opacity-60"
          style={{ background: '#4cbfb3', color: '#0a2d2a' }}
        >
          {exporting
            ? <IconLoader2 size={17} className="animate-spin" />
            : <IconFileSpreadsheet size={17} />}
          {exporting ? 'Pripravujem…' : 'Export do Excelu'}
        </button>
        {exportErr && <p className="mt-2 text-xs text-red-500">{exportErr}</p>}
      </div>
      )}

      {/* Okno receptúry položky; po zavretí sa obnoví stav ikon. Cez portál
          do body — nastavenia môžu byť samé v okne (výber v menu → koliesko) */}
      {recipeItemId && (() => {
        const item = items.find(i => i.id === recipeItemId)
        if (!item) return null
        return createPortal(
          <RecipeModal
            item={item}
            category={categories.find(c => c.id === item.category_id)}
            variants={item.has_variants ? variants.filter(v => v.item_id === item.id) : []}
            onClose={() => { setRecipeItemId(null); loadRecipeStatus() }}
          />,
          document.body,
        )
      })()}

      {/* Cena novej položky studenej kuchyne — povinná, Zrušiť = položka nevznikne */}
      {pricePrompt && createPortal(
        <ItemPriceDialog
          name={pricePrompt.name}
          unit={pricePrompt.cat.qty_unit}
          busy={addingItem}
          onConfirm={async price => {
            await insertItem(pricePrompt.cat, pricePrompt.name, price)
            setPricePrompt(null)
          }}
          onCancel={() => setPricePrompt(null)}
        />,
        document.body,
      )}
    </div>
  )
}
