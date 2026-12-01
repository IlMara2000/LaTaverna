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

const partita = ({ manoIniziale = [], manoAvversario = [], campo = [], campoAvversario = [], cimiteri = [[], []], vita = 40 } = {}) => ({
    players: ['a', 'b'],
    playersData: {
        a: { life: vita, hand: manoIniziale, battlefield: campo, graveyard: cimiteri[0], commandZone: [], library: [], manaPool: {} },
        b: { life: 40, hand: manoAvversario, battlefield: campoAvversario, graveyard: cimiteri[1], commandZone: [], library: [], manaPool: {} }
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

test('Boneyard Wurm: «*/*» pari alle carte creatura nel tuo cimitero', () => {
    const wurm = carta({
        name: 'Boneyard Wurm', power: '*', toughness: '*', typeLine: 'Creature — Wurm',
        oracleText: "Boneyard Wurm's power and toughness are each equal to the number of creature cards in your graveyard."
    });
    const state = partita({
        campo: [wurm],
        cimiteri: [[
            carta({ uid: 'b1', typeLine: 'Creature — Elf' }),
            carta({ uid: 'b2', typeLine: 'Creature — Bear' }),
            carta({ uid: 'b3', typeLine: 'Creature — Wurm' }),
            carta({ uid: 'b4', typeLine: 'Instant' })
        ], []]
    });
    recomputeStatics(state);
    // Tre creature: l'istantaneo nello stesso cimitero non conta.
    assert.equal(powerOf(wurm), 3);
    assert.equal(toughnessOf(wurm), 3);
});

test('Lhurgoyf: «*/1+*» conta le carte creatura in tutti i cimiteri, la costituzione aggiunge 1', () => {
    const lhurgoyf = carta({
        name: 'Lhurgoyf', power: '*', toughness: '1+*', typeLine: 'Creature — Lhurgoyf',
        oracleText: "Lhurgoyf's power is equal to the number of creature cards in all graveyards and its toughness is equal to that number plus 1."
    });
    const state = partita({
        campo: [lhurgoyf],
        cimiteri: [[
            carta({ uid: 'g1', typeLine: 'Creature — Elf' }),
            carta({ uid: 'g2', typeLine: 'Creature — Bear' }),
            carta({ uid: 'g3', typeLine: 'Instant' })
        ], [carta({ uid: 'g4', typeLine: 'Creature — Goblin' })]]
    });
    recomputeStatics(state);
    // Due creature nel mio cimitero, una in quello dell'avversario: 3/4.
    assert.equal(powerOf(lhurgoyf), 3);
    assert.equal(toughnessOf(lhurgoyf), 4);
});

test('Serra Avatar: «*/*» pari al totale di vita del controllore', () => {
    const avatar = carta({
        name: 'Serra Avatar', power: '*', toughness: '*', typeLine: 'Creature — Avatar',
        oracleText: "Serra Avatar's power and toughness are each equal to your life total. When Serra Avatar is put into a graveyard from anywhere, shuffle it into its owner's library."
    });
    const state = partita({ campo: [avatar], vita: 23 });
    recomputeStatics(state);
    assert.equal(powerOf(avatar), 23);
    assert.equal(toughnessOf(avatar), 23);
});

test('Multani, Maro-Sorcerer: «*/*» pari alle carte in mano a tutti i giocatori', () => {
    const multani = carta({
        name: 'Multani, Maro-Sorcerer', power: '*', toughness: '*', typeLine: 'Creature — Elemental',
        oracleText: "Multani's power and toughness are each equal to the total number of cards in all players' hands."
    });
    const state = partita({ manoIniziale: mano(3), manoAvversario: mano(2), campo: [multani] });
    recomputeStatics(state);
    assert.equal(powerOf(multani), 5);
    assert.equal(toughnessOf(multani), 5);
});

test('forza più alta: «*/*» pari alla forza più alta fra le altre creature che controlli', () => {
    const colosso = carta({
        name: 'Colosso del Branco', power: '*', toughness: '*', typeLine: 'Creature — Beast',
        oracleText: "Colosso del Branco's power and toughness are each equal to the greatest power among creatures you control."
    });
    const grande = carta({ uid: 'grande', name: 'Grande', typeLine: 'Creature — Wurm', power: '6', toughness: '6' });
    const piccolo = carta({ uid: 'piccolo', name: 'Piccolo', typeLine: 'Creature — Elf', power: '1', toughness: '1' });
    const state = partita({ campo: [colosso, grande, piccolo] });
    recomputeStatics(state);
    // La carta stessa non si conta: vale la più forte delle altre.
    assert.equal(powerOf(colosso), 6);
    assert.equal(toughnessOf(colosso), 6);
    // Un segnalino +1/+1 sulla creatura più forte alza anche il colosso.
    grande.counters = { plusOne: 1 };
    recomputeStatics(state);
    assert.equal(powerOf(colosso), 7);
});

test('creature sul campo di battaglia: contano anche quelle dell\'avversario', () => {
    const osservatore = carta({
        name: 'Occhio del Branco', power: '*', toughness: '*', typeLine: 'Creature — Beast',
        oracleText: "Occhio del Branco's power and toughness are each equal to the number of creatures on the battlefield."
    });
    const state = partita({
        campo: [osservatore, carta({ uid: 'mio', typeLine: 'Creature — Elf' })],
        campoAvversario: [carta({ uid: 'suo', typeLine: 'Creature — Goblin' }), carta({ uid: 'terra', typeLine: 'Land' })]
    });
    recomputeStatics(state);
    // Due mie (osservatore compreso) più una dell'avversario: la terra non conta.
    assert.equal(powerOf(osservatore), 3);
    assert.equal(toughnessOf(osservatore), 3);
});

test('un\'abilità non riconosciuta non rende la creatura 0/0 né immortale', () => {
    const mistero = carta({
        name: 'Mistero', power: '*', toughness: '*',
        oracleText: "Mistero's power and toughness are each equal to the number of cards you've discarded this turn."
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
