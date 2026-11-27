// Kalkulácia pre kuchyňu — výpočet a formát jedného riadku.
// Spoločné pre obrazovku (MenuEditor) aj lístok do kuchyne (kitchenTicket),
// aby čísla na lístku vždy sedeli s adminom.

import { selCatId } from './menuVariants'
import { KIDS_TOAST_CATEGORY, PER_PERSON_BLOCKS, TOAST_CATEGORY } from './menuSummary'

// Množstvo: 0.5 → „0,5"
export const fmtQty = q => String(Number(q)).replace('.', ',')

// Výnimka natvrdo: Ryža — porcia na osobu je v uvarenom stave, kuchyňa však
// potrebuje surovú ryžu, teda polovicu množstva. Podľa ID položky
// (menu_items.id) v jej kategórii (menu_categories.id), na názve nezáleží.
const COOKED_RICE = [
  { category: '9eea1fd0-f5e5-4436-9814-40517455e498', item: '0bea09e2-2761-41dd-827d-9ed61b754f06' }, // Príloha → Ryža
  { category: '7efaedf5-96c3-4086-aef8-762bba9e8318', item: '1f2ab805-08d2-4e09-adee-e16cfc95bd96' }, // Jedlo deti → Ryža
]
const isCookedRice = (sel, cat) => COOKED_RICE.some(r => r.category === cat.id && r.item === sel.item_id)

// Polievka dospelých (blok 1; deťom ju pridáva zrkadlenie) — podľa ID kategórie
export const SOUP_CATEGORY = '3d7811c8-e75e-4e6e-a216-ae524365ad2c'

// VÝNIMKA NATVRDO: Polievka špeciál (blok 3). Bez ohľadu na to, ktorá polievka
// je vybratá, jej objem (naklikané ks × porcia kategórie, 0,33 L) sa na lístku
// do kuchyne pripočíta k polievke v bloku 0 (dospelí + deti + špeciály).
// Objem sa vedome neprepočítava na vývar a iné polievky — user to nechce
// komplikovať, nevadí, keď sa vývaru nachystá viac (13. 10. 2026).
// V bloku špeciál má vlastný kontrolný súčet (jedlá a polievky zvlášť).
export const SPECIAL_SOUP_CATEGORY = 'd4de68bb-658b-4c07-8501-08761f48897c' // Polievka špeciál

// Počet osôb, ktorým sa v kalkulácii násobí porcia položky kategórie cat
// v bloku (null = blok sa nenásobí, berie sa naklikané množstvo). Prípitky
// podľa kategórie v ktoromkoľvek bloku (calc.drinkCount v menuSummaryConfig;
// null = počet osôb nie je známy, prípitok bez čísla)
export function calcCount(summary, block, cat) {
  const drink = summary.calc?.drinkCount?.[cat.id]
  if (drink !== undefined) return drink
  return summary.calc?.countByBlock?.[block] ?? null
}

// Prípitky sa násobia počtom osôb ako bloky hlavného jedla (calcQtyOf)
const TOAST_CATEGORIES = [TOAST_CATEGORY, KIDS_TOAST_CATEGORY]

// Počet osôb v nadpise sekcie (kalkulácia aj zhrnutie pre zákazníka): počet,
// ktorým sa sekcia násobí, inak počet špeciálov alebo pevný počet bloku (raut)
export function sectionHeadCount(summary, block) {
  return summary.calc?.countByBlock?.[block]
    ?? (block === summary.checkBlock ? summary.checkTarget : summary.fixedQty?.[block])
}

// Riadok kalkulácie pre vybratú položku.
// catSels: všetky výbery v kategórii položky (podiel porcie 1/2, 1/3…)
// count:   počet osôb, ktorým sa jednotkové množstvo násobí;
//          null = sekcia sa nenásobí → naklikané množstvo, ak ho kategória má
// Vracia: split (počet položiek pri podiele, inak null), jedn (porcia na osobu),
// jednNote (doplnok k porcii, napr. „v hotovom stave"), mnozstvo (spolu) —
// sformátované texty, null = nie je čo ukázať; amount = číslo, unit = jeho jednotka;
// served = množstvo jedla ako v menu, bez výnimky surovej ryže (jedlá v surovom
// stave, ryža v hotovom) — ním sa násobia receptúry v kalkulácii surovín
export function calcLine(sel, cat, catSels, count) {
  const split = cat.split_portions && catSels.length > 1 ? catSels.length : null
  const rice = isCookedRice(sel, cat)
  const unitSuffix = cat.default_unit ? ` ${cat.default_unit}` : ''
  const jednAmount = cat.default_amount != null
    ? Math.round((Number(cat.default_amount) / (split ?? 1)) * 1000) / 1000
    : null
  let amount = null
  let served = null
  let mnozstvo = null
  let unit = null
  if (count != null && jednAmount != null) {
    amount = Math.round(jednAmount * count * (rice ? 50 : 100)) / 100
    served = Math.round(jednAmount * count * 100) / 100
    mnozstvo = `${fmtQty(amount)}${unitSuffix}`
    unit = cat.default_unit ?? null
  } else if (count == null && cat.qty_step != null) {
    amount = Number(sel.quantity)
    served = amount
    mnozstvo = `${fmtQty(sel.quantity)}${cat.qty_unit ? ` ${cat.qty_unit}` : ''}`
    unit = cat.qty_unit ?? null
  }
  return {
    split,
    jedn: jednAmount != null ? `${fmtQty(jednAmount)}${unitSuffix}` : null,
    jednNote: rice && jednAmount != null ? 'v hotovom stave' : null,
    amount,
    served,
    unit,
    mnozstvo,
  }
}

// Množstvo jedla kategórie v kalkulácii pre kuchyňu — v jeho jednotke sa píše
// dávka receptúry (Nastavenia → Menu → receptúra). Bloky násobené počtom osôb
// a prípitky: porcia kategórie × osoby (portion = porcia na osobu, split = delí sa pri
// 2+ položkách); ostatné bloky: naklikané množstvo. Rovnaké pravidlá ako calcLine.
// null = kategória v kalkulácii množstvo nemá.
export function calcQtyOf(cat) {
  if (PER_PERSON_BLOCKS.includes(cat.block) || TOAST_CATEGORIES.includes(cat.id)) {
    return cat.default_amount != null
      ? { unit: cat.default_unit ?? null, portion: Number(cat.default_amount), split: !!cat.split_portions }
      : null
  }
  return cat.qty_step != null ? { unit: cat.qty_unit ?? null, portion: null, split: false } : null
}

// Kategórie pre menu jednej akcie: živý katalóg, ale kategórie zamrazených
// výberov (akcia už prebehla) podľa ich snapshotu — názov, blok, porcia…
// v čase akcie; kategória, ktorá v katalógu už nie je, sa doplní
function categoriesForMenu(categories, selections) {
  const frozen = new Map()
  for (const sel of selections) {
    if (sel.frozen_at && sel.frozen_category) frozen.set(sel.frozen_category.id, sel.frozen_category)
  }
  if (!frozen.size) return categories
  return [
    ...categories.map(c => frozen.get(c.id) ?? c),
    ...[...frozen.values()].filter(f => !categories.some(c => c.id === f.id)),
  ].sort((a, b) => a.block - b.block || a.position - b.position)
}

// Výbery menu zoskupené po kategóriách a do sekcií (blokov) tak, ako ich ukazuje
// kalkulácia — spoločné pre MenuEditor a sumár jedál na dashboarde.
// Kategória výberu je aktuálna z katalógu (selCatId); archivovaná kategória sa
// ukáže len s výberom; skryté bloky (napr. vypnutý raut) sa vynechajú;
// zrkadlenie (summary.mirror) dá polievku dospelých aj deťom.
// sections sa skladajú len so summary (bloky s výberom, v poradí; bez blokov
// s 0 osobami zo summary.hideZeroBlocks).
// selections musia patriť jednej akcii (zamrazené kategórie sú jej vlastné);
// categories vo výsledku = kategórie, s ktorými menu počíta.
export function buildMenuSections({ categories: catalog, selections, summary, hiddenBlocks }) {
  const categories = categoriesForMenu(catalog, selections)
  const selsByCat = {}
  for (const sel of selections) (selsByCat[selCatId(sel)] ??= []).push(sel)

  const hidden = new Set(hiddenBlocks ?? [])
  const blockOf = Object.fromEntries(categories.map(c => [c.id, c.block]))
  const activeSelections = selections.filter(sel => !hidden.has(blockOf[selCatId(sel)]))
  const visibleCats = categories.filter(c =>
    !hidden.has(c.block) && (!c.archived_at || (selsByCat[c.id]?.length > 0))
  )

  const sections = []
  if (summary) {
    // Bloky bez osôb (summary.hideZeroBlocks — deti pri 0 deťoch s jedlom) sa
    // v sumári vynechajú, aj so zrkadlenou polievkou; lístok do kuchyne
    // sekcie s 0 osobami vynecháva sám
    const zeroBlocks = new Set(
      (summary.hideZeroBlocks ?? []).filter(b => summary.calc?.countByBlock?.[b] === 0)
    )
    for (const cat of visibleCats) {
      const sels = selsByCat[cat.id] ?? []
      if (!sels.length || zeroBlocks.has(cat.block)) continue
      let entry = sections.find(s => s.block === cat.block)
      if (!entry) { entry = { block: cat.block, items: [] }; sections.push(entry) }
      for (const sel of sels) entry.items.push({ sel, cat })
    }
    // Zrkadlenie (napr. polievka pre dospelých → automaticky aj deťom);
    // pri skrytom zdrojovom alebo cieľovom bloku (vypnuté hlavné jedlo)
    // ani pri cieľovom bloku bez osôb nie
    if (summary.mirror && !hidden.has(summary.mirror.toBlock) && !zeroBlocks.has(summary.mirror.toBlock)) {
      const mirrored = categories
        .filter(c => c.name === summary.mirror.fromCategory && !hidden.has(c.block))
        .flatMap(c => (selsByCat[c.id] ?? []).map(sel => ({ sel, cat: c })))
      if (mirrored.length) {
        let entry = sections.find(s => s.block === summary.mirror.toBlock)
        if (!entry) {
          entry = { block: summary.mirror.toBlock, items: [] }
          sections.push(entry)
          sections.sort((a, b) => a.block - b.block)
        }
        entry.items = [...mirrored, ...entry.items]
      }
    }
  }
  return { selsByCat, activeSelections, visibleCats, sections, categories }
}
