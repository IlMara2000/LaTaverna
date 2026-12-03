import test from 'node:test';
import assert from 'node:assert/strict';
import {
    BUILD_ROLES, basicLandPlan, buildPlan, buildQueries, comboPackages, comboQuery,
    commanderColors, commanderSuggestionQuery, commanderSubtypes, ownedIndex
} from '../../src/dashboards/magicBuild.js';

const giada = {
    id: 'giada', name: 'Giada, Font of Hope', typeLine: 'Legendary Creature — Angel',
    oracleText: 'Flying', colorIdentity: ['W']
};
const raffine = {
    id: 'raffine', name: 'Raffine, Scheming Seer', typeLine: 'Legendary Creature — Sphinx Advisor',
    oracleText: '', colorIdentity: ['W', 'U']
};

const card = (id, name) => ({ id, name, typeLine: 'Artifact', oracleText: '', colorIdentity: [] });

test('i ruoli coprono le 99 carte del mazzo Commander', () => {
    assert.equal(BUILD_ROLES.reduce((sum, role) => sum + role.target, 0), 99);
});

test('le ricerche restano nei colori del comandante e includono le sinergie', () => {
    const queries = buildQueries([giada]);
    assert.deepEqual(queries.map(query => query.id), [
        'rampa', 'pesca', 'rimozione', 'pulizie', 'pacchetto:Angel', 'pacchetto:nome'
    ]);
    for (const query of queries) assert.match(query.query, /^id<=w -is:commander -t:land /);
    const name = queries.find(query => query.id === 'pacchetto:nome');
    assert.equal(name.label, 'Carte che nominano Giada, Font of Hope');
    assert.match(name.query, /o:"Giada, Font of Hope"/);
    assert.deepEqual(commanderSubtypes([giada]), ['Angel']);
    assert.deepEqual(commanderColors([raffine]), ['W', 'U']);
    assert.match(buildQueries([raffine])[0].query, /^id<=wu /);
});

test('le terre base seguono i colori del comandante', () => {
    assert.deepEqual(basicLandPlan([giada]), [{ name: 'Plains', quantity: 37 }]);
    const pair = basicLandPlan([raffine]);
    assert.deepEqual(pair, [{ name: 'Plains', quantity: 19 }, { name: 'Island', quantity: 18 }]);
    assert.deepEqual(basicLandPlan([{ name: 'Kozilek', colorIdentity: [] }]), []);
});

test('il piano dice cosa è in collezione e cosa va comprato', () => {
    const collection = [
        { id: 'sol', name: 'Sol Ring', quantity: 1 },
        { id: 'plains', name: 'Plains', quantity: 20 }
    ];
    const queries = buildQueries([giada]);
    const results = {
        rampa: [card('sol', 'Sol Ring'), card('signet', 'Arcane Signet')],
        pesca: [card('sol', 'Sol Ring'), card('wish', 'Wishclaw Talisman')],
        rimozione: [], pulizie: [], 'pacchetto:Angel': [], 'pacchetto:nome': []
    };
    const plan = buildPlan([giada], queries, results, collection);
    const lands = plan.sections.find(section => section.id === 'terre');
    assert.equal(lands.cards[0].quantity, 37);
    assert.equal(lands.cards[0].ownCount, 20);
    assert.equal(lands.cards[0].owned, false);
    const ramp = plan.sections.find(section => section.id === 'rampa');
    assert.equal(ramp.cards.find(entry => entry.id === 'sol').owned, true);
    assert.equal(ramp.cards.find(entry => entry.id === 'signet').owned, false);
    // Sol Ring compare in rampa e in pesca, ma il piano lo conta una volta sola.
    assert.equal(plan.sections.find(section => section.id === 'pesca').cards.length, 1);
    assert.equal(plan.ownedCount, 21);
    assert.equal(plan.missingCount, 37 - 20 + 1 + 1);
});

test('la collezione si indicizza per id e per nome', () => {
    const owned = ownedIndex([{ id: 'x', name: 'Sol Ring', quantity: 2 }, { name: 'Forest', quantity: 3 }]);
    assert.equal(owned.byId.get('x'), 2);
    assert.equal(owned.byName.get('sol ring'), 2);
    assert.equal(owned.byName.get('forest'), 3);
});

test('le combo si cercano per il comandante e la sua identità', () => {
    assert.equal(comboQuery({ name: 'Giada, Font of Hope', colorIdentity: ['W'] }), 'ci<=w card:"Giada, Font of Hope"');
    // Le virgolette nel nome romperebbero l'interrogazione.
    assert.equal(comboQuery({ name: "K'rrik, 'Son'\"", colorIdentity: ['B'] }), "ci<=b card:\"K'rrik, 'Son'\"");
    assert.equal(comboQuery({ name: '' }), '');
    const colorless = comboQuery({ name: 'Kozilek', colorIdentity: [] });
    assert.equal(colorless, 'card:"Kozilek"');
});

const variant = (id, popularity, names, produces = ['Infinite mana']) => ({
    id, popularity, identity: 'W',
    uses: names.map(name => ({ card: { name, oracleId: `oracle-${name}`, typeLine: 'Artifact' } })),
    produces: produces.map(name => ({ feature: { name } }))
});

test('le combo scartano quelle lunghe, il comandante e i doppioni', () => {
    const payload = {
        results: [
            variant('a', 3, ['Giada, Font of Hope', 'Twilight Shepherd', 'Altar of Dementia']),
            variant('a', 99, ['Giada, Font of Hope', 'Doppione']),
            variant('lunga', 50, ['Giada, Font of Hope', 'Uno', 'Due', 'Tre', 'Quattro']),
            variant('senza', 1, ['Solo una carta']),
            variant('b', 16, ['Giada, Font of Hope', 'Sun Titan'], ['Infinite life'])
        ]
    };
    const combos = comboPackages([payload], [giada]);
    assert.deepEqual(combos.map(combo => combo.id), ['b', 'a']);
    assert.deepEqual(combos[1].cards.map(card => card.name), ['Twilight Shepherd', 'Altar of Dementia']);
    assert.equal(combos[1].produces[0], 'Infinite mana');
    // Il comandante non è mai fra le carte da comprare.
    for (const combo of combos) assert.ok(!combo.cards.some(card => card.name === giada.name));
});

test('il piano entra con le combo reali del comandante', () => {
    const collection = [{ id: 'shepherd', name: 'Twilight Shepherd', quantity: 1 }];
    const queries = buildQueries([giada]);
    const results = { rampa: [], pesca: [], rimozione: [], pulizie: [], 'pacchetto:Angel': [], 'pacchetto:nome': [] };
    const combos = comboPackages([{ results: [variant('a', 3, ['Giada, Font of Hope', 'Twilight Shepherd', 'Altar of Dementia'])] }], [giada]);
    const plan = buildPlan([giada], queries, results, collection, combos);
    const combo = plan.sections.find(section => section.combo);
    assert.ok(combo);
    assert.equal(combo.label, 'Combo · Twilight Shepherd + Altar of Dementia');
    assert.equal(combo.cards.find(card => card.name === 'Twilight Shepherd').owned, true);
    assert.equal(combo.cards.find(card => card.name === 'Twilight Shepherd').id, 'oracle-Twilight Shepherd');
    assert.equal(combo.cards.find(card => card.name === 'Altar of Dementia').owned, false);
    assert.equal(plan.comboCount, 1);
    // Le terre restano da comprare tutte, della combo manca una carta sola.
    assert.equal(plan.missingCount, 37 + 1);
    assert.equal(plan.ownedCount, 1);
});

test('i comandanti consigliati seguono i colori già posseduti', () => {
    assert.equal(commanderSuggestionQuery([]), 'is:commander');
    const collection = [
        ...Array.from({ length: 4 }, (_, index) => ({ id: `w${index}`, name: `Bianca ${index}`, colorIdentity: ['W'] })),
        ...Array.from({ length: 3 }, (_, index) => ({ id: `u${index}`, name: `Blu ${index}`, colorIdentity: ['U'] }))
    ];
    assert.equal(commanderSuggestionQuery(collection), 'is:commander id<=wu');
});
