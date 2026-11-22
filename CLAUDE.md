# artenz-admin — konvencie projektu

Tento súbor slúži ako referencia pri písaní taskov pre Claude Code.

## Jazyk
- **JavaScript** (nie TypeScript) — žiadne `.ts`, žiadne typové anotácie

## Databáza (Supabase)
- Tabuľka: **`bookings`** (nie `reservations`)
- Kľúč sály: **`ARTENZ_PLUS`** (podčiarkovník, nie medzera)
- Ostatné sály: `ARTENZ`, `LUNA`, `CATERING`
- Celý názov akcie: **`event_type + ' – ' + customer_name`** (nie stĺpec `title`)

## State management
- **`useState` + `useEffect`** (nie React Query / `useQuery`)

## Tailwind
- Tokeny sa definujú cez **`@theme` v CSS** (nie cez `theme.extend` v `tailwind.config.js`)

## Príklad správneho kódu

```js
// hook
export function useNextEvent() {
  const [data, setData] = useState(null)
  useEffect(() => {
    const today = new Date().toISOString().split('T')[0]
    supabase
      .from('bookings')
      .select('*')
      .gte('date', today)
      .order('date')
      .limit(1)
      .then(({ data }) => setData(data?.[0] ?? null))
  }, [])
  return data
}

// hall key mapping
const HALL_COLOR = {
  'ARTENZ_PLUS': '#4cbfb3',
  'ARTENZ':      '#d4a036',
  'LUNA':        '#b55db8',
  'CATERING':    '#7aaaca',
}

// event title
const title = `${booking.event_type} – ${booking.customer_name}`
```

```css
/* Tailwind tokeny — v CSS súbore, nie v tailwind.config.js */
@theme {
  --color-hall-ap: #4cbfb3;
  --color-status-dopyt: #f0f2f4;
  /* ... */
}
```

---

# Odovzdanie projektu (stav k 22. 11. 2026, presun Windows → Mac)

Všetko nižšie je zhrnutie doterajších sedení — pri presune sa pamäť Claude neprenáša.

## Čo projekt robí a pre koho
- **artenz-admin** = interná PWA na prevádzku sál ARTENZ, ARTENZ_PLUS, LUNA a cateringu: rezervácie akcií, diár, menu akcií + kuchynské lístky, kalkulácia surovín, financie, dopyty z webu, obedové menu reštaurácie Luna (**menuLuna**, pre web lunacadca.sk) a objednávky veľkoobchodného odberateľa (**VO**, u nás „ČIERNE“).
- Roly: `admin` (majiteľ), `read_only` (personál), `vo` (externý odberateľ — vidí len `/vo`). Kuchyňa tlačí lístky z mobilu.
- Prod: **https://admin.artenz.sk** (aj artenz-admin.vercel.app). Zariadenia: PWA okno na počítači, mobil Samsung Galaxy A56 (CSS ~393 px), tablet Galaxy Tab S10 Lite (na výšku aj na šírku). Delenie mobil/tablet = Tailwind `sm` (640 px), nie `md`.

## Technológie
- React 18 + Vite 6 + React Router 6, JSX, Zustand (`src/store/bookings.js`, `auth.js`), Tailwind 4 (`@theme` v `src/index.css`), @tabler/icons-react (ikona menu = `IconToolsKitchen2`), @dnd-kit, ExcelJS, vite-plugin-pwa (`registerType: 'prompt'` → lišta „Obnoviť“ v `UpdatePrompt.jsx`).
- **Supabase** projekt `fmkralairvdhjnsfhcxo` (Postgres, Auth, RLS, Realtime, Storage, Edge Function `dopyt` v Deno) — **Free plán, bez automatických záloh**.
- **Vercel** (push do `main` → deploy za 1–2 min): statický build + `/api` — Node: `users.js` (správa používateľov, service role), `calendar.js` (Google Kalendár), `parse-booking.js` / `parse-menu.js` (hlas → Gemini), `menu-ocr.js` (OCR menu); Python: `generate-pdf.py` (PDF menu Luna, reportlab — musí byť sebestačný súbor, fonty/logá v `api/assets/` cez `vercel.json includeFiles`).
- Gemini `gemini-3.5-flash` (Google projekt je free-tier, Pro → 429).
- **Žiadne testy ani eslint** — jediná automatická kontrola je `npx vite build`.

## Štruktúra
- `src/App.jsx` routy · `src/pages/` (Dashboard, Finance, Inquiries = dopyty, BookingDetail, MyBooking = zákaznícky link `?u=`, Settings so záložkami cez `?tab=`, LoginPage, `menuLuna/`, `vo/`) · diár = `src/components/Diary.jsx` + `components/diary/`.
- `src/components/BookingModal.jsx` (edit/nová rezervácia), `components/menu/MenuEditor.jsx` (jadro menu — rezervácie aj šablóny), `TicketPreview.jsx`, `IngredientCalcCard.jsx`, `components/booking/BookingMenu.jsx`, `components/settings/` (MenuSettings, IngredientSettings, RecipeModal…).
- `src/lib/` logika bez UI: `menuCalc.js` (kalkulácia, `buildMenuSections`), `menuSummary.js` (`menuSummaryConfig`, bloky, raut, `menuGuestsMode`), `menuVariants.js` (`selLabel`), `ingredientCalc.js`, `recipeData.js`, `vo.js`, `settlement.js`, `inquiries.js`.
- `src/utils/` `kitchenTicket.js` (všetky lístky, canvas), `escpos.js`, `a4Print.js` (A4 tlače), exporty `exportDiary.js`, `exportDiaryPdf.js`, `exportMenu.js`.
- `supabase/migrations/` `RRRRMMDD000NNN_nazov.sql` (posledná `20261115000001_komplet_raut_block.sql`, **všetky sú spustené**), `supabase/setup.sql` = pôvodná schéma, `supabase/functions/dopyt/`.
- `scripts/migrate-history.mjs` — jednorazový import histórie menu Luna (hotový). `todo.txt` — userov zoznam. `info/` — podklady mimo gitu.

## Spustenie, build, overenie
- Inštalácia: `npm ci` (na Macu nanovo — `node_modules` nekopírovať, esbuild/rollup majú binárky pre platformu). Dev: `npm run dev` (port 5173). Build: `npx vite build`.
- Náhľad v appke Claude = `.claude/launch.json`, konfigurácia `dev`. **Na Macu treba prepísať `runtimeExecutable`** — teraz je tam Windows cesta `C:\Program Files\nodejs\node.exe`; daj výstup `which node` (napr. `/opt/homebrew/bin/node`; GUI appky na Macu nemajú PATH zo shellu, preto plná cesta), argumenty `node_modules/vite/bin/vite.js --port 5173 --strictPort` nechaj. Súbor je v gite — commit len na pokyn.
- Náhľad na localhoste sa **prihlási sám** z `.env.development.local` → je to **ostrá produkčná DB**: nič neukladaj ani nemaž bez pokynu; heslá nikdy nezadávaj ani nežiadaj do chatu. Mobil = resize_window na 393 px. Katalóg z prihláseného náhľadu: `javascript_tool` → `const { supabase } = await import('/src/lib/supabase.js')`. Anon REST z terminálu vráti prázdne (RLS).
- **Po každej zmene `npx vite build`**; pri UI zmenách kontrola vo vstavanom prehliadači.
- **Presné porovnanie tlače/canvasu bod po bode** (pri zmene kreslenia lístkov povinné): harness v scratchpade — `playwright-core` + headless Chromium (na Macu `npx playwright-core install chromium-headless-shell` alebo `executablePath` na Google Chrome), komponenty zbalené projektovým esbuildom (natívny: `node_modules/@esbuild/darwin-arm64/bin/esbuild`), `define: { __BUILD_TIME__, 'process.env.NODE_ENV', 'import.meta.env': '{}' }`, mock Supabase cez `onResolve` na `/^\.\.?\/(.*\/)?supabase$/`. Kostru stránky podávaj cez `page.route` + `page.goto` (pri `setContent` nebežia init skripty ani `page.clock`); v kostre `body { font-family: Roboto }` (Android) a pred kreslením načítaj diakritiku (`document.fonts.load('600 32px Roboto', 'čČžŽľšťňď')`). Starú verziu porovnávaj cez `git show HEAD:…` v esbuild `onLoad`. Tlačové okno → `page.pdf({ preferCSSPageSize: true })`. Reálne názvy jedál: `info/20261014_menu_katalog.xlsx`.
- **Test SQL migrácií pred spustením:** PGlite v scratchpade (`npm i @electric-sql/pglite@0.2.17`), minimálna schéma + `create role anon; create role authenticated;` (pri RLS aj `create schema auth` + `auth.uid()`, `profiles`, `is_admin()`), migráciu pusti 2× (musí byť idempotentná). RLS politiky s `auth.uid()` len skontroluj očami.
- Edge Function deploy: `npx supabase@2.117.0 functions deploy dopyt --project-ref fmkralairvdhjnsfhcxo --no-verify-jwt --use-api` (`--use-api` = netreba Docker). `curl` bez Turnstile tokenu vráti 400 `turnstile_failed` — to je správne; CORS len artenz.sk.
- „Správa sa po starom“ po deployi = service worker: lišta „Obnoviť“ alebo zavrieť všetky okná appky (reload nepomôže). Verzia u usera: Nastavenia → Aktuálna verzia (`__BUILD_TIME__`); na serveri `curl https://artenz-admin.vercel.app` → `assets/index-*.js` → grep reťazca zmeny.

## Ako rád pracuje user (dodržiavať)
- **Po slovensky.** Malé kroky; user si vizuál overuje sám na mobile a tlačí na reálnej tlačiarni.
- **Otázka („vieme…?“, „je rozumné…?“, „je možné, že…?“) = over v kóde a navrhni** (odporúčanie, riziká, jeho kroky mimo editora), skonči otázkou. Kód až po pokyne („urob“, „poďme“). Pri podozrení na chybu najprv len over a vysvetli príčinu.
- Postup: zmena → build (+ vizuálny test) → krátke slovenské zhrnutie so zoznamom súborov + upozornenie na migráciu → čakaj.
- **Commit len na „commit“, push len na „push“.** „push“ s necommitnutými zmenami = commit + push (spomeň to). Správy po slovensky `feat: …` / `fix: …` + telo s vysvetlením, na konci `Co-Authored-By: Claude …`. Súbory pridávaj **menovite** (nie `git add -A`). `todo.txt` je v gite, ale je userov — necommituj ho bez pokynu. Automaticky pridané povolenia v `.claude/settings.json` necommituj (`git checkout -- .claude/settings.json`). Po pushi pripomeň lištu „Obnoviť“.
- **Infra mimo editora** (Supabase, Vercel, terminál, NAS): user nie je technik → **očíslovaný postup v jednoduchej reči** — kde kliknúť, čo vložiť, ako vyzerá úspech. Pri termináli pripomeň `cd` do projektu.
- **Migrácie spúšťa user ručne** v Supabase SQL Editore. Vždy: upozorni, daj postup, napíš čo zvoliť v okne „Potential issue detected“ (skript bez `create table` → *Run without RLS*; `drop …` → *Run this query*), čo je úspech (NULL / „Success. No rows returned“ = OK, chyba je červená), a **pred pushom kódu, ktorý na migráciu spolieha, čakaj na „migrácia ok“**. Do každého `create table` pridaj hneď GRANT (Supabase od 30. 10. 2026 nedáva novým tabuľkám prístup sám, inak „permission denied“): `grant select, insert, update, delete on public.X to authenticated;` + to isté `to service_role;`, `anon` len `grant select` pri tabuľkách verejného webu. Dátové skripty bez `create temp table` (VALUES/CTE), na konci súhrn „X z N“ + preskočené.
- **Nepovinné veci user preskakuje.** Jasne oddeľ povinné od nepovinného a pri nepovinnom **vždy napíš prečo** (čo získa, čo stojí) — raz, netlač. Infra doplnky (cron, notifikácie, tretie služby) nenavrhuj nevyžiadané.
- **Drobné dátové opravy robí user sám v admine** — len vymenuj body a kde sa to mení, SQL nerob; keď povie „doriešim sám“, nepripomínaj. **Hromadné prevody chce odo mňa**: Excel na kontrolu + idempotentné SQL overené v PGlite, uložené v `info/`.
- Formát lístkov/tlače si user navrhol a ladí — jeho rozhodnutia drž, nič „nevylepšuj“ bez pokynu.

## Dátové konvencie (z kódu nie sú zrejmé)
- Prázdne číselné polia = **NULL**, do formulára `?? ''`, **nikdy `|| ''`** (stratí vedomú 0 — bola to reálna chyba). Záloha `deposit_amount`: NULL nezadaná / 0 „Bez zálohy“ / >0 suma. Zaplatené zálohy `deposit_payments` jsonb `[{date, amount}]` — objekty pre edit modál skladajú 3 miesta (store `toFrontend`, `Diary.jsx toFrontend`, `BookingDetail.openEdit`), všetky musia niesť `deposits`, inak uloženie platby zmaže.
- `decoration` = všeobecné **Poznámky** rezervácie (nie výzdoba!), `notes` = **požiadavky ku strave**.
- Vyúčtovanie `settlement_document` (kasa/faktura/dohoda) + `settlement_method` (cash/prevod) nahradilo `deposit_paid`. Diár šedne podľa vyúčtovania, zamykanie editácie podľa dátumu; pri minulej akcii ostávajú editovateľní hostia a cena (dopĺňanie tržieb).
- `start_time` je mŕtvy stĺpec (od 11. 10. 2026) — časy sú v menu `main_time` / `raut_time`; čas v zoznamoch a exporte user nechce.
- `expected_guests` po vytvorení menu prepočítava **DB trigger** `bookings_zz_expected_guests` (len akcie od dnes): hlavné jedlo zapnuté = dospelí + špeciály + deti s jedlom × 0,7; len raut = `rautTotalOf`; raut v kg = 1; zaokrúhlené na celé; prázdne/0 = červené. Meň v SQL + `menuGuestsMode`.
- Edit modál odkiaľkoľvek: `openEditById(id)` zo store + `<BookingModal />` na stránke + refresh po zavretí (`prevModal` ref).
- Menu bloky (`menu_categories.block`): 1 hlavné jedlo, 2 deti, 3 špeciály, 4 raut, 5 prílohy pre raut, 6 komplet jedlo v raute, 7 studená kuchyňa. `RAUT_BLOCKS` [4,5] v kg; **6 a 7 sa do kíl rautu zámerne nepočítajú** (nehlásiť ako chybu). Natvrdo v kóde sú len ID kategórií Prípitok, Detský prípitok, Polievka, Polievka špeciál a obe Ryže (½ = surová).
- Výpočty kalkulácie meň **len v spoločných funkciách** (`menuSummaryConfig`, `buildMenuSections`, `buildKitchenTicket`) — obrazovka, lístky, A5 aj sumár jedál sa zmenia naraz.
- Každý nový výstup menu: názov cez `selLabel`, pred tlačou `needsVariant` → `incompleteMessage`.
- Zamrazenie: zmena katalógu menu zamrazí výbery minulých akcií (`frozen_at`, `frozen_category`); šablóny sa nezmrazujú.
- VO: každý nový prístup k dátam rieš aj v **RLS**, nie len v UI; nové interné polia do guard triggera, nie do `VO_VISIBLE_FIELDS`. Číslo `RRMMDDCCC` sa počíta z `date` + `vo_order_no` (select musí mať `date`).
- Dopyty (`inquiries`) sú **úplne oddelené** od `bookings` — žiadne FK, prepojenie ani logika rezervácií.
- Tlačiareň Rongta RP80 cez Android appku RawBT: **len raster** (predvolená čínska znaková sada), intent delený na časti max ~256 KB (väčší reštartuje Chrome), „Tlačiť“ spúšťať synchrónne v ťuknutí.

## Rozhodnutia a zamietnuté alternatívy
- Zálohy: Supabase Free + vlastný dump na NAS každých 8 h — **Pro kvôli zálohám neodporúčať** (8 h je čerstvejšie ako Pro).
- Dopyty z webu: **e-mail notifikácie (Resend) aj automatické mazanie (pg_cron) user odmietol** — neponúkať znova; text pre GDPR nesmie sľubovať 12-mesačnú lehotu.
- Povinný variant položky neblokuje uloženie (MenuEditor ukladá hneď), blokuje tlač a svieti červeno. Zamietnuté: okno sa nedá zavrieť / automatické odškrtnutie.
- Očakávaní hostia celé číslo (desatinné zamietnuté), šedé hneď po vytvorení menu (výnimka pre menu bez počtov zamietnutá).
- Lístky: hustejší termo lístok zamietnutý („moc natlačené“); pri zmenách A5 **termo nemeniť** (spoločné `drawItem` → po zmene overiť termo bod po bode); A5 pevné písmo, názvy jedál 40 so zúžením `fitName` do 78 % namiesto zmenšenia; LUNA A5 tlačí na **A4 na výšku** s otočenou A5 (user nechce prepínať orientáciu); BOLD PNG vždy jeden obrázok; Komplet jedlo v raute bez vlastného lístka za rezom; sála na lístku len v hlavičke. SUMÁR JEDÁL len A4 (termo zrušené).
- Receptúry v **surovom stave** ako v menu, **bez prídavku na odpad** (5–10 % zamietnuté); v hotovom stave len ryža, cestoviny a zložené jedlá. Samo-suroviny v kategóriách surovín namiesto skupiny HOTOVKY.
- Úprava surovín/kategórie priamo v okne receptúry či výberu menu — odkaz inam zamietnutý (stratila by sa rozpísaná práca).
- Diktovanie menu **len pridáva, nič nemaže**; jedno tlačidlo pre celé menu aj časť.
- Trvalé menu Luna: rezne (pozície 1–2) pevné — mazateľné rezne aj prepínač Web/PDF zamietnuté.
- Export „všetky rezervácie“: polia menu (rozpis hostí, strava, raut, menu vytvorené) **vedome nie** (2× odstránené).
- Auto-login v náhľade bez PIN-u (PIN zamietnutý). `.claude/launch.json` aj `todo.txt` sú v gite (`.gitignore` zamietnutý).
- VO: priamy test RLS cez API s VO prihlásením user odmietol.
- Financie: bloky škálované v rámci dňa (čitateľnosť na A56), dni sa porovnávajú cez € súčet.

## Aktuálny stav (22. 11. 2026)
- Všetko commitnuté a pushnuté po `ff9d2d9` (15. 11. 2026), pracovný strom čistý, všetky migrácie spustené.
- Hotové: dashboard (najbližšie akcie, zálohy, SUMÁR JEDÁL a KALKULÁCIA SUROVÍN na A4), diár + export Excel/PDF, rezervácie so zálohami/vyúčtovaním/presunom, menu akcií (bloky, šablóny, varianty, zamrazenie, raut v kg), lístky (TERMO, LUNA A5, BOLD PNG, štítky RAUT, zhrnutie pre zákazníka), suroviny a receptúry, financie, dopyty z webu, menuLuna (denné/trvalé menu, OCR, PDF), VO objednávky, hlasové zadanie rezervácie aj menu, Google Kalendár, história zmien, používatelia.

**Rozrobené / čaká na usera**
- **INFO PRE SÁLU** (dolná polovica hárku LUNA A5 pre čašníčky) — len návrh, prototyp https://claude.ai/artifact/31NrK9cH1vAnmRf9tyqh4K. Čaká na odpovede: kilá pri raute? kam sála pri 2-stranovej kuchyni? ½ pri mäse? **Neprogramovať bez pokynu.**
- Otvorená otázka: zrušiť natvrdo výnimku ryže (½) v Jedle deti, keď user prepne Jedlo deti na kusy? (inak 10 detí → 5 ks ryže).
- Diktovanie menu: ostré volanie Gemini podľa poznámok neoverené; pri „Nepodarilo sa rozpoznať“ pozri Vercel logy `[parse-menu] Gemini error` (podozrivé `thinkingLevel: 'low'`, `menu-ocr` má overené `thinkingBudget: 0`).
- Spojenie „Mäso nekombinovateľné“ do „Mäso“ — user zvažuje, spraví sám v Nastaveniach.
- Body v `todo.txt` o receptúrach (Slaninový chips, Taliansky šalát, Očko, Knedľa vepřo zelo, Jedlo deti na kusy) si user rieši sám — **nepripomínať**.

**Známe medzery (vedome nechané)**
- VO objednávky v niektorých admin prehľadoch (Nedávno pridané, Najbližšia akcia, Sály dnes, Zmazané, hľadanie v diári, export) ukazujú `customer_name` od VO namiesto „ČIERNE - číslo“.
- „Mäso nekombinovateľné“ nemá jednotku → „20“ bez kg; Jedlo deti bez porcie v ks → detské jedlá sa do surovín nerátajú.
- Dump na NAS je bez GRANT-ov (`--no-privileges`) → po obnove treba GRANT-y doplniť. Zálohy vypadli 15.–17. 11. 2026 (NAS omylom vypnutý).
- Nenasadené: úspora termo dát cez ESC J, „prijať vlastnú VO položku do katalógu“ jedným klikom (ponúknuté). Financie: časový rozsah (teraz všetko budúce) na doladenie.

## Ďalšie kroky (môj návrh poradia)
1. Rozbehnúť projekt na Macu (sekcia nižšie) a overiť `npx vite build` + náhľad.
2. Overiť, že NAS zálohy po 17. 11. znova pribúdajú (najnovší súbor v `backups/supabase/vvv`; ak nie, beží NAS? → DSM Plánovač úloh).
3. INFO PRE SÁLU — po odpovediach usera.
4. Výnimka ryže v Jedle deti — spolu s prepnutím Jedla deti na kusy.
5. Nápad z `todo.txt`: zákazník si pred stretnutím naklikne menu z nášho zoznamu (samostatná funkcia) — najprv návrh.
6. Drobnosti, ak ich user bude chcieť: VO názvy v prehľadoch, prijatie VO položky do katalógu, rozsah Financií.

## Presun na Mac — čo nie je v gite
**Preniesť ručne (hodnoty má user, sem nepatria):**
- `.env.local` — **povinné**: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (bez nich appka nebeží); `GOOGLE_CALENDAR_ID`, `GOOGLE_SERVICE_ACCOUNT_JSON` (pre lokálne volanie `/api/calendar`).
- `.env.development.local` — nepovinné: `VITE_DEV_LOGIN_EMAIL`, `VITE_DEV_LOGIN_PASSWORD` (len automatické prihlásenie v náhľade; `$` v hesle písať `\$`).
- `info/` — jediné kópie podkladov (katalóg xlsx, SQL a dáta prevodov receptúr, `dopyty-web-formular.md`, `FOOD_LUNA.xlsx`, staré zadania). Appka ho nepotrebuje.
- Nepotrebné: `.claude/settings.local.json` (staré povolenia), `node_modules/`, `dist/`.
- Nepovinné: pamäť Claude z Windows (`%USERPROFILE%\.claude\projects\C--CODE---ARTENZ-admin\memory\`) — podrobnejšie poznámky; podstata je v tomto súbore.

**Kľúče žijúce v službách (netreba prenášať):**
- Vercel env: `GEMINI_API_KEY`, `SUPABASE_URL`, `SUPABASE_ANON_KEY` (bez `VITE_`!), `SUPABASE_SERVICE_ROLE_KEY`, `GOOGLE_CALENDAR_ID`, `GOOGLE_SERVICE_ACCOUNT_JSON`, `VITE_SUPABASE_*` pre build, voliteľne `MENU_PDF_BUCKET`.
- Supabase secrets funkcie `dopyt`: `TURNSTILE_SECRET` (nastavený); `RESEND_API_KEY`, `RESEND_FROM`, `NOTIFY_EMAIL`, `ADMIN_URL` vedome nenastavené.
- Service role kľúč na lokálne skripty (`scripts/migrate-history.mjs`) sa vkladá len do príkazu, nikdy do súboru v gite.

**Na Macu nastaviť:** Node LTS, `npm ci`, oprava `.claude/launch.json` (viď vyššie), prihlásenie do GitHubu pre push (repo `mk-ozak/artenz-admin`, vetva `main`), `npx supabase login` len pri deployi funkcie. Git: `core.autocrlf` nedávať na `true` (súbory sú LF). Priečinok s `!` v názve treba v termináli dávať do jednoduchých úvodzoviek (zsh `!` rozbaľuje).

**Súvisiace mimo repa:**
- Web lunacadca.sk = samostatné repo `mk-ozak/RestauraciaLuna` (vetva `master`, push → GitHub Actions nahrá cez FTP; `js/constant.js` je gitignored, na FTP ručne). Číta `daily_menus` / `permanent_menu` cez anon.
- Záloha DB: Synology NAS `192.168.1.2` (na Macu `smb://192.168.1.2/scripts`), skript `scripts/supabase-backup.sh` spúšťa DSM Plánovač úloh o 0, 8 a 16 h → `backups/supabase/vvv/artenz_RRRR-MM-DD_HH-MM.sql.gz`. Súbor `backups/supabase/.conn` obsahuje heslo — nečítať, nevypisovať.
