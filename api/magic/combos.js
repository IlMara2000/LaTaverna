// Combo reali per un comandante Commander, lette dal database Commander Spellbook.
//
// Il browser non può chiamare backend.commanderspellbook.com: la risposta non
// porta header CORS, quindi la richiesta arriva sempre bloccata. Questa rotta fa
// da ponte sul server, dove CORS non c'entra, e restituisce solo i campi che
// servono al piano di build (nomi, identificativo Oracle, risultati della combo).
import { crossOriginForbidden, isSameOriginRequest, methodNotAllowed, sendJson } from '../_lib/http.js';

const SPELLBOOK = 'https://backend.commanderspellbook.com/variants/';
// L'interrogazione la costruisce il client: qui si accettano solo i caratteri
// che una ricerca Spellbook usa, così l'endpoint non diventa un proxy aperto.
const QUERY_OK = /^[A-Za-z0-9<>:=,"'’\-\s.,/+!()_]+$/;
const MAX_QUERY = 140;

const readQuery = request => {
    try {
        return new URL(String(request?.url || ''), 'http://localhost').searchParams.get('q') || '';
    } catch {
        return '';
    }
};

const slimVariant = variant => ({
    id: variant.id,
    identity: variant.identity || '',
    popularity: variant.popularity,
    uses: (variant.uses || []).map(use => ({
        card: {
            name: use?.card?.name || '',
            oracleId: use?.card?.oracleId || '',
            typeLine: use?.card?.typeLine || ''
        }
    })),
    produces: (variant.produces || []).map(item => ({ feature: { name: item?.feature?.name || '' } }))
});

export default async function handler(request, response) {
    // Le combo cambiano di rado: la cache tiene le richieste ripetute lontane
    // dal database (che consiglia di non superare poche richieste al secondo).
    response.setHeader('Cache-Control', 'public, max-age=600');
    if (request.method !== 'GET') return methodNotAllowed(response, ['GET']);
    if (!isSameOriginRequest(request)) return crossOriginForbidden(response);
    const query = readQuery(request).trim();
    if (query.length < 3 || query.length > MAX_QUERY || !QUERY_OK.test(query)) {
        return sendJson(response, 400, { ok: false, error: 'Interrogazione delle combo non valida.' });
    }
    try {
        const upstream = await fetch(`${SPELLBOOK}?limit=50&q=${encodeURIComponent(query)}`, {
            headers: { Accept: 'application/json' }
        });
        if (upstream.status === 429) {
            response.setHeader('Retry-After', '30');
            return sendJson(response, 429, { ok: false, error: 'Troppe richieste di combo: riprova tra poco.' });
        }
        if (!upstream.ok) return sendJson(response, 502, { ok: false, error: 'Combo non disponibili in questo momento.' });
        const payload = await upstream.json();
        return sendJson(response, 200, { ok: true, results: (payload?.results || []).slice(0, 50).map(slimVariant) });
    } catch {
        console.error('[api] /api/magic/combos: Commander Spellbook non raggiungibile');
        return sendJson(response, 502, { ok: false, error: 'Combo non disponibili in questo momento.' });
    }
}
