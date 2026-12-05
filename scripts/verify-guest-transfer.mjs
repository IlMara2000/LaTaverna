// Verifica end-to-end del passaggio ospite → account della libreria Magic.
// Crea un ospite anonimo con collezione/mazzi/wantlist, prepara un account reale
// che possiede già una carta, un mazzo omonimo e una voce di wantlist, esegue
// claim_magic_library() e controlla che non restino duplicati.
//
// Uso:
//   node --env-file-if-exists=.env.local scripts/verify-guest-transfer.mjs --confirm-live
//
// Serve DATABASE_URL solo se il progetto richiede la conferma email: in quel caso
// l'account di prova viene confermato via psql. Alla fine entrambi gli utenti
// temporanei vengono eliminati con public.delete_my_account().
import { createClient } from '@supabase/supabase-js';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { loadEnv } from 'vite';

const run = promisify(execFile);

if (!process.argv.includes('--confirm-live')) {
    throw new Error('Pass --confirm-live: lo script crea account temporanei sul progetto configurato.');
}

const env = { ...loadEnv('development', process.cwd(), ''), ...process.env };
const URL_BASE = env.VITE_SUPABASE_URL;
const KEY = env.VITE_SUPABASE_ANON_KEY;
const DATABASE_URL = env.DATABASE_URL || '';
// Accesso amministrativo per i controlli SQL: token personale (Management API)
// oppure connection string Postgres. Senza nessuno dei due i controlli finali
// vengono saltati e lo script lo dice.
const TOKEN = (() => {
    try { return readFileSync('.supabase-token', 'utf8').trim(); } catch { return ''; }
})();
const PROJECT_REF = new URL(URL_BASE).hostname.split('.')[0];
// Con la chiave service l'account di prova viene creato già confermato (il
// progetto richiede la conferma email ma l'invio SMTP non è configurato).
const SERVICE_KEY = env.SUPABASE_SERVICE_ROLE_KEY || (() => {
    try { return readFileSync('.supabase-service-key', 'utf8').trim(); } catch { return ''; }
})();

if (!URL_BASE || !KEY) throw new Error('Manca VITE_SUPABASE_URL o VITE_SUPABASE_ANON_KEY.');

const client = () => createClient(URL_BASE, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const guest = client();
const target = client();

const assert = (condition, message) => {
    if (condition) return;
    console.error(`✘ ${message}`);
    throw new Error(message);
};
const checked = async (promise, what) => {
    const { data, error } = await promise;
    if (error) throw new Error(`${what}: ${error.message}`);
    return data;
};
const managementQuery = async query => {
    const response = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query })
    });
    if (!response.ok) throw new Error(`SQL HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
    const data = await response.json();
    return Array.isArray(data) ? data : [];
};

// Righe di una select, senza RLS (verifica indipendente dai permessi dell'app).
const sqlRows = async query => {
    if (TOKEN) return managementQuery(query);
    if (!DATABASE_URL) return null;
    const wrapped = `select coalesce(json_agg(t), '[]'::json)::text from (${query}) t`;
    const { stdout } = await run('psql', [DATABASE_URL, '-v', 'ON_ERROR_STOP=1', '-tAc', wrapped], { maxBuffer: 4 * 1024 * 1024 });
    return JSON.parse(stdout);
};

const sqlExec = async statement => {
    if (TOKEN) return managementQuery(statement);
    if (!DATABASE_URL) return null;
    await run('psql', [DATABASE_URL, '-v', 'ON_ERROR_STOP=1', '-c', statement], { maxBuffer: 4 * 1024 * 1024 });
    return null;
};

const card = (id, name) => ({ id, name, set: 'tst', cmc: 1, colors: [], colorIdentity: [], keywords: [], typeLine: 'Test' });

let guestId = null;
let targetId = null;

async function main() {
    // 1. Ospite anonimo con dati veri, scritti come li scrive l'app.
    const anonymous = await checked(guest.auth.signInAnonymously(), 'accesso ospite');
    guestId = anonymous.user.id;
    assert(anonymous.user.is_anonymous === true, 'l’utente ospite non è marcato anonimo');

    const guestCards = [card('gst-a', 'Carta Ospite A'), card('gst-b', 'Carta Ospite B'), card('gst-shared', 'Carta Condivisa')];
    const guestCollection = await checked(guest.from('magic_collections').insert({ user_id: guestId }).select('id').single(), 'collezione ospite');
    await checked(guest.from('magic_collection_cards').insert([
        { collection_id: guestCollection.id, card_id: 'gst-a', card_name: 'Carta Ospite A', quantity: 1, card_data: guestCards[0] },
        { collection_id: guestCollection.id, card_id: 'gst-b', card_name: 'Carta Ospite B', quantity: 2, card_data: guestCards[1] },
        { collection_id: guestCollection.id, card_id: 'gst-shared', card_name: 'Carta Condivisa', quantity: 3, card_data: guestCards[2] }
    ]), 'carte ospite');

    const guestDeck = await checked(guest.from('magic_decks').insert({
        user_id: guestId, name: 'Mazzo Omonimo', format: 'commander', commanders: [], is_public: false
    }).select('id').single(), 'mazzo ospite');
    await checked(guest.from('magic_deck_cards').insert([
        { deck_id: guestDeck.id, card_id: 'gst-a', card_name: 'Carta Ospite A', quantity: 1, card_data: guestCards[0] },
        { deck_id: guestDeck.id, card_id: 'gst-b', card_name: 'Carta Ospite B', quantity: 4, card_data: guestCards[1] }
    ]), 'carte del mazzo ospite');

    const guestSoloDeck = await checked(guest.from('magic_decks').insert({
        user_id: guestId, name: 'Mazzo Solo Ospite', format: 'commander', commanders: [], is_public: false
    }).select('id').single(), 'secondo mazzo ospite');
    await checked(guest.from('magic_deck_cards').insert([
        { deck_id: guestSoloDeck.id, card_id: 'gst-b', card_name: 'Carta Ospite B', quantity: 1, card_data: guestCards[1] }
    ]), 'carte del secondo mazzo ospite');

    const hasSource = (await guest.from('magic_wantlist_cards').select('source_deck_id').limit(1)).error === null;
    const wantlistRow = (cardId, cardName, quantity) => ({
        user_id: guestId, ...(hasSource ? { source_deck_id: null } : {}),
        card_id: cardId, card_name: cardName, card_data: card(cardId, cardName), quantity
    });
    await checked(guest.from('magic_wantlist_cards').insert([
        wantlistRow('gst-a', 'Carta Ospite A', 1),
        wantlistRow('gst-want', 'Carta Desiderata', 2)
    ]), 'wantlist ospite');

    // 2. Account reale con dati che si sovrappongono: serve a provare il dedup.
    const email = `codebuff-transfer-${Date.now()}@example.com`;
    const password = `Tst-${crypto.randomUUID().slice(0, 12)}`;
    if (SERVICE_KEY) {
        const created = await fetch(`${URL_BASE}/auth/v1/admin/users`, {
            method: 'POST',
            headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { full_name: 'Verifica trasferimento' } })
        });
        if (!created.ok) throw new Error(`creazione account: HTTP ${created.status} ${(await created.text()).slice(0, 200)}`);
        targetId = (await created.json()).id;
    } else {
        const signup = await target.auth.signUp({ email, password, options: { data: { full_name: 'Verifica trasferimento' } } });
        if (signup.error) throw signup.error;
        targetId = signup.data.user?.id || null;

        if (!signup.data.session) {
            if (!DATABASE_URL && !TOKEN) throw new Error('Il progetto richiede la conferma email: serve una chiave service o un accesso SQL per confermare l’account di prova.');
            assert(targetId, 'signUp non ha restituito l’utente');
            await sqlExec(`update auth.users set email_confirmed_at = now() where id = '${targetId}'`);
        }
    }
    const login = await target.auth.signInWithPassword({ email, password });
    if (login.error) throw login.error;
    targetId = login.data.user.id;
    assert(login.data.user.is_anonymous !== true, 'l’account di prova risulta anonimo');

    const targetCollection = await checked(target.from('magic_collections').insert({ user_id: targetId }).select('id').single(), 'collezione account');
    await checked(target.from('magic_collection_cards').insert([
        { collection_id: targetCollection.id, card_id: 'gst-shared', card_name: 'Carta Condivisa', quantity: 4, card_data: card('gst-shared', 'Carta Condivisa') },
        { collection_id: targetCollection.id, card_id: 'tgt-only', card_name: 'Carta Solo Account', quantity: 1, card_data: card('tgt-only', 'Carta Solo Account') }
    ]), 'carte account');

    const targetDeck = await checked(target.from('magic_decks').insert({
        user_id: targetId, name: 'Mazzo Omonimo', format: 'commander', commanders: [], is_public: false
    }).select('id').single(), 'mazzo account');
    await checked(target.from('magic_deck_cards').insert([
        { deck_id: targetDeck.id, card_id: 'gst-a', card_name: 'Carta Ospite A', quantity: 2, card_data: card('gst-a', 'Carta Ospite A') },
        { deck_id: targetDeck.id, card_id: 'tgt-only', card_name: 'Carta Solo Account', quantity: 1, card_data: card('tgt-only', 'Carta Solo Account') }
    ]), 'carte del mazzo account');
    await checked(target.from('magic_wantlist_cards').insert({
        user_id: targetId, ...(hasSource ? { source_deck_id: null } : {}),
        card_id: 'gst-a', card_name: 'Carta Ospite A', card_data: card('gst-a', 'Carta Ospite A'), quantity: 1
    }), 'wantlist account');

    // 3. Gettone emesso mentre la sessione è ancora quella dell'ospite.
    const token = await checked(guest.rpc('issue_magic_migration_token'), 'emissione gettone');
    assert(typeof token === 'string' && token.length >= 32, 'gettone non valido');
    console.log('→ gettone emesso per l’ospite', guestId);

    // La fusione non deve essere richiamabile da un ospite.
    const anonymousAttempt = await guest.rpc('claim_magic_library', { p_token: token });
    assert(anonymousAttempt.error !== null, 'un ospite ha potuto richiamare la fusione');
    console.log('PASS: un ospite non può richiamare claim_magic_library');

    // 4. Fusione chiamata dall'account reale.
    const summary = await checked(target.rpc('claim_magic_library', { p_token: token }), 'fusione libreria');
    console.log('→ riepilogo fusione:', JSON.stringify(summary));
    assert(summary?.migrated === true, 'la fusione non è stata eseguita');

    // 5. Verifiche di merito, lette con la RLS dell'account.
    const cards = await checked(target.from('magic_collection_cards').select('card_id,quantity').eq('collection_id', targetCollection.id), 'lettura collezione');
    const byCard = new Map(cards.map(row => [row.card_id, row.quantity]));
    const decks = await checked(target.from('magic_decks').select('id,name').eq('user_id', targetId), 'lettura mazzi');
    const wantlist = await checked(target.from('magic_wantlist_cards').select('card_id,quantity').eq('user_id', targetId), 'lettura wantlist');
    const deckCards = await checked(target.from('magic_deck_cards').select('deck_id,card_id,quantity').in('deck_id', decks.map(deck => deck.id)), 'lettura carte dei mazzi');

    assert(byCard.size === 4, `attese 4 carte in collezione, trovate ${byCard.size}`);
    assert(byCard.get('gst-shared') === 4, `quantità della carta condivisa: ${byCard.get('gst-shared')} invece di 4`);
    assert(byCard.get('gst-a') === 1 && byCard.get('gst-b') === 2 && byCard.get('tgt-only') === 1, 'quantità delle carte migrate non corrette');

    const omonimi = decks.filter(deck => deck.name === 'Mazzo Omonimo');
    assert(omonimi.length === 1, `mazzi omonimi dopo la fusione: ${omonimi.length}`);
    assert(decks.length === 2, `attesi 2 mazzi (omonimo unito + solo ospite), trovati ${decks.length}`);
    const mergedDeckCards = deckCards.filter(row => row.deck_id === omonimi[0].id).map(row => row.card_id).sort();
    assert(mergedDeckCards.join(',') === 'gst-a,gst-b,tgt-only', `carte del mazzo unito: ${mergedDeckCards.join(',')}`);
    assert(deckCards.filter(row => row.deck_id === omonimi[0].id && row.card_id === 'gst-b')[0]?.quantity === 4, 'quantità del mazzo unito non è la più alta');

    const wantIds = wantlist.map(row => row.card_id);
    assert(new Set(wantIds).size === wantIds.length, `wantlist con duplicati: ${wantIds.join(',')}`);
    assert(wantIds.sort().join(',') === 'gst-a,gst-want', `wantlist attesa gst-a,gst-want, trovata ${wantIds.join(',')}`);
    console.log('PASS: RLS dell’account, nessun duplicato, quantità più alta conservata');

    // 6. L'ospite non deve conservare righe (né vedere quelle dell'account).
    // Le letture vanno filtrate per id: la RLS permette di leggere anche le
    // collezioni pubbliche, che non appartengono all'ospite.
    const guestOwnCollections = await checked(guest.from('magic_collections').select('id').eq('user_id', guestId), 'collezioni ospite');
    assert(guestOwnCollections.length === 0, `l’ospite ha ancora ${guestOwnCollections.length} collezioni`);
    const guestLeft = await checked(guest.from('magic_collection_cards').select('card_id').eq('collection_id', guestCollection.id), 'residui ospite');
    assert(guestLeft.length === 0, `la collezione dell’ospite ha ancora ${guestLeft.length} carte`);
    const guestSeesTarget = await checked(guest.from('magic_collections').select('id').eq('user_id', targetId), 'isolamento ospite');
    assert(guestSeesTarget.length === 0, 'l’ospite vede la collezione dell’account');
    assert((await guest.from('magic_decks').select('id').eq('user_id', guestId)).data.length === 0, 'l’ospite vede ancora i mazzi');
    assert((await guest.from('magic_wantlist_cards').select('card_id').eq('user_id', guestId)).data.length === 0, 'l’ospite vede ancora la wantlist');
    console.log('PASS: righe dell’ospite spostate, nessuna visibilità incrociata');

    // 7. Il gettone è monouso.
    const replay = await target.rpc('claim_magic_library', { p_token: token });
    assert(!replay.error && replay.data?.migrated === false, 'il gettone è stato riutilizzato');
    console.log('PASS: gettone monouso');

    // 8. Controlli indipendenti via SQL (bypassa la RLS: è lo sguardo del database).
    const duplicates = (await sqlRows(`
        select
            (select count(*) from (
                select card_id from public.magic_collection_cards
                where collection_id = '${targetCollection.id}' group by card_id having count(*) > 1
            ) d) as dup_carte,
            (select count(*) from (
                select lower(btrim(name)) from public.magic_decks
                where user_id = '${targetId}' group by 1 having count(*) > 1
            ) d) as dup_mazzi,
            (select count(*) from public.magic_collections where user_id = '${guestId}') as coll_ospite,
            (select count(*) from public.magic_decks where user_id = '${guestId}') as mazzi_ospite,
            (select count(*) from public.magic_wantlist_cards where user_id = '${guestId}') as want_ospite,
            (select count(*) from private.magic_guest_transfers where guest_id = '${guestId}') as gettoni
    `))?.[0];

    if (!duplicates) {
        console.log('⚠ Nessun accesso SQL (né .supabase-token né DATABASE_URL): salto i controlli indipendenti.');
    } else {
        const dupCards = Number(duplicates.dup_carte);
        const dupDecks = Number(duplicates.dup_mazzi);
        const guestCollections = Number(duplicates.coll_ospite);
        const guestDecks = Number(duplicates.mazzi_ospite);
        const guestWantlist = Number(duplicates.want_ospite);
        const leftovers = Number(duplicates.gettoni);
        assert(dupCards === 0 && dupDecks === 0, `duplicati in SQL: carte ${dupCards}, mazzi ${dupDecks}`);
        assert(guestCollections === 0 && guestDecks === 0 && guestWantlist === 0, 'residui dell’ospite in SQL');
        assert(leftovers === 0, 'gettone non consumato');
        console.log('PASS: controllo SQL indipendente, zero duplicati e zero residui');

        const counts = (await sqlRows(`select
            (select count(*) from public.magic_collection_cards where collection_id = '${targetCollection.id}') as carte,
            (select count(*) from public.magic_decks where user_id = '${targetId}') as mazzi,
            (select count(*) from public.magic_wantlist_cards where user_id = '${targetId}') as wantlist`))?.[0];
        console.log('→ conteggi finali dal database:', JSON.stringify(counts));
    }

    return { cards: byCard.size, decks: decks.length, wantlist: wantIds.length, duplicates: 0 };
}

let result = null;

const removeUser = async (id, sessionClient) => {
    if (SERVICE_KEY) {
        const response = await fetch(`${URL_BASE}/auth/v1/admin/users/${id}`, { method: 'DELETE', headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return;
    }
    if (TOKEN || DATABASE_URL) {
        // Le tabelle dell'app sono in cascata su auth.users.
        await sqlExec(`delete from auth.users where id = '${id}'`);
        return;
    }
    await sessionClient.auth.signOut();
    throw new Error('nessun accesso amministrativo: utente lasciato in piedi');
};

try {
    result = await main();
} catch (error) {
    console.error(`✘ Verifica interrotta: ${error.message}`);
    process.exitCode = 1;
} finally {
    // Pulizia: la cancellazione dell'utente rimuove in cascata righe e gettoni.
    for (const [label, sessionClient, id] of [['account', target, targetId], ['ospite', guest, guestId]]) {
        if (!id) continue;
        try {
            await removeUser(id, sessionClient);
            console.log(`→ utente ${label} eliminato (${id})`);
        } catch (error) {
            console.error(`Pulizia ${label} non riuscita (${id}): ${error.message}`);
        }
    }
    await guest.auth.signOut().catch(() => {});
    await target.auth.signOut().catch(() => {});
}

if (result) {
    console.log('\nRIEPILOGO', JSON.stringify(result));
    console.log(`Dopo la fusione: ${result.cards} carte in collezione, ${result.decks} mazzi, ${result.wantlist} voci di wantlist, ${result.duplicates} duplicati.`);
}
