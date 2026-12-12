/**
 * Test di fumo delle altre viste dei minigiochi.
 *
 * Sono le viste che nella storia del progetto hanno avuto correzioni di DOM e
 * layout: la scacchiera del tris, il tavolo della Briscola, la Scala 40 e il
 * tavolo di Solo. jsdom non fa layout, quindi qui non si prova che «entri nello
 * schermo»: si prova che la vista si monti, che disegni la struttura giusta e
 * che il primo gesto arrivi davvero al motore invece di perdersi.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { useDom } from './helpers/view-dom.mjs';

async function mountView(path, initName) {
    const window = useDom();
    document.body.innerHTML = '<div id="app"></div>';
    const container = document.getElementById('app');
    const module = await import(path);
    assert.equal(typeof module[initName], 'function', `${initName} non è esportata`);
    module[initName](container);
    return { window, container };
}

test('tic tac toe: la scacchiera locale è intera e il primo tocco viene accettato', async () => {
    const { window, container } = await mountView('../../src/dashboards/minigames/tictactoe.js', 'initTicTacToe');
    try {
        assert.ok(container.querySelector('#start-screen'), 'si parte dalla scelta della modalità');

        // La dimensione dichiarata deve essere quella disegnata: è l'invariante
        // dietro la correzione «scacchiera intera in partita».
        container.querySelector('#ttt-size-cycle').click();
        const size = container.querySelector('#ttt-size-copy').textContent.match(/(\d+)×(\d+)/);
        assert.ok(size, 'la dimensione è dichiarata in chiaro');
        const side = Number(size[1]);

        container.querySelector('#ttt-local-mode').click();
        const cells = container.querySelectorAll('[data-cell-index]');
        assert.equal(cells.length, side * side, `${side}×${side} caselle, tutte presenti`);
        cells.forEach(cell => assert.equal(cell.disabled, false, 'a partita nuova nessuna casella è bloccata'));

        const turnBefore = container.querySelector('#turn-indicator').textContent;
        container.querySelector('[data-cell-index="0"]').click();
        const first = container.querySelector('[data-cell-index="0"]');
        assert.equal(first.textContent.trim(), 'X', 'il primo simbolo è la X');
        assert.equal(first.disabled, true, 'la casella giocata non si rigioca');
        assert.notEqual(container.querySelector('#turn-indicator').textContent, turnBefore, 'il turno passa all’altro');
    } finally {
        window.close();
    }
});

test('briscola: dal livello si entra al tavolo con tre carte e la carta giocata parte', async () => {
    const { window, container } = await mountView('../../src/dashboards/minigames/briscola.js', 'initBriscola');
    try {
        const level = container.querySelector('#briscola-levels .game-level-button');
        assert.ok(level, 'la scala dei livelli è disegnata');
        level.click();

        assert.equal(container.querySelector('#briscola-start').hidden, true, 'la schermata iniziale si toglie');
        assert.equal(container.querySelector('.briscola-shell').hidden, false, 'il tavolo prende il suo posto');

        const hand = container.querySelectorAll('#briscola-player-hand [data-card-index]');
        assert.equal(hand.length, 3, 'tre carte in mano');
        assert.equal(container.querySelectorAll('#briscola-bot-hand .briscola-card').length, 3, 'tre carte coperte all’oste');
        assert.match(container.querySelector('#briscola-deck-count').textContent, /^\d+$/, 'il mazzo mostra quante carte restano');

        hand[0].click();
        assert.equal(container.querySelector('#briscola-status').textContent, 'CARTA GIOCATA', 'il gesto arriva allo stato');
        // La carta che vola vive su <body>, fuori dal contenitore della vista.
        assert.ok(document.querySelector('.briscola-flying-card'), 'la carta si stacca dalla mano');
    } finally {
        window.close();
    }
});

test('scala 40: il tavolo ha le carte in mano e l’aiuto si apre e si chiude', async () => {
    const { window, container } = await mountView('../../src/dashboards/minigames/scala40.js', 'initScala40');
    try {
        assert.ok(container.querySelector('.s40-table'), 'il tavolo è disegnato');
        assert.ok(container.querySelectorAll('.s40-hand .s40-card').length > 0, 'la mano del giocatore ha carte');
        assert.match(container.querySelector('.s40-hand-label').textContent, /LA TUA MANO/i);

        assert.equal(container.querySelector('[data-s40-help]').hidden, true, 'l’aiuto parte chiuso');
        container.querySelector('[data-s40="help"]').click();
        // Si rilegge il nodo ogni volta: la vista ridisegna il guscio, quindi un
        // riferimento tenuto da parte diventerebbe un nodo staccato dal DOM.
        assert.equal(container.querySelector('[data-s40-help]').hidden, false, 'l’aiuto si apre');
        container.querySelector('[data-s40="help-close"]').click();
        assert.equal(container.querySelector('[data-s40-help]').hidden, true, 'e si richiude');
    } finally {
        window.close();
    }
});

test('solo: dal livello si siede al tavolo con le carte in mano e i comandi', async () => {
    const { window, container } = await mountView('../../src/dashboards/minigames/solo.js', 'initSoloGame');
    try {
        const level = container.querySelector('#levels-container .game-level-button');
        assert.ok(level, 'la scala dei livelli è disegnata');
        level.click();

        assert.equal(container.querySelector('#start-screen'), null, 'la schermata iniziale viene rimossa');
        assert.ok(container.querySelector('#player-hand').children.length > 0, 'la mano del giocatore è piena');
        assert.ok(container.querySelector('#deck-draw'), 'il mazzo è cliccabile');
        assert.ok(container.querySelector('#btn-pass'), 'c’è il comando per passare il turno');
    } finally {
        window.close();
    }
});

test('poker: dal livello si siede al tavolo con due carte e i comandi, e la prima puntata parte', async () => {
    const { window, container } = await mountView('../../src/dashboards/minigames/poker.js', 'initPoker');
    const clock = manualClock(window);
    try {
        const level = container.querySelector('#poker-levels .game-level-button');
        assert.ok(level, 'la scala dei livelli è disegnata');
        level.click();

        assert.equal(container.querySelector('.pk-start').hidden, true, 'la schermata iniziale si toglie');
        assert.equal(container.querySelector('.pk-table').hidden, false, 'il tavolo prende il suo posto');

        assert.equal(container.querySelectorAll('.pk-player-cards .pk-card').length, 2, 'due carte in mano');
        assert.equal(container.querySelectorAll('.pk-seat-opponent').length, 4, 'quattro avversari al tavolo');
        assert.equal(container.querySelectorAll('.pk-opponent-hand .pk-card').length, 8, 'due carte coperte per avversario');
        assert.deepEqual([...container.querySelectorAll('.pk-seat-opponent .pk-seat-copy b')].map(node => node.textContent), ['L’OSTE', 'LA SORA', 'IL BARO', 'IL CONTE']);
        assert.equal(container.querySelectorAll('.pk-board .pk-card').length, 0, 'nessuna carta comune prima del flop');
        assert.match(container.querySelector('[data-bind="pot"]').textContent, /^\d+ gettoni$/, 'il piatto mostra i gettoni');
        assert.match(container.querySelector('[data-bind="your-hand"]').textContent, /./, 'la mano è nominata');

        const dock = [...container.querySelectorAll('.pk-dock button')];
        assert.deepEqual(dock.map(button => button.dataset.action), ['fold', 'call', 'raise', 'raise'], 'ci sono ritiro, chiamata e due rilanci');
        // Il bottone parla per ultimo: prima scelgono i tre avversari.
        assert.ok(dock.every(button => button.disabled), 'mentre gli avversari pensano i comandi sono chiusi');
        assert.match(container.querySelector('[data-bind="status"]').textContent, /sta scegliendo la puntata/);

        let mine = null;
        for (let step = 0; step < 20 && !mine; step += 1) {
            clock.run();
            mine = container.querySelector('.pk-dock [data-action="call"]:not([disabled])')
                || container.querySelector('.pk-dock [data-action="check"]:not([disabled])');
        }
        assert.ok(mine, 'a turno tocca anche a te');
        assert.equal(container.querySelector('[data-bind="player-state"]').textContent, 'TOCCA A TE');
        assert.match(mine.textContent, /CHIAMA \d+|PASSA LA PAROLA/, 'il comando dice quanto serve');

        mine.click();
        assert.notEqual(container.querySelector('[data-bind="player-state"]').textContent, 'TOCCA A TE', 'la mossa è partita');
        [...container.querySelectorAll('.pk-dock button')].forEach(button => assert.equal(button.disabled, true, 'mentre gli avversari pensano i comandi sono chiusi'));
    } finally {
        window.close();
    }
});

/**
 * Il poker ha un bot che aspetta 750 ms prima di rispondere: qui il timer è
 * manuale, così una partita intera si gioca in un attimo e senza attese vere.
 */
function manualClock(window) {
    const pending = new Map();
    let next = 0;
    window.setTimeout = handler => { pending.set(++next, handler); return next; };
    window.clearTimeout = handle => { if (handle) pending.delete(handle); };
    return {
        run() {
            let ran = 0;
            while (pending.size && ran < 50) {
                const [handle, handler] = pending.entries().next().value;
                pending.delete(handle);
                handler();
                ran += 1;
            }
            return ran;
        }
    };
}

// Il mazzo e le scelte del bot vengono da Math.random: un seme fisso rende la
// partita sempre uguale. Semi scelti con la stessa politica del test: 1 porta a
// una vittoria, 2 a una sconfitta.
const mulberry32 = seed => () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
};

function withSeed(window, seed) {
    const real = Math.random;
    Math.random = mulberry32(seed);
    return () => { Math.random = real; };
}

async function mountPoker(beforeInit) {
    const window = useDom();
    document.body.innerHTML = '<div id="app"></div>';
    const container = document.getElementById('app');
    const clock = manualClock(window);
    if (beforeInit) beforeInit();
    const module = await import('../../src/dashboards/minigames/poker.js');
    module.initPoker(container);
    return { window, container, clock };
}

/** Il bottone della scala che porta al livello indicato. */
const levelButton = (container, level) => [...container.querySelectorAll('#poker-levels .game-level-button')]
    .find(button => button.querySelector('.game-level-number')?.textContent === String(level));

/** Gioca chiamando o passando finché la partita non finisce. */
function playMatch(container, clock) {
    const result = container.querySelector('[data-bind="result"]');
    for (let step = 0; step < 4000; step += 1) {
        if (result && !result.hidden) return;
        const nextHand = container.querySelector('.pk-dock [data-action="next-hand"]');
        if (nextHand) { nextHand.click(); clock.run(); continue; }
        const move = container.querySelector('.pk-dock [data-action="check"]')
            || container.querySelector('.pk-dock [data-action="call"]');
        if (move) { move.click(); clock.run(); continue; }
        if (!clock.run()) throw new Error('tavolo fermo: nessun comando e nessun timer');
    }
    throw new Error('la partita non è finita');
}

test('poker: la vittoria porta al livello successivo e il record lo segna', async () => {
    const { window, container, clock } = await mountPoker();
    const restore = withSeed(window, 1);
    try {
        container.querySelector('#poker-levels .game-level-button').click();
        playMatch(container, clock);

        const result = container.querySelector('[data-bind="result"]');
        assert.equal(result.hidden, false, 'il pannello finale si apre');
        assert.equal(container.querySelector('[data-bind="result-title"]').textContent, 'Hai svuotato il tavolo!');
        const nextButton = container.querySelector('[data-bind="result"] [data-action="next-match"]');
        assert.match(nextButton.textContent, /GIOCA IL LIVELLO 2/, 'offre il livello successivo');
        assert.match(container.querySelector('[data-bind="record"]').textContent, /record 1/, 'il record segna il livello vinto');
        assert.equal(localStorage.getItem('taverna:poker:match:v1'), null, 'a partita finita la copia si cancella');

        nextButton.click();
        assert.equal(container.querySelector('[data-bind="level"]').textContent, '2', 'la partita riparte dal livello 2');
        assert.equal(container.querySelector('[data-bind="result"]').hidden, true, 'il pannello si chiude');
    } finally {
        restore();
        window.close();
    }
});

test('poker: la sconfitta rigioca lo stesso livello e non alza il record', async () => {
    // Livello 5 sbloccato e una vittoria al 3 già in archivio: se la sconfitta
    // scrivesse il suo livello, il record salirebbe a 5 e il test lo vedrebbe.
    const { recordMinigameResult } = await import('../../src/services/minigameRecords.js');
    const { window, container, clock } = await mountPoker(() => {
        localStorage.setItem('taverna:levels:v1', JSON.stringify({ poker: 5 }));
        recordMinigameResult('poker', 'win', { score: 3 });
    });

    const restore = withSeed(window, 2);
    try {
        const fifth = levelButton(container, 5);
        assert.ok(fifth, 'il livello 5 è sulla scala');
        fifth.click();
        playMatch(container, clock);

        const result = container.querySelector('[data-bind="result"]');
        assert.equal(result.hidden, false, 'il pannello finale si apre');
        assert.equal(container.querySelector('[data-bind="result-title"]').textContent, 'Sei rimasto senza gettoni');
        const retry = container.querySelector('[data-bind="result"] [data-action="next-match"]');
        assert.match(retry.textContent, /RIPROVA/, 'offre di rigiocare');
        const recordLine = container.querySelector('[data-bind="record"]').textContent;
        assert.match(recordLine, /record 3/, 'il record resta quello vinto prima');
        assert.ok(!/record 5/.test(recordLine), 'la sconfitta al livello 5 non entra nel record');

        retry.click();
        assert.equal(container.querySelector('[data-bind="level"]').textContent, '5', 'si rigioca lo stesso livello');
    } finally {
        restore();
        window.close();
    }
});

test('poker: la partita in corso riprende dopo un ricaricamento della pagina', async () => {
    const first = await mountPoker();
    const restore = withSeed(first.window, 1);
    let saved;
    let before;
    try {
        first.container.querySelector('#poker-levels .game-level-button').click();
        // Qualche gesto, non tutta la partita: si deve salvare mentre si gioca.
        for (let step = 0; step < 6; step += 1) {
            const move = first.container.querySelector('.pk-dock [data-action="check"]')
                || first.container.querySelector('.pk-dock [data-action="call"]');
            if (!move) break;
            move.click();
            first.clock.run();
        }

        saved = localStorage.getItem('taverna:poker:match:v1');
        assert.ok(saved, 'la partita in corso è salvata sul dispositivo');
        before = {
            level: first.container.querySelector('[data-bind="level"]').textContent,
            hand: first.container.querySelector('[data-bind="hand-number"]').textContent,
            stack: first.container.querySelector('[data-bind="player-stack"]').textContent,
            pot: first.container.querySelector('[data-bind="pot"]').textContent,
            cards: first.container.querySelectorAll('.pk-player-cards .pk-card').length
        };
        assert.equal(first.container.querySelector('.pk-table').hidden, false, 'si sta giocando');
    } finally {
        restore();
        first.window.close();
    }

    // Pagina ricaricata: finestra nuova, stesso storage del dispositivo.
    const second = await mountPoker(() => localStorage.setItem('taverna:poker:match:v1', saved));
    try {
        assert.equal(second.container.querySelector('.pk-start').hidden, true, 'la schermata iniziale non torna');
        assert.equal(second.container.querySelector('.pk-table').hidden, false, 'il tavolo è di nuovo in piedi');
        assert.equal(second.container.querySelector('[data-bind="level"]').textContent, before.level);
        assert.equal(second.container.querySelector('[data-bind="hand-number"]').textContent, before.hand);
        assert.equal(second.container.querySelector('[data-bind="player-stack"]').textContent, before.stack);
        assert.equal(second.container.querySelector('[data-bind="pot"]').textContent, before.pot);
        assert.equal(second.container.querySelectorAll('.pk-player-cards .pk-card').length, before.cards, 'le carte in mano sono le stesse');
        assert.match(second.container.querySelector('[data-bind="status"]').textContent, /Partita ripresa/);
        assert.ok(localStorage.getItem('taverna:poker:match:v1'), 'la copia resta finché la partita non finisce');
    } finally {
        second.window.close();
    }
});

test('poker: una copia rotta o finita non blocca l’ingresso al tavolo', async () => {
    const broken = await mountPoker(() => localStorage.setItem('taverna:poker:match:v1', '{non-json'));
    try {
        assert.equal(broken.container.querySelector('.pk-start').hidden, false, 'si parte dalla schermata iniziale');
        assert.equal(localStorage.getItem('taverna:poker:match:v1'), null, 'la copia rotta viene buttata');
    } finally {
        broken.window.close();
    }
});

test('carte: con una partita di poker in corso il tavolo si apre da solo', async () => {
    const window = useDom();
    document.body.innerHTML = '<div id="app"></div>';
    const container = document.getElementById('app');
    try {
        const { createPokerMatch } = await import('../../src/dashboards/minigames/pokerEngine.js');
        const { savePokerMatch } = await import('../../src/services/pokerMatchSave.js');
        savePokerMatch(createPokerMatch(2));

        const { showMinigamesList } = await import('../../src/minigamelist.js');
        showMinigamesList(container, { filter: 'cards' });

        // La vista arriva con un import dinamico: si aspetta il tavolo, non un tempo fisso.
        for (let i = 0; i < 150 && !container.querySelector('.pk-table'); i += 1) {
            await new Promise(resolve => setTimeout(resolve, 20));
        }
        assert.ok(container.querySelector('.pk-table'), 'il tavolo prende il posto dell’elenco');
        assert.equal(container.querySelector('.pk-table').hidden, false, 'il tavolo è visibile senza gesti');
        assert.equal(container.querySelector('.pk-start').hidden, true, 'la schermata iniziale non compare');
        assert.equal(container.querySelector('[data-bind="level"]').textContent, '2', 'si riprende il livello salvato');
        assert.equal(container.querySelectorAll('.pk-player-cards .pk-card').length, 2, 'le carte in mano ci sono');
    } finally {
        localStorage.removeItem('taverna:poker:match:v1');
        window.close();
    }
});

test('carte: senza una partita salvata resta l’elenco dei giochi', async () => {
    const window = useDom();
    document.body.innerHTML = '<div id="app"></div>';
    const container = document.getElementById('app');
    try {
        const { showMinigamesList } = await import('../../src/minigamelist.js');
        showMinigamesList(container, { filter: 'cards' });
        await new Promise(resolve => setTimeout(resolve, 200));
        assert.equal(container.querySelector('.pk-table'), null, 'nessun tavolo aperto da solo');
        assert.ok(container.querySelector('[data-launch-game="poker"]'), 'il poker è nell’elenco');
    } finally {
        window.close();
    }
});
