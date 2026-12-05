-- ============================================================
-- Vyúčtovanie akcie (blok „Vyúčtovanie" v detaile rezervácie)
--  • bookings.settlement — údaje vyúčtovania, ktoré nie sú v menu:
--      { counts:   { adults, kidsMeal, kidsNoMeal, adultsNoMeal }
--                  – prepísané počty hostí (chýba = počet z menu),
--        cold:     { <id výberu menu>: cena za ks } – studená kuchyňa,
--        overhead: réžia v €,
--        extras:   [{ label, amount }] – ďalšie položky (mínus = zľava) }
--    Jednotková cena = estimated_price (Cena na osobu), deti × 0,7.
--  • Poistka objednávky VO: VO si vyúčtovanie meniť nesmie
--    (ostatné riadky funkcie sú bez zmeny z 20261011000004_vo_notes).
-- Dá sa spustiť aj viackrát.
-- Spusti v: Supabase Dashboard → SQL Editor
-- ============================================================

alter table bookings
  add column if not exists settlement jsonb not null default '{}'::jsonb;

create or replace function guard_vo_order_update()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  if not is_vo_user() then
    return NEW;
  end if;

  NEW.is_vo               := OLD.is_vo;
  NEW.vo_order_no         := OLD.vo_order_no;
  NEW.hall                := OLD.hall;
  NEW.event_type          := OLD.event_type;
  NEW.status              := OLD.status;
  NEW.expected_guests     := OLD.expected_guests;
  NEW.estimated_price     := OLD.estimated_price;
  NEW.deposit_amount      := OLD.deposit_amount;
  NEW.deposit_payments    := OLD.deposit_payments;
  NEW.settlement_document := OLD.settlement_document;
  NEW.settlement_method   := OLD.settlement_method;
  NEW.settlement          := OLD.settlement;
  NEW.user_id             := OLD.user_id;

  if OLD.vo_status = 'final'
     and (to_jsonb(NEW) - 'vo_status') is distinct from (to_jsonb(OLD) - 'vo_status') then
    raise exception 'Objednávka je FINAL — na úpravu ju najprv prepni späť na Koncept.';
  end if;
  return NEW;
end;
$$;
