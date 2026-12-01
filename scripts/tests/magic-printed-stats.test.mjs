// Forza e costituzione stampate: i numeri, le forme con «*» e i casi in cui il
// dato davvero non c'è.

import test from 'node:test';
import assert from 'node:assert/strict';
import { printedPower, printedStat, printedToughness } from '../../src/dashboards/magic/printedStats.js';

test('legge i numeri stampati', () => {
    assert.equal(printedStat('2'), 2);
    assert.equal(printedStat('-1'), -1);
    assert.equal(printedStat('0'), 0);
    assert.equal(printedStat(' 3 '), 3);
});

test('«*» è un valore, non un dato mancante', () => {
    assert.equal(printedStat('*'), 0);
    assert.equal(printedStat('1+*'), 1);
    assert.equal(printedStat('*+1'), 1);
    assert.equal(printedStat('2+*'), 2);
});

test('un dato davvero assente resta sconosciuto', () => {
    assert.equal(printedStat(''), null);
    assert.equal(printedStat('   '), null);
    assert.equal(printedStat(undefined), null);
    assert.equal(printedStat(null), null);
    // Un valore non numerico senza variabile non è zero: non si può sommare.
    assert.equal(printedStat('∞'), null);
});

test('legge dalla carta e distingue assente da zero', () => {
    assert.equal(printedPower({ power: '3' }), 3);
    assert.equal(printedToughness({ toughness: '1+*' }), 1);
    assert.equal(printedToughness({ toughness: '0' }), 0);
    assert.equal(printedToughness({}), null);
    assert.equal(printedToughness({ toughness: '' }), null);
});
