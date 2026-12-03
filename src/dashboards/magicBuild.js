// L'algoritmo di build di un mazzo Commander: dal comandante scelto propone la
// struttura del mazzo (terre, rampa, pesca, rimozione, pulizie del campo,
// sinergia), le combo reali che il comandante può chiudere e per ogni carta
// dice quante copie sono già in collezione e quante vanno comprate. I consigli
// vengono dal catalogo Scryfall ordinato per diffusione nei mazzi
// (order=edhrec) e le combo dal database Commander Spellbook.
import { isCommanderEligible } from './magicCommander.js';

const SCRYFALL_SEARCH = 'https://api.scryfall.com/cards/search';
const SCRYFALL_NAMED = 'https://api.scryfall.com/cards/named';
// Commander Spellbook non manda header CORS: la rotta del server fa da ponte.
const SPELLBOOK_SEARCH = '/api/magic/combos';
// Scryfall permette dieci richieste al secondo: la pausa le tiene sotto.
const PAUSA_MS = 120;
const BASIC_LAND = { W: 'Plains', U: 'Island', B: 'Swamp', R: 'Mountain', G: 'Forest' };
const BASIC_LAND_TARGET = 37;
// Una combo da quattro carte è il limite pratico: oltre non ci sta nel mazzo.
const COMBO_MAX_CARDS = 4;
const COMBO_LIMIT = 4;

export const BUILD_ROLES = [
    { id: 'terre', label: 'Terre', target: BASIC_LAND_TARGET },
    { id: 'rampa', label: 'Rampa', target: 10 },
    { id: 'pesca', label: 'Pesca', target: 10 },
    { id: 'rimozione', label: 'Rimozione', target: 8 },
    { id: 'pulizie', label: 'Pulizie del campo', target: 2 },
    { id: 'sinergia', label: 'Sinergia e combo', target: 32 }
];

// Filtri per ruolo: testo Oracle, senza terre (che hanno la sezione loro) e
// senza comandanti (che stanno nella zona comando).
const ROLE_FILTER = {
    rampa: '(o:"add {" or o:"search your library for a basic land" or o:"search your library for a land")',
    pesca: '(o:"draw a card" or o:"draw two cards" or o:"draw three cards" or o:"draws a card")',
    rimozione: '(o:"destroy target" or o:"exile target" or o:"return target" or o:"deals damage to target")',
    pulizie: '(o:"destroy all" or o:"exile all" or o:"return all" or o:"deals damage to each")'
};

const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().trim();

const cardText = card => card.oracle_text || card.oracleText
    || card.card_faces?.map(face => face.oracle_text).filter(Boolean).join('\n//\n') || '';

const candidate = card => ({
    id: String(card.id || ''),
    name: card.name || '',
    typeLine: card.type_line || card.typeLine || '',
    manaCost: card.mana_cost || card.card_faces?.[0]?.mana_cost || card.manaCost || '',
    oracleText: cardText(card),
    cmc: Number(card.cmc || 0),
    image: card.image_uris?.normal || card.card_faces?.[0]?.image_uris?.normal || card.image || '',
    colorIdentity: card.color_identity || card.colorIdentity || [],
    rarity: card.rarity || '',
    set: card.set_name || card.set || ''
});

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// Ricerca nel catalogo: null quando Scryfall non risponde, così chi chiama
// distingue «nessun risultato» da «catalogo non raggiungibile».
async function searchCards(query, limit) {
    try {
        const response = await fetch(`${SCRYFALL_SEARCH}?q=${encodeURIComponent(query)}&order=edhrec&unique=cards`, {
            headers: { Accept: 'application/json' }
        });
        // 404 è «nessuna carta con questo nome», non un catalogo caduto:
        // altrimenti un pacchetto vuoto segna il piano come incompleto.
        if (response.status === 404) return [];
        if (!response.ok) return null;
        const payload = await response.json();
        return (payload.data || []).slice(0, limit).map(candidate);
    } catch {
        return null;
    }
}

export function commanderColors(commanders = []) {
    return [...new Set(commanders.flatMap(card => card.colorIdentity || card.color_identity || []))]
        .filter(color => BASIC_LAND[color]);
}

export function commanderSubtypes(commanders = []) {
    const found = new Set();
    for (const card of commanders) {
        for (const face of String(card.typeLine || card.type_line || '').split('//')) {
            const after = face.split('—')[1];
            if (!after) continue;
            for (const word of after.trim().split(/\s+/)) if (word) found.add(word);
        }
    }
    return [...found];
}

const identityFilter = colors => (colors.length ? `id<=${colors.join('').toLowerCase()}` : 'id:c');

// Struttura della build: i ruoli del mazzo più i pacchetti di sinergia che si
// collegano al comandante (sottotipo condiviso e carte che lo nominano).
export function buildQueries(commanders = []) {
    const colors = commanderColors(commanders);
    const base = `${identityFilter(colors)} -is:commander -t:land`;
    const queries = BUILD_ROLES
        .filter(role => ROLE_FILTER[role.id])
        .map(role => ({ id: role.id, label: role.label, target: role.target, query: `${base} ${ROLE_FILTER[role.id]}` }));
    for (const subtype of commanderSubtypes(commanders).slice(0, 2)) {
        queries.push({
            id: `pacchetto:${subtype}`,
            label: `Pacchetto ${subtype}`,
            target: 6,
            query: `${base} t:"${subtype.toLowerCase()}"`
        });
    }
    const names = commanders.map(card => String(card.name || '').replaceAll('"', '').trim()).filter(Boolean);
    if (names.length) {
        queries.push({
            id: 'pacchetto:nome',
            label: names.length > 1 ? 'Carte che nominano i comandanti' : `Carte che nominano ${names[0]}`,
            target: 6,
            query: `${base} (${names.map(name => `o:"${name}"`).join(' or ')})`
        });
    }
    return queries;
}

// Le terre base non si cercano: si contano sui colori del comandante.
export function basicLandPlan(commanders = [], target = BASIC_LAND_TARGET) {
    const names = commanderColors(commanders).map(color => BASIC_LAND[color]);
    if (!names.length) return [];
    const each = Math.floor(target / names.length);
    let rest = target - each * names.length;
    return names.map(name => ({ name, quantity: each + (rest-- > 0 ? 1 : 0) }));
}

export function ownedIndex(collection = []) {
    const byId = new Map(), byName = new Map();
    for (const card of collection) {
        if (!card) continue;
        const quantity = Math.max(1, Number(card.quantity) || 1);
        if (card.id) byId.set(String(card.id), (byId.get(String(card.id)) || 0) + quantity);
        const key = normalize(card.name || card.printedName);
        if (key) byName.set(key, (byName.get(key) || 0) + quantity);
    }
    return { byId, byName };
}

const ownedQuantity = (owned, card) => {
    const byId = card?.id ? owned.byId.get(String(card.id)) : 0;
    if (byId) return byId;
    return owned.byName.get(normalize(card?.name)) || 0;
};

export const cardKey = card => (card?.id ? String(card.id) : `basic:${card?.name || ''}`);

// Piano completo: ogni carta porta quante copie servono, quante sono già in
// collezione e se bastano. Una carta che compare in più punti (due ruoli, un
// ruolo e una combo, due combo) entra una volta sola, confrontata per id e per
// nome: le combo arrivano con l'identificativo Oracle, la collezione con l'id
// della stampa.
export function buildPlan(commanders = [], queries = [], results = {}, collection = [], combos = []) {
    const owned = ownedIndex(collection);
    const seen = new Set();
    const known = card => seen.has(String(card.id || '')) || seen.has(`n:${normalize(card.name)}`);
    const remember = card => { seen.add(String(card.id || '')); seen.add(`n:${normalize(card.name)}`); };
    const sections = [];
    const landTarget = BASIC_LAND_TARGET;
    const basics = basicLandPlan(commanders, landTarget).map(item => {
        const card = { id: '', name: item.name, quantity: item.quantity, typeLine: 'Basic Land', manaCost: '', oracleText: '', image: '', colorIdentity: [] };
        const have = Math.min(card.quantity, ownedQuantity(owned, card));
        return { ...card, ownCount: have, owned: have >= card.quantity };
    });
    if (basics.length) sections.push({ id: 'terre', label: 'Terre', target: landTarget, cards: basics });
    // Le combo stanno subito dopo le terre: sono le carte che chiudono la
    // partita, quindi entrano prima dei riempitivi dei ruoli.
    for (const combo of combos) {
        const cards = [];
        for (const entry of combo.cards) {
            const card = { id: entry.oracleId || '', name: entry.name, typeLine: entry.typeLine || '' };
            if (known(card)) continue;
            remember(card);
            const have = Math.min(1, ownedQuantity(owned, card));
            cards.push({ ...card, manaCost: '', oracleText: '', image: '', quantity: 1, ownCount: have, owned: have >= 1 });
        }
        if (cards.length) {
            // Il nome dei risultati non basta a distinguere le combo: quattro
            // combo diverse possono produrre la stessa cosa. Le carte sì.
            const label = `Combo · ${cards.map(card => card.name).join(' + ')}`;
            sections.push({ id: `combo:${combo.id}`, label, target: cards.length, combo: true, cards });
        }
    }
    for (const query of queries) {
        if (query.id === 'terre') continue;
        const cards = (results[query.id] || [])
            .filter(card => card?.id && !known(card))
            .slice(0, query.target)
            .map(card => {
                remember(card);
                const have = Math.min(1, ownedQuantity(owned, card));
                return { ...card, quantity: 1, ownCount: have, owned: have >= 1 };
            });
        sections.push({ id: query.id, label: query.label, target: query.target, cards });
    }
    const all = sections.flatMap(section => section.cards);
    return {
        colors: commanderColors(commanders),
        sections,
        comboCount: sections.filter(section => section.combo).length,
        ownedCount: all.reduce((sum, card) => sum + Math.min(card.quantity, card.ownCount), 0),
        missingCount: all.reduce((sum, card) => sum + (card.quantity - card.ownCount), 0)
    };
}

// Comandanti consigliati: seguono i colori che l'account ha già in collezione,
// così la proposta parte da ciò che si può già giocare.
export function commanderSuggestionQuery(collection = []) {
    const counts = new Map();
    for (const card of collection) {
        for (const color of card?.colorIdentity || card?.color_identity || []) counts.set(color, (counts.get(color) || 0) + 1);
    }
    const colors = [...counts].sort((first, second) => second[1] - first[1])
        .slice(0, 3).filter(([, count]) => count >= 2).map(([color]) => color);
    return colors.length ? `is:commander ${identityFilter(colors)}` : 'is:commander';
}

export async function fetchCommanderSuggestions(collection = []) {
    const cards = await searchCards(commanderSuggestionQuery(collection), 12);
    if (cards === null) throw new Error('Catalogo carte non raggiungibile. Riprova tra poco.');
    return cards.filter(isCommanderEligible).slice(0, 6);
}

// Combo reali per il comandante: l'interrogazione chiede al database
// Commander Spellbook i combo che contengono la carta del comandante entro la
// sua identità di colore. Un comandante per richiesta, così una coppia di
// partner non perde le combo che nominano solo uno dei due.
export function comboQuery(commander = {}) {
    const name = String(commander.name || '').replaceAll('"', '').trim();
    if (!name) return '';
    const colors = commanderColors([commander]).join('').toLowerCase();
    return `${colors ? `ci<=${colors} ` : ''}card:"${name}"`;
}

// Le combo arrivano già filtrate dal database: qui si scartano quelle troppo
// lunghe, si toglie il comandante (è già nella zona comando) e si tiene la più
// diffusa, che è quella che un mazzo gioca davvero.
export function comboPackages(payloads = [], commanders = [], limit = COMBO_LIMIT, maxCards = COMBO_MAX_CARDS) {
    const names = new Set(commanders.map(card => normalize(card.name)));
    const seen = new Set();
    const combos = [];
    for (const payload of payloads) {
        for (const variant of payload?.results || []) {
            if (!variant?.id || seen.has(variant.id)) continue;
            const uses = (variant.uses || []).filter(use => use?.card?.name);
            if (uses.length < 2 || uses.length > maxCards) continue;
            const cards = uses
                .map(use => ({ name: use.card.name, oracleId: use.card.oracleId || '', typeLine: use.card.typeLine || '' }))
                .filter(card => !names.has(normalize(card.name)));
            if (!cards.length) continue;
            seen.add(variant.id);
            combos.push({
                id: variant.id,
                produces: (variant.produces || []).map(item => item?.feature?.name).filter(Boolean),
                popularity: Number(variant.popularity) || 0,
                cardCount: uses.length,
                cards
            });
        }
    }
    return combos
        .sort((first, second) => second.popularity - first.popularity || first.cardCount - second.cardCount)
        .slice(0, limit);
}

export async function fetchDeckCombos(commanders = []) {
    const payloads = [];
    for (const commander of commanders) {
        const query = comboQuery(commander);
        if (!query) continue;
        try {
            const response = await fetch(`${SPELLBOOK_SEARCH}?q=${encodeURIComponent(query)}`, {
                headers: { Accept: 'application/json' }
            });
            if (response.ok) payloads.push(await response.json());
        } catch { /* le combo sono un di più: senza il database il piano resta */ }
        await wait(PAUSA_MS);
    }
    return comboPackages(payloads, commanders);
}

export async function fetchDeckBuild(commanders = [], collection = []) {
    const queries = buildQueries(commanders);
    const results = {};
    let failed = 0;
    for (const item of queries) {
        const cards = await searchCards(item.query, item.target);
        if (cards === null) failed += 1;
        results[item.id] = cards || [];
        await wait(PAUSA_MS);
    }
    if (failed === queries.length) throw new Error('Catalogo carte non raggiungibile. Riprova tra poco.');
    const combos = await fetchDeckCombos(commanders);
    return { ...buildPlan(commanders, queries, results, collection, combos), partial: failed > 0 };
}

export async function fetchNamedCard(name) {
    try {
        const response = await fetch(`${SCRYFALL_NAMED}?exact=${encodeURIComponent(name)}`, { headers: { Accept: 'application/json' } });
        if (!response.ok) return null;
        const card = await response.json();
        return card?.id ? candidate(card) : null;
    } catch {
        return null;
    }
}
