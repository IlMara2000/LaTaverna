// Pack giornalieri della sezione Magic: il loop "apri i tuoi 2 pack al giorno"
// in versione LaTaverna. Niente economia, niente IAP: solo collectible loop
// leggero sopra la collezione MTG esistente (magic_collections /
// magic_collection_cards). Le carte vengono da Scryfall (API pubblica,
// attribuzione Ob) e non hanno nulla a che fare con Pokémon: i pack sono a tema
// MTG — Pauper (solo common) o Commander (legendarie e carte giocabili in EDH).
//
// Meccanica: due aperture al giorno per account (reset a mezzanotte locale).
// Ogni apertura pesca 5 carte dal pool del formato scelto. Le carte finiscono
// in collezione con source='pack' (la colonna non esiste in DB: la traccia va
// nel card_data jsonb, che è già libero).

import { supabase } from '../services/supabase.js';
import { PAUPER_BANLIST } from './pauperBanlist.js';

const DAY_KEY = 'lataverna.magic.packs';
const PACK_SIZE = 5;
const DAILY_LIMIT = 2;
const SCRYFALL = 'https://api.scryfall.com/cards/search';
const UA = 'LaTaverna/1.0 (collectible pack loop)';

// Paginazione: Scryfall non ha order:random, quindi peschiamo una pagina dal
// pool e mescoliamo internamente. I due pool (unique=cards viene aggiunto dal
// fetch come parametro URL, così ogni carta appare una volta sola per nome):
//  - Pauper: format:"Pauper" (~11k carte uniche, solo common)
//  - Commander: legal:commander (~107k, filtriamo legendarie)
const POOLS = {
    pauper: { query: 'format:"Pauper"', pages: 63, filter: c => c.rarity === 'common' },
    commander: { query: 'legal:commander', pages: 187, filter: c => /legendary/i.test(c.type_line || '') && c.image_uris?.normal },
};

function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function readState() {
    try {
        const saved = JSON.parse(localStorage.getItem(DAY_KEY) || 'null');
        if (saved?.day !== todayKey()) return { day: todayKey(), opened: 0 };
        return { day: saved.day, opened: Number(saved.opened) || 0 };
    } catch {
        return { day: todayKey(), opened: 0 };
    }
}

function writeState(state) {
    try {
        localStorage.setItem(DAY_KEY, JSON.stringify(state));
    } catch {
        // La modalità privata non blocca il pack: si apre lo stesso, senza recall.
    }
}

/** { canOpen, opened, remaining } — stato dei pack di oggi per l'utente corrente. */
export function packState() {
    const state = readState();
    return { canOpen: state.opened < DAILY_LIMIT, opened: state.opened, remaining: Math.max(0, DAILY_LIMIT - state.opened) };
}

async function fetchPoolCards(format, count) {
    const pool = POOLS[format];
    if (!pool) throw new Error('Formato pack sconosciuto.');
    const page = Math.floor(Math.random() * pool.pages) + 1;
    const response = await fetch(`${SCRYFALL}?q=${encodeURIComponent(pool.query)}&unique=cards&page=${page}`, { headers: { 'User-Agent': UA } });
    if (!response.ok) throw new Error('Scryfall non risponde. Riprova tra poco.');
    const data = await response.json();
    const candidates = (data.data || []).filter(pool.filter);
    if (candidates.length < count) throw new Error('Pool troppo corto per questo formato. Riprova tra poco.');
    // Mescola Fisher-Yates parziale e prendi le prime `count`.
    const picked = [];
    const poolArr = [...candidates];
    for (let i = 0; i < count && poolArr.length; i++) {
        const idx = Math.floor(Math.random() * poolArr.length);
        const [card] = poolArr.splice(idx, 1);
        picked.push(card);
    }
    return picked;
}

function cardRow(card, format) {
    return {
        id: card.id,
        name: card.name,
        rarity: card.rarity || '',
        mana: card.mana_cost || '',
        type: card.type_line || '',
        image: card.image_uris?.normal || card.card_faces?.[0]?.image_uris?.normal || '',
        set: card.set_name || '',
        oracleId: card.oracle_id || '',
        format,
    };
}

/**
 * Apre un pack e restituisce le carte. Se l'utente è loggato con Supabase e
 * ha una collezione, le carte vengono aggiunte alla collezione (source=pack nel
 * card_data). Restituisce { cards, addedToCollection, state }.
 */
export async function openPack(format = 'pauper', account) {
    const state = readState();
    if (state.opened >= DAILY_LIMIT) {
        throw new Error('I pack di oggi sono finiti. Torna domani per gli altri due.');
    }
    const cards = await fetchPoolCards(format, PACK_SIZE);
    const rows = cards.map(card => cardRow(card, format));

    let addedToCollection = 0;
    if (account?.userId && account?.collectionId) {
        for (const card of cards) {
            try {
                const existing = await supabase.from('magic_collection_cards')
                    .select('quantity').eq('collection_id', account.collectionId).eq('card_id', card.id).maybeSingle();
                const nextQty = Math.min(99, (existing.data?.quantity || 0) + 1);
                await supabase.from('magic_collection_cards').upsert({
                    collection_id: account.collectionId,
                    card_id: card.id,
                    card_name: card.name,
                    quantity: nextQty,
                    card_data: {
                        name: card.name,
                        image: card.image_uris?.normal || '',
                        oracleText: card.oracle_text || '',
                        typeLine: card.type_line || '',
                        manaCost: card.mana_cost || '',
                        set: card.set_name || '',
                        language: card.lang || 'en',
                        oracleId: card.oracle_id || '',
                        colors: card.colors || [],
                        colorIdentity: card.color_identity || [],
                        cmc: card.cmc || 0,
                        rarity: card.rarity || '',
                        source: 'pack',
                        packFormat: format,
                        obtainedOn: todayKey(),
                    },
                    updated_at: new Date().toISOString(),
                }, { onConflict: 'collection_id,card_id' });
                addedToCollection += 1;
            } catch {
                // La collezione è un extra: se il salvataggio fallisce il pack
                // resta visibile in reveal, non blocchiamo l'apertura.
            }
        }
    }

    state.opened += 1;
    writeState(state);
    return { cards: rows, addedToCollection, state: packState() };
}

export { PACK_SIZE, DAILY_LIMIT };