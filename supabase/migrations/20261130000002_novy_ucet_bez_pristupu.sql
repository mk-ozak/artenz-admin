-- ============================================================
-- Poistka pre nové účty: účet, ktorému appka rolu nepridelí,
-- už nedostane rolu personálu (read_only — vidí všetky rezervácie
-- a dopyty), ale rolu zákazníka bez rezervácie. Taký účet nevidí
-- žiadne rezervácie, dopyty, suroviny ani menu Luna — len katalóg
-- jedál ako každý prihlásený — a v appke skončí na „Nenašla sa
-- žiadna rezervácia".
-- Registrácia je v Supabase vypnutá (Authentication → Allow new
-- users to sign up); toto platí, keby sa niekedy omylom zapla.
-- Používateľov aj zákazníkov zakladá appka (api/users.js) a rolu
-- im nastavuje sama — na nich sa nič nemení. Existujúce účty sa
-- nemenia. Dá sa spustiť aj viackrát.
-- Spusti v: Supabase Dashboard → SQL Editor
-- ============================================================

alter table profiles alter column role set default 'customer';
