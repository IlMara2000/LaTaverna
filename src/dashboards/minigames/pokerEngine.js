/**
 * Motore del Poker: Texas Hold'em a più posti.
 *
 * Il tavolo normale ha cinque posti: tu e quattro avversari con un carattere
 * diverso (uno prudente, una aggressiva, un bluffatore, uno calmo). Il motore
 * è però generico: regge da due a sei posti, e la modalità online usa un posto
 * per ogni persona collegata (fino a cinque).
 *
 * Il motore è puro: `applyPokerAction` restituisce una nuova partita e non
 * tocca il DOM. Il livello di difficoltà non vive qui: il tavolo passa la
 * precisione dei bot (0–1) a `choosePokerAction`, così la scala dei livelli
 * resta quella condivisa degli altri giochi.
 *
 * Le puntate seguono le regole vere: si chiude il giro quando tutti i posti
 * che hanno ancora gettoni hanno parlato e pareggiato la puntata più alta. Se
 * uno va in all-in con meno gettoni, il piatto si divide in piatti laterali e
 * ognuno può vincere solo la parte che ha coperto.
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
export const POKER_SEATS = 5;

/** I quattro bot del tavolo, in ordine di posto (1, 2, 3, 4). */
export const POKER_BOTS = [
    { name: 'L’OSTE', tightness: 0.55, aggression: 0.5, bluff: 0.15, style: 'prudente' },
    { name: 'LA SORA', tightness: 0.38, aggression: 0.68, bluff: 0.3, style: 'aggressiva' },
    { name: 'IL BARO', tightness: 0.62, aggression: 0.42, bluff: 0.42, style: 'bluffa spesso' },
    { name: 'IL CONTE', tightness: 0.3, aggression: 0.55, bluff: 0.2, style: 'calmo' }
];

export const pokerSeatName = seat => {
    const index = Math.floor(Number(seat));
    if (!Number.isFinite(index) || index <= 0) return 'TU';
    return POKER_BOTS[(index - 1) % POKER_BOTS.length].name;
};

export const POKER_SKILL_START = 0.35;
export const POKER_SKILL_TOP = 0.95;
export const POKER_SKILL_LEVELS = 10;
export const POKER_SKILL_STEP = (POKER_SKILL_TOP - POKER_SKILL_START) / POKER_SKILL_LEVELS;

/**
 * Precisione dei bot al livello dato: livello 1 = 0.35, livello 11 = 0.95,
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
const zeroes = count => Array.from({ length: count }, () => 0);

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

/** Forza della mano da 0 a 1: serve ai bot e alla riga «la tua mano». */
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

/** I posti ancora nella mano (non ritirati). */
export const pokerContenders = match => {
    const hand = match?.hand;
    if (!hand) return [];
    return match.stacks.map((_, seat) => seat).filter(seat => !hand.folded?.[seat]);
};

/** I posti che possono ancora puntare: nella mano e con gettoni. */
export const pokerActingSeats = match => {
    const hand = match?.hand;
    if (!hand) return [];
    return match.stacks
        .map((stack, seat) => (stack > 0 && !hand.folded?.[seat] ? seat : -1))
        .filter(seat => seat >= 0);
};

/** Gettoni nel piatto, comprese le puntate del giro in corso. */
export const pokerPotTotal = hand => hand ? hand.pot + hand.bets.reduce((sum, bet) => sum + bet, 0) : 0;

/** Il primo posto dopo `from` che può ancora puntare (o `from` se nessuno). */
function firstActingAfter(match, from) {
    const seats = match.stacks.length;
    for (let step = 1; step <= seats; step += 1) {
        const seat = (from + step) % seats;
        if (!match.hand.folded[seat] && match.stacks[seat] > 0) return seat;
    }
    return from;
}

export function pokerLegalActions(match, seat = match?.hand?.toAct) {
    const hand = match?.hand;
    if (!hand || hand.over || match.over || !Number.isInteger(seat)) return null;
    if (hand.folded?.[seat]) return null;
    const contenders = pokerContenders(match);
    const highest = Math.max(...contenders.map(index => hand.bets[index]));
    const toCall = highest - hand.bets[seat];
    const stack = match.stacks[seat];
    const maxTo = hand.bets[seat] + stack;
    const minRaise = Math.max(BIG_BLIND, hand.lastRaise || BIG_BLIND);
    const minTo = highest + minRaise;
    const potAfterCall = pokerPotTotal(hand) + Math.min(toCall, stack);
    // Serve almeno un altro posto con gettoni: contro soli all-in non si rilancia.
    const rivalsWithChips = contenders.some(index => index !== seat && match.stacks[index] > 0);
    return {
        toCall: Math.max(0, Math.min(toCall, stack)),
        canCheck: toCall <= 0,
        canRaise: maxTo > highest && rivalsWithChips,
        minRaiseTo: Math.min(maxTo, minTo),
        potRaiseTo: Math.min(maxTo, Math.max(minTo, highest + Math.max(minRaise, potAfterCall)))
    };
}

function finishMatchIfOver(match) {
    const standing = match.stacks.map((stack, seat) => (stack > 0 ? seat : -1)).filter(seat => seat >= 0);
    if (standing.length <= 1) {
        match.over = true;
        match.winner = standing.length ? standing[0] : null;
    }
}

/**
 * Divide le puntate in piatti laterali. Ogni livello di puntata crea un piatto
 * con i posti che hanno messo almeno quella cifra: chi è andato in all-in con
 * meno può vincere solo i piatti che ha coperto.
 */
export function pokerSidePots(contributions, folded = []) {
    const levels = [...new Set(contributions.filter(amount => amount > 0))].sort((a, b) => a - b);
    const pots = [];
    let previous = 0;
    for (const level of levels) {
        const slice = level - previous;
        previous = level;
        const contributors = contributions
            .map((amount, seat) => (amount >= level ? seat : -1))
            .filter(seat => seat >= 0);
        pots.push({ amount: slice * contributors.length, seats: contributors.filter(seat => !folded[seat]) });
    }
    return pots;
}

/** Chiude la mano: il posto ancora nella mano prende tutto. */
function awardLeftTo(match, seat) {
    const hand = match.hand;
    const total = pokerPotTotal(hand);
    match.stacks[seat] += total;
    hand.pot = 0;
    hand.bets = zeroes(match.stacks.length);
    hand.potAwarded = total;
    hand.awards = [{ seat, amount: total }];
    hand.over = true;
    hand.showdown = false;
    hand.winner = seat;
    hand.evaluations = null;
    hand.reason = 'fold';
    finishMatchIfOver(match);
}

/** Divide il piatto in piatti laterali e assegna ognuno alla mano migliore. */
function showdown(match) {
    const hand = match.hand;
    const seats = match.stacks.length;
    hand.pot += hand.bets.reduce((sum, bet) => sum + bet, 0);
    hand.bets = zeroes(seats);
    hand.acted = Array.from({ length: seats }, () => true);
    const contributions = hand.paid.slice();
    hand.evaluations = hand.hole.map((hole, seat) => (
        hand.folded[seat] || hole.length !== 2 ? null : bestPokerHand([...hole, ...hand.board])
    ));
    const awardPot = (potPart, contenders) => {
        let bestSeat = contenders[0];
        for (const seat of contenders) {
            if (comparePokerHands(hand.evaluations[seat], hand.evaluations[bestSeat]) > 0) bestSeat = seat;
        }
        const winners = contenders.filter(seat => comparePokerHands(hand.evaluations[seat], hand.evaluations[bestSeat]) === 0);
        const share = Math.floor(potPart / winners.length);
        // Le fiches dispari vanno al primo posto a sinistra del bottone.
        let rest = potPart - share * winners.length;
        const ordered = [...winners].sort((a, b) => ((a - match.button + seats) % seats) - ((b - match.button + seats) % seats));
        for (const seat of winners) awards.set(seat, (awards.get(seat) || 0) + share);
        for (const seat of ordered) {
            if (!rest) break;
            awards.set(seat, (awards.get(seat) || 0) + 1);
            rest -= 1;
        }
    };
    // I soldi dei ritirati restano nei piatti: una parte senza più nessuno che
    // la possa vincere scivola al piatto dopo (alla fine la prende la mano
    // migliore).
    const awards = new Map();
    let carried = 0;
    for (const pot of pokerSidePots(contributions, hand.folded)) {
        const potPart = pot.amount + carried;
        carried = 0;
        if (!pot.seats.length) { carried = potPart; continue; }
        awardPot(potPart, pot.seats);
    }
    if (carried > 0) {
        const contenders = pokerContenders(match);
        if (contenders.length) awardPot(carried, contenders);
        else carried = 0;
    }
    const total = hand.pot;
    for (const [seat, amount] of awards) match.stacks[seat] += amount;
    hand.pot = 0;
    hand.awards = [...awards.entries()].map(([seat, amount]) => ({ seat, amount }));
    hand.potAwarded = total;
    hand.over = true;
    hand.showdown = true;
    hand.street = 'showdown';
    const winners = [...awards.keys()];
    hand.winner = winners.length === 1 ? winners[0] : 'split';
    hand.reason = winners.length === 1 ? 'showdown' : 'split';
    hand.winners = winners;
    finishMatchIfOver(match);
}

/** Scopre le carte che mancano e va allo showdown (tutti in all-in). */
function runOutAndShowdown(match) {
    const hand = match.hand;
    while (hand.board.length < 5 && hand.deck.length) hand.board.push(hand.deck.pop());
    showdown(match);
}

function closeStreet(match) {
    const hand = match.hand;
    const seats = match.stacks.length;
    hand.pot += hand.bets.reduce((sum, bet) => sum + bet, 0);
    hand.bets = zeroes(seats);
    hand.acted = Array.from({ length: seats }, (_, seat) => hand.folded[seat]);
    hand.lastRaise = BIG_BLIND;
    if (hand.street === 'river') { showdown(match); return; }
    const nextStreet = hand.street === 'preflop' ? 'flop' : hand.street === 'flop' ? 'turn' : 'river';
    hand.street = nextStreet;
    const count = nextStreet === 'flop' ? 3 : 1;
    for (let index = 0; index < count && hand.deck.length; index += 1) {
        hand.board.push(hand.deck.pop());
    }
    // Con un solo posto che può puntare non c'è più niente da decidere.
    if (pokerActingSeats(match).length < 2) { runOutAndShowdown(match); return; }
    hand.toAct = firstActingAfter(match, match.button);
}

export function createPokerMatch(level = 1, rng = Math.random, seats = POKER_SEATS) {
    const normalizedLevel = Math.max(1, Math.floor(Number(level)) || 1);
    const seatCount = Math.max(2, Math.min(6, Math.floor(Number(seats)) || POKER_SEATS));
    const match = {
        level: normalizedLevel,
        seats: seatCount,
        stacks: Array.from({ length: seatCount }, () => STARTING_STACK),
        button: seatCount - 1,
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
    const seats = next.stacks.length;
    const seated = next.stacks.map((stack, seat) => (stack > 0 ? seat : -1)).filter(seat => seat >= 0);
    if (seated.length < 2) {
        next.over = true;
        next.winner = seated[0] ?? null;
        return next;
    }
    // Il bottone passa al primo posto che ha ancora gettoni: chi è fuori non
    // può né pagare i bui né giocare.
    let button = Number.isInteger(next.button) ? next.button : seats - 1;
    for (let step = 0; step < seats; step += 1) {
        button = (button + 1) % seats;
        if (next.stacks[button] > 0) break;
    }
    next.button = button;

    const deck = createPokerDeck(rng);
    const hole = Array.from({ length: seats }, () => []);
    for (let round = 0; round < 2; round += 1) {
        for (let step = 1; step <= seats; step += 1) {
            const seat = (next.button + step) % seats;
            if (next.stacks[seat] > 0) hole[seat].push(deck.pop());
        }
    }

    const nextSeatedAfter = from => {
        for (let step = 1; step <= seats; step += 1) {
            const seat = (from + step) % seats;
            if (next.stacks[seat] > 0) return seat;
        }
        return from;
    };
    const headsUp = seated.length === 2;
    const smallSeat = headsUp ? next.button : nextSeatedAfter(next.button);
    const bigSeat = nextSeatedAfter(smallSeat);
    const bets = zeroes(seats);
    const paid = zeroes(seats);
    const post = (seat, amount) => {
        const pay = Math.min(amount, next.stacks[seat]);
        next.stacks[seat] -= pay;
        paid[seat] += pay;
        return pay;
    };
    bets[smallSeat] = post(smallSeat, SMALL_BLIND);
    bets[bigSeat] = post(bigSeat, BIG_BLIND);

    next.handNumber += 1;
    next.hand = {
        number: next.handNumber,
        deck,
        board: [],
        hole,
        pot: 0,
        bets,
        paid,
        folded: Array.from({ length: seats }, (_, seat) => next.stacks[seat] <= 0),
        acted: Array.from({ length: seats }, (_, seat) => next.stacks[seat] <= 0),
        street: 'preflop',
        toAct: headsUp ? smallSeat : nextSeatedAfter(bigSeat),
        lastRaise: BIG_BLIND,
        over: false,
        winner: null,
        reason: null,
        showdown: false,
        evaluations: null,
        awards: [],
        potAwarded: 0,
        lastAction: null
    };
    // Se ai bui restano tutti in all-in, si scoprono le carte subito.
    if (pokerActingSeats(next).length < 2) runOutAndShowdown(next);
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
    const contenders = pokerContenders(next);
    const highest = Math.max(...contenders.map(index => hand.bets[index]));
    const type = action?.type;

    if (type === 'fold') {
        hand.folded[seat] = true;
        hand.lastAction = { seat, type: 'fold' };
        const remaining = pokerContenders(next);
        if (remaining.length === 1) {
            awardLeftTo(next, remaining[0]);
            return next;
        }
        // Se gli altri sono tutti in all-in, non c'è più nessuno che può
        // parlare: si scoprono le carte.
        if (pokerActingSeats(next).length < 2) {
            runOutAndShowdown(next);
            return next;
        }
        hand.toAct = firstActingAfter(next, seat);
        return next;
    }

    if (type === 'check' || type === 'call') {
        if (type === 'check' && legal.toCall > 0) throw new Error('C’è una puntata da chiamare.');
        const pay = Math.min(legal.toCall, next.stacks[seat]);
        next.stacks[seat] -= pay;
        hand.bets[seat] += pay;
        hand.paid[seat] += pay;
        hand.acted[seat] = true;
        hand.lastAction = { seat, type: pay > 0 ? 'call' : 'check', amount: pay };
    } else if (type === 'raise') {
        if (!legal.canRaise) throw new Error('Non puoi rilanciare: nessun avversario con gettoni.');
        const to = Math.floor(Number(action.to));
        if (!Number.isFinite(to)) throw new Error('Puntata non valida.');
        const maxTo = hand.bets[seat] + next.stacks[seat];
        if (to <= highest) throw new Error('Il rilancio deve superare la puntata più alta.');
        if (to > maxTo) throw new Error('Non hai abbastanza gettoni.');
        const minTo = highest + Math.max(BIG_BLIND, hand.lastRaise || BIG_BLIND);
        if (to < minTo && to < maxTo) throw new Error(`Rilancio minimo: ${minTo} gettoni.`);
        const pay = to - hand.bets[seat];
        next.stacks[seat] -= pay;
        hand.bets[seat] = to;
        hand.paid[seat] += pay;
        hand.lastRaise = Math.max(BIG_BLIND, to - highest);
        hand.acted = hand.acted.map((acted, index) => (index === seat ? true : acted));
        for (const index of pokerActingSeats(next)) {
            if (index !== seat) hand.acted[index] = false;
        }
        hand.lastAction = { seat, type: 'raise', amount: to };
    } else {
        throw new Error('Azione non riconosciuta.');
    }

    const acting = pokerActingSeats(next);
    const highestNow = Math.max(...pokerContenders(next).map(index => hand.bets[index]));
    const allMatched = acting.length === 0
        || acting.every(index => hand.acted[index] && hand.bets[index] === highestNow);
    if (allMatched) closeStreet(next);
    else hand.toAct = firstActingAfter(next, seat);
    return next;
}

const highestOf = hand => Math.max(...hand.bets);

export function choosePokerAction(match, seat, skill = 0.5, rng = Math.random) {
    const legal = pokerLegalActions(match, seat);
    if (!legal) return null;
    const hand = match.hand;
    const rivals = pokerContenders(match).filter(index => index !== seat);
    // La stessa mano vale meno contro più avversari.
    const strength = clampStrength(pokerHandStrength(hand.hole[seat], hand.board) - 0.05 * Math.max(0, rivals.length - 1));
    const profile = POKER_BOTS[(Math.max(1, seat) - 1) % POKER_BOTS.length];
    const accuracy = clampStrength(Number(skill) || 0);
    const pot = pokerPotTotal(hand);
    const raiseTo = share => Math.min(
        legal.potRaiseTo,
        Math.max(legal.minRaiseTo, Math.round((highestOf(hand) + Math.max(BIG_BLIND, pot * share)) / 10) * 10)
    );
    const call = () => ({ type: legal.toCall > 0 ? 'call' : 'check' });

    // Errore di lettura: tanto più probabile quanto più bassa è la precisione.
    if (rng() > accuracy) {
        const pool = [legal.toCall > 0 ? 'call' : 'check'];
        if (legal.canRaise && rng() < 0.4 + profile.aggression * 0.25) pool.push('raise');
        if (legal.toCall > 0 && rng() < 0.5) pool.push('fold');
        const pick = pool[Math.floor(rng() * pool.length) % pool.length];
        if (pick === 'raise') return { type: 'raise', to: raiseTo(1) };
        if (pick === 'fold') return { type: 'fold' };
        return call();
    }

    if (strength >= 0.86) {
        return legal.canRaise ? { type: 'raise', to: raiseTo(rng() < 0.5 ? 1 : 1.6) } : call();
    }
    if (strength >= 0.66) {
        return legal.canRaise && rng() < 0.35 + profile.aggression * 0.35
            ? { type: 'raise', to: raiseTo(0.9) }
            : call();
    }
    const callCap = Math.max(BIG_BLIND, pot * (0.45 + profile.tightness * 0.45));
    if (strength >= 0.45 + profile.tightness * 0.08) {
        return legal.toCall <= callCap ? call() : { type: 'fold' };
    }
    // Bluff: più frequente nel Baro, quasi assente nell'Oste.
    if (legal.canRaise && rng() < profile.bluff * (0.3 + accuracy * 0.7)) {
        return { type: 'raise', to: raiseTo(1) };
    }
    if (legal.toCall === 0) return call();
    if (legal.toCall <= BIG_BLIND && strength >= 0.3) return call();
    return { type: 'fold' };
}
