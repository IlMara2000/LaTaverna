/**
 * Il livello sbloccato deve restare sul dispositivo, non solo nella sessione.
 *
 * La preferenza Supabase è legata all'utente: dopo un nuovo accesso anonimo la
 * riga non esiste più e `getPreference` restituisce il valore di partenza. Se la
 * copia locale in `localStorage` si rompesse, il livello tornerebbe a 1 senza
 * errori visibili. Qui si provano le tre cose che la tengono in piedi: lo
 * sblocco, una sessione nuova senza preferenza e la regola «non scende mai».
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { useDom } from './helpers/view-dom.mjs';

// Il DOM va montato prima dell'import: `useDom` registra il loader che sostituisce
// `import.meta.env` e il client Supabase, e assegna `localStorage`.
useDom();

const LEVELS = '../../src/services/levels.js';
const LOCAL_KEY = 'taverna:levels:v1';

// Ogni import con una query diversa è un modulo nuovo, con una cache dei livelli
// vuota: è la cosa più vicina a una scheda appena aperta.
let sessionCount = 0;
const openSession = () => import(`${LEVELS}?session=${++sessionCount}`);

const readLocal = () => JSON.parse(localStorage.getItem(LOCAL_KEY) || '{}');
const seedLocal = levels => localStorage.setItem(LOCAL_KEY, JSON.stringify(levels));
const tick = () => new Promise(resolve => setTimeout(resolve, 20));
const ladderLevels = element =>
    [...element.querySelectorAll('.game-level-button .game-level-number')].map(node => node.textContent);
const activeLevel = element =>
    element.querySelector('.game-level-button.active .game-level-number')?.textContent;

test('sblocco: la vittoria scrive il livello nuovo sul dispositivo', async () => {
    localStorage.clear();
    const { getUnlockedLevel, unlockNextLevel } = await openSession();

    assert.equal(getUnlockedLevel('poker'), 1, 'si parte dal livello 1');
    unlockNextLevel('poker', 1);

    assert.equal(getUnlockedLevel('poker'), 2, 'la vittoria sblocca il livello 2');
    assert.equal(readLocal().poker, 2, 'il livello 2 è scritto anche in locale');
});

test('sessione nuova: senza preferenza Supabase il livello resta e la scala lo mostra', async () => {
    localStorage.clear();
    const first = await openSession();
    first.unlockNextLevel('poker', 1);

    // La sessione nuova parte con la cache vuota e senza preferenza: senza la
    // copia locale `getUnlockedLevel` tornerebbe a 1.
    const second = await openSession();
    assert.equal(second.getUnlockedLevel('poker'), 2, 'il livello letto è ancora 2');

    const ladder = document.createElement('div');
    second.renderLevelLadder('poker', ladder, () => {});
    await tick();

    assert.deepEqual(ladderLevels(ladder), ['1', '2'], 'la scala mostra i due livelli');
    assert.equal(activeLevel(ladder), '2', 'il livello attivo è il 2 sbloccato');
    assert.match(ladder.getAttribute('aria-label'), /dal 1 al 2/, 'l’etichetta dice quali livelli ci sono');
});

test('il livello non scende: la copia locale vince sul server fermo a 1', async () => {
    localStorage.clear();
    seedLocal({ poker: 4 });
    const { getUnlockedLevel, renderLevelLadder } = await openSession();

    assert.equal(getUnlockedLevel('poker'), 4, 'si legge il massimo tra copia locale e cache');

    const ladder = document.createElement('div');
    renderLevelLadder('poker', ladder, () => {});
    await tick();

    assert.equal(activeLevel(ladder), '4', 'la lettura dal server non riabbassa la scala');
    assert.deepEqual(ladderLevels(ladder), ['1', '2', '3', '4']);
    assert.equal(readLocal().poker, 4, 'il server a 1 non tocca la copia locale');
});

test('il livello non scende: rigiocare un livello vecchio non chiude quello nuovo', async () => {
    localStorage.clear();
    seedLocal({ poker: 5 });
    const { unlockNextLevel } = await openSession();

    // Partita vinta al livello 2 mentre il massimo sbloccato è 5: non deve
    // riscrivere la copia locale con 3.
    unlockNextLevel('poker', 2);
    assert.equal(readLocal().poker, 5, 'la copia locale resta al 5');
});

test('ogni gioco può dichiarare il passo della sua scala: il poker dice +6.0%', async () => {
    localStorage.clear();
    seedLocal({ poker: 2 });
    const { renderLevelLadder } = await openSession();
    const label = element => element.querySelectorAll('.game-level-button')[1].textContent.replace(/\s+/g, ' ');

    const shared = document.createElement('div');
    renderLevelLadder('poker', shared, () => {});
    assert.match(label(shared), /\+0\.5%/, 'senza passo proprio resta il passo condiviso');

    const own = document.createElement('div');
    renderLevelLadder('poker', own, () => {}, false, { step: 0.06 });
    assert.match(label(own), /\+6\.0%/, 'il poker dichiara il suo passo');
});
