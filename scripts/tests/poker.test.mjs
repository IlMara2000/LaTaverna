/**
 * Test del motore del poker: tavolo da quattro posti, piatti laterali, bui che
 * girano, bot che non fanno mosse impossibili.
 *
 * Il motore è puro, quindi qui non serve il DOM: ogni partita è una funzione
 * della partita precedente e del generatore casuale.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    createPokerMatch, startPokerHand, applyPokerAction, choosePokerAction, pokerLegalActions,
    pokerSkillForLevel, pokerSettlement, pokerSeatName, pokerSidePots, pokerContenders,
    pokerPotTotal, evaluatePokerHand, comparePokerHands, bestPokerHand, createPokerDeck,
    POKER_SKILL_START, POKER_SKILL_TOP, POKER_SEATS, SMALL_BLIND, BIG_BLIND, STARTING_STACK
} from '../../src/dashboards/minigames/pokerEngine.js';

/** Generatore con seme: la stessa partita si ripete a ogni esecuzione. */
const mulberry32 = seed => () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
};

/** Gettoni vivi: stack più le puntate del giro. */
const chips = match => match.stacks.reduce((sum, stack) => sum + stack, 0) + (match.hand ? pokerPotTotal(match.hand) : 0);

const actionFor = (match, seat, type, to) => applyPokerAction(match, seat, to === undefined ? { type } : { type, to });

test('la precisione dei bot sale a ogni livello e si ferma al massimo', () => {
    assert.equal(pokerSkillForLevel(1), POKER_SKILL_START);
    assert.equal(pokerSkillForLevel(11), POKER_SKILL_TOP);
    assert.equal(pokerSkillForLevel(30), POKER_SKILL_TOP);
    assert.equal(pokerSkillForLevel(0), POKER_SKILL_START);
    for (let level = 2; level <= 11; level += 1) {
        assert.ok(pokerSkillForLevel(level) > pokerSkillForLevel(level - 1), `livello ${level} più difficile del ${level - 1}`);
    }
});

test('la partita nuova ha cinque posti con carte e bui al posto giusto', () => {
    const match = createPokerMatch(3, mulberry32(9));
    assert.equal(match.seats, POKER_SEATS);
    assert.equal(match.stacks.length, POKER_SEATS);
    assert.equal(POKER_SEATS, 5, 'tu e quattro bot');
    assert.equal(match.stacks.length, 5);
    assert.equal(match.level, 3);
    // Il bottone parte dall'ultimo posto e gira al primo.
    assert.equal(match.button, 0);
    assert.equal(match.stacks[0], STARTING_STACK);
    assert.equal(match.stacks[1], STARTING_STACK - SMALL_BLIND, 'piccola al posto dopo il bottone');
    assert.equal(match.stacks[2], STARTING_STACK - BIG_BLIND, 'grande al secondo posto');
    assert.equal(match.hand.toAct, 3, 'parla per primo il posto dopo la grande bui');
    match.hand.hole.forEach((hole, seat) => assert.equal(hole.length, 2, `due carte al posto ${seat}`));
    const ids = match.hand.hole.flat().map(card => card.id);
    assert.equal(new Set(ids).size, ids.length, 'nessuna carta ripetuta');
});

test('un posto senza gettoni è fuori: non riceve carte e il bottone lo salta', () => {
    const base = createPokerMatch(1, mulberry32(4), 4);
    const match = { ...base, stacks: [1000, 0, 1000, 1000], handNumber: 0, button: 3 };
    const next = startPokerHand(match, mulberry32(5));
    assert.equal(next.stacks[1], 0, 'il posto vuoto resta vuoto');
    assert.deepEqual(next.hand.hole[1], [], 'a chi è fuori non si danno carte');
    assert.equal(next.hand.folded[1], true, 'chi è fuori è già ritirato');
    assert.notEqual(next.button, 1, 'il bottone non sta su un posto vuoto');
    assert.ok(next.stacks[next.button] > 0);
});

test('la chiamata costa la differenza con la puntata più alta', () => {
    const match = createPokerMatch(1, mulberry32(12));
    const seat = match.hand.toAct;
    const legal = pokerLegalActions(match, seat);
    assert.equal(legal.toCall, BIG_BLIND, 'chi parla per primo chiama la grande bui');
    assert.equal(legal.canCheck, false);
    assert.equal(legal.canRaise, true, 'ci sono avversari con gettoni');
    assert.ok(legal.minRaiseTo >= BIG_BLIND * 2);
});

test('il giro si chiude solo quando tutti hanno pareggiato, poi arriva il flop', () => {
    let match = createPokerMatch(1, mulberry32(21));
    const bigSeat = 2;
    while (match.hand.toAct !== bigSeat) {
        match = actionFor(match, match.hand.toAct, 'call');
        assert.equal(match.hand.street, 'preflop', 'la grande bui deve ancora parlare');
    }
    match = actionFor(match, bigSeat, 'check');
    assert.equal(match.hand.street, 'flop');
    assert.equal(match.hand.board.length, 3, 'tre carte comuni');
    assert.equal(pokerPotTotal(match.hand), BIG_BLIND * 5, 'cinque bui nel piatto');
    assert.equal(match.hand.toAct, 1, 'dopo il flop parla il primo posto dopo il bottone');
});

test('se restano tutti ritirati tranne uno, quell’uno prende il piatto', () => {
    let match = createPokerMatch(1, mulberry32(31));
    const total = chips(match);
    while (pokerContenders(match).length > 1) {
        match = actionFor(match, match.hand.toAct, 'fold');
    }
    const winner = pokerContenders(match)[0];
    assert.equal(match.hand.over, true);
    assert.equal(match.hand.reason, 'fold');
    assert.equal(match.hand.winner, winner);
    assert.equal(chips(match), total, 'i gettoni non spariscono');
    assert.ok(match.stacks[winner] >= STARTING_STACK - BIG_BLIND);
});

test('i piatti laterali dividono la puntata per livelli coperti', () => {
    // Tre posti: due con 100 gettoni e uno con 1000.
    const pots = pokerSidePots([100, 100, 1000], [false, false, false]);
    assert.deepEqual(pots, [
        { amount: 300, seats: [0, 1, 2] },
        // La puntata non coperta dagli altri torna al suo posto.
        { amount: 900, seats: [2] }
    ]);
    // Chi si è ritirato non può vincere il piatto che ha contribuito.
    const withFold = pokerSidePots([50, 200], [true, false]);
    assert.deepEqual(withFold, [
        { amount: 100, seats: [1] },
        { amount: 150, seats: [1] }
    ]);
});

test('con un all-in il piatto si divide e ogni posto vince al massimo quello che ha coperto', () => {
    const rng = mulberry32(77);
    let match = createPokerMatch(1, rng, 2);
    // Il posto 0 ha pochi gettoni: quando va in all-in può vincere solo il suo piatto.
    match.stacks = [120, 1000];
    match = startPokerHand(match, rng);
    let steps = 0;
    while (!match.hand.over && steps < 100) {
        steps += 1;
        const seat = match.hand.toAct;
        const legal = pokerLegalActions(match, seat);
        // Tutti puntano il massimo possibile: il posto corto finisce in all-in.
        match = legal.canRaise
            ? actionFor(match, seat, 'raise', legal.potRaiseTo)
            : actionFor(match, seat, legal.toCall > 0 ? 'call' : 'check');
    }
    assert.equal(match.hand.over, true);
    const total = chips(match);
    assert.equal(total, 1120, 'i gettoni restano quelli del tavolo');
    assert.ok(match.stacks[0] <= 240, 'il posto corto non può vincere più dei piatti che ha coperto');
});

test('una partita casuale arriva in fondo senza mosse impossibili e senza perdere gettoni', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
        const rng = mulberry32(seed * 17);
        let match = createPokerMatch(1 + (seed % 11), rng);
        const total = chips(match);
        let steps = 0;
        while (!match.over && steps < 20000) {
            steps += 1;
            if (match.hand.over) {
                match = startPokerHand(match, rng);
                continue;
            }
            const seat = match.hand.toAct;
            const action = choosePokerAction(match, seat, pokerSkillForLevel(match.level), rng);
            assert.ok(action, `il posto ${seat} ha sempre una mossa`);
            match = applyPokerAction(match, seat, action, rng);
            assert.equal(chips(match), total, 'i gettoni del tavolo non cambiano');
        }
        assert.equal(match.over, true, `la partita ${seed} finisce`);
        assert.equal(match.stacks.filter(stack => stack > 0).length, 1, 'resta un solo posto con gettoni');
    }
});

test('contro un posto in all-in non si rilancia', () => {
    const rng = mulberry32(3);
    let match = createPokerMatch(1, rng, 2);
    match.stacks = [40, 1000];
    match = startPokerHand(match, rng);
    // Il posto corto va in all-in con tutto quello che ha.
    const shortSeat = match.stacks[0] < match.stacks[1] ? 0 : 1;
    const richSeat = 1 - shortSeat;
    for (let step = 0; step < 20 && !match.hand.over; step += 1) {
        const seat = match.hand.toAct;
        const legal = pokerLegalActions(match, seat);
        const call = { type: legal.toCall > 0 ? 'call' : 'check' };
        if (seat === shortSeat) {
            match = legal.canRaise ? actionFor(match, seat, 'raise', legal.potRaiseTo) : actionFor(match, seat, call.type);
        } else if (match.stacks[shortSeat] === 0) {
            assert.equal(legal.canRaise, false, 'contro un solo all-in non si rilancia');
            return;
        } else {
            match = actionFor(match, seat, call.type);
        }
    }
    assert.equal(match.stacks[shortSeat], 0, 'il posto corto è in all-in');
    const legal = pokerLegalActions(match, richSeat);
    assert.equal(legal.canRaise, false, 'contro un solo all-in non si rilancia');
});

test('le mani si leggono con la categoria giusta e la scala reale vale più del colore', () => {
    const card = (suit, rank) => ({ id: `${suit}-${rank}`, suit, rank });
    const royal = ['spades', 'spades', 'spades', 'spades', 'spades'].map((suit, index) => card(suit, 10 + index));
    assert.equal(evaluatePokerHand(royal).category, 8);
    assert.equal(evaluatePokerHand(royal).name, 'Scala reale');

    const wheel = [card('hearts', 14), card('clubs', 2), card('diamonds', 3), card('spades', 4), card('hearts', 5)];
    assert.equal(evaluatePokerHand(wheel).category, 4, 'A-2-3-4-5 è una scala');

    const flush = ['hearts', 'hearts', 'hearts', 'hearts', 'hearts'].map((suit, index) => card(suit, 2 + index * 2));
    const straight = [card('spades', 5), card('hearts', 6), card('diamonds', 7), card('clubs', 8), card('hearts', 9)];
    assert.ok(comparePokerHands(evaluatePokerHand(flush), evaluatePokerHand(straight)) > 0, 'il colore batte la scala');

    const seven = [...royal, card('hearts', 2), card('clubs', 3)];
    assert.equal(bestPokerHand(seven).category, 8, 'la mano migliore esce da sette carte');
    assert.equal(bestPokerHand([card('spades', 2), card('hearts', 3), card('clubs', 4), card('diamonds', 5)]), null);
});

test('il mazzo ha 52 carte diverse', () => {
    const deck = createPokerDeck(mulberry32(2));
    assert.equal(deck.length, 52);
    assert.equal(new Set(deck.map(card => card.id)).size, 52);
});

test('la vittoria sblocca il livello dopo e la sconfitta non scrive il record', () => {
    assert.deepEqual(pokerSettlement(4, true), { outcome: 'win', score: 4, nextLevel: 5 });
    assert.deepEqual(pokerSettlement(4, false), { outcome: 'loss', score: null, nextLevel: 4 });
});

test('i posti hanno nomi fissi: tu e quattro avversari', () => {
    assert.equal(pokerSeatName(0), 'TU');
    assert.equal(pokerSeatName(1), 'L’OSTE');
    assert.equal(pokerSeatName(2), 'LA SORA');
    assert.equal(pokerSeatName(3), 'IL BARO');
    assert.equal(pokerSeatName(4), 'IL CONTE');
    assert.equal(pokerSeatName(5), 'L’OSTE', 'i nomi girano se i posti sono più di cinque');
});

test('il motore regge da due a sei posti: online il numero lo decide la stanza', () => {
    assert.equal(createPokerMatch(1, mulberry32(2), 2).stacks.length, 2);
    assert.equal(createPokerMatch(1, mulberry32(2), 3).stacks.length, 3);
    assert.equal(createPokerMatch(1, mulberry32(2), 6).stacks.length, 6);
    assert.equal(createPokerMatch(1, mulberry32(2), 12).stacks.length, 6, 'nessun tavolo oltre sei posti');
});
