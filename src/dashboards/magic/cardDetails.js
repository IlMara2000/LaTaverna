// Dettagli delle carte che il tavolo non ricava dalla collezione: forza,
// costituzione, parole chiave, lealtà, costo e testo.
//
// La collezione salva solo il riassunto della carta (nome, tipo, immagine):
// senza i numeri una creatura entrerebbe in campo 0/0. Il recupero da Scryfall
// quindi non si accontenta di una richiesta sola: riprova sui guasti di rete e
// sulle risposte 429 (Scryfall limita le richieste), ripiega carta per carta
// quando la richiesta in blocco ne perde qualcuna, e per nome quando
// l'identificativo salvato non è più una stampa del catalogo.
//
// La cache è per identificativo di collezione e si completa da sola: una voce
// con i numeri mancanti viene richiesta di nuovo alla partita successiva,
// mentre una voce completa non costa nemmeno una richiesta.

export const CARD_DETAILS_KEY = 'taverna_magic_card_details_v1';

const COLLECTION_URL = 'https://api.scryfall.com/cards/collection';
const printUrl = id => `https://api.scryfall.com/cards/${encodeURIComponent(id)}`;
const namedUrl = name => `https://api.scryfall.com/cards/named?exact=${encodeURIComponent(name)}`;

// Scryfall accetta al massimo 75 identificativi per richiesta e chiede di non
// superare una decina di richieste al secondo: i tentativi aspettano, e i
// ripieghi carta per carta sono pochi e in fila.
const BATCH = 75;
const ATTEMPTS = 3;
const RETRY_DELAYS = [350, 1100];
const MAX_BY_ID = 40;
const MAX_BY_NAME = 20;

const isCreatureLine = line => /\bcreature\b/i.test(String(line || ''));
const faceParts = card => card?.card_faces || [];
// La faccia che entra in campo è la prima: per una carta bifronte i numeri
// stanno lì, non sull'oggetto principale.
const faceOf = card => faceParts(card).find(part => part.power !== undefined || part.toughness !== undefined)
    || faceParts(card)[0] || {};
const faceLine = card => card?.type_line
    || faceParts(card).map(part => part.type_line).filter(Boolean).join(' // ')
    || '';
const isFilled = value => value !== undefined && value !== null;

/**
 * La voce di cache per una carta di Scryfall, fusa con quella già salvata: un
 * dato che il catalogo non manda più non deve cancellare un numero già noto.
 */
export function detailsFromScryfall(card, previous = {}) {
    const face = faceOf(card);
    const entry = { ...previous, scryfallId: card.id || previous.scryfallId };
    const keep = (key, value) => { if (isFilled(value)) entry[key] = value; };
    // Per le carte bifronte forza e costituzione stanno sulla faccia creatura,
    // non sull'oggetto principale: senza questo ripiego un licantropo entrava
    // in campo senza numeri.
    keep('power', card.power ?? face.power);
    keep('toughness', card.toughness ?? face.toughness);
    keep('loyalty', card.loyalty ?? face.loyalty);
    entry.keywords = card.keywords || faceParts(card).flatMap(part => part.keywords || []);
    entry.colors = card.colors || faceParts(card).flatMap(part => part.colors || []);
    entry.colorIdentity = card.color_identity || faceParts(card).flatMap(part => part.color_identity || []);
    entry.producedMana = card.produced_mana || [];
    entry.cmc = card.cmc || 0;
    entry.typeLine = faceLine(card);
    entry.manaCost = card.mana_cost ?? faceParts(card)[0]?.mana_cost ?? '';
    entry.oracleText = card.oracle_text
        ?? faceParts(card).map(part => part.oracle_text).filter(Boolean).join('\n//\n') ?? '';
    entry.name = card.name || previous.name || '';
    entry.image = card.image_uris?.normal || card.image_uris?.large
        || faceParts(card)[0]?.image_uris?.normal || '';
    return entry;
}

/**
 * La cache basta per giocare questa carta? Per una creatura forza e
 * costituzione sono obbligatorie (senza, entra in campo senza numeri); per le
 * altre carte quei dati non esistono e non vanno richiesti a ogni partita.
 */
export function detailsComplete(entry, card) {
    if (!entry) return false;
    if (card?.id && entry.scryfallId !== String(card.id)) return false;
    if (entry.image === undefined || entry.manaCost === undefined
        || entry.oracleText === undefined || entry.typeLine === undefined) return false;
    if (!Array.isArray(entry.keywords)) return false;
    const line = entry.typeLine || card?.typeLine || '';
    if (isCreatureLine(line)) return entry.power !== undefined && entry.toughness !== undefined;
    if (/\bplaneswalker\b/i.test(line)) return entry.loyalty !== undefined;
    return true;
}

/** La carta pronta per il tavolo: i dati della collezione vincono, la cache completa. */
export function mergeDetails(card, details = {}) {
    return {
        ...card,
        power: card.power || details.power || '',
        toughness: card.toughness || details.toughness || '',
        keywords: card.keywords?.length ? card.keywords : details.keywords || [],
        colors: card.colors?.length ? card.colors : details.colors || [],
        colorIdentity: card.colorIdentity?.length ? card.colorIdentity : details.colorIdentity || [],
        cmc: card.cmc || details.cmc || 0,
        oracleText: card.oracleText || details.oracleText || '',
        typeLine: card.typeLine || details.typeLine || '',
        manaCost: card.manaCost || details.manaCost || '',
        image: card.image || details.image || '',
        loyalty: card.loyalty ?? details.loyalty
    };
}

/**
 * Una richiesta a Scryfall con riprove. Restituisce `null` quando non c'è
 * niente da leggere: un 404 è una risposta («questa stampa non c'è»), un 429 o
 * un 5xx vale un altro tentativo, una rete assente anche.
 */
async function requestJson(url, init, fetchImpl, wait) {
    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
        if (attempt) await wait(RETRY_DELAYS[Math.min(attempt, RETRY_DELAYS.length) - 1]);
        try {
            const response = await fetchImpl(url, init);
            if (response?.ok) return await response.json();
            if (response?.status === 404) return null;
            if (response?.status && response.status !== 429 && response.status < 500) return null;
            const after = Number(response?.headers?.get?.('retry-after'));
            if (Number.isFinite(after) && after > 0) await wait(Math.min(after * 1000, 4000));
        } catch {
            // Rete assente o risposta illeggibile: si riprova.
        }
    }
    return null;
}

/**
 * Recupera i dettagli delle carte che la cache non copre e restituisce le
 * carte pronte per il motore, la cache aggiornata e gli identificativi che
 * nemmeno i ripieghi sono riusciti a completare.
 *
 * `cache`, `fetchImpl` e `wait` sono iniettabili per i test: il modulo non
 * tocca il DOM né localStorage.
 */
export async function hydrateCardDetails(cards, options = {}) {
    const cache = options.cache || {};
    const fetchImpl = options.fetchImpl || ((url, init) => globalThis.fetch(url, init));
    const wait = options.wait || (ms => new Promise(resolve => setTimeout(resolve, ms)));
    const save = options.save || (() => {});

    const list = (cards || []).filter(card => card?.id);
    const wanted = new Map();
    for (const card of list) wanted.set(String(card.id), card);
    const incomplete = () => [...wanted.keys()].filter(id => !detailsComplete(cache[id], wanted.get(id)));
    const store = card => {
        if (!card?.id) return false;
        cache[card.id] = detailsFromScryfall(card, cache[card.id] || {});
        return true;
    };

    // 1. La richiesta in blocco: una risposta sola per un mazzo intero.
    const pending = incomplete();
    // Nessuna risposta in blocco vuol dire rete assente o limite d'accesso: i
    // ripieghi carta per carta non farebbero altro che moltiplicare le
    // richieste inutili, quindi si aspetta la partita successiva.
    let risposte = 0;
    for (let offset = 0; offset < pending.length; offset += BATCH) {
        const payload = await requestJson(COLLECTION_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ identifiers: pending.slice(offset, offset + BATCH).map(id => ({ id })) })
        }, fetchImpl, wait);
        if (!payload) continue;
        risposte += 1;
        let stored = false;
        for (const card of payload.data || []) stored = store(card) || stored;
        if (stored) save(cache);
    }
    const raggiungibile = risposte > 0 || pending.length === 0;

    // 2. Ripiego per identificativo: la richiesta in blocco risponde `not_found`
    //    per le stampe che non conosce, e perderebbe quei numeri per sempre.
    for (const id of (raggiungibile ? incomplete().slice(0, MAX_BY_ID) : [])) {
        const card = await requestJson(printUrl(id), {}, fetchImpl, wait);
        if (card?.id && store(card)) save(cache);
    }

    // 3. Ripiego per nome: un identificativo che non è una stampa del catalogo
    //    non si recupera in altro modo, ma il nome della carta sì.
    const withoutData = (raggiungibile ? incomplete() : []).filter(id => !cache[id]).slice(0, MAX_BY_NAME);
    for (const id of withoutData) {
        const name = wanted.get(id)?.name;
        if (!name) continue;
        const card = await requestJson(namedUrl(name), {}, fetchImpl, wait);
        if (!card?.id) continue;
        // La stampa trovata per nome può essere un'altra: i numeri sono quelli
        // della carta, e la cache resta legata all'identificativo di collezione.
        cache[id] = { ...detailsFromScryfall(card, cache[id] || {}), scryfallId: id };
        save(cache);
    }

    return {
        cards: list.map(card => mergeDetails(card, cache[card.id] || {})),
        cache,
        missing: incomplete()
    };
}
