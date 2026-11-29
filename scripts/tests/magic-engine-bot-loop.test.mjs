import test from 'node:test';
import assert from 'node:assert/strict';
import { createEngineMatch } from '../../src/dashboards/magic/engine/turn.js';
import { applyAction, legalActions } from '../../src/dashboards/magic/engine/actions.js';
import { createRng } from '../../src/dashboards/magic/engine/random.js';
import { stateSignature } from '../../src/dashboards/magic/engine/stateSignature.js';

// Lo stallo del bot non è uno stato del motore.
//
// L'interfaccia fa avanzare il bot con auto-pass e un passo per volta
// (`magicPlay.js`): se lo stato restasse fermo su una priorità che torna
// indietro, la catena girerebbe a vuoto. Questa prova cammina partite intere
// con quelle stesse regole e verifica che lo stato **cambi sempre**: nessuna
// firma ripetuta, nessuna mossa del bot rifiutata dal motore. Se un giorno
// succede, il bot non si sta solo fermando: c'è uno stato nuovo da capire.

const island = {
    id: 'test-land-0001', name: 'Island', typeLine: 'Basic Land — Island', manaCost: '',
    oracleText: '{T}: Add {U}.', power: '', toughness: '', keywords: [], colors: [], colorIdentity: ['U'], cmc: 0, image: ''
};
const beast = {
    id: 'test-cre-0001', name: 'Beast', typeLine: 'Creature — Beast', manaCost: '{1}{U}', oracleText: '',
    power: '2', toughness: '2', keywords: [], colors: ['U'], colorIdentity: ['U'], cmc: 2, image: ''
};
const ME = 'a';
const BOT = 'b';

const deck = () => [
    ...Array.from({ length: 50 }, () => ({ ...island, quantity: 1 })),
    ...Array.from({ length: 50 }, () => ({ ...beast, quantity: 1 }))
];

const isLand = card => /land/i.test(String(card?.typeLine || ''));
const isCreature = card => /creature/i.test(String(card?.typeLine || ''));
const creaturesOf = (state, id) => (state.playersData[id].battlefield || []).filter(isCreature);
const untappedLands = (state, id) => (state.playersData[id].battlefield || []).filter(card => isLand(card) && !card.tapped);
const attempt = work => { try { return { ok: true, state: work() }; } catch (error) { return { ok: false, error: error.message }; } };

/** La scelta del bot: scarta le carte peggiori, per il resto prende le opzioni. */
const botSelection = (state, choice) => {
    if (choice.kind !== 'discard') return choice.options.map(option => option.id);
    return [...(state.playersData[BOT].hand || [])]
        .sort((a, b) => (isLand(b) ? 1 : 0) - (isLand(a) ? 1 : 0) || (Number(a.cmc) || 0) - (Number(b.cmc) || 0))
        .slice(0, choice.max)
        .map(card => card.uid);
};

/** Un passo del bot, con le stesse priorità del tavolo: una mossa per volta. */
const botStep = state => {
    const mine = state.activePlayer === BOT;
    if ((state.stack || []).length) return state; // il bot non ha istantanei da giocare
    if (!mine) return applyAction(state, { type: 'passPriority', playerId: BOT });

    if (state.step === 'main1' || state.step === 'main2') {
        const hand = state.playersData[BOT].hand || [];
        const land = hand.find(isLand);
        const creature = hand.find(isCreature);
        const mana = untappedLands(state, BOT);
        if (land && (state.playersData[BOT].landsPlayed || 0) < 1) {
            return applyAction(state, { type: 'playLand', playerId: BOT, uid: land.uid });
        }
        if (creature && mana.length >= 2) {
            let next = state;
            for (const source of mana.slice(0, 2)) {
                const tapped = attempt(() => applyAction(next, { type: 'tapMana', playerId: BOT, uid: source.instanceId || source.uid }));
                if (tapped.ok) next = tapped.state;
            }
            const cast = attempt(() => applyAction(next, { type: 'castSpell', playerId: BOT, uid: creature.uid }));
            if (cast.ok) return cast.state;
        }
        return applyAction(state, { type: 'passPriority', playerId: BOT });
    }

    if (state.step === 'declareAttackers') {
        const ready = creaturesOf(state, BOT).filter(card => !card.tapped && !card.summoningSick).map(card => card.instanceId || card.uid);
        const declared = attempt(() => applyAction(state, {
            type: 'declareAttackers', playerId: BOT, uids: ready,
            defender: state.players.find(id => id !== BOT)
        }));
        if (declared.ok) return declared.state;
    }

    if (state.step === 'declareBlockers' && state.combat?.defender === BOT && !state.combat.blockersDeclared) {
        const blocked = attempt(() => applyAction(state, { type: 'declareBlockers', playerId: BOT, blockers: {} }));
        if (blocked.ok) return blocked.state;
    }

    return applyAction(state, { type: 'passPriority', playerId: BOT });
};

/** L'auto-pass del giocatore, come `autoPassIfIdle` in magicPlay.js. */
const autoPassIfIdle = (state, id) => {
    if (!state || state.winner || state.mulliganActive || state.pendingChoice) return state;
    const senzaDecisioni = (state.step === 'declareBlockers' && state.combat?.blockersDeclared) || state.step === 'endCombat';
    if (state.activePlayer === id && !senzaDecisioni) return state;
    if (state.priority?.playerId !== id) return state;
    if (state.step === 'declareBlockers' && state.combat?.defender === id && !state.combat?.blockersDeclared) {
        const attaccanti = (state.combat?.attackerIds || []).length;
        const puoBloccare = (state.playersData[id].battlefield || []).some(card => isCreature(card) && !card.tapped);
        if (attaccanti && puoBloccare) return state;
    }
    const canAct = (legalActions(state, id) || []).some(action => action
        && action.type !== 'passPriority' && action.type !== 'pass' && !action.manual && action.type !== 'declareBlockers');
    if (canAct) return state;
    const passed = attempt(() => applyAction(state, { type: 'passPriority', playerId: id }));
    return passed.ok ? passed.state : state;
};

/** Firma dello stato: la stessa regola dell'interfaccia (engine/stateSignature.js). */
const signature = state => stateSignature(state);

/**
 * Il mescolamento del motore passa da `Math.random`: qui prende un generatore
 * con seme, così la prova è la stessa a ogni giro e una regressione si vede.
 */
const withSeed = (seed, work) => {
    const original = Math.random;
    Math.random = createRng(seed);
    try { return work(); } finally { Math.random = original; }
};

/** Una partita intera: il giocatore gioca terra e creatura, il bot fa i suoi passi. */
const playGame = ({ starter, seed, maxSteps = 900 }) => withSeed(seed, () => {
    let state = createEngineMatch({
        players: [
            { id: ME, name: 'Tu', cards: deck() },
            { id: BOT, name: 'Bot', cards: deck() }
        ],
        startingPlayer: starter
    });
    state = applyAction(state, { type: 'mulligan', playerId: ME, choice: 'keep' });
    state = applyAction(state, { type: 'mulligan', playerId: BOT, choice: 'keep' });

    let lastSignature = '';
    let repeats = 0;
    for (let step = 0; step < maxSteps; step += 1) {
        if (state.winner) return { winner: state.winner, steps: step, stalled: false };
        if (state.pendingChoice?.playerId === ME) {
            const choice = state.pendingChoice;
            state = applyAction(state, { type: 'choose', playerId: ME, selection: (choice.options || []).slice(0, choice.max).map(option => option.id) });
            continue;
        }
        if (state.step === 'main1' && state.priority?.playerId === ME) {
            const hand = state.playersData[ME].hand || [];
            const land = hand.find(isLand);
            const creature = hand.find(isCreature);
            const mana = untappedLands(state, ME);
            if (land && (state.playersData[ME].landsPlayed || 0) < 1) {
                state = applyAction(state, { type: 'playLand', playerId: ME, uid: land.uid });
            } else if (creature && mana.length >= 2) {
                for (const source of mana.slice(0, 2)) {
                    const tapped = attempt(() => applyAction(state, { type: 'tapMana', playerId: ME, uid: source.instanceId || source.uid }));
                    if (tapped.ok) state = tapped.state;
                }
                const cast = attempt(() => applyAction(state, { type: 'castSpell', playerId: ME, uid: creature.uid }));
                state = cast.ok ? cast.state : applyAction(state, { type: 'passPriority', playerId: ME });
            } else {
                state = applyAction(state, { type: 'passPriority', playerId: ME });
            }
            continue;
        }
        if (state.step === 'declareAttackers' && state.priority?.playerId === ME) {
            const ready = creaturesOf(state, ME).filter(card => !card.tapped && !card.summoningSick).map(card => card.instanceId || card.uid);
            const declared = ready.length
                ? attempt(() => applyAction(state, { type: 'declareAttackers', playerId: ME, uids: ready, defender: BOT }))
                : { ok: false };
            state = declared.ok ? declared.state : applyAction(state, { type: 'passPriority', playerId: ME });
            continue;
        }
        if (state.priority?.playerId === ME) {
            state = applyAction(state, { type: 'passPriority', playerId: ME });
            continue;
        }

        // un passo del bot, come botMove: scelta, mossa, auto-pass del giocatore
        if (state.pendingChoice?.playerId === BOT) {
            const resolved = attempt(() => applyAction(state, { type: 'choose', playerId: BOT, selection: botSelection(state, state.pendingChoice) }));
            if (!resolved.ok) return { winner: null, steps: step, stalled: true, reason: `scelta del bot rifiutata: ${resolved.error}`, signature: signature(state) };
            state = resolved.state;
        } else if (state.priority?.playerId === BOT) {
            const moved = attempt(() => botStep(state));
            if (!moved.ok) return { winner: null, steps: step, stalled: true, reason: `mossa del bot rifiutata: ${moved.error}`, signature: signature(state) };
            state = moved.state;
        }
        state = autoPassIfIdle(state, ME);

        const current = signature(state);
        if (current === lastSignature) {
            repeats += 1;
            if (repeats >= 12) return { winner: null, steps: step, stalled: true, reason: 'firma ripetuta', signature: current };
        } else {
            repeats = 0;
            lastSignature = current;
        }
    }
    return { winner: null, steps: maxSteps, stalled: true, reason: 'passi esauriti', signature: signature(state) };
});

test('la firma vede il campo: giocare una terra muove lo stato', () => {
    // Il caso che la firma vecchia non vedeva: la priorità resta al bot, lo
    // stack non si muove, il passo è lo stesso — ma sul campo è arrivata una terra.
    const state = withSeed(4242, () => {
        let current = createEngineMatch({
            players: [
                { id: ME, name: 'Tu', cards: deck() },
                { id: BOT, name: 'Bot', cards: Array.from({ length: 60 }, () => ({ ...island, quantity: 1 })) }
            ],
            startingPlayer: BOT
        });
        current = applyAction(current, { type: 'mulligan', playerId: ME, choice: 'keep' });
        current = applyAction(current, { type: 'mulligan', playerId: BOT, choice: 'keep' });
        for (let guard = 0; guard < 20 && !(current.step === 'main1' && current.priority?.playerId === BOT); guard += 1) {
            current = applyAction(current, { type: 'passPriority', playerId: current.priority?.playerId || current.activePlayer });
        }
        return current;
    });

    assert.equal(state.step, 'main1', 'siamo al passo principale');
    assert.equal(state.priority?.playerId, BOT, 'la priorità è del bot');
    const land = (state.playersData[BOT].hand || []).find(card => /land/i.test(String(card.typeLine)));
    assert.ok(land, 'il bot ha una terra in mano');

    const after = applyAction(state, { type: 'playLand', playerId: BOT, uid: land.uid });
    assert.equal(after.step, state.step, 'il passo non cambia');
    assert.equal(after.priority?.playerId, state.priority?.playerId, 'la priorità non cambia');
    assert.deepEqual(after.priority?.passed || [], state.priority?.passed || [], 'i passaggi non cambiano');
    assert.equal((after.stack || []).length, (state.stack || []).length, 'lo stack non cambia');
    assert.notEqual(signature(after), signature(state), 'il campo è cambiato: la firma lo vede');
});

test('il tavolo del bot non ha stati che si ripetono: le partite arrivano in fondo', () => {
    const results = [
        playGame({ starter: ME, seed: 2601 }),
        playGame({ starter: BOT, seed: 2602 })
    ];
    for (const result of results) {
        assert.equal(result.stalled, false, `stallo al passo ${result.steps}: ${result.reason} (${result.signature})`);
        assert.ok(['a', 'b'].includes(result.winner), 'la partita arriva a un vincitore');
        assert.ok(result.steps > 40, 'la partita attraversa più turni, non si chiude per caso');
    }
    assert.equal(results.length, 2, 'entrambi i giocatori hanno provato a partire');
});
