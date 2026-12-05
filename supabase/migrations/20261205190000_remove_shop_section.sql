-- La Bottega è stata ritirata: non verrà mai messa in produzione, quindi
-- catalogo, richieste d'ordine e ruolo di gestione vengono eliminati insieme
-- alla funzione di metriche che serviva solo a quella dashboard.
-- Le migrazioni precedenti restano come storico: questo file chiude la sezione.

drop function if exists public.place_shop_order(uuid, jsonb, jsonb);
drop function if exists public.community_metrics();
drop function if exists private.community_metrics();
drop function if exists public.is_shop_manager();

drop table if exists public.shop_orders cascade;
drop table if exists public.shop_products cascade;
drop table if exists public.shop_managers cascade;
