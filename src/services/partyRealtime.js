// Canale realtime del Party Game: Supabase Realtime broadcast pubblico, senza
// login né tabelle. L'host tiene lo stato e lo pubblica; i telefoni mandano
// join/azioni; la TV in sola lettura riceve lo stesso stato pubblico.
import { isSupabaseConfigured, supabase } from './supabase.js';
import {
    addPlayer, removePlayer, quizAnswer, chooseCraniumCategory, craniumTriviaAnswer,
    craniumMark, craniumStroke, publicState, findPlayer
} from './partyEngine.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const ONLINE_WINDOW = 7000;
const EVENT = 'party';

export const normalizeCode = raw => String(raw || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);

export function generateRoomCode() {
    const bytes = new Uint8Array(4);
    if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
    else for (let i = 0; i < 4; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    return Array.from(bytes, byte => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join('');
}

export const channelName = code => `taverna-party-${normalizeCode(code)}`;

export function partyLinks(code) {
    const normalized = normalizeCode(code);
    const base = typeof location !== 'undefined' ? location.origin : '';
    return {
        player: `${base}/party?room=${normalized}`,
        tv: `${base}/party?tv=${normalized}`,
        host: `${base}/party?host=${normalized}`
    };
}

function sanitizeStroke(points, newStroke) {
    const clean = (Array.isArray(points) ? points : [])
        .filter(point => Array.isArray(point) && point.length >= 2)
        .map(([x, y]) => [Math.min(1, Math.max(0, Number(x) || 0)), Math.min(1, Math.max(0, Number(y) || 0))]);
    return { points: clean, newStroke: Boolean(newStroke) };
}

export function connectPartyHost({ code, state, localPlayerId = '', onState = () => {}, onStroke = () => {}, onStatus = () => {} }) {
    const normalized = normalizeCode(code);
    if (!isSupabaseConfigured || !supabase?.channel) {
        onStatus('unavailable', 'Il collegamento in tempo reale non è configurato.');
        return { broadcast() {}, sendSecret() {}, sendStroke() {}, close() {} };
    }

    let closed = false;
    const getLocalId = () => (typeof localPlayerId === 'function' ? localPlayerId() : localPlayerId);
    const lastSeen = new Map();
    const handledActions = new Map();
    let lastSecretKey = '';
    let lastSecretAt = 0;
    let scheduleTimer = null;
    let channel;
    let ready = false;

    const markSeen = (id, now = Date.now()) => {
        if (!id || getLocalId() === id) return;
        lastSeen.set(id, now);
        // Compattazione: non tenere all'infinito id di stanze vecchie.
        if (lastSeen.size > 80) {
            for (const [key, stamp] of lastSeen) {
                if (now - stamp > 60000) lastSeen.delete(key);
            }
        }
    };

    const isOnline = id => id === getLocalId() || (Date.now() - (lastSeen.get(id) ?? 0) < ONLINE_WINDOW);

    const currentPublic = () => {
        const now = Date.now();
        const pub = publicState(state, now);
        pub.players.forEach(player => { player.online = isOnline(player.id); });
        return pub;
    };

    const sendPayload = payload => {
        if (closed || !channel) return;
        try {
            Promise.resolve(channel.send({ type: 'broadcast', event: EVENT, payload })).catch(() => {});
        } catch { /* il prossimo heartbeat recupera */ }
    };

    const emitState = () => {
        if (closed) return;
        state.seq = (state.seq || 0) + 1;
        const pub = currentPublic();
        sendPayload({ t: 'state', state: pub });
        // Anche la schermata host locale (TV o telefono) si aggiorna da qui.
        onState(pub);
    };

    const scheduleState = () => {
        if (closed || scheduleTimer) return;
        scheduleTimer = setTimeout(() => {
            scheduleTimer = null;
            emitState();
        }, 90);
    };

    const sendSecretTo = (playerId) => {
        const cranium = state.cranium;
        if (!cranium || cranium.phase !== 'play' || !cranium.secret || cranium.actorId !== playerId) return;
        const key = `${cranium.turn}|${playerId}|${cranium.category}`;
        const now = Date.now();
        // Al cambio carta si invia subito; lo stesso segreto si ripete solo ogni 4s
        // (recupero perdite), così il telefono non ridisegna il canvas mentre si disegna.
        if (key === lastSecretKey && now - lastSecretAt < 4000) return;
        lastSecretKey = key;
        lastSecretAt = now;
        sendPayload({
            t: 'secret',
            to: playerId,
            turn: cranium.turn,
            category: cranium.category,
            secret: { ...cranium.secret }
        });
    };

    const handleAction = (id, action) => {
        if (!action || typeof action !== 'object') return false;
        const aid = String(action.aid || '').slice(0, 80);
        if (aid) {
            if (handledActions.has(aid)) return false;
            handledActions.set(aid, Date.now());
            if (handledActions.size > 120) {
                const cutoff = Date.now() - 60000;
                for (const [key, stamp] of handledActions) if (stamp < cutoff) handledActions.delete(key);
            }
        }
        const now = Date.now();
        switch (action.kind) {
            case 'quiz-answer': return quizAnswer(state, id, action.option, now);
            case 'cranium-category': return chooseCraniumCategory(state, id, action.category, now);
            case 'cranium-trivia': return craniumTriviaAnswer(state, id, action.option, now);
            case 'cranium-correct': return craniumMark(state, id, true, now);
            case 'cranium-skip': return craniumMark(state, id, false, now);
            default: return false;
        }
    };

    const handle = payload => {
        if (closed || !payload || typeof payload !== 'object') return;
        const now = Date.now();
        switch (payload.t) {
            case 'join': {
                const id = String(payload.id || '').slice(0, 64);
                if (!id) return;
                markSeen(id, now);
                const before = findPlayer(state, id)?.name || '';
                const player = addPlayer(state, { id, name: payload.name });
                if (!player) {
                    sendPayload({ t: 'full', to: id });
                    return;
                }
                if (!before || before !== player.name || state.players.length !== (payload.count ?? state.players.length)) scheduleState();
                else scheduleState();
                sendSecretTo(id);
                emitState();
                return;
            }
            case 'hello': {
                const id = String(payload.id || '').slice(0, 64);
                if (!id) return;
                markSeen(id, now);
                if (!findPlayer(state, id) && state.stage === 'intro' || (!findPlayer(state, id) && state.stage === 'lobby')) {
                    addPlayer(state, { id, name: payload.name });
                }
                if (findPlayer(state, id) && payload.name) {
                    const player = findPlayer(state, id);
                    const nextName = String(payload.name).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 16);
                    if (nextName && nextName !== player.name) player.name = nextName;
                }
                sendSecretTo(id);
                scheduleState();
                return;
            }
            case 'leave': {
                const id = String(payload.id || '').slice(0, 64);
                if (id && (state.stage === 'intro' || state.stage === 'lobby' || state.stage === 'result')) {
                    removePlayer(state, id);
                    lastSeen.delete(id);
                    scheduleState();
                }
                return;
            }
            case 'action': {
                const id = String(payload.id || '').slice(0, 64);
                if (!id) return;
                markSeen(id, now);
                if (handleAction(id, payload.action)) {
                    emitState();
                    sendSecretTo(id);
                }
                return;
            }
            case 'stroke': {
                const id = String(payload.id || '').slice(0, 64);
                if (!id) return;
                markSeen(id, now);
                const { points, newStroke } = sanitizeStroke(payload.points, payload.newStroke);
                if (!points.length) return;
                if (craniumStroke(state, id, points, newStroke)) {
                    onStroke(points, newStroke);
                    sendPayload({ t: 'stroke', points, newStroke });
                }
                return;
            }
            case 'tv-hello':
                markSeen(payload.tvId, now);
                emitState();
                return;
            default:
        }
    };

    channel = supabase.channel(channelName(normalized), {
        config: { broadcast: { self: false, ack: true } }
    }).on('broadcast', { event: EVENT }, message => handle(message?.payload));

    channel.subscribe(status => {
        if (closed) return;
        if (status === 'SUBSCRIBED') {
            ready = true;
            onStatus('ready', '');
            scheduleState();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            onStatus('reconnecting', 'Riconnessione del tavolo in corso…');
        } else if (status === 'CLOSED') {
            onStatus('closed', '');
        }
    });

    return {
        get ready() { return ready; },
        broadcast() { scheduleState(); },
        sendSecret() { if (state.cranium?.actorId) sendSecretTo(state.cranium.actorId); },
        sendStroke(points, newStroke) {
            const clean = sanitizeStroke(points, newStroke);
            if (!clean.points.length) return;
            sendPayload({ t: 'stroke', ...clean });
        },
        close() {
            if (closed) return;
            closed = true;
            clearTimeout(scheduleTimer);
            try { supabase.removeChannel(channel); } catch { /* già chiuso */ }
            onStatus('closed', '');
        }
    };
}

export function connectPartyClient({
    code, playerId = '', name = '', isTV = false,
    onState = () => {}, onSecret = () => {}, onStroke = () => {}, onStatus = () => {}, onFull = () => {}
}) {
    const normalized = normalizeCode(code);
    if (!isSupabaseConfigured || !supabase?.channel) {
        onStatus('unavailable', 'Il collegamento in tempo reale non è configurato.');
        return { sendAction() {}, sendStroke() {}, close() {}, get ready() { return false; } };
    }

    let closed = false;
    let ready = false;
    let lastStateAt = 0;
    let lastSeq = 0;
    let stateAtSend = 0;
    let actionCounter = 0;
    const tvId = `tv-${crypto.randomUUID?.() || Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    let channel;
    let helloTimer = null;
    let staleTimer = null;

    const sendPayload = payload => {
        if (closed || !channel) return;
        try {
            Promise.resolve(channel.send({ type: 'broadcast', event: EVENT, payload })).catch(() => {});
        } catch { /* riprovato dal prossimo hello */ }
    };

    const hello = () => {
        if (closed) return;
        if (isTV) sendPayload({ t: 'tv-hello', tvId });
        else if (playerId) sendPayload({ t: 'join', id: playerId, name });
    };

    const handle = payload => {
        if (closed || !payload || typeof payload !== 'object') return;
        if (payload.t === 'state' && payload.state) {
            const previousSeq = lastSeq;
            lastStateAt = Date.now();
            lastSeq = payload.state.seq || 0;
            if (previousSeq === 0) onStatus('connected', '');
            onState(payload.state);
            return;
        }
        if (payload.t === 'secret') {
            if (!isTV && payload.to && payload.to === playerId) onSecret(payload.secret, payload.turn, payload.category);
            return;
        }
        if (payload.t === 'stroke') {
            if (Array.isArray(payload.points) && payload.points.length) onStroke(payload.points, Boolean(payload.newStroke));
            return;
        }
        if (payload.t === 'full' && payload.to === playerId) {
            onFull();
        }
    };

    channel = supabase.channel(channelName(normalized), {
        config: { broadcast: { self: false, ack: true } }
    }).on('broadcast', { event: EVENT }, message => handle(message?.payload));

    channel.subscribe(status => {
        if (closed) return;
        if (status === 'SUBSCRIBED') {
            ready = true;
            hello();
            onStatus('connected', '');
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            onStatus('reconnecting', 'Connessione persa: mi ricollego…');
        } else if (status === 'CLOSED') {
            onStatus('closed', '');
        }
    });

    // Presence leggera: un hello periodico tiene aggiornato l'host e recupera
    // subito eventuali messaggi persi su 4G.
    helloTimer = setInterval(() => {
        if (closed) return;
        if (isTV) {
            if (!lastStateAt || Date.now() - lastStateAt > 2500) { hello(); onStatus('stale', 'Aspetto la stanza…'); }
            else if (Date.now() - lastStateAt > 6000) onStatus('lost', 'La TV non riceve più la stanza. Controlla il collegamento.');
        } else if (playerId) {
            hello();
        }
    }, 1500);

    staleTimer = setInterval(() => {
        if (closed || isTV) return;
        if (lastStateAt && Date.now() - lastStateAt > 6000) onStatus('lost', 'Host non raggiungibile: riprovo…');
        else if (lastStateAt) onStatus('connected', '');
    }, 1500);

    return {
        get ready() { return ready; },
        sendAction(action) {
            if (closed || isTV || !playerId) return;
            const aid = `${playerId}-${Date.now()}-${++actionCounter}`;
            const payload = { t: 'action', id: playerId, action: { ...action, aid } };
            const sentAtState = lastSeq;
            sendPayload(payload);
            // Un solo ritentativo se lo stato non si è mosso: il motore ignora i doppioni.
            setTimeout(() => {
                if (closed || lastSeq > sentAtState) return;
                sendPayload(payload);
            }, 1700);
        },
        sendStroke(points, newStroke) {
            if (closed || isTV || !playerId) return;
            sendPayload({ t: 'stroke', id: playerId, points, newStroke });
        },
        leave() {
            if (closed || isTV || !playerId) return;
            sendPayload({ t: 'leave', id: playerId });
        },
        close() {
            if (closed) return;
            closed = true;
            clearInterval(helloTimer);
            clearInterval(staleTimer);
            try { supabase.removeChannel(channel); } catch { /* già chiuso */ }
            onStatus('closed', '');
        }
    };
}
