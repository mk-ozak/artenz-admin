-- ============================================================
-- Blok 0 = NÁPOJE nad hlavným jedlom
--   • Prípitok a Detský prípitok sa presúvajú z blokov hlavného
--     jedla (1 a 2) do bloku 0 — vypínač hlavného jedla ich už
--     neskrýva (aplikácia: DRINKS_BLOCK v lib/menuSummary).
--   • Nová kategória Pivo pod prípitkami (1 položka na výber, bez
--     množstva) — položky sa pridajú v Nastaveniach → Menu.
-- Minulé akcie: trigger pred zmenou katalógu ich najprv zamrazí
-- ešte so starým blokom — prípitok v nich ostane pod hlavným jedlom.
-- Dá sa spustiť aj viackrát (presúva len to, čo ešte nie je v bloku 0,
-- Pivo pridá len raz).
-- Spusti v: Supabase Dashboard → SQL Editor
-- ============================================================

begin;

-- 1. Prípitok a Detský prípitok → blok 0 (poradie 1 a 2)
update menu_categories
   set block = 0, position = 1
 where id = 'e9d6904c-5fa5-464a-ab00-5fea29f52b49'  -- Prípitok
   and block <> 0;

update menu_categories
   set block = 0, position = 2
 where id = 'ca3b1eec-d8eb-4323-a227-d8171750d9aa'  -- Detský prípitok
   and block <> 0;

-- 2. Pivo (blok 0, poradie 3, najviac 1 položka, bez množstva)
insert into menu_categories (id, name, block, position, max_items)
select '06aecc72-7136-4a84-a491-dd5e5afc44e7', 'Pivo', 0, 3, 1
 where not exists (
   select 1 from menu_categories where id = '06aecc72-7136-4a84-a491-dd5e5afc44e7'
 );

commit;

-- Kontrola (má vrátiť Prípitok, Detský prípitok a Pivo v bloku 0):
-- select block, position, name from menu_categories where block = 0 order by position;
