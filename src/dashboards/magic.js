import { renderCardSymbols } from '../services/cardSymbols.js';
import { isCommanderEligible, canPairCommanders } from './magicCommander.js';
import { buildWantlistExport, downloadWantlist } from '../services/magicWantlistExport.js';
import {oracleHeaders} from '../services/oracleClient.js';
import { rememberDestination, navigateTo } from '../services/appNavigation.js';
import { updateSidebarContext } from '../components/layout/Sidebar.js';
import { creaWorkerOcr, scanMagicCardPhotos, scanMagicDocument } from '../services/magicDocumentScan.js';
import { getMagicAccount, loadMagicLibrary, loadMagicShoppingSummary, loadPublicMagicShare, refreshMagicPrices, saveMagicLibrary } from '../services/magicLibrary.js';
import { getPreference, setPreference } from '../services/userPreferences.js';
import { unpricedCards } from '../services/magicShoppingList.js';
import { PRICE_AGE_MAX, PRICE_AGE_MIN, normalizePriceAge, resolvePriceAge } from '../services/priceAge.js';
import { MAGIC_DEMO_DECKS } from '../data/magicDemoDecks.js';
import './magic-viewer.css';

// Foto per volta dall'import in galleria: un mazzo intero sta largamente qui dentro.
const MAX_FOTO = 110;
const COLLECTION_KEY = 'taverna_magic_collection_v1';
const DECKS_KEY = 'taverna_magic_decks_v1';
const WANTLIST_KEY = 'taverna_magic_wantlist_v1';
// Filtro della collezione: nasconde le carte già usate in un mazzo della sezione Mazzi.
const HIDE_DECK_KEY = 'taverna_magic_hide_deck_cards_v1';
// I mazzi di esempio vengono aggiunti una volta sola, anche se l'utente cambia account.
const DEMO_SEED_KEY = 'taverna_magic_demo_decks_seeded_v1';
// Mazzi di esempio eliminati dall'utente: non tornano a ogni caricamento.
const DEMO_DISMISSED_KEY = 'taverna_magic_demo_decks_dismissed_v1';

/** Righe tipo «1 Giada, Font of Hope», senza le intestazioni di sezione. */
const parseDemoDecklist = source => String(source || '')
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !/^(deck|commander|sideboard|maybeboard)$/i.test(line))
    .map(line => {
        const match = line.match(/^(\d+)\s+(.+)$/);
        return match ? { quantity: Math.min(99, Math.max(1, Number(match[1]) || 1)), name: match[2].trim() } : null;
    })
    .filter(Boolean);
// Soglia dell'avviso "prezzi vecchi": la scelta dell'utente (campo in lista acquisti,
// preferenza magic_price_max_age_days) vince sempre; senza scelta vale
// VITE_PRICE_MAX_AGE_DAYS impostata al build. Il modulo è src/services/priceAge.js.
const PRICE_AGE_KEY = 'magic_price_max_age_days';
const PRICE_AGE_LOCAL_KEY = 'taverna_magic_price_age_v1';
const readPriceAge = () => resolvePriceAge({
    envValue: import.meta.env.VITE_PRICE_MAX_AGE_DAYS,
    storedValue: localStorage.getItem(PRICE_AGE_LOCAL_KEY)
});
// Valuta dei totali: prima l'euro vinceva sempre, anche per chi compra in dollari.
// Ora è una preferenza dell'utente, salvata come la soglia dei prezzi vecchi.
const PRICE_CURRENCY_KEY = 'magic_price_currency';
const PRICE_CURRENCY_LOCAL_KEY = 'taverna_magic_price_currency_v1';
const PRICE_CURRENCY_OPTIONS = ['eur', 'usd'];
const PRICE_CURRENCY_LABEL = { eur: 'Euro (€)', usd: 'Dollaro ($)' };
const readPriceCurrency = () => {
    const stored = String(localStorage.getItem(PRICE_CURRENCY_LOCAL_KEY) || '').toLowerCase();
    return PRICE_CURRENCY_OPTIONS.includes(stored) ? stored : 'eur';
};
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char]);
const id = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const read = key => { try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch { return []; } };
const save = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().trim();

const face = card => card.image_uris?.normal || card.card_faces?.[0]?.image_uris?.normal || card.image || '';
const summary = card => ({
    id: card.id, name: card.name, image: face(card), manaCost: card.mana_cost || card.card_faces?.[0]?.mana_cost || card.manaCost || '',
    typeLine: card.type_line || card.card_faces?.map(item => item.type_line).filter(Boolean).join(' // ') || card.typeLine || '',
    oracleText: card.oracle_text || card.card_faces?.map(item => item.oracle_text).filter(Boolean).join('\n//\n') || card.oracleText || '',
    printedText: card.printed_text || card.card_faces?.map(item => item.printed_text).filter(Boolean).join('\n//\n') || card.printedText || '',
    printedName: card.printed_name || card.printedName || '', language: card.lang || card.language || 'en', oracleId: card.oracle_id || card.oracleId || '',
    set: card.set_name || card.set || '', rarity: card.rarity || '', quantity: Math.max(1, Number(card.quantity) || 1), cmc: card.cmc || 0,
    colorIdentity: card.color_identity || card.card_faces?.flatMap(face => face.color_identity || []).filter(Boolean) || card.colorIdentity || [],
    colors: card.colors || card.card_faces?.flatMap(face => face.colors || []).filter(Boolean) || card.colors || []
});

async function lookupExactCards(names) {
    const found = new Map();
    for (let offset = 0; offset < names.length; offset += 75) {
        const identifiers = names.slice(offset, offset + 75).map(item => ({ name: item.name }));
        const response = await fetch('https://api.scryfall.com/cards/collection', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifiers })
        });
        if (!response.ok) throw new Error('Catalogo carte temporaneamente non disponibile. Riprova tra poco.');
        const payload = await response.json();
        for (const card of payload.data || []) found.set(normalize(card.name), card);
    }
    return names.map(item => ({ ...item, card: found.get(normalize(item.name)) || null }));
}

async function getLocalizedText(card) {
    if (card.printedText && card.language === 'it') return { text: card.printedText, translated: false };
    if (card.id) {
        try {
            let oracleId = card.oracleId;
            if (!oracleId) {
                const canonical = await fetch(`https://api.scryfall.com/cards/${encodeURIComponent(card.id)}`);
                if (canonical.ok) oracleId = (await canonical.json()).oracle_id;
            }
            if (!oracleId) throw new Error('ID Oracle non disponibile');
            const query = `oracleid:${oracleId} lang:it`;
            const response = await fetch(`https://api.scryfall.com/cards/search?q=${encodeURIComponent(query)}&unique=prints&order=released&dir=desc`);
            if (response.ok) {
                const data = await response.json();
                const printing = data.data?.find(item => item.lang === 'it' && (item.printed_text || item.card_faces?.some(part => part.printed_text)));
                const text = printing?.printed_text || printing?.card_faces?.map(part => part.printed_text).filter(Boolean).join('\n//\n');
                if (text) return { text, name: printing.printed_name || '', translated: false };
            }
        } catch { /* translation fallback below */ }
    }
    const response = await fetch('/api/magic/translate', {
        method: 'POST', headers: await oracleHeaders(),
        body: JSON.stringify({ name: card.name, typeLine: card.typeLine, text: card.oracleText })
    });
    if (!response.ok) throw new Error('Traduzione italiana non disponibile. Mostro il testo originale.');
    const data = await response.json();
    return { text: data.translation, name: '', translated: true };
}

export function showMagicDashboard(container, options = {}) {
    const shareParams = new URLSearchParams(location.search);
    const sharedCollectionId = shareParams.get('magic-collection'), sharedDeckId = shareParams.get('magic-deck');
    if (sharedCollectionId || sharedDeckId) { renderShare(container, { collectionId: sharedCollectionId, deckId: sharedDeckId }); return; }
    window.__magicCleanup?.(); updateSidebarContext('magic'); rememberDestination('magic', options);

    let cards = read(COLLECTION_KEY), decks = read(DECKS_KEY).map(deck => ({ ...deck, commanders: deck.commanders || [] })), wantlist = read(WANTLIST_KEY);
    let tab = options.tab === 'wantlist' ? 'wantlist' : ['collezione','mazzi'].includes(options.tab) ? options.tab : 'collezione';
    let activeDeckId = decks[0]?.id || '';
    let exportLanguage = 'it', exportFormat = 'txt';
    let filter = '', notice = '', pending = [], busy = false, cloudUserId = null, disposed = false, modalCard = null;
    let hideDeckCards = localStorage.getItem(HIDE_DECK_KEY) === '1';
    let priceSummary = null;
    let priceMaxAgeDays = readPriceAge();
    let priceCurrency = readPriceCurrency();
    let priceBusy = false;
    let priceCooldownUntil = 0, priceTicker = null, priceAgeSaveTimer = null;
    // Chiusura della fotocamera (ferma lo stream e il worker OCR): serve al
    // rientro dalla schermata, che non deve lasciare la fotocamera accesa.
    let cameraStop = null;
    let cloudQueue = Promise.resolve(), searchResults = [], commanderSearchResults = [], deckFilter = '';
    const priceCooldownLeft = () => Math.max(0, Math.ceil((priceCooldownUntil - Date.now()) / 1000));
    const priceButtonLabel = () => {
        if (priceBusy) return 'Aggiorno…';
        const left = priceCooldownLeft();
        return left > 0 ? `Attendi ${left}s` : 'Aggiorna prezzi';
    };
    const stopPriceTicker = () => { if (priceTicker) { clearInterval(priceTicker); priceTicker = null; } };
    const paintPriceButton = () => {
        const button = container.querySelector('#mv-price-refresh');
        if (!button) return;
        button.textContent = priceButtonLabel();
        button.disabled = priceBusy || priceCooldownLeft() > 0;
    };
    // Il conto alla rovescia tocca solo l'etichetta del pulsante: un render
    // completo ogni secondo ricostruirebbe la pagina senza motivo.
    const startPriceTicker = () => {
        stopPriceTicker();
        if (priceCooldownLeft() <= 0) return;
        priceTicker = setInterval(() => {
            if (disposed) { stopPriceTicker(); return; }
            if (priceCooldownLeft() <= 0) { stopPriceTicker(); paintPriceButton(); return; }
            paintPriceButton();
        }, 1000);
    };
    let selecting = false, selected = new Set(), pressTimer = null, suppressClickUntil = 0, undoRemoval = null, sheetExpanded = false, focusClose = false;
    const clearPress = () => { clearTimeout(pressTimer); pressTimer = null; };
    const toggleSelection = cardId => { selected.has(cardId) ? selected.delete(cardId) : selected.add(cardId); render(); };
    const browseList = () => {
        const matches = card => normalize(`${card.name} ${card.printedName}`).includes(normalize(filter));
        if (tab === 'wantlist') return wantlist.filter(matches);
        if (tab === 'mazzi') {
            const deck = decks.find(item => item.id === activeDeckId) || decks[0];
            const cardMap = byId();
            return (deck?.cards || []).map(entry => ({ ...cardMap.get(String(entry.cardId)), quantity: entry.quantity })).filter(card => card.id && matches(card));
        }
        return cards.filter(matches);
    };
    const browseCard = direction => {
        const list = browseList();
        const index = list.findIndex(card => String(card.id) === String(modalCard?.id));
        const next = list[index + direction];
        if (next) void openCard(next);
    };

    const persist = ({ keepUndo = false } = {}) => {
        if (!keepUndo) undoRemoval = null;
        save(COLLECTION_KEY, cards); save(DECKS_KEY, decks); save(WANTLIST_KEY, wantlist);
        if (cloudUserId) {
            const userId = cloudUserId;
            cloudQueue = cloudQueue.catch(() => {}).then(() => saveMagicLibrary({ userId, cards, decks, wantlist }));
            cloudQueue.catch(error => { if (!disposed) setNotice(`Salvato sul dispositivo. Sincronizzazione: ${error.message}`); });
        }
    };
    const setNotice = value => { notice = value || ''; const node = container.querySelector('#magic-viewer-notice'); if (node) node.textContent = notice; };
    const byId = () => new Map(cards.map(card => [String(card.id), card]));
    // Copie impegnate per carta su tutti i mazzi: il comandante conta una volta.
    const deckUsage = () => {
        const used = new Map();
        for (const deck of decks) {
            for (const entry of deck.cards || []) {
                const id = String(entry.cardId);
                used.set(id, (used.get(id) || 0) + (Number(entry.quantity) || 1));
            }
            for (const id of deck.commanders || []) {
                used.set(String(id), (used.get(String(id)) || 0) + 1);
            }
        }
        return used;
    };
    const residualCopies = (card, used) => (Number(card.quantity) || 1) - (used.get(String(card.id)) || 0);

    // Mazzi di esempio (Giada e gli altri): le carte entrano anche nella collezione,
    // così il filtro «nascondi carte nei mazzi» le può togliere dalla vista.
    // Le copie in collezione devono bastare al mazzo più esigente: una Plains
    // usata 32 volte in un mazzo non basta averla ×4. Si confronta per carta.
    const topUpDemoDecks = () => {
        let changed = false;
        for (const deck of decks.filter(item => MAGIC_DEMO_DECKS.some(demo => demo.name === item.name))) {
            // Il comandante sta nella sua zona: se è anche fra le carte del mazzo
            // il totale supera le 100 e il match non parte.
            const commanders = new Set((deck.commanders || []).map(String));
            const withoutCommander = (deck.cards || []).filter(entry => !commanders.has(String(entry.cardId)));
            if (withoutCommander.length !== (deck.cards || []).length) { deck.cards = withoutCommander; changed = true; }
            for (const entry of deck.cards || []) {
                const card = cards.find(item => String(item.id) === String(entry.cardId));
                if (!card) continue;
                const need = Math.max(1, Number(entry.quantity) || 1);
                if ((Number(card.quantity) || 1) < need) { card.quantity = need; changed = true; }
            }
        }
        if (changed) persist();
        return changed;
    };

    const dismissedDemoDecks = () => {
        try { return JSON.parse(localStorage.getItem(DEMO_DISMISSED_KEY) || '[]'); } catch { return []; }
    };

    const seedDemoDecks = async ({ announce = false, restore = false } = {}) => {
        if (busy || disposed) return;
        const dismissed = restore ? [] : dismissedDemoDecks();
        const missing = MAGIC_DEMO_DECKS.filter(demo => !decks.some(deck => deck.name === demo.name) && !dismissed.includes(demo.name));
        if (!missing.length) { localStorage.setItem(DEMO_SEED_KEY, '1'); if (topUpDemoDecks()) render(); return; }
        busy = true;
        if (announce) setNotice('Preparo i mazzi di esempio…');
        try {
            const parsed = missing.map(demo => ({ demo, entries: parseDemoDecklist(demo.source) }));
            // Per nome si tiene la quantità più alta fra i mazzi: il catalogo
            // restituisce una sola stampa e la collezione deve coprirla.
            const needed = new Map();
            for (const { entries } of parsed) {
                for (const entry of entries) {
                    const key = normalize(entry.name);
                    const current = needed.get(key);
                    needed.set(key, { name: entry.name, quantity: Math.max(current?.quantity || 1, entry.quantity) });
                }
            }
            const resolved = await lookupExactCards([...needed.values()]);
            const byName = new Map(resolved.filter(item => item.card).map(item => [normalize(item.name), item.card]));
            let addedCards = 0;
            for (const entry of needed.values()) {
                const found = byName.get(normalize(entry.name));
                if (!found) continue;
                const mapped = summary(found);
                const existing = cards.find(card => String(card.id) === String(mapped.id));
                if (existing) existing.quantity = Math.max(Number(existing.quantity) || 1, entry.quantity);
                else { cards.push({ ...mapped, quantity: entry.quantity }); addedCards += 1; }
            }
            let giadaDeck = null;
            for (const { demo, entries } of parsed) {
                // Il comandante non si conta due volte: 99 carte + comandante = 100.
                const deckCards = entries
                    .filter(entry => normalize(entry.name) !== normalize(demo.commander))
                    .map(entry => ({ cardId: byName.get(normalize(entry.name))?.id, quantity: entry.quantity }))
                    .filter(entry => entry.cardId);
                const commander = byName.get(normalize(demo.commander));
                const deck = { id: id(), name: demo.name, cards: deckCards, commanders: commander ? [String(commander.id)] : [] };
                decks.push(deck);
                if (/Giada/i.test(demo.commander)) giadaDeck = deck;
            }
            if (giadaDeck) activeDeckId = giadaDeck.id;
            localStorage.setItem(DEMO_SEED_KEY, '1');
            topUpDemoDecks();
            persist();
            if (!disposed) {
                render();
                setNotice(`${parsed.length} mazzi di esempio aggiunti con ${addedCards} carte nuove in collezione.`);
            }
        } catch (error) {
            if (!disposed) setNotice(`Mazzi di esempio non aggiunti: ${error.message}`);
        } finally {
            busy = false;
        }
    };
    const CARD_CACHE_KEY = 'taverna_magic_card_details_v1';
    const hydrateCollection = async () => {
        let cache = {};
        try { cache = JSON.parse(localStorage.getItem(CARD_CACHE_KEY) || '{}'); } catch { cache = {}; }
        const missing = cards.filter(card => !card.colorIdentity?.length || !card.colors?.length);
        const ids = [...new Set(missing.map(card => card.id).filter(Boolean))];
        for (let offset = 0; offset < ids.length; offset += 75) {
            const identifiers = ids.slice(offset, offset + 75).map(id => ({ id }));
            try {
                const response = await fetch('https://api.scryfall.com/cards/collection', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifiers }) });
                if (!response.ok) continue;
                const payload = await response.json();
                for (const card of payload.data || []) {
                    cache[card.id] = { ...(cache[card.id] || {}), colors: card.colors || [], colorIdentity: card.color_identity || [] };
                }
                localStorage.setItem(CARD_CACHE_KEY, JSON.stringify(cache));
            } catch { /* offline: keep saved data */ }
        }
        let changed = false;
        cards = cards.map(card => {
            const details = cache[card.id] || {};
            const newCI = card.colorIdentity?.length ? card.colorIdentity : (details.colorIdentity || []);
            const newColors = card.colors?.length ? card.colors : (details.colors || []);
            if (newCI !== card.colorIdentity || newColors !== card.colors) changed = true;
            return { ...card, colorIdentity: newCI, colors: newColors };
        });
        if (changed) { save(COLLECTION_KEY, cards); render(); }
    };
    const searchScryfall = async query => {
        if (query.length < 2) return [];
        try {
            const response = await fetch(`https://api.scryfall.com/cards/search?q=${encodeURIComponent(`name:${query}`)}&unique=cards&order=name`);
            if (!response.ok) return [];
            return (await response.json()).data || [];
        } catch {
            return null;
        }
    };
    const priceNotice = () => {
        if (!priceSummary) return '';
        // Vale la valuta scelta dall'utente. Se lì non c'è nessun prezzo ma nell'altra sì,
        // si mostra l'altra dicendolo: un totale a zero farebbe credere che i prezzi
        // manchino, quando invece esistono in un'altra valuta.
        const priced = { eur: Number(priceSummary.priced_lines_eur || 0), usd: Number(priceSummary.priced_lines_usd || 0) };
        const otherCurrency = priceCurrency === 'eur' ? 'usd' : 'eur';
        const switchedCurrency = priced[priceCurrency] === 0 && priced[otherCurrency] > 0;
        const currency = switchedCurrency ? otherCurrency : priceCurrency;
        const status = priceSummary[`status_${currency}`];
        if (!status || status === 'vuota') return '';
        const total = Number(priceSummary[`total_${currency}`] || 0);
        const unpriced = Number(priceSummary[`unpriced_copies_${currency}`] || 0);
        const updated = priceSummary.prices_updated_at ? new Date(priceSummary.prices_updated_at) : null;
        const days = updated ? Math.floor((Date.now() - updated.getTime()) / 86400000) : null;
        const stale = priceMaxAgeDays > 0 && days !== null && days > priceMaxAgeDays;
        const money = new Intl.NumberFormat('it-IT', { style: 'currency', currency: currency === 'eur' ? 'EUR' : 'USD' });
        const when = updated ? updated.toLocaleDateString('it-IT', { day: '2-digit', month: 'long', year: 'numeric' }) : '';
        // L'elenco è completo, così si vede sempre quali carte mancano di prezzo.
        // I nomi aprono la carta, quindi il testo è già scappato qui e il banner non
        // passa da un secondo esc che stamperebbe i pulsanti come testo.
        const unpricedList = unpricedCards(priceSummary.lines, currency);
        const unpricedLabel = unpricedList
            .map(card => `<button type="button" class="mv-price-card" data-open-unpriced="${esc(card.cardId)}">${esc(card.name)}</button>`)
            .join(', ');
        const parts = [];
        if (switchedCurrency) parts.push(`Nessun prezzo in ${priceCurrency === 'eur' ? 'euro' : 'dollari'}: mostro il totale in ${currency === 'eur' ? 'euro' : 'dollari'}.`);
        if (status === 'senza_prezzi') parts.push(`Nessun prezzo disponibile per queste carte: il totale non è calcolabile.${unpricedLabel ? ` Senza prezzo: ${unpricedLabel}.` : ''}`);
        else if (status === 'parziale') parts.push(`Totale parziale: ${esc(money.format(total))}, ${unpriced} ${unpriced === 1 ? 'copia' : 'copie'} senza prezzo non conteggiate.${unpricedLabel ? ` Mancano: ${unpricedLabel}.` : ''}`);
        else parts.push(`Totale ${esc(money.format(total))}.`);
        if (stale) parts.push(`Prezzi aggiornati al ${esc(when)}, ${days} giorni fa: ricontrollali prima di comprare.`);
        else if (updated) parts.push(`Prezzi aggiornati al ${esc(when)}.`);
        const warning = status !== 'completa' || stale;
        return `<p class="mv-price ${warning ? 'is-warning' : ''}" role="status">${parts.join(' ')}</p>`;
    };
    const loadPriceAgePreference = async () => {
        try {
            const stored = normalizePriceAge(await getPreference(PRICE_AGE_KEY, priceMaxAgeDays));
            if (stored !== null) {
                localStorage.setItem(PRICE_AGE_LOCAL_KEY, String(stored));
                return stored;
            }
        } catch {
            // Offline: vale la scelta salvata sul dispositivo.
        }
        return priceMaxAgeDays;
    };
    // Un campo numerico cambia a ogni cifra: si salva sul profilo quando la
    // digitazione si ferma, mentre sul dispositivo il valore è già aggiornato.
    const savePriceAgePreference = value => {
        clearTimeout(priceAgeSaveTimer);
        priceAgeSaveTimer = setTimeout(() => {
            void (async () => {
                try {
                    const result = await setPreference(PRICE_AGE_KEY, value);
                    if (!disposed && result?.error) setNotice(`Soglia salvata sul dispositivo. Sincronizzazione: ${result.error.message}`);
                } catch {
                    // Offline: resta la scelta locale.
                }
            })();
        }, 600);
    };
    const loadPriceCurrencyPreference = async () => {
        try {
            const stored = String(await getPreference(PRICE_CURRENCY_KEY, priceCurrency) || '').toLowerCase();
            if (PRICE_CURRENCY_OPTIONS.includes(stored)) {
                localStorage.setItem(PRICE_CURRENCY_LOCAL_KEY, stored);
                return stored;
            }
        } catch {
            // Offline: vale la scelta salvata sul dispositivo.
        }
        return priceCurrency;
    };
    const refreshPrices = async () => {
        if (priceBusy || priceCooldownLeft() > 0) return;
        if (!cloudUserId) { setNotice('Accedi per aggiornare i prezzi delle carte.'); return; }
        if (!wantlist.length) { setNotice('Aggiungi almeno una carta alla wantlist per aggiornare i prezzi.'); return; }
        priceBusy = true; render(); setNotice('Scarico i prezzi delle carte in lista…');
        try {
            const result = await refreshMagicPrices(wantlist.map(card => card.id));
            await refreshPriceSummary();
            const parts = [`Prezzi aggiornati per ${result.updated} ${result.updated === 1 ? 'stampa' : 'stampe'}`];
            if (result.notFound) parts.push(`${result.notFound} non trovate nel catalogo`);
            setNotice(`${parts.join(' · ')}.`);
        } catch (error) {
            await refreshPriceSummary();
            if (error.status === 429 && error.retryAfterSeconds > 0) {
                priceCooldownUntil = Date.now() + error.retryAfterSeconds * 1000;
                setNotice(error.message);
            } else {
                setNotice(`Prezzi non aggiornati: ${error.message}`);
            }
        } finally {
            priceBusy = false;
            if (!disposed) render();
            startPriceTicker();
        }
    };
    const refreshPriceSummary = async () => {
        if (!cloudUserId || disposed) return;
        try {
            const summary = await loadMagicShoppingSummary(cloudUserId);
            if (disposed) return;
            priceSummary = summary;
            render();
        } catch {
            // L'avviso è un extra: senza risposta del server la lista resta utilizzabile.
        }
    };
    const cardTile = (card, area) => `<article class="mv-card ${area === 'collection' && selected.has(String(card.id)) ? 'is-selected' : ''}" data-card-id="${esc(card.id)}">
        <button class="mv-card-open" type="button" ${area === 'collection' && selecting ? `aria-pressed="${selected.has(String(card.id))}"` : ''} data-open-card="${esc(card.id)}" aria-label="${area === 'collection' && selecting ? 'Seleziona' : 'Apri'} ${esc(card.name)}">
          <span class="mv-art">${card.image ? `<img src="${esc(card.image)}" alt="${esc(card.name)}" loading="lazy">` : '<span class="mv-no-art">Carta</span>'}</span>
          <span class="mv-card-meta"><strong>${esc(card.printedName || card.name)}</strong><small>${renderCardSymbols(card.manaCost)} · ${esc(card.typeLine)}</small><span>×${Math.max(1, Number(card.quantity) || 1)}</span></span>
        </button>
        ${area === 'collection' && selecting ? `<span class="mv-selection-dot" aria-hidden="true">${selected.has(String(card.id)) ? '✓' : ''}</span>` : ''}
        <button type="button" ${area === 'collection' && selecting ? 'hidden' : ''} class="mv-want ${wantlist.some(item => String(item.id) === String(card.id)) ? 'is-wanted' : ''}" data-want="${esc(card.id)}" aria-label="${wantlist.some(item => String(item.id) === String(card.id)) ? 'Rimuovi dalla' : 'Aggiungi alla'} wantlist">${wantlist.some(item => String(item.id) === String(card.id)) ? '◆' : '◇'}</button>
        ${area === 'wantlist' ? `<button type="button" class="mv-remove" data-remove-want="${esc(card.id)}">Rimuovi</button>` : ''}
      </article>`;

    const render = () => {
        if (disposed) return;
        const used = deckUsage();
        const nameMatch = card => normalize(`${card.name} ${card.printedName}`).includes(normalize(filter));
        // Con il filtro attivo restano solo le copie che nessun mazzo usa;
        // la tessera mostra quelle libere, non il totale posseduto.
        const visible = cards
            .filter(card => nameMatch(card) && (!hideDeckCards || residualCopies(card, used) > 0))
            .map(card => (hideDeckCards ? { ...card, quantity: residualCopies(card, used) } : card));
        const hiddenByDecks = cards.filter(card => residualCopies(card, used) <= 0).length;
        const wanted = wantlist.filter(card => normalize(`${card.name} ${card.printedName}`).includes(normalize(filter)));
        const activeDeck = decks.find(deck => deck.id === activeDeckId) || decks[0];
        const cardMap = byId();
        const deckCards = activeDeck ? activeDeck.cards.map(entry => ({ ...cardMap.get(String(entry.cardId)), quantity: entry.quantity })).filter(card => card.id) : [];
        // Filtro indicizzato sul mazzo aperto: cerca solo tra le carte già nel mazzo,
        // senza pescare nella collezione né negli altri mazzi.
        const deckFilterQuery = normalize(deckFilter);
        const deckMatchesFilter = card => !deckFilterQuery || normalize(`${card.printedName || ''} ${card.name}`).includes(deckFilterQuery);
        const commanderCards = activeDeck ? activeDeck.commanders.map(id => cardMap.get(String(id))).filter(Boolean) : [];
        // Senza comandante il match non può partire: al posto del pulsante si spiega
        // perché, invece di lasciare un pulsante che sembra premibile.
        const playControl = !activeDeck
            ? '<button class="mv-text-button" id="mv-play-deck" type="button" disabled>Avvia match</button>'
            : commanderCards.length
                ? '<button class="mv-text-button" id="mv-play-deck" type="button">Avvia match</button>'
                : '<span class="mv-play-blocked" role="note">Avvia match bloccato: aggiungi un comandante al mazzo.</span>';
        // Un mazzo senza comandante non è giocabile in Commander: l'avviso sta in cima
        // al riquadro del mazzo e porta subito alla ricerca del comandante.
        const commanderAlert = activeDeck && !commanderCards.length
            ? '<p class="mv-commander-alert" role="alert"><span>Questo mazzo non ha ancora un comandante: senza comandante non è giocabile in Commander.</span><button type="button" id="mv-set-commanders">Imposta il comandante</button></p>'
            : '';
        const commanderSection = activeDeck ? `<section class="mv-commanders"><div class="mv-panel-heading"><div><h3>Comandanti del mazzo <span>${commanderCards.length}/2</span></h3><p>Imposta il comandante, o la coppia di comandanti, del mazzo selezionato.</p></div></div><div class="mv-commander-list">${commanderCards.map(card => `<div class="mv-deck-card">${cardTile(card,'deck')}<div class="mv-quantity-tools"><button class="mv-text-button" type="button" data-remove-commander="${esc(card.id)}">Rimuovi</button></div></div>`).join('') || '<p class="mv-empty">Nessun comandante impostato: cerca una creatura leggendaria qui sotto.</p>'}</div>${commanderCards.length >= 2 ? '' : '<label class="mv-search"><span>⌕</span><input id="mv-commander-search" type="search" placeholder="Cerca un comandante…"></label>'}<div id="mv-commander-results" class="mv-search-results">${commanderSearchResults.map(card => `<button type="button" data-add-commander="${esc(card.id)}"><img src="${esc(face(card))}" alt=""><span>${esc(card.name)}</span><small>+ Aggiungi</small></button>`).join('')}</div></section>` : '';
        container.innerHTML = `<main class="magic-page magic-viewer">
          <div class="mv-platform-tools"><button type="button" data-mtcg-tool="mtcg">← MTCG</button><button type="button" data-mtcg-tool="cardCounter">Segnapunti</button><button type="button" data-mtcg-tool="proxyPrinter">MTG Proxy Printer</button></div><header class="mv-heading"><div><span class="mv-eyebrow">La Taverna · Archivio Magic</span><h1>Le tue carte</h1><p>Cerca, consulta e organizza la tua raccolta.</p><p class="legal-inline-note">Magic: The Gathering è un marchio di Wizards of the Coast. Dati e immagini da Scryfall; nessuna affiliazione.</p></div></header>
          <nav class="mv-tabs" aria-label="Sezioni Magic">
            <button type="button" data-tab="collezione" aria-selected="${tab==='collezione'}">Collezione <span>${cards.length}</span></button>
            <button type="button" data-tab="mazzi" aria-selected="${tab==='mazzi'}">Mazzi <span>${decks.length}</span></button>
            <button type="button" data-tab="wantlist" aria-selected="${tab==='wantlist'}">Wantlist <span>${wantlist.length}</span></button>
          </nav>
          <p id="magic-viewer-notice" class="mv-notice" aria-live="polite">${esc(notice)}</p>
          <p id="magic-gallery-progress" class="mv-notice mv-gallery-progress"${galleryState.count || galleryState.message ? '' : ' hidden'} aria-live="off">${galleryProgressHtml()}</p>
          ${tab === 'collezione' ? `<section class="mv-panel">
            <div class="mv-panel-heading"><div><h2>Collezione</h2><p>Apri una carta per leggere l’effetto. Il simbolo ◇ la aggiunge alla wantlist.</p></div><strong>${cards.reduce((sum,card)=>sum+(Number(card.quantity)||1),0)} carte</strong></div>
            <div class="mv-import"><div><h3>Aggiungi carte</h3><p>Carica una lista PDF, TXT o DOCX, fotografa una carta o prendi fino a ${MAX_FOTO} foto dalla galleria: si legge solo il nome.</p></div><div class="mv-import-actions"><label class="mv-file">Scegli file<input id="mv-file" type="file" accept=".pdf,.txt,.docx,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document"></label><span class="mv-import-photos"><button type="button" class="mv-file" id="mv-camera" aria-label="Fotografa una carta e leggine il nome"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 8h2.6l1.5-2.3h7.8L17.4 8H20a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 20 19H4a1.5 1.5 0 0 1-1.5-1.5v-8A1.5 1.5 0 0 1 4 8Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="12" cy="13.4" r="3.3" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>Fotocamera</button><label class="mv-file" id="mv-gallery"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3.5 5.5h17v13h-17z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="m5.5 16 4.2-4.6 3 3.2 2.4-2.5 4.4 3.9" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><circle cx="9" cy="9.3" r="1.4" fill="currentColor"/></svg>Galleria<input id="mv-photos" type="file" accept="image/*" multiple></label></span></div></div>
            <label class="mv-search"><span>⌕</span><input id="mv-filter" type="search" placeholder="Filtra le carte per nome…" value="${esc(filter)}"></label>
            <label class="mv-hide-deck"><input id="mv-hide-deck-cards" type="checkbox" ${hideDeckCards ? 'checked' : ''}> <span>Nascondi le carte già in un mazzo</span><small>${hiddenByDecks ? `${hiddenByDecks} ${hiddenByDecks === 1 ? 'carta' : 'carte'} senza copie libere` : 'tutte le copie sono libere'}</small></label>
            ${pending.length ? `<div class="mv-review"><h3>Controlla le carte trovate</h3><p>Verifica i nomi prima di salvarli; gli elementi in rosso non sono stati associati a una carta.</p>${pending.map((item,index)=>`<div class="mv-review-row"><label>${esc(item.name)} <small>×${item.quantity}</small><select data-resolve="${index}"><option value="">${item.card ? `Trovata: ${esc(item.card.name)}` : 'Scegli il risultato esatto'}</option>${(item.matches||[]).map(card=>`<option value="${esc(card.id)}">${esc(card.name)} · ${esc(card.set_name||card.set||'')}</option>`).join('')}</select></label><button type="button" class="mv-review-ignore" data-ignore="${index}">Ignora</button></div>`).join('')}<div class="mv-actions"><button type="button" class="mv-button" id="mv-confirm-import" ${pending.some(item=>!item.card)?'disabled':''}>Aggiungi carte selezionate</button><button type="button" class="mv-button mv-soft" id="mv-cancel-import">Annulla</button></div></div>` : ''}
            <div class="mv-selection-tools" aria-label="Gestisci collezione">
              <button type="button" class="mv-button" id="mv-delete-cards" ${selected.size ? '' : 'disabled'}>Cancella${selected.size ? ` (${selected.size})` : ''}</button>
              <button type="button" class="mv-button mv-soft" id="mv-select-mode">${selecting ? 'Fine selezione' : 'Seleziona carte'}</button>
              ${selecting ? '<button type="button" class="mv-button" id="mv-select-all">Seleziona tutti</button>' : ''}
              ${undoRemoval ? '<button type="button" class="mv-button" id="mv-undo-delete">Annulla eliminazione</button>' : ''}
              <small aria-live="polite">${selecting ? `${selected.size} selezionate · Elimina tutte le copie anche dai mazzi` : 'Tieni premuta una carta per selezionarla.'}</small>
            </div>
            <div class="mv-grid">${visible.map(card=>cardTile(card,'collection')).join('') || `<p class="mv-empty">${cards.length ? (hideDeckCards ? (filter ? 'Nessuna copia libera corrisponde alla ricerca: le copie di queste carte sono tutte nei mazzi.' : 'Tutte le copie sono impegnate nei mazzi. Libera una carta da un mazzo o disattiva il filtro per rivedere la collezione.') : 'Nessuna carta corrisponde alla ricerca.') : 'La collezione è vuota. Importa un PDF, TXT o DOCX per iniziare.'}</p>`}</div>
          </section>` : tab === 'mazzi' ? `<section class="mv-panel">
            <div class="mv-panel-heading"><div><h2>I tuoi mazzi</h2><p>Crea un mazzo dalle carte della collezione e gestiscine le copie.</p></div><div class="mv-panel-actions mv-deck-actions"><button type="button" class="mv-button" id="mv-new-deck">Nuovo mazzo</button><label class="mv-deck-filter"><span aria-hidden="true">⌕</span><input id="mv-deck-filter" type="search" value="${esc(deckFilter)}" placeholder="Cerca nel mazzo…" aria-label="Cerca una carta nel mazzo selezionato" autocomplete="off"></label></div></div>
            ${decks.length ? `<div class="mv-deck-layout"><aside class="mv-deck-list">${decks.map(deck=>`<button type="button" data-select-deck="${esc(deck.id)}" aria-current="${deck.id===activeDeck?.id}"><strong>${esc(deck.name)}</strong><small>${deck.cards.reduce((sum,item)=>sum+(Number(item.quantity)||1),0)} carte</small></button>`).join('')}</aside><div class="mv-deck-content"><div class="mv-deck-tools"><h3>${esc(activeDeck?.name||'')}</h3>${playControl}<button class="mv-text-button" id="mv-print-deck" type="button">Stampa proxy</button><button class="mv-text-button" id="mv-rename-deck" type="button">Rinomina</button><button class="mv-text-button" id="mv-delete-deck" type="button">Elimina</button></div>${commanderAlert}${commanderSection}<label class="mv-search"><span>⌕</span><input id="mv-deck-search" type="search" placeholder="Aggiungi una carta…"></label><div id="mv-search-results" class="mv-search-results">${searchResults.map(card=>`<button type="button" data-add-deck-card="${esc(card.id)}"><img src="${esc(face(card))}" alt=""><span>${esc(card.name)}</span><small>+ Aggiungi</small></button>`).join('')}</div><p class="mv-empty" id="mv-deck-filter-empty" ${deckFilterQuery && deckCards.length && !deckCards.some(deckMatchesFilter) ? '' : 'hidden'}>Nessuna carta di questo mazzo corrisponde alla ricerca.</p><div class="mv-deck-groups" id="mv-deck-groups">${[['Creature','Creature'],['Instant','Istantanei'],['Sorcery','Stregonerie'],['Artifact','Artefatti'],['Enchantment','Incantesimi'],['Planeswalker','Planeswalker'],['Battle','Battaglie'],['Land','Terre'],['Other','Altre carte']].map(([type,title])=>{const group=deckCards.filter(deckMatchesFilter).filter(c=>{const primary=['Land','Creature','Planeswalker','Battle','Artifact','Enchantment','Instant','Sorcery'].find(t=>c.typeLine?.includes(t))||'Other';return primary===type;});return group.length?`<section class="mv-deck-group"><h4>${title} <span>${group.reduce((sum,c)=>sum+c.quantity,0)}</span></h4><div class="mv-grid">${group.map(card=>`<div class="mv-deck-card" data-card-name="${esc(card.name)}">${cardTile(card,'deck')}<div class="mv-quantity-tools"><button data-deck-quantity="${esc(card.id)}" data-delta="-1" aria-label="Riduci copie di ${esc(card.name)}">−</button><span>${card.quantity}</span><button data-deck-quantity="${esc(card.id)}" data-delta="1" aria-label="Aumenta copie di ${esc(card.name)}">+</button></div></div>`).join('')}</div></section>`:'';}).join('')||(deckCards.length ? '' : '<p class="mv-empty">Questo mazzo è vuoto. Cerca una carta qui sopra.</p>')}</div></div></div>` : '<p class="mv-empty">Non hai ancora creato mazzi.</p>'}
          </section>` : `<section class="mv-panel"><div class="mv-panel-heading"><div><h2>Wantlist</h2><p>Le carte che vuoi trovare, pronte da esportare in italiano o inglese.</p></div><strong>${wantlist.length} carte</strong></div>${priceNotice()}<div class="mv-price-tools"><label class="mv-price-age">Avviso prezzi vecchi<input id="mv-price-age" type="number" inputmode="numeric" min="${PRICE_AGE_MIN}" max="${PRICE_AGE_MAX}" step="1" value="${priceMaxAgeDays}" aria-describedby="mv-price-age-hint">giorni <small id="mv-price-age-hint">0 = mai</small></label><label class="mv-price-age">Valuta dei totali<select id="mv-price-currency">${PRICE_CURRENCY_OPTIONS.map(code=>`<option value="${code}" ${code===priceCurrency?'selected':''}>${PRICE_CURRENCY_LABEL[code]}</option>`).join('')}</select></label><button type="button" class="mv-button mv-soft" id="mv-price-refresh" ${priceBusy || priceCooldownLeft() > 0 ? 'disabled' : ''}>${priceButtonLabel()}</button></div><label class="mv-search"><span>⌕</span><input id="mv-filter" type="search" placeholder="Filtra la wantlist…" value="${esc(filter)}"></label><div class="mv-export"><label>Lingua<select id="mv-export-language"><option value="it" ${exportLanguage === 'it' ? 'selected' : ''}>Italiano</option><option value="en" ${exportLanguage === 'en' ? 'selected' : ''}>English</option></select></label><label>Formato<select id="mv-export-format"><option value="txt" ${exportFormat === 'txt' ? 'selected' : ''}>TXT · lista</option><option value="csv" ${exportFormat === 'csv' ? 'selected' : ''}>CSV</option><option value="json" ${exportFormat === 'json' ? 'selected' : ''}>JSON</option><option value="pdf" ${exportFormat === 'pdf' ? 'selected' : ''}>PDF · lista</option></select></label><button type="button" class="mv-button" id="mv-export" ${wanted.length ? '' : 'disabled'}>Esporta ${wanted.length} carte</button><small>Esporta le carte mostrate. In italiano usa i nomi italiani disponibili, altrimenti conserva il nome originale. Funziona anche offline.</small></div><div class="mv-grid">${wanted.map(card=>cardTile(card,'wantlist')).join('') || '<p class="mv-empty">La wantlist è vuota. Nella collezione tocca il simbolo ◇ su una carta per aggiungerla.</p>'}</div></section>`}
          ${modalCard ? `<div class="mv-modal-backdrop" role="presentation"><section class="mv-modal" role="dialog" aria-modal="true" aria-labelledby="mv-modal-title"><button type="button" class="mv-modal-close" aria-label="Chiudi">×</button>${modalCard.image?`<img class="mv-modal-art" src="${esc(modalCard.image)}" alt="${esc(modalCard.name)}">`:''}<div class="mv-modal-copy"><div class="mv-sheet-grab" role="separator" aria-orientation="horizontal" aria-label="Trascina per mostrare tutti i dettagli della carta" tabindex="0"><span></span></div><div class="mv-sheet-body"><div class="mv-browse"><button type="button" data-browse="-1" aria-label="Carta precedente">←</button><span>Scorri per sfogliare</span><button type="button" data-browse="1" aria-label="Carta successiva">→</button></div><span class="mv-eyebrow">${renderCardSymbols(modalCard.manaCost)} · ${esc(modalCard.typeLine)}</span><h2 id="mv-modal-title">${esc(modalCard.printedName||modalCard.name)}</h2><p class="mv-modal-effect" id="mv-modal-effect">${renderCardSymbols(modalCard.localizedText || modalCard.printedText || modalCard.oracleText || 'Nessun testo disponibile.')}</p><small id="mv-modal-language">${modalCard.localizedText ? (modalCard.translated ? 'Traduzione italiana automatica' : 'Stampa italiana ufficiale') : 'Testo Oracle originale'}</small></div></div></section></div>` : ''}
        </main>`;
        bind();
    };

    const sheetLimits = modal => {
        const available = modal.clientHeight || window.innerHeight;
        // The drawer fills the space left under the card instead of leaving a band above it.
        const width = modal.clientWidth || window.innerWidth;
        const art = modal.querySelector('.mv-modal-art');
        const ratio = art?.naturalWidth ? art.naturalHeight / art.naturalWidth : 680 / 488;
        const card = Math.round(Math.max(0, width - 24) * ratio);
        const min = Math.round(Math.min(Math.max(152, available - 56 - card - 8), available * 0.55));
        return { min, max: Math.max(min, available - 56) };
    };
    const setCardSheet = open => {
        const modal = container.querySelector('.mv-modal');
        if (!modal || !sheetEnabled()) return;
        sheetExpanded = open;
        applySheet(modal, open ? sheetLimits(modal).max : sheetLimits(modal).min);
    };
    const applySheet = (modal, height) => {
        if (!modal) return;
        const copy = modal.querySelector('.mv-modal-copy');
        const { min, max } = sheetLimits(modal);
        // The stage above the drawer derives its height from the resting drawer height.
        modal.style.setProperty('--mv-sheet-min', `${min}px`);
        if (!copy) return;
        const value = Math.round(Math.min(max, Math.max(min, height)));
        copy.style.height = `${value}px`;
    };
    const sheetEnabled = () => window.matchMedia('(max-width:1024px)').matches;
    const onSheetResize = () => {
        const modal = container.querySelector('.mv-modal');
        if (!modal) return;
        const copy = modal.querySelector('.mv-modal-copy');
        if (!sheetEnabled()) {
            modal.style.removeProperty('--mv-sheet-min');
            if (copy) copy.style.removeProperty('height');
            return;
        }
        const { min, max } = sheetLimits(modal);
        applySheet(modal, sheetExpanded ? max : min);
    };
    const bindSheet = modal => {
        const copy = modal?.querySelector('.mv-modal-copy'), grab = modal?.querySelector('.mv-sheet-grab');
        if (!modal || !copy || !grab || !sheetEnabled()) return;
        const limits = () => sheetLimits(modal);
        const current = () => copy.getBoundingClientRect().height;
        applySheet(modal, sheetExpanded ? limits().max : limits().min);
        let drag = null;
        grab.addEventListener('pointerdown', event => {
            if (event.button !== 0) return;
            drag = { y: event.clientY, height: current(), moved: false };
            modal.classList.add('is-sheet-dragging');
            try { grab.setPointerCapture(event.pointerId); } catch { /* pointer already gone */ }
        });
        grab.addEventListener('pointermove', event => {
            if (!drag) return;
            const delta = drag.y - event.clientY;
            if (Math.abs(delta) > 5) drag.moved = true;
            applySheet(modal, drag.height + delta);
        });
        const finish = cancelled => {
            if (!drag) return;
            const moved = drag.moved;
            drag = null;
            modal.classList.remove('is-sheet-dragging');
            const { min, max } = limits();
            if (!cancelled) sheetExpanded = moved ? current() >= (min + max) / 2 : !sheetExpanded;
            applySheet(modal, sheetExpanded ? max : min);
        };
        grab.addEventListener('pointerup', () => finish(false));
        grab.addEventListener('pointercancel', () => finish(true));
        grab.addEventListener('keydown', event => {
            if (!['ArrowUp', 'ArrowDown', 'Enter', ' '].includes(event.key)) return;
            event.preventDefault(); event.stopPropagation();
            sheetExpanded = event.key === 'ArrowUp' ? true : event.key === 'ArrowDown' ? false : !sheetExpanded;
            applySheet(modal, sheetExpanded ? limits().max : limits().min);
        });
    };
    window.addEventListener('resize', onSheetResize);

    const closeCard = () => {
        const closingId = modalCard?.id;
        modalCard = null; render();
        if (closingId != null) container.querySelector(`[data-open-card="${CSS.escape(String(closingId))}"]`)?.focus();
    };
    const openCard = async card => {
        focusClose = true; modalCard = { ...card }; render();
        // A new card starts at the top of the drawer instead of keeping the previous scroll position.
        container.querySelector('.mv-sheet-body')?.scrollTo({ top: 0 });
        const textNode = container.querySelector('#mv-modal-effect'), languageNode = container.querySelector('#mv-modal-language');
        if (!textNode || !languageNode) return;
        textNode.textContent = 'Cerco la stampa italiana…';
        try {
            const localized = await getLocalizedText(card);
            if (modalCard?.id !== card.id) return;
            modalCard = { ...modalCard, localizedText: localized.text, translated: localized.translated };
            textNode.innerHTML = renderCardSymbols(localized.text); languageNode.textContent = localized.translated ? 'Traduzione italiana automatica' : 'Stampa italiana ufficiale';
        } catch {
            textNode.innerHTML = renderCardSymbols(card.printedText || card.oracleText || 'Nessun testo disponibile.');
            languageNode.textContent = card.printedText ? 'Testo della stampa italiana' : 'Testo Oracle originale · traduzione non disponibile';
        }
    };
    const toggleWant = card => {
        const exists = wantlist.some(item => String(item.id) === String(card.id));
        wantlist = exists ? wantlist.filter(item => String(item.id) !== String(card.id)) : [...wantlist, { ...card }];
        persist(); render(); setNotice(exists ? 'Carta rimossa dalla wantlist.' : 'Carta aggiunta alla wantlist.');
        void refreshPriceSummary();
    };

    // Nomi letti (da file o fotocamera) → carte del catalogo. Chi non ha una
    // corrispondenza esatta riceve i candidati simili, così la revisione può
    // correggere il nome invece di scartarlo.
    async function riconosciNomi(scanned) {
        const trovati = await lookupExactCards(scanned);
        const cercaCarte = async query => {
            const response = await fetch(`https://api.scryfall.com/cards/search?q=${encodeURIComponent(query)}&unique=cards&order=name`);
            return response.ok ? ((await response.json()).data || []).slice(0, 5) : [];
        };
        for (const entry of trovati) {
            if (entry.card) continue;
            entry.matches = await cercaCarte(`name:${entry.name}`);
            if (entry.matches.length) continue;
            // Le stampe italiane hanno il nome stampato in italiano: Scryfall le
            // conosce solo con lang:it.
            const italiane = await cercaCarte(`!"${entry.name}" lang:it`);
            if (italiane.length === 1) entry.card = italiane[0];
            else entry.matches = italiane.length ? italiane : await cercaCarte(`name:"${entry.name}" lang:it`);
            // Ancora niente: la ricerca fuzzy dà almeno una carta da scegliere,
            // così la riga di revisione non resta senza opzioni.
            if (!entry.card && !entry.matches.length) {
                const fuzzy = await fetch(`https://api.scryfall.com/cards/named?fuzzy=${encodeURIComponent(entry.name)}`);
                if (fuzzy.ok) entry.matches = [await fuzzy.json()];
            }
        }
        return trovati;
    }

    // Foto dalla galleria: una carta per foto, fino a MAX_FOTO. Il nome si legge
    // in locale (nessuna immagine caricata) e finisce nella stessa revisione
    // dell'import da file, così un tasto solo salva tutto in collezione.
    // Progresso: riga dedicata che resiste ai render successivi, quindi lo stato
    // vive qui e il render la ridisegna invece di azzerarla.
    const galleryState = { node: null, count: 0, total: 0, message: '' };
    const galleryProgressHtml = () => (galleryState.count || galleryState.message
        ? `${galleryState.message ? `<span aria-hidden="true">${esc(galleryState.message)}</span>` : ''}<strong aria-label="${galleryState.count} di ${galleryState.total}">${galleryState.count}/${galleryState.total}</strong>`
        : '');
    const setGalleryProgress = (count, total, message) => {
        galleryState.count = count; galleryState.total = total; galleryState.message = message;
        const node = container.querySelector('#magic-gallery-progress');
        galleryState.node = node;
        if (!node) return;
        node.classList.toggle('is-done', total > 0 && count >= total);
        node.setAttribute('aria-busy', String(total > 0 && count < total));
        if (count || message) node.removeAttribute('hidden');
        else node.setAttribute('hidden', 'hidden');
        node.innerHTML = galleryProgressHtml();
    };
    async function importPhotos(files) {
        if (busy || !files.length) return;
        const scelte = files.slice(0, MAX_FOTO);
        if (files.length > MAX_FOTO) setNotice(`Scelgo le prime ${MAX_FOTO} foto: oltre non è gestibile in una volta.`);
        busy = true;
        const totalSelezionate = scelte.length;
        setGalleryProgress(0, totalSelezionate, `Galleria: ${totalSelezionate} foto da leggere…`);
        try {
            const { cards: letti, unreadable } = await scanMagicCardPhotos(scelte, (msg) => {
                // Il messaggio del servizio resta l'avviso; se contiene il numero
                // della foto, aggiorno anche il contatore dedicato.
                const match = /^Leggo la foto (\d+) di (\d+)/.exec(msg || '');
                if (match) setGalleryProgress(Number(match[1]), Math.max(totalSelezionate, Number(match[2])), msg);
                setNotice(msg);
            });
            pending = [...pending, ...await riconosciNomi(letti)];
            render();
            const esatte = pending.filter(item => item.card).length, daAssociare = pending.length - esatte;
            setGalleryProgress(totalSelezionate, totalSelezionate, `Galleria: ${letti.length} letti, ${unreadable} senza nome`);
            setNotice(`Galleria: ${letti.length} nome${letti.length === 1 ? '' : 'i'} letti da ${totalSelezionate} foto${unreadable ? `, ${unreadable} senza nome leggibile` : ''}. ${esatte} carte riconosciute, ${daAssociare} da associare. Controlla e aggiungi alla collezione.`);
        } catch (error) {
            setGalleryProgress(0, totalSelezionate, `Galleria: errore — ${error.message}`);
            setNotice(`Galleria: errore — ${error.message}`);
        } finally {
            busy = false;
        }
    }

    async function importFile(file) {
        if (busy) return;
        busy = true; setNotice('Leggo il file…');
        try {
            const scanned = await scanMagicDocument(file, message => setNotice(message));
            if (!scanned.length) throw new Error('Non ho trovato nomi di carte nel file.');
            setNotice(`Cerco ${scanned.length} nomi esatti nel catalogo…`);
            pending = await riconosciNomi(scanned);
            render();
            setNotice(`Controlla i risultati: ${pending.filter(item=>item.card).length} esatti, ${pending.filter(item=>!item.card).length} da associare.`);
        } catch (error) { setNotice(error.message || 'Importazione non riuscita.'); }
        finally { busy = false; }
    }

    async function finishImport(makeDeck, deckName = '') {
        const accepted = pending.filter(item => item.card).map(item => ({ ...summary(item.card), quantity: item.quantity }));
        if (!accepted.length) { setNotice('Seleziona almeno una carta riconosciuta.'); return; }
        for (const card of accepted) {
            const existing = cards.find(item => String(item.id) === String(card.id));
            if (existing) existing.quantity = Math.min(99, existing.quantity + card.quantity);
            else cards.push(card);
        }
        if (makeDeck) {
            const deck = { id: id(), name: deckName.trim().slice(0,80) || 'Nuovo mazzo', cards: accepted.map(card=>({cardId:card.id,quantity:card.quantity})), commanders: [] };
            decks.push(deck); activeDeckId = deck.id; tab = 'mazzi';
        }
        pending = []; persist(); render(); setNotice(makeDeck ? 'Carte aggiunte alla collezione e salvate nel nuovo mazzo.' : 'Carte aggiunte alla collezione.');
    }

    /* ── fotocamera: il nome di una carta letto dal vivo ────────────────────
       Nessuna foto viene salvata e nessun riquadro viene trovato da solo: il
       riquadro giallo ha la forma della carta, e chi fotografa la fa entrare
       tutta lì dentro; la fascia verde copre la riga del nome. Si legge solo
       quella fascia, poi i candidati dello fuzzy di Scryfall si confermano a
       mano. Se il nome non si legge il riquadro resta aperto e si riprova. */
    const apriFotocamera = async () => {
        if (cameraStop) return;
        if (!navigator.mediaDevices?.getUserMedia) {
            setNotice('Questo browser non dà accesso alla fotocamera: usa l’import da file.');
            return;
        }
        const overlay = document.createElement('div');
        overlay.className = 'mv-camera';
        overlay.innerHTML = `
          <div class="mv-camera__box" role="dialog" aria-modal="true" aria-label="Leggi il nome di una carta con la fotocamera">
            <div class="mv-camera__stage">
              <video class="mv-camera__video" playsinline muted autoplay></video>
              <div class="mv-camera__guide" aria-hidden="true">
                <span class="mv-camera__title"></span>
                <span class="mv-camera__guide-label">Riempilo con la carta</span>
              </div>
            </div>
            <!-- La riga letta sta fuori dal video: sovrapposta al fotogramma
                 finiva sopra il bordo basso della carta e l'etichetta. -->
            <p class="mv-camera__letters" aria-live="polite"></p>
            <p class="mv-camera__hint" role="status">Fai entrare tutta la carta nel riquadro: la fascia verde deve coprire il titolo.</p>
            <div class="mv-camera__matches" hidden></div>
            <div class="mv-camera__actions">
              <button type="button" class="mv-button" data-camera-read>Leggi adesso</button>
              <button type="button" class="mv-button mv-soft" data-camera-retry hidden>Riprova</button>
              <button type="button" class="mv-text-button" data-camera-close>Chiudi</button>
            </div>
          </div>`;
        // Dentro #ui (dove vivono gli stili della pagina) ma fuori dal
        // contenitore: i ridisegni della collezione non spengono la fotocamera.
        (container.closest('#ui') || document.body).appendChild(overlay);
        const video = overlay.querySelector('video');
        const lettere = overlay.querySelector('.mv-camera__letters');
        const stato = overlay.querySelector('.mv-camera__hint');
        const leggiOra = overlay.querySelector('[data-camera-read]');
        const riprova = overlay.querySelector('[data-camera-retry]');
        const scelte = overlay.querySelector('.mv-camera__matches');
        let stream = null, worker = null, timer = null, fermo = false, letture = 0, ultimaRicerca = '';

        const onKey = evento => { if (evento.key === 'Escape') { evento.preventDefault(); stop(); } };
        const stop = () => {
            fermo = true;
            clearInterval(timer); timer = null;
            stream?.getTracks().forEach(traccia => traccia.stop());
            stream = null;
            void worker?.terminate(); worker = null;
            document.removeEventListener('keydown', onKey);
            overlay.remove();
            if (cameraStop === stop) cameraStop = null;
        };
        cameraStop = stop;
        document.addEventListener('keydown', onKey);
        const chiudi = overlay.querySelector('[data-camera-close]');
        chiudi.addEventListener('click', stop);
        chiudi.focus();

        // Solo la fascia del titolo dentro il riquadro carta: `object-fit: cover`
        // sposta il video, quindi la posizione va riportata ai pixel della camera.
        // Due cose misurate su carte vere (vedi docs/lettura-carta-da-foto.md):
        // 8% di respiro attorno alla riga, perché senza la modalità «una riga»
        // si perde fra bordo della carta e simbolo di mana, e la tela ferma a
        // ~900 px, perché con la camera vera il 4x fa glifi troppo grandi.
        const fotogramma = () => {
            const schermo = video.getBoundingClientRect();
            const larghezza = video.videoWidth || 1, altezza = video.videoHeight || 1;
            const scala = Math.max(schermo.width / larghezza, schermo.height / altezza);
            const offsetX = (schermo.width - larghezza * scala) / 2, offsetY = (schermo.height - altezza * scala) / 2;
            const guida = overlay.querySelector('.mv-camera__title').getBoundingClientRect();
            const respiro = 0.08;
            const margineX = guida.width * respiro, margineY = guida.height * respiro;
            const x = (guida.left - schermo.left - offsetX - margineX) / scala;
            const y = (guida.top - schermo.top - offsetY - margineY) / scala;
            const w = (guida.width + margineX * 2) / scala, h = (guida.height + margineY * 2) / scala;
            const ingrandimento = Math.min(4, Math.max(1, 900 / w));
            const tela = document.createElement('canvas');
            tela.width = Math.max(320, Math.round(w * ingrandimento));
            tela.height = Math.max(80, Math.round(h * ingrandimento));
            const contesto = tela.getContext('2d');
            contesto.fillStyle = '#fff';
            contesto.fillRect(0, 0, tela.width, tela.height);
            // Nome chiaro su plastica scura: più contrasto aiuta l’OCR.
            contesto.filter = 'grayscale(1) contrast(1.7)';
            contesto.drawImage(video, x, y, w, h, 0, 0, tela.width, tela.height);
            return tela;
        };

        const testoLetto = voce => String(voce || '')
            .replace(/[^\p{L}' ]/gu, ' ').replace(/\s+/g, ' ').trim()
            .split(' ').filter(parola => parola.length >= 2).slice(0, 6).join(' ').slice(0, 60);

        // Candidati da confermare: il nome letto non si aggiunge da solo, perché
        // una lettura sola sbaglia troppo spesso. La prima voce è la
        // corrispondenza esatta o lo fuzzy di Scryfall, le altre sono le simili.
        const mostraCandidati = async testo => {
            fermo = true;
            clearInterval(timer); timer = null;
            stato.textContent = `Cerco «${testo}» nel catalogo…`;
            const riprendi = messaggio => {
                stato.textContent = messaggio;
                fermo = false; letture = 0; ultimaRicerca = ''; riprova.hidden = false; leggiOra.disabled = false;
                scelte.hidden = true; scelte.innerHTML = '';
                clearInterval(timer);
                timer = setInterval(() => { void leggi(); }, 1200);
            };
            try {
                const trovati = await riconosciNomi([{ name: testo, quantity: 1 }]);
                const visti = new Set(), candidati = [];
                for (const card of [trovati[0]?.card, ...(trovati[0]?.matches || [])]) {
                    if (!card?.id || visti.has(card.id)) continue;
                    visti.add(card.id); candidati.push(card);
                    if (candidati.length >= 5) break;
                }
                if (!candidati.length) {
                    riprendi(`Non trovo «${testo}»: avvicina la carta, evita i riflessi e riprova.`);
                    return;
                }
                scelte.innerHTML = candidati.map((card, indice) => {
                    const nome = card.printedName || card.name;
                    const lingua = card.printedName && card.printedName !== card.name ? ` · ${card.name}` : '';
                    return `<button type="button" class="mv-camera__match" data-camera-match="${indice}"><strong>${esc(nome)}</strong><small>${esc(card.set_name || card.set || '')}${esc(lingua)}</small></button>`;
                }).join('');
                scelte.hidden = false;
                riprova.hidden = false;
                leggiOra.disabled = false;
                stato.textContent = `Ho letto «${testo}»: conferma la carta giusta.`;
                candidati.forEach((card, indice) => {
                    scelte.querySelector(`[data-camera-match="${indice}"]`).addEventListener('click', () => {
                        pending = [...pending, { name: card.name, quantity: 1, card }];
                        stop();
                        render();
                        setNotice(`Aggiunta «${card.printedName || card.name}»: controlla il risultato e salva in collezione.`);
                    });
                });
            } catch (errore) {
                riprendi(`Ricerca non riuscita (${errore.message}): riprova quando la rete torna.`);
            }
        };

        const leggi = async () => {
            if (!worker || fermo) return;
            leggiOra.disabled = true;
            try {
                const { data } = await worker.recognize(fotogramma(), {}, { blocks: true });
                if (fermo) return;
                // La fascia include anche il bordo della carta e un filo di
                // artwork: sull’artwork tesseract inventa righe a bassa
                // confidenza, quindi vale la riga più sicura, non la prima.
                const righe = (data.blocks || []).flatMap(blocco => blocco.paragraphs || []).flatMap(paragrafo => paragrafo.lines || []);
                const migliore = righe.filter(riga => /[\p{L}]{4,}/u.test(riga.text)).sort((a, b) => (b.confidence || 0) - (a.confidence || 0))[0];
                const testo = testoLetto(migliore?.text || data.text);
                lettere.textContent = testo || '···';
                if (!testo) {
                    stato.textContent = 'Non vedo il titolo: la fascia verde deve stare sulla riga del nome.';
                } else if (testo.length >= 4 && testo !== ultimaRicerca) {
                    ultimaRicerca = testo;
                    await mostraCandidati(testo);
                    return;
                } else {
                    stato.textContent = `Ho letto «${testo}»: inquadra il titolo intero dentro la fascia.`;
                }
                letture += 1;
                if (letture >= 10 && !fermo) {
                    riprova.hidden = false;
                    stato.textContent = 'Il nome resta poco leggibile: premi «Riprova» con più luce o usa l’import da file.';
                    clearInterval(timer); timer = null;
                }
            } catch (errore) {
                riprova.hidden = false;
                stato.textContent = `Lettura non riuscita: ${errore.message}. Riprova.`;
            } finally {
                if (!fermo) leggiOra.disabled = false;
            }
        };

        leggiOra.addEventListener('click', () => { void leggi(); });
        riprova.addEventListener('click', () => {
            fermo = false; letture = 0; ultimaRicerca = ''; riprova.hidden = true; leggiOra.disabled = false;
            scelte.hidden = true; scelte.innerHTML = '';
            clearInterval(timer); timer = setInterval(() => { void leggi(); }, 1200);
            void leggi();
        });

        try {
            stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        } catch (errore) {
            riprova.hidden = false;
            stato.textContent = errore?.name === 'NotAllowedError'
                ? 'Serve il permesso della fotocamera: consentilo dall’icona nella barra del browser, poi «Riprova».'
                : `Fotocamera non disponibile: ${errore.message || errore.name}.`;
            return;
        }
        video.srcObject = stream;
        await video.play().catch(() => { /* il primo fotogramma arriva comunque */ });
        stato.textContent = 'Preparo il riconoscimento…';
        try {
            // Lo stesso OCR dei PDF, su un blocco di testo: la modalità «una
            // riga» (7) si perdeva i titoli bianco su nero della carta vecchia.
            worker = await creaWorkerOcr(6);
            // Chiusa mentre il worker si caricava: va spento lo stesso.
            if (fermo) { void worker.terminate(); worker = null; return; }
            stato.textContent = 'Inquadra la riga con il nome: la lettura si ferma da sola.';
            timer = setInterval(() => { void leggi(); }, 1200);
            void leggi();
        } catch (errore) {
            riprova.hidden = false;
            stato.textContent = `Riconoscimento non disponibile: ${errore.message}.`;
        }
    };

    function bind() {
        container.querySelector('#mv-camera')?.addEventListener('click', () => void apriFotocamera());
        container.querySelectorAll('[data-mtcg-tool]').forEach(button=>button.onclick=()=>navigateTo(button.dataset.mtcgTool,container,{preset:'commander',returnTo:'magic'}));
        // Il mazzo attivo è anche quello che il tavolo propone all'avvio.
        const playDeck=container.querySelector('#mv-play-deck');
        if(playDeck)playDeck.onclick=()=>{const deck=decks.find(d=>d.id===activeDeckId)||decks[0];if(!deck){setNotice('Crea un mazzo dalla raccolta prima di avviare un match.');return;}if(!deck.commanders?.length){setNotice('Aggiungi un comandante al mazzo prima di avviare un match: in Commander serve sempre.');return;}localStorage.setItem('taverna_magic_match_deck',deck.id);void navigateTo('magicPlay',container);};
        const printDeck=container.querySelector('#mv-print-deck');
        if(printDeck)printDeck.onclick=()=>{const deck=decks.find(d=>d.id===activeDeckId)||decks[0],map=byId();const decklist=(deck?.cards||[]).map(e=>{const card=map.get(String(e.cardId));return card?`${e.quantity} ${card.name}`:'';}).filter(Boolean).join('\n');void navigateTo('proxyPrinter',container,{decklist});};
        container.querySelectorAll('[data-tab]').forEach(button => button.addEventListener('click', () => { tab = button.dataset.tab; filter = ''; deckFilter = ''; searchResults = []; commanderSearchResults = []; selecting = false; selected.clear(); clearPress(); render(); if (tab === 'wantlist') void refreshPriceSummary(); }));
        container.querySelector('#mv-file')?.addEventListener('change', event => { const file = event.target.files?.[0]; if (file) void importFile(file); event.target.value = ''; });
        container.querySelector('#mv-photos')?.addEventListener('change', event => { const files = [...(event.target.files || [])]; event.target.value = ''; if (files.length) void importPhotos(files); });
        container.querySelector('#mv-filter')?.addEventListener('input', event => { filter = event.target.value; const start=event.target.selectionStart; render(); const input=container.querySelector('#mv-filter'); input?.focus(); try { input?.setSelectionRange(start,start); } catch { /* search inputs may not support selection */ } });
        container.querySelector('#mv-hide-deck-cards')?.addEventListener('change', event => {
            hideDeckCards = event.target.checked;
            localStorage.setItem(HIDE_DECK_KEY, hideDeckCards ? '1' : '0');
            render();
        });
        container.querySelectorAll('[data-open-card]').forEach(button => {
            const cardId = button.dataset.openCard;
            button.addEventListener('click', () => {
                if (Date.now() < suppressClickUntil) return;
                if (tab === 'collezione' && selecting) { toggleSelection(cardId); return; }
                const card = byId().get(cardId) || wantlist.find(item => String(item.id) === cardId);
                if (card) void openCard(card);
            });
            if (tab !== 'collezione') return;
            let origin;
            button.addEventListener('pointerdown', event => {
                if (event.button !== 0 || selecting) return;
                clearPress(); origin = [event.clientX, event.clientY];
                pressTimer = setTimeout(() => {
                    if (disposed || !button.isConnected) return;
                    selecting = true; selected.add(cardId); suppressClickUntil = Date.now() + 800; render();
                }, 500);
            });
            button.addEventListener('pointermove', event => { if (origin && Math.hypot(event.clientX-origin[0], event.clientY-origin[1]) > 10) clearPress(); });
            ['pointerup','pointercancel','pointerleave'].forEach(type => button.addEventListener(type, clearPress));
            button.addEventListener('contextmenu', event => event.preventDefault());
        });
        container.querySelector('#mv-select-mode')?.addEventListener('click', () => { selecting = !selecting; selected.clear(); render(); });
        container.querySelector('#mv-select-all')?.addEventListener('click', () => {
            const used = deckUsage();
            cards.filter(card => normalize(`${card.name} ${card.printedName}`).includes(normalize(filter)) && (!hideDeckCards || residualCopies(card, used) > 0)).forEach(card => selected.add(String(card.id)));
            render();
        });
        container.querySelector('#mv-delete-cards')?.addEventListener('click', () => {
            if (!selected.size) return;
            undoRemoval = { cards: structuredClone(cards), decks: structuredClone(decks) };
            const count = selected.size;
            cards = cards.filter(card => !selected.has(String(card.id)));
            decks = decks.map(deck => ({ ...deck, cards: deck.cards.filter(entry => !selected.has(String(entry.cardId))) }));
            selected.clear(); selecting = false; persist({ keepUndo: true }); render();
            setNotice(`${count} carte eliminate dalla collezione e dai mazzi. Puoi annullare l’eliminazione.`);
        });
        container.querySelector('#mv-undo-delete')?.addEventListener('click', () => {
            if (!undoRemoval) return;
            cards = undoRemoval.cards; decks = undoRemoval.decks; undoRemoval = null; persist(); render(); setNotice('Eliminazione annullata.');
        });
        container.querySelectorAll('[data-browse]').forEach(button => button.addEventListener('click', () => browseCard(Number(button.dataset.browse))));
        bindSheet(container.querySelector('.mv-modal'));
        const dialog = container.querySelector('.mv-modal');
        dialog?.addEventListener('keydown', event => {
            if (event.key === 'Escape') { event.preventDefault(); closeCard(); }
            if (event.key === 'ArrowLeft') { event.preventDefault(); browseCard(-1); }
            if (event.key === 'ArrowRight') { event.preventDefault(); browseCard(1); }
            if (event.key === 'Tab') {
                const controls = [...dialog.querySelectorAll('button:not(:disabled)')];
                const first = controls[0], last = controls.at(-1);
                if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
                else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
            }
        });
        const art = container.querySelector('.mv-modal-art');
        let swipe;
        art?.addEventListener('pointerdown', event => {
            if (event.button !== 0) return;
            swipe = [event.clientX, event.clientY];
            try { art.setPointerCapture(event.pointerId); } catch { /* pointer already gone */ }
        });
        art?.addEventListener('pointerup', event => {
            if (!swipe) return;
            const dx = event.clientX-swipe[0], dy = event.clientY-swipe[1]; swipe = null;
            // Sideways moves between cards; up and down opens or closes the card's effect below.
            if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)*1.5) { browseCard(dx < 0 ? 1 : -1); return; }
            if (Math.abs(dy) > 55 && Math.abs(dy) > Math.abs(dx)*1.5) { if (sheetEnabled()) setCardSheet(dy > 0); else browseCard(dy < 0 ? 1 : -1); }
        });
        art?.addEventListener('pointercancel', () => { swipe = null; });
        art?.addEventListener('dragstart', event => event.preventDefault());
        container.querySelectorAll('[data-want]').forEach(button => button.addEventListener('click', event => { event.stopPropagation(); const card=byId().get(button.dataset.want)||wantlist.find(item=>String(item.id)===button.dataset.want); if(card) toggleWant(card); }));
        container.querySelectorAll('[data-remove-want]').forEach(button => button.addEventListener('click', () => { wantlist=wantlist.filter(item=>String(item.id)!==button.dataset.removeWant); persist(); render(); void refreshPriceSummary(); }));
        container.querySelector('.mv-modal-close')?.addEventListener('click', closeCard);
        if (modalCard && focusClose) { focusClose = false; container.querySelector('.mv-modal-close')?.focus(); }
        container.querySelector('.mv-modal-backdrop')?.addEventListener('click', event => { if(event.target.classList.contains('mv-modal-backdrop')) closeCard(); });
        container.querySelector('#mv-cancel-import')?.addEventListener('click', () => { pending=[]; render(); setNotice('Importazione annullata.'); });
        container.querySelectorAll('[data-ignore]').forEach(button => button.addEventListener('click', () => { pending.splice(Number(button.dataset.ignore),1); render(); setNotice('Riga ignorata.'); }));
        container.querySelectorAll('[data-resolve]').forEach(select => select.addEventListener('change', () => { const item=pending[Number(select.dataset.resolve)]; const selected=item.matches?.find(card=>card.id===select.value); if(selected) item.card=selected; else if(select.value==='') item.card=null; const button=container.querySelector('#mv-confirm-import'); if(button) button.disabled=pending.some(entry=>!entry.card); }));
        container.querySelector('#mv-confirm-import')?.addEventListener('click', () => {
            const count=pending.length;
            if(count>1 && window.confirm('Vuoi creare un mazzo con questo caricamento?\n\nOK: assegna un nome al mazzo.\nAnnulla: aggiungi le carte solo alla collezione.')) {
                const name=window.prompt('Come vuoi chiamare il mazzo?','Nuovo mazzo'); if(name===null) return; void finishImport(true,name);
            } else void finishImport(false);
        });
        // Filtro del mazzo: aggiorna solo le carte già presenti, senza rifare il render
        // (che farebbe perdere il fuoco e il testo mentre si scrive).
        container.querySelector('#mv-deck-filter')?.addEventListener('input', event => {
            deckFilter = event.target.value;
            const query = normalize(deckFilter);
            container.querySelectorAll('#mv-deck-groups .mv-deck-card').forEach(node => {
                node.hidden = Boolean(query) && !normalize(node.dataset.cardName || '').includes(query);
            });
            container.querySelectorAll('#mv-deck-groups .mv-deck-group').forEach(group => {
                const visible = [...group.querySelectorAll('.mv-deck-card')].filter(node => !node.hidden);
                group.hidden = visible.length === 0;
                const counter = group.querySelector('h4 span');
                if (counter) counter.textContent = visible.reduce((sum, node) => sum + (Number(node.querySelector('.mv-quantity-tools span')?.textContent) || 0), 0);
            });
            const empty = container.querySelector('#mv-deck-filter-empty');
            if (empty) empty.hidden = !query || Boolean(container.querySelector('#mv-deck-groups .mv-deck-card:not([hidden])'));
        });
        container.querySelector('#mv-new-deck')?.addEventListener('click', () => { const name=window.prompt('Nome del nuovo mazzo:'); if(!name?.trim()) return; const deck={id:id(),name:name.trim().slice(0,80),cards:[],commanders:[]}; decks.push(deck); activeDeckId=deck.id; deckFilter=''; persist(); render(); });
        container.querySelectorAll('[data-select-deck]').forEach(button=>button.addEventListener('click',()=>{activeDeckId=button.dataset.selectDeck;searchResults=[];deckFilter='';render();}));
        container.querySelector('#mv-rename-deck')?.addEventListener('click',()=>{const deck=decks.find(item=>item.id===activeDeckId);const name=window.prompt('Nuovo nome del mazzo:',deck?.name||'');if(name?.trim()){deck.name=name.trim().slice(0,80);persist();render();}});
        container.querySelector('#mv-delete-deck')?.addEventListener('click',()=>{if(!window.confirm('Eliminare questo mazzo? Le carte resteranno nella collezione.'))return;const removed=decks.find(item=>item.id===activeDeckId);if(removed&&MAGIC_DEMO_DECKS.some(demo=>demo.name===removed.name)){const dismissed=dismissedDemoDecks();if(!dismissed.includes(removed.name))dismissed.push(removed.name);localStorage.setItem(DEMO_DISMISSED_KEY,JSON.stringify(dismissed));}decks=decks.filter(item=>item.id!==activeDeckId);activeDeckId=decks[0]?.id||'';deckFilter='';persist();render();});
        container.querySelector('#mv-deck-search')?.addEventListener('input', async event=>{const value=event.target.value.trim();const results=await searchScryfall(value);if(results===null){setNotice('Ricerca non disponibile.');return;}searchResults=results.slice(0, 8);const root=container.querySelector('#mv-search-results');if(root)root.innerHTML=searchResults.map(card=>`<button type="button" data-add-deck-card="${esc(card.id)}"><img src="${esc(face(card))}" alt=""><span>${esc(card.name)}</span><small>+ Aggiungi</small></button>`).join('');root?.querySelectorAll('[data-add-deck-card]').forEach(button=>button.addEventListener('click',()=>{const found=searchResults.find(card=>card.id===button.dataset.addDeckCard);if(!found)return;let own=cards.find(card=>card.id===found.id);if(!own){own=summary(found);cards.push(own);}const deck=decks.find(item=>item.id===activeDeckId);const entry=deck.cards.find(item=>item.cardId===own.id);if(entry)entry.quantity++;else deck.cards.push({cardId:own.id,quantity:1});persist();render();setNotice(`${own.name} aggiunta al mazzo e alla collezione.`);}));});
        container.querySelectorAll('[data-deck-quantity]').forEach(button=>button.addEventListener('click',()=>{const deck=decks.find(item=>item.id===activeDeckId),cardId=button.dataset.deckQuantity,entry=deck?.cards.find(item=>String(item.cardId)===cardId);if(!entry)return;entry.quantity+=Number(button.dataset.delta);if(entry.quantity<=0)deck.cards=deck.cards.filter(item=>String(item.cardId)!==cardId);persist();render();}));
        // Il pulsante dell'avviso non crea nulla da solo: porta il cursore nella
        // ricerca dei comandanti, così la scelta si fa subito lì sotto.
        container.querySelector('#mv-set-commanders')?.addEventListener('click', () => {
            const input = container.querySelector('#mv-commander-search');
            if (!input) return;
            input.scrollIntoView({ block: 'center', behavior: 'smooth' });
            input.focus();
        });
        container.querySelector('#mv-commander-search')?.addEventListener('input', async event => {
            const value = event.target.value.trim();
            const results = await searchScryfall(value);
            if (results === null) { setNotice('Ricerca non disponibile.'); return; }
            commanderSearchResults = results.filter(isCommanderEligible).slice(0, 8);
            const root = container.querySelector('#mv-commander-results');
            if (root) root.innerHTML = commanderSearchResults.map(card => `<button type="button" data-add-commander="${esc(card.id)}"><img src="${esc(face(card))}" alt=""><span>${esc(card.name)}</span><small>+ Aggiungi</small></button>`).join('');
            root?.querySelectorAll('[data-add-commander]').forEach(button => button.addEventListener('click', () => {
                const found = commanderSearchResults.find(card => card.id === button.dataset.addCommander);
                if (!found) return;
                let own = cards.find(card => card.id === found.id);
                if (!own) { own = summary(found); cards.push(own); }
                const deck = decks.find(item => item.id === activeDeckId);
                if (!deck) return;
                if (deck.commanders.includes(own.id)) { setNotice('Comandante già selezionato.'); return; }
                if (deck.commanders.length >= 2) { setNotice('Massimo due comandanti.'); return; }
                if (deck.commanders.length === 1) {
                    const firstCard = cards.find(c => c.id === deck.commanders[0]);
                    if (firstCard && !canPairCommanders(firstCard, own)) { setNotice('I due comandanti non possono essere usati insieme.'); return; }
                }
                deck.commanders.push(own.id);
                const commanderColors = new Set(deck.commanders.flatMap(cid => cards.find(c => c.id === cid)?.colorIdentity || []));
                const violations = deck.cards.map(e => cards.find(c => c.id === e.cardId)).filter(Boolean)
                    .filter(c => (c.colorIdentity || []).some(col => !commanderColors.has(col))).map(c => c.name);
                persist(); render();
                setNotice(violations.length ? `${own.name} aggiunto. Attenzione: ${violations.join(', ')} fuori dall'identità di colore.` : `${own.name} aggiunto come comandante.`);
            }));
        });
        container.querySelectorAll('[data-remove-commander]').forEach(button=>button.addEventListener('click',()=>{const deck=decks.find(item=>item.id===activeDeckId);if(!deck)return;deck.commanders=deck.commanders.filter(id=>String(id)!==String(button.dataset.removeCommander));persist();render();setNotice('Comandante rimosso.');}));
        container.querySelector('#mv-price-refresh')?.addEventListener('click', () => { void refreshPrices(); });
        // I nomi senza prezzo nell'avviso aprono la carta, come dal resto della lista.
        container.querySelectorAll('[data-open-unpriced]').forEach(button => button.addEventListener('click', () => {
            const cardId = button.dataset.openUnpriced;
            const card = byId().get(cardId) || wantlist.find(item => String(item.id) === cardId);
            void openCard(card || { id: cardId, name: button.textContent || '' });
        }));
        container.querySelector('#mv-price-age')?.addEventListener('input', event => {
            const value = normalizePriceAge(event.target.value);
            if (value === null) return;
            priceMaxAgeDays = value;
            localStorage.setItem(PRICE_AGE_LOCAL_KEY, String(value));
            render();
            // Il campo è stato ricostruito: si riporta il cursore dov'era, come per la ricerca.
            const input = container.querySelector('#mv-price-age');
            if (input) {
                input.focus();
                try { input.setSelectionRange(input.value.length, input.value.length); } catch { /* i campi numerici non sempre supportano la selezione */ }
            }
            savePriceAgePreference(value);
        });
        container.querySelector('#mv-price-currency')?.addEventListener('change', event => {
            const value = String(event.target.value || '').toLowerCase();
            if (!PRICE_CURRENCY_OPTIONS.includes(value)) return;
            priceCurrency = value;
            localStorage.setItem(PRICE_CURRENCY_LOCAL_KEY, value);
            render();
            void (async () => {
                try {
                    const result = await setPreference(PRICE_CURRENCY_KEY, value);
                    if (!disposed && result?.error) setNotice(`Valuta salvata sul dispositivo. Sincronizzazione: ${result.error.message}`);
                } catch {
                    // Offline: resta la scelta locale.
                }
            })();
        });
        container.querySelector('#mv-export-language')?.addEventListener('change', event => { exportLanguage = event.target.value; });
        container.querySelector('#mv-export-format')?.addEventListener('change', event => { exportFormat = event.target.value; });
        container.querySelector('#mv-export')?.addEventListener('click', () => {
            try {
                const selected = wantlist.filter(card => normalize(`${card.name} ${card.printedName}`).includes(normalize(filter)));
                const file = buildWantlistExport(selected, { language: exportLanguage, format: exportFormat });
                downloadWantlist(file);
                setNotice(`Download avviato: ${file.count} carte.${file.originalNames ? ` Per ${file.originalNames} carte è stato conservato il nome originale.` : ''}`);
            } catch (error) { setNotice(`Esportazione non riuscita: ${error.message}`); }
        });
    }

    window.__magicCleanup = () => { disposed = true; clearPress(); stopPriceTicker(); clearTimeout(priceAgeSaveTimer); cameraStop?.(); window.removeEventListener('resize', onSheetResize); };
    render();
    // Anche offline: le copie in collezione devono coprire i mazzi di esempio.
    if (topUpDemoDecks()) render();
    if (!navigator.onLine) void hydrateCollection();
    if (navigator.onLine) void (async()=>{
        try {
            const user=await getMagicAccount(); cloudUserId=user?.id||null;
            // Senza account resta la libreria locale: i mazzi di esempio servono lo stesso.
            if(!cloudUserId){await seedDemoDecks();return;}
            priceMaxAgeDays = await loadPriceAgePreference();
            priceCurrency = await loadPriceCurrencyPreference();
            const remote=await loadMagicLibrary(cloudUserId);
            if(disposed)return;
            if(remote.hasCloudData){cards=remote.cards||[];decks=(remote.decks||[]).map(deck=>({...deck,commanders:deck.commanders||[]}));wantlist=remote.wantlist||[];activeDeckId=decks[0]?.id||'';save(COLLECTION_KEY,cards);save(DECKS_KEY,decks);save(WANTLIST_KEY,wantlist);render();}
            else persist();
            // Ripara le quantità delle carte già presenti nei mazzi di esempio.
            if (topUpDemoDecks()) render();
            await hydrateCollection();
            // Dopo la sincronizzazione: il cloud può non avere ancora i mazzi di
            // esempio, e sovrascriverebbe quelli creati prima del login.
            await seedDemoDecks();
            if (topUpDemoDecks()) render();
            await refreshPriceSummary();
        }catch(error){ if(!disposed)setNotice(`Archivio sul dispositivo pronto. Sincronizzazione cloud non disponibile: ${error.message}`); }
    })();
}

function renderShare(container, share) {
    window.__magicCleanup?.();
    container.innerHTML='<main class="magic-page magic-viewer"><header class="mv-heading"><div><span class="mv-eyebrow">La Taverna · Condivisione</span><h1>Carte Magic</h1><p>Carico le carte condivise…</p><p class="legal-inline-note">Magic: The Gathering è un marchio di Wizards of the Coast. Dati e immagini da Scryfall; nessuna affiliazione.</p></div></header><section id="mv-shared" class="mv-panel"></section></main>';
    void loadPublicMagicShare(share).then(data=>{const root=container.querySelector('#mv-shared');if(!root)return;root.innerHTML=`<h2>${esc(data.name||'Collezione condivisa')}</h2><div class="mv-grid">${(data.cards||[]).map(card=>`<article class="mv-card"><span class="mv-art">${card.image?`<img src="${esc(card.image)}" alt="${esc(card.name)}">`:''}</span><strong>${esc(card.name)}</strong><small>×${card.quantity}</small></article>`).join('')}</div>`;}).catch(error=>{const root=container.querySelector('#mv-shared');if(root)root.textContent=error.message;});
}
