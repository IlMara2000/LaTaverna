import { connectOnlineGame } from './onlineGameSession.js';
import { setExperienceTheme } from '../../services/experienceTheme.js';
import { Chess } from 'chess.js';
import { updateSidebarContext } from '../../components/layout/Sidebar.js';
import { getLevelDifficultyChance, unlockNextLevel, renderLevelLadder } from '../../services/levels.js';
import { recordMinigameResult } from '../../services/minigameRecords.js';
import { bindOnlineModeButton, renderOnlineModeButton } from './onlineModeButton.js';

/**
 * GIOCO: SCACCHI
 * Regole ufficiali gestite da chess.js, UI responsive e IA progressiva.
 */

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const PIECE_SYMBOLS = {
    wp: '♟', wr: '♜', wn: '♞', wb: '♝', wq: '♛', wk: '♚',
    bp: '♟', br: '♜', bn: '♞', bb: '♝', bq: '♛', bk: '♚'
};
const PIECE_NAMES = {
    p: 'pedone',
    r: 'torre',
    n: 'cavallo',
    b: 'alfiere',
    q: 'regina',
    k: 're'
};
const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

export function initScacchi(container) {
    if (!container) return;
    try { updateSidebarContext('minigames'); } catch (e) { console.log('Sidebar non pronta'); }
    setExperienceTheme('scacchi', 'experience');

    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    document.body.style.touchAction = 'none';
    document.body.style.backgroundColor = '#05010a';

    const state = {
        game: new Chess(),
        selectedSquare: null,
        lastMove: null,
        isAnimating: false,
        currentLevel: 1
    };

    renderLayout(container, state);
}

const quitGame = async (container) => {
    document.documentElement.style.overflow = '';
    document.body.style.overflow = '';
    document.body.style.touchAction = '';
    try {
        const { showMinigamesList } = await import('../../minigamelist.js');
        showMinigamesList(document.getElementById('app') || container);
    } catch (e) {
        window.location.reload();
    }
};

function renderLayout(container, state) {
    container.innerHTML = `
    <div class="game-master-wrapper fade-in">
        <div id="start-screen" class="game-master-wrapper" style="position: absolute; inset: 0; z-index: 10000; justify-content: center; background: #05010a;">
            <img src="/assets/logo.webp" style="width: 100px; margin-bottom: 25px;" class="pulse-logo">
            <h1 class="main-title" style="font-size: 3.5rem; margin-bottom: 10px;">Scacchi</h1>
            ${renderOnlineModeButton('scacchi')}
            <p class="minigame-bot-level-title" style="color: var(--amethyst-light); font-size: 11px; font-weight: 800; letter-spacing: 2px; margin-bottom: 12px;">CONTRO IL BOT</p>
            <div id="levels-container"></div>
            <button id="exit-btn" class="game-btn-action" style="background: transparent; border: none; opacity: 0.6;">TORNA ALLA TAVERNA</button>
        </div>

        <section class="game-chess-stage">
            <div class="game-chess-topbar">
                <button id="back-menu" class="game-btn-action" style="padding: 10px 20px;">← ESCI</button>
                <div id="turn-indicator" class="game-turn-indicator white-turn" aria-live="polite">IL TUO TURNO</div>
            </div>
            <div class="game-chess-board-frame">
                <div class="game-chess-board" id="board-ui" aria-label="Scacchiera, giochi con i bianchi"></div>
            </div>
            <div class="game-chess-meta">
                <span class="game-chess-side"><i aria-hidden="true"></i><span>TU · BIANCHI</span></span>
                <span id="bot-label" class="game-chess-bot">BOT LV.1 · NERI</span>
                <span id="chess-status" class="game-chess-status" aria-live="polite">Muovi i bianchi. Scacco matto per vincere.</span>
            </div>
        </section>
    </div>
    `;

    const cleanupOnlineMode = bindOnlineModeButton(container, {
        gameId: 'scacchi',
        gameName: 'Scacchi',
        onConnected: (room) => {
            state.onlineMode = true;
            state.onlineRoom = room;
            state.currentLevel = 1;
            state.game = new Chess();
            state.selectedSquare = null;
            state.lastMove = null;
            state.isAnimating = false;
            container.querySelector('#start-screen')?.remove();
            container.querySelector('#bot-label').textContent = 'AVVERSARIO ONLINE · NERI';
            return connectOnlineGame(container, state, {
                gameId: 'scacchi', room,
                read: () => ({ pgn: state.game.pgn(), lastMove: state.lastMove, turn: state.game.turn() === 'w' ? 0 : 1 }),
                apply: (snapshot, seat) => {
                    state.playerColor = seat === 0 ? 'w' : 'b';
                    state.game = new Chess();
                    if (snapshot.pgn) state.game.loadPgn(snapshot.pgn);
                    state.lastMove = snapshot.lastMove;
                    state.selectedSquare = null;
                    state.isAnimating = false;
                    container.querySelector('.game-chess-side span').textContent = `TU · ${seat === 0 ? 'BIANCHI' : 'NERI'}`;
                    container.querySelector('#bot-label').textContent = `AVVERSARIO ONLINE · ${seat === 0 ? 'NERI' : 'BIANCHI'}`;
                    container.querySelector('#board-ui').setAttribute('aria-label', `Scacchiera, giochi con i ${seat === 0 ? 'bianchi' : 'neri'}`);
                    updateUI(container, state);
                }
            });
        }
    });

    renderLevelLadder('scacchi', container.querySelector('#levels-container'), (selectedLevel) => {
        cleanupOnlineMode();
        state.onlineMode = false;
        state.onlineRoom = null;
        state.currentLevel = selectedLevel;
        state.game = new Chess();
        state.selectedSquare = null;
        state.lastMove = null;
        state.isAnimating = false;
        container.querySelector('#start-screen').remove();
        container.querySelector('#bot-label').textContent = `BOT LV.${state.currentLevel} · NERI`;
        updateUI(container, state);
    });

    container.querySelector('#exit-btn').onclick = () => {
        cleanupOnlineMode();
        quitGame(container);
    };
    container.querySelector('#back-menu').onclick = () => {
        cleanupOnlineMode();
        quitGame(container);
    };
}

function coordsToSquare(row, col) {
    return `${FILES[col]}${8 - row}`;
}

function getSelectedMoves(state) {
    if (!state.selectedSquare) return [];
    return state.game.moves({ square: state.selectedSquare, verbose: true });
}

function getKingSquare(game, color) {
    const board = game.board();
    for (let row = 0; row < 8; row += 1) {
        for (let col = 0; col < 8; col += 1) {
            const piece = board[row][col];
            if (piece?.type === 'k' && piece.color === color) return coordsToSquare(row, col);
        }
    }
    return null;
}

function updateUI(container, state) {
    const boardUI = container.querySelector('#board-ui');
    if (!boardUI) return;

    const playerTurn = state.game.turn() === (state.playerColor || 'w') && !state.game.isGameOver();
    const turnIndicator = container.querySelector('#turn-indicator');
    if (turnIndicator) {
        turnIndicator.textContent = state.game.isGameOver() ? 'PARTITA CONCLUSA' : playerTurn ? 'IL TUO TURNO' : state.onlineMode ? 'TURNO AVVERSARIO' : `BOT LV.${state.currentLevel} PENSA`;
        turnIndicator.className = `game-turn-indicator ${playerTurn ? 'white-turn' : 'black-turn'}`;
    }

    const selectedMoves = getSelectedMoves(state);
    const legalTargets = new Set(selectedMoves.map(move => move.to));
    const captureTargets = new Set(selectedMoves.filter(move => move.captured).map(move => move.to));
    const checkedKing = state.game.isCheck() ? getKingSquare(state.game, state.game.turn()) : null;
    const board = state.game.board();

    boardUI.innerHTML = '';
    for (let row = 0; row < 8; row += 1) {
        for (let col = 0; col < 8; col += 1) {
            const square = coordsToSquare(row, col);
            const piece = board[row][col];
            const cell = document.createElement('button');
            cell.type = 'button';
            cell.className = `game-chess-square ${(row + col) % 2 === 0 ? 'light' : 'dark'}`;
            cell.dataset.square = square;

            if (state.selectedSquare === square) cell.classList.add('selected');
            if (legalTargets.has(square)) cell.classList.add('legal');
            if (captureTargets.has(square)) cell.classList.add('capture');
            if (state.lastMove && (state.lastMove.from === square || state.lastMove.to === square)) cell.classList.add('last');
            if (checkedKing === square) cell.classList.add('in-check');

            if (piece) {
                const symbol = PIECE_SYMBOLS[`${piece.color}${piece.type}`];
                const colorName = piece.color === 'w' ? 'bianco' : 'nero';
                cell.dataset.piece = `${piece.color}${piece.type}`;
                cell.setAttribute('aria-label', `${square}, ${PIECE_NAMES[piece.type]} ${colorName}`);
                cell.innerHTML = `<span class="game-chess-piece ${piece.color === 'w' ? 'white-piece' : 'black-piece'}">${symbol}</span>`;
            } else {
                cell.setAttribute('aria-label', `${square}, casella vuota`);
            }

            if (col === 0) {
                cell.insertAdjacentHTML('beforeend', `<span class="game-chess-coord rank">${8 - row}</span>`);
            }
            if (row === 7) {
                cell.insertAdjacentHTML('beforeend', `<span class="game-chess-coord file">${FILES[col]}</span>`);
            }

            cell.onclick = () => handleSquareClick(square, state, container);
            boardUI.appendChild(cell);
        }
    }

    const status = container.querySelector('#chess-status');
    if (status) status.textContent = getStatusText(state);
}

function handleSquareClick(square, state, container) {
    if (state.isAnimating || state.game.turn() !== (state.playerColor || 'w') || state.game.isGameOver()) return;

    const piece = state.game.get(square);
    if (!state.selectedSquare) {
        if (piece?.color === (state.playerColor || 'w')) {
            state.selectedSquare = square;
            updateUI(container, state);
        }
        return;
    }

    if (state.selectedSquare === square) {
        state.selectedSquare = null;
        updateUI(container, state);
        return;
    }

    const legalMoves = getSelectedMoves(state);
    const move = legalMoves.find(item => item.to === square && (!item.promotion || item.promotion === 'q'))
        || legalMoves.find(item => item.to === square);

    if (!move) {
        state.selectedSquare = piece?.color === (state.playerColor || 'w') ? square : null;
        updateUI(container, state);
        return;
    }

    const played = state.game.move(normalizeMove(move));
    if (!played) return;

    state.lastMove = { from: played.from, to: played.to };
    state.selectedSquare = null;
    updateUI(container, state);

    if (state.onlineMode) { void state.onlineSync.commit(); return; }
    if (handleTerminalState(state, container)) return;

    state.isAnimating = true;
    updateUI(container, state);
    window.setTimeout(() => botMove(state, container), 650);
}

function normalizeMove(move) {
    return {
        from: move.from,
        to: move.to,
        promotion: move.promotion || 'q'
    };
}

function botMove(state, container) {
    if (state.onlineMode) return;
    const moves = state.game.moves({ verbose: true });
    if (!moves.length) {
        state.isAnimating = false;
        handleTerminalState(state, container);
        return;
    }

    const accuracy = getLevelDifficultyChance(state.currentLevel, 0, 1);
    const smartMove = Math.random() <= accuracy;
    const chosen = smartMove ? chooseBestBotMove(state, moves) : moves[Math.floor(Math.random() * moves.length)];
    const played = state.game.move(normalizeMove(chosen));

    state.lastMove = { from: played.from, to: played.to };
    state.isAnimating = false;
    updateUI(container, state);
    handleTerminalState(state, container);
}

function chooseBestBotMove(state, moves) {
    let bestScore = -Infinity;
    let bestMoves = [];

    moves.forEach(move => {
        const score = scoreBotMove(state, move);
        if (score > bestScore) {
            bestScore = score;
            bestMoves = [move];
        } else if (score === bestScore) {
            bestMoves.push(move);
        }
    });

    return bestMoves[Math.floor(Math.random() * bestMoves.length)];
}

function scoreBotMove(state, move) {
    let score = 0;
    if (move.captured) score += (PIECE_VALUES[move.captured] || 0) * 10;
    if (move.promotion) score += 18;
    if (move.san?.includes('+')) score += 4;
    if (move.san?.includes('#')) score += 1000;

    state.game.move(normalizeMove(move));
    if (state.game.isCheckmate()) score += 1000;
    const replies = state.game.moves({ verbose: true });
    const strongestReply = replies.reduce((max, reply) => Math.max(max, PIECE_VALUES[reply.captured] || 0), 0);
    score -= strongestReply * 2.5;
    state.game.undo();

    return score + Math.random() * 0.01;
}

function handleTerminalState(state, container) {
    if (!state.game.isGameOver()) return false;

    window.setTimeout(() => {
        if (!state.onlineMode) {
            const outcome = state.game.isCheckmate() ? (state.game.turn() === 'b' ? 'win' : 'loss') : 'draw';
            recordMinigameResult('scacchi', outcome, { score: state.currentLevel });
        }
        if (state.game.isCheckmate()) {
            if (state.game.turn() === 'b') {
                unlockNextLevel('scacchi', state.currentLevel);
                alert(`SCACCO MATTO!\nHai superato il Livello ${state.currentLevel}.`);
            } else {
                alert(`SCONFITTA!\nIl Bot di Livello ${state.currentLevel} ti ha dato matto.`);
            }
        } else {
            alert('Patta. La partita finisce senza vincitore.');
        }
        quitGame(container);
    }, 250);

    return true;
}

function getStatusText(state) {
    if (state.onlineMode) {
        const mine = state.game.turn() === state.playerColor;
        if (state.game.isCheckmate()) return mine ? 'Scacco matto: vince l’avversario.' : 'Scacco matto: hai vinto.';
        if (state.game.isDraw()) return 'Patta.';
        if (state.game.isCheck()) return mine ? 'Sei sotto scacco.' : 'Avversario sotto scacco.';
        return mine ? 'Scegli la tua mossa.' : 'In attesa della mossa dell’avversario.';
    }
    if (state.game.isCheckmate()) {
        return state.game.turn() === 'b' ? 'Scacco matto: hai vinto.' : 'Scacco matto: vince il bot.';
    }
    if (state.game.isDraw()) return 'Patta.';
    if (state.game.isStalemate()) return 'Stallo.';
    if (state.game.isCheck()) return state.game.turn() === 'w' ? 'Sei sotto scacco.' : 'Bot sotto scacco.';
    return state.game.turn() === 'w' ? 'Muovi i bianchi.' : 'Il bot sta scegliendo una mossa legale.';
}
