-- ============================================================
-- Ceny položiek (studená kuchyňa) pre Vyúčtovanie
--  • menu_items.price — cena položky za jednotku kategórie (napr. € / ks);
--    zadáva sa pri vytvorení položky studenej kuchyne a v Nastaveniach → Menu
--  • booking_menu_items.item_price — cena v čase akcie: zamrazenie
--    minulých menu (freeze_past_menus) ju uloží spolu s názvom, takže
--    zmena cenníka mení len dnešné a budúce akcie. Staré už zamrazené
--    výbery bez ceny si ju vezmú pri najbližšej zmene katalógu.
--  • Cenu vo výbere menu (item_price) smie meniť len admin
--    (zákazník ani VO nie).
-- Dá sa spustiť aj viackrát.
-- Spusti v: Supabase Dashboard → SQL Editor
-- ============================================================

alter table menu_items
  add column if not exists price numeric check (price >= 0);

alter table booking_menu_items
  add column if not exists item_price numeric;

-- Zamrazenie minulých menu — oproti 20261013000002_freeze_past_menus
-- pribudla cena (item_price); ostatné bez zmeny
create or replace function freeze_past_menus()
returns void
language sql
security definer
set search_path = public
as $$
  with live as (
    select s.id,
           coalesce(i.name, s.item_name)          as item_name,
           coalesce(i.category_id, s.category_id) as category_id,
           coalesce(v.name, s.variant_name)       as variant_name,
           coalesce(i.price, s.item_price)        as item_price
    from booking_menu_items s
    join bookings b                on b.id = s.booking_id
    left join menu_items i         on i.id = s.item_id
    left join menu_item_variants v on v.id = s.variant_id
    where s.frozen_at is null
      and b.date < (now() at time zone 'Europe/Bratislava')::date
  )
  update booking_menu_items s
  set item_name       = live.item_name,
      category_id     = live.category_id,
      variant_name    = live.variant_name,
      item_price      = live.item_price,
      frozen_category = to_jsonb(c),
      frozen_at       = now()
  from live
  left join menu_categories c on c.id = live.category_id
  where s.id = live.id;

  -- Výbery zamrazené ešte bez ceny: doplní sa len cena (zvyšok ostáva)
  update booking_menu_items s
  set item_price = i.price
  from menu_items i
  where i.id = s.item_id
    and s.frozen_at is not null
    and s.item_price is null
    and i.price is not null;
$$;

revoke execute on function freeze_past_menus() from public, anon, authenticated;

-- Cenu vo výbere menu mení len admin (a skripty bez prihlásenia,
-- napr. SQL Editor); zákazníkovi a VO sa vráti späť
create or replace function guard_menu_item_price()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  if auth.uid() is null or is_admin() then
    return NEW;
  end if;
  if TG_OP = 'INSERT' then
    NEW.item_price := null;
  else
    NEW.item_price := OLD.item_price;
  end if;
  return NEW;
end;
$$;

drop trigger if exists booking_menu_items_price_guard on booking_menu_items;
create trigger booking_menu_items_price_guard
  before insert or update on booking_menu_items
  for each row execute procedure guard_menu_item_price();
