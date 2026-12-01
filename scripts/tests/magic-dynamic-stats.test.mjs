// Forza e costituzione «*»: devono venire dall'abilità della carta (CR 208.2),
// non essere zero. Se l'abilità non è riconosciuta, la creatura non è 0/0.

import test from 'node:test';
import assert from 'node:assert/strict';
import { recomputeStatics } from '../../src/dashboards/magicEffects.js';
import { powerOf, toughnessOf } from '../../src/dashboards/magicMatchEngine.js';
import { applyStateBasedActions } from '../../src/dashboards/magic/engine/sba.js';
import { statValue } from '../../src/dashboards/magic/printedStats.js';

const carta = (extra = {}) => ({
    uid: extra.uid || extra.name, instanceId: extra.uid || extra.name, id: extra.uid || extra.name,
    name: 'Carta', typeLine: 'Creature — Human', oracleText: '', power: '2', toughness: '2',
    manaCost: '{1}{G}', keywords: [], tapped: false, summoningSick: false,
    damageMarked: 0, counters: { plusOne: 0 }, turnBoost: { power: 0, toughness: 0 }, ...extra
});

const mano = quante => Array.from({ length: quante }, (_, index) => carta({ uid: `mano-${index}`, typeLine: 'Land' }));
const cimitero = (quante, typeLine = 'Creature — Elf') => Array.from({ length: quante }, (_, index) => carta({ uid: `cim-${typeLine}-${index}`, typeLine }));

const partita = ({ manoIniziale = [], campo = [], cimiteri = [[], []] } = {}) => ({
    players: ['a', 'b'],
    playersData: {
        a: { life: 40, hand: manoIniziale, battlefield: campo, graveyard: cimiteri[0], commandZone: [], library: [], manaPool: {} },
        b: { life: 40, hand: [], battlefield: [], graveyard: cimiteri[1], commandZone: [], library: [], manaPool: {} }
    },
    log: []
});

test('Maro: «*/*» pari al numero di carte nella mano', () => {
    const maro = carta({
        name: 'Maro', power: '*', toughness: '*',
        oracleText: "Maro's power and toughness are each equal to the number of cards in your hand."
    });
    const state = partita({ manoIniziale: mano(5), campo: [maro] });
    recomputeStatics(state);
    assert.equal(powerOf(maro), 5);
    assert.equal(toughnessOf(maro), 5);
    assert.equal(statValue(maro, 'toughness'), 5);
});

test('Maro con la mano vuota è davvero 0/0 e muore', () => {
    const maro = carta({
        name: 'Maro', power: '*', toughness: '*',
        oracleText: "Maro's power and toughness are each equal to the number of cards in your hand."
    });
    const state = partita({ campo: [maro] });
    recomputeStatics(state);
    assert.equal(toughnessOf(maro), 0);
    const dopo = applyStateBasedActions(state);
    assert.equal(dopo.playersData.a.battlefield.length, 0);
});

test('Lord of Extinction: «*/*» pari alle carte in tutti i cimiteri', () => {
    const lord = carta({
        name: 'Lord of Extinction', power: '*', toughness: '*',
        oracleText: "Lord of Extinction's power and toughness are each equal to the number of cards in all graveyards."
    });
    const state = partita({ campo: [lord], cimiteri: [cimitero(4), cimitero(5)] });
    recomputeStatics(state);
    assert.equal(powerOf(lord), 9);
    assert.equal(toughnessOf(lord), 9);
});

test('Tarmogoyf: «*/1+*» conta i tipi nei cimiteri, la costituzione aggiunge 1 stampato', () => {
    const goyf = carta({
        name: 'Tarmogoyf', power: '*', toughness: '1+*',
        oracleText: "Tarmogoyf's power is equal to the number of card types among cards in all graveyards and its toughness is equal to that number plus 1."
    });
    const state = partita({
        campo: [goyf],
        cimiteri: [[carta({ uid: 'g1', typeLine: 'Creature — Elf' })], [
            carta({ uid: 'g2', typeLine: 'Instant' }),
            carta({ uid: 'g3', typeLine: 'Sorcery' }),
            carta({ uid: 'g4', typeLine: 'Creature — Goblin' })
        ]]
    });
    recomputeStatics(state);
    // Tre tipi (creatura, istantaneo, stregoneria): 3/3 più l'1 stampato = 3/4.
    assert.equal(powerOf(goyf), 3);
    assert.equal(toughnessOf(goyf), 4);
});

test('Dungrove Elder: «*/*» pari alle Foreste che controlli, e si aggiorna', () => {
    const foresta = uid => carta({ uid, name: 'Foresta', typeLine: 'Basic Land — Forest', power: '', toughness: '' });
    const elder = carta({
        name: 'Dungrove Elder', power: '*', toughness: '*', typeLine: 'Creature — Treefolk',
        oracleText: "Dungrove Elder's power and toughness are each equal to the number of Forests you control."
    });
    const state = partita({ campo: [foresta('f1'), foresta('f2'), elder] });
    recomputeStatics(state);
    assert.equal(powerOf(elder), 2);
    state.playersData.a.battlefield.push(foresta('f3'));
    recomputeStatics(state);
    assert.equal(powerOf(elder), 3);
    assert.equal(toughnessOf(elder), 3);
});

test('Jagged-Scar Archers: «*/*» pari agli Elfi che controlli (sottotipo al plurale)', () => {
    const elfo = uid => carta({ uid, name: 'Elfo', typeLine: 'Creature — Elf Druid' });
    const guerriero = carta({ uid: 'guerriero', name: 'Guerriero', typeLine: 'Creature — Human Warrior' });
    const arcieri = carta({
        name: 'Jagged-Scar Archers', power: '*', toughness: '*', typeLine: 'Creature — Elf Archer',
        oracleText: "Jagged-Scar Archers's power and toughness are each equal to the number of Elves you control."
    });
    // Due Elfi oltre agli arcieri (che sono Elfi anche loro): il guerriero non conta.
    const state = partita({ campo: [elfo('e1'), elfo('e2'), guerriero, arcieri] });
    recomputeStatics(state);
    assert.equal(powerOf(arcieri), 3);
    assert.equal(toughnessOf(arcieri), 3);
    // …e si aggiorna quando un Elfo lascia il campo.
    state.playersData.a.battlefield = state.playersData.a.battlefield.filter(card => card.uid !== 'e2');
    recomputeStatics(state);
    assert.equal(powerOf(arcieri), 2);
});

test('un\'abilità non riconosciuta non rende la creatura 0/0 né immortale', () => {
    const mistero = carta({
        name: 'Mistero', power: '*', toughness: '*',
        oracleText: "Mistero's power is equal to the greatest power among creatures you control."
    });
    const state = partita({ campo: [mistero] });
    recomputeStatics(state);
    // Forza 0 (non inventata), costituzione almeno 1: la carta resta in campo.
    assert.equal(powerOf(mistero), 0);
    assert.equal(toughnessOf(mistero), 1);
    const dopo = applyStateBasedActions(state);
    assert.equal(dopo.playersData.a.battlefield.length, 1);
    // …e non è immortale: un danno la uccide.
    const ferito = structuredClone(dopo);
    ferito.playersData.a.battlefield[0].damageMarked = 1;
    assert.equal(applyStateBasedActions(ferito).playersData.a.battlefield.length, 0);
});

test('le carte con statistiche fisse non vengono toccate', () => {
    const fissa = carta({ name: 'Elfo', power: '2', toughness: '3' });
    const state = partita({ campo: [fissa] });
    recomputeStatics(state);
    assert.equal(powerOf(fissa), 2);
    assert.equal(toughnessOf(fissa), 3);
    assert.equal(fissa.dynamicStats, null);
});
