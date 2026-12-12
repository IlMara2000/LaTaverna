/**
 * Motore del Poker: Texas Hold'em testa a testa contro l'Oste.
 *
 * Il motore è puro: `applyPokerAction` restituisce una nuova partita e non
 * tocca il DOM. Il livello di difficoltà non vive qui: il tavolo passa la
 * precisione dell'Oste (0–1) a `choosePokerAction`, così la scala dei livelli
 * resta quella condivisa degli altri giochi.
 *
 * La curva della precisione invece è del poker: `pokerSkillForLevel` la porta
 * da 0.35 a 0.95 in dieci livelli. Il passo condiviso (0.005) impiegava 120
 * livelli, quindi la scala prometteva un Oste più difficile che non arrivava.
 */

export const POKER_SUITS = [
    { id: 'spades', symbol: '♠', name: 'Picche', red: false },
    { id: 'hearts', symbol: '♥', name: 'Cuori', red: true },
    { id: 'diamonds', symbol: '♦', name: 'Quadri', red: true },
    { id: 'clubs', symbol: '♣', name: 'Fiori', red: false }
];

export const POKER_RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
export const SMALL_BLIND = 10;
export const BIG_BLIND = 20;
export const STARTING_STACK = 1000;

export const POKER_SKILL_START = 0.35;
export const POKER_SKILL_TOP = 0.95;
export const POKER_SKILL_LEVELS = 10;
export const POKER_SKILL_STEP = (POKER_SKILL_TOP - POKER_SKILL_START) / POKER_SKILL_LEVELS;

/**
 * Precisione dell'Oste al livello dato: livello 1 = 0.35, livello 11 = 0.95,
 * poi resta al massimo. Arrotondata a tre decimali per non trascinare rumore
 * di virgola mobile nei test e nelle etichette.
 */
export function pokerSkillForLevel(level) {
    const numeric = Math.floor(Number(level));
    const steps = Number.isFinite(numeric)
        ? Math.min(POKER_SKILL_LEVELS, Math.max(0, numeric - 1))
        : 0;
    return Math.round((POKER_SKILL_START + steps * POKER_SKILL_STEP) * 1000) / 1000;
}

const RANK_LABELS = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
const HAND_NAMES = ['Carta alta', 'Coppia', 'Doppia coppia', 'Tris', 'Scala', 'Colore', 'Full', 'Poker', 'Scala a colore'];

export const pokerRankLabel = rank => RANK_LABELS[rank] || String(rank);
export const pokerSuit = id => POKER_SUITS.find(suit => suit.id === id) || POKER_SUITS[0];
export const pokerCardName = card => `${pokerRankLabel(card.rank)} di ${pokerSuit(card.suit).name}`;
export const pokerCardLabel = card => `${pokerRankLabel(card.rank)}${pokerSuit(card.suit).symbol}`;

/**
 * Cosa succede quando la partita finisce. La vittoria sblocca il livello dopo
 * e lascia il suo numero al record; la sconfitta lascia il livello dov'è e non
 * scrive nessun punteggio, altrimenti il record direbbe un livello mai vinto.
 */
export function pokerSettlement(level, won) {
    const played = Math.max(1, Math.floor(Number(level)) || 1);
    return won
        ? { outcome: 'win', score: played, nextLevel: played + 1 }
        : { outcome: 'loss', score: null, nextLevel: played };
}

const padFive = list => [list[0] || 0, list[1] || 0, list[2] || 0, list[3] || 0, list[4] || 0];
const clampStrength = value => Math.min(1, Math.max(0, value));

export function createPokerDeck(rng = Math.random) {
    const deck = [];
    for (const suit of POKER_SUITS) {
        for (const rank of POKER_RANKS) deck.push({ id: `${suit.id}-${rank}`, suit: suit.id, rank });
    }
    for (let index = deck.length - 1; index > 0; index -= 1) {
        const swap = Math.floor(rng() * (index + 1));
        [deck[index], deck[swap]] = [deck[swap], deck[index]];
    }
    return deck;
}

/** Valuta esattamente cinque carte. Restituisce categoria (0–8) e spareggi. */
export function evaluatePokerHand(cards) {
    if (!Array.isArray(cards) || cards.length !== 5) return null;
    const sorted = [...cards].sort((a, b) => b.rank - a.rank);
    const values = sorted.map(card => card.rank);
    const counts = new Map();
    for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
    const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
    const flush = sorted.every(card => card.suit === sorted[0].suit);
    const unique = [...new Set(values)];
    let straightHigh = 0;
    if (unique.length === 5) {
        if (unique[0] - unique[4] === 4) straightHigh = unique[0];
        else if (unique[0] === 14 && unique[1] === 5 && unique[4] === 2) straightHigh = 5;
    }
    if (flush && straightHigh) {
        return { category: 8, ranks: padFive([straightHigh]), name: straightHigh === 14 ? 'Scala reale' : HAND_NAMES[8] };
    }
    if (groups[0][1] === 4) {
        return { category: 7, ranks: padFive([groups[0][0], groups[1][0]]), name: HAND_NAMES[7] };
    }
    if (groups[0][1] === 3 && groups[1][1] === 2) {
        return { category: 6, ranks: padFive([groups[0][0], groups[1][0]]), name: HAND_NAMES[6] };
    }
    if (flush) return { category: 5, ranks: padFive(values), name: HAND_NAMES[5] };
    if (straightHigh) return { category: 4, ranks: padFive([straightHigh]), name: HAND_NAMES[4] };
    if (groups[0][1] === 3) {
        return { category: 3, ranks: padFive([groups[0][0], ...groups.slice(1).map(group => group[0])]), name: HAND_NAMES[3] };
    }
    if (groups[0][1] === 2 && groups[1][1] === 2) {
        return { category: 2, ranks: padFive([groups[0][0], groups[1][0], groups[2][0]]), name: HAND_NAMES[2] };
    }
    if (groups[0][1] === 2) {
        return { category: 1, ranks: padFive([groups[0][0], ...groups.slice(1).map(group => group[0])]), name: HAND_NAMES[1] };
    }
    return { category: 0, ranks: padFive(values), name: HAND_NAMES[0] };
}

export function comparePokerHands(first, second) {
    if (!first || !second) return 0;
    if (first.category !== second.category) return first.category - second.category;
    for (let index = 0; index < 5; index += 1) {
        const left = first.ranks[index] || 0;
        const right = second.ranks[index] || 0;
        if (left !== right) return left - right;
    }
    return 0;
}

/** Migliore mano da cinque a sette carte. */
export function bestPokerHand(cards) {
    if (!Array.isArray(cards) || cards.length < 5) return null;
    if (cards.length === 5) return evaluatePokerHand(cards);
    let best = null;
    const hand = [];
    const walk = start => {
        if (hand.length === 5) {
            const candidate = evaluatePokerHand(hand.map(index => cards[index]));
            if (!best || comparePokerHands(candidate, best) > 0) best = candidate;
            return;
        }
        for (let index = start; index < cards.length; index += 1) {
            hand.push(index);
            walk(index + 1);
            hand.pop();
        }
    };
    walk(0);
    return best;
}

function preflopStrength(hole) {
    const high = Math.max(hole[0].rank, hole[1].rank);
    const low = Math.min(hole[0].rank, hole[1].rank);
    if (high === low) return clampStrength(0.55 + ((high - 2) / 12) * 0.34);
    let strength = 0.1 + ((high - 2) / 12) * 0.4 + ((low - 2) / 12) * 0.18;
    if (hole[0].suit === hole[1].suit) strength += 0.05;
    if (high - low <= 2) strength += 0.05;
    if (high >= 13) strength += 0.03;
    return clampStrength(strength);
}

const CATEGORY_STRENGTH = [0.14, 0.42, 0.55, 0.68, 0.78, 0.84, 0.9, 0.95, 0.99];

/** Forza della mano da 0 a 1: serve all'Oste e alla riga «la tua mano». */
export function pokerHandStrength(hole, board = []) {
    if (!Array.isArray(hole) || hole.length !== 2) return 0;
    if (!board.length) return preflopStrength(hole);
    const best = bestPokerHand([...hole, ...board]);
    if (!best) return 0;
    return clampStrength(CATEGORY_STRENGTH[best.category] + ((best.ranks[0] - 2) / 12) * 0.04);
}

export function pokerHandLabel(hole, board = []) {
    if (!Array.isArray(hole) || hole.length !== 2) return '';
    const best = bestPokerHand([...hole, ...board]);
    if (!best) return '';
    const top = best.ranks[0];
    const detail = !top ? '' : best.category === 0
        ? ` ${pokerRankLabel(top)}`
        : top <= 0 ? '' : ` di ${pokerRankLabel(top)}`;
    return `${best.name}${best.category === 8 ? '' : detail}`.trim();
}

export function pokerLegalActions(match, seat = match?.hand?.toAct) {
    const hand = match?.hand;
    if (!hand || hand.over || match.over || !Number.isInteger(seat)) return null;
    const highest = Math.max(hand.bets[0], hand.bets[1]);
    const toCall = highest - hand.bets[seat];
    const stack = match.stacks[seat];
    const maxTo = hand.bets[seat] + stack;
    const minRaise = Math.max(BIG_BLIND, hand.lastRaise || BIG_BLIND);
    const minTo = highest + minRaise;
    const potAfterCall = hand.pot + hand.bets[0] + hand.bets[1] + Math.min(toCall, stack);
    return {
        toCall: Math.max(0, Math.min(toCall, stack)),
        canCheck: toCall <= 0,
        // Contro un avversario in all-in non si rilancia: senza questo
        // controllo il pulsante resta attivo e al tocco dà errore.
        canRaise: maxTo > highest && match.stacks[1 - seat] > 0,
        minRaiseTo: Math.min(maxTo, minTo),
        potRaiseTo: Math.min(maxTo, Math.max(minTo, highest + Math.max(minRaise, potAfterCall)))
    };
}

function finishMatchIfOver(match) {
    if (match.stacks[0] <= 0 || match.stacks[1] <= 0) {
        match.over = true;
        match.winner = match.stacks[0] <= 0 ? 1 : 0;
    }
}

function showdown(match) {
    const hand = match.hand;
    const excess = Math.abs(hand.bets[0] - hand.bets[1]);
    if (excess > 0) {
        const richer = hand.bets[0] > hand.bets[1] ? 0 : 1;
        match.stacks[richer] += excess;
        hand.bets[richer] -= excess;
    }
    hand.pot += hand.bets[0] + hand.bets[1];
    hand.bets = [0, 0];
    hand.acted = [true, true];
    const evaluations = [
        bestPokerHand([...hand.hole[0], ...hand.board]),
        bestPokerHand([...hand.hole[1], ...hand.board])
    ];
    hand.evaluations = evaluations;
    hand.potAwarded = hand.pot;
    hand.over = true;
    hand.showdown = true;
    hand.street = 'showdown';
    const result = comparePokerHands(evaluations[0], evaluations[1]);
    if (result === 0) {
        const half = Math.floor(hand.pot / 2);
        match.stacks[0] += half;
        match.stacks[1] += hand.pot - half;
        hand.winner = 'split';
        hand.reason = 'split';
    } else {
        hand.winner = result > 0 ? 0 : 1;
        hand.reason = 'showdown';
        match.stacks[hand.winner] += hand.pot;
    }
    hand.pot = 0;
    finishMatchIfOver(match);
}

function closeStreet(match) {
    const hand = match.hand;
    hand.pot += hand.bets[0] + hand.bets[1];
    hand.bets = [0, 0];
    hand.acted = [false, false];
    hand.lastRaise = BIG_BLIND;
    if (hand.street === 'river') { showdown(match); return; }
    const nextStreet = hand.street === 'preflop' ? 'flop' : hand.street === 'flop' ? 'turn' : 'river';
    hand.street = nextStreet;
    const count = nextStreet === 'flop' ? 3 : 1;
    for (let index = 0; index < count; index += 1) {
        if (hand.deck.length) hand.board.push(hand.deck.pop());
    }
    if (match.stacks.includes(0)) {
        while (hand.board.length < 5 && hand.deck.length) hand.board.push(hand.deck.pop());
        showdown(match);
        return;
    }
    hand.toAct = 1 - match.button;
}

export function createPokerMatch(level = 1, rng = Math.random) {
    const normalizedLevel = Math.max(1, Math.floor(Number(level)) || 1);
    const match = {
        level: normalizedLevel,
        stacks: [STARTING_STACK, STARTING_STACK],
        button: 1,
        handNumber: 0,
        over: false,
        winner: null,
        hand: null
    };
    return startPokerHand(match, rng);
}

export function startPokerHand(match, rng = Math.random) {
    if (!match) throw new Error('Nessuna partita.');
    if (match.over) throw new Error('La partita è conclusa.');
    const next = structuredClone(match);
    next.button = 1 - (Number.isInteger(next.button) ? next.button : 1);
    const deck = createPokerDeck(rng);
    const hole = [[], []];
    for (let round = 0; round < 2; round += 1) {
        for (const seat of [next.button, 1 - next.button]) hole[seat].push(deck.pop());
    }
    const blindSeat = next.button;
    const bigSeat = 1 - next.button;
    const bets = [0, 0];
    const post = (seat, amount) => {
        const pay = Math.min(amount, next.stacks[seat]);
        next.stacks[seat] -= pay;
        return pay;
    };
    bets[blindSeat] = post(blindSeat, SMALL_BLIND);
    bets[bigSeat] = post(bigSeat, BIG_BLIND);
    next.handNumber += 1;
    next.hand = {
        number: next.handNumber,
        deck,
        board: [],
        hole,
        pot: 0,
        bets,
        street: 'preflop',
        toAct: blindSeat,
        lastRaise: BIG_BLIND,
        acted: [false, false],
        over: false,
        winner: null,
        reason: null,
        showdown: false,
        evaluations: null,
        potAwarded: 0,
        lastAction: null
    };
    if (next.stacks.includes(0)) {
        next.hand.pot += bets[0] + bets[1];
        next.hand.bets = [0, 0];
        while (next.hand.board.length < 5) next.hand.board.push(deck.pop());
        showdown(next);
    }
    return next;
}

export function applyPokerAction(match, seat, action, rng = Math.random) {
    if (!match || !match.hand) throw new Error('Nessuna mano in corso.');
    if (match.over) throw new Error('La partita è conclusa.');
    const next = structuredClone(match);
    const hand = next.hand;
    if (hand.over) throw new Error('La mano è conclusa.');
    if (seat !== hand.toAct) throw new Error('Non è il tuo turno.');
    const legal = pokerLegalActions(next, seat);
    const highest = Math.max(hand.bets[0], hand.bets[1]);
    const type = action?.type;
    if (type === 'fold') {
        next.stacks[1 - seat] += hand.pot + hand.bets[0] + hand.bets[1];
        hand.potAwarded = hand.pot + hand.bets[0] + hand.bets[1];
        hand.pot = 0;
        hand.bets = [0, 0];
        hand.over = true;
        hand.winner = 1 - seat;
        hand.reason = 'fold';
        hand.lastAction = { seat, type };
        finishMatchIfOver(next);
        return next;
    }
    if (type === 'check' || type === 'call') {
        if (type === 'check' && legal.toCall > 0) throw new Error('C’è una puntata da chiamare.');
        const pay = Math.min(legal.toCall, next.stacks[seat]);
        next.stacks[seat] -= pay;
        hand.bets[seat] += pay;
        hand.acted[seat] = true;
        hand.lastAction = { seat, type: pay > 0 ? 'call' : 'check', amount: pay };
    } else if (type === 'raise') {
        if (next.stacks[1 - seat] <= 0) throw new Error('L’avversario è in all-in: non puoi rilanciare.');
        const to = Math.floor(Number(action.to));
        if (!Number.isFinite(to)) throw new Error('Puntata non valida.');
        const maxTo = hand.bets[seat] + next.stacks[seat];
        if (to <= highest) throw new Error('Il rilancio deve superare la puntata avversaria.');
        if (to > maxTo) throw new Error('Non hai abbastanza gettoni.');
        const minTo = highest + Math.max(BIG_BLIND, hand.lastRaise || BIG_BLIND);
        if (to < minTo && to < maxTo) throw new Error(`Rilancio minimo: ${minTo} gettoni.`);
        const pay = to - hand.bets[seat];
        next.stacks[seat] -= pay;
        hand.bets[seat] = to;
        hand.lastRaise = Math.max(BIG_BLIND, to - highest);
        hand.acted[seat] = true;
        hand.acted[1 - seat] = false;
        hand.lastAction = { seat, type: 'raise', amount: to };
    } else {
        throw new Error('Azione non riconosciuta.');
    }
    const bothActed = (hand.acted[0] || next.stacks[0] === 0) && (hand.acted[1] || next.stacks[1] === 0);
    if (bothActed && (hand.bets[0] === hand.bets[1] || next.stacks.includes(0))) {
        closeStreet(next);
    } else {
        hand.toAct = 1 - seat;
    }
    return next;
}

const highestOf = hand => Math.max(hand.bets[0], hand.bets[1]);

export function choosePokerAction(match, seat, skill = 0.5, rng = Math.random) {
    const legal = pokerLegalActions(match, seat);
    if (!legal) return null;
    const hand = match.hand;
    const strength = pokerHandStrength(hand.hole[seat], hand.board);
    const canRaise = legal.canRaise && match.stacks[1 - seat] > 0;
    const toCall = legal.toCall;
    const pot = hand.pot + hand.bets[0] + hand.bets[1];
    const raiseTo = share => Math.min(
        legal.potRaiseTo,
        Math.max(legal.minRaiseTo, Math.round((highestOf(hand) + Math.max(BIG_BLIND, pot * share)) / 10) * 10)
    );
    const accuracy = clampStrength(Number(skill) || 0);
    if (rng() > accuracy) {
        const pool = [toCall > 0 ? 'call' : 'check'];
        if (canRaise && rng() < 0.55) pool.push('raise');
        if (toCall > 0 && rng() < 0.45) pool.push('fold');
        const pick = pool[Math.floor(rng() * pool.length) % pool.length];
        if (pick === 'raise') return { type: 'raise', to: raiseTo(1) };
        if (pick === 'fold') return { type: 'fold' };
        return { type: toCall > 0 ? 'call' : 'check' };
    }
    const bluff = canRaise && strength < 0.34 && rng() < 0.18 + accuracy * 0.12;
    if (strength >= 0.86) {
        return canRaise ? { type: 'raise', to: raiseTo(rng() < 0.5 ? 1 : 1.6) } : { type: toCall > 0 ? 'call' : 'check' };
    }
    if (strength >= 0.66) {
        return canRaise && rng() < 0.55 ? { type: 'raise', to: raiseTo(0.9) } : { type: toCall > 0 ? 'call' : 'check' };
    }
    if (strength >= 0.45) {
        return toCall <= Math.max(BIG_BLIND, pot * 0.6) ? { type: toCall > 0 ? 'call' : 'check' } : { type: 'fold' };
    }
    if (bluff) return { type: 'raise', to: raiseTo(1) };
    if (toCall === 0) return { type: 'check' };
    if (toCall <= BIG_BLIND && strength >= 0.3) return { type: 'call' };
    return { type: 'fold' };
}
