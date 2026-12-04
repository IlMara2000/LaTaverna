import {recordActivity} from '../../../services/communityMetrics.js';
import { setExperienceTheme } from '../../../services/experienceTheme.js';
import { supabase, SUPABASE_CONFIG } from '../../../services/supabase.js';
import {
    dndLocalStore,
    getLocalDndUser,
    isLocalDndUser,
    isLocalDndUserId
} from '../../../services/dndLocalStore.js';
import { getAIResponse } from '../../../services/ai.js';
import { renderOracleMarkdown } from '../../../services/oracleMarkdown.js';
import { showTabletop } from './Map.js';
import { currentPlatformRoom, sharePlatformDnd } from '../../../services/platformMultiplayer.js';
import { navigateTo } from '../../../services/appNavigation.js';
import { animateDiceRoll } from './diceAnimation.js';
import { getCachedAppPreference } from '../../../services/appPreferences.js';

const TABLES = {
    sessions: SUPABASE_CONFIG?.tables?.sessions || 'dnd_sessions',
    chat: SUPABASE_CONFIG?.tables?.chat || 'dnd_chat',
    characters: SUPABASE_CONFIG?.tables?.characters || 'characters'
};

const SESSION_SYSTEMS = {
    dnd5e: {
        id: 'dnd5e',
        localStore: dndLocalStore,
        getLocalUser: getLocalDndUser,
        isLocalUser: isLocalDndUser,
        isLocalUserId: isLocalDndUserId,
        loadDashboard: async () => {
            const { initDndDashboard } = await import('../../../dashboards/dnd5e.js');
            return initDndDashboard;
        }
    }
};

const WEATHER_LABELS = {
    clear: 'Sereno',
    rain: 'Pioggia',
    storm: 'Temporale',
    snow: 'Neve',
    mist: 'Foschia'
};

const getSessionSystem = (systemId = 'dnd5e') => SESSION_SYSTEMS[systemId] || SESSION_SYSTEMS.dnd5e;

const escapeHTML = (value = '') => String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');

const isUuid = (value = '') => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value));

const rollDice = (faces, count = 1, mod = 0) => {
    const rolls = Array.from({ length: count }, () => Math.floor(Math.random() * faces) + 1);
    return { rolls, total: rolls.reduce((sum, value) => sum + value, 0) + mod };
};

const abilityMod = (score = 10) => Math.floor((Number(score || 10) - 10) / 2);

const formatMod = (value = 0) => `${value >= 0 ? '+' : ''}${value}`;

async function getSupabaseUser(systemId = 'dnd5e') {
    const system = getSessionSystem(systemId);
    const { data: { user } } = await supabase.auth.getUser();
    if (user?.id && isUuid(user.id)) return user;

    try {
        const { data, error } = await supabase.auth.signInAnonymously();
        if (!error && data?.user?.id) {
            localStorage.removeItem('taverna_guest_user');
            return data.user;
        }
    } catch (err) {
        console.warn('Login anonimo Supabase non disponibile:', err);
    }

    return system.getLocalUser();
}

const parseDiceFormula = (formula = '') => {
    const clean = String(formula).replace(/\s+/g, '').toLowerCase();
    const match = clean.match(/^(\d*)d(\d+|%)([+-]\d+)?$/);
    if (!match) return null;
    const count = Math.min(Math.max(Number(match[1] || 1), 1), 20);
    const faces = match[2] === '%' ? 100 : Number(match[2]);
    const mod = Number(match[3] || 0);
    if (!Number.isFinite(faces) || faces < 2 || faces > 1000) return null;
    return { count, faces, mod };
};

const isMissingColumnError = (error) => {
    const message = String(error?.message || '');
    return error?.code === '42703'
        || message.includes('does not exist')
        || message.includes('Could not find')
        || message.includes('schema cache');
};

async function loadSessionCharacters(userId, systemId = 'dnd5e') {
    const system = getSessionSystem(systemId);
    if (system.isLocalUserId(userId)) return system.localStore.characters.list(userId).data || [];

    const attempts = isUuid(userId) ? [
        (query) => query.eq('user_id', userId).eq('system_id', system.id),
        (query) => query.eq('user_id', userId),
        (query) => query.eq('system_id', system.id),
        (query) => query
    ] : [
        (query) => query.eq('system_id', system.id),
        (query) => query
    ];

    for (const applyFilters of attempts) {
        const result = await applyFilters(supabase.from(TABLES.characters).select('*')).limit(80);
        if (!result.error) return result.data || [];
        if (!isMissingColumnError(result.error)) break;
    }
    return [];
}

const normalizeSession = (session = {}) => {
    session = session || {};
    const data = session.data || {};
    return {
        ...session,
        status: session.status || data.status || 'attiva',
        party_level: session.party_level || data.party_level || 1,
        next_date: session.next_date || data.next_date || '',
        map_url: session.map_url || data.map_url || data.mapUrl || '',
        description: session.description || data.description || '',
        party_name: data.party_name || '',
        location: data.location || '',
        data
    };
};

const renderPrepText = (label, value) => value ? `
    <div class="session-prep-item">
        <span>${label}</span>
        <p>${escapeHTML(value)}</p>
    </div>
` : '';

const toNumber = (value, fallback = 0) => {
    const next = Number(value);
    return Number.isFinite(next) ? next : fallback;
};

const clampNumber = (value, min, max) => Math.min(Math.max(toNumber(value, min), min), max);

const splitConditions = (value = '') => String(value)
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);

const joinConditions = (conditions = []) => Array.isArray(conditions) ? conditions.join(', ') : String(conditions || '');

const TOKEN_IMAGE_MAX_FILE_SIZE = 12 * 1024 * 1024;
const TOKEN_IMAGE_MAX_DIMENSION = 512;

const readFileAsDataUrl = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Impossibile leggere la foto selezionata.'));
    reader.readAsDataURL(file);
});

const loadImageSource = (source) => new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Formato immagine non supportato.'));
    image.src = source;
});

const prepareTokenImageFile = async (file) => {
    if (!(file instanceof File) || !file.type.startsWith('image/')) {
        throw new Error('Seleziona un file immagine valido.');
    }
    if (file.size > TOKEN_IMAGE_MAX_FILE_SIZE) {
        throw new Error('La foto supera il limite di 12 MB.');
    }

    const source = await readFileAsDataUrl(file);
    const image = await loadImageSource(source);
    const sourceWidth = Math.max(image.naturalWidth || image.width || 1, 1);
    const sourceHeight = Math.max(image.naturalHeight || image.height || 1, 1);
    const scale = Math.min(1, TOKEN_IMAGE_MAX_DIMENSION / Math.max(sourceWidth, sourceHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(sourceWidth * scale));
    canvas.height = Math.max(1, Math.round(sourceHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Impossibile elaborare la foto selezionata.');

    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', 0.82);
};

const getCharacterName = (char = {}) => char.name || char.data?.name || 'Personaggio';

const getCharacterInitiativeMod = (char = {}) => {
    const explicit = Number(char.data?.initiative);
    if (Number.isFinite(explicit) && explicit !== 0) return explicit;
    return abilityMod(char.data?.stats?.dex || 10);
};

export async function showSession(container, sessionId, options = {}) {
    let sessionDisposed=false;
    if (options.systemId && options.systemId !== 'dnd5e') {
        container.textContent = 'Questo sistema di gioco non è più disponibile.';
        return;
    }
    window.__dndSessionCleanup?.();
    const requestedSystem = getSessionSystem(options.systemId || 'dnd5e');
    const currentUser = await getSupabaseUser(requestedSystem.id);
    if (!currentUser?.id) {
        container.innerHTML = `
            <div class="dnd-empty glass-box dnd-schema-error">
                <strong>Supabase non collegato.</strong>
                <span>Non riesco ad aprire la sessione senza un utente Supabase valido.</span>
            </div>
        `;
        return;
    }
    const currentUserId = currentUser.id;
    const dbUserId = currentUserId;
    const currentUserName = currentUser.user_metadata?.full_name || currentUser.email?.split('@')[0] || 'Viandante';
    const localMode = requestedSystem.isLocalUser(currentUser);
    if(!localMode){const authSession=await supabase.auth.getSession();if(authSession.data?.session?.access_token)await supabase.realtime?.setAuth(authSession.data.session.access_token);}

    let sessionData = { id: sessionId, name: 'Tavolo Live', data: {} };
    try {
        const { data } = localMode
            ? requestedSystem.localStore.sessions.get(sessionId)
            : options.platformRoomCode
                ? await supabase.rpc('get_platform_dnd_session',{p_session_id:sessionId})
                : options.sharedInvite
                    ? await supabase.rpc('get_shared_dnd_session',{p_session_id:sessionId})
                    : await supabase
                        .from(TABLES.sessions)
                        .select('*')
                        .eq('id', sessionId)
                        .single();
        if (!data) { container.textContent='Sessione non disponibile o collegamento scaduto.'; return; }
        sessionData = normalizeSession(data);
    } catch (err) {
        console.warn('Sessione non recuperata:', err);
        container.textContent='Impossibile caricare la sessione.'; return;
    }
    const savedSystemId = sessionData.system_id || sessionData.data?.system_id || requestedSystem.id;
    if (savedSystemId !== 'dnd5e') {
        container.textContent = 'Questo sistema di gioco non è più disponibile.';
        return;
    }
    const sessionSystem = getSessionSystem(savedSystemId);
    const localStore = sessionSystem.localStore;
    const sessionOwnerId = sessionData.user_id || sessionData.data?.user_id || '';
    const forcedReadOnly = Boolean(options.readOnly || options.sharedInvite);
    const isSessionOwner = localMode || !sessionOwnerId || String(sessionOwnerId) === String(dbUserId);
    const readOnlyMode = !localMode && (forcedReadOnly || !isSessionOwner);
    const membership = !localMode ? await supabase.rpc('is_platform_dnd_member',{p_session_id:sessionId}) : null;
    const platformPlayer = !membership?.error && membership?.data === true;
    const participantRole = readOnlyMode ? 'Giocatore' : 'Master';
    const characters = await loadSessionCharacters(currentUserId, sessionSystem.id);

    const sessionState = {
        initiative: sessionData.data?.initiative || [],
        round: Number(sessionData.data?.round || 1),
        turnCount: Number(sessionData.data?.turnCount || 0),
        timeOfDay: sessionData.data?.timeOfDay === 'night' || sessionData.data?.fogEnabled === true ? 'night' : 'day',
        weather: ['clear', 'rain', 'storm', 'snow', 'mist'].includes(sessionData.data?.weather) ? sessionData.data.weather : 'clear',
        gridVisible: sessionData.data?.gridVisible !== false,
        map_grid_size: Number(sessionData.data?.map_grid_size || 50),
        live_notes: readOnlyMode ? '' : (sessionData.data?.live_notes || ''),
        scene: sessionData.data?.scene || '',
        public_summary: sessionData.data?.public_summary || '',
        objective_done: Boolean(sessionData.data?.objective_done),
        aiMode: readOnlyMode ? 'master' : (sessionData.data?.ai?.mode || 'master'),
        aiAutoReply: readOnlyMode ? false : Boolean(sessionData.data?.ai?.autoReply),
        selectedTokenId: null
    };

    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    // Pan/zoom is isolated to the map viewport; menus keep native scrolling.
    document.body.style.touchAction = '';
    setExperienceTheme('dnd5e', 'session');
    document.body.classList.add('dnd-session-active');

    const prepPanel = readOnlyMode ? '' : `
                <details class="session-prep-log"><summary>📜 Appunti della sessione</summary>
                    ${renderPrepText('Obiettivi', sessionData.data?.objectives)}
                    ${renderPrepText('Recap', sessionData.data?.recap)}
                    ${renderPrepText('Agganci', sessionData.data?.hooks)}
                    ${renderPrepText('PNG', sessionData.data?.npcs)}
                    ${renderPrepText('Tesori', sessionData.data?.loot)}
                </details>`;

    container.innerHTML = `
        <div class="dnd-session fade-in" data-left-open="false" data-chat-open="false" data-read-only="${readOnlyMode ? 'true' : 'false'}">
            <div class="dnd-session-scrim" data-close-session-drawer aria-hidden="true"></div>

            <aside class="dnd-session-panel dnd-left-panel" id="sessionToolsPanel" aria-hidden="true" aria-label="Menu sessione" inert>
                <header class="dnd-panel-head">
                    <div>
                        <span>Sessione</span>
                        <strong>${escapeHTML(sessionData.name || 'Tavolo Live')}</strong>
                        <small>${escapeHTML(sessionData.status || 'attiva')} • LV ${escapeHTML(sessionData.party_level || 1)}${sessionData.next_date ? ` • ${escapeHTML(sessionData.next_date)}` : ''} • ${escapeHTML(participantRole)}</small>
                    </div>
                    <button type="button" class="dnd-panel-close" id="closeSessionMenu" aria-label="Chiudi menu sessione">X</button>
                </header>

                ${readOnlyMode ? `
                    <div class="dnd-readonly-banner" id="sessionReadonlyStatus">
                        ${platformPlayer?'Multiplayer: usa la chat e muovi la tua pedina. Il Master gestisce il tavolo e l’ambiente.':'Modalità sola lettura: vedi la sessione in tempo reale.'}
                    </div>
                ` : ''}

                <nav class="session-tool-switcher" aria-label="Strumenti sessione">
                    <button type="button" class="active" data-session-tool="brief">Brief</button>
                    <button type="button" data-session-tool="tokens">Token</button>
                    <button type="button" data-session-tool="initiative">Iniziativa</button>
                    <button type="button" data-session-tool="environment">Ambiente</button>
                    <button type="button" data-session-tool="notes">Note</button>
                    <button type="button" data-session-tool="ai">ORACOLO</button>
                </nav>

                <section class="dnd-session-block session-brief" data-session-tool-panel="brief">
                    <h3>Brief</h3>
                    ${sessionData.party_name ? `<p><strong>Party:</strong> ${escapeHTML(sessionData.party_name)}</p>` : ''}
                    ${sessionData.location ? `<p><strong>Luogo:</strong> ${escapeHTML(sessionData.location)}</p>` : ''}
                    ${sessionData.description ? `<p>${escapeHTML(sessionData.description)}</p>` : '<p class="dnd-muted">Nessuna descrizione sessione.</p>'}
                </section>

                <section class="dnd-session-block" data-session-tool-panel="tokens" hidden>
                    <h3>Token</h3>
                    <select id="tokenCharacter">
                        <option value="">Token libero</option>
                        ${characters.map(char => `<option value="${escapeHTML(char.id)}">${escapeHTML(getCharacterName(char))}</option>`).join('')}
                    </select>
                    <input id="tokenName" type="text" placeholder="Nome token">
                    <div class="token-image-source-grid">
                        <label class="token-image-url-field">
                            <span>Link immagine</span>
                            <input id="tokenImg" type="url" inputmode="url" placeholder="https://...">
                        </label>
                        <label class="token-image-file-field" for="tokenImgFile">
                            <span>Foto dal dispositivo</span>
                            <input id="tokenImgFile" type="file" accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.heic,.heif">
                            <strong id="tokenImgFileLabel">CARICA FOTO</strong>
                        </label>
                    </div>
                    <div class="token-image-preview" id="tokenImagePreview" hidden>
                        <img id="tokenImagePreviewImg" alt="Anteprima token">
                        <div>
                            <strong id="tokenImageName">Immagine token</strong>
                            <button id="clearTokenImage" type="button">RIMUOVI</button>
                        </div>
                    </div>
                    <p class="token-image-status" id="tokenImageStatus" role="status" aria-live="polite"></p>
                    <div class="token-form-grid">
                        <input id="tokenColor" type="color" value="#c77dff" aria-label="Colore token">
                        <input id="tokenHp" type="number" placeholder="PF">
                        <input id="tokenHpMax" type="number" placeholder="PF max">
                        <input id="tokenAc" type="number" placeholder="CA">
                    </div>
                    <input id="tokenConditions" type="text" placeholder="Condizioni, separate da virgola">
                    <button id="addToken" class="btn-primary">AGGIUNGI TOKEN</button>
                    <div id="tokenList" class="token-list"></div>
                    <div id="tokenInspector" class="token-inspector"></div>
                </section>

                <section class="dnd-session-block" data-session-tool-panel="initiative" hidden>
                    <h3>Iniziativa</h3>
                    <div class="initiative-round">Round <strong id="roundValue">${sessionState.round}</strong></div>
                    <div id="initiativeList" class="initiative-list"></div>
                    <select id="initiativeCharacter">
                        <option value="">Personaggio</option>
                        ${characters.map(char => `<option value="${escapeHTML(char.id)}">${escapeHTML(getCharacterName(char))}</option>`).join('')}
                    </select>
                    <div class="initiative-form">
                        <input id="initiativeName" type="text" placeholder="Nome">
                        <input id="initiativeValue" type="number" placeholder="Init">
                    </div>
                    <div class="session-action-grid">
                        <button id="rollCharacterInitiative" class="btn-back-glass">TIRA PG</button>
                        <button id="addInitiative" class="btn-back-glass">AGGIUNGI</button>
                        <button id="sortInitiative" class="btn-back-glass">ORDINA</button>
                        <button id="prevTurn" class="btn-back-glass">INDIETRO</button>
                        <button id="nextTurn" class="btn-primary">PROSSIMO</button>
                        <button id="clearInitiative" class="btn-back-glass">SVUOTA</button>
                    </div>
                </section>

                <section class="dnd-session-block session-environment" data-session-tool-panel="environment" hidden>
                    <h3>Ambiente</h3>
                    <div class="environment-time-control">
                        <span>Illuminazione</span>
                        <div>
                            <button type="button" data-time-of-day="day">Giorno</button>
                            <button type="button" data-time-of-day="night">Notte</button>
                        </div>
                    </div>
                    <span class="environment-label">Meteo</span>
                    <div class="weather-options">
                        <button type="button" data-weather="clear"><span aria-hidden="true">☀</span>Sereno</button>
                        <button type="button" data-weather="rain"><span aria-hidden="true">◌</span>Pioggia</button>
                        <button type="button" data-weather="storm"><span aria-hidden="true">ϟ</span>Temporale</button>
                        <button type="button" data-weather="snow"><span aria-hidden="true">❄</span>Neve</button>
                        <button type="button" data-weather="mist"><span aria-hidden="true">≋</span>Foschia</button>
                    </div>
                    <p id="environmentStatus" class="environment-status" aria-live="polite"></p>
                </section>

                <section class="dnd-session-block" data-session-tool-panel="notes" hidden>
                    <h3>Note Live</h3>
                    <input id="sceneInput" type="text" placeholder="Scena corrente" value="${escapeHTML(sessionState.scene)}">
                    <textarea id="publicSummary" placeholder="Riepilogo condiviso">${escapeHTML(sessionState.public_summary)}</textarea>
                    <textarea id="liveNotes" placeholder="Appunti rapidi master">${escapeHTML(sessionState.live_notes)}</textarea>
                    <label class="session-check">
                        <input id="objectiveDone" type="checkbox" ${sessionState.objective_done ? 'checked' : ''}>
                        Obiettivo sessione completato
                    </label>
                    <button id="saveLiveNotes" class="btn-back-glass">SALVA NOTE</button>
                </section>

                <section class="dnd-session-block session-ai-panel" data-session-tool-panel="ai" hidden>
                    <h3>L’Oracolo al tavolo</h3>
                    <p class="dnd-muted">Usa @oracolo nella chat oppure chiedi direttamente qui. Le risposte sono condivise con il tavolo e possono contenere errori.</p>
                    <p class="dnd-muted">Le domande e il contesto della sessione vengono inviati al gateway FreeLLMAPI. <a href="/privacy" target="_blank" rel="noopener noreferrer">Informativa privacy</a> · <a href="/termini" target="_blank" rel="noopener noreferrer">Termini</a>.</p>
                    <label>Ruolo AI
                        <select id="aiMode">
                            <option value="master" ${sessionState.aiMode === 'master' ? 'selected' : ''}>Master</option>
                            <option value="player" ${sessionState.aiMode === 'player' ? 'selected' : ''}>Giocatore extra</option>
                            <option value="rules" ${sessionState.aiMode === 'rules' ? 'selected' : ''}>Regole</option>
                        </select>
                    </label>
                    <label class="session-check">
                        <input id="aiAutoReply" type="checkbox" ${sessionState.aiAutoReply ? 'checked' : ''}>
                        Rispondi a ogni messaggio chat
                    </label>
                    <textarea id="aiPrompt" placeholder="Chiedi all'AI cosa succede, come interpreta un PNG o quale regola applicare."></textarea>
                    <button id="askSessionAI" class="btn-primary" type="button">CHIEDI ALL’ORACOLO</button>
                    <p id="aiStatus" class="session-ai-status" aria-live="polite"></p>
                </section>
            </aside>

            <main class="dnd-table-area">
                <div id="tabletop-container"></div>
                <div class="dnd-table-topbar">
                    <div class="dnd-session-primary-controls">
                        <button id="toggleSessionMenu" class="btn-back-glass dnd-panel-toggle" type="button" aria-controls="sessionToolsPanel" aria-expanded="false">STRUMENTI</button>
                        <button id="exitSession" class="btn-back-glass">ESCI</button>
                        <button id="platformSessionOnline" class="btn-back-glass">${platformPlayer?'ONLINE · Collegati':'ONLINE'}</button>
                        ${platformPlayer?'<button id="platformSessionPawn" class="btn-back-glass">La mia pedina</button>':''}
                    </div>
                    <strong>${escapeHTML((sessionData.name || 'Tavolo Live').toUpperCase())}</strong>
                    <div class="map-control-row">
                        <button id="zoomOut" class="btn-back-glass">-</button>
                        <button id="resetMap" class="btn-back-glass">CENTRA</button>
                        <button id="zoomIn" class="btn-back-glass">+</button>
                        <button id="pingMap" class="btn-back-glass">PING</button>
                        <button id="toggleGrid" class="btn-back-glass">${sessionState.gridVisible ? 'GRIGLIA ON' : 'GRIGLIA OFF'}</button>
                        <button id="toggleDayNight" class="btn-back-glass">${sessionState.timeOfDay === 'night' ? 'NOTTE' : 'GIORNO'}</button>
                        <button id="toggleSessionChat" class="btn-back-glass dnd-panel-toggle" type="button" aria-controls="sessionChatPanel" aria-expanded="false">CHAT</button>
                    </div>
                </div>

                <div class="dnd-session-hud">
                    <span id="sessionHudRound">Round ${sessionState.round}</span>
                    <strong id="sessionHudTurn">Turno: libero</strong>
                    <small id="sessionHudScene">${escapeHTML(sessionState.scene || sessionData.data?.objectives || 'Nessuna scena attiva')}</small>
                    <em id="sessionPresence" class="dnd-session-presence">Online: ${escapeHTML(currentUserName)} (${escapeHTML(participantRole)})</em>
                </div>

                <div class="dnd-roll-display" id="rollDisplay" aria-live="polite" aria-hidden="true">
                    <div class="dnd-roll-stage" aria-hidden="true">
                        <div class="dnd-roll-cube" id="rollCube" data-die="20">
                            <span class="dnd-die-facet facet-a"></span>
                            <span class="dnd-die-facet facet-b"></span>
                            <span class="dnd-die-facet facet-c"></span>
                            <span class="dnd-die-facet facet-d"></span>
                            <strong id="rollCubeValue">20</strong>
                        </div>
                        <span class="dnd-roll-shadow"></span>
                    </div>
                    <div class="dnd-roll-copy">
                        <span id="rollLabel">Tiro dadi</span>
                        <strong id="rollTotal">--</strong>
                        <small id="rollBreakdown">Premi un dado</small>
                    </div>
                </div>

                <div class="dnd-dice-bar">
                    <input id="diceFormula" type="text" value="1d20" aria-label="Formula dado">
                    ${[20, 12, 10, 8, 6, 4, 100].map(die => `<button class="roll-btn" data-dice="${die}">d${die === 100 ? '%' : die}</button>`).join('')}
                    <select id="rollMode" aria-label="Azione del tiro">
                        <option value="normal">Normale</option>
                        <option value="adv">Vantaggio</option>
                        <option value="dis">Svantaggio</option>
                    </select>
                    <div class="dice-mod-control" aria-label="Modificatore tiro">
                        <button type="button" class="dice-mod-step" data-roll-mod-step="-1" aria-label="Diminuisci modificatore">-</button>
                        <input id="rollMod" type="text" inputmode="numeric" value="+0" aria-label="Modificatore tiro">
                        <button type="button" class="dice-mod-step" data-roll-mod-step="1" aria-label="Aumenta modificatore">+</button>
                    </div>
                    <button id="rollFormula" class="roll-btn">TIRA</button>
                </div>
            </main>

            <aside class="dnd-session-panel dnd-chat-panel" id="sessionChatPanel" role="dialog" aria-modal="true" aria-hidden="true" aria-label="Chat sessione" inert>
                <header class="dnd-panel-head dnd-chat-head">
                    <div>
                        <span>Party live</span>
                        <strong>Chat di sessione</strong>
                    </div>
                    <button type="button" class="dnd-panel-close" id="closeSessionChat" aria-label="Chiudi chat">X</button>
                </header>
                ${prepPanel}
                <div id="chat-msgs" class="dnd-chat-messages"></div>
                <form id="chatForm" class="dnd-chat-form">
                    <input id="chat-input" type="text" aria-label="Messaggio al party" placeholder="Scrivi al party... usa @oracolo per chiedere aiuto">
                    <button id="chatSubmit" class="btn-primary" type="button">INVIA</button>
                </form>
            </aside>
        </div>
    `;

    const sessionShell = container.querySelector('.dnd-session');
    const sessionToolsPanel = container.querySelector('#sessionToolsPanel');
    const sessionChatPanel = container.querySelector('#sessionChatPanel');
    const sessionMenuToggle = container.querySelector('#toggleSessionMenu');
    const sessionChatToggle = container.querySelector('#toggleSessionChat');
    const readonlyStatus = container.querySelector('#sessionReadonlyStatus');
    const readOnlyControlSelector = [
        '#tokenCharacter',
        '#tokenName',
        '#tokenImg',
        '#tokenImgFile',
        '#clearTokenImage',
        '#tokenColor',
        '#tokenHp',
        '#tokenHpMax',
        '#tokenAc',
        '#tokenConditions',
        '#addToken',
        '#initiativeCharacter',
        '#initiativeName',
        '#initiativeValue',
        '#rollCharacterInitiative',
        '#addInitiative',
        '#sortInitiative',
        '#prevTurn',
        '#nextTurn',
        '#clearInitiative',
        '[data-remove-initiative]',
        '[data-damage-token]',
        '[data-heal-token]',
        '[data-delete-token]',
        '#inspectTokenName',
        '#inspectTokenImg',
        '#inspectTokenColor',
        '#inspectTokenHp',
        '#inspectTokenHpMax',
        '#inspectTokenAc',
        '#inspectTokenConditions',
        '#inspectTokenNotes',
        '#inspectHpDelta',
        '#inspectDamage',
        '#inspectHeal',
        '#saveTokenInspector',
        '#tokenToInitiative',
        '#duplicateToken',
        '[data-time-of-day]',
        '[data-weather]',
        '#sceneInput',
        '#publicSummary',
        '#liveNotes',
        '#objectiveDone',
        '#saveLiveNotes',
        '#aiMode',
        '#aiAutoReply',
        '#aiPrompt',
        '#askSessionAI',
        '#toggleGrid',
        '#toggleDayNight',
        '#chat-input',
        '#chatSubmit'
    ].join(',');
    const applyReadOnlyLocks = () => {
        if (!readOnlyMode) return;
        container.querySelectorAll(readOnlyControlSelector).forEach(control => {
            if(platformPlayer && ['chat-input','chatSubmit'].includes(control.id))return;
            control.disabled = true;
            control.setAttribute('aria-disabled', 'true');
        });
        const chatInput = container.querySelector('#chat-input');
        if (chatInput) chatInput.placeholder = platformPlayer?'Scrivi al tavolo…':'Sessione in sola lettura: chat disattivata per gli ospiti.';
    };
    const blockReadOnly = (message = 'Solo il Master puo modificare questa sessione.') => {
        if (!readOnlyMode) return false;
        if (readonlyStatus) readonlyStatus.textContent = message;
        return true;
    };
    applyReadOnlyLocks();

    const setSessionDrawer = (drawer, open) => {
        if (!sessionShell) return;
        const openTools = drawer === 'tools' && open;
        const openChat = drawer === 'chat' && open;

        sessionShell.dataset.leftOpen = openTools ? 'true' : 'false';
        sessionShell.dataset.chatOpen = openChat ? 'true' : 'false';

        sessionToolsPanel?.setAttribute('aria-hidden', openTools ? 'false' : 'true');
        sessionChatPanel?.setAttribute('aria-hidden', openChat ? 'false' : 'true');
        if (sessionToolsPanel) sessionToolsPanel.inert = !openTools;
        if (sessionChatPanel) sessionChatPanel.inert = !openChat;
        container.querySelector('.dnd-table-area').inert = openChat;
        if (openChat) container.querySelector('#closeSessionChat').focus({ preventScroll: true });
        sessionMenuToggle?.setAttribute('aria-expanded', openTools ? 'true' : 'false');
        sessionChatToggle?.setAttribute('aria-expanded', openChat ? 'true' : 'false');
        sessionMenuToggle?.classList.toggle('active', openTools);
        sessionChatToggle?.classList.toggle('active', openChat);
        document.body.classList.toggle('dnd-session-tools-open', openTools);
        document.body.classList.toggle('dnd-session-chat-open', openChat);
    };

    const closeSessionDrawers = () => {
        const wasChatOpen = sessionShell?.dataset.chatOpen === 'true';
        const focusedInDrawer = document.activeElement?.closest('.dnd-session-panel');
        setSessionDrawer('none', false);
        if (focusedInDrawer) (wasChatOpen ? sessionChatToggle : sessionMenuToggle)?.focus({ preventScroll: true });
    };
    sessionMenuToggle.onclick = () => setSessionDrawer('tools', sessionShell?.dataset.leftOpen !== 'true');
    sessionChatToggle.onclick = () => setSessionDrawer('chat', sessionShell?.dataset.chatOpen !== 'true');
    container.querySelector('#closeSessionMenu').onclick = closeSessionDrawers;
    container.querySelector('#closeSessionChat').onclick = closeSessionDrawers;
    container.querySelector('[data-close-session-drawer]').onclick = closeSessionDrawers;

    const toolButtons = [...container.querySelectorAll('[data-session-tool]')];
    const toolPanels = [...container.querySelectorAll('[data-session-tool-panel]')];
    const setActiveSessionTool = (toolId = 'brief') => {
        toolButtons.forEach(btn => {
            const active = btn.dataset.sessionTool === toolId;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        toolPanels.forEach(panel => {
            panel.hidden = panel.dataset.sessionToolPanel !== toolId;
        });
    };
    toolButtons.forEach(btn => {
        btn.onclick = () => setActiveSessionTool(btn.dataset.sessionTool);
    });
    setActiveSessionTool('brief');

    const handleSessionEscape = (event) => {
        if (event.key === 'Escape' && !document.body.classList.contains('taverna-menu-open')) closeSessionDrawers();
        if (event.key === 'Tab' && sessionShell.dataset.chatOpen === 'true') {
            const controls = [...sessionChatPanel.querySelectorAll('button, input, textarea, summary, [tabindex="0"]')]
                .filter(el => !el.disabled && el.getClientRects().length);
            const first = controls[0], last = controls.at(-1);
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }
    };
    window.addEventListener('keydown', handleSessionEscape);

    // Keep the HUD below the actual toolbar, including wrapped mobile controls.
    // The height is read once right away too: ResizeObserver only speaks on
    // changes, so the first frame would otherwise sit on the CSS fallback.
    const sessionToolbar = container.querySelector('.dnd-table-topbar');
    const syncToolbarHeight = () => {
        if (!sessionShell || !sessionToolbar) return;
        sessionShell.style.setProperty('--session-toolbar-height', `${sessionToolbar.offsetHeight}px`);
    };
    const toolbarObserver = new ResizeObserver(syncToolbarHeight);
    toolbarObserver.observe(sessionToolbar);
    syncToolbarHeight();
    requestAnimationFrame(syncToolbarHeight);

    const tabletopDiv = container.querySelector('#tabletop-container');
    showTabletop(tabletopDiv, sessionId, {
        mapUrl: sessionData.map_url || sessionData.data?.mapUrl || '',
        timeOfDay: sessionState.timeOfDay,
        weather: sessionState.weather,
        gridVisible: sessionState.gridVisible,
        gridSize: sessionState.map_grid_size,
        localMode,
        readOnly: readOnlyMode,
        playerUserId: platformPlayer ? dbUserId : null,
        localStore,
        onTokensChange: (tokens) => renderTokenList(tokens)
    });

    const chatMsgs = container.querySelector('#chat-msgs');
    const recentChatDocs = [];
    const renderedMessageIds = new Set();
    const renderMessage = (doc) => {
        if (!doc || (doc.id && renderedMessageIds.has(doc.id))) return;
        if (doc.id) renderedMessageIds.add(doc.id);
        const nearBottom = chatMsgs.scrollHeight - chatMsgs.scrollTop - chatMsgs.clientHeight < 80;
        const div = document.createElement('div');
        const senderName = doc.sender_name || 'Sistema';
        const isAiMessage = /(^|\s)(Oracolo|AI|Oste AI|Master AI|Compagno AI)/i.test(senderName);
        div.className = `dnd-chat-message ${doc.is_roll ? 'roll' : ''} ${isAiMessage ? 'ai' : ''}`;
        div.innerHTML = `
            <strong>${escapeHTML(senderName)}</strong>
            ${isAiMessage && !doc.is_roll ? `<div class="oracle-md">${renderOracleMarkdown(doc.message || '')}</div>` : `<p>${escapeHTML(doc.message || '')}</p>`}
        `;
        chatMsgs.appendChild(div);
        recentChatDocs.push({
            name: senderName,
            sender: isAiMessage ? 'ai' : 'user',
            message: doc.message || '',
            isRoll: Boolean(doc.is_roll)
        });
        if (recentChatDocs.length > 24) recentChatDocs.splice(0, recentChatDocs.length - 24);
        if (nearBottom) chatMsgs.scrollTo({ top: chatMsgs.scrollHeight, behavior: 'instant' });
    };

    const sendMsg = async (message, isRoll = false, overrides = {}) => {
        if (!String(message).trim()) return;
        if (readOnlyMode && !platformPlayer && !overrides.allowReadOnly) {
            blockReadOnly('Chat disattivata per gli ospiti: il Master resta l’unico a modificare il tavolo.');
            return;
        }
        try {
            const payload = {
                session_id: sessionId,
                sender_id: overrides.sender_id === undefined ? dbUserId : overrides.sender_id,
                sender_name: String(overrides.sender_name || currentUserName).slice(0,80),
                message: String(message).slice(0,4000),
                is_roll: isRoll
            };
            const { data, error } = localMode
                ? localStore.chat.insert(payload)
                : await supabase.from(TABLES.chat).insert([payload]).select('*').single();
            if (error) throw error;
            if (data) renderMessage(data);
            return true;
        } catch (err) {
            console.error('Errore invio chat:', err);
            const status=container.querySelector('#chatDeliveryStatus');
            if(status)status.textContent='Messaggio non inviato. Controlla il collegamento e riprova.';
            return false;
        }
    };

    const showRollResult = ({ label = 'Tiro dadi', result, mod = 0, mode = 'normal', faces = 20, count = 1 } = {}) => {
        if (!result) return;
        const rollDisplay = container.querySelector('#rollDisplay');
        const cubeValue = container.querySelector('#rollCubeValue');
        const rollCube = container.querySelector('#rollCube');
        const rollLabel = container.querySelector('#rollLabel');
        const rollTotal = container.querySelector('#rollTotal');
        const rollBreakdown = container.querySelector('#rollBreakdown');
        if (!rollDisplay || !rollCube || !cubeValue || !rollLabel || !rollTotal || !rollBreakdown) return;

        const modeText = mode === 'adv' ? 'vantaggio' : mode === 'dis' ? 'svantaggio' : '';
        const modText = mod ? ` ${formatMod(mod)}` : '';
        const rollsText = Array.isArray(result.rolls) ? result.rolls.join(', ') : '';
        const labelText = String(label);
        rollLabel.textContent = modeText && !labelText.toLowerCase().includes(modeText) ? `${labelText} (${modeText})` : labelText;
        animateDiceRoll({
            display: rollDisplay,
            die: rollCube,
            faceValue: cubeValue,
            totalElement: rollTotal,
            breakdownElement: rollBreakdown,
            faces,
            count,
            rolls: result.rolls,
            total: result.total,
            mode,
            breakdown: rollsText ? `${rollsText}${modText}` : modText.trim(),
            reducedMotion: getCachedAppPreference('tabletop.dice_animation', true) === false
                || document.documentElement.classList.contains('app-reduced-motion')
        });
    };

    let messagesLoading=false;
    const loadMessages = async () => {
        if(sessionDisposed||messagesLoading)return;messagesLoading=true;
        try {
            const { data, error } = localMode
                ? localStore.chat.list(sessionId)
                : await supabase
                        .from(TABLES.chat)
                        .select('*')
                        .eq('session_id', sessionId)
                        .order('created_at', { ascending: false })
                        .limit(80);
            if (error) throw error;
            if(sessionDisposed)return;
            (localMode?(data||[]):[...(data||[])].reverse()).forEach(renderMessage);
        } catch (err) {
            console.warn('Chat non caricata:', err);
        } finally {messagesLoading=false;}
    };
    loadMessages();
    const chatPoll=localMode?null:setInterval(loadMessages,3000);

    let chatSubscription = null;
    if (!localMode) {
        try {
            chatSubscription = supabase.channel(`dnd-chat-${sessionId}`)
                .on('postgres_changes', {
                    event: 'INSERT',
                    schema: 'public',
                    table: TABLES.chat,
                    filter: `session_id=eq.${sessionId}`
                }, payload => {
                    renderMessage(payload.new);
                })
                .subscribe();
        } catch (err) {
            console.warn('Realtime chat non disponibile:', err);
        }
    }

    const activeInitiativeName = () => sessionState.initiative[0]?.name || '';

    const updateSessionHud = () => {
        const round = container.querySelector('#sessionHudRound');
        const turn = container.querySelector('#sessionHudTurn');
        const scene = container.querySelector('#sessionHudScene');
        if (round) round.textContent = `Round ${sessionState.round}`;
        if (turn) turn.textContent = activeInitiativeName() ? `Turno: ${activeInitiativeName()}` : 'Turno: libero';
        if (scene) scene.textContent = sessionState.scene || sessionState.public_summary || sessionData.data?.objectives || 'Nessuna scena attiva';
    };

    const renderInitiative = () => {
        const list = container.querySelector('#initiativeList');
        container.querySelector('#roundValue').textContent = sessionState.round;
        list.innerHTML = sessionState.initiative.length ? sessionState.initiative.map((item, index) => `
            <div class="initiative-item ${index === 0 ? 'active' : ''}">
                <span>${escapeHTML(item.name)}${item.ac ? ` <small>CA ${escapeHTML(item.ac)}</small>` : ''}</span>
                <div>
                    <strong>${escapeHTML(item.value)}</strong>
                    <button type="button" data-remove-initiative="${index}" aria-label="Rimuovi turno">x</button>
                </div>
            </div>
        `).join('') : `<p class="dnd-muted">Nessun turno.</p>`;
        list.querySelectorAll('[data-remove-initiative]').forEach(btn => {
            btn.onclick = () => {
                if (blockReadOnly()) return;
                sessionState.initiative.splice(Number(btn.dataset.removeInitiative), 1);
                renderInitiative();
                saveSessionData();
            };
        });
        updateSessionHud();
        applyReadOnlyLocks();
    };

    const syncSessionControls = () => {
        const activeId = document.activeElement?.id;
        const setField = (id, value) => {
            const el = container.querySelector(`#${id}`);
            if (el && activeId !== id) el.value = value || '';
        };
        setField('sceneInput', sessionState.scene);
        setField('publicSummary', sessionState.public_summary);
        setField('liveNotes', sessionState.live_notes);
        const objective = container.querySelector('#objectiveDone');
        if (objective && activeId !== 'objectiveDone') objective.checked = Boolean(sessionState.objective_done);
        const aiMode = container.querySelector('#aiMode');
        if (aiMode && activeId !== 'aiMode') aiMode.value = sessionState.aiMode || 'master';
        const aiAutoReply = container.querySelector('#aiAutoReply');
        if (aiAutoReply && activeId !== 'aiAutoReply') aiAutoReply.checked = Boolean(sessionState.aiAutoReply);
        const timeButton = container.querySelector('#toggleDayNight');
        const gridButton = container.querySelector('#toggleGrid');
        if (timeButton) timeButton.textContent = sessionState.timeOfDay === 'night' ? 'NOTTE' : 'GIORNO';
        if (gridButton) gridButton.textContent = sessionState.gridVisible ? 'GRIGLIA ON' : 'GRIGLIA OFF';
        container.querySelectorAll('[data-time-of-day]').forEach(btn => {
            const active = btn.dataset.timeOfDay === sessionState.timeOfDay;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        container.querySelectorAll('[data-weather]').forEach(btn => {
            const active = btn.dataset.weather === sessionState.weather;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        const environmentStatus = container.querySelector('#environmentStatus');
        if (environmentStatus) environmentStatus.textContent = `${sessionState.timeOfDay === 'night' ? 'Notte' : 'Giorno'} · ${WEATHER_LABELS[sessionState.weather]}`;
        window.__dndMapApi?.setTimeOfDay?.(sessionState.timeOfDay);
        window.__dndMapApi?.setWeather?.(sessionState.weather);
        window.__dndMapApi?.setGridVisible?.(sessionState.gridVisible);
        window.__dndMapApi?.setGridSize?.(sessionState.map_grid_size);
        renderInitiative();
        updateSessionHud();
        applyReadOnlyLocks();
    };

    const getPersistentSessionState = () => ({
        initiative: sessionState.initiative,
        round: sessionState.round,
        turnCount: sessionState.turnCount,
        timeOfDay: sessionState.timeOfDay,
        weather: sessionState.weather,
        fogEnabled: sessionState.timeOfDay === 'night',
        gridVisible: sessionState.gridVisible,
        map_grid_size: sessionState.map_grid_size,
        live_notes: sessionState.live_notes,
        scene: sessionState.scene,
        public_summary: sessionState.public_summary,
        objective_done: sessionState.objective_done,
        ai: {
            mode: sessionState.aiMode,
            autoReply: sessionState.aiAutoReply
        }
    });

    const saveSessionData = async () => {
        if (readOnlyMode) return;
        try {
            const nextData = { ...(sessionData.data || {}), ...getPersistentSessionState() };
            sessionData.data = nextData;
            if (localMode) {
                localStore.sessions.updateData(sessionId, nextData);
                return;
            }
            await supabase.from(TABLES.sessions).update({ data: nextData }).eq('id', sessionId);
        } catch (err) {
            console.warn('Stato sessione non salvato:', err);
        }
    };

    const applySharedSession = record => {
                    const nextData = record?.data || {};
                    sessionData.data = nextData;
                    sessionState.initiative = Array.isArray(nextData.initiative) ? nextData.initiative : [];
                    sessionState.round = Number(nextData.round || 1);
                    sessionState.turnCount = Number(nextData.turnCount || 0);
                    sessionState.timeOfDay = nextData.timeOfDay === 'night' || nextData.fogEnabled === true ? 'night' : 'day';
                    sessionState.weather = ['clear', 'rain', 'storm', 'snow', 'mist'].includes(nextData.weather) ? nextData.weather : 'clear';
                    sessionState.gridVisible = nextData.gridVisible !== false;
                    sessionState.map_grid_size = Number(nextData.map_grid_size || sessionState.map_grid_size || 50);
                    sessionState.live_notes = readOnlyMode ? '' : (nextData.live_notes || '');
                    sessionState.scene = nextData.scene || '';
                    sessionState.public_summary = nextData.public_summary || '';
                    sessionState.objective_done = Boolean(nextData.objective_done);
                    sessionState.aiMode = readOnlyMode ? 'master' : (nextData.ai?.mode || sessionState.aiMode || 'master');
                    sessionState.aiAutoReply = readOnlyMode ? false : Boolean(nextData.ai?.autoReply);
                    syncSessionControls();
    };
    let platformPoll = null, platformPolling = false;
    if(platformPlayer && readOnlyMode)platformPoll=setInterval(async()=>{
        if(platformPolling)return;platformPolling=true;
        try{const {data,error}=await supabase.rpc('get_platform_dnd_session',{p_session_id:sessionId});
            if(sessionDisposed)return;
            if(error)throw error;
            if(!data){cleanupSessionView();container.textContent='Collegamento terminato. Rientra dalla sezione Multiplayer.';return;}
            if(container.isConnected)applySharedSession(data);
        }catch(error){console.warn('Aggiornamento tavolo non disponibile:',error);}
        finally{platformPolling=false;}
    },2500);
    // Gli invitati non hanno SELECT sulla tabella (le note del Master restano
    // private): ricevono gli aggiornamenti dalla RPC filtrata, non da Realtime.
    let sharedPoll = null, sharedPolling = false;
    if (options.sharedInvite && readOnlyMode) sharedPoll = setInterval(async () => {
        if (sharedPolling || sessionDisposed) return;
        sharedPolling = true;
        try {
            const { data, error } = await supabase.rpc('get_shared_dnd_session', { p_session_id: sessionId });
            if (sessionDisposed) return;
            if (error) throw error;
            if (!data) { cleanupSessionView(); container.textContent = 'Collegamento terminato. Chiedi un nuovo invito al Master.'; return; }
            if (container.isConnected) applySharedSession(data);
        } catch (error) {
            console.warn('Aggiornamento tavolo condiviso non disponibile:', error);
        } finally {
            sharedPolling = false;
        }
    }, 2500);
    let sessionSubscription = null;
    if (!localMode && !readOnlyMode) {
        try {
            sessionSubscription = supabase.channel(`dnd-session-${sessionId}`)
                .on('postgres_changes', {
                    event: 'UPDATE',
                    schema: 'public',
                    table: TABLES.sessions,
                    filter: `id=eq.${sessionId}`
                }, payload => {
                    applySharedSession(payload.new);
                })
                .subscribe();
        } catch (err) {
            console.warn('Realtime stato sessione non disponibile:', err);
        }
    }

    let presenceChannel = null;
    const renderPresence = () => {
        const presenceEl = container.querySelector('#sessionPresence');
        if (!presenceEl) return;
        const state = presenceChannel?.presenceState?.() || {};
        const people = Object.values(state).flat();
        const uniquePeople = new Map();
        people.forEach((person, index) => {
            const key = person.user_id || person.userId || person.name || `${person.joined_at || 'guest'}-${index}`;
            uniquePeople.set(key, person);
        });
        if (!uniquePeople.size) {
            uniquePeople.set(dbUserId, {
                name: currentUserName,
                role: participantRole
            });
        }
        const labels = [...uniquePeople.values()]
            .slice(0, 6)
            .map(person => `${person.name || 'Giocatore'}${person.role ? ` (${person.role})` : ''}`);
        const extra = uniquePeople.size > labels.length ? ` +${uniquePeople.size - labels.length}` : '';
        presenceEl.textContent = `Online: ${labels.join(', ')}${extra}`;
    };
    if (!localMode) {
        try {
            presenceChannel = supabase.channel(`dnd-presence-${sessionId}`, {
                config: { presence: { key: dbUserId } }
            })
                .on('presence', { event: 'sync' }, renderPresence)
                .on('presence', { event: 'join' }, renderPresence)
                .on('presence', { event: 'leave' }, renderPresence)
                .subscribe(async (status) => {
                    if (status === 'SUBSCRIBED') {
                        await presenceChannel.track({
                            user_id: dbUserId,
                            name: currentUserName,
                            role: participantRole,
                            joined_at: new Date().toISOString()
                        });
                        renderPresence();
                    }
                });
        } catch (err) {
            console.warn('Presence sessione non disponibile:', err);
        }
    }
    renderPresence();

    const cleanupSessionView = () => {
        sessionDisposed=true;
        clearInterval(chatPoll);
        clearInterval(platformPoll);
        clearInterval(sharedPoll);
        toolbarObserver.disconnect();
        window.__dndMapApi?.cleanup();
        if (chatSubscription && supabase.removeChannel) supabase.removeChannel(chatSubscription);
        if (sessionSubscription && supabase.removeChannel) supabase.removeChannel(sessionSubscription);
        if (presenceChannel && supabase.removeChannel) supabase.removeChannel(presenceChannel);
        window.removeEventListener('keydown', handleSessionEscape);
        document.documentElement.style.overflow = '';
        document.body.style.overflow = '';
        document.body.style.touchAction = '';
        document.body.classList.remove('dnd-session-active', 'dnd-session-tools-open', 'dnd-session-chat-open');
        if (window.__dndSessionCleanup === cleanupSessionView) window.__dndSessionCleanup = null;
    };
    window.__dndSessionCleanup = cleanupSessionView;

    renderInitiative();
    updateSessionHud();

    function renderTokenList(tokens = []) {
        const list = container.querySelector('#tokenList');
        const inspector = container.querySelector('#tokenInspector');
        if (!list) return;
        if (!tokens.length) {
            sessionState.selectedTokenId = null;
        } else if (!sessionState.selectedTokenId || !tokens.some(token => String(token.id) === String(sessionState.selectedTokenId))) {
            sessionState.selectedTokenId = String(tokens[0].id);
        }
        const hpText = (token) => {
            const hp = token.data?.hp;
            const hpMax = token.data?.hp_max;
            if (hp === undefined && hpMax === undefined) return '';
            return `PF ${escapeHTML(hp ?? '?')}/${escapeHTML(hpMax ?? '?')}${token.data?.armorClass ? ` • CA ${escapeHTML(token.data.armorClass)}` : ''}`;
        };
        list.innerHTML = tokens.length ? tokens.map(token => `
            <div class="token-list-item ${String(token.id) === String(sessionState.selectedTokenId) ? 'active' : ''}" data-select-token="${escapeHTML(token.id)}">
                <span style="--token-color:${escapeHTML(token.color || '#c77dff')}">${escapeHTML(token.name || 'Token')} <small>${hpText(token)}</small></span>
                <div>
                    <button type="button" data-focus-token="${escapeHTML(token.id)}">FOCUS</button>
                    <button type="button" data-damage-token="${escapeHTML(token.id)}">-5</button>
                    <button type="button" data-heal-token="${escapeHTML(token.id)}">+5</button>
                    <button type="button" data-delete-token="${escapeHTML(token.id)}">X</button>
                </div>
            </div>
        `).join('') : `<p class="dnd-muted">Nessun token in mappa.</p>`;

        list.querySelectorAll('[data-select-token]').forEach(item => {
            item.onclick = () => {
                sessionState.selectedTokenId = item.dataset.selectToken;
                renderTokenList(window.__dndMapApi?.getTokens?.() || tokens);
            };
        });
        list.querySelectorAll('[data-focus-token]').forEach(btn => {
            btn.onclick = (event) => {
                event.stopPropagation();
                sessionState.selectedTokenId = btn.dataset.focusToken;
                window.__dndMapApi?.focusToken(btn.dataset.focusToken);
                renderTokenList(window.__dndMapApi?.getTokens?.() || tokens);
            };
        });
        const updateTokenHp = async (id, delta) => {
            if (blockReadOnly()) return;
            const token = window.__dndMapApi?.getTokens().find(item => String(item.id) === String(id));
            if (!token) return;
            const currentHp = toNumber(token.data?.hp ?? token.data?.hp_max, 0);
            const maxHp = toNumber(token.data?.hp_max ?? currentHp, currentHp);
            const nextHp = Math.max(0, Math.min(maxHp || 999, currentHp + delta));
            await window.__dndMapApi?.updateToken(id, { data: { hp: nextHp, hp_max: maxHp } });
            sendMsg(`${token.name || 'Token'} ${delta < 0 ? 'subisce' : 'recupera'} ${Math.abs(delta)} PF (${nextHp}/${maxHp}).`);
        };
        list.querySelectorAll('[data-damage-token]').forEach(btn => {
            btn.onclick = (event) => {
                event.stopPropagation();
                updateTokenHp(btn.dataset.damageToken, -5);
            };
        });
        list.querySelectorAll('[data-heal-token]').forEach(btn => {
            btn.onclick = (event) => {
                event.stopPropagation();
                updateTokenHp(btn.dataset.healToken, 5);
            };
        });
        list.querySelectorAll('[data-delete-token]').forEach(btn => {
            btn.onclick = async (event) => {
                event.stopPropagation();
                if (blockReadOnly()) return;
                try {
                    await window.__dndMapApi?.deleteToken(btn.dataset.deleteToken);
                } catch (err) {
                    alert(`Errore rimozione token: ${err.message}`);
                }
            };
        });

        if (!inspector) {
            applyReadOnlyLocks();
            return;
        }
        const selectedToken = tokens.find(token => String(token.id) === String(sessionState.selectedTokenId));
        if (!selectedToken) {
            inspector.innerHTML = `<p class="dnd-muted">Seleziona un token per modificare PF, CA, condizioni e note.</p>`;
            applyReadOnlyLocks();
            return;
        }
        const selectedConditions = joinConditions(selectedToken.data?.conditions || []);
        inspector.innerHTML = `
            <form id="tokenInspectorForm">
                <div class="token-inspector-head">
                    <strong>${escapeHTML(selectedToken.name || 'Token')}</strong>
                    <span>${selectedToken.data?.armorClass ? `CA ${escapeHTML(selectedToken.data.armorClass)}` : 'CA non impostata'}</span>
                </div>
                <label>Nome<input id="inspectTokenName" value="${escapeHTML(selectedToken.name || '')}"></label>
                <label>Immagine<input id="inspectTokenImg" value="${escapeHTML(selectedToken.img || '')}" placeholder="https://..."></label>
                <div class="token-inspector-grid">
                    <label>Colore<input id="inspectTokenColor" type="color" value="${escapeHTML(selectedToken.color || '#c77dff')}"></label>
                    <label>PF<input id="inspectTokenHp" type="number" value="${escapeHTML(selectedToken.data?.hp ?? '')}"></label>
                    <label>PF max<input id="inspectTokenHpMax" type="number" value="${escapeHTML(selectedToken.data?.hp_max ?? '')}"></label>
                    <label>CA<input id="inspectTokenAc" type="number" value="${escapeHTML(selectedToken.data?.armorClass ?? '')}"></label>
                </div>
                <label>Condizioni<input id="inspectTokenConditions" value="${escapeHTML(selectedConditions)}" placeholder="avvelenato, prono..."></label>
                <label>Note<textarea id="inspectTokenNotes" placeholder="Note rapide">${escapeHTML(selectedToken.data?.notes || '')}</textarea></label>
                <div class="token-inspector-damage">
                    <input id="inspectHpDelta" type="number" min="1" value="5" aria-label="Quantita PF">
                    <button type="button" id="inspectDamage">DANNO</button>
                    <button type="button" id="inspectHeal">CURA</button>
                </div>
                <div class="token-inspector-actions">
                    <button type="button" id="saveTokenInspector" class="btn-primary">SALVA TOKEN</button>
                    <button type="button" id="tokenToInitiative" class="btn-back-glass">INIZIATIVA</button>
                    <button type="button" id="duplicateToken" class="btn-back-glass">DUPLICA</button>
                </div>
            </form>
        `;

        inspector.querySelector('#tokenInspectorForm').onsubmit = event => event.preventDefault();
        inspector.querySelector('#saveTokenInspector').onclick = async () => {
            if (blockReadOnly()) return;
            const hpMax = toNumber(inspector.querySelector('#inspectTokenHpMax').value, toNumber(selectedToken.data?.hp_max, 0));
            const hp = clampNumber(inspector.querySelector('#inspectTokenHp').value, 0, hpMax || 999);
            const armorClass = toNumber(inspector.querySelector('#inspectTokenAc').value, toNumber(selectedToken.data?.armorClass, 10));
            try {
                await window.__dndMapApi?.updateToken(selectedToken.id, {
                    name: inspector.querySelector('#inspectTokenName').value.trim() || 'Token',
                    img: inspector.querySelector('#inspectTokenImg').value.trim(),
                    color: inspector.querySelector('#inspectTokenColor').value || '#c77dff',
                    data: {
                        hp,
                        hp_max: hpMax,
                        armorClass,
                        conditions: splitConditions(inspector.querySelector('#inspectTokenConditions').value),
                        notes: inspector.querySelector('#inspectTokenNotes').value
                    }
                });
            } catch (err) {
                alert(`Errore salvataggio token: ${err.message}`);
            }
        };
        inspector.querySelector('#inspectDamage').onclick = () => {
            if (blockReadOnly()) return;
            const delta = Math.max(1, toNumber(inspector.querySelector('#inspectHpDelta').value, 5));
            updateTokenHp(selectedToken.id, -delta);
        };
        inspector.querySelector('#inspectHeal').onclick = () => {
            if (blockReadOnly()) return;
            const delta = Math.max(1, toNumber(inspector.querySelector('#inspectHpDelta').value, 5));
            updateTokenHp(selectedToken.id, delta);
        };
        inspector.querySelector('#tokenToInitiative').onclick = () => {
            if (blockReadOnly()) return;
            const result = rollDice(20);
            showRollResult({
                label: `Iniziativa ${selectedToken.name || 'Token'}`,
                result,
                faces: 20
            });
            addInitiativeEntry({
                token_id: selectedToken.id,
                name: selectedToken.name || 'Token',
                value: result.total,
                hp: selectedToken.data?.hp,
                hp_max: selectedToken.data?.hp_max,
                ac: selectedToken.data?.armorClass
            });
        };
        inspector.querySelector('#duplicateToken').onclick = async () => {
            if (blockReadOnly()) return;
            try {
                await window.__dndMapApi?.addToken({
                    name: `${selectedToken.name || 'Token'} copia`,
                    img: selectedToken.img || '',
                    color: selectedToken.color || '#c77dff',
                    character_id: selectedToken.character_id || null,
                    data: { ...(selectedToken.data || {}) }
                });
            } catch (err) {
                alert(`Errore duplicazione token: ${err.message}`);
            }
        };
        applyReadOnlyLocks();
    }

    const addTokenButton = container.querySelector('#addToken');
    const tokenImgInput = container.querySelector('#tokenImg');
    const tokenImgFileInput = container.querySelector('#tokenImgFile');
    const tokenImgFileLabel = container.querySelector('#tokenImgFileLabel');
    const tokenImagePreview = container.querySelector('#tokenImagePreview');
    const tokenImagePreviewImg = container.querySelector('#tokenImagePreviewImg');
    const tokenImageName = container.querySelector('#tokenImageName');
    const tokenImageStatus = container.querySelector('#tokenImageStatus');
    let tokenImageFileData = '';

    const hideTokenImagePreview = () => {
        tokenImagePreview.hidden = true;
        tokenImagePreviewImg.removeAttribute('src');
        tokenImageName.textContent = 'Immagine token';
    };

    const showTokenImagePreview = (source, name = 'Immagine token') => {
        if (!source) {
            hideTokenImagePreview();
            return;
        }
        tokenImagePreviewImg.src = source;
        tokenImageName.textContent = name;
        tokenImagePreview.hidden = false;
    };

    const resetTokenImageFields = () => {
        tokenImageFileData = '';
        tokenImgInput.value = '';
        tokenImgFileInput.value = '';
        tokenImgFileLabel.textContent = 'CARICA FOTO';
        tokenImageStatus.textContent = '';
        tokenImageStatus.classList.remove('is-error');
        hideTokenImagePreview();
    };

    tokenImgFileInput.onchange = async (event) => {
        if (blockReadOnly()) return;
        const file = event.target.files?.[0];
        if (!file) return;

        addTokenButton.disabled = true;
        tokenImgFileLabel.textContent = 'ELABORO...';
        tokenImageStatus.textContent = 'Preparazione foto...';
        tokenImageStatus.classList.remove('is-error');
        try {
            tokenImageFileData = await prepareTokenImageFile(file);
            tokenImgInput.value = '';
            tokenImgFileLabel.textContent = 'CAMBIA FOTO';
            tokenImageStatus.textContent = 'Foto pronta';
            showTokenImagePreview(tokenImageFileData, file.name);
        } catch (err) {
            tokenImageFileData = '';
            tokenImgFileInput.value = '';
            tokenImgFileLabel.textContent = 'CARICA FOTO';
            tokenImageStatus.textContent = err.message;
            tokenImageStatus.classList.add('is-error');
            hideTokenImagePreview();
        } finally {
            addTokenButton.disabled = false;
        }
    };

    tokenImgInput.oninput = () => {
        if (!tokenImgInput.value.trim()) {
            tokenImageStatus.textContent = '';
            tokenImageStatus.classList.remove('is-error');
            return;
        }
        tokenImageFileData = '';
        tokenImgFileInput.value = '';
        tokenImgFileLabel.textContent = 'CARICA FOTO';
        tokenImageStatus.textContent = 'Link pronto';
        tokenImageStatus.classList.remove('is-error');
        hideTokenImagePreview();
    };

    container.querySelector('#clearTokenImage').onclick = () => {
        if (blockReadOnly()) return;
        resetTokenImageFields();
    };

    addTokenButton.onclick = async () => {
        if (blockReadOnly()) return;
        const selectedCharacterId = container.querySelector('#tokenCharacter').value;
        const selectedCharacter = characters.find(char => String(char.id) === String(selectedCharacterId));
        const name = container.querySelector('#tokenName').value.trim() || (selectedCharacter ? getCharacterName(selectedCharacter) : '');
        const img = tokenImageFileData || tokenImgInput.value.trim() || selectedCharacter?.data?.portrait || selectedCharacter?.avatar_url || '';
        const color = container.querySelector('#tokenColor').value || '#c77dff';
        const hp = toNumber(container.querySelector('#tokenHp').value || selectedCharacter?.hp, 10);
        const hpMax = toNumber(container.querySelector('#tokenHpMax').value || selectedCharacter?.hp_max, hp);
        const ac = toNumber(container.querySelector('#tokenAc').value || selectedCharacter?.data?.armorClass, 10);
        const conditions = splitConditions(container.querySelector('#tokenConditions').value);
        if (!name) return;
        try {
            await window.__dndMapApi?.addToken({
                name,
                img,
                color,
                character_id: selectedCharacterId || null,
                data: { hp, hp_max: hpMax, armorClass: ac, conditions, notes: '' }
            });
            container.querySelector('#tokenCharacter').value = '';
            container.querySelector('#tokenName').value = '';
            resetTokenImageFields();
            container.querySelector('#tokenHp').value = '';
            container.querySelector('#tokenHpMax').value = '';
            container.querySelector('#tokenAc').value = '';
            container.querySelector('#tokenConditions').value = '';
        } catch (err) {
            alert(`Errore token: ${err.message}`);
        }
    };

    container.querySelector('#tokenCharacter').onchange = (event) => {
        const selectedCharacter = characters.find(char => String(char.id) === String(event.target.value));
        if (!selectedCharacter) return;
        resetTokenImageFields();
        container.querySelector('#tokenName').value = getCharacterName(selectedCharacter);
        const characterImage = selectedCharacter.data?.portrait || selectedCharacter.avatar_url || '';
        tokenImgInput.value = characterImage;
        showTokenImagePreview(characterImage, 'Immagine personaggio');
        container.querySelector('#tokenHp').value = selectedCharacter.hp || 10;
        container.querySelector('#tokenHpMax').value = selectedCharacter.hp_max || selectedCharacter.hp || 10;
        container.querySelector('#tokenAc').value = selectedCharacter.data?.armorClass || 10;
        container.querySelector('#initiativeCharacter').value = event.target.value;
    };

    container.querySelector('#initiativeCharacter').onchange = (event) => {
        const selectedCharacter = characters.find(char => String(char.id) === String(event.target.value));
        if (!selectedCharacter) return;
        container.querySelector('#initiativeName').value = getCharacterName(selectedCharacter);
        container.querySelector('#initiativeValue').value = '';
    };

    const addInitiativeEntry = (entry) => {
        if (blockReadOnly()) return;
        sessionState.initiative.push(entry);
        sessionState.initiative.sort((a, b) => b.value - a.value);
        renderInitiative();
        saveSessionData();
    };

    container.querySelector('#addInitiative').onclick = () => {
        if (blockReadOnly()) return;
        const name = container.querySelector('#initiativeName').value.trim();
        const value = Number(container.querySelector('#initiativeValue').value || 0);
        if (!name) return;
        addInitiativeEntry({ name, value });
        container.querySelector('#initiativeName').value = '';
        container.querySelector('#initiativeValue').value = '';
    };

    container.querySelector('#rollCharacterInitiative').onclick = () => {
        if (blockReadOnly()) return;
        const selectedCharacterId = container.querySelector('#initiativeCharacter').value;
        const selectedCharacter = characters.find(char => String(char.id) === String(selectedCharacterId));
        if (!selectedCharacter) return;
        const initiativeMod = getCharacterInitiativeMod(selectedCharacter);
        const result = rollDice(20, 1, initiativeMod);
        showRollResult({
            label: `Iniziativa ${getCharacterName(selectedCharacter)}`,
            result,
            mod: initiativeMod,
            faces: 20
        });
        addInitiativeEntry({
            id: selectedCharacter.id,
            name: getCharacterName(selectedCharacter),
            value: result.total,
            hp: selectedCharacter.hp,
            hp_max: selectedCharacter.hp_max,
            ac: selectedCharacter.data?.armorClass
        });
        renderInitiative();
    };

    container.querySelector('#sortInitiative').onclick = () => {
        if (blockReadOnly()) return;
        sessionState.initiative.sort((a, b) => b.value - a.value);
        renderInitiative();
        saveSessionData();
    };

    container.querySelector('#nextTurn').onclick = () => {
        if (blockReadOnly()) return;
        if (sessionState.initiative.length > 1) {
            sessionState.initiative.push(sessionState.initiative.shift());
            sessionState.turnCount += 1;
            sessionState.round = Math.floor(sessionState.turnCount / sessionState.initiative.length) + 1;
            renderInitiative();
            saveSessionData();
            sendMsg(`Turno: ${activeInitiativeName()} (round ${sessionState.round}).`, true);
        }
    };

    container.querySelector('#prevTurn').onclick = () => {
        if (blockReadOnly()) return;
        if (sessionState.initiative.length > 1) {
            sessionState.initiative.unshift(sessionState.initiative.pop());
            sessionState.turnCount = Math.max(0, sessionState.turnCount - 1);
            sessionState.round = Math.floor(sessionState.turnCount / sessionState.initiative.length) + 1;
            renderInitiative();
            saveSessionData();
            sendMsg(`Turno precedente: ${activeInitiativeName()} (round ${sessionState.round}).`, true);
        }
    };

    container.querySelector('#clearInitiative').onclick = () => {
        if (blockReadOnly()) return;
        if (!sessionState.initiative.length) return;
        if (!confirm('Svuotare tutta la lista iniziativa?')) return;
        sessionState.initiative = [];
        sessionState.round = 1;
        sessionState.turnCount = 0;
        renderInitiative();
        saveSessionData();
    };

    container.querySelector('#saveLiveNotes').onclick = () => {
        if (blockReadOnly()) return;
        sessionState.scene = container.querySelector('#sceneInput').value.trim();
        sessionState.public_summary = container.querySelector('#publicSummary').value;
        sessionState.live_notes = container.querySelector('#liveNotes').value;
        sessionState.objective_done = container.querySelector('#objectiveDone').checked;
        saveSessionData();
        sendMsg(`Aggiornamento sessione: ${sessionState.scene || 'note live salvate'}`);
    };

    const getAIBotName = () => {
        if (sessionState.aiMode === 'player') return 'Oracolo · Compagno';
        if (sessionState.aiMode === 'rules') return 'Oracolo · Regole';
        return 'Oracolo · Master';
    };

    const setAIStatus = (message = '') => {
        const status = container.querySelector('#aiStatus');
        if (status) status.textContent = message;
    };

    const buildAIContext = (trigger = 'manual') => ({
        trigger,
        adventureOutline: sessionData.data?.adventureOutline || '',
        companion: sessionData.data?.companion || '',
        session: {
            id: sessionId,
            systemId: sessionSystem.id,
            name: sessionData.name || 'Tavolo Live',
            status: sessionData.status || 'attiva',
            partyLevel: sessionData.party_level || 1,
            partyName: sessionData.party_name || '',
            location: sessionData.location || '',
            description: sessionData.description || '',
            scene: sessionState.scene,
            publicSummary: sessionState.public_summary,
            objectives: sessionData.data?.objectives || '',
            round: sessionState.round,
            activeTurn: activeInitiativeName() || 'libero'
        },
        user: {
            id: currentUserId,
            name: currentUserName
        },
        initiative: sessionState.initiative.slice(0, 20).map(item => ({
            name: item.name,
            value: item.value,
            hp: item.hp,
            hpMax: item.hp_max,
            ac: item.ac
        })),
        tokens: (window.__dndMapApi?.getTokens?.() || []).slice(0, 30).map(token => ({
            name: token.name,
            x: token.x,
            y: token.y,
            hp: token.data?.hp,
            hpMax: token.data?.hp_max,
            ac: token.data?.armorClass,
            conditions: token.data?.conditions || []
        }))
    });

    const askSessionAI = async (prompt, trigger = 'manual') => {
        if (blockReadOnly('Oracolo di sessione controllato dal Master.')) return;
        if (container.querySelector('#askSessionAI')?.disabled) return;
        const cleanPrompt = String(prompt || '').trim();
        if (!cleanPrompt) return;

        const aiButton = container.querySelector('#askSessionAI');
        if (aiButton) aiButton.disabled = true;
        setAIStatus("L'AI sta pensando...");

        try {
            const reply = await getAIResponse(cleanPrompt, {
                mode: sessionState.aiMode,
                systemId: sessionSystem.id,
                context: buildAIContext(trigger),
                history: recentChatDocs.slice(-12),
                throwOnError: true
            });
            if (!aiButton?.isConnected) return;
            await sendMsg(reply, false, { sender_id: null, sender_name: getAIBotName() });
            void recordActivity('oracle_answered');
            setAIStatus('Risposta dell’Oracolo inviata in chat.');
        } catch (error) {
            if (aiButton?.isConnected) setAIStatus(error.message);
        } finally {
            if (aiButton?.isConnected) aiButton.disabled = false;
        }
    };

    container.querySelector('#aiMode').onchange = (event) => {
        if (blockReadOnly()) return;
        sessionState.aiMode = event.target.value || 'master';
        saveSessionData();
    };

    container.querySelector('#aiAutoReply').onchange = (event) => {
        if (blockReadOnly()) return;
        sessionState.aiAutoReply = event.target.checked;
        saveSessionData();
    };

    container.querySelector('#askSessionAI').onclick = () => {
        if (blockReadOnly('AI di sessione controllata dal Master.')) return;
        const input = container.querySelector('#aiPrompt');
        const prompt = input.value.trim() || 'Suggerisci il prossimo passo utile per questa sessione.';
        input.value = '';
        askSessionAI(prompt, 'panel');
    };

    container.querySelector('#toggleDayNight').onclick = () => {
        if (blockReadOnly()) return;
        sessionState.timeOfDay = window.__dndMapApi?.toggleDayNight() || (sessionState.timeOfDay === 'day' ? 'night' : 'day');
        syncSessionControls();
        saveSessionData();
    };
    container.querySelectorAll('[data-time-of-day]').forEach(btn => {
        btn.onclick = () => {
            if (blockReadOnly()) return;
            sessionState.timeOfDay = window.__dndMapApi?.setTimeOfDay?.(btn.dataset.timeOfDay) || btn.dataset.timeOfDay;
            syncSessionControls();
            saveSessionData();
        };
    });
    container.querySelectorAll('[data-weather]').forEach(btn => {
        btn.onclick = () => {
            if (blockReadOnly()) return;
            sessionState.weather = window.__dndMapApi?.setWeather?.(btn.dataset.weather) || btn.dataset.weather;
            syncSessionControls();
            saveSessionData();
        };
    });
    container.querySelector('#toggleGrid').onclick = () => {
        if (blockReadOnly()) return;
        sessionState.gridVisible = window.__dndMapApi?.toggleGrid() ?? !sessionState.gridVisible;
        container.querySelector('#toggleGrid').textContent = sessionState.gridVisible ? 'GRIGLIA ON' : 'GRIGLIA OFF';
        saveSessionData();
    };
    container.querySelector('#zoomIn').onclick = () => window.__dndMapApi?.zoomIn();
    container.querySelector('#zoomOut').onclick = () => window.__dndMapApi?.zoomOut();
    container.querySelector('#resetMap').onclick = () => window.__dndMapApi?.resetView();
    container.querySelector('#pingMap').onclick = () => {
        window.__dndMapApi?.pingCenter();
        if (!readOnlyMode) sendMsg(`${currentUserName} segnala un punto sulla mappa.`);
    };

    const readRollMod = () => {
        const raw = String(container.querySelector('#rollMod')?.value || '0').replace(/\s+/g, '');
        const parsed = Number(raw);
        return Number.isFinite(parsed) ? parsed : 0;
    };

    const writeRollMod = (value) => {
        const input = container.querySelector('#rollMod');
        if (!input) return;
        input.value = formatMod(Math.max(-99, Math.min(99, Math.round(Number(value) || 0))));
    };

    const rollAndLog = (faces, count = 1, mod = 0, label = '') => {
        const mode = container.querySelector('#rollMode')?.value || 'normal';
        let result = rollDice(faces, count, mod);
        let prefix = label || `Tira ${count}d${faces === 100 ? '%' : faces}`;
        if (mode !== 'normal' && faces === 20 && count === 1) {
            const first = rollDice(20, 1, 0).rolls[0];
            const second = rollDice(20, 1, 0).rolls[0];
            const chosen = mode === 'adv' ? Math.max(first, second) : Math.min(first, second);
            result = { rolls: [first, second], total: chosen + mod };
            prefix = `${prefix} ${mode === 'adv' ? 'con vantaggio' : 'con svantaggio'}`;
        }
        showRollResult({ label: prefix, result, mod, mode, faces, count });
    };

    container.querySelectorAll('.roll-btn').forEach(btn => {
        btn.onclick = () => {
            if (btn.id === 'rollFormula') return;
            const faces = Number(btn.dataset.dice);
            const mod = readRollMod();
            rollAndLog(faces, 1, mod, `Tira d${faces === 100 ? '%' : faces}`);
        };
    });

    container.querySelectorAll('[data-roll-mod-step]').forEach(btn => {
        btn.onclick = () => writeRollMod(readRollMod() + Number(btn.dataset.rollModStep || 0));
    });

    container.querySelector('#rollMod').onblur = () => writeRollMod(readRollMod());

    container.querySelector('#rollFormula').onclick = () => {
        const formula = container.querySelector('#diceFormula').value;
        const parsed = parseDiceFormula(formula);
        if (!parsed) {
            alert('Formula non valida. Usa esempi come 1d20, 2d6+3, d%.');
            return;
        }
        const totalMod = parsed.mod + readRollMod();
        rollAndLog(
            parsed.faces,
            parsed.count,
            totalMod,
            `Tira ${parsed.count}d${parsed.faces === 100 ? '%' : parsed.faces}${totalMod ? formatMod(totalMod) : ''}`
        );
    };

    const submitChatMessage = async () => {
        if (!platformPlayer && blockReadOnly('Chat disattivata per gli ospiti: il Master resta l’unico a modificare il tavolo.')) return;
        const input = container.querySelector('#chat-input');
        const message = input.value;
        const sent=await sendMsg(message);
        if(!sent)return;
        if(input.value===message)input.value='';
        container.querySelector('#chatDeliveryStatus').textContent='';

        const callsAI = /@(?:oracolo|oste|master|ai|ia)\b/i.test(message) || sessionState.aiAutoReply;
        if (callsAI && !readOnlyMode) {
            askSessionAI(message.replace(/@(?:oracolo|oste|master|ai|ia)\b/ig, '').trim() || message, 'chat');
        }
    };

    container.querySelector('#chatSubmit').onclick = submitChatMessage;
    const chatDeliveryStatus=document.createElement('p');chatDeliveryStatus.id='chatDeliveryStatus';chatDeliveryStatus.setAttribute('role','status');
    container.querySelector('#chatForm').after(chatDeliveryStatus);
    container.querySelector('#platformSessionOnline').onclick=async()=>{
        if(!currentPlatformRoom()){await navigateTo('multiplayer',container);return;}
        try{if(platformPlayer&&!isSessionOwner)return;await sharePlatformDnd(sessionId);await showSession(container,sessionId,options);}
        catch(error){alert(error.message||'Collegamento non disponibile.');}
    };
    const pawnButton=container.querySelector('#platformSessionPawn');
    if(pawnButton)pawnButton.onclick=async()=>{
        pawnButton.disabled=true;
        try{const {data,error}=await supabase.rpc('ensure_platform_pawn',{p_session_id:sessionId,p_name:String(currentUserName||'Giocatore').slice(0,80)});if(error)throw error;window.__dndMapApi?.focusToken?.(data);}
        catch(error){alert(error.message||'Pedina non disponibile.');}
        finally{pawnButton.disabled=false;}
    };
    container.querySelector('#chatForm').onsubmit = (e) => {
        e.preventDefault();
        submitChatMessage();
    };
    container.querySelector('#chat-input').onkeydown = (e) => {
        if (e.key !== 'Enter' || e.shiftKey) return;
        e.preventDefault();
        submitChatMessage();
    };

    container.querySelector('#exitSession').onclick = async () => {
        cleanupSessionView();
        const initDashboard = await sessionSystem.loadDashboard();
        initDashboard(container);
    };
    if (options.startAdventure && sessionData.data?.starterCampaign && !readOnlyMode) {
        void askSessionAI('Presenta la scena iniziale e il mio compagno. Chiedimi il nome del mio personaggio e cosa voglio fare.', 'adventure_start');
    }

}
