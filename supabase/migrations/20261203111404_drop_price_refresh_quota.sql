-- La prezzistica Magic è stata tolta dall'app: nessun client chiama più la
-- quota di aggiornamento prezzi, quindi il limite verso Scryfall è codice morto.
-- Nel progetto LaTaverna le funzioni e private.price_refresh_log le ha create la
-- migrazione applicata 20261111202440 (magic_price_refresh_quota), che non sta in
-- questo repository: qui si toglie lo schema rimasto senza chiamanti, sia su un
-- ambiente già migrato sia su uno nuovo (IF EXISTS).
--
-- Le tabelle dei prezzi (public.magic_card_prices e le viste della lista della
-- spesa) restano: contengono dati veri e la loro rimozione va decisa a parte.

drop function if exists public.take_price_refresh_quota(uuid, text, integer, integer, integer);
drop function if exists private.take_price_refresh_quota(uuid, text, integer, integer, integer);
-- Firma della versione precedente, con i soli utente e rete.
drop function if exists public.take_price_refresh_quota(uuid, text);
drop function if exists private.take_price_refresh_quota(uuid, text);

drop table if exists private.price_refresh_log;
