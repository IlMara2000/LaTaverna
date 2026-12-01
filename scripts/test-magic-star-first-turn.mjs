#!/usr/bin/env node
/**
 * Test mirato: al primo turno non si pesca, ma un innesco di mantenimento può
 * cambiare mano/cimitero/campo. Le statistiche «*» devono ricalcolarsi prima
 * che il turno continui (beginTurn → settle, anche senza pesca).
 *
 * Uso: node scripts/test-magic-star-first-turn.mjs
 */
import { beginTurn } from '../src/dashboards/magicMatchEngine.js';

const mkCard = (uid, name, typeLine, oracleText, power, toughness) => ({
    uid, instanceId: uid, id: uid, name, typeLine, oracleText, power, toughness,
    counters: { plusOne: 0 }, turnBoost: { power: 0, toughness: 0 },
    anthemBoost: { power: 0, toughness: 0 }, damageMarked: 0, tapped: false,
    summoningSick: false, enteredThisTurn: false
});

// Innesco di mantenimento: pesca una carta.
const watcher = mkCard('w', 'Watcher', 'Creature — Spirit',
    'At the beginning of your upkeep, draw a card.', '0', '1');
// Creatura «*» che conta le carte in mano.
const star = mkCard('s', 'Star', 'Creature — Spirit',
    "Star's power and toughness are each equal to the number of cards in your hand.", '*', '*');

const libraryCard = mkCard('l1', 'Lib Card', 'Creature — Elf', '', '0', '2');

const state = {
    version: 3, revision: 0,
    players: ['io', 'bot'],
    playerNames: { io: 'Io', bot: 'Bot' },
    playersData: {
        io: {
            life: 40, hand: [], battlefield: [watcher, star], graveyard: [],
            library: [libraryCard], manaPool: {}, colorIdentity: [], landsPlayed: 0,
            mulligans: 0, cardsToBottom: 0, keptHand: true, mulliganBottom: [],
            eliminated: false, commanderDamage: {}, commanderCasts: {}
        },
        bot: { life: 40, hand: [], battlefield: [], graveyard: [], library: [],
            manaPool: {}, colorIdentity: [], landsPlayed: 0, mulligans: 0,
            cardsToBottom: 0, keptHand: true, mulliganBottom: [], eliminated: false,
            commanderDamage: {}, commanderCasts: {} }
    },
    startingPlayer: 'io', activePlayer: 'io', turn: 1, phase: 'main1', combat: null,
    mulliganActive: false, winner: null, pendingDiscard: false, log: []
};

beginTurn(state, 'io');

const io = state.playersData.io;
const starAfter = io.battlefield.find(c => c.name === 'Star');
console.log('mano dopo upkeep:', io.hand.length);
console.log('star dynamicStats:', JSON.stringify(starAfter?.dynamicStats));

let ok = true;
if (io.hand.length !== 1) { console.error('FAIL: l\'innesco non ha pescato'); ok = false; }
if (starAfter?.dynamicStats?.power !== 1 || starAfter?.dynamicStats?.toughness !== 1) {
    console.error('FAIL: la statistica «*» non si è ricalcolata (atteso 1/1)'); ok = false;
}
if (state.winner) { console.error('FAIL: vincitore inatteso'); ok = false; }
if (ok) console.log('PASS');
process.exitCode = ok ? 0 : 1;
