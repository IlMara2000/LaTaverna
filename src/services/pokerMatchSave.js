/**
 * La copia della partita di poker in corso, tenuta sul dispositivo.
 *
 * Se la pagina si ricarica o il telefono chiude la scheda, la partita non si
 * perde: riaprendo il gioco si riprende da dove era. Finita la partita la copia
 * si cancella, così un nuovo ingresso parte dalla schermata iniziale. Una copia
 * rotta o di un'altra versione si scarta invece di bloccare il tavolo.
 *
 * Vive in un servizio a parte perché la usano sia la vista del poker (che
 * salva) sia l'elenco Carte (che vuole sapere se c'è una partita da riaprire).
 */
export const POKER_MATCH_KEY = 'taverna:poker:match:v1';
// Versione 2: il tavolo ha più posti e ogni posto ha le sue carte.
export const POKER_MATCH_VERSION = 2;

/** Lo storage del dispositivo, o null se il browser lo nega. */
function safeStorage() {
    try {
        return globalThis.localStorage || null;
    } catch {
        return null;
    }
}

/** Una copia valida diventa la partita; tutto il resto è `null`. */
function readMatch(saved) {
    if (!saved || saved.version !== POKER_MATCH_VERSION) return null;
    const match = saved.match;
    if (!match || match.over || !match.hand) return null;
    if (!Array.isArray(match.stacks) || match.stacks.length < 2) return null;
    if (!match.stacks.every(Number.isFinite)) return null;
    if (!Array.isArray(match.hand.hole) || match.hand.hole.length !== match.stacks.length) return null;
    if (!Array.isArray(match.hand.board)) return null;
    if (!Number.isFinite(Number(match.level))) return null;
    return match;
}

/** Salva la partita in corso; se è finita cancella la copia. */
export function savePokerMatch(match) {
    if (!match || match.over) {
        clearPokerMatch();
        return;
    }
    const store = safeStorage();
    if (!store) return;
    try {
        store.setItem(POKER_MATCH_KEY, JSON.stringify({
            version: POKER_MATCH_VERSION,
            savedAt: Date.now(),
            match
        }));
    } catch {
        // Storage pieno: si continua senza copia.
    }
}

export function clearPokerMatch() {
    try {
        safeStorage()?.removeItem(POKER_MATCH_KEY);
    } catch {
        // Storage negato: non c'è niente da cancellare.
    }
}

/** La partita salvata e non ancora finita, oppure `null`. */
export function loadPokerMatch() {
    const store = safeStorage();
    if (!store) return null;
    let raw = null;
    try {
        raw = store.getItem(POKER_MATCH_KEY);
    } catch {
        return null;
    }
    if (!raw) return null;

    let saved = null;
    try {
        saved = JSON.parse(raw);
    } catch {
        saved = null;
    }
    const match = readMatch(saved);
    if (!match) clearPokerMatch();
    return match;
}

/** Vero se c'è una partita da riaprire senza aspettare un gesto. */
export function hasResumablePokerMatch() {
    return Boolean(loadPokerMatch());
}
