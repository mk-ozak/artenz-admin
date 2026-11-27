// Nastavenie menu rezervácie pre MenuEditor (kalkulácia, tlač) — sekcie podľa
// blokov a počty osôb. Spoločné pre detail rezervácie (BookingMenu) a sumár
// jedál na dashboarde, aby sa všade počítalo rovnako.

import { parseAmount } from './ingredients'

// Bloky rautu v kg (Raut + Prílohy pre raut) — kontrola kíl, štítky RAUT,
// rámček RAUT na lístku, VO v nich nemení množstvá
export const RAUT_BLOCKS = [4, 5]

// Komplet jedlo v raute — zadáva sa v ks, do kíl rautu sa nepočíta (ako
// studená kuchyňa), ale patrí k rautu: pri vypnutom raute sa skryje
export const RAUT_COMPLETE_BLOCK = 6

// Studená kuchyňa — ks, mimo rautu; na termo tlači aj samostatný lístok za rezom
export const COLD_BLOCK = 7

// Bloky, ktoré sa skryjú pri vypnutom raute (menu, kalkulácia aj tlač)
export const RAUT_TOGGLE_BLOCKS = [...RAUT_BLOCKS, RAUT_COMPLETE_BLOCK]

// Bloky hlavného jedla (dospelí, deti, špeciály) — pri vypnutom hlavnom jedle sa skryjú
export const MAIN_BLOCKS = [1, 2, 3]

// Nápoje (Prípitok, Detský prípitok, Pivo…) — blok nad hlavným jedlom, vypínače
// hlavného jedla ani rautu ho neskrývajú; catering a objednávky VO ho nemajú
// (drinksOnOf). Na lístku do kuchyne sa netlačí ako sekcia, ale pod názvom akcie.
export const DRINKS_BLOCK = 0

// Prípitky podľa ID kategórie (menu_categories.id) — počet kusov sa ráta
// z počtu osôb (drinkCount v menuSummaryConfig) aj v starých zamrazených menu,
// kde ešte boli v blokoch hlavného jedla (1 a 2)
export const TOAST_CATEGORY      = 'e9d6904c-5fa5-464a-ab00-5fea29f52b49' // Prípitok
export const KIDS_TOAST_CATEGORY = 'ca3b1eec-d8eb-4323-a227-d8171750d9aa' // Detský prípitok

// Má akcia (riadok bookings) blok Nápoje? Catering ani VO (VO je tiež v sále CATERING) nie
export const drinksOnOf = row => !row?.is_vo && row?.hall !== 'CATERING'

// Bloky, ktoré kalkulácia pre kuchyňu násobí počtom osôb (porcia kategórie ×
// osoby) — 1 = dospelí, 2 = deti s jedlom (calc.countByBlock v menuSummaryConfig);
// v ostatných blokoch sa berie naklikané množstvo
export const PER_PERSON_BLOCKS = [1, 2]

// Skryté bloky podľa prepínačov Hlavné jedlo / Raut a nápojov akcie
// (drinksOnOf) — menu, kalkulácia aj tlač
export function hiddenBlocksOf({ mainOn = true, rautOn = true, drinksOn = true }) {
  return [
    ...(drinksOn ? [] : [DRINKS_BLOCK]),
    ...(mainOn ? [] : MAIN_BLOCKS),
    ...(rautOn ? [] : RAUT_TOGGLE_BLOCKS),
  ]
}

// "HH:MM:SS" z DB → "HH:MM", prázdne → ''
export const timeOf = t => (t ? String(t).slice(0, 5) : '')

// Čas v hlavičke lístka do kuchyne: čas hlavného jedla, bez hlavného jedla čas rautu
export function ticketTimeOf(row) {
  return row?.main_enabled === false ? timeOf(row?.raut_time) : timeOf(row?.main_time)
}

// Názvy blokov (sekcie kalkulácie a tlače; aj katalóg pre hlasové zadanie menu)
export const BLOCK_TITLES = {
  [DRINKS_BLOCK]: 'Nápoje',
  1: 'Hlavné jedlo - dospelí',
  2: 'Hlavné jedlo deti',
  3: 'Hlavné jedlo špeciál',
  4: 'Raut',
  5: 'Prílohy pre raut',
  [RAUT_COMPLETE_BLOCK]: 'Komplet jedlo v raute',
  [COLD_BLOCK]: 'Studená kuchyňa',
}

// Riadok z bookings → počty hostí a požiadavky ku strave (tvar formulára v BookingMenu)
// Očakávaných hostí z menu (riadok z bookings) — podľa čoho ho počíta databáza
// do dňa akcie (trigger bookings_zz_expected_guests; vzorec meň len tam):
//   'main' hlavné jedlo:        dospelí + špeciály + deti s jedlom × 0,7
//   'raut' len raut:            počet ľudí na raut (ako rautTotalOf)
//   'kg'   len raut v kilách:   1 (paušál)
//   'none' ani hlavné jedlo, ani raut → prázdne (v appke načerveno)
//   null   menu nie je vytvorené — Očakávaných hostí sa zadáva ručne
// Výsledok sa zaokrúhľuje na celé osoby aritmeticky (12,5 → 13).
export function menuGuestsMode(row) {
  if (!row?.menu_created) return null
  if (row.main_enabled ?? true) return 'main'
  if (row.raut_enabled ?? true) return row.raut_by_kg ? 'kg' : 'raut'
  return 'none'
}

export function detailsFromRow(row) {
  return {
    guestsAdults:       row?.guests_adults ?? '',
    guestsAdultsNoMeal: row?.guests_adults_no_meal ?? '',
    guestsSpecials:     row?.guests_specials ?? '',
    guestsKidsMeal:     row?.guests_kids_meal ?? '',
    guestsKidsNoMeal:   row?.guests_kids_no_meal ?? '',
    rautExtra:          row?.raut_extra ?? '',
    rautGrams:          row?.raut_grams ?? 200,
    // ZADAŤ KILÁ — raut zadaný rovno celkovou hmotnosťou (text poľa „12,5")
    rautByKg:           row?.raut_by_kg ?? false,
    rautKg:             kgText(row?.raut_kg),
    notes:              row?.notes ?? '',
    mainNotes:          row?.main_notes ?? '',
    rautNotes:          row?.raut_notes ?? '',
  }
}

// Celková hmotnosť rautu: kg → text poľa (12.5 → „12,5", prázdne → '')
export const kgText = kg => (kg != null ? String(kg).replace('.', ',') : '')

// Text poľa celkovej hmotnosti rautu → kg na 2 desatinné miesta (berie aj
// čiarku); prázdne, neplatné alebo záporné → null
export function rautKgValue(text) {
  const kg = parseAmount(text)
  return kg != null && kg >= 0 ? Math.round(kg * 100) / 100 : null
}

// Počet ľudí na raut = (dospelí + špeciály) + zaokrúhlené nahor(deti s jedlom / 2)
// + raut navyše/menej
export function rautTotalOf(details) {
  if (!details) return 0
  return (Number(details.guestsAdults) || 0) + (Number(details.guestsSpecials) || 0)
    + Math.ceil((Number(details.guestsKidsMeal) || 0) / 2)
    + (Number(details.rautExtra) || 0)
}

// Počet prípitkov (kusov) podľa kategórie, null = bez čísla:
//   hlavné jedlo zapnuté: Prípitok = dospelí + špeciály, Detský = deti s jedlom
//   len raut (podľa ľudí): Prípitok = počet ľudí na raut (toľko, koľko je porcií
//     v raute), Detský = deti s jedlom, keď sú zadané
//   raut v kg, ani hlavné jedlo, ani raut: počet ľudí nie je známy → bez čísla
function drinkCountOf(details, { mainOn, rautOn, rautTotal }) {
  if (mainOn) {
    return {
      [TOAST_CATEGORY]:      (Number(details.guestsAdults) || 0) + (Number(details.guestsSpecials) || 0),
      [KIDS_TOAST_CATEGORY]: Number(details.guestsKidsMeal) || 0,
    }
  }
  const kidsEntered = details.guestsKidsMeal !== '' && details.guestsKidsMeal != null
  const byPeople = rautOn && !details.rautByKg
  return {
    [TOAST_CATEGORY]:      byPeople ? Math.max(rautTotal, 0) : null,
    [KIDS_TOAST_CATEGORY]: byPeople && kidsEntered ? Number(details.guestsKidsMeal) || 0 : null,
  }
}

// Konfigurácia zhrnutia — sekcie podľa blokov + množstvá z počtov hostí
// rautTime: čas rautu "HH:MM" — pridá sa k nadpisu sekcie Raut (obrazovka aj tlač);
//   sumár jedál za viac akcií ho neposiela
// mainNotes / rautNotes: poznámky blokov Hlavné jedlo / Raut pre lístok do kuchyne
//   (posiela ich len zapnutý blok)
// mainOn / rautOn: prepínače Hlavné jedlo / Raut — podľa nich sa ráta počet prípitkov
export function menuSummaryConfig(details, {
  printSubtitle = '', ticketInfo, rautTime = '', mainNotes = '', rautNotes = '', mainOn = true, rautOn = true,
} = {}) {
  const rautTotal = rautTotalOf(details)
  // ZADAŤ KILÁ: raut sa nepočíta z počtu ľudí × gramáž — cieľ je zadaná
  // celková hmotnosť a raut nemá počet ľudí (nadpisy sekcií, lístok)
  const byKg = !!details.rautByKg
  const rautKg = rautKgValue(details.rautKg) ?? 0
  return {
    titles: rautTime ? { ...BLOCK_TITLES, 4: `${BLOCK_TITLES[4]} – ${rautTime}` } : BLOCK_TITLES,
    fixedQty: {
      1: Number(details.guestsAdults) || 0,
      // hlavné jedlo deti = zadaný počet detí (vzorec /2 platí len pre raut)
      2: Number(details.guestsKidsMeal) || 0,
      4: byKg ? null : rautTotal,
      5: byKg ? null : rautTotal,
    },
    checkBlock:  3,
    checkTarget: Number(details.guestsSpecials) || 0,
    // Deti dostanú automaticky tú istú polievku ako dospelí (z bloku 1)
    mirror: { fromCategory: 'Polievka', toBlock: 2 },
    // Bloky, ktoré sa v sumári nezobrazia pri nulovom počte osôb
    // (calc.countByBlock) — deti bez detí s jedlom, inak by tam ostala
    // zrkadlená polievka s 0 L
    hideZeroBlocks: [2],
    // Bloky, kde sa v zhrnutí zobrazí naklikané množstvo pri položke (ks)
    qtyBlocks: [RAUT_COMPLETE_BLOCK, COLD_BLOCK],
    // Bloky zobrazené vedľa seba (dva stĺpce): RAUT + Prílohy pre raut
    pairBlocks: [4, 5],
    printSubtitle,
    // Kalkulácia pre kuchyňu — počet ľudí na násobenie jednotkového množstva
    // blok 1 = Dospelí (bez špeciálov), blok 2 = Deti s jedlom (zadaný počet)
    calc: {
      countByBlock: {
        1: Number(details.guestsAdults) || 0,
        2: Number(details.guestsKidsMeal) || 0,
      },
      // Počet prípitkov podľa kategórie (lib/menuCalc → calcCount)
      drinkCount: drinkCountOf(details, { mainOn, rautOn, rautTotal }),
    },
    // Raut + Prílohy pre raut: naklikané kg vs cieľ = počet ľudí na raut ×
    // (gramáž/1000) kg, pri ZADAŤ KILÁ zadaná celková hmotnosť (Komplet jedlo
    // v raute a Studená kuchyňa sa nepočítajú — sú v ks)
    weightCheck: {
      blocks: RAUT_BLOCKS,
      target: byKg
        ? rautKg
        : rautTotal * ((Number(details.rautGrams) > 0 ? Number(details.rautGrams) : 200) / 1000),
    },
    // Tlač do kuchyne (termotlačiareň) — údaje akcie + počty osôb presne tak,
    // ako s nimi admin počíta
    ticket: ticketInfo && {
      ...ticketInfo,
      counts: {
        adults:       Number(details.guestsAdults) || 0,
        adultsNoMeal: Number(details.guestsAdultsNoMeal) || 0,
        kidsMeal:     Number(details.guestsKidsMeal) || 0,
        kidsNoMeal:   Number(details.guestsKidsNoMeal) || 0,
        specials:     Number(details.guestsSpecials) || 0,
        raut:         byKg ? 0 : rautTotal,
        rautExtra:    byKg ? 0 : Number(details.rautExtra) || 0,
        // raut zadaný v kg — celková hmotnosť (null = raut podľa počtu ľudí)
        rautKg:       byKg ? rautKg : null,
      },
      // Počet osôb v pruhu sekcie (s ktorým admin sekciu počíta); 5 – 7 bez počtu,
      // raut zadaný v kg tiež (a jeho položky sa na lístku nevynechajú pri 0 ľuďoch)
      sectionCount: {
        1: Number(details.guestsAdults) || 0,
        2: Number(details.guestsKidsMeal) || 0,
        3: Number(details.guestsSpecials) || 0,
        4: byKg ? null : rautTotal,
      },
      specialNotes: details.notes,
      // Poznámky blokov — tlačia sa v sekcii 1 (hlavné jedlo) a 4 (raut)
      blockNotes: { 1: mainNotes, 4: rautNotes },
    },
  }
}
