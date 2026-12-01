// Recupero dei dettagli carta da Scryfall: una creatura senza forza e
// costituzione entra in campo 0/0, quindi il recupero non deve perdere i
// numeri per una risposta 429, per una stampa sconosciuta o per un
// identificativo che non è più nel catalogo.

import assert from 'node:assert/strict';
import test from 'node:test';
import {
    detailsComplete, detailsFromScryfall, hydrateCardDetails, mergeDetails
} from '../../src/dashboards/magic/cardDetails.js';

const deckCard = (id, name, typeLine) => ({ id, name, typeLine });

const stampa = (id, name, extra = {}) => ({
    object: 'card', id, name, power: '2', toughness: '3', keywords: [],
    colors: ['G'], color_identity: ['G'], cmc: 2,
    type_line: 'Creature — Elf', mana_cost: '{1}{G}', oracle_text: '',
    image_uris: { normal: `https://cards.scryfall.io/${id}.jpg` },
    ...extra
});

const ok = body => ({ ok: true, status: 200, json: async () => body });
const rete = () => { throw new Error('offline'); };

test('una voce completa non chiede nulla: la partita si apre senza rete', async () => {
    const carta = deckCard('a', 'Elfo', 'Creature — Elf');
    const cache = { a: detailsFromScryfall(stampa('a', 'Elfo')) };
    let chiamate = 0;
    const result = await hydrateCardDetails([carta], {
        cache,
        fetchImpl: async () => { chiamate += 1; return ok({ data: [] }); },
        wait: async () => {}
    });
    assert.equal(chiamate, 0);
    assert.equal(result.cards[0].power, '2');
    assert.equal(result.cards[0].toughness, '3');
    assert.deepEqual(result.missing, []);
});

test('una terra resta completa anche senza forza e costituzione', async () => {
    const terra = deckCard('t', 'Foresta', 'Basic Land — Forest');
    const cache = { t: detailsFromScryfall(stampa('t', 'Foresta', { power: undefined, toughness: undefined, type_line: 'Basic Land — Forest' })) };
    assert.equal(detailsComplete(cache.t, terra), true);
});

test('un 429 viene riprovato: i numeri arrivano lo stesso', async () => {
    const carta = deckCard('a', 'Elfo', 'Creature — Elf');
    const risposte = [
        { ok: false, status: 429, headers: { get: () => '0' } },
        ok({ data: [stampa('a', 'Elfo')] })
    ];
    const attese = [];
    const result = await hydrateCardDetails([carta], {
        cache: {},
        fetchImpl: async () => risposte.shift(),
        wait: async ms => { attese.push(ms); }
    });
    assert.equal(attese.length, 1);
    assert.equal(result.cards[0].power, '2');
    assert.equal(result.cards[0].toughness, '3');
    assert.deepEqual(result.missing, []);
});

test('la richiesta in blocco che perde una stampa ripiega su quella singola', async () => {
    const carta = deckCard('a', 'Elfo', 'Creature — Elf');
    const url = [];
    const result = await hydrateCardDetails([carta], {
        cache: {},
        fetchImpl: async (richiesta, init) => {
            url.push(richiesta);
            if (init?.method === 'POST') return ok({ object: 'list', data: [], not_found: [{ id: 'a' }] });
            if (richiesta.endsWith('/cards/a')) return ok(stampa('a', 'Elfo'));
            return { ok: false, status: 404, headers: { get: () => null } };
        },
        wait: async () => {}
    });
    assert.equal(url.length, 2);
    assert.equal(result.cards[0].toughness, '3');
    assert.equal(result.cache.a.scryfallId, 'a');
});

test('un identificativo sconosciuto si recupera per nome', async () => {
    const carta = deckCard('vecchio-id', 'Elfo', 'Creature — Elf');
    const result = await hydrateCardDetails([carta], {
        cache: {},
        fetchImpl: async (richiesta, init) => {
            if (init?.method === 'POST') return ok({ object: 'list', data: [], not_found: [{ id: 'vecchio-id' }] });
            if (richiesta.includes('/cards/named?exact=')) return ok(stampa('stampa-1', 'Elfo'));
            return { ok: false, status: 404, headers: { get: () => null } };
        },
        wait: async () => {}
    });
    assert.equal(result.cards[0].power, '2');
    assert.deepEqual(result.missing, []);
    // La cache resta legata all'identificativo di collezione: la richiesta
    // successiva non deve ripartire da capo.
    assert.equal(result.cache['vecchio-id'].scryfallId, 'vecchio-id');
});

test('una carta bifronte prende forza e costituzione dalla faccia che entra in campo', async () => {
    const carta = deckCard('dfc', 'Licantropo', 'Creature — Werewolf // Creature — Werewolf');
    const bifronte = stampa('dfc', 'Licantropo', {
        power: undefined, toughness: undefined,
        type_line: 'Creature — Human // Creature — Werewolf',
        card_faces: [
            { type_line: 'Creature — Human', power: '1', toughness: '1', image_uris: { normal: 'https://cards.scryfall.io/dfc-a.jpg' } },
            { type_line: 'Creature — Werewolf', power: '4', toughness: '4' }
        ]
    });
    const cache = {};
    const result = await hydrateCardDetails([carta], {
        cache, fetchImpl: async () => ok({ data: [bifronte] }), wait: async () => {}
    });
    assert.equal(result.cards[0].power, '1');
    assert.equal(result.cards[0].toughness, '1');
    let chiamate = 0;
    await hydrateCardDetails([carta], { cache, fetchImpl: async () => { chiamate += 1; }, wait: async () => {} });
    assert.equal(chiamate, 0);
});

test('un dato già noto non viene cancellato da una risposta incompleta', async () => {
    const carta = deckCard('a', 'Elfo', 'Creature — Elf');
    const cache = { a: { power: '3', toughness: '3', typeLine: 'Creature — Elf' } };
    const result = await hydrateCardDetails([carta], {
        cache,
        fetchImpl: async () => ok({ data: [stampa('a', 'Elfo', { power: undefined, toughness: undefined })] }),
        wait: async () => {}
    });
    assert.equal(result.cards[0].power, '3');
    assert.equal(result.cards[0].toughness, '3');
});

test('senza rete le carte tornano lo stesso, con i numeri mancanti dichiarati', async () => {
    const carta = deckCard('a', 'Elfo', 'Creature — Elf');
    let chiamate = 0;
    const result = await hydrateCardDetails([carta], {
        cache: {},
        fetchImpl: async () => { chiamate += 1; return rete(); },
        wait: async () => {}
    });
    assert.equal(chiamate, 3);
    assert.equal(result.cards[0].power, '');
    assert.equal(result.cards[0].toughness, '');
    assert.deepEqual(result.missing, ['a']);
});

test('mergeDetails tiene i dati della collezione e completa solo i buchi', () => {
    const merged = mergeDetails(
        { id: 'a', name: 'Elfo', power: '5', colorIdentity: ['G'] },
        { power: '2', toughness: '3', keywords: ['reach'], colors: ['G'], colorIdentity: ['G', 'W'] }
    );
    assert.equal(merged.power, '5');
    assert.equal(merged.toughness, '3');
    assert.deepEqual(merged.colorIdentity, ['G']);
    assert.deepEqual(merged.keywords, ['reach']);
});
