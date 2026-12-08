-- ============================================================
-- PLESY 2027 — evidencia predaja lístkov na plesy (23. 1. a 5. 2. 2027)
--  • ball_date: dátum plesu (určuje, v ktorom zozname je riadok)
--  • name, tickets, source, contact: čo sa zadá do formulára — bez
--    kontrol, prázdne polia = NULL
-- Samostatná tabuľka, bez prepojenia na rezervácie.
-- RLS: admin všetko, read_only (personál) len číta; VO ani zákazník nič.
-- Migrácia iba PRIDÁVA — dá sa spustiť aj viackrát.
-- Spusti v: Supabase Dashboard → SQL Editor
-- ============================================================

create table if not exists ball_tickets (
  id          uuid        primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  ball_date   date        not null,
  name        text,
  tickets     int,
  source      text,
  contact     text
);

create index if not exists ball_tickets_ball_date_idx on ball_tickets (ball_date);

-- Supabase od 30. 10. 2026 nedáva novým tabuľkám prístup sám
grant select, insert, update, delete on public.ball_tickets to authenticated;
grant select, insert, update, delete on public.ball_tickets to service_role;

alter table ball_tickets enable row level security;

drop policy if exists "ball_tickets_admin_all" on ball_tickets;
create policy "ball_tickets_admin_all"
  on ball_tickets for all
  using (is_admin())
  with check (is_admin());

drop policy if exists "ball_tickets_readonly_select" on ball_tickets;
create policy "ball_tickets_readonly_select"
  on ball_tickets for select
  using (
    exists (select 1 from profiles where id = auth.uid() and role = 'read_only')
  );
