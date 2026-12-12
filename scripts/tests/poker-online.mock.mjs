/**
 * Test della modalità online del poker: una stanza finta in memoria e due
 * client simulati, ognuno con la sua finestra jsdom.
 *
 * La stanza finta prende il posto del servizio multiplayer vero (Supabase) e
 * si comporta come il server: tiene un solo tavolo, salva il nuovo stato e lo
 * passa a tutti i client collegati. Le mosse passano dal protocollo di
 * `onlineGameSession`, quindi il test copre davvero lo scambio fra i due
 * giocatori, non solo il motore.
 *
 * `mock.module` richiede `--experimental-test-module-mocks`: per questo il file
 * non si chiama `*.test.mjs` e non entra in `npm run test:cards`.
 * Si lancia con `npm run test:online`.
 */
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

import { useDom } from './helpers/view-dom.mjs';

const MULTIPLAYER_URL = new URL('../../src/services/minigameMultiplayer.js', import.meta.url).href;

const room = {
    id: 'stanza-finta',
    code: 'TAVOLA',
    status: 'connected',
    hostClientId: 'client-a',
    guestClientId: 'client-b',
    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    updatedAt: new Date().toISOString(),
    data: { scope: 'minigames', participants: ['client-a', 'client-b'] }
};

let activeClientId = 'client-a';
const watchers = new Set();
const clone = value => structuredClone(value);

/** Il servizio multiplayer finto: nomi veri, stanza in memoria. */
function fakeMultiplayer(real) {
    return {
        ...real,
        getMinigameClientId: () => activeClientId,
        getSavedMinigameRoom: () => clone(room),
        getRoomParticipants: current => [...new Set([
            current?.hostClientId,
            current?.guestClientId,
            ...(current?.data?.participants || [])
        ].filter(Boolean))],
        isMinigameRoomConnected: current => Boolean(current)
            && current.status === 'connected'
            && Boolean(current.hostClientId && current.guestClientId)
            && current.hostClientId !== current.guestClientId,
        getMinigameRoomByCode: async () => ({ room: clone(room), error: null, unavailable: false }),
        watchMinigameRoom: (code, onChange) => {
            watchers.add(onChange);
            return () => watchers.delete(onChange);
        },
        // Il server riscrive il documento intero: qui basta applicare l'updater
        // e avvisare subito tutti i client collegati.
        updateMinigameRoomData: async (code, updater) => {
            try {
                const next = updater(clone(room.data), clone(room));
                room.data = next;
                room.updatedAt = new Date(Date.now() + Math.round(performance.now())).toISOString();
                const snapshot = clone(room);
                for (const onChange of [...watchers]) onChange(snapshot, 'UPDATE');
                return { room: clone(room), error: null, unavailable: false };
            } catch (error) {
                return { room: clone(room), error, unavailable: false };
            }
        }
    };
}

/** Aspetta che una condizione diventi vera, senza tempi fissi. */
async function until(check, message, timeout = 5000) {
    const started = Date.now();
    while (Date.now() - started < timeout) {
        if (check()) return;
        await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.fail(message);
}

const sessionBanner = container => {
    const banner = [...container.querySelectorAll('.minigame-session-status')].pop();
    return banner?.textContent || '';
};

/** Monta il poker, preme ONLINE e aspetta che la stanza lo accetti. */
async function mountClient() {
    const window = useDom();
    document.body.innerHTML = '<div id="app"></div>';
    const container = document.getElementById('app');
    const { initPoker } = await import('../../src/dashboards/minigames/poker.js');
    initPoker(container);

    const onlineButton = container.querySelector('#poker-online-mode');
    assert.ok(onlineButton, 'il poker ha il pulsante ONLINE');
    onlineButton.click();

    await until(
        () => container.querySelector('.pk-table') && !container.querySelector('.pk-table').hidden,
        'il tavolo online si apre'
    );
    return { window, container };
}

const ownCards = container => [...container.querySelectorAll('.pk-player-cards .pk-card')]
    .map(card => card.getAttribute('aria-label'));
const boardCards = container => container.querySelectorAll('.pk-board .pk-card').length;
const dockButton = (container, action) => container.querySelector(`.pk-dock [data-action="${action}"]`);
/** Il comando per restare nella mano: chiamata se c'è da pagare, altrimenti passo. */
const moveButton = container => dockButton(container, 'call') || dockButton(container, 'check');

test('poker online: due client nella stanza finta giocano la stessa mano', async () => {
    // Le globals di browser servono al servizio vero mentre lo si importa.
    const bootstrap = useDom();
    const real = await import(MULTIPLAYER_URL);
    mock.module(MULTIPLAYER_URL, { exports: fakeMultiplayer(real) });

    activeClientId = 'client-a';
    const a = await mountClient();
    activeClientId = 'client-b';
    const b = await mountClient();

    try {
        // Entrambi collegati: il primo aspetta il secondo, poi la stanza è pronta.
        await until(() => sessionBanner(a.container).startsWith('Online'), 'A vede l’altro giocatore collegato');
        await until(() => sessionBanner(b.container).startsWith('Online'), 'B vede l’altro giocatore collegato');

        // La stanza tiene una sola partita: stesso tavolo da tutte e due le parti.
        assert.equal(room.data.onlineMatch.gameId, 'poker');
        assert.equal(a.container.querySelector('[data-bind="level"]').textContent, 'ONLINE');
        assert.equal(b.container.querySelector('[data-bind="level"]').textContent, 'ONLINE');
        assert.equal(a.container.querySelector('[data-bind="hand-number"]').textContent, 'MANO 1');
        assert.equal(b.container.querySelector('[data-bind="hand-number"]').textContent, 'MANO 1');

        // Ogni client vede un solo avversario, una persona e non un bot.
        assert.equal(a.container.querySelectorAll('.pk-seat-opponent').length, 1);
        assert.equal(a.container.querySelector('.pk-seat-opponent .pk-seat-copy b').textContent, 'L’altro giocatore');
        assert.equal(b.container.querySelector('.pk-seat-opponent .pk-seat-copy b').textContent, 'L’altro giocatore');
        assert.equal(a.container.querySelectorAll('.pk-opponent-hand .pk-card.pk-back').length, 2, 'le carte avversarie restano coperte');

        // Ognuno vede le proprie carte: quattro carte diverse in tutto.
        const cardsA = ownCards(a.container);
        const cardsB = ownCards(b.container);
        assert.equal(cardsA.length, 2);
        assert.equal(cardsB.length, 2);
        assert.equal(new Set([...cardsA, ...cardsB]).size, 4, 'nessuna carta condivisa fra i due client');

        // Con due posti il bottone parla per primo: il suo client può puntare.
        await until(() => moveButton(a.container), 'A ha i comandi');
        assert.equal(dockButton(a.container, 'call')?.textContent.trim(), 'CHIAMA 10');
        assert.equal(moveButton(a.container).disabled, false, 'A può parlare');
        assert.ok(moveButton(b.container)?.disabled, 'B aspetta la mossa di A');

        // A chiama: la stanza sale di revisione e B riceve la mossa.
        const revisionBefore = room.data.onlineMatch.revision;
        dockButton(a.container, 'call').click();
        await until(() => room.data.onlineMatch.revision === revisionBefore + 1, 'la mossa di A arriva alla stanza');
        await until(() => moveButton(b.container) && !moveButton(b.container).disabled, 'B riceve il turno');
        assert.equal(moveButton(a.container).disabled, true, 'A non può muovere due volte');

        // B passa: il giro si chiude e il flop arriva su entrambi i tavoli.
        moveButton(b.container).click();
        await until(() => boardCards(a.container) === 3 && boardCards(b.container) === 3, 'il flop arriva a tutti e due');
        assert.equal(a.container.querySelector('[data-bind="pot"]').textContent, '40 gettoni');
        assert.equal(b.container.querySelector('[data-bind="pot"]').textContent, '40 gettoni');
        assert.equal(a.container.querySelector('[data-bind="street"]').textContent, 'FLOP');
        assert.equal(b.container.querySelector('[data-bind="street"]').textContent, 'FLOP');

        // Dopo il flop parla l'altro posto: i turni restano specchiati.
        await until(() => moveButton(b.container) && !moveButton(b.container).disabled, 'tocca a B dopo il flop');
        assert.equal(moveButton(a.container).disabled, true, 'A aspetta di nuovo');
        assert.notEqual(
            a.container.querySelector('[data-bind="player-state"]').textContent,
            'TOCCA A TE'
        );
    } finally {
        // Togliere il tavolo chiude la sessione: niente timer appesi al processo.
        a.container.innerHTML = '';
        b.container.innerHTML = '';
        await new Promise(resolve => setTimeout(resolve, 30));
        a.window.close();
        b.window.close();
        bootstrap.close();
        mock.restoreAll();
        watchers.clear();
    }
});
