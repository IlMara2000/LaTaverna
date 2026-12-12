import { setExperienceTheme } from '../../services/experienceTheme.js';
import { updateSidebarContext } from '../../components/layout/Sidebar.js';
import { getUnlockedLevel, renderLevelLadder, unlockNextLevel } from '../../services/levels.js';
import { recordMinigameResult, renderMinigameRecordLine } from '../../services/minigameRecords.js';
import { loadPokerMatch, savePokerMatch, clearPokerMatch } from '../../services/pokerMatchSave.js';
import { bindOnlineModeButton } from './onlineModeButton.js';
import { connectOnlineGame } from './onlineGameSession.js';
import {
    pokerSuit, pokerRankLabel, pokerCardName, createPokerMatch, startPokerHand,
    applyPokerAction, choosePokerAction, pokerLegalActions, pokerHandLabel,
    pokerSkillForLevel, pokerSettlement, pokerSeatName, pokerPotTotal,
    POKER_SKILL_STEP, POKER_SKILL_TOP
} from './pokerEngine.js';
import './poker.css';

const STREET_LABELS = { preflop: 'PREFLOP', flop: 'FLOP', turn: 'TURN', river: 'RIVER', showdown: 'SHOWDOWN' };
const BOT_DELAY = 700;
const ONLINE_SEATS = 2;

const RULES = `
    <p>Texas Hold’em a <b>quattro posti</b>: tu contro tre avversari, tutti con <b>1000 gettoni</b>. Resti in gioco finché hai gettoni: vince chi prende tutto.</p>
    <ol>
        <li><b>Bui</b>: a ogni mano il primo posto dopo il bottone mette 10 gettoni (piccola), il secondo 20 (grande). Il bottone gira a ogni mano.</li>
        <li><b>Due carte coperte</b> per ciascuno, poi cinque carte comuni scoperte in tre giri: flop (3), turn (1) e river (1).</li>
        <li><b>Le puntate</b> si fanno dopo ogni giro. Puoi passare, chiamare, rilanciare o ritirarti. Il rilancio minimo è la grande bui.</li>
        <li><b>Il piatto si divide</b> se qualcuno va in all-in con meno gettoni: ognuno può vincere solo la parte che ha coperto.</li>
        <li><b>La mano migliore</b> da cinque carte vince il piatto: scala a colore, poker, full, colore, scala, tris, doppia coppia, coppia, carta alta.</li>
        <li><b>Ogni partita vinta sblocca un livello</b>: i tre avversari leggono meglio le mani e puntano con più precisione.</li>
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

/**
 * La partita online si gioca in due: si vede il tavolo dal proprio posto.
 * Con due posti basta scambiare indice 0 e indice 1.
 */
function flipMatch(source) {
    if (!source) return source;
    const swap = list => (Array.isArray(list) ? [list[1], list[0]] : list);
    const other = seat => (Number.isInteger(seat) ? 1 - seat : seat);
    const next = structuredClone(source);
    next.stacks = swap(next.stacks);
    next.button = other(next.button);
    next.winner = other(next.winner);
    const hand = next.hand;
    if (hand) {
        for (const key of ['hole', 'bets', 'paid', 'folded', 'acted', 'evaluations']) hand[key] = swap(hand[key]);
        hand.toAct = other(hand.toAct);
        hand.winner = other(hand.winner);
        hand.awards = (hand.awards || []).map(award => ({ ...award, seat: other(award.seat) }));
        if (Array.isArray(hand.winners)) hand.winners = hand.winners.map(other);
        if (hand.lastAction) hand.lastAction = { ...hand.lastAction, seat: other(hand.lastAction.seat) };
    }
    return next;
}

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
                    <span class="pk-eyebrow">TEXAS HOLD’EM · TAVOLO DA QUATTRO</span>
                    <h2>Il piatto è sul tavolo.</h2>
                    <p>Tre avversari con un carattere diverso: uno prudente, una aggressiva, un bluffatore. Vinci i loro gettoni. Ogni partita vinta sblocca un livello più difficile.</p>
                    <div class="pk-levels" id="poker-levels" aria-label="Livelli di difficoltà"></div>
                    <button type="button" class="pk-button pk-primary" data-action="start">GIOCA A POKER</button>
                    <button type="button" class="pk-button pk-online-button" id="poker-online-mode">ONLINE · GIOCA CON UNA PERSONA</button>
                    <p class="pk-online-status" id="poker-online-status" aria-live="polite"></p>
                    <p class="pk-note">1000 gettoni a testa · piccola 10 · grande 20</p>
                </section>

                <section class="pk-scoreboard" hidden aria-label="Stato della partita">
                    <div><small>TU</small><strong data-bind="player-stack"></strong></div>
                    <div class="pk-round"><small data-bind="hand-number"></small><b data-bind="street"></b></div>
                    <div><small>LIVELLO</small><strong data-bind="level"></strong></div>
                </section>

                <main class="pk-table" hidden aria-label="Tavolo da poker">
                    <div class="pk-opponents" aria-label="Gli avversari"></div>
                    <section class="pk-center" aria-label="Carte comuni">
                        <div class="pk-pot"><small>PIATTO</small><strong data-bind="pot"></strong></div>
                        <div class="pk-board"></div>
                    </section>
                    <section class="pk-seat pk-seat-player" aria-label="Le tue carte">
                        <p class="pk-seat-state" data-bind="player-state"></p>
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
        </section>
    `;

    const root = container.querySelector('.poker-game');
    const query = selector => root.querySelector(selector);
    const bind = name => root.querySelector(`[data-bind="${name}"]`);

    let match = null;
    let level = 1;
    let recorded = false;
    let timer = null;
    let disposed = false;
    let online = null;
    // Lo stato che `connectOnlineGame` si aspetta di trovare.
    const onlineState = {
        onlineSeat: 0,
        onlineReady: false,
        onlineDisposed: false,
        onlineSync: null,
        isAnimating: false
    };

    const isOnline = () => Boolean(online);
    const humanSeat = () => (isOnline() ? online.seat || 0 : 0);

    const clearTimer = () => {
        window.clearTimeout(timer);
        timer = null;
    };

    // Ogni disegno del tavolo allinea la copia sul dispositivo: la partita in
    // corso non si perde se la pagina si ricarica o il telefono chiude la scheda.
    // La partita online invece vive nella stanza, quindi non si salva qui.
    function persistMatch() {
        if (isOnline()) return;
        if (match && !match.over) savePokerMatch(match);
        else clearPokerMatch();
    }

    // «GIOCA A POKER» riparte dal livello più alto sbloccato.
    function topLevel() {
        const shown = Number(query('#poker-levels .game-level-button.active .game-level-number')?.textContent);
        return Math.max(level, getUnlockedLevel('poker'), Number.isFinite(shown) ? shown : 1);
    }

    function startGame(selectedLevel) {
        clearTimer();
        online?.stop?.();
        online = null;
        level = Math.max(1, Math.floor(Number(selectedLevel)) || 1);
        recorded = false;
        match = createPokerMatch(level);
        bind('help').hidden = true;
        pump();
    }

    function nextHand() {
        clearTimer();
        if (!match || match.over) return;
        if (isOnline()) {
            // Le carte le dà solo chi ospita: l'altro riceve la mano pronta.
            if (online.seat !== 0 || !onlineState.onlineSync) return;
            void onlineState.onlineSync.commit(current => (current?.over ? current : startPokerHand(current)));
            return;
        }
        try {
            match = startPokerHand(match);
        } catch {
            return;
        }
        pump();
    }

    function act(action) {
        clearTimer();
        if (!match || match.over || match.hand.over || match.hand.toAct !== 0) return;
        if (isOnline()) { onlineMove(action); return; }
        try {
            match = applyPokerAction(match, 0, action);
        } catch (error) {
            bind('status').textContent = error.message;
            return;
        }
        pump();
    }

    function onlineMove(action) {
        const seat = online?.seat || 0;
        if (!onlineState.onlineSync) return;
        onlineState.isAnimating = true;
        void onlineState.onlineSync.commit(current => {
            const mine = seat === 1 ? flipMatch(current) : current;
            if (!mine?.hand || mine.over || mine.hand.over || mine.hand.toAct !== 0) return current;
            const next = applyPokerAction(mine, 0, action);
            return seat === 1 ? flipMatch(next) : next;
        }).finally(() => {
            onlineState.isAnimating = false;
            render();
        });
    }

    /** Disegna e fa ripartire i bot se tocca a loro. */
    function pump() {
        render();
        scheduleBots();
    }

    function scheduleBots() {
        clearTimer();
        if (disposed || isOnline() || !match || match.over || match.hand.over) return;
        if (match.hand.toAct === 0) return;
        timer = window.setTimeout(runBot, BOT_DELAY);
    }

    function runBot() {
        timer = null;
        if (disposed || isOnline() || !match || match.over || match.hand.over) return;
        const seat = match.hand.toAct;
        if (seat === 0) return;
        const skill = pokerSkillForLevel(match.level);
        let action = choosePokerAction(match, seat, skill);
        try {
            match = applyPokerAction(match, seat, action);
        } catch {
            const legal = pokerLegalActions(match, seat);
            action = { type: legal?.canCheck ? 'check' : 'call' };
            try { match = applyPokerAction(match, seat, action); } catch { /* Il tavolo resta fermo: si può ricominciare. */ }
        }
        pump();
    }

    function settleMatch() {
        if (isOnline() || !match?.over || recorded) return;
        recorded = true;
        const { outcome, score } = pokerSettlement(match.level, match.winner === 0);
        // `score` è null sulla sconfitta: il record non deve dire un livello che
        // non hai vinto.
        recordMinigameResult('poker', outcome, score === null ? {} : { score });
        if (outcome === 'win') unlockNextLevel('poker', match.level);
    }

    // In due online il posto 1 è una persona, non un bot: niente nomi dell'Oste.
    const seatLabel = seat => (seat === 0 ? 'Tu' : isOnline() ? 'L’altro giocatore' : pokerSeatName(seat));

    function handResultText() {
        const hand = match.hand;
        const label = seat => pokerHandLabel(hand.hole[seat], hand.board) || 'carta alta';
        if (hand.reason === 'fold') {
            return hand.winner === 0
                ? `Resti l’unico in gioco: ${hand.potAwarded} gettoni nel tuo piatto.`
                : `${seatLabel(hand.winner)} vince ${hand.potAwarded} gettoni: tutti gli altri si sono ritirati.`;
        }
        if (hand.winner === 'split') {
            const who = (hand.winners || []).map(seat => (seat === 0 ? 'tu' : seatLabel(seat)));
            return `Piatto diviso fra ${who.join(' e ')}: ${hand.potAwarded} gettoni.`;
        }
        if (hand.winner === 0) return `Vinci con ${label(0)}. +${hand.potAwarded} gettoni.`;
        return `${seatLabel(hand.winner)} vince con ${label(hand.winner)}. −${hand.potAwarded} gettoni.`;
    }

    function statusText() {
        const hand = match.hand;
        if (match.over) return match.winner === 0 ? 'Hai preso tutti i gettoni del tavolo.' : 'Non hai più gettoni.';
        if (hand.over) return handResultText();
        if (hand.toAct === 0) {
            const legal = pokerLegalActions(match, 0);
            return legal?.toCall > 0
                ? `Tocca a te: ${legal.toCall} gettoni per chiamare.`
                : 'Tocca a te: passa la parola oppure punta.';
        }
        return `${seatLabel(hand.toAct)} sta scegliendo la puntata…`;
    }

    function seatBadge(seat) {
        const hand = match.hand;
        if (!hand) return '';
        if (hand.folded[seat]) return match.stacks[seat] <= 0 ? 'FUORI' : 'RITIRATO';
        if (hand.toAct === seat && !hand.over) return 'TOCCA A LUI';
        if (match.stacks[seat] <= 0) return 'ALL-IN';
        if (hand.bets[seat] > 0 && !hand.over) return `PUNTA ${hand.bets[seat]}`;
        return 'IN ATTESA';
    }

    function opponentMarkup(seat) {
        const hand = match.hand;
        const stack = match.stacks[seat];
        const dealt = Array.isArray(hand.hole[seat]) && hand.hole[seat].length === 2;
        const out = !dealt;
        const folded = hand.folded[seat];
        const classes = [
            'pk-seat',
            'pk-seat-opponent',
            hand.toAct === seat && !hand.over ? 'is-turn' : '',
            out ? 'is-out' : '',
            folded && !out ? 'is-folded' : ''
        ].filter(Boolean).join(' ');
        const cards = out
            ? ''
            : hand.showdown && !folded
                ? hand.hole[seat].map(card => cardFace(card)).join('')
                : cardBack() + cardBack();
        const handName = hand.showdown && !folded ? pokerHandLabel(hand.hole[seat], hand.board) : '';
        return `
            <section class="${classes}" data-seat="${seat}" aria-label="${seatLabel(seat)}">
                <div class="pk-seat-copy">
                    <b>${seatLabel(seat)}</b>
                    <small>${out ? 'FUORI DALLA PARTITA' : `${stack + hand.bets[seat]} gettoni`}</small>
                </div>
                <div class="pk-opponent-hand" aria-hidden="true">${cards}</div>
                <span class="pk-seat-badge">${out ? 'FUORI' : seatBadge(seat)}</span>
                ${handName ? `<span class="pk-seat-hand">${handName}</span>` : ''}
            </section>`;
    }

    function dockMarkup() {
        const hand = match.hand;
        if (hand.over) {
            if (match.over) {
                const host = !isOnline() || online.seat === 0;
                return `<button type="button" class="pk-button pk-primary" data-action="next-match" ${host ? '' : 'disabled'}>
                    ${host ? (isOnline() ? 'NUOVA PARTITA' : 'NUOVA PARTITA') : 'ATTENDI L’ALTRO GIOCATORE'}
                </button>`;
            }
            const dealer = !isOnline() || online.seat === 0;
            return `<button type="button" class="pk-button pk-primary" data-action="next-hand" ${dealer ? '' : 'disabled'}>
                ${dealer ? 'PROSSIMA MANO' : 'ATTENDI LE CARTE'}
            </button>`;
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

    function resultText() {
        if (isOnline()) {
            const won = match.winner === 0;
            return {
                title: won ? 'Hai preso il tavolo!' : 'L’altro giocatore ha vinto',
                copy: won ? 'Partita online conclusa: hai tutti i gettoni.' : 'Partita online conclusa: resta il tavolo dell’altro giocatore.',
                button: online.seat === 0 ? 'NUOVA PARTITA' : 'ATTENDI L’ALTRO GIOCATORE'
            };
        }
        const won = match.winner === 0;
        return {
            title: won ? 'Hai svuotato il tavolo!' : 'Sei rimasto senza gettoni',
            copy: won
                ? `Hai vinto il livello ${match.level} su quattro posti. Il livello ${match.level + 1} è sbloccato: ${pokerSkillForLevel(match.level + 1) >= POKER_SKILL_TOP ? 'gli avversari giocano già al massimo.' : 'gli avversari giocano meglio.'}`
                : `Il livello ${match.level} resta aperto. Rigiocalo quando vuoi.`,
            button: won ? `GIOCA IL LIVELLO ${match.level + 1}` : 'RIPROVA'
        };
    }

    function render() {
        if (disposed) return;
        const playing = Boolean(match);
        query('.pk-start').hidden = playing;
        query('.pk-scoreboard').hidden = !playing;
        query('.pk-table').hidden = !playing;
        bind('result').hidden = !(match?.over);
        if (!playing) return;

        settleMatch();
        persistMatch();
        const hand = match.hand;
        const onlineGame = isOnline();

        bind('level').textContent = onlineGame ? 'ONLINE' : String(match.level);
        bind('player-stack').textContent = `${match.stacks[0] + (hand?.bets[0] || 0)} gettoni`;
        bind('hand-number').textContent = `MANO ${hand.number}`;
        bind('street').textContent = hand.over ? 'MANO CONCLUSA' : STREET_LABELS[hand.street] || '';
        bind('pot').textContent = `${hand.over ? hand.potAwarded : pokerPotTotal(hand)} gettoni`;
        query('.pk-opponents').innerHTML = match.stacks
            .map((_, seat) => (seat === 0 ? '' : opponentMarkup(seat)))
            .join('');
        query('.pk-board').innerHTML = hand.board.length
            ? hand.board.map(card => cardFace(card)).join('')
            : '<p class="pk-empty-board">Le carte comuni arrivano dopo il preflop.</p>';
        query('.pk-player-cards').innerHTML = (hand.hole[0] || []).map(card => cardFace(card)).join('');
        bind('your-hand').textContent = pokerHandLabel(hand.hole[0], hand.board) || 'due carte in mano';
        bind('player-state').textContent = hand.folded[0]
            ? (match.stacks[0] <= 0 ? 'FUORI' : 'RITIRATO')
            : hand.toAct === 0 && !hand.over ? 'TOCCA A TE' : hand.bets[0] > 0 ? `PUNTA ${hand.bets[0]}` : 'IN ATTESA';
        bind('status').textContent = statusText();
        query('.pk-dock').innerHTML = dockMarkup();
        query('.pk-dock').setAttribute('aria-label', hand.toAct === 0 ? 'Le tue puntate' : 'Attendi gli altri');

        if (match.over) {
            const result = resultText();
            bind('result-title').textContent = result.title;
            bind('result-copy').textContent = result.copy;
            bind('record').hidden = onlineGame;
            bind('record').textContent = onlineGame ? '' : renderMinigameRecordLine('poker');
            const nextButton = bind('result').querySelector('[data-action="next-match"]');
            nextButton.textContent = result.button;
            nextButton.disabled = onlineGame && online.seat !== 0;
        }
    }

    function leave() {
        if (disposed) return;
        disposed = true;
        clearTimer();
        online?.stop?.();
        observer.disconnect();
        void import('../../minigamelist.js').then(({ showMinigamesList }) => {
            showMinigamesList(container, { filter: 'cards' });
        });
    }

    function startOnline(room) {
        online = { seat: 0, stop: null };
        recorded = true;
        level = 1;
        match = createPokerMatch(1, Math.random, ONLINE_SEATS);
        bind('help').hidden = true;
        render();
        const stop = connectOnlineGame(container, onlineState, {
            gameId: 'poker',
            room,
            maxPlayers: ONLINE_SEATS,
            read: () => (online?.seat === 1 ? flipMatch(match) : match),
            apply: (state, seat) => {
                if (online) online.seat = seat;
                match = seat === 1 ? flipMatch(state) : state;
                render();
            },
            onStatus: ready => {
                if (!ready) bind('status').textContent = 'In attesa dell’altro giocatore…';
                else render();
            }
        });
        online.stop = stop;
        return stop;
    }

    function onClick(event) {
        const button = event.target.closest('button');
        if (!button || !root.contains(button) || button.disabled) return;
        const action = button.dataset.action;
        if (action === 'exit') { leave(); return; }
        if (action === 'help') { bind('help').hidden = false; return; }
        if (action === 'close-help') { bind('help').hidden = true; return; }
        if (action === 'restart') {
            if (isOnline()) return;
            startGame(match ? match.level : level);
            return;
        }
        if (action === 'start') { startGame(topLevel()); return; }
        if (action === 'next-hand') { nextHand(); return; }
        if (action === 'next-match') {
            if (isOnline()) {
                if (online.seat !== 0 || !onlineState.onlineSync) return;
                void onlineState.onlineSync.commit(() => createPokerMatch(1, Math.random, ONLINE_SEATS));
                return;
            }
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
            online?.stop?.();
            observer.disconnect();
        }
    });
    observer.observe(container, { childList: true });

    root.addEventListener('click', onClick);
    renderLevelLadder('poker', query('#poker-levels'), selected => startGame(selected), false, { windowSize: 3, step: POKER_SKILL_STEP });
    bindOnlineModeButton(container, {
        gameId: 'poker',
        gameName: 'Poker',
        minPlayers: ONLINE_SEATS,
        maxPlayers: ONLINE_SEATS,
        onConnected: room => startOnline(room)
    });

    // La lettura va fatta prima del primo `render()`: con la partita a null quel
    // render cancellerebbe la copia salvata.
    const resumedMatch = loadPokerMatch();
    if (resumedMatch) {
        match = resumedMatch;
        level = Math.max(1, Math.floor(Number(match.level)) || 1);
    }
    render();
    if (resumedMatch) {
        bind('status').textContent = `Partita ripresa: livello ${match.level}, mano ${match.hand.number}.`;
        scheduleBots();
    }

    return () => {
        disposed = true;
        clearTimer();
        online?.stop?.();
        observer.disconnect();
        root.removeEventListener('click', onClick);
    };
}
