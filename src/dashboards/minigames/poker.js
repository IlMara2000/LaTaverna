import { setExperienceTheme } from '../../services/experienceTheme.js';
import { updateSidebarContext } from '../../components/layout/Sidebar.js';
import { getUnlockedLevel, renderLevelLadder, unlockNextLevel } from '../../services/levels.js';
import { recordMinigameResult, renderMinigameRecordLine } from '../../services/minigameRecords.js';
import {
    pokerSuit, pokerRankLabel, pokerCardName, createPokerMatch, startPokerHand,
    applyPokerAction, choosePokerAction, pokerLegalActions, pokerHandLabel,
    pokerSkillForLevel, pokerSettlement, POKER_SKILL_STEP, POKER_SKILL_TOP
} from './pokerEngine.js';
import './poker.css';

const STREET_LABELS = { preflop: 'PREFLOP', flop: 'FLOP', turn: 'TURN', river: 'RIVER', showdown: 'SHOWDOWN' };

// La partita in corso vive anche sul dispositivo: se la pagina si ricarica o il
// telefono chiude la scheda, si riprende da dove era. Finita la partita la copia
// si cancella, così un nuovo ingresso parte dalla schermata iniziale.
const MATCH_KEY = 'taverna:poker:match:v1';
const MATCH_VERSION = 1;

const RULES = `
    <p>Texas Hold’em testa a testa: tu contro l’Oste, con <b>1000 gettoni</b> a testa. Vinci tutti i suoi gettoni per chiudere la partita.</p>
    <ol>
        <li><b>Bui</b>: a ogni mano l’Oste mette 10 gettoni (piccola), tu 20 (grande). Il bottone cambia a ogni mano.</li>
        <li><b>Due carte coperte</b> per ciascuno, poi cinque carte comuni scoperte in tre giri: flop (3), turn (1) e river (1).</li>
        <li><b>Le puntate</b> si fanno dopo ogni giro. Puoi passare, chiamare, rilanciare o ritirarti. Il rilancio minimo è la grande bui.</li>
        <li><b>La mano migliore</b> da cinque carte vince il piatto: scala a colore, poker, full, colore, scala, tris, doppia coppia, coppia, carta alta.</li>
        <li>L’Asso vale sia alto sia basso: A-2-3-4-5 è una scala. A-K-Q-J-10 dello stesso seme è la scala reale.</li>
        <li><b>Ogni partita vinta sblocca un livello</b>: l’Oste legge meglio le mani e punta con più precisione.</li>
    </ol>`;

function cardFace(card, { tag = 'div', attrs = '', extra = '' } = {}) {
    const suit = pokerSuit(card.suit);
    const rank = pokerRankLabel(card.rank);
    const figure = card.rank > 10
        ? `<small>${card.rank === 11 ? 'JACK' : card.rank === 12 ? 'DONNA' : card.rank === 13 ? 'RE' : 'ASSO'}</small>`
        : '';
    return `<${tag} class="pk-card pk-face${suit.red ? ' is-red' : ''}${extra ? ` ${extra}` : ''}" ${tag === 'button' ? 'type="button"' : 'role="img"'} aria-label="${pokerCardName(card)}" ${attrs}>
        <span class="pk-corner" aria-hidden="true"><b>${rank}</b><i>${suit.symbol}</i></span>
        <span class="pk-card-center" aria-hidden="true">${figure}${suit.symbol}</span>
        <span class="pk-corner pk-corner-bottom" aria-hidden="true"><b>${rank}</b><i>${suit.symbol}</i></span>
    </${tag}>`;
}

const cardBack = extra => `<span class="pk-card pk-back${extra ? ` ${extra}` : ''}" aria-hidden="true"></span>`;

export function initPoker(container) {
    if (!container) return;
    try { updateSidebarContext('minigames'); } catch { /* sidebar opzionale */ }
    setExperienceTheme('poker', 'experience');

    container.innerHTML = `
        <section class="poker-game" aria-label="Poker, Texas Hold’em">
            <div class="poker-shell">
                <header class="pk-header">
                    <button type="button" class="pk-button pk-exit" data-action="exit">← <span>Giochi di carte</span></button>
                    <div class="pk-brand"><span aria-hidden="true">♠</span><div><small>LA TAVERNA</small><h1>POKER</h1></div></div>
                    <div class="pk-actions">
                        <button type="button" class="pk-button" data-action="help" aria-label="Come si gioca">?</button>
                        <button type="button" class="pk-button" data-action="restart" aria-label="Nuova partita">↻</button>
                    </div>
                </header>

                <section class="pk-start">
                    <div class="pk-start-cards" aria-hidden="true">
                        ${cardFace({ suit: 'spades', rank: 14 })}
                        ${cardFace({ suit: 'hearts', rank: 13 })}
                        ${cardFace({ suit: 'spades', rank: 12 })}
                    </div>
                    <span class="pk-eyebrow">TEXAS HOLD’EM · TESTA A TESTA</span>
                    <h2>Il piatto è sul tavolo.</h2>
                    <p>Vinci i gettoni dell’Oste. Ogni partita vinta sblocca un livello più difficile.</p>
                    <div class="pk-levels" id="poker-levels" aria-label="Livelli di difficoltà"></div>
                    <button type="button" class="pk-button pk-primary" data-action="start">GIOCA A POKER</button>
                    <p class="pk-note">1000 gettoni a testa · piccola 10 · grande 20</p>
                </section>

                <section class="pk-scoreboard" hidden aria-label="Stato della partita">
                    <div><small>L’OSTE</small><strong data-bind="opponent-stack"></strong></div>
                    <div class="pk-round"><small data-bind="hand-number"></small><b data-bind="street"></b></div>
                    <div><small>TU</small><strong data-bind="player-stack"></strong></div>
                </section>

                <main class="pk-table" hidden aria-label="Tavolo da poker">
                    <section class="pk-seat pk-seat-opponent" aria-label="L’Oste">
                        <div class="pk-seat-copy"><b>L’OSTE</b><small>LIVELLO <span data-bind="level"></span></small></div>
                        <div class="pk-opponent-hand" aria-hidden="true"></div>
                    </section>
                    <section class="pk-center" aria-label="Carte comuni">
                        <div class="pk-pot"><small>PIATTO</small><strong data-bind="pot"></strong></div>
                        <div class="pk-board"></div>
                    </section>
                    <section class="pk-seat pk-seat-player" aria-label="Le tue carte">
                        <div class="pk-player-cards"></div>
                        <p class="pk-hand-label">LA TUA MANO <span data-bind="your-hand"></span></p>
                    </section>
                    <p class="pk-status" role="status" aria-live="polite" data-bind="status"></p>
                    <div class="pk-dock"></div>
                </main>

                <div class="pk-overlay" data-bind="result" hidden>
                    <section class="pk-panel" role="dialog" aria-modal="true" aria-labelledby="pk-result-title">
                        <span class="pk-eyebrow">PARTITA CONCLUSA</span>
                        <h2 id="pk-result-title" data-bind="result-title"></h2>
                        <p data-bind="result-copy"></p>
                        <p class="pk-record" data-bind="record"></p>
                        <div class="pk-panel-actions">
                            <button type="button" class="pk-button pk-primary" data-action="next-match"></button>
                            <button type="button" class="pk-button" data-action="exit">TORNA AI GIOCHI DI CARTE</button>
                        </div>
                    </section>
                </div>

                <div class="pk-overlay" data-bind="help" hidden>
                    <section class="pk-panel" role="dialog" aria-modal="true" aria-labelledby="pk-help-title">
                        <span class="pk-eyebrow">POKER · TEXAS HOLD’EM</span>
                        <h2 id="pk-help-title">Come si gioca</h2>
                        ${RULES}
                        <div class="pk-panel-actions"><button type="button" class="pk-button pk-primary" data-action="close-help">HO CAPITO</button></div>
                    </section>
                </div>
            </div>
        </section>`;

    const root = container.querySelector('.poker-game');
    const query = selector => root.querySelector(selector);
    const bind = name => root.querySelector(`[data-bind="${name}"]`);

    let match = null;
    let level = 1;
    let recorded = false;
    let timer = null;
    let disposed = false;

    const clearTimer = () => {
        window.clearTimeout(timer);
        timer = null;
    };

    function persistMatch() {
        try {
            if (!match || match.over) {
                localStorage.removeItem(MATCH_KEY);
                return;
            }
            localStorage.setItem(MATCH_KEY, JSON.stringify({ version: MATCH_VERSION, savedAt: Date.now(), match }));
        } catch {
            // Storage pieno o negato: si continua senza copia.
        }
    }

    // La copia può essere vecchia, corrotta o di un'altra versione del motore:
    // in quei casi si scarta e si riparte dalla schermata iniziale.
    function loadSavedMatch() {
        const discard = () => {
            try { localStorage.removeItem(MATCH_KEY); } catch { /* Storage negato. */ }
            return null;
        };
        try {
            const raw = localStorage.getItem(MATCH_KEY);
            if (!raw) return null;
            const saved = JSON.parse(raw);
            if (!saved || saved.version !== MATCH_VERSION) return discard();
            const resumed = saved.match;
            if (!resumed || resumed.over || !resumed.hand) return discard();
            if (!Array.isArray(resumed.stacks) || resumed.stacks.length !== 2) return discard();
            if (!resumed.stacks.every(Number.isFinite)) return discard();
            if (!Array.isArray(resumed.hand.hole) || !Array.isArray(resumed.hand.board)) return discard();
            if (!Number.isFinite(Number(resumed.level))) return discard();
            return resumed;
        } catch {
            return discard();
        }
    }

    // «GIOCA A POKER» riparte dal livello più alto sbloccato: la scala dei
    // livelli segna come attivo il massimo, quindi si legge da lì (e dalla
    // cache condivisa) invece della variabile del tavolo, che resta al livello
    // dell'ultima partita giocata.
    function topLevel() {
        const shown = Number(query('#poker-levels .game-level-button.active .game-level-number')?.textContent);
        return Math.max(level, getUnlockedLevel('poker'), Number.isFinite(shown) ? shown : 1);
    }

    function startGame(selectedLevel) {
        clearTimer();
        level = Math.max(1, Math.floor(Number(selectedLevel)) || 1);
        recorded = false;
        match = createPokerMatch(level);
        bind('help').hidden = true;
        render();
        scheduleBot();
    }

    function nextHand() {
        clearTimer();
        if (!match || match.over) return;
        try {
            match = startPokerHand(match);
        } catch {
            return;
        }
        render();
        scheduleBot();
    }

    function act(action) {
        clearTimer();
        if (!match || match.over || match.hand.over || match.hand.toAct !== 0) return;
        try {
            match = applyPokerAction(match, 0, action);
        } catch (error) {
            bind('status').textContent = error.message;
            return;
        }
        render();
        scheduleBot();
    }

    function scheduleBot() {
        clearTimer();
        if (disposed || !match || match.over || match.hand.over || match.hand.toAct !== 1) return;
        timer = window.setTimeout(runBot, 750);
    }

    function runBot() {
        timer = null;
        if (disposed || !match || match.over || match.hand.over || match.hand.toAct !== 1) return;
        const skill = pokerSkillForLevel(match.level);
        // L'Oste usa la precisione del livello: sale del 6% a vittoria e arriva
        // al massimo al livello 11 (vedi `pokerSkillForLevel`).
        let action = choosePokerAction(match, 1, skill);
        try {
            match = applyPokerAction(match, 1, action);
        } catch {
            const legal = pokerLegalActions(match, 1);
            action = { type: legal?.canCheck ? 'check' : 'call' };
            try { match = applyPokerAction(match, 1, action); } catch { /* Il tavolo resta fermo: il giocatore può ricominciare. */ }
        }
        render();
        scheduleBot();
    }

    function settleMatch() {
        if (!match?.over || recorded) return;
        recorded = true;
        const { outcome, score } = pokerSettlement(match.level, match.winner === 0);
        // `score` è null sulla sconfitta: il record non deve dire un livello che
        // non hai vinto.
        recordMinigameResult('poker', outcome, score === null ? {} : { score });
        if (outcome === 'win') unlockNextLevel('poker', match.level);
    }

    function handResultText() {
        const hand = match.hand;
        const label = seat => pokerHandLabel(hand.hole[seat], hand.board) || 'carta alta';
        if (hand.winner === 'split') return `Pareggio: piatto diviso a metà (${hand.potAwarded} gettoni). ${label(0)}.`;
        if (hand.reason === 'fold') {
            return hand.winner === 0
                ? `L’Oste si ritira: ${hand.potAwarded} gettoni nel tuo piatto.`
                : `Ti ritiri: ${hand.potAwarded} gettoni all’Oste.`;
        }
        return hand.winner === 0
            ? `Hai vinto con ${label(0)} contro ${label(1)}. +${hand.potAwarded} gettoni.`
            : `L’Oste vince con ${label(1)} contro ${label(0)}. −${hand.potAwarded} gettoni.`;
    }

    function statusText() {
        const hand = match.hand;
        if (hand.over) return handResultText();
        if (hand.toAct === 1) return 'L’Oste sta scegliendo la puntata…';
        const legal = pokerLegalActions(match, 0);
        return legal?.toCall > 0
            ? `Tocca a te: ${legal.toCall} gettoni per chiamare.`
            : 'Tocca a te: passa la parola oppure punta.';
    }

    function dockMarkup() {
        const hand = match.hand;
        if (hand.over) {
            return match.over
                ? '<button type="button" class="pk-button pk-primary" data-action="next-match">NUOVA PARTITA</button>'
                : '<button type="button" class="pk-button pk-primary" data-action="next-hand">PROSSIMA MANO</button>';
        }
        const legal = pokerLegalActions(match, 0);
        const myTurn = hand.toAct === 0;
        const off = myTurn ? '' : 'disabled';
        if (!legal) return '';
        return `
            <button type="button" class="pk-button" data-action="fold" ${off}>RITIRATI</button>
            <button type="button" class="pk-button" data-action="${legal.toCall > 0 ? 'call' : 'check'}" ${off}>
                ${legal.toCall > 0 ? `CHIAMA ${legal.toCall}` : 'PASSA LA PAROLA'}
            </button>
            <button type="button" class="pk-button" data-action="raise" data-raise="min" ${off || !legal.canRaise ? 'disabled' : ''}>
                RILANCIA A ${legal.minRaiseTo}
            </button>
            <button type="button" class="pk-button" data-action="raise" data-raise="pot" ${off || !legal.canRaise || legal.potRaiseTo <= legal.minRaiseTo ? 'disabled' : ''}>
                PIATTO A ${legal.potRaiseTo}
            </button>`;
    }

    function render() {
        if (disposed) return;
        const playing = Boolean(match);
        root.querySelector('.pk-start').hidden = playing;
        root.querySelector('.pk-scoreboard').hidden = !playing;
        root.querySelector('.pk-table').hidden = !playing;
        bind('result').hidden = !(match?.over);
        bind('level').textContent = String(match?.level ?? level);
        if (!playing) return;

        settleMatch();
        persistMatch();
        const hand = match.hand;
        const legal = pokerLegalActions(match, 0);
        bind('opponent-stack').textContent = `${match.stacks[1]} gettoni`;
        bind('player-stack').textContent = `${match.stacks[0]} gettoni`;
        bind('hand-number').textContent = `MANO ${hand.number}`;
        bind('street').textContent = hand.over ? 'MANO CONCLUSA' : STREET_LABELS[hand.street] || '';
        bind('pot').textContent = `${hand.over ? hand.potAwarded : hand.pot + hand.bets[0] + hand.bets[1]} gettoni`;

        query('.pk-opponent-hand').innerHTML = hand.showdown
            ? hand.hole[1].map(card => cardFace(card)).join('')
            : Array.from({ length: 2 }, () => cardBack()).join('');
        query('.pk-board').innerHTML = hand.board.length
            ? hand.board.map(card => cardFace(card)).join('')
            : '<p class="pk-empty-board">Le carte comuni arrivano dopo il preflop.</p>';
        query('.pk-player-cards').innerHTML = hand.hole[0].map(card => cardFace(card)).join('');
        bind('your-hand').textContent = pokerHandLabel(hand.hole[0], hand.board) || 'due carte in mano';
        bind('status').textContent = statusText();
        query('.pk-dock').innerHTML = dockMarkup();
        query('.pk-dock').setAttribute('aria-label', legal && hand.toAct === 0 ? 'Le tue puntate' : 'Attendi l’Oste');

        if (match.over) {
            const won = match.winner === 0;
            bind('result-title').textContent = won ? 'Hai svuotato il tavolo!' : 'L’Oste ti ha battuto';
            bind('result-copy').textContent = won
                ? `Hai vinto il livello ${match.level}. Il livello ${match.level + 1} è sbloccato: ${pokerSkillForLevel(match.level + 1) >= POKER_SKILL_TOP ? 'l’Oste gioca già al suo massimo.' : 'l’Oste gioca meglio.'}`
                : `Il livello ${match.level} resta aperto. Rigiocalo quando vuoi.`;
            bind('record').textContent = renderMinigameRecordLine('poker');
            const nextButton = bind('result').querySelector('[data-action="next-match"]');
            nextButton.textContent = won ? `GIOCA IL LIVELLO ${match.level + 1}` : 'RIPROVA';
        }
    }

    function leave() {
        if (disposed) return;
        disposed = true;
        clearTimer();
        observer.disconnect();
        void import('../../minigamelist.js').then(({ showMinigamesList }) => {
            showMinigamesList(container, { filter: 'cards' });
        });
    }

    function onClick(event) {
        const button = event.target.closest('button');
        if (!button || !root.contains(button) || button.disabled) return;
        const action = button.dataset.action;
        if (action === 'exit') { leave(); return; }
        if (action === 'help') { bind('help').hidden = false; return; }
        if (action === 'close-help') { bind('help').hidden = true; return; }
        if (action === 'restart') { startGame(match ? match.level : level); return; }
        if (action === 'start') { startGame(topLevel()); return; }
        if (action === 'next-hand') { nextHand(); return; }
        // Una sconfitta rigioca lo stesso livello: non si scende mai.
        if (action === 'next-match') {
            const won = match?.winner === 0;
            const next = match ? pokerSettlement(match.level, won).nextLevel : topLevel();
            startGame(won ? Math.max(next, getUnlockedLevel('poker')) : next);
            return;
        }
        if (action === 'fold') { act({ type: 'fold' }); return; }
        if (action === 'check') { act({ type: 'check' }); return; }
        if (action === 'call') { act({ type: 'call' }); return; }
        if (action === 'raise') {
            const legal = match && pokerLegalActions(match, 0);
            if (!legal) return;
            act({ type: 'raise', to: button.dataset.raise === 'pot' ? legal.potRaiseTo : legal.minRaiseTo });
        }
    }

    const observer = new MutationObserver(() => {
        if (!root.isConnected) {
            disposed = true;
            clearTimer();
            observer.disconnect();
        }
    });
    observer.observe(container, { childList: true });

    root.addEventListener('click', onClick);
    renderLevelLadder('poker', query('#poker-levels'), selected => startGame(selected), false, { windowSize: 3, step: POKER_SKILL_STEP });

    // La lettura va fatta prima del primo `render()`: con la partita a null quel
    // render cancellerebbe la copia salvata.
    const resumedMatch = loadSavedMatch();
    if (resumedMatch) {
        match = resumedMatch;
        level = Math.max(1, Math.floor(Number(match.level)) || 1);
    }
    render();
    if (resumedMatch) {
        bind('status').textContent = `Partita ripresa: livello ${match.level}, mano ${match.hand.number}.`;
        scheduleBot();
    }

    return () => {
        disposed = true;
        clearTimer();
        observer.disconnect();
        root.removeEventListener('click', onClick);
    };
}
