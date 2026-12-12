/**
 * Test del motore del Poker (Texas Hold'em testa a testa).
 *
 * Il motore è puro: qui si controlla la valutazione delle mani, le regole
 * delle puntate e qualche mano intera giocata, senza DOM e senza attese.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    POKER_SUITS, POKER_RANKS, SMALL_BLIND, BIG_BLIND, STARTING_STACK,
    createPokerDeck, evaluatePokerHand, comparePokerHands, bestPokerHand,
    pokerHandStrength, pokerLegalActions, createPokerMatch, startPokerHand,
    applyPokerAction, choosePokerAction, pokerSettlement,
    pokerSkillForLevel, POKER_SKILL_START, POKER_SKILL_TOP, POKER_SKILL_LEVELS, POKER_SKILL_STEP
} from '../../src/dashboards/minigames/pokerEngine.js';
import { recordMinigameResult } from '../../src/services/minigameRecords.js';

const card = (rank, suit = 'spades') => ({ id: `${suit}-${rank}`, suit, rank });
const TOTAL = STARTING_STACK * 2;

function randomFrom(seed) {
    return () => {
        seed = (1664525 * seed + 1013904223) >>> 0;
        return seed / 4294967296;
    };
}

/** Una partita già arrivata al river, con carte e piatto scelti dal test. */
function riverMatch({ hole, board, pot = 100, stacks = null }) {
    const behind = stacks || [(TOTAL - pot) / 2, (TOTAL - pot) / 2];
    const match = createPokerMatch(1, randomFrom(1));
    match.stacks = [...behind];
    Object.assign(match.hand, {
        hole,
        board,
        pot,
        bets: [0, 0],
        street: 'river',
        toAct: 0,
        acted: [false, false],
        lastRaise: BIG_BLIND,
        over: false,
        winner: null,
        showdown: false,
        evaluations: null,
        potAwarded: 0,
        deck: createPokerDeck(randomFrom(3)).slice(0, 8)
    });
    return match;
}

const chips = match => match.stacks[0] + match.stacks[1] + match.hand.pot + match.hand.bets[0] + match.hand.bets[1];

test('il mazzo ha 52 carte uniche, tredici per seme', () => {
    const deck = createPokerDeck(randomFrom(9));
    assert.equal(deck.length, 52);
    assert.equal(new Set(deck.map(item => item.id)).size, 52);
    for (const suit of POKER_SUITS) {
        const ranks = deck.filter(item => item.suit === suit.id).map(item => item.rank).sort((a, b) => a - b);
        assert.deepEqual(ranks, [...POKER_RANKS]);
    }
});

test('valuta tutte le categorie: scala reale, ruota, poker, full, colore, scala, tris, doppia coppia, coppia', () => {
    const royal = evaluatePokerHand([card(14, 'hearts'), card(13, 'hearts'), card(12, 'hearts'), card(11, 'hearts'), card(10, 'hearts')]);
    assert.equal(royal.category, 8);
    assert.equal(royal.name, 'Scala reale');

    const steel = evaluatePokerHand([card(9, 'clubs'), card(8, 'clubs'), card(7, 'clubs'), card(6, 'clubs'), card(5, 'clubs')]);
    assert.equal(steel.category, 8);
    assert.equal(steel.name, 'Scala a colore');
    assert.ok(comparePokerHands(royal, steel) > 0, 'la scala reale batte la scala a colore bassa');

    const wheel = evaluatePokerHand([card(14, 'spades'), card(2, 'hearts'), card(3, 'clubs'), card(4, 'diamonds'), card(5, 'spades')]);
    assert.equal(wheel.category, 4);
    assert.equal(wheel.ranks[0], 5, 'A-2-3-4-5 vale come scala al cinque');

    const quads = evaluatePokerHand([card(9), card(9, 'clubs'), card(9, 'diamonds'), card(9, 'hearts'), card(2)]);
    assert.equal(quads.category, 7);
    assert.equal(quads.ranks[0], 9);

    const full = evaluatePokerHand([card(9), card(9, 'clubs'), card(9, 'diamonds'), card(4), card(4, 'clubs')]);
    assert.equal(full.category, 6);
    assert.deepEqual(full.ranks.slice(0, 2), [9, 4]);

    const flush = evaluatePokerHand([card(2), card(5), card(9), card(11), card(13)]);
    assert.equal(flush.category, 5);

    const straight = evaluatePokerHand([card(6, 'hearts'), card(7, 'clubs'), card(8, 'diamonds'), card(9, 'spades'), card(10, 'hearts')]);
    assert.equal(straight.category, 4);
    assert.equal(straight.ranks[0], 10);

    const trips = evaluatePokerHand([card(12), card(12, 'clubs'), card(12, 'diamonds'), card(13), card(3)]);
    assert.equal(trips.category, 3);

    const twoPair = evaluatePokerHand([card(9), card(9, 'clubs'), card(4), card(4, 'clubs'), card(13)]);
    assert.equal(twoPair.category, 2);
    assert.deepEqual(twoPair.ranks.slice(0, 3), [9, 4, 13]);

    const pair = evaluatePokerHand([card(9), card(9, 'clubs'), card(14), card(4, 'clubs'), card(13)]);
    assert.equal(pair.category, 1);
    assert.deepEqual(pair.ranks.slice(0, 3), [9, 14, 13]);

    const high = evaluatePokerHand([card(9), card(5, 'clubs'), card(14), card(4, 'clubs'), card(13)]);
    assert.equal(high.category, 0);
    assert.deepEqual(high.ranks.slice(0, 3), [14, 13, 9]);
    assert.equal(evaluatePokerHand([card(9), card(5)]), null, 'servono cinque carte');
});

test('gli spareggi usano i kicker, e la coppia più alta vince la doppia coppia', () => {
    const acesKings = evaluatePokerHand([card(14), card(14, 'clubs'), card(13), card(13, 'clubs'), card(2)]);
    const kingsAces = evaluatePokerHand([card(13, 'diamonds'), card(13, 'hearts'), card(14, 'hearts'), card(14, 'spades'), card(2, 'clubs')]);
    assert.equal(comparePokerHands(acesKings, kingsAces), 0, 'stessa doppia coppia con kicker uguale');

    const acesKingsQueen = evaluatePokerHand([card(14), card(14, 'clubs'), card(13), card(13, 'clubs'), card(12)]);
    assert.ok(comparePokerHands(acesKingsQueen, acesKings) > 0, 'kicker più alto vince');

    const sevens = evaluatePokerHand([card(7), card(7, 'clubs'), card(14), card(13), card(12)]);
    const eights = evaluatePokerHand([card(8), card(8, 'clubs'), card(2), card(3), card(4)]);
    assert.ok(comparePokerHands(eights, sevens) > 0, 'la coppia di 8 batte la coppia di 7');
});

test('da sette carte si gioca la combinazione migliore', () => {
    const best = bestPokerHand([card(14), card(14, 'clubs'), card(14, 'diamonds'), card(13), card(13, 'clubs'), card(2), card(3)]);
    assert.equal(best.category, 6);
    assert.deepEqual(best.ranks.slice(0, 2), [14, 13]);

    const flush = bestPokerHand([card(2, 'hearts'), card(5, 'hearts'), card(9, 'hearts'), card(11, 'hearts'), card(13, 'hearts'), card(14, 'spades'), card(3, 'clubs')]);
    assert.equal(flush.category, 5);
    assert.equal(flush.ranks[0], 13, 'vale il colore più alto, non la coppia impossibile');

    assert.equal(bestPokerHand([card(14), card(13)]), null);
});

test('la forza preflop mette la coppia di assi sopra i sette e due', () => {
    const aces = pokerHandStrength([card(14), card(14, 'clubs')]);
    const rags = pokerHandStrength([card(7, 'clubs'), card(2, 'diamonds')]);
    assert.ok(aces > 0.8, `assi: ${aces}`);
    assert.ok(rags < 0.4, `sette e due: ${rags}`);
    assert.ok(aces > rags);
    // Due coppie (assi e re) sul flop: mano forte ma non ancora imbattibile.
    assert.ok(pokerHandStrength([card(14, 'hearts'), card(13, 'hearts')], [card(14, 'spades'), card(13, 'clubs'), card(2, 'diamonds')]) > 0.55);
});

test('la distribuzione mette i bui, due carte a testa e il bottone parla per primo', () => {
    const match = createPokerMatch(1, randomFrom(4));
    assert.deepEqual(match.hand.hole.map(hand => hand.length), [2, 2]);
    assert.deepEqual(match.stacks, [STARTING_STACK - SMALL_BLIND, STARTING_STACK - BIG_BLIND]);
    assert.deepEqual(match.hand.bets, [SMALL_BLIND, BIG_BLIND]);
    assert.equal(match.hand.toAct, 0, 'il bottone è la piccola bui e apre il preflop');
    assert.equal(match.hand.street, 'preflop');
    assert.equal(match.hand.board.length, 0);
    assert.equal(new Set(match.hand.hole.flat().map(item => item.id)).size, 4);

    assert.equal(chips(match), TOTAL);
    const next = startPokerHand(match, randomFrom(5));
    assert.equal(next.handNumber, 2);
    assert.equal(next.button, 1, 'il bottone gira a ogni mano');
});

test('le puntate illegali vengono respinte e il rilancio minimo è la grande bui', () => {
    const match = createPokerMatch(1, randomFrom(6));
    assert.throws(() => applyPokerAction(match, 1, { type: 'call' }), /Non è il tuo turno/);
    assert.throws(() => applyPokerAction(match, 0, { type: 'check' }), /puntata da chiamare/);
    assert.throws(() => applyPokerAction(match, 0, { type: 'raise', to: 30 }), /Rilancio minimo/);
    assert.throws(() => applyPokerAction(match, 0, { type: 'raise', to: STARTING_STACK + 1 }), /abbastanza gettoni/);
    assert.throws(() => applyPokerAction(match, 0, { type: 'vola' }), /Azione non riconosciuta/);

    const raised = applyPokerAction(match, 0, { type: 'raise', to: 40 });
    assert.deepEqual(raised.hand.bets, [40, BIG_BLIND]);
    assert.equal(raised.hand.toAct, 1);
    assert.equal(raised.hand.acted[1], false, 'il rilancio riapre il turno avversario');
    assert.equal(chips(raised), TOTAL);

    const folded = applyPokerAction(match, 0, { type: 'fold' });
    assert.equal(folded.hand.over, true);
    assert.equal(folded.hand.winner, 1);
    assert.equal(folded.hand.reason, 'fold');
    assert.equal(folded.stacks[1], STARTING_STACK - BIG_BLIND + SMALL_BLIND + BIG_BLIND);
    assert.equal(chips(folded), TOTAL);
    assert.throws(() => applyPokerAction(folded, 1, { type: 'check' }), /conclusa/);
});

test('chiamata e check chiudono il preflop e scoprono il flop', () => {
    const match = createPokerMatch(1, randomFrom(7));
    const called = applyPokerAction(match, 0, { type: 'call' });
    assert.equal(called.hand.street, 'preflop');
    assert.equal(called.hand.toAct, 1, 'la grande bui ha ancora parola');
    assert.deepEqual(called.hand.bets, [BIG_BLIND, BIG_BLIND]);

    const flop = applyPokerAction(called, 1, { type: 'check' });
    assert.equal(flop.hand.street, 'flop');
    assert.equal(flop.hand.board.length, 3);
    assert.equal(flop.hand.pot, BIG_BLIND * 2);
    assert.deepEqual(flop.hand.bets, [0, 0]);
    assert.equal(flop.hand.toAct, 1, 'dopo il flop parla per primo chi non ha il bottone');
    assert.equal(chips(flop), TOTAL);

    const turn = applyPokerAction(applyPokerAction(flop, 1, { type: 'check' }), 0, { type: 'check' });
    assert.equal(turn.hand.street, 'turn');
    assert.equal(turn.hand.board.length, 4);
    const river = applyPokerAction(applyPokerAction(turn, 1, { type: 'check' }), 0, { type: 'check' });
    assert.equal(river.hand.street, 'river');
    assert.equal(river.hand.board.length, 5);
});

test('allo showdown vince la mano migliore e i gettoni restano in tavola', () => {
    const match = riverMatch({
        hole: [[card(14, 'spades'), card(14, 'hearts')], [card(13, 'spades'), card(13, 'hearts')]],
        board: [card(2, 'clubs'), card(5, 'diamonds'), card(7, 'clubs'), card(9, 'spades'), card(11, 'diamonds')]
    });
    const shown = applyPokerAction(applyPokerAction(match, 0, { type: 'check' }), 1, { type: 'check' });
    assert.equal(shown.hand.over, true);
    assert.equal(shown.hand.showdown, true);
    assert.equal(shown.hand.winner, 0, 'la coppia di assi batte la coppia di re');
    assert.equal(shown.hand.evaluations[0].name, 'Coppia');
    assert.equal(shown.hand.evaluations[1].name, 'Coppia');
    assert.equal(shown.stacks[0], (TOTAL - 100) / 2 + 100);
    assert.equal(shown.stacks[1], (TOTAL - 100) / 2);
    assert.equal(chips(shown), TOTAL);
    assert.equal(shown.hand.pot, 0, 'il piatto è stato consegnato');
    assert.equal(shown.over, false, 'la partita continua');
});

test('stessa mano sul tavolo: il piatto si divide a metà', () => {
    const match = riverMatch({
        hole: [[card(2, 'clubs'), card(3, 'clubs')], [card(4, 'diamonds'), card(5, 'diamonds')]],
        board: [card(14, 'hearts'), card(13, 'hearts'), card(12, 'hearts'), card(11, 'hearts'), card(10, 'hearts')],
        pot: 101
    });
    const shown = applyPokerAction(applyPokerAction(match, 0, { type: 'check' }), 1, { type: 'check' });
    assert.equal(shown.hand.winner, 'split');
    assert.equal(shown.hand.reason, 'split');
    assert.equal(chips(shown), TOTAL);
    assert.equal(shown.stacks[0] + shown.stacks[1], TOTAL);
    assert.ok(shown.stacks[0] > (TOTAL - 101) / 2 && shown.stacks[1] > (TOTAL - 101) / 2, 'entrambi incassano metà piatto');
});

test('con i gettoni esauriti la partita chiude e dichiara il vincitore', () => {
    const match = riverMatch({
        hole: [[card(14, 'spades'), card(14, 'hearts')], [card(2, 'spades'), card(3, 'hearts')]],
        board: [card(5, 'clubs'), card(7, 'diamonds'), card(9, 'clubs'), card(11, 'spades'), card(13, 'diamonds')],
        pot: 2000,
        stacks: [0, 0]
    });
    // Con lo stack a zero il check di un giocatore chiude già la mano.
    const shown = applyPokerAction(match, 0, { type: 'check' });
    assert.equal(shown.hand.winner, 0);
    assert.equal(shown.over, true);
    assert.equal(shown.winner, 0);
    assert.equal(shown.stacks[0], 2000);
    assert.equal(shown.stacks[1], 0);
    assert.throws(() => startPokerHand(shown), /partita è conclusa/);
});

test('azioni legali: chiamata pari, rilancio minimo e piatto già calcolati', () => {
    const match = createPokerMatch(1, randomFrom(8));
    const legal = pokerLegalActions(match, 0);
    assert.equal(legal.toCall, SMALL_BLIND);
    assert.equal(legal.canCheck, false);
    assert.equal(legal.canRaise, true);
    assert.equal(legal.minRaiseTo, BIG_BLIND + BIG_BLIND);
    assert.ok(legal.potRaiseTo >= legal.minRaiseTo);
    assert.ok(legal.potRaiseTo <= STARTING_STACK);

    const botTurn = applyPokerAction(match, 0, { type: 'call' });
    assert.equal(pokerLegalActions(botTurn, 1).toCall, 0);
    assert.equal(pokerLegalActions(botTurn, 1).canCheck, true);
});

test('l’Oste sceglie sempre un’azione legale', () => {
    let match = createPokerMatch(3, randomFrom(11));
    for (let step = 0; step < 40; step += 1) {
        if (match.hand.over) { match = startPokerHand(match, randomFrom(12 + step)); continue; }
        const seat = match.hand.toAct;
        const action = choosePokerAction(match, seat, 0.75, randomFrom(40 + step));
        assert.ok(action && ['fold', 'check', 'call', 'raise'].includes(action.type));
        match = applyPokerAction(match, seat, action, randomFrom(80 + step));
        assert.equal(chips(match), TOTAL);
    }
});

test('cento partite complete con l’Oste: nessun errore e gettoni sempre in tavola', () => {
    let hands = 0;
    for (let index = 0; index < 100; index += 1) {
        let match = createPokerMatch((index % 8) + 1, randomFrom(index + 1));
        let guard = 0;
        while (!match.over && guard < 3000) {
            guard += 1;
            if (match.hand.over) { match = startPokerHand(match, randomFrom(index + guard)); hands += 1; continue; }
            const seat = match.hand.toAct;
            const skill = 0.35 + ((index % 8) * 0.08);
            const action = choosePokerAction(match, seat, skill, randomFrom(index + guard + 500));
            match = applyPokerAction(match, seat, action, randomFrom(index + guard + 900));
            assert.equal(chips(match), TOTAL);
            if (match.hand.over && match.hand.showdown) {
                assert.equal(match.hand.board.length, 5, 'lo showdown ha sempre cinque carte comuni');
            }
        }
        assert.equal(match.over, true, `partita ${index} conclusa`);
        assert.equal(match.stacks[0] + match.stacks[1], TOTAL);
        assert.ok(match.stacks[0] === 0 || match.stacks[1] === 0, 'un giocatore resta senza gettoni');
    }
    assert.ok(hands > 100, `mani giocate: ${hands}`);
});

test('la precisione dell’Oste sale del 6% a vittoria e arriva al massimo al livello 11', () => {
    assert.ok(Math.abs(POKER_SKILL_STEP - 0.06) < 1e-9, `passo: ${POKER_SKILL_STEP}`);
    assert.equal(POKER_SKILL_LEVELS, 10);
    assert.equal(pokerSkillForLevel(1), POKER_SKILL_START);
    assert.equal(pokerSkillForLevel(2), 0.41);
    assert.equal(pokerSkillForLevel(6), 0.65);
    assert.equal(pokerSkillForLevel(POKER_SKILL_LEVELS + 1), POKER_SKILL_TOP, 'al livello 11 è al massimo');
    assert.equal(pokerSkillForLevel(40), POKER_SKILL_TOP, 'oltre il livello 11 non cresce più');
    assert.equal(pokerSkillForLevel(0), POKER_SKILL_START, 'un livello non valido parte dal minimo');
    assert.equal(pokerSkillForLevel(Number.NaN), POKER_SKILL_START);

    // Dieci vittorie, dieci salti: ogni livello deve essere più difficile del
    // precedente, altrimenti la scala promette una cosa che non succede.
    for (let level = 1; level <= POKER_SKILL_LEVELS; level += 1) {
        const here = pokerSkillForLevel(level);
        const next = pokerSkillForLevel(level + 1);
        assert.ok(next > here, `il livello ${level + 1} è più difficile del ${level}`);
        assert.ok(Math.abs((next - here) - POKER_SKILL_STEP) < 1e-9, 'il salto è sempre lo stesso');
    }
});

test('con l’Oste in all-in il rilancio non è offerto, solo chiamata o ritiro', () => {
    const match = createPokerMatch(1, randomFrom(4));
    match.stacks = [1000, 0];
    match.hand.bets = [100, 1000];
    match.hand.toAct = 0;

    const legal = pokerLegalActions(match, 0);
    assert.equal(legal.canRaise, false, 'senza gettoni davanti non c’è rilancio da fare');
    assert.equal(legal.toCall, 900, 'la chiamata copre solo quello che l’Oste ha davanti');
    assert.equal(legal.canCheck, false);
    // Il motore resta severo: chi prova comunque a rilanciare riceve l'errore.
    assert.throws(() => applyPokerAction(match, 0, { type: 'raise', to: 500 }), /all-in/);
});

test('vittoria → livello successivo, sconfitta → stesso livello: il record conta solo i livelli vinti', () => {
    assert.deepEqual(pokerSettlement(3, true), { outcome: 'win', score: 3, nextLevel: 4 });
    assert.deepEqual(pokerSettlement(3, false), { outcome: 'loss', score: null, nextLevel: 3 });
    assert.equal(pokerSettlement(0, false).nextLevel, 1, 'un livello non valido riparte da 1');
    assert.equal(pokerSettlement(12, true).nextLevel, 13);

    // Come li usa il tavolo: vittoria al livello 3, poi sconfitta al livello 7
    // (che non hai mai vinto). Il record deve restare al 3.
    const store = new Map();
    const storage = {
        getItem: key => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => { store.set(key, String(value)); }
    };
    const settle = (level, won) => {
        const { outcome, score } = pokerSettlement(level, won);
        return recordMinigameResult('poker', outcome, score === null ? { storage } : { score, storage });
    };

    const afterWin = settle(3, true);
    assert.equal(afterWin.bestScore, 3, 'la vittoria scrive il livello vinto');
    assert.equal(afterWin.wins, 1);

    const afterLoss = settle(7, false);
    assert.equal(afterLoss.bestScore, 3, 'la sconfitta non alza il record a un livello mai vinto');
    assert.equal(afterLoss.losses, 1);
    assert.equal(afterLoss.wins, 1);
});
