/**
 * Motore della Scala 40: regole pure, senza DOM.
 *
 * Sono i casi che un errore rende invisibili giocando (punteggi, apertura a 40,
 * jolly, chiusura) e che finora nessun test copriva.
 *
 * Il motore usa semi NUMERICI (0 picche, 1 cuori, 2 quadri, 3 fiori): `SUITS`
 * è la tabella dei simboli, non l'identificativo. Le carte di questi test
 * seguono lo stesso vocabolario, altrimenti verificano un gioco che non esiste.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    SUITS, label, penalty, newScala40, meldInfo, scalaMove, findMelds, scalaBotTurn
} from '../../src/dashboards/minigames/scala40Engine.js';

const carta = (suit, rank, id = `t-${suit}-${rank}`) => ({ id, suit, rank });
const jolly = (id = 't-jolly') => ({ id, suit: -1, rank: 0 });

const rng = (seme => () => {
    seme = (seme * 1103515245 + 12345) % 2147483648;
    return seme / 2147483648;
})(42);

// Stato minimo e leggibile: mani decise dal test, il resto vuoto.
const stato = (opzioni = {}) => ({
    stock: [], hands: [[], []], discard: [], melds: [],
    opened: [false, false], turn: 0, phase: 'play',
    staged: [], mustPlay: [], turns: 0, winner: null,
    ...opzioni
});

test('newScala40: due mazzi da 54, tredici carte a testa e uno scarto', () => {
    const s = newScala40(rng);
    assert.equal(s.hands[0].length, 13);
    assert.equal(s.hands[1].length, 13);
    assert.equal(s.discard.length, 1);
    assert.equal(s.stock.length, 81);
    const tutte = [...s.hands.flat(), ...s.discard, ...s.stock];
    assert.equal(tutte.length, 108);
    assert.equal(new Set(tutte.map(c => c.id)).size, 108);
    assert.equal(s.phase, 'draw');
    assert.equal(s.winner, null);
    assert.deepEqual(SUITS, ['♠', '♥', '♦', '♣']);
});

test('penalty e label seguono il valore della carta', () => {
    assert.equal(penalty(carta(0, 1)), 11);
    assert.equal(penalty(carta(0, 7)), 7);
    assert.equal(penalty(carta(0, 11)), 10);
    assert.equal(penalty(jolly()), 25);
    assert.equal(label(carta(2, 7)), '7♦');
    assert.equal(label(carta(0, 1)), 'A♠');
    assert.equal(label(jolly()), 'Jolly');
});

test('meldInfo: tris di semi diversi', () => {
    const info = meldInfo([carta(0, 7), carta(1, 7), carta(2, 7)]);
    assert.equal(info.type, 'set');
    assert.equal(info.points, 21);
    assert.equal(info.cards.length, 3);
});

test('meldInfo: scala dello stesso seme', () => {
    const info = meldInfo([carta(0, 5), carta(0, 6), carta(0, 7)]);
    assert.equal(info.type, 'run');
    assert.equal(info.points, 18);
});

test('meldInfo: il jolly copre il buco della scala', () => {
    const info = meldInfo([carta(0, 5), carta(0, 7), jolly()]);
    assert.equal(info.type, 'run');
    assert.equal(info.points, 18);
    assert.equal(info.cards.find(c => !c.rank).representedRank, 6);
});

test('meldInfo: rifiuta due carte, due jolly e doppioni', () => {
    assert.equal(meldInfo([carta(0, 5), carta(0, 6)]), null);
    assert.equal(meldInfo([carta(0, 5), carta(0, 7), jolly('j1'), jolly('j2')]), null);
    assert.equal(meldInfo([carta(0, 5), carta(0, 5), carta(0, 7)]), null);
    assert.equal(meldInfo([carta(0, 5), carta(0, 6), carta(1, 7)]), null);
});

test('draw: pesca dal mazzo e passa alla fase di gioco', () => {
    const s = scalaMove(stato({ phase: 'draw', stock: [carta(0, 3)], hands: [[carta(1, 9)], []] }), { type: 'draw' }, rng);
    assert.equal(s.hands[0].length, 2);
    assert.equal(s.stock.length, 0);
    assert.equal(s.phase, 'play');
});

test('draw: dagli scarti solo dopo l’apertura, e la carta va rigiocata', () => {
    assert.throws(
        () => scalaMove(stato({ phase: 'draw', discard: [carta(0, 3)], hands: [[carta(1, 9)], []] }), { type: 'draw', source: 'discard' }),
        /Apri prima/
    );
    const s = scalaMove(stato({
        phase: 'draw', discard: [carta(0, 3)], hands: [[carta(1, 9)], []], opened: [true, false]
    }), { type: 'draw', source: 'discard' }, rng);
    assert.equal(s.hands[0].length, 2);
    assert.deepEqual(s.mustPlay, ['t-0-3']);
});

test('apertura: sotto i 40 punti non si apre, da 40 in su sì', () => {
    const tris = [carta(0, 9), carta(1, 9), carta(2, 9)]; // 27 punti
    const s = stato({ hands: [[...tris, carta(3, 4)], []], opened: [false, false] });
    const conTris = scalaMove(s, { type: 'meld', ids: tris.map(c => c.id) });
    assert.equal(conTris.staged.length, 1);
    assert.throws(() => scalaMove(conTris, { type: 'open' }), /almeno 40 punti/);

    const scala = Array.from({ length: 13 }, (_, i) => carta(0, i + 1, `s-${i + 1}`)); // 95 punti
    const largo = stato({ hands: [[...scala, carta(1, 2, 'extra')], []] });
    const preparato = scalaMove(largo, { type: 'meld', ids: scala.map(c => c.id) });
    const aperto = scalaMove(preparato, { type: 'open' });
    assert.equal(aperto.opened[0], true);
    assert.equal(aperto.melds.length, 1);
    assert.equal(aperto.staged.length, 0);
});

test('scarto: con una carta sola chiude, ma non al primo giro', () => {
    const s = stato({ hands: [[carta(0, 5)], [carta(1, 1), carta(1, 2)]], opened: [true, false] });
    assert.throws(() => scalaMove(s, { type: 'discard', id: 't-0-5' }), /primo giro/);

    const chiuso = scalaMove({ ...s, turns: 3 }, { type: 'discard', id: 't-0-5' });
    assert.equal(chiuso.winner, 0);
    assert.equal(chiuso.hands[0].length, 0);
});

test('attaccare al tavolo richiede l’apertura', () => {
    const tris = [carta(0, 9), carta(1, 9), carta(2, 9)];
    const s = stato({
        hands: [[carta(3, 9), carta(1, 2)], []],
        melds: [{ type: 'set', points: 27, cards: tris, owner: 0 }],
        opened: [false, false]
    });
    assert.throws(() => scalaMove(s, { type: 'attach', ids: ['t-3-9'], index: 0 }), /prima aprire/);
});

test('findMelds trova tris e scale, ordinati per punti', () => {
    const conTris = findMelds([carta(0, 7), carta(1, 7), carta(2, 7), carta(3, 7)]);
    assert.ok(conTris.length > 0, 'un tris di quattro sette deve essere trovato');
    assert.equal(conTris[0].type, 'set');
    assert.equal(conTris[0].points, 28);

    const conScala = findMelds([carta(0, 5), carta(0, 6), carta(0, 7), carta(1, 2)]);
    assert.ok(conScala.some(m => m.type === 'run' && m.points === 18));
    for (const trovati of [conTris, conScala]) {
        for (let i = 1; i < trovati.length; i++) assert.ok(trovati[i - 1].points >= trovati[i].points);
    }
});

test('scalaBotTurn chiude il turno senza eccezioni', () => {
    const s = scalaBotTurn(newScala40(rng), rng);
    if (s.winner === null) {
        assert.equal(s.turn, 1);
        assert.equal(s.phase, 'draw');
    }
});
