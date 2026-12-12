/**
 * Test della modalità online del poker: una stanza finta in memoria e fino a
 * tre client simulati, ognuno con la sua finestra jsdom.
 *
 * La stanza finta prende il posto del servizio multiplayer vero (Supabase) e
 * si comporta come il server: tiene un solo tavolo, salva il nuovo stato e lo
 * passa a tutti i client collegati. Le mosse passano dal protocollo di
 * `onlineGameSession`, quindi il test copre davvero lo scambio fra i giocatori.
 *
 * `mock.module` richiede `--experimental-test-module-mocks`: per questo il file
 * non si chiama `*.test.mjs` e non entra in `npm run test:cards`.
 * Si lancia con `npm run test:online`.
 */
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

import { useDom } from './helpers/view-dom.mjs';

const MULTIPLAYER_URL = new URL('../../src/services/minigameMultiplayer.js', import.meta.url).href;
const ROOM_CODE = 'TAVOLA';

// Le globals di browser servono al servizio vero mentre lo si importa.
const bootstrap = useDom();
const realMultiplayer = await import(MULTIPLAYER_URL);

let activeClientId = 'client-a';
let room = null;
const watchers = new Set();
const clone = value => structuredClone(value);

/** Una stanza pronta con le persone indicate, come dopo un invito accettato. */
function makeRoom(clients) {
    watchers.clear();
    room = {
        id: 'stanza-finta',
        code: ROOM_CODE,
        status: 'connected',
        hostClientId: clients[0],
        guestClientId: clients[1] || '',
        expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        updatedAt: new Date().toISOString(),
        data: { scope: 'minigames', participants: [...clients] }
    };
    return room;
}

/** Il servizio multiplayer finto: nomi veri, stanza in memoria. */
const fakeMultiplayer = {
    ...realMultiplayer,
    getMinigameClientId: () => activeClientId,
    getSavedMinigameRoom: () => (room ? clone(room) : null),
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
    // Il server riscrive il documento intero: qui basta applicare l'updater e
    // avvisare subito tutti i client collegati.
    updateMinigameRoomData: async (code, updater) => {
        try {
            room.data = updater(clone(room.data));
            room.updatedAt = new Date(Date.now() + Math.round(performance.now())).toISOString();
            const snapshot = clone(room);
            for (const onChange of [...watchers]) onChange(snapshot, 'UPDATE');
            return { room: clone(room), error: null, unavailable: false };
        } catch (error) {
            return { room: clone(room), error, unavailable: false };
        }
    }
};

mock.module(MULTIPLAYER_URL, { exports: fakeMultiplayer });

test.after(() => {
    mock.restoreAll();
    bootstrap.close();
});

/** Aspetta che una condizione diventa vera, senza tempi fissi. */
async function until(check, message, timeout = 8000) {
    const started = Date.now();
    while (Date.now() - started < timeout) {
        if (check()) return;
        await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.fail(message);
}

const sessionBanner = container => [...container.querySelectorAll('.minigame-session-status')].pop()?.textContent || '';
const onlineNote = container => container.querySelector('#poker-online-status')?.textContent || '';
const tableOpen = container => Boolean(container.querySelector('.pk-table')) && !container.querySelector('.pk-table').hidden;

const dockButton = (container, action) => container.querySelector(`.pk-dock [data-action="${action}"]`);
/** Il comando per restare nella mano: chiamata se c'è da pagare, altrimenti passo. */
const moveButton = container => dockButton(container, 'call') || dockButton(container, 'check');
const canMove = client => {
    const button = moveButton(client.container);
    return Boolean(button && !button.disabled);
};
const ownCards = container => [...container.querySelectorAll('.pk-player-cards .pk-card')]
    .map(card => card.getAttribute('aria-label'));
const boardCards = container => container.querySelectorAll('.pk-board .pk-card').length;
const opponentSeats = container => container.querySelectorAll('.pk-seat-opponent').length;
const opponentNames = container => [...container.querySelectorAll('.pk-seat-opponent .pk-seat-copy b')]
    .map(node => node.textContent);
const lobby = () => room.data.pokerLobby || [];
/** La lista tiene {id, at}: il vecchio formato era il solo id. */
const lobbyIds = () => lobby().map(entry => (typeof entry === 'string' ? entry : entry.id));

/** Monta il poker e preme ONLINE: il tavolo può non essere ancora aperto. */
async function openClient(clientId) {
    activeClientId = clientId;
    const window = useDom();
    document.body.innerHTML = '<div id="app"></div>';
    const container = document.getElementById('app');
    const { initPoker } = await import('../../src/dashboards/minigames/poker.js');
    initPoker(container);

    const onlineButton = container.querySelector('#poker-online-mode');
    assert.ok(onlineButton, 'il poker ha il pulsante ONLINE');
    onlineButton.click();
    return { window, container, id: clientId };
}

/** Aspetta che il client abbia letto la sua identità e sia entrato in lista. */
async function waitRegistered(clientId) {
    await until(() => lobbyIds().includes(clientId), `${clientId} entra nella lista di chi preme ONLINE`);
}

/** Aspetta che il tavolo compaia: prima il client cerca gli altri. */
async function waitTable(client) {
    await until(() => tableOpen(client.container), `il tavolo online di ${client.id} si apre`);
}

/** Toglie il tavolo e chiude la finestra: niente timer appesi al processo. */
async function disposeClient(client) {
    client.container.innerHTML = '';
    await new Promise(resolve => setTimeout(resolve, 30));
    client.window.close();
}

test('poker online: da solo non dà le carte, con due persone sì', async () => {
    makeRoom(['client-a', 'client-b']);
    const a = await openClient('client-a');
    await waitRegistered('client-a');
    let b = null;

    try {
        // A ha premuto ONLINE, ma la stanza ha ancora un solo giocatore pronto.
        await until(() => /preme ONLINE/.test(onlineNote(a.container)), 'A aspetta un altro giocatore');
        assert.equal(tableOpen(a.container), false, 'nessun tavolo senza il secondo giocatore');
        assert.equal(room.data.onlineMatch, undefined, 'la stanza non crea partite da sola');

        b = await openClient('client-b');
        await waitRegistered('client-b');
        await waitTable(a);
        await waitTable(b);

        await until(() => sessionBanner(a.container).startsWith('Online'), 'A vede l’altro giocatore collegato');
        await until(() => sessionBanner(b.container).startsWith('Online'), 'B vede l’altro giocatore collegato');

        // La stanza tiene una sola partita: stesso tavolo da tutte e due le parti.
        assert.deepEqual(room.data.onlineMatch.roster, ['client-a', 'client-b']);
        assert.equal(a.container.querySelector('[data-bind="level"]').textContent, 'ONLINE');
        assert.equal(b.container.querySelector('[data-bind="level"]').textContent, 'ONLINE');
        assert.equal(a.container.querySelector('[data-bind="hand-number"]').textContent, 'MANO 1');

        // Due persone in stanza, due posti: un solo avversario, nessun bot.
        assert.equal(opponentSeats(a.container), 1);
        assert.equal(opponentSeats(b.container), 1);
        assert.deepEqual(opponentNames(a.container), ['L’altro giocatore']);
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
        assert.equal(canMove(a), true, 'A può parlare');
        assert.equal(canMove(b), false, 'B aspetta la mossa di A');

        // A chiama: la stanza sale di revisione e B riceve la mossa.
        const revisionBefore = room.data.onlineMatch.revision;
        moveButton(a.container).click();
        await until(() => room.data.onlineMatch.revision === revisionBefore + 1, 'la mossa di A arriva alla stanza');
        await until(() => canMove(b), 'B riceve il turno');
        assert.equal(canMove(a), false, 'A non può muovere due volte');

        // B passa: il giro si chiude e il flop arriva su entrambi i tavoli.
        moveButton(b.container).click();
        await until(() => boardCards(a.container) === 3 && boardCards(b.container) === 3, 'il flop arriva a tutti e due');
        assert.equal(a.container.querySelector('[data-bind="pot"]').textContent, '40 gettoni');
        assert.equal(b.container.querySelector('[data-bind="pot"]').textContent, '40 gettoni');
        assert.equal(a.container.querySelector('[data-bind="street"]').textContent, 'FLOP');
        assert.equal(b.container.querySelector('[data-bind="street"]').textContent, 'FLOP');

        // Dopo il flop parla l'altro posto: i turni restano specchiati.
        await until(() => canMove(b), 'tocca a B dopo il flop');
        assert.equal(canMove(a), false, 'A aspetta di nuovo');
    } finally {
        await disposeClient(a);
        if (b) await disposeClient(b);
    }
});

test('poker online: chi non preme ONLINE non prende un posto e non blocca il tavolo', async () => {
    // Due persone ferme nella stanza: non hanno aperto il poker.
    makeRoom(['client-a', 'client-b', 'fermo-1', 'fermo-2']);
    const a = await openClient('client-a');
    await waitRegistered('client-a');
    const b = await openClient('client-b');
    await waitRegistered('client-b');

    try {
        await waitTable(a);
        await waitTable(b);

        assert.deepEqual(room.data.onlineMatch.roster, ['client-a', 'client-b'], 'in partita solo chi ha premuto ONLINE');
        assert.deepEqual(room.data.onlineMatch.presence.filter(Boolean).length, 2, 'due posti, due persone collegate');
        assert.equal(sessionBanner(a.container).startsWith('Online'), true, 'A è pronto');
        assert.equal(sessionBanner(b.container).startsWith('Online'), true, 'B è pronto');
        assert.equal(opponentSeats(a.container), 1, 'A ha un solo avversario');
        assert.equal(opponentSeats(b.container), 1, 'B ha un solo avversario');

        // Nessuno aspetta i due fermi: la mossa passa subito all'altro.
        await until(() => canMove(a), 'A può parlare');
        moveButton(a.container).click();
        await until(() => canMove(b), 'B riceve la mossa');
        assert.equal(boardCards(a.container), 0, 'il giro non è ancora chiuso');
    } finally {
        await disposeClient(a);
        await disposeClient(b);
    }
});

test('poker online: tre persone fanno un tavolo da tre posti e ricevono tutte le mosse', async () => {
    makeRoom(['client-a', 'client-b', 'client-c']);
    const a = await openClient('client-a');
    await waitRegistered('client-a');
    const b = await openClient('client-b');
    await waitRegistered('client-b');
    const c = await openClient('client-c');
    await waitRegistered('client-c');

    try {
        await waitTable(a);
        await waitTable(b);
        await waitTable(c);
        await until(() => sessionBanner(c.container).startsWith('Online'), 'C è collegato');
        await until(() => sessionBanner(a.container).startsWith('Online'), 'A vede tutti collegati');

        // Tre persone, tre posti: due avversari per client, nessun bot.
        assert.deepEqual(room.data.onlineMatch.roster, ['client-a', 'client-b', 'client-c']);
        for (const client of [a, b, c]) {
            assert.equal(opponentSeats(client.container), 2, `${client.id} vede due avversari`);
            assert.equal(client.container.querySelectorAll('.pk-player-cards .pk-card').length, 2);
        }
        assert.deepEqual(opponentNames(a.container), ['GIOCATORE 2', 'GIOCATORE 3']);

        // Le sei carte in gioco sono tutte diverse.
        const all = [...ownCards(a.container), ...ownCards(b.container), ...ownCards(c.container)];
        assert.equal(new Set(all).size, 6, 'nessuna carta condivisa fra i tre client');

        // Tocca ad A: parla per primo preflop; B e C aspettano.
        await until(() => canMove(a), 'A può parlare');
        assert.equal(canMove(b) || canMove(c), false, 'gli altri aspettano');

        // A chiama: la stanza passa la parola a B.
        moveButton(a.container).click();
        await until(() => canMove(b), 'B riceve la mossa di A');
        assert.equal(canMove(c), false, 'C aspetta ancora');
        assert.equal(canMove(a), false, 'A non muove due volte');

        // B chiama, poi C chiama: il giro si chiude e il flop arriva a tutti.
        moveButton(b.container).click();
        await until(() => canMove(c), 'C riceve il turno');
        moveButton(c.container).click();
        await until(
            () => [a, b, c].every(client => boardCards(client.container) === 3),
            'il flop arriva a tutti e tre'
        );
        for (const client of [a, b, c]) {
            assert.equal(client.container.querySelector('[data-bind="pot"]').textContent, '60 gettoni');
            assert.equal(client.container.querySelector('[data-bind="street"]').textContent, 'FLOP');
        }
    } finally {
        await disposeClient(a);
        await disposeClient(b);
        await disposeClient(c);
    }
});

test('poker online: i posti vecchi non riaprono un tavolo fantasma', async () => {
    makeRoom(['client-a', 'client-b']);
    // Una partita rimasta nella stanza: i due giocatori sono già usciti.
    room.data.onlineMatch = {
        id: 'partita-vecchia', gameId: 'poker', roster: ['client-a', 'client-b'],
        revision: 4, mode: 'turns', state: {}, presence: [null, null]
    };
    const a = await openClient('client-a');
    await waitRegistered('client-a');
    let b = null;

    try {
        // A preme ONLINE da solo: la partita vecchia non conta.
        await until(() => /preme ONLINE/.test(onlineNote(a.container)), 'A aspetta un altro giocatore');
        assert.equal(tableOpen(a.container), false, 'nessun tavolo con i posti vecchi');
        assert.equal(opponentSeats(a.container), 0, 'nessun avversario fantasma');

        b = await openClient('client-b');
        await waitRegistered('client-b');
        await waitTable(a);
        await waitTable(b);

        assert.notEqual(room.data.onlineMatch.id, 'partita-vecchia', 'la stanza apre una partita nuova');
        assert.deepEqual(room.data.onlineMatch.roster, ['client-a', 'client-b']);
        assert.equal(opponentSeats(a.container), 1);
        await until(() => canMove(a), 'A può parlare');
        moveButton(a.container).click();
        await until(() => canMove(b), 'B riceve la mossa');
    } finally {
        await disposeClient(a);
        if (b) await disposeClient(b);
    }
});

test('poker online: chi trova il tavolo già partito esce dalla lista', async () => {
    makeRoom(['client-a', 'client-b', 'client-c']);
    const a = await openClient('client-a');
    await waitRegistered('client-a');
    const b = await openClient('client-b');
    await waitRegistered('client-b');
    let c = null;

    try {
        await waitTable(a);
        await waitTable(b);

        c = await openClient('client-c');
        await until(() => /già partito/.test(onlineNote(c.container)), 'C legge che il tavolo è partito');
        await until(() => !lobbyIds().includes('client-c'), 'C non tiene un posto in lista');
        assert.equal(tableOpen(c.container), false, 'C non entra al tavolo');
        assert.deepEqual(room.data.onlineMatch.roster, ['client-a', 'client-b'], 'il tavolo resta a due');

        // Il pulsante torna premibile: C può riprovare senza uscire dal poker.
        const onlineButton = c.container.querySelector('#poker-online-mode');
        await until(() => !onlineButton.disabled, 'il pulsante ONLINE torna attivo');
        onlineButton.click();
        await until(() => !onlineButton.disabled, 'il pulsante torna attivo anche al secondo rifiuto');
        await until(() => !lobbyIds().includes('client-c'), 'C esce di nuovo dalla lista');
        assert.equal(tableOpen(c.container), false, 'C non apre un tavolo');
    } finally {
        await disposeClient(a);
        await disposeClient(b);
        if (c) await disposeClient(c);
    }
});

test('poker online: se l’altro esce il tavolo fermo lo dice', async () => {
    makeRoom(['client-a', 'client-b']);
    const a = await openClient('client-a');
    await waitRegistered('client-a');
    const b = await openClient('client-b');
    await waitRegistered('client-b');

    try {
        await waitTable(a);
        await waitTable(b);
        await until(() => canMove(a), 'A ha i comandi');

        // B esce dal tavolo: la sua presenza si azzera.
        await disposeClient(b);
        await until(
            () => /uscito/.test(a.container.querySelector('[data-bind="status"]')?.textContent || ''),
            'A legge che l’altro è uscito'
        );
        assert.match(sessionBanner(a.container), /uscito/);
    } finally {
        await disposeClient(a);
    }
});

test('poker online: con un solo posto collegato il vecchio tavolo non riapre', async () => {
    makeRoom(['client-a', 'client-b']);
    // La stanza ha ancora la partita, con A collegato e B uscito.
    room.data.onlineMatch = {
        id: 'partita-mezza', gameId: 'poker', roster: ['client-a', 'client-b'],
        revision: 2, mode: 'turns', state: {}, presence: [Date.now(), null]
    };
    const a = await openClient('client-a');
    await waitRegistered('client-a');

    try {
        await until(() => /preme ONLINE/.test(onlineNote(a.container)), 'A aspetta un altro giocatore');
        assert.equal(tableOpen(a.container), false, 'nessun tavolo con un avversario uscito');
        assert.equal(opponentSeats(a.container), 0, 'nessun avversario fantasma');
    } finally {
        await disposeClient(a);
    }
});

test('poker online: un posto senza battito scade e non apre un tavolo fantasma', async () => {
    makeRoom(['client-a', 'client-b']);
    // B ha premuto ONLINE molto tempo fa e non manda più battiti.
    room.data.pokerLobby = [{ id: 'client-b', at: Date.now() - 60000 }];
    const a = await openClient('client-a');
    await waitRegistered('client-a');

    try {
        await until(() => /preme ONLINE/.test(onlineNote(a.container)), 'A aspetta un altro giocatore');
        assert.equal(tableOpen(a.container), false, 'il posto scaduto non apre il tavolo');
        assert.equal(opponentSeats(a.container), 0, 'nessun avversario fantasma');
        assert.equal(room.data.onlineMatch, undefined, 'la stanza non crea partite da sola');
    } finally {
        await disposeClient(a);
    }
});

test('poker online: la stanza ammette cinque giocatori e il sesto resta fuori', async () => {
    const clients = ['client-a', 'client-b', 'client-c', 'client-d', 'client-e', 'client-f'];
    makeRoom(clients);

    activeClientId = 'client-f';
    const window = useDom();
    document.body.innerHTML = '<div id="app"></div>';
    const container = document.getElementById('app');
    const { initPoker } = await import('../../src/dashboards/minigames/poker.js');
    initPoker(container);

    try {
        container.querySelector('#poker-online-mode').click();
        await until(
            () => /ammette 5 giocatori/.test(container.querySelector('#poker-online-status')?.textContent || ''),
            'il sesto giocatore legge il limite'
        );
        assert.equal(container.querySelector('.pk-table').hidden, true, 'il tavolo non si apre al sesto');
        assert.equal(room.data.onlineMatch, undefined, 'la stanza non crea partite per chi è fuori');
        assert.equal(room.data.pokerLobby, undefined, 'il sesto non entra nemmeno in lista');
    } finally {
        container.innerHTML = '';
        await new Promise(resolve => setTimeout(resolve, 30));
        window.close();
    }
});
