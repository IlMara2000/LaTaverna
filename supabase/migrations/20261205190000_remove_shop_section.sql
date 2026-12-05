-- La Bottega è stata ritirata: non verrà mai messa in produzione, quindi
-- catalogo, richieste d'ordine e ruolo di gestione vengono eliminati insieme
-- alla funzione di metriche che serviva solo a quella dashboard.
-- Le migrazioni precedenti restano come storico: questo file chiude la sezione.

-- Le policy delle immagini prodotto vivono su storage.objects e dipendono da
-- is_shop_manager(): vanno tolte prima delle funzioni, altrimenti il DROP
-- FUNCTION fallisce per dipendenza.
drop policy if exists shop_images_master_insert on storage.objects;
drop policy if exists shop_images_master_select on storage.objects;
drop policy if exists shop_images_master_delete on storage.objects;
drop policy if exists shop_images_master_update on storage.objects;

-- Poi le tabelle: le loro policy RLS spariscono insieme a loro.
drop table if exists public.shop_orders cascade;
drop table if exists public.shop_products cascade;
drop table if exists public.shop_managers cascade;

drop function if exists public.place_shop_order(uuid, jsonb, jsonb);
drop function if exists public.community_metrics();
drop function if exists private.community_metrics();
drop function if exists public.is_shop_manager();

-- Il bucket pubblico shop-images (vuoto) è stato eliminato a parte con la
-- Storage API: storage.buckets blocca le DELETE dirette da SQL, quindi qui non
-- si può mettere un comando eseguibile. Su un ambiente nuovo il bucket va
-- svuotato e cancellato con l'API, non con la migrazione.
