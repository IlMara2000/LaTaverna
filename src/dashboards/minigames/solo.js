import { getRoomParticipants } from '../../services/minigameMultiplayer.js';
import { connectOnlineGame } from './onlineGameSession.js';
import { cardPerspective, pickState } from './onlineMatchProtocol.js';
import { setExperienceTheme } from '../../services/experienceTheme.js';
import { updateSidebarContext } from '../../components/layout/Sidebar.js';
import { getLevelDifficultyChance, unlockNextLevel, renderLevelLadder } from '../../services/levels.js';
import { bindOnlineModeButton, renderOnlineModeButton } from './onlineModeButton.js';
import { recordMinigameResult } from '../../services/minigameRecords.js';

/**
 * GIOCO: SOLO - MASTER EDITION (Responsive & Matte Black)
 * Integrazione Scala Livelli + Carte Premium + Regola "SOLO!"
 */

const COLORS = ['red', 'blue', 'green', 'yellow'];

// Colori vibranti per contrastare il Matte Black
const getHex = (color) => {
    const hex = { red: '#ff4444', blue: '#00d2ff', green: '#00ffa3', yellow: '#ffbd39', wild: '#ffffff' };
    return hex[color] || '#ffffff';
};

// Icone disegnate, non emoji: un'emoji dentro una carta cambia forma su ogni
// sistema (e a 0,9rem non si distingue più). Numeri e +2/+4 restano testo,
// quindi i valori si leggono anche senza un font di emoji.
const GLYPHS = {
    SKIP: '<svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M5.6 18.4 18.4 5.6" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
    REV: '<svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true" focusable="false"><path d="M6 9h9a3.5 3.5 0 0 1 0 7H9" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="m9 5.5-3.5 3.5L9 12.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="m12 12.5 3.5 3.5L12 19.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/></svg>',
    WILD: '<svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M12 3a9 9 0 0 1 9 9h-9z" fill="currentColor"/><path d="M12 21a9 9 0 0 1-9-9h9z" fill="currentColor" opacity=".55"/></svg>'
};
const getIcon = val => GLYPHS[val] || val;

// Nomi leggibili per le carte in mano: colore e valore arrivano anche a chi usa
// uno screen reader, non solo a chi vede la carta.
const COLOR_NAMES = { red: 'rosso', blue: 'blu', green: 'verde', yellow: 'giallo', wild: 'jolly' };
const VALUE_NAMES = { SKIP: 'salta turno', REV: 'inverti senso', '+2': 'pesca due', WILD: 'jolly', '+4': 'jolly pesca quattro' };
const cardLabel = card => `${VALUE_NAMES[card.val] || card.val}, ${COLOR_NAMES[card.color] || card.color}`;

export function initSoloGame(container) {
    if (!container) return;
    try { updateSidebarContext("minigames"); } catch(e) { console.log("Sidebar non pronta"); }
    setExperienceTheme('solo', 'experience');

    // BLOCCO SCROLL GLOBALE
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    document.body.style.touchAction = 'none';
    window.scrollTo(0, 0);

    let state = {
        deck: [], discardPile: [], players: [[], [], [], []],
        turn: 0, direction: 1, currentColor: '', currentVal: '',
        gameActive: false, isAnimating: false,
        drawnCardThisTurn: false,
        currentLevel: 1,
        // Nuove variabili per la regola "SOLO!"
        playerSaidSolo: false,
        catchableBots: []
    };

    renderLayout(container, state);
}

const quitGame = async (container) => {
    document.documentElement.style.overflow = '';
    document.body.style.touchAction = '';
    document.body.style.overflow = '';
    try {
        const { showMinigamesList } = await import('../../minigamelist.js');
        showMinigamesList(document.getElementById('app') || container, { filter: 'cards' });
    } catch (e) { window.location.reload(); }
};

// --- 1. LAYOUT PRINCIPALE ---
function renderLayout(container, state) {
    container.innerHTML = `
    <div class="game-master-wrapper solo-game-wrapper fade-in">

        <div id="start-screen" class="game-master-wrapper" style="position: absolute; inset: 0; z-index: 10000; justify-content: center; background: #05010a;">
            <img src="/assets/logo.webp" style="width: 100px; margin-bottom: 25px;" class="pulse-logo">
            <h1 class="main-title" style="font-size: 3.5rem; margin-bottom: 10px;">Solo</h1>
            ${renderOnlineModeButton('solo')}
            <p class="minigame-bot-level-title" style="color: var(--amethyst-light); font-size: 11px; font-weight: 800; letter-spacing: 2px; margin-bottom: 12px;">CONTRO IL BOT</p>

            <div id="levels-container"></div>

            <button id="exit-btn" class="game-btn-action" style="background: transparent; border: none; margin-top: 15px; opacity: 0.6;">TORNA ALLA TAVERNA</button>
        </div>

        <header class="game-master-header solo-game-header">
            <button class="game-btn-action" id="btn-exit-ingame" style="padding: 10px 20px;">← ESCI</button>
            <div id="turn-indicator" class="game-turn-indicator white-turn" style="font-size: 13px; text-transform: uppercase;">CARICAMENTO...</div>
        </header>

        <div class="game-opponents-row solo-opponents-row">
            <div id="bot-1" class="game-bot-pill"><span>BOT 1</span><br><span class="game-bot-count" id="cnt-1">7</span><span style="font-size:9px; opacity:0.5;"> CARTE</span></div>
            <div id="bot-2" class="game-bot-pill"><span>BOT 2</span><br><span class="game-bot-count" id="cnt-2">7</span><span style="font-size:9px; opacity:0.5;"> CARTE</span></div>
            <div id="bot-3" class="game-bot-pill"><span>BOT 3</span><br><span class="game-bot-count" id="cnt-3">7</span><span style="font-size:9px; opacity:0.5;"> CARTE</span></div>
        </div>

        <main class="game-master-table solo-table">
            <div id="status-log" style="position: absolute; top: -10px; font-size: 11px; font-weight: 800; opacity: 0.7;">INIZIO PARTITA</div>

            <div class="game-card-center">
                <div id="deck-draw" class="game-card-unit back" style="cursor:pointer; box-shadow: 0 0 20px rgba(157,78,221,0.3) !important;">
                    <span style="font-size: 2rem;">🃏</span>
                </div>
                <div id="discard-pile"></div>
            </div>

            <div style="font-size: 10px; font-weight: 900; letter-spacing: 2px; margin-bottom: 5px; opacity: 0.6;">COLORE ATTUALE</div>
            <div id="color-indicator" class="game-color-line"></div>
        </main>

        <footer class="game-player-area solo-player-area" style="padding: 10px 0 0 0; background: transparent;">
            <div class="game-action-buttons">
                <button class="game-btn-action" id="btn-catch" style="display:none; background: #c77dff; border: none; padding: 12px 20px; color: black; box-shadow: 0 0 15px #c77dff;">SGAMA BOT!</button>
                <button class="game-btn-action" id="btn-solo" style="display:none; background: #ffbd39; border: none; padding: 12px 30px; color: black; box-shadow: 0 0 15px #ffbd39;">SOLO!</button>
                <button class="game-btn-action" id="btn-pass" style="display:none; background: #ff416c; border: none; padding: 12px 30px;">PASSA IL TURNO</button>
            </div>
            <div id="player-hand" class="game-player-hand solo-player-hand"></div>
        </footer>

        <div id="picker-wild" class="game-color-picker">
            <div class="game-color-picker-panel">
                <span>Scegli il colore</span>
                <div class="game-color-picker-grid">
                    <button class="game-color-tile" data-color="red" style="--tile-color:#ff4444; background:#ff4444; box-shadow: 0 0 30px #ff4444;" aria-label="Rosso"></button>
                    <button class="game-color-tile" data-color="blue" style="--tile-color:#00d2ff; background:#00d2ff; box-shadow: 0 0 30px #00d2ff;" aria-label="Blu"></button>
                    <button class="game-color-tile" data-color="green" style="--tile-color:#00ffa3; background:#00ffa3; box-shadow: 0 0 30px #00ffa3;" aria-label="Verde"></button>
                    <button class="game-color-tile" data-color="yellow" style="--tile-color:#ffbd39; background:#ffbd39; box-shadow: 0 0 30px #ffbd39;" aria-label="Giallo"></button>
                </div>
            </div>
        </div>
    </div>
    `;

    const cleanupOnlineMode = bindOnlineModeButton(container, {
        gameId: 'solo',
        gameName: 'Solo', maxPlayers: 8,
        onConnected: (room) => {
            state.onlineMode = true;
            state.onlineRoom = room;
            state.currentLevel = 1;
            container.querySelector('.game-opponents-row').innerHTML = getRoomParticipants(room).slice(1).map((_, i) => `<div id="bot-${i+1}" class="game-bot-pill"><span>GIOCATORE ${i+1}</span><br><span class="game-bot-count" id="cnt-${i+1}">7</span><span> CARTE</span></div>`).join('');
            container.querySelector('#start-screen')?.remove();
            attachInitialListeners(container, state);
            startGame(state, container);
            return connectOnlineGame(container, state, {
                gameId: 'solo', room, maxPlayers: 8,
                read: seat => cardPerspective(pickState(state, ['deck', 'discardPile', 'players', 'turn', 'direction', 'currentColor', 'currentVal', 'drawnCardThisTurn', 'gameActive', 'winner']), seat, true),
                apply: (snapshot, seat) => {
                    Object.assign(state, cardPerspective(snapshot, seat), { isAnimating: false, playerSaidSolo: false, catchableBots: [] });
                    updateUI(state, container);
                    logStatus(container, state.gameActive ? (state.turn === 0 ? 'Tocca a te.' : 'In attesa dell’avversario.') : 'Partita conclusa.');
                }
            });
        }
    });

    renderLevelLadder('solo', container.querySelector('#levels-container'), (selectedLevel) => {
        cleanupOnlineMode();
        state.onlineMode = false;
        state.onlineRoom = null;
        state.currentLevel = selectedLevel;
        container.querySelector('#start-screen').remove();
        attachInitialListeners(container, state);
        startGame(state, container);
    });

    container.querySelector('#exit-btn').onclick = () => {
        state.gameActive = false;
        cleanupOnlineMode();
        quitGame(container);
    };
    container.querySelector('#btn-exit-ingame').onclick = () => {
        state.gameActive = false;
        cleanupOnlineMode();
        quitGame(container);
    };
}

// --- 2. CREAZIONE CARTE MATTE BLACK ---
function createCardElement(card, isBack = false) {
    const el = document.createElement('div');
    el.className = 'game-card-unit';

    if (isBack) {
        el.classList.add('back');
        return el;
    }

    const hex = getHex(card.color);
    const icon = getIcon(card.val);
    const isDrawNumber = card.val === '+2' || card.val === '+4';
    if (isDrawNumber) el.classList.add('solo-card-draw-number');

    el.style.borderColor = hex;
    el.style.color = hex;
    el.style.boxShadow = `0 4px 15px ${hex}30`;

    el.innerHTML = `
        <div aria-hidden="true" style="width: 100%; height: 100%; display: flex; flex-direction: column; justify-content: space-between;">
            <div style="align-self: flex-start; font-size: 0.9rem; line-height: 1; text-shadow: 0 0 5px ${hex};">${icon}</div>
            <div class="solo-card-symbol" style="align-self: center; filter: drop-shadow(0 0 10px ${hex});">
                ${isDrawNumber ? `<span class="solo-card-draw-label">${icon}</span>` : icon}
            </div>
            <div style="align-self: flex-end; font-size: 0.9rem; line-height: 1; transform: rotate(180deg); text-shadow: 0 0 5px ${hex};">${icon}</div>
        </div>
    `;
    return el;
}

// --- 3. ANIMAZIONI FLUIDE ---
async function animateCardMove(startEl, targetEl, cardData, isBack = false) {
    return new Promise(resolve => {
        if (!startEl || !targetEl) return resolve();

        const startRect = startEl.getBoundingClientRect();
        const targetRect = targetEl.getBoundingClientRect();

        const flyer = createCardElement(cardData, isBack);
        flyer.classList.add('flying-card');

        flyer.style.left = `${startRect.left}px`;
        flyer.style.top = `${startRect.top}px`;
        flyer.style.width = `${startRect.width}px`;
        flyer.style.height = `${startRect.height}px`;

        document.body.appendChild(flyer);

        requestAnimationFrame(() => {
            flyer.style.transition = 'all 0.4s cubic-bezier(0.2, 0.8, 0.2, 1)';
            flyer.style.left = `${targetRect.left}px`;
            flyer.style.top = `${targetRect.top}px`;
            flyer.style.transform = `scale(0.9) rotate(${Math.random() * 20 - 10}deg)`;
        });

        setTimeout(() => { flyer.remove(); resolve(); }, 400);
    });
}

// --- 4. MOTORE DEL GIOCO E REGOLE ---
function attachInitialListeners(container, state) {
    container.querySelector('#deck-draw').onclick = () => {
        if (state.gameActive && !state.choosingColor && state.turn === 0 && !state.isAnimating && !state.drawnCardThisTurn) {
            drawCard(0, state, container, true).then(() => state.onlineSync?.commit());
        }
    };

    container.querySelector('#btn-pass').onclick = () => {
        if (!state.gameActive || state.turn !== 0 || state.isAnimating || !state.drawnCardThisTurn) return;
        state.drawnCardThisTurn = false;
        endTurn(state, container);
    };

    // Bottone SOLO per il giocatore
    container.querySelector('#btn-solo').onclick = () => {
        state.playerSaidSolo = true;
        logStatus(container, "Hai gridato: SOLO!");
        updateUI(state, container);
    };

    // Bottone Sgama Bot
    container.querySelector('#btn-catch').onclick = async () => {
        if (state.catchableBots.length > 0) {
            const caughtBot = state.catchableBots.shift();
            logStatus(container, `Sgamato BOT ${caughtBot}! +2 Carte.`);
            await drawCard(caughtBot, state, container);
            await drawCard(caughtBot, state, container);
            updateUI(state, container);
        }
    };

    container.querySelectorAll('.game-color-tile').forEach(tile => {
        tile.onclick = () => {
            if (!state.choosingColor || !state.gameActive) return;
            state.choosingColor = false;
            state.currentColor = tile.dataset.color;
            container.querySelector('#picker-wild').style.display = 'none';
            logStatus(container, `Hai scelto: ${state.currentColor.toUpperCase()}`);
            endTurn(state, container);
        };
    });
}

function startGame(state, container) {
    state.players = state.onlineMode ? getRoomParticipants(state.onlineRoom).map(() => []) : [[], [], [], []];
    state.winner = null;
    state.discardPile = [];
    state.deck = [];
    COLORS.forEach(c => {
        for(let i=0; i<=9; i++) state.deck.push({color: c, val: i.toString()});
        ['SKIP', 'REV', '+2'].forEach(v => { state.deck.push({color: c, val: v}); state.deck.push({color: c, val: v}); });
    });
    for(let i=0; i<4; i++) { state.deck.push({color: 'wild', val: 'WILD'}); state.deck.push({color: 'wild', val: '+4'}); }
    state.deck.sort(() => Math.random() - 0.5);

    for(let p=0; p<state.players.length; p++) {
        state.players[p] = [];
        for(let i=0; i<7; i++) state.players[p].push(state.deck.pop());
    }

    let first = state.deck.pop();
    while(first.color === 'wild') {
        state.deck.unshift(first);
        first = state.deck.pop();
    }

    state.currentColor = first.color;
    state.currentVal = first.val;
    state.discardPile.push(first);
    state.gameActive = true;
    updateUI(state, container);
}

function logStatus(container, msg) {
    const log = container.querySelector('#status-log');
    if(log) {
        log.innerText = msg;
        log.classList.remove('fade-in');
        void log.offsetWidth;
        log.classList.add('fade-in');
    }
}

async function drawCard(pIdx, state, container, manual = false) {
    if (state.isAnimating) return;
    state.isAnimating = true;

    if (state.deck.length === 0) {
        const top = state.discardPile.pop();
        state.deck = state.discardPile.sort(() => Math.random() - 0.5);
        state.discardPile = [top];
    }

    const card = state.deck.pop();
    if (!card) { state.isAnimating = false; if (manual) state.drawnCardThisTurn = true; updateUI(state, container); return; }
    const startEl = container.querySelector('#deck-draw');
    const targetEl = pIdx === 0 ? container.querySelector('#player-hand') : container.querySelector(`#bot-${pIdx}`);

    await animateCardMove(startEl, targetEl, card, pIdx !== 0);
    if (state.onlineDisposed) return;

    state.players[pIdx].push(card);

    // Se un bot era catchable e pesca, si "salva" (non è più a 1 carta)
    state.catchableBots = state.catchableBots.filter(b => b !== pIdx);

    // Se il giocatore pesca, resetta il suo "SOLO!" così deve ridirlo se scende di nuovo a 1
    if (pIdx === 0) {
        state.playerSaidSolo = false;
    }

    state.isAnimating = false;

    if (pIdx === 0 && manual) {
        state.drawnCardThisTurn = true;
        logStatus(container, "Hai pescato. Gioca o Passa.");
    } else if (pIdx !== 0 && !manual) { // Non logghiamo quando il bot pesca per penalità
        logStatus(container, `${state.onlineMode ? 'Avversario' : `BOT ${pIdx}`} pesca.`);
    }

    updateUI(state, container);
}

async function playCard(pIdx, cardIdx, state, container) {
    if (state.choosingColor || !state.gameActive || state.isAnimating || pIdx !== state.turn || (state.onlineMode && pIdx !== 0)) return;
    const card = state.players[pIdx][cardIdx];
    if (!card) return;

    if (card.color !== 'wild' && card.color !== state.currentColor && card.val !== state.currentVal) {
        if(pIdx === 0) logStatus(container, "Mossa non valida!");
        return;
    }

    state.isAnimating = true;
    const startEl = pIdx === 0 ? container.querySelector(`[data-idx="${cardIdx}"]`) : container.querySelector(`#bot-${pIdx}`);
    const targetEl = container.querySelector('#discard-pile');

    await animateCardMove(startEl, targetEl, card);
    if (state.onlineDisposed) return;

    state.players[pIdx].splice(cardIdx, 1);
    state.discardPile.push(card);
    state.currentVal = card.val;
    if (card.color !== 'wild') state.currentColor = card.color;

    // Se un bot gioca una carta, non è più catchable (o ha chiuso, o non ha 1 carta)
    state.catchableBots = state.catchableBots.filter(b => b !== pIdx);

    logStatus(container, pIdx === 0 ? `Hai giocato ${card.val}` : `${state.onlineMode ? 'Avversario' : `BOT ${pIdx}`} gioca ${card.val}`);

    state.isAnimating = false;
    // LOGICA REGOLA "SOLO!"
    if (state.players[pIdx].length === 1) {
        if (pIdx === 0) {
            // Controllo se il giocatore ha chiamato SOLO!
            if (!state.playerSaidSolo) {
                logStatus(container, "Dimenticato SOLO! +2 Carte");
                await drawCard(0, state, container);
                await drawCard(0, state, container);
            }
        } else {
            // Il bot parte dal 50% e migliora dello 0,5% per livello completato.
            const accuracy = getLevelDifficultyChance(state.currentLevel, 0.5, 1.0);
            if (Math.random() <= accuracy) {
                logStatus(container, `BOT ${pIdx} grida: SOLO!`);
            } else {
                state.catchableBots.push(pIdx); // Il giocatore può sgamarlo!
            }
        }
    }

    state.isAnimating = false;
    state.drawnCardThisTurn = false;

    // Regole Speciali
    if (card.val === 'REV') state.direction *= -1;
    let nextPlayer = (state.turn + state.direction + state.players.length) % state.players.length;

    if (card.val === 'SKIP' || (card.val === 'REV' && state.players.length === 2)) {
        logStatus(container, `Salto turno!`);
        state.turn = nextPlayer;
    } else if (card.val === '+2') {
        logStatus(container, `+2 Carte!`);
        await drawCard(nextPlayer, state, container);
        await drawCard(nextPlayer, state, container);
        state.turn = nextPlayer;
    } else if (card.val === '+4') {
        logStatus(container, `+4 Carte!`);
        for(let i=0; i<4; i++) await drawCard(nextPlayer, state, container);
        state.turn = nextPlayer;
    }

    if (card.color === 'wild' && pIdx === 0) {
        state.choosingColor = true;
        container.querySelector('#picker-wild').style.display = 'grid';
    } else {
        if (card.color === 'wild' && pIdx !== 0) {
            const colors = ['red', 'blue', 'green', 'yellow'];
            state.currentColor = colors[Math.floor(Math.random() * 4)];
            logStatus(container, `BOT ${pIdx} ha scelto il ${state.currentColor.toUpperCase()}`);
        }
        endTurn(state, container);
    }
}

function endTurn(state, container) {
    if (!state.gameActive) return;
    // Controllo Vittoria
    for(let i=0; i<state.players.length; i++) {
        if (state.players[i].length === 0) {
            if (state.onlineMode) {
                state.winner = i;
                state.gameActive = false;
                updateUI(state, container);
                void state.onlineSync.commit();
                return;
            }
            if (i === 0) {
                recordMinigameResult('solo', 'win', { score: state.currentLevel });
                alert(`🏆 VITTORIA!\nHai superato il Livello ${state.currentLevel}!`);
                unlockNextLevel('solo', state.currentLevel);
            } else {
                recordMinigameResult('solo', 'loss', { score: state.currentLevel });
                alert(`💀 SCONFITTA!\nIl Bot ${i} ha vinto.`);
            }
            return quitGame(container);
        }
    }

    state.turn = (state.turn + state.direction + state.players.length) % state.players.length;
    updateUI(state, container);

    if (state.onlineMode) { void state.onlineSync.commit(); return; }
    if (state.turn !== 0) {
        setTimeout(() => botLogic(state, container), 1200);
    }
}

// --- 5. INTELLIGENZA ARTIFICIALE BOT ---
function botLogic(state, container) {
    if (state.onlineMode || !state.gameActive || !container.querySelector('.solo-game-wrapper')) return;
    const hand = state.players[state.turn];
    const validIdxs = [];

    hand.forEach((c, i) => {
        if (c.color === 'wild' || c.color === state.currentColor || c.val === state.currentVal) {
            validIdxs.push(i);
        }
    });

    const accuracy = getLevelDifficultyChance(state.currentLevel, 0, 1);
    const isSmart = Math.random() <= accuracy;

    if (validIdxs.length > 0) {
        let chosenIdx;
        if (isSmart) {
            const normalCards = validIdxs.filter(i => hand[i].color !== 'wild' && !['+2', 'SKIP', 'REV'].includes(hand[i].val));
            if (normalCards.length > 0) {
                chosenIdx = normalCards[Math.floor(Math.random() * normalCards.length)];
            } else {
                chosenIdx = validIdxs[Math.floor(Math.random() * validIdxs.length)];
            }
        } else {
            chosenIdx = validIdxs[Math.floor(Math.random() * validIdxs.length)];
        }
        playCard(state.turn, chosenIdx, state, container);
    } else {
        drawCard(state.turn, state, container).then(() => {
            setTimeout(() => endTurn(state, container), 600);
        });
    }
}

// --- 6. AGGIORNAMENTO INTERFACCIA ---
function updateUI(state, container) {
    const isPlayer = state.gameActive && state.turn === 0;

    const tInd = container.querySelector('#turn-indicator');
    tInd.innerText = state.onlineMode && !state.gameActive
        ? (state.winner === 0 ? 'HAI VINTO!' : 'HA VINTO L’AVVERSARIO')
        : isPlayer ? '🏆 IL TUO TURNO' : state.onlineMode ? 'TURNO AVVERSARIO' : `TURNO DI BOT ${state.turn}`;
    tInd.className = `game-turn-indicator ${isPlayer ? 'white-turn' : 'black-turn'}`;

    const top = state.discardPile[state.discardPile.length-1];
    const dp = container.querySelector('#discard-pile');
    dp.innerHTML = '';
    const dpCard = createCardElement(top);
    dpCard.style.transform = 'scale(1.1)';
    dp.appendChild(dpCard);

    const cLine = container.querySelector('#color-indicator');
    cLine.style.backgroundColor = getHex(state.currentColor);
    cLine.style.boxShadow = `0 0 20px ${getHex(state.currentColor)}`;

    // Aggiorna Bot (Evidenzia chi sta giocando)
    for(let i=1; i<state.players.length; i++) {
        const botPill = container.querySelector(`#bot-${i}`);
        botPill.hidden = i >= state.players.length;
        if (i >= state.players.length) { botPill.style.display = 'none'; continue; }
        botPill.querySelector('span').textContent = state.onlineMode ? `GIOCATORE ONLINE ${i}` : `BOT ${i}`;
        botPill.classList.toggle('active', state.turn === i);
        container.querySelector(`#cnt-${i}`).innerText = state.players[i].length;
    }

    // Gestione Bottoni Azione
    container.querySelector('#btn-pass').style.display = (isPlayer && state.drawnCardThisTurn) ? 'block' : 'none';

    const btnSolo = container.querySelector('#btn-solo');
    // Mostra il tasto SOLO se il giocatore ha 2 carte (prima di giocarne una) o 1 carta (se l'ha dimenticato e non l'ha ancora premuto)
    if (isPlayer && (state.players[0].length === 2 || state.players[0].length === 1) && !state.playerSaidSolo) {
        btnSolo.style.display = 'block';
    } else {
        btnSolo.style.display = 'none';
    }

    const btnCatch = container.querySelector('#btn-catch');
    // Mostra il tasto per beccare un bot se qualcuno si è scordato di dire SOLO
    if (state.catchableBots.length > 0) {
        btnCatch.style.display = 'block';
    } else {
        btnCatch.style.display = 'none';
    }

    // Aggiorna Mano Giocatore
    const pArea = container.querySelector('#player-hand');
    pArea.innerHTML = '';
    const handCount = state.players[0].length;
    const isCompact = window.matchMedia('(max-width: 768px)').matches;
    const availableWidth = Math.max(220, pArea.clientWidth || window.innerWidth || 360) - (isCompact ? 20 : 40);
    const cardWidth = isCompact ? 58 : 86;
    const cardGap = isCompact ? 8 : 10;
    const naturalWidth = (handCount * cardWidth) + (Math.max(0, handCount - 1) * cardGap);
    const neededOverlap = handCount > 1 && naturalWidth > availableWidth
        ? Math.ceil((naturalWidth - availableWidth) / (handCount - 1))
        : (isCompact ? 8 : 15);
    const maxOverlap = isCompact ? 28 : 34;
    const overlap = `-${Math.min(maxOverlap, Math.max(isCompact ? 10 : 15, neededOverlap))}px`;

    state.players[0].forEach((c, i) => {
        const canPlay = c.color === 'wild' || c.color === state.currentColor || c.val === state.currentVal;
        const giocabile = isPlayer && canPlay;
        // Ogni carta in mano è un <button>: raggiungibile con Tab, attivabile
        // con Invio o Spazio e annunciata con colore e valore. Prima era un div
        // con onclick, invisibile alla tastiera e a uno screen reader.
        const bottone = document.createElement('button');
        bottone.type = 'button';
        bottone.className = 'solo-hand-card';
        bottone.dataset.idx = String(i);
        bottone.disabled = !giocabile;
        bottone.setAttribute('aria-label', cardLabel(c) + (giocabile ? '' : ' — non giocabile'));

        const el = createCardElement(c);
        el.style.marginRight = overlap;
        if (giocabile) {
            // FIX: Ora la traslazione in Y avviene in sicurezza grazie allo spazio extra nel container
            el.style.transform = 'translateY(-15px)';
            el.style.boxShadow = `0 10px 25px ${getHex(c.color)}80`;
        } else if (isPlayer) {
            el.style.opacity = '0.5';
        }

        bottone.onclick = () => {
            if (giocabile && !state.isAnimating) playCard(0, i, state, container);
        };
        bottone.appendChild(el);
        pArea.appendChild(bottone);
    });
}
