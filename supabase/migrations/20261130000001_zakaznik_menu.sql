-- ============================================================
-- Zákazník si vyberá menu svojej akcie (stránka „Moja rezervácia")
--  • bookings.customer_menu_open — prepínač v karte Prístup zákazníka
--    („Zákazník môže upravovať menu"); predvolene zapnutý, po
--    stretnutí ho admin vypne a zákazník menu už len vidí.
--  • Zákazník (rola customer) smie pri svojej akcii — kým je prepínač
--    zapnutý, akcia nie je zmazaná ani v minulosti:
--      – vyberať a odoberať jedlá z našej ponuky (booking_menu_items),
--        meniť ich množstvo a variant; vlastné jedlo mimo ponuky nie,
--      – v rezervácii meniť LEN údaje menu: počty hostí, požiadavky ku
--        strave, hlavné jedlo / raut (zapnutie, čas, poznámky)
--        a vytvoriť menu. Všetko ostatné (stav, cena, záloha, dátum,
--        sála, kilá a gramáž rautu…) databáza vráti späť.
--  • Katalóg menu, šablóny, suroviny ani receptúry meniť nesmie
--    (ostáva ako doteraz — píše ich len admin).
-- Dá sa spustiť aj viackrát.
-- Spusti v: Supabase Dashboard → SQL Editor
-- ============================================================

-- 1. Prepínač „Zákazník môže upravovať menu"
alter table bookings
  add column if not exists customer_menu_open boolean not null default true;

-- 2. Je prihlásený zákazník?
create or replace function public.is_customer_user()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'customer')
$$;

-- 3. Smie prihlásený zákazník práve teraz meniť menu tejto akcie?
--    (jeho akcia, prepínač zapnutý, nezmazaná, nie VO, dnes alebo neskôr)
create or replace function public.customer_menu_editable(p_booking uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select is_customer_user() and exists (
    select 1 from bookings b
    where b.id = p_booking
      and b.user_id = auth.uid()
      and b.customer_menu_open
      and b.deleted_at is null
      and not b.is_vo
      and b.date >= (now() at time zone 'Europe/Bratislava')::date
  )
$$;

-- 4. Rezervácia: zákazník mení len údaje menu — zmena hocičoho iného
--    skončí chybou. Menu sa dá len vytvoriť, nie zrušiť. Očakávaných
--    hostí potom prepočíta trigger bookings_zz_expected_guests (beží po
--    tomto — BEFORE triggery idú podľa abecedy).
create or replace function guard_customer_booking_update()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  allowed text[] := array[
    'guests_adults', 'guests_adults_no_meal', 'guests_specials',
    'guests_kids_meal', 'guests_kids_no_meal', 'notes',
    'main_enabled', 'main_time', 'main_notes',
    'raut_enabled', 'raut_time', 'raut_notes',
    'menu_created'
  ];
begin
  if not is_customer_user() then
    return NEW;
  end if;

  if (to_jsonb(NEW) - allowed) is distinct from (to_jsonb(OLD) - allowed) then
    raise exception 'Zákazník smie meniť len údaje menu.';
  end if;
  NEW.menu_created := OLD.menu_created or NEW.menu_created;
  return NEW;
end;
$$;

drop trigger if exists bookings_customer_guard on bookings;
create trigger bookings_customer_guard
  before update on bookings
  for each row execute procedure guard_customer_booking_update();

drop policy if exists "bookings_customer_update_menu" on bookings;
create policy "bookings_customer_update_menu"
  on bookings for update
  using (customer_menu_editable(id))
  with check (is_customer_user() and user_id = auth.uid());

-- 5. Výbery menu: názov a kategória vždy z katalógu, variant musí patriť
--    položke; pri úprave sa mení len množstvo a variant
create or replace function guard_customer_menu_item()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  if not is_customer_user() then
    return NEW;
  end if;

  if TG_OP = 'INSERT' then
    select i.name, i.category_id
      into NEW.item_name, NEW.category_id
      from menu_items i
     where i.id = NEW.item_id and i.archived_at is null;
    if not found then
      raise exception 'Položka nie je v ponuke.';
    end if;
    NEW.frozen_at       := null;
    NEW.frozen_category := null;
  else
    NEW.booking_id      := OLD.booking_id;
    NEW.category_id     := OLD.category_id;
    NEW.item_id         := OLD.item_id;
    NEW.item_name       := OLD.item_name;
    NEW.frozen_at       := OLD.frozen_at;
    NEW.frozen_category := OLD.frozen_category;
    if NEW.variant_id is not distinct from OLD.variant_id then
      NEW.variant_name := OLD.variant_name;
      return NEW;
    end if;
  end if;

  if NEW.variant_id is null then
    NEW.variant_name := null;
  else
    select v.name
      into NEW.variant_name
      from menu_item_variants v
     where v.id = NEW.variant_id and v.item_id = NEW.item_id and v.archived_at is null;
    if not found then
      raise exception 'Variant nepatrí k položke.';
    end if;
  end if;
  return NEW;
end;
$$;

drop trigger if exists booking_menu_items_customer_guard on booking_menu_items;
create trigger booking_menu_items_customer_guard
  before insert or update on booking_menu_items
  for each row execute procedure guard_customer_menu_item();

-- 6. RLS výberov menu — zákazník pridáva, mení a odoberá len vo svojej
--    otvorenej akcii a len položky z ponuky (čítanie ostáva ako doteraz)
drop policy if exists "booking_menu_customer_insert" on booking_menu_items;
create policy "booking_menu_customer_insert"
  on booking_menu_items for insert
  with check (customer_menu_editable(booking_id) and item_id is not null);

drop policy if exists "booking_menu_customer_update" on booking_menu_items;
create policy "booking_menu_customer_update"
  on booking_menu_items for update
  using (customer_menu_editable(booking_id))
  with check (customer_menu_editable(booking_id) and item_id is not null);

drop policy if exists "booking_menu_customer_delete" on booking_menu_items;
create policy "booking_menu_customer_delete"
  on booking_menu_items for delete
  using (customer_menu_editable(booking_id));
