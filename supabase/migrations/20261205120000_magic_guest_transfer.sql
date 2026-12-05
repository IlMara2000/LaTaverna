-- Passaggio ospite → account per la libreria Magic (collezione, mazzi, wantlist).
--
-- Perché serve un gettone e non basta auth.uid(): quando l'accesso è completato
-- la sessione è già quella del nuovo utente, quindi la RLS non lascia più
-- vedere le righe dell'ospite. Il gettone viene emesso mentre la sessione è
-- ancora anonima e dimostra la proprietà dei dati da spostare. Senza gettone,
-- un utente qualsiasi potrebbe richiamare la funzione indicando l'id di un
-- altro ospite e portarsi via la sua libreria.

create table if not exists private.magic_guest_transfers (
    token text primary key,
    guest_id uuid not null unique references auth.users(id) on delete cascade,
    created_at timestamptz not null default now(),
    expires_at timestamptz not null default now() + interval '7 days'
);

revoke all on private.magic_guest_transfers from public, anon, authenticated;

create or replace function public.issue_magic_migration_token()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_uid uuid := auth.uid();
    v_token text;
begin
    if v_uid is null then
        raise exception 'Nessuna sessione attiva.';
    end if;

    -- Solo un ospite può preparare il passaggio: un account reale non deve
    -- poter "regalare" la propria libreria a chi conosce il gettone.
    if not coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
        raise exception 'Il passaggio è disponibile solo per gli ospiti.';
    end if;

    v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');

    insert into private.magic_guest_transfers (token, guest_id, created_at, expires_at)
    values (v_token, v_uid, now(), now() + interval '7 days')
    on conflict (guest_id) do update
        set token = excluded.token,
            created_at = excluded.created_at,
            expires_at = excluded.expires_at;

    return v_token;
end;
$$;

create or replace function public.claim_magic_library(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_target uuid := auth.uid();
    v_guest uuid;
    v_guest_collection uuid;
    v_target_collection uuid;
    v_has_source boolean;
    v_deck record;
    v_target_deck uuid;
    v_cards integer := 0;
    v_decks integer := 0;
    v_wantlist integer := 0;
begin
    if v_target is null then
        raise exception 'Accedi per importare la libreria dell''ospite.';
    end if;

    if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
        raise exception 'Completa l''accesso con un account per importare la libreria.';
    end if;

    select guest_id into v_guest
    from private.magic_guest_transfers
    where token = p_token and expires_at > now()
    for update;

    if v_guest is null or v_guest = v_target then
        delete from private.magic_guest_transfers where token = p_token;
        return jsonb_build_object('migrated', false, 'cards', 0, 'decks', 0, 'wantlist', 0);
    end if;

    -- La colonna source_deck_id è presente in produzione ma non in tutte le
    -- installazioni: la migrazione si adatta invece di fallire.
    v_has_source := exists (
        select 1 from information_schema.columns
        where table_schema = 'public'
          and table_name = 'magic_wantlist_cards'
          and column_name = 'source_deck_id'
    );

    -- Collezione: se l'account non ne ha una si sposta quella dell'ospite con
    -- tutte le righe (seguono la foreign key). Se c'è già, si uniscono le
    -- carte: le chiavi primarie impediscono i duplicati e la quantità più alta
    -- vince, così una copia posseduta da entrambi resta una sola.
    select id into v_guest_collection from public.magic_collections where user_id = v_guest;
    select id into v_target_collection from public.magic_collections where user_id = v_target;

    if v_guest_collection is not null then
        if v_target_collection is null then
            update public.magic_collections
            set user_id = v_target, updated_at = now()
            where id = v_guest_collection;
            v_target_collection := v_guest_collection;
        else
            insert into public.magic_collection_cards (collection_id, card_id, card_name, quantity, card_data, updated_at)
            select v_target_collection, card_id, card_name, quantity, card_data, now()
            from public.magic_collection_cards
            where collection_id = v_guest_collection
            on conflict (collection_id, card_id) do update
                set quantity = greatest(public.magic_collection_cards.quantity, excluded.quantity),
                    card_data = excluded.card_data,
                    updated_at = now();

            delete from public.magic_collections where id = v_guest_collection;
        end if;
    end if;

    if v_target_collection is not null then
        select count(*) into v_cards
        from public.magic_collection_cards
        where collection_id = v_target_collection;
    end if;

    -- Mazzi: se l'account ha già un mazzo con lo stesso nome si uniscono le
    -- carte in quello; se esiste già lo stesso id si uniscono per id; altrimenti
    -- il mazzo cambia proprietario senza cambiare id (le sue carte seguono).
    for v_deck in select id, name from public.magic_decks where user_id = v_guest loop
        v_target_deck := null;

        select id into v_target_deck
        from public.magic_decks
        where user_id = v_target and lower(btrim(name)) = lower(btrim(v_deck.name))
        order by created_at
        limit 1;

        if v_target_deck is null and exists (
            select 1 from public.magic_decks where id = v_deck.id and user_id = v_target
        ) then
            v_target_deck := v_deck.id;
        end if;

        if v_target_deck is null then
            update public.magic_decks
            set user_id = v_target, updated_at = now()
            where id = v_deck.id and user_id = v_guest;
        else
            insert into public.magic_deck_cards (deck_id, card_id, card_name, quantity, card_data)
            select v_target_deck, card_id, card_name, quantity, card_data
            from public.magic_deck_cards
            where deck_id = v_deck.id
            on conflict (deck_id, card_id) do update
                set quantity = greatest(public.magic_deck_cards.quantity, excluded.quantity),
                    card_data = excluded.card_data;

            delete from public.magic_decks where id = v_deck.id and user_id = v_guest;
        end if;
    end loop;

    -- Wantlist: si spostano solo le righe manuali. Quelle generate dall'analisi
    -- di un mazzo vengono ricalcolate dal mazzo e non vanno duplicate.
    if v_has_source then
        insert into public.magic_wantlist_cards (user_id, source_deck_id, card_id, card_name, card_data, quantity, added_at)
        select v_target, null, guest.card_id, guest.card_name, guest.card_data, guest.quantity, guest.added_at
        from public.magic_wantlist_cards guest
        where guest.user_id = v_guest
          and guest.source_deck_id is null
          and not exists (
              select 1 from public.magic_wantlist_cards own
              where own.user_id = v_target
                and own.card_id = guest.card_id
                and own.source_deck_id is null
          );
    else
        insert into public.magic_wantlist_cards (user_id, card_id, card_name, card_data, quantity, added_at)
        select v_target, guest.card_id, guest.card_name, guest.card_data, guest.quantity, guest.added_at
        from public.magic_wantlist_cards guest
        where guest.user_id = v_guest
          and not exists (
              select 1 from public.magic_wantlist_cards own
              where own.user_id = v_target and own.card_id = guest.card_id
          );
    end if;

    delete from public.magic_wantlist_cards where user_id = v_guest;

    select count(*) into v_decks from public.magic_decks where user_id = v_target;

    if v_has_source then
        select count(*) into v_wantlist
        from public.magic_wantlist_cards
        where user_id = v_target and source_deck_id is null;
    else
        select count(*) into v_wantlist
        from public.magic_wantlist_cards
        where user_id = v_target;
    end if;

    delete from private.magic_guest_transfers where token = p_token;

    return jsonb_build_object('migrated', true, 'cards', v_cards, 'decks', v_decks, 'wantlist', v_wantlist);
end;
$$;

-- security definer concede EXECUTE a PUBLIC per default: va tolto, altrimenti
-- chiunque potrebbe emettere gettoni o richiamare la fusione.
revoke all on function public.issue_magic_migration_token() from public, anon;
revoke all on function public.claim_magic_library(text) from public, anon;
grant execute on function public.issue_magic_migration_token() to authenticated;
grant execute on function public.claim_magic_library(text) to authenticated;

notify pgrst, 'reload schema';
