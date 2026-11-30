import test from 'node:test';
import assert from 'node:assert/strict';
import { mulliganAction } from '../../src/dashboards/magicMatchEngine.js';
import { createEngineMatch } from '../../src/dashboards/magic/engine/turn.js';
import { applyAction, legalActions } from '../../src/dashboards/magic/engine/actions.js';
import { viewFor } from '../../src/dashboards/magic/engine/view.js';

const forest = {
    id: 'Foresta', name: 'Foresta', typeLine: 'Basic Land — Forest', manaCost: '', oracleText: '{T}: Add {G}.',
    power: '', toughness: '', keywords: [], colors: ['G'], colorIdentity: ['G'], cmc: 0, image: ''
};
const elf = {
    id: 'Elfo', name: 'Elfo', typeLine: 'Creature — Elf', manaCost: '{G}', oracleText: '',
    power: '1', toughness: '1', keywords: [], colors: ['G'], colorIdentity: ['G'], cmc: 1, image: ''
};
const deck = () => Array.from({ length: 100 }, (_, index) => ({ ...(index < 60 ? forest : elf), quantity: 1 }));

const permanent = (uid, overrides = {}) => ({
    uid, instanceId: uid, id: uid, name: uid, typeLine: 'Creature — Human', manaCost: '{1}{G}',
    oracleText: '', power: '2', toughness: '2', keywords: [], colors: ['G'], colorIdentity: ['G'],
    tapped: false, summoningSick: false, damageMarked: 0, counters: { plusOne: 0 },
    turnBoost: { power: 0, toughness: 0 }, ...overrides
});

const started = ({ mine = [], theirs = [] } = {}) => {
    let state = createEngineMatch({
        players: [
            { id: 'a', name: 'Tu', cards: deck() },
            { id: 'b', name: 'Giocatore 2', cards: deck() }
        ]
    });
    state = mulliganAction(state, 'a', 'keep');
    state = mulliganAction(state, 'b', 'keep');
    state.playersData.a.hand = [];
    state.playersData.b.hand = [];
    state.playersData.a.battlefield = mine;
    state.playersData.b.battlefield = theirs;
    return state;
};

const counterMoves = state => legalActions(state, 'a')
    .filter(action => action.type === 'adjustCounters')
    .map(action => `${action.uid}:${action.delta > 0 ? '+1' : '−1'}`);

test('segnalini a mano: la mossa è nel motore e aggiorna forza e costituzione', () => {
    let state = started({ mine: [permanent('orso', { power: '2', toughness: '2' })] });
    assert.deepEqual(counterMoves(state), ['orso:+1'], 'senza segnalini si può solo aggiungere');

    state = applyAction(state, { type: 'adjustCounters', playerId: 'a', uid: 'orso', delta: 1 });
    let view = viewFor(state, 'a').me.battlefield.find(card => card.id === 'orso');
    assert.equal(view.counters, 1);
    assert.equal(view.power, '3', 'un +1/+1 alza la forza');
    assert.equal(view.toughness, '3');
    assert.match(state.log[0], /\+1 segnalino \+1\/\+1/);

    state = applyAction(state, { type: 'adjustCounters', playerId: 'a', uid: 'orso', delta: 1 });
    assert.equal(state.playersData.a.battlefield[0].counters.plusOne, 2);
    assert.deepEqual(counterMoves(state), ['orso:+1', 'orso:−1'], 'con due segnalini si può togliere');
    // È la stessa lista che la schermata usa per accendere i due tocchi.
    const dallaVista = viewFor(state, 'a').legalActions.filter(action => action.type === 'adjustCounters');
    assert.deepEqual(dallaVista.map(action => action.id), ['adjustCounters:orso:+1', 'adjustCounters:orso:-1']);

    state = applyAction(state, { type: 'adjustCounters', playerId: 'a', uid: 'orso', delta: -1 });
    assert.equal(state.playersData.a.battlefield[0].counters.plusOne, 1);
    view = viewFor(state, 'a').me.battlefield.find(card => card.id === 'orso');
    assert.equal(view.power, '3');
});

test('segnalini a mano: sotto zero il motore rifiuta, anche senza toccare l’avversario', () => {
    const state = started({
        mine: [permanent('orso')],
        theirs: [permanent('lupo', { counters: { plusOne: 2 } })]
    });
    assert.throws(
        () => applyAction(state, { type: 'adjustCounters', playerId: 'a', uid: 'orso', delta: -1 }),
        /non ha segnalini/i
    );
    assert.throws(
        () => applyAction(state, { type: 'adjustCounters', playerId: 'a', uid: 'lupo', delta: 1 }),
        /non è sul tuo campo/i
    );
});

test('segnalini a mano: togliere l’ultimo +1/+1 a una 0/0 la manda al cimitero (CR 704.5f)', () => {
    let state = started({
        mine: [permanent('spirito', { power: '0', toughness: '0', counters: { plusOne: 1 } })]
    });
    state = applyAction(state, { type: 'adjustCounters', playerId: 'a', uid: 'spirito', delta: -1 });
    assert.equal(state.playersData.a.battlefield.length, 0);
    assert.deepEqual(state.playersData.a.graveyard.map(card => card.name), ['spirito']);
    assert.ok(state.lastSba.some(entry => entry.rule === '704.5f'), 'la morte è della regola di costituzione');
});
