import { navigateTo } from '../services/appNavigation.js';
import { updateSidebarContext } from '../components/layout/Sidebar.js';
import { esc } from '../services/communityUi.js';
import { QUIZ_DECKS, CRANIUM_CATEGORIES, FLAGS, SONGS } from '../data/partyContent.js';
import {
    createState, addPlayer, startQuiz, startCranium, tick, quizAnswer, chooseCraniumCategory,
    craniumTriviaAnswer, craniumMark, craniumStroke, publicState, quizRanking, seededRandom,
    sanitizeName, MIN_PLAYERS, MAX_PLAYERS, CATEGORY_MAP, TEAM_INFO
} from '../services/partyEngine.js';
import {
    generateRoomCode, normalizeCode, partyLinks, connectPartyHost, connectPartyClient
} from '../services/partyRealtime.js';
import { qrSvg } from '../services/qr.js';
import '../styles/party.css';

const NAME_KEY = 'taverna_party_name';
const HOST_KEY = code => `taverna_party_host_${code}`;
const PLAYER_KEY = code => `taverna_party_player_${code}`;

const safeGet = (storage, key) => {
    try { return storage.getItem(key); } catch { return null; }
};
const safeSet = (storage, key, value) => {
    try { storage.setItem(key, value); } catch { /* storage negato: si continua in memoria */ }
};
const safeRemove = (storage, key) => {
    try { storage.removeItem(key); } catch { /* nulla da pulire */ }
};
const rememberName = () => safeGet(localStorage, NAME_KEY) || '';
const saveName = name => { if (name) safeSet(localStorage, NAME_KEY, name); };

const playerName = (pub, id) => pub.players.find(p => p.id === id)?.name || 'Giocatore';
const playerById = (pub, id) => pub.players.find(p => p.id === id) || null;
const teamOf = (pub, id) => pub.cranium?.teams.find(team => team.id === id) || null;
const teamName = id => TEAM_INFO[id]?.name || id;

function playerChip(pub, id, { big = false } = {}) {
    const player = playerById(pub, id);
    const name = player?.name || 'Giocatore';
    const color = player?.color || '#b985ea';
    const avatar = player?.avatar || '✶';
    return `<span class="party-chip${big ? ' party-chip-big' : ''}" style="--chip:${esc(color)}">
        <span class="party-avatar" aria-hidden="true">${esc(avatar)}</span>
        <span class="party-chip-name">${esc(name)}</span>
    </span>`;
}

function brandMarkup({ compact = false } = {}) {
    return `<div class="party-brand${compact ? ' party-brand-compact' : ''}">
        <img src="/assets/logo2.png" alt="" aria-hidden="true">
        <div><small>LA TAVERNA</small><strong>PARTY GAME</strong></div>
    </div>`;
}

function timerMarkup(deadline, durationMs, { reveal = false, label = 'Tempo' } = {}) {
    return `<div class="party-timer${reveal ? ' party-timer-reveal' : ''}" data-timer data-deadline="${Number(deadline) || 0}" data-duration="${Number(durationMs) || 1}" role="timer" aria-label="${esc(label)}">
        <div class="party-timer-track"><span class="party-timer-fill"></span></div>
        <span class="party-timer-text" data-timer-text>--</span>
    </div>`;
}

function scoreboardMarkup(pub) {
    const ranking = quizRanking({ players: pub.players });
    return `<div class="party-scoreboard" aria-label="Punteggi">${ranking.map((player, index) => `
        <span class="party-score-chip${index === 0 && player.score > 0 ? ' is-leader' : ''}" style="--chip:${esc(player.color)}">
            <span class="party-avatar" aria-hidden="true">${esc(player.avatar)}</span>
            <span class="party-score-name">${esc(player.name)}</span>
            <b>${player.score}</b>
        </span>`).join('')}</div>`;
}

function craniumScoreboardMarkup(pub) {
    const cranium = pub.cranium;
    if (!cranium) return '';
    return `<div class="cranium-teams">${cranium.teams.map(team => `
        <div class="cranium-team${cranium.activeTeam === team.id && pub.stage === 'game' ? ' is-active' : ''}" style="--team:${esc(team.color)}">
            <span class="cranium-team-name">${esc(team.name)}</span>
            <b class="cranium-team-score">${team.score}</b>
            <span class="cranium-team-members">${team.members.map(id => esc(playerName(pub, id))).join(' · ') || '—'}</span>
        </div>`).join('')}
        <div class="cranium-turn">Turno <b>${Math.min(cranium.turn + 1, cranium.totalTurns)}</b> / ${cranium.totalTurns}</div>
    </div>`;
}

// ------------------------------------------------------------------ Host / TV

function hostIntroMarkup(pub, { admin = true } = {}) {
    const links = partyLinks(pub.code);
    const game = pub.selectedGame === 'cranium' ? 'Quattro Arti' : 'Guess Quiz';
    const qr = qrSvg(links.player, { margin: 3 });
    const joined = pub.players.map(player => playerChip(pub, player.id)).join('');
    return `<div class="host-screen host-intro">
        <header class="host-top">
            ${brandMarkup()}
            <div class="host-top-right">
                <span class="room-pill">Stanza <b>${esc(pub.code)}</b></span>
                ${admin ? `<button type="button" class="party-btn party-btn-ghost" data-action="exit-to-rpg">Esci</button>` : ''}
            </div>
        </header>
        <main class="host-intro-grid">
            <section class="host-intro-brand">
                <span class="party-eyebrow">TV + TELEFONI · NESSUN ACCOUNT</span>
                <h1>IL PARTY GAME<br><em>DELLA TAVERNA</em></h1>
                <p class="host-lead">Il gioco va sulla TV. Ogni giocatore usa il proprio telefono come controller. Basta un nome: nessun account, nessuna password.</p>
                <div class="host-intro-games">
                    <span class="intro-game-tag">Guess Quiz <small>bandiere e canzoni</small></span>
                    <span class="intro-game-tag">Quattro Arti <small>sfida a squadre stile Cranium</small></span>
                </div>
                <p class="host-selected-note">Gioco scelto: <b>${esc(game)}</b> — potrai cambiarlo nella lobby.</p>
            </section>
            <section class="host-join-card" aria-labelledby="join-title">
                <span class="party-eyebrow">COME SI GIOCA</span>
                <h2 id="join-title">Entrate tutti in 3 mosse</h2>
                <ol class="host-steps">
                    <li><span class="step-num">1</span><div><b>Apri il link</b> sul telefono. Inquadra il codice QR con la fotocamera, oppure scrivi l’indirizzo che vedi qui sotto.</div></li>
                    <li><span class="step-num">2</span><div><b>Inserisci il codice stanza</b><span class="code-big" aria-label="Codice stanza ${esc(pub.code)}">${esc(pub.code)}</span></div></li>
                    <li><span class="step-num">3</span><div><b>Scrivi il tuo nome</b> e premi <b>Entra</b>. Nessun account, nessun login.</div></li>
                </ol>
                <div class="host-qr-row">
                    <div class="host-qr">${qr}</div>
                    <div class="host-qr-copy">
                        <span class="link-label">Link per i telefoni</span>
                        <code class="party-link">${esc(links.player)}</code>
                        <p class="host-qr-hint">Quando tutti sono nella lobby, l’host avvia il gioco.</p>
                        ${admin ? `<div class="host-link-actions">
                            <button type="button" class="party-btn party-btn-small" data-action="copy-player" data-link="${esc(links.player)}">Copia link</button>
                            <button type="button" class="party-btn party-btn-small" data-action="copy-tv" data-link="${esc(links.tv)}">Copia link TV</button>
                        </div>` : ''}
                    </div>
                </div>
                ${joined ? `<div class="host-joined"><span class="link-label">Già collegati (${pub.players.length})</span><div class="host-joined-list">${joined}</div></div>` : ''}
                ${admin ? `<button type="button" class="party-btn party-btn-primary party-btn-wide" data-action="to-lobby">Vai alla lobby <span aria-hidden="true">→</span></button>` : ''}
            </section>
        </main>
        <footer class="host-foot">
            <span>Vuoi mostrare la stanza su un’altra TV o Chromecast? Apri <code>${esc(links.tv)}</code></span>
            <span class="host-foot-brand">La Taverna · giochi, storie, compagnia</span>
            <nav class="party-legal-links host-legal" aria-label="Informazioni legali">
                <a href="/privacy">Privacy</a><span aria-hidden="true">·</span>
                <a href="/termini">Termini</a><span aria-hidden="true">·</span>
                <a href="/cookie">Cookie e terzi</a>
            </nav>
        </footer>
    </div>`;
}

function hostLobbyMarkup(pub, { admin = true, localPlayerId = '' } = {}) {
    const links = partyLinks(pub.code);
    const qr = qrSvg(links.player, { margin: 2 });
    const selectedQuiz = pub.selectedGame === 'quiz';
    const canStart = pub.players.length >= MIN_PLAYERS;
    return `<div class="host-screen host-lobby">
        <header class="host-top">
            ${brandMarkup({ compact: true })}
            <div class="host-top-right">
                <span class="room-pill">Stanza <b>${esc(pub.code)}</b></span>
                ${admin ? `<button type="button" class="party-btn party-btn-ghost" data-action="to-intro">Istruzioni</button>
                <button type="button" class="party-btn party-btn-ghost" data-action="exit-to-rpg">Esci</button>` : ''}
            </div>
        </header>
        <main class="host-lobby-grid">
            <section class="lobby-games">
                <span class="party-eyebrow">SCEGLI IL GIOCO</span>
                <div class="lobby-game-cards">
                    <button type="button" class="lobby-game-card${selectedQuiz ? ' is-selected' : ''}" data-action="pick-game" data-game="quiz" ${admin ? '' : 'disabled'}>
                        <span class="lobby-game-mark" aria-hidden="true">♫</span>
                        <span class="lobby-game-copy"><b>Guess Quiz</b><small>Bandiere, canzoni o mazzo misto: 10 domande, 4 opzioni, più veloce rispondi più punti.</small></span>
                        <span class="lobby-game-check" aria-hidden="true">${selectedQuiz ? '✓' : ''}</span>
                    </button>
                    <button type="button" class="lobby-game-card${!selectedQuiz ? ' is-selected' : ''}" data-action="pick-game" data-game="cranium" ${admin ? '' : 'disabled'}>
                        <span class="lobby-game-mark" aria-hidden="true">✎</span>
                        <span class="lobby-game-copy"><b>Quattro Arti</b><small>Due squadre, 4 categorie: cultura, mimo, disegno col dito, anagramma o parola vietata.</small></span>
                        <span class="lobby-game-check" aria-hidden="true">${!selectedQuiz ? '✓' : ''}</span>
                    </button>
                </div>
                ${selectedQuiz ? `<div class="lobby-decks" role="group" aria-label="Mazzo del quiz">
                    ${Object.values(QUIZ_DECKS).map(deck => `<button type="button" class="deck-chip${pub.deckId === deck.id ? ' is-selected' : ''}" data-action="pick-deck" data-deck="${deck.id}" ${admin ? '' : 'disabled'}>
                        <b>${esc(deck.name)}</b><small>${esc(deck.description)}</small>
                    </button>`).join('')}
                </div>` : `<p class="lobby-rule-note">Le squadre si formano in automatico, alternate. Ogni partita ha 4 turni per squadra: vince chi segna più punti.</p>`}
                <div class="lobby-start-row">
                    ${admin ? `<button type="button" class="party-btn party-btn-primary lobby-start" data-action="start-game" ${canStart ? '' : 'disabled'}>${selectedQuiz ? 'Avvia il quiz' : 'Avvia Quattro Arti'} <span aria-hidden="true">→</span></button>` : ''}
                    <p class="lobby-start-hint">${canStart ? `${pub.players.length} giocatori pronti. Si parte quando vuoi tu.` : `Servono almeno ${MIN_PLAYERS} giocatori: condividi il QR o il codice ${esc(pub.code)}.`}</p>
                </div>
                ${admin ? `<div class="lobby-local">
                    ${localPlayerId ? `<button type="button" class="party-btn party-btn-small" data-action="toggle-local">Apri il mio controller</button><span class="lobby-local-note">Giochi anche tu come <b>${esc(playerName(pub, localPlayerId))}</b></span>`
                        : `<form class="lobby-local-form" data-action="host-join">
                            <label for="host-player-name">Giochi anche da questo dispositivo?</label>
                            <div><input id="host-player-name" name="name" maxlength="16" autocomplete="off" placeholder="Il tuo nome"><button type="submit" class="party-btn party-btn-small">Entra anche tu</button></div>
                        </form>`}
                </div>` : ''}
            </section>
            <section class="lobby-players">
                <div class="lobby-players-head">
                    <span class="party-eyebrow">LOBBY</span>
                    <h2>Giocatori <span class="lobby-count">${pub.players.length} / ${MAX_PLAYERS}</span></h2>
                </div>
                ${pub.players.length ? `<div class="lobby-player-grid">${pub.players.map(player => `
                    <div class="lobby-player${player.online === false ? ' is-offline' : ''}" style="--chip:${esc(player.color)}">
                        <span class="party-avatar party-avatar-big" aria-hidden="true">${esc(player.avatar)}</span>
                        <span class="lobby-player-name">${esc(player.name)}</span>
                        <small>${player.online === false ? 'in attesa' : 'collegato'}</small>
                    </div>`).join('')}</div>`
                    : `<div class="lobby-empty">
                        <div class="lobby-empty-qr">${qr}</div>
                        <div><b>Nessuno ancora nella stanza.</b><p>Apri il link sui telefoni: <code>${esc(links.player)}</code></p><p>Codice stanza: <b class="lobby-empty-code">${esc(pub.code)}</b></p></div>
                    </div>`}
                <div class="lobby-join-mini">
                    <span class="link-label">Link telefoni</span><code>${esc(links.player)}</code>
                    <span class="link-label">Link TV</span><code>${esc(links.tv)}</code>
                    ${admin ? `<button type="button" class="party-btn party-btn-small" data-action="copy-player" data-link="${esc(links.player)}">Copia link telefoni</button>` : ''}
                </div>
            </section>
        </main>
    </div>`;
}

function quizHostMarkup(pub, { admin = true } = {}) {
    const quiz = pub.quiz;
    if (!quiz) return '';
    const question = quiz.question;
    const deckName = QUIZ_DECKS[quiz.deckId]?.short || 'Quiz';
    const kindId = question?.kind === 'song' ? 'song' : 'flag';
    const kindLabel = kindId === 'song' ? 'Canzone' : 'Bandiera';
    const revealed = quiz.phase === 'reveal';
    const answeredIds = Object.keys(quiz.answers || {});
    const answeredMarkup = pub.players.map(player => `<span class="answer-dot${quiz.answers?.[player.id] !== undefined ? ' is-done' : ''}" style="--chip:${esc(player.color)}" title="${esc(player.name)}">${esc(player.avatar)}</span>`).join('');
    let options;
    if (!question) {
        options = '';
    } else {
        const counts = [0, 0, 0, 0];
        Object.values(quiz.answers || {}).forEach(option => { if (option >= 0 && option < 4) counts[option] += 1; });
        options = question.options.map((option, index) => {
            const isCorrect = revealed && index === question.answerIndex;
            const chosenBy = revealed ? pub.players.filter(player => quiz.answers?.[player.id] === index) : [];
            return `<div class="quiz-option${isCorrect ? ' is-correct' : ''}${revealed && !isCorrect ? ' is-dim' : ''}">
                <span class="quiz-option-letter">${'ABCD'[index]}</span>
                <span class="quiz-option-text">${esc(option)}</span>
                ${revealed ? `<span class="quiz-option-meta">${counts[index] ? `${counts[index]} ${counts[index] === 1 ? 'scelta' : 'scelte'}` : '—'}${chosenBy.length ? ` · ${chosenBy.map(p => esc(p.name)).join(', ')}` : ''}</span>` : ''}
            </div>`;
        }).join('');
    }
    const gainChips = revealed ? pub.players.map(player => {
        const gain = quiz.gains?.[player.id];
        const chosen = quiz.answers?.[player.id];
        const correct = chosen !== undefined && chosen === question?.answerIndex;
        return `<span class="gain-chip${correct ? ' is-correct' : ''}" style="--chip:${esc(player.color)}">
            <span class="party-avatar" aria-hidden="true">${esc(player.avatar)}</span>
            <span>${esc(player.name)}</span>
            <b>${gain ? `+${gain}` : correct ? '+100' : '0'}</b>
        </span>`;
    }).join('') : '';
    return `<div class="host-screen host-quiz">
        <header class="host-top">
            ${brandMarkup({ compact: true })}
            <div class="quiz-progress"><span>DOMANDA <b>${quiz.index + 1}</b> / ${quiz.total}</span><small>${esc(deckName)}</small></div>
            <div class="host-top-right"><span class="room-pill">Stanza <b>${esc(pub.code)}</b></span></div>
        </header>
        ${scoreboardMarkup(pub)}
        <main class="quiz-stage">
            <div class="quiz-head">
                <div class="quiz-subject" aria-hidden="true">${esc(question?.subject || '?')}</div>
                <div class="quiz-head-copy">
                    <div class="quiz-head-tags">
                        <span class="party-eyebrow">${revealed ? (question?.answerIndex === undefined ? '' : 'RISPOSTA') : 'INDOVINA'}</span>
                        ${question ? `<span class="quiz-kind quiz-kind-${kindId}">${kindId === 'song' ? '♫' : '⚑'} ${kindLabel}</span>` : ''}
                    </div>
                    <h1>${esc(question?.prompt || '')}</h1>
                    ${revealed ? `<p class="quiz-answer-line">Risposta giusta: <b>${esc(question?.answerText || '')}</b></p>` : `<div class="quiz-answered"><span class="answer-dots">${answeredMarkup}</span><span>${answeredIds.length} / ${pub.players.length} hanno risposto</span></div>`}
                </div>
                ${timerMarkup(revealed ? quiz.revealUntil : quiz.deadline, revealed ? 4500 : quiz.totalSeconds * 1000, { reveal: revealed, label: revealed ? 'Prossima domanda' : 'Tempo di risposta' })}
            </div>
            <div class="quiz-options">${options}</div>
            ${revealed ? `<div class="quiz-gains">${gainChips}</div>` : ''}
        </main>
        ${admin ? `<div class="host-inline-actions"><button type="button" class="party-btn party-btn-ghost party-btn-small" data-action="back-lobby">Torna alla lobby</button></div>` : ''}
    </div>`;
}

function quizResultMarkup(pub, { admin = true } = {}) {
    const ranking = pub.result?.ranking || quizRanking({ players: pub.players });
    const top = ranking[0]?.score ?? 0;
    const winners = ranking.filter(player => player.score === top && top > 0);
    const title = winners.length === 1 ? `Vince ${winners[0].name}!` : winners.length > 1 ? 'Parità al vertice!' : 'Quiz concluso';
    return `<div class="host-screen host-result">
        <header class="host-top">${brandMarkup({ compact: true })}<div class="host-top-right"><span class="room-pill">Stanza <b>${esc(pub.code)}</b></span></div></header>
        <main class="result-stage">
            <span class="party-eyebrow">FINE DEL QUIZ · ${esc(QUIZ_DECKS[pub.quiz?.deckId]?.name || '')}</span>
            <h1>${esc(title)}</h1>
            <ol class="result-ranking">${ranking.map((player, index) => `
                <li class="result-row${index === 0 && top > 0 ? ' is-winner' : ''}" style="--chip:${esc(player.color)}">
                    <span class="result-rank">${index + 1}</span>
                    <span class="party-avatar party-avatar-big" aria-hidden="true">${esc(player.avatar)}</span>
                    <span class="result-name">${esc(player.name)}</span>
                    <b class="result-score">${player.score}</b>
                </li>`).join('')}
            </ol>
            ${admin ? `<div class="result-actions">
                <button type="button" class="party-btn party-btn-primary" data-action="replay">Rigioca</button>
                <button type="button" class="party-btn party-btn-ghost" data-action="back-lobby">Torna alla lobby</button>
            </div>` : ''}
        </main>
    </div>`;
}

function craniumStageMarkup(pub) {
    const cranium = pub.cranium;
    if (!cranium) return '';
    const activeTeam = teamOf(pub, cranium.activeTeam);
    const actor = playerName(pub, cranium.actorId);
    const info = cranium.category ? CATEGORY_MAP[cranium.category] : null;
    if (cranium.phase === 'choose') {
        return `<main class="cranium-stage cranium-choose">
            <span class="party-eyebrow" style="--team:${esc(activeTeam?.color || '#b985ea')}">TOCCA A ${esc(activeTeam?.name?.toUpperCase() || '')}</span>
            <h1>Scegliete la categoria</h1>
            <p class="cranium-lead"><b>${esc(actor)}</b> sceglie sul telefono. La squadra può consigliare: ogni categoria vale <b>2 punti</b>.</p>
            <div class="cranium-categories">${CRANIUM_CATEGORIES.map(category => `
                <div class="cranium-cat" style="--cat:${esc(activeTeam?.color || '#b985ea')}">
                    <span class="cranium-cat-mark" aria-hidden="true">${esc(category.mark)}</span>
                    <b>${esc(category.name)}</b>
                    <small>${esc(category.description)}</small>
                    <span class="cranium-cat-meta">${esc(category.verb)} · ${category.seconds}s · ${category.points} punti</span>
                </div>`).join('')}
            </div>
        </main>`;
    }
    if (cranium.phase === 'play') {
        const card = cranium.card || {};
        let body = '';
        if (cranium.category === 'trivia') {
            body = `<div class="cranium-trivia">
                <h1>${esc(card.q || '')}</h1>
                <div class="cranium-trivia-options">${(card.options || []).map((option, index) => `<div class="quiz-option"><span class="quiz-option-letter">${'ABCD'[index]}</span><span class="quiz-option-text">${esc(option)}</span></div>`).join('')}</div>
                <p class="cranium-hint"><b>${esc(actor)}</b> risponde sul telefono. La squadra può suggerire.</p>
            </div>`;
        } else if (cranium.category === 'mimo') {
            body = `<div class="cranium-mimo">
                <span class="cranium-big-mark" aria-hidden="true">≈</span>
                <h1>MIMO!</h1>
                <p>La parola segreta è solo sul telefono di <b>${esc(actor)}</b>.</p>
                <p class="cranium-hint">La squadra indovina ad alta voce. Vietato parlare, scrivere o dire la parola.</p>
            </div>`;
        } else if (cranium.category === 'disegno') {
            body = `<div class="cranium-draw">
                <div class="cranium-draw-head"><h1>Disegna!</h1><p><b>${esc(actor)}</b> disegna col dito sul telefono. La squadra indovina ad alta voce.</p></div>
                <canvas id="host-draw-canvas" class="host-draw-canvas" aria-label="Disegno in corso di ${esc(actor)}"></canvas>
            </div>`;
        } else if (card.kind === 'anagram') {
            body = `<div class="cranium-anagram">
                <span class="cranium-hint-label">RIORDINA LE LETTERE</span>
                <div class="anagram-tiles">${String(card.scrambled || '').split('').map(letter => `<span>${esc(letter)}</span>`).join('')}</div>
                <p class="anagram-hint">«${esc(card.hint || '')}»</p>
                <p class="cranium-hint"><b>${esc(actor)}</b> dà le lettere alla squadra sul telefono. La squadra dice la parola.</p>
            </div>`;
        } else {
            body = `<div class="cranium-mimo">
                <span class="cranium-big-mark" aria-hidden="true">!</span>
                <h1>PAROLA VIETATA!</h1>
                <p>La parola e le parole vietate sono solo sul telefono di <b>${esc(actor)}</b>.</p>
                <p class="cranium-hint">${esc(actor)} la descrive senza usare quelle proibite. La squadra indovina ad alta voce.</p>
            </div>`;
        }
        return `<main class="cranium-stage cranium-play" data-category="${esc(cranium.category || '')}">
            <div class="cranium-play-head" style="--team:${esc(activeTeam?.color || '#b985ea')}">
                <span class="cranium-cat-badge"><span aria-hidden="true">${esc(info?.mark || '')}</span>${esc(info?.name || '')}</span>
                <span class="cranium-actor">In scena: <b>${esc(actor)}</b> · ${esc(activeTeam?.name || '')}</span>
                ${timerMarkup(cranium.deadline, cranium.duration * 1000, { label: 'Tempo della prova' })}
            </div>
            ${body}
        </main>`;
    }
    if (cranium.phase === 'turnResult') {
        const solved = cranium.solved;
        const reveal = cranium.reveal || {};
        const timeout = reveal.timeout;
        return `<main class="cranium-stage cranium-result">
            <span class="party-eyebrow" style="--team:${esc(activeTeam?.color || '#b985ea')}">${esc(activeTeam?.name || '')}</span>
            <h1 class="${solved ? 'is-win' : 'is-miss'}">${solved ? 'Indovinato!' : timeout ? 'Tempo scaduto' : 'Turno chiuso'}</h1>
            <p class="cranium-reveal-answer">${reveal.answerText ? `La risposta era <b>${esc(reveal.answerText)}</b>` : ''}</p>
            <p class="cranium-points">${solved ? `+${reveal.points || 2} punti per ${esc(activeTeam?.name || '')}` : 'Nessun punto, si cambia squadra.'}</p>
            ${cranium.category === 'trivia' && cranium.card?.options ? `<div class="cranium-trivia-options cranium-trivia-recap">${cranium.card.options.map((option, index) => `<div class="quiz-option${reveal.answerText === option ? ' is-correct' : ''}${reveal.chosen === index && reveal.answerText !== option ? ' is-wrong' : ''}"><span class="quiz-option-letter">${'ABCD'[index]}</span><span class="quiz-option-text">${esc(option)}</span></div>`).join('')}</div>` : ''}
            ${timerMarkup(cranium.revealUntil, 3800, { reveal: true, label: 'Prossimo turno' })}
        </main>`;
    }
    if (cranium.phase === 'done' || pub.stage === 'result') {
        const result = pub.result || {};
        const winners = result.winners || [];
        const title = winners.length === 1 ? `Vince ${teamName(winners[0])}!` : 'Parità!';
        return `<main class="result-stage">
            <span class="party-eyebrow">FINE DI QUATTRO ARTI</span>
            <h1>${esc(title)}</h1>
            <div class="cranium-final-teams">${(result.teams || cranium.teams).map(team => `
                <div class="cranium-final-team${winners.includes(team.id) ? ' is-winner' : ''}" style="--team:${esc(team.color)}">
                    <span>${esc(team.name)}</span><b>${team.score}</b>
                </div>`).join('')}
            </div>
            ${adminButtons(pub)}
        </main>`;
    }
    return '';
}

function adminButtons(pub) {
    return `<div class="result-actions">
        <button type="button" class="party-btn party-btn-primary" data-action="replay">Rigioca</button>
        <button type="button" class="party-btn party-btn-ghost" data-action="back-lobby">Torna alla lobby</button>
    </div>`;
}

function craniumHostMarkup(pub, { admin = true } = {}) {
    const cranium = pub.cranium;
    if (!cranium) return '';
    const final = cranium.phase === 'done' || pub.stage === 'result';
    return `<div class="host-screen host-cranium${final ? ' host-result' : ''}">
        <header class="host-top">
            ${brandMarkup({ compact: true })}
            <div class="quiz-progress"><span>QUATTRO ARTI</span><small>Due squadre · 4 categorie</small></div>
            <div class="host-top-right"><span class="room-pill">Stanza <b>${esc(pub.code)}</b></span></div>
        </header>
        ${final ? '' : craniumScoreboardMarkup(pub)}
        <div class="cranium-wrap">${craniumStageMarkup(pub).replace('</main>', `${admin ? `<div class="host-inline-actions"><button type="button" class="party-btn party-btn-ghost party-btn-small" data-action="back-lobby">Torna alla lobby</button></div>` : ''}</main>`)}</div>
    </div>`;
}

function hostViewMarkup(pub, { admin = true, localPlayerId = '' } = {}) {
    if (pub.stage === 'intro') return hostIntroMarkup(pub, { admin });
    if (pub.stage === 'lobby') return hostLobbyMarkup(pub, { admin, localPlayerId });
    if (pub.stage === 'game') {
        if (pub.game === 'quiz') return quizHostMarkup(pub, { admin });
        if (pub.game === 'cranium') return craniumHostMarkup(pub, { admin });
    }
    if (pub.stage === 'result') {
        if (pub.result?.game === 'cranium' || pub.game === 'cranium') {
            // Riusa lo stage finale di Quattro Arti.
            return craniumFinalMarkup(pub, { admin });
        }
        return quizResultMarkup(pub, { admin });
    }
    return '';
}

function craniumFinalMarkup(pub, { admin = true } = {}) {
    const result = pub.result || {};
    const winners = result.winners || [];
    const teams = result.teams || pub.cranium?.teams || [];
    const title = winners.length === 1 ? `Vince ${teamName(winners[0])}!` : winners.length > 1 ? 'Parità!' : 'Partita conclusa';
    const cranium = pub.cranium;
    return `<div class="host-screen host-result">
        <header class="host-top">${brandMarkup({ compact: true })}<div class="host-top-right"><span class="room-pill">Stanza <b>${esc(pub.code)}</b></span></div></header>
        <main class="result-stage">
            <span class="party-eyebrow">FINE DI QUATTRO ARTI</span>
            <h1>${esc(title)}</h1>
            <div class="cranium-final-teams">${teams.map(team => `
                <div class="cranium-final-team${winners.includes(team.id) ? ' is-winner' : ''}" style="--team:${esc(team.color)}">
                    <span>${esc(team.name)}</span><b>${team.score}</b>
                    <small>${(team.members || []).map(id => esc(playerName(pub, id))).join(' · ')}</small>
                </div>`).join('')}
            </div>
            ${admin ? adminButtons(pub) : ''}
        </main>
    </div>`;
}

// ------------------------------------------------------------ Controller phone

function controllerWaitingMarkup(pub, me) {
    const links = partyLinks(pub.code);
    return `<div class="phone-screen phone-waiting">
        <header class="phone-top">${brandMarkup({ compact: true })}<span class="room-pill">${esc(pub.code)}</span></header>
        ${me ? `
            <section class="phone-me" style="--chip:${esc(me.color)}">
                <span class="party-avatar party-avatar-big" aria-hidden="true">${esc(me.avatar)}</span>
                <div><small>SEI DENTRO COME</small><b>${esc(me.name)}</b></div>
            </section>
            <h1>${pub.stage === 'intro' ? 'Guarda la TV: l’host sta per aprire la lobby.' : 'Sei pronto! Aspetta che l’host avvii il gioco.'}</h1>
            <p class="phone-lead">Tieni questo telefono in mano: sarà il tuo controller. La TV mostra domande, punteggi e disegni.</p>
            <ul class="phone-player-list">${pub.players.map(player => `<li class="${player.id === me.id ? 'is-me' : ''}${player.online === false ? ' is-offline' : ''}" style="--chip:${esc(player.color)}"><span class="party-avatar" aria-hidden="true">${esc(player.avatar)}</span><span>${esc(player.name)}${player.id === me.id ? ' (tu)' : ''}</span><small>${player.online === false ? 'in attesa' : 'collegato'}</small></li>`).join('')}</ul>
            <p class="phone-hint">${pub.players.length < MIN_PLAYERS ? `Serve almeno un altro giocatore: condividi il codice <b>${esc(pub.code)}</b> o il link <code>${esc(links.player)}</code>` : `${pub.players.length} giocatori nella stanza. Il gioco parte quando l’host preme Avvia.`}</p>
            <button type="button" class="party-btn party-btn-ghost party-btn-wide" data-action="leave-room">Esci dalla stanza</button>
        ` : `<h1>Entra nella stanza ${esc(pub.code)}</h1><p class="phone-lead">Inserisci il tuo nome per entrare.</p>`}
    </div>`;
}

function quizControllerMarkup(pub, meId, local) {
    const quiz = pub.quiz;
    if (!quiz) return '';
    const me = playerById(pub, meId);
    const question = quiz.question;
    const kindId = question?.kind === 'song' ? 'song' : 'flag';
    const kindLabel = kindId === 'song' ? 'Canzone' : 'Bandiera';
    const chosen = local.quizChoice ?? quiz.answers?.[meId];
    const revealed = quiz.phase === 'reveal';
    if (revealed) {
        const correct = chosen !== undefined && chosen === question?.answerIndex;
        const gain = quiz.gains?.[meId] || 0;
        return `<div class="phone-screen phone-quiz">
            <header class="phone-top">${brandMarkup({ compact: true })}<span class="room-pill">${quiz.index + 1}/${quiz.total}</span></header>
            <section class="phone-result-banner${correct ? ' is-correct' : ' is-wrong'}">
                <span class="phone-result-mark" aria-hidden="true">${correct ? '✓' : '✕'}</span>
                <h1>${correct ? 'Giusto!' : chosen === undefined ? 'Tempo scaduto' : 'Sbagliato'}</h1>
                <p>La risposta era <b>${esc(question?.answerText || '')}</b></p>
                <div class="phone-gain">${correct ? `+${gain} punti` : '+0 punti'} <small>Totale: ${me?.score ?? 0}</small></div>
            </section>
            <p class="phone-hint">Guarda la TV: la prossima domanda arriva tra pochi secondi.</p>
        </div>`;
    }
    const options = (question?.options || []).map((option, index) => {
        const selected = chosen === index;
        return `<button type="button" class="phone-answer${selected ? ' is-selected' : ''}" data-action="quiz-answer" data-option="${index}" ${chosen !== undefined ? 'disabled' : ''}>
            <span class="quiz-option-letter">${'ABCD'[index]}</span><span>${esc(option)}</span>
        </button>`;
    }).join('');
    return `<div class="phone-screen phone-quiz">
        <header class="phone-top">${brandMarkup({ compact: true })}<span class="room-pill">${quiz.index + 1}/${quiz.total}</span></header>
        ${timerMarkup(quiz.deadline, quiz.totalSeconds * 1000, { label: 'Tempo di risposta' })}
        <div class="phone-question">
            <span class="phone-question-subject" aria-hidden="true">${esc(question?.subject || '?')}</span>
            <div class="phone-question-copy">
                <span class="phone-question-kind phone-question-kind-${kindId}">${kindId === 'song' ? '♫' : '⚑'} ${kindLabel}</span>
                <h1>${esc(question?.prompt || '')}</h1>
            </div>
        </div>
        ${chosen !== undefined && local.quizChoice !== undefined ? `<p class="phone-locked">Risposta inviata! Guarda la TV per il risultato.</p>` : ''}
        <div class="phone-answers">${options}</div>
        <p class="phone-hint">${me ? `Punteggio: <b>${me.score}</b>` : ''} · Più veloce rispondi, più punti prendi.</p>
    </div>`;
}

function phoneDrawCanvasMarkup() {
    return `<div class="phone-canvas-wrap"><canvas id="phone-draw-canvas" class="phone-draw-canvas" aria-label="Disegna qui col dito"></canvas></div>`;
}

function craniumControllerMarkup(pub, meId, local, secret) {
    const cranium = pub.cranium;
    if (!cranium) return '';
    const me = playerById(pub, meId);
    const myTeam = cranium.teams.find(team => team.members.includes(meId));
    const activeTeam = teamOf(pub, cranium.activeTeam);
    const actor = playerName(pub, cranium.actorId);
    const isActor = cranium.actorId === meId;
    const info = cranium.category ? CATEGORY_MAP[cranium.category] : null;
    if (cranium.phase === 'choose') {
        if (isActor) {
            return `<div class="phone-screen phone-cranium">
                <header class="phone-top">${brandMarkup({ compact: true })}<span class="room-pill">${Math.min(cranium.turn + 1, cranium.totalTurns)}/${cranium.totalTurns}</span></header>
                <span class="party-eyebrow">TOCCA A TE · ${esc(activeTeam?.name?.toUpperCase() || '')}</span>
                <h1 class="phone-title">Scegli la categoria</h1>
                <p class="phone-lead">Sei tu in scena per <b>${esc(activeTeam?.name || '')}</b>. Ogni prova riuscita vale 2 punti.</p>
                <div class="phone-categories">${CRANIUM_CATEGORIES.map(category => `
                    <button type="button" class="phone-category" data-action="cranium-category" data-category="${category.id}" ${local.pendingCategory ? 'disabled' : ''}>
                        <span class="phone-category-mark" aria-hidden="true">${esc(category.mark)}</span>
                        <span><b>${esc(category.name)}</b><small>${esc(category.description)}</small></span>
                        <span class="phone-category-meta">${category.seconds}s · ${category.points} pt</span>
                    </button>`).join('')}
                </div>
                ${local.pendingCategory ? `<p class="phone-locked">Categoria scelta: ${esc(CATEGORY_MAP[local.pendingCategory]?.name || '')}. Preparo la carta…</p>` : ''}
            </div>`;
        }
        return `<div class="phone-screen phone-cranium phone-wait">
            <header class="phone-top">${brandMarkup({ compact: true })}<span class="room-pill">${Math.min(cranium.turn + 1, cranium.totalTurns)}/${cranium.totalTurns}</span></header>
            <span class="party-eyebrow" style="--team:${esc(activeTeam?.color || '#b985ea')}">${esc(activeTeam?.name?.toUpperCase() || '')}</span>
            <h1 class="phone-title">${esc(actor)} sceglie la categoria</h1>
            <p class="phone-lead">${myTeam?.id === activeTeam?.id ? 'Sei nella squadra di turno: consiglia la categoria migliore. Poi guarda la TV.' : 'Guarda la TV: la squadra avversaria sta per scegliere la prova.'}</p>
            <div class="phone-team-mini">${cranium.teams.map(team => `<span class="${team.id === cranium.activeTeam ? 'is-active' : ''}" style="--team:${esc(team.color)}"><small>${esc(team.name)}</small><b>${team.score}</b></span>`).join('')}</div>
            <p class="phone-hint">${esc(actor)} ha il controllo sul suo telefono.</p>
        </div>`;
    }
    if (cranium.phase === 'play') {
        if (!isActor) {
            return `<div class="phone-screen phone-cranium phone-wait">
                <header class="phone-top">${brandMarkup({ compact: true })}<span class="room-pill">${Math.min(cranium.turn + 1, cranium.totalTurns)}/${cranium.totalTurns}</span></header>
                ${timerMarkup(cranium.deadline, cranium.duration * 1000, { label: 'Tempo della prova' })}
                <span class="party-eyebrow" style="--team:${esc(activeTeam?.color || '#b985ea')}">${esc(activeTeam?.name?.toUpperCase() || '')} · ${esc(info?.name?.toUpperCase() || '')}</span>
                <h1 class="phone-title">Guarda la TV!</h1>
                <p class="phone-lead"><b>${esc(actor)}</b> è in scena. ${myTeam?.id === activeTeam?.id ? 'Aiuta la tua squadra a indovinare ad alta voce.' : 'Tocca a loro: preparati per il prossimo turno.'}</p>
                <div class="phone-team-mini">${cranium.teams.map(team => `<span class="${team.id === cranium.activeTeam ? 'is-active' : ''}" style="--team:${esc(team.color)}"><small>${esc(team.name)}</small><b>${team.score}</b></span>`).join('')}</div>
                <p class="phone-hint">${info?.description || ''}</p>
            </div>`;
        }
        if (!secret) {
            return `<div class="phone-screen phone-cranium phone-wait">
                <header class="phone-top">${brandMarkup({ compact: true })}<span class="room-pill">${Math.min(cranium.turn + 1, cranium.totalTurns)}/${cranium.totalTurns}</span></header>
                <h1 class="phone-title">Preparo la carta…</h1><p class="phone-lead">Un istante: il contenuto segreto sta arrivando.</p>
            </div>`;
        }
        const actions = `<div class="phone-scene-actions">
            <button type="button" class="party-btn party-btn-primary" data-action="cranium-correct">Indovinato! +2</button>
            <button type="button" class="party-btn party-btn-ghost" data-action="cranium-skip">Salta</button>
        </div>`;
        let body = '';
        if (secret.kind === 'trivia') {
            const chosen = local.triviaChoice;
            body = `<div class="phone-question"><h1>${esc(cranium.card?.q || '')}</h1></div>
                <div class="phone-answers">${(cranium.card?.options || []).map((option, index) => `<button type="button" class="phone-answer${chosen === index ? ' is-selected' : ''}" data-action="cranium-trivia" data-option="${index}" ${chosen !== undefined ? 'disabled' : ''}><span class="quiz-option-letter">${'ABCD'[index]}</span><span>${esc(option)}</span></button>`).join('')}</div>`;
        } else if (secret.kind === 'mimo') {
            body = `<div class="phone-scene-card">
                <span class="phone-scene-label">Fai indovinare alla tua squadra</span>
                <div class="phone-secret-word">${esc(secret.word)}</div>
                <p class="phone-scene-rule">Solo gesti ed espressioni: niente parole, suoni o oggetti.</p>
            </div>${actions}`;
        } else if (secret.kind === 'disegno') {
            body = `<div class="phone-scene-card phone-scene-draw">
                <span class="phone-scene-label">Disegna col dito: la TV mostra il tuo tratto</span>
                <div class="phone-secret-word">${esc(secret.word)}</div>
                ${phoneDrawCanvasMarkup()}
                <p class="phone-scene-rule">Vietato scrivere lettere o numeri.</p>
            </div>${actions}`;
        } else if (secret.kind === 'anagram') {
            body = `<div class="phone-scene-card">
                <span class="phone-scene-label">Anagramma · ${esc(cranium.card?.hint || '')}</span>
                <div class="anagram-tiles phone-anagram-tiles">${String(cranium.card?.scrambled || '').split('').map(letter => `<span>${esc(letter)}</span>`).join('')}</div>
                ${local.peek ? `<div class="phone-secret-word phone-peek">${esc(secret.answer)}</div>` : ''}
                <button type="button" class="party-btn party-btn-small" data-action="peek-answer">${local.peek ? 'Nascondi soluzione' : 'Mostra soluzione'}</button>
                <p class="phone-scene-rule">La squadra dice la parola ad alta voce: tocca «Indovinato» quando la azzecca.</p>
            </div>${actions}`;
        } else {
            body = `<div class="phone-scene-card">
                <span class="phone-scene-label">Parola vietata</span>
                <div class="phone-secret-word">${esc(secret.word)}</div>
                <div class="taboo-banned"><span>VIETATO DIRE</span>${(secret.banned || []).map(word => `<b>${esc(word)}</b>`).join('')}</div>
                <p class="phone-scene-rule">Descrivi la parola senza usare quelle proibite.</p>
            </div>${actions}`;
        }
        return `<div class="phone-screen phone-cranium phone-scene">
            <header class="phone-top">${brandMarkup({ compact: true })}<span class="room-pill">${Math.min(cranium.turn + 1, cranium.totalTurns)}/${cranium.totalTurns}</span></header>
            <div class="phone-scene-head" style="--team:${esc(activeTeam?.color || '#b985ea')}"><span class="cranium-cat-badge"><span aria-hidden="true">${esc(info?.mark || '')}</span>${esc(info?.name || '')}</span><span>${esc(me?.name || '')} · ${esc(activeTeam?.name || '')}</span></div>
            ${timerMarkup(cranium.deadline, cranium.duration * 1000, { label: 'Tempo della prova' })}
            ${body}
        </div>`;
    }
    if (cranium.phase === 'turnResult') {
        const reveal = cranium.reveal || {};
        return `<div class="phone-screen phone-cranium phone-result">
            <header class="phone-top">${brandMarkup({ compact: true })}<span class="room-pill">${Math.min(cranium.turn + 1, cranium.totalTurns)}/${cranium.totalTurns}</span></header>
            <section class="phone-result-banner${cranium.solved ? ' is-correct' : ' is-wrong'}">
                <h1>${cranium.solved ? 'Indovinato!' : reveal.timeout ? 'Tempo scaduto' : 'Turno chiuso'}</h1>
                <p>${reveal.answerText ? `Risposta: <b>${esc(reveal.answerText)}</b>` : ''}</p>
                <div class="phone-gain">${cranium.solved ? `+${reveal.points || 2} punti` : '+0 punti'}</div>
            </section>
            <p class="phone-hint">Prossimo turno in arrivo…</p>
        </div>`;
    }
    return `<div class="phone-screen phone-cranium phone-result">
        <header class="phone-top">${brandMarkup({ compact: true })}<span class="room-pill">Fine</span></header>
        <h1 class="phone-title">Partita conclusa</h1>
        <p class="phone-lead">Guarda la TV per il podio. Si rigioca dalla stanza.</p>
        <button type="button" class="party-btn party-btn-ghost party-btn-wide" data-action="leave-room">Esci dalla stanza</button>
    </div>`;
}

function phoneResultMarkup(pub, meId) {
    const ranking = quizRanking({ players: pub.players });
    const me = playerById(pub, meId);
    const position = ranking.findIndex(player => player.id === meId) + 1;
    return `<div class="phone-screen phone-result">
        <header class="phone-top">${brandMarkup({ compact: true })}<span class="room-pill">Fine</span></header>
        <span class="party-eyebrow">FINE DEL QUIZ</span>
        <h1 class="phone-title">${position === 1 ? 'Hai vinto!' : `${position}° posto`}</h1>
        <p class="phone-lead">${esc(me?.name || '')}: <b>${me?.score ?? 0} punti</b>. Il podio completo è sulla TV.</p>
        <ol class="phone-ranking">${ranking.map((player, index) => `<li class="${player.id === meId ? 'is-me' : ''}" style="--chip:${esc(player.color)}"><span>${index + 1}</span><span class="party-avatar" aria-hidden="true">${esc(player.avatar)}</span><span>${esc(player.name)}</span><b>${player.score}</b></li>`).join('')}</ol>
        <button type="button" class="party-btn party-btn-ghost party-btn-wide" data-action="leave-room">Esci dalla stanza</button>
    </div>`;
}

function controllerMarkup(pub, meId, local, secret) {
    if (!pub || pub.stage === 'intro' || pub.stage === 'lobby') return controllerWaitingMarkup(pub, playerById(pub, meId));
    if (pub.stage === 'result') {
        return pub.game === 'quiz' ? phoneResultMarkup(pub, meId) : craniumControllerMarkup(pub, meId, local, secret);
    }
    if (pub.game === 'quiz') return quizControllerMarkup(pub, meId, local);
    if (pub.game === 'cranium') return craniumControllerMarkup(pub, meId, local, secret);
    return controllerWaitingMarkup(pub, playerById(pub, meId));
}

// --------------------------------------------------------------- Mount helpers

function paintStrokes(canvas, strokes) {
    if (!canvas) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const cssWidth = canvas.clientWidth || 1;
    const cssHeight = canvas.clientHeight || 1;
    ctx.clearRect(0, 0, cssWidth, cssHeight);
    ctx.fillStyle = '#faf4e8';
    ctx.fillRect(0, 0, cssWidth, cssHeight);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(4, Math.min(cssWidth, cssHeight) * 0.014);
    ctx.strokeStyle = '#2b1d3a';
    ctx.fillStyle = '#2b1d3a';
    (strokes || []).forEach(stroke => {
        if (!stroke?.length) return;
        if (stroke.length === 1) {
            const [x, y] = stroke[0];
            ctx.beginPath();
            ctx.arc(x * cssWidth, y * cssHeight, ctx.lineWidth / 2, 0, Math.PI * 2);
            ctx.fill();
            return;
        }
        ctx.beginPath();
        stroke.forEach(([x, y], index) => {
            if (index === 0) ctx.moveTo(x * cssWidth, y * cssHeight);
            else ctx.lineTo(x * cssWidth, y * cssHeight);
        });
        ctx.stroke();
    });
    canvas._paintedStrokes = strokes;
}

function appendLiveStroke(canvas, points, newStroke) {
    if (!canvas) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const cssWidth = canvas.clientWidth || 1;
    const cssHeight = canvas.clientHeight || 1;
    if (canvas.width !== Math.round(cssWidth * ratio) || canvas.height !== Math.round(cssHeight * ratio)) {
        canvas.width = Math.round(cssWidth * ratio);
        canvas.height = Math.round(cssHeight * ratio);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (newStroke) {
        ctx.fillStyle = '#faf4e8';
        // Non cancelliamo: il colore della carta è già sotto; solo se il canvas era vuoto.
        if (!canvas._hasInk) { ctx.fillRect(0, 0, cssWidth, cssHeight); canvas._hasInk = true; }
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(4, Math.min(cssWidth, cssHeight) * 0.014);
    ctx.strokeStyle = '#2b1d3a';
    ctx.fillStyle = '#2b1d3a';
    const mapped = points.map(([x, y]) => [x * cssWidth, y * cssHeight]);
    if (newStroke || !canvas._liveLast) {
        if (mapped.length === 1) {
            ctx.beginPath(); ctx.arc(mapped[0][0], mapped[0][1], ctx.lineWidth / 2, 0, Math.PI * 2); ctx.fill();
        } else {
            ctx.beginPath(); ctx.moveTo(mapped[0][0], mapped[0][1]);
            mapped.slice(1).forEach(([x, y]) => ctx.lineTo(x, y));
            ctx.stroke();
        }
    } else {
        ctx.beginPath();
        ctx.moveTo(canvas._liveLast[0], canvas._liveLast[1]);
        mapped.forEach(([x, y]) => ctx.lineTo(x, y));
        ctx.stroke();
    }
    canvas._liveLast = mapped[mapped.length - 1];
    canvas._hasInk = true;
}

function parseRoute() {
    const params = new URLSearchParams(location.search);
    return {
        host: normalizeCode(params.get('host') || ''),
        tv: normalizeCode(params.get('tv') || ''),
        room: normalizeCode(params.get('room') || ''),
        game: params.get('game') === 'cranium' ? 'cranium' : params.get('game') === 'quiz' ? 'quiz' : ''
    };
}

function setPartyMode(active) {
    document.documentElement.classList.toggle('party-mode', active);
    document.body.classList.toggle('party-mode-body', active);
}

export function showParty(container, options = {}) {
    if (!container) return;
    window.__communityCleanup?.();
    try { updateSidebarContext('rpg'); } catch { /* sidebar opzionale */ }
    setPartyMode(true);
    document.documentElement.style.overflow = '';
    document.body.style.overflow = '';
    window.scrollTo(0, 0);

    const route = parseRoute();
    if (!route.game && (options.game === 'quiz' || options.game === 'cranium')) route.game = options.game;
    let cleanup = () => {};
    let disposed = false;
    window.__partyCleanup = () => { disposed = true; cleanup(); setPartyMode(false); };

    if (route.tv) { cleanup = mountTv(container, route.tv); return; }
    if (route.host) {
        const restored = restoreHostSession(route.host);
        if (restored) { cleanup = mountHost(container, restored.state, restored.localPlayerId, { fromRestore: true }); return; }
    }
    if (route.room) { cleanup = mountPlayer(container, route.room); return; }
    cleanup = mountLanding(container, route.game, next => { cleanup = next; });
}

function restoreHostSession(code) {
    const raw = safeGet(localStorage, HOST_KEY(code));
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw);
        if (!parsed?.state || parsed.state.code !== code) return null;
        const state = parsed.state;
        // Uno stato ripristinato non deve ripartire con timer già scaduti in modo anomalo:
        // il tick dell'host li gestisce come scaduti e passa alla schermata successiva.
        if (!state.players) state.players = [];
        return { state, localPlayerId: parsed.localPlayerId || '' };
    } catch { return null; }
}

function saveHostSession(state, localPlayerId) {
    if (!state?.code) return;
    safeSet(localStorage, HOST_KEY(state.code), JSON.stringify({ state, localPlayerId: localPlayerId || '' }));
}

// -------------------------------------------------------------------- Landing

function mountLanding(container, preferredGame = '', onReplace = () => {}) {
    let destroyed = false;
    container.scrollTop = 0;
    const render = () => {
        if (destroyed) return;
        container.scrollTop = 0;
        const savedName = rememberName();
        const game = preferredGame || 'quiz';
        container.innerHTML = `<div class="party-app party-landing">
            <div class="party-bg" aria-hidden="true"></div>
            <header class="landing-top">
                ${brandMarkup()}
                <button type="button" class="party-btn party-btn-ghost" data-action="back-rpg">← Giochi di ruolo</button>
            </header>
            <main class="landing-main">
                <section class="landing-hero">
                    <span class="party-eyebrow">NUOVA CATEGORIA · DA FARE IN GRUPPO</span>
                    <h1>IL PARTY GAME<br><em>DA TAVERNA</em></h1>
                    <p class="landing-lead">La TV mostra il gioco, i telefoni diventano controller. Un codice stanza, un nome e si parte: <b>nessun account, nessun login</b>.</p>
                    <div class="landing-games">
                        <article class="landing-game"><span class="landing-game-mark" aria-hidden="true">♫</span><div><b>Guess Quiz</b><p>${FLAGS.length} bandiere e ${SONGS.length} canzoni: 10 domande a rotazione, 4 opzioni, punti e classifica finale.</p></div></article>
                        <article class="landing-game"><span class="landing-game-mark" aria-hidden="true">✎</span><div><b>Quattro Arti</b><p>Sfida a squadre stile Cranium: cultura, mimo, disegno col dito in diretta sulla TV, anagramma o parola vietata.</p></div></article>
                    </div>
                </section>
                <section class="landing-actions">
                    <div class="landing-card landing-card-host">
                        <span class="party-eyebrow">PER CHI HA LA TV</span>
                        <h2>Crea una stanza</h2>
                        <p>Aprila direttamente sulla TV o sul Chromecast del salotto. In alternativa creala dal telefono e mostra la stanza sulla TV con il link dedicato.</p>
                        <button type="button" class="party-btn party-btn-primary party-btn-wide" data-action="create-host">Crea stanza${game === 'cranium' ? ' · Quattro Arti' : ' · Guess Quiz'} <span aria-hidden="true">→</span></button>
                        <small>Potrai scegliere o cambiare gioco nella lobby.</small>
                    </div>
                    <div class="landing-card landing-card-join">
                        <span class="party-eyebrow">PER CHI HA IL TELEFONO</span>
                        <h2>Entra con il codice</h2>
                        <form id="party-join-form" class="landing-form" novalidate>
                            <label for="join-code">Codice stanza (4 lettere)</label>
                            <input id="join-code" name="code" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="4" placeholder="ABCD">
                            <label for="join-name">Il tuo nome</label>
                            <input id="join-name" name="name" autocomplete="nickname" maxlength="16" placeholder="Es. Giulia" value="${esc(savedName)}">
                            <p class="landing-error" id="join-error" role="alert"></p>
                            <button type="submit" class="party-btn party-btn-primary party-btn-wide">Entra nella stanza</button>
                        </form>
                        <small>Niente password, niente email: solo il nome che vedranno gli amici in TV.</small>
                    </div>
                </section>
            </main>
            <footer class="landing-foot"><span>La Taverna · giochi, storie, compagnia</span><span>Serve solo il browser: funziona su telefoni in 4G e sulla rete di casa.</span>
                <nav class="party-legal-links landing-legal" aria-label="Informazioni legali">
                    <a href="/privacy">Privacy</a><span aria-hidden="true">·</span>
                    <a href="/termini">Termini</a><span aria-hidden="true">·</span>
                    <a href="/cookie">Cookie e terzi</a>
                </nav>
            </footer>
        </div>`;

        container.querySelector('[data-action="back-rpg"]').onclick = () => navigateTo('rpg', container);
        container.querySelector('[data-action="create-host"]').onclick = () => {
            const code = generateRoomCode();
            const state = createState(code);
            state.selectedGame = game;
            state.stage = 'intro';
            const nextCleanup = mountHost(container, state, '', { fromRestore: false });
            onReplace(nextCleanup);
        };
        const form = container.querySelector('#party-join-form');
        form.onsubmit = event => {
            event.preventDefault();
            const code = normalizeCode(container.querySelector('#join-code').value);
            const name = sanitizeName(container.querySelector('#join-name').value, '');
            const error = container.querySelector('#join-error');
            if (code.length !== 4) { error.textContent = 'Il codice stanza ha 4 lettere, per esempio ABCD.'; return; }
            if (!name) { error.textContent = 'Scrivi il tuo nome per entrare.'; return; }
            saveName(name);
            const nextCleanup = mountPlayer(container, code, { name });
            onReplace(nextCleanup);
        };
    };
    render();
    return () => { destroyed = true; };
}

// ----------------------------------------------------------------------- Host

function mountHost(container, state, initialLocalPlayerId = '', { fromRestore = false } = {}) {
    let localPlayerId = initialLocalPlayerId || '';
    let destroyed = false;
    let lastSig = '';
    let lastPublic = null;
    let clockOffset = 0;
    let clientRef = null;
    const root = document.createElement('div');
    root.className = 'party-app party-host-app';
    container.innerHTML = '';
    container.appendChild(root);
    container.scrollTop = 0;

    const links = partyLinks(state.code);
    if (!fromRestore) history.replaceState({ tavernaDestination: 'party' }, '', `/party?host=${state.code}`);

    const host = connectPartyHost({
        code: state.code,
        state,
        localPlayerId: () => localPlayerId,
        onState: pub => { if (!destroyed) { lastPublic = pub; paintHost(pub); saveHostSession(state, localPlayerId); } },
        onStroke: (points, newStroke) => {
            if (destroyed) return;
            const canvas = root.querySelector('#host-draw-canvas');
            if (canvas) appendLiveStroke(canvas, points, newStroke);
        },
        onStatus: (status, message) => {
            if (destroyed) return;
            const badge = root.querySelector('#host-connection');
            if (badge) badge.textContent = status === 'ready' ? 'Collegato' : message || '';
        }
    });

    const currentPublic = () => {
        const pub = publicState(state, Date.now());
        const online = new Set();
        // L'host conosce già lo stato; il wrapper aggiorna online nei broadcast.
        // Per il render locale usiamo l'ultimo stato pubblicato se presente.
        if (lastPublic) {
            lastPublic.players.forEach(player => { if (player.online !== false) online.add(player.id); });
        }
        pub.players.forEach(player => { player.online = lastPublic ? online.has(player.id) : true; });
        return pub;
    };

    const renderNow = () => {
        if (destroyed) return;
        state.seq = (state.seq || 0) + 1;
        saveHostSession(state, localPlayerId);
        paintHost(currentPublic(), true);
        host.broadcast();
    };

    const paintHost = (pub, force = false) => {
        if (destroyed) return;
        clockOffset = 0;
        lastPublic = pub;
        const sig = hostSignature(pub, localPlayerId);
        if (!force && sig === lastSig) return;
        lastSig = sig;
        const keepLocalHidden = root.querySelector('#host-local-controller')?.hidden ?? true;
        root.innerHTML = `<div class="party-bg" aria-hidden="true"></div>
            <div id="host-connection" class="party-conn" aria-live="polite"></div>
            <div class="host-view">${hostViewMarkup(pub, { admin: true, localPlayerId })}</div>
            ${localPlayerId ? `<button type="button" id="host-local-open" class="party-btn party-btn-small host-local-open" data-action="toggle-local" ${keepLocalHidden ? '' : 'hidden'}>Il mio controller</button>` : ''}
            ${localPlayerId ? `<aside id="host-local-controller" class="host-local-controller" ${keepLocalHidden ? 'hidden' : ''} aria-label="Il tuo controller">
                <div class="host-local-head"><b>Il tuo controller</b><button type="button" class="party-btn party-btn-small party-btn-ghost" data-action="toggle-local">Chiudi</button></div>
                <div id="host-local-body" class="host-local-body"></div>
            </aside>` : ''}`;
        if (state.cranium?.category === 'disegno' && state.cranium?.phase === 'play') {
            const canvas = root.querySelector('#host-draw-canvas');
            if (canvas) requestAnimationFrame(() => paintStrokes(canvas, pub.cranium?.strokes || []));
        }
        renderLocalController();
        tickClocks();
        attachDrawResize();
    };

    const localState = { quizChoice: undefined, triviaChoice: undefined, pendingCategory: '', pendingMark: false, peek: false, lastKey: '' };
    let localSecret = null;

    const renderLocalController = () => {
        const panel = root.querySelector('#host-local-body');
        if (!panel || !localPlayerId || !lastPublic) return;
        if (localPlayerId && state.cranium) {
            const cranium = state.cranium;
            const key = `${cranium.turn}|${cranium.phase}|${cranium.category}`;
            if (localState.lastKey !== key) {
                localState.lastKey = key;
                localState.quizChoice = undefined;
                localState.triviaChoice = undefined;
                localState.pendingCategory = '';
                localState.pendingMark = false;
                localState.peek = false;
            }
            if (cranium.phase === 'play' && cranium.actorId === localPlayerId) localSecret = cranium.secret ? { ...cranium.secret } : null;
            else localSecret = null;
        }
        if (state.quiz) {
            const key = `${state.quiz.index}|${state.quiz.phase}`;
            if (localState.lastKey !== key) {
                localState.lastKey = key;
                localState.quizChoice = undefined;
            }
        }
        panel.innerHTML = controllerMarkup(lastPublic, localPlayerId, localState, localSecret);
        if (controllerMarkupNeedsDraw(lastPublic, localPlayerId)) setupPhoneCanvas(panel, localPlayerId);
    };

    const applyLocalAction = action => {
        const now = Date.now();
        const id = localPlayerId;
        let changed = false;
        if (action.kind === 'quiz-answer') {
            localState.quizChoice = Number(action.option);
            changed = quizAnswer(state, id, action.option, now);
        } else if (action.kind === 'cranium-category') {
            localState.pendingCategory = action.category;
            changed = chooseCraniumCategory(state, id, action.category, now);
        } else if (action.kind === 'cranium-trivia') {
            localState.triviaChoice = Number(action.option);
            changed = craniumTriviaAnswer(state, id, action.option, now);
        } else if (action.kind === 'cranium-correct') {
            changed = craniumMark(state, id, true, now);
        } else if (action.kind === 'cranium-skip') {
            changed = craniumMark(state, id, false, now);
        }
        if (changed) renderNow();
        else renderLocalController();
    };

    const localStroke = (points, newStroke) => {
        if (!localPlayerId) return;
        if (craniumStroke(state, localPlayerId, points, newStroke)) {
            const canvas = root.querySelector('#host-draw-canvas');
            if (canvas) appendLiveStroke(canvas, points, newStroke);
            host.sendStroke(points, newStroke);
            saveHostSession(state, localPlayerId);
        }
    };

    const setupPhoneCanvas = (scope, myId) => {
        const canvas = scope.querySelector('#phone-draw-canvas');
        if (!canvas) return;
        const ratio = Math.min(2, window.devicePixelRatio || 1);
        const resize = () => {
            const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
            const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            if (!ctx) return;
            ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
            ctx.fillStyle = '#faf4e8';
            ctx.fillRect(0, 0, canvas.clientWidth, canvas.clientHeight);
            ctx.lineCap = 'round'; ctx.lineJoin = 'round';
            ctx.lineWidth = 7; ctx.strokeStyle = '#2b1d3a';
        };
        resize();
        const send = myId === localPlayerId
            ? (points, newStroke) => localStroke(points, newStroke)
            : (points, newStroke) => clientRef?.sendStroke?.(points, newStroke);
        let drawing = false;
        let last = null;
        let batch = [];
        let newStroke = true;
        let flushTimer = null;
        const flush = () => {
            if (!batch.length) return;
            send(batch, newStroke);
            batch = [];
            newStroke = false;
        };
        const point = event => {
            const rect = canvas.getBoundingClientRect();
            const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
            const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
            return [Number(x.toFixed(4)), Number(y.toFixed(4))];
        };
        const ctx = () => canvas.getContext('2d');
        const drawLocal = (from, to) => {
            const c = ctx();
            if (!c) return;
            c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = 7; c.strokeStyle = '#2b1d3a'; c.fillStyle = '#2b1d3a';
            if (from[0] === to[0] && from[1] === to[1]) {
                c.beginPath(); c.arc(to[0] * canvas.clientWidth, to[1] * canvas.clientHeight, 3.5, 0, Math.PI * 2); c.fill();
            } else {
                c.beginPath(); c.moveTo(from[0] * canvas.clientWidth, from[1] * canvas.clientHeight);
                c.lineTo(to[0] * canvas.clientWidth, to[1] * canvas.clientHeight); c.stroke();
            }
        };
        canvas.addEventListener('pointerdown', event => {
            event.preventDefault();
            try { canvas.setPointerCapture(event.pointerId); } catch { /* ok */ }
            drawing = true;
            last = point(event);
            newStroke = true;
            batch = [last];
            drawLocal(last, last);
            flush();
        });
        canvas.addEventListener('pointermove', event => {
            if (!drawing) return;
            event.preventDefault();
            const next = point(event);
            drawLocal(last, next);
            last = next;
            batch.push(next);
            if (!flushTimer) flushTimer = setTimeout(() => { flushTimer = null; flush(); }, 70);
        });
        const finish = event => {
            if (!drawing) return;
            drawing = false;
            try { canvas.releasePointerCapture(event.pointerId); } catch { /* ok */ }
            flush();
        };
        canvas.addEventListener('pointerup', finish);
        canvas.addEventListener('pointercancel', finish);
    };

    const attachDrawResize = () => {
        const canvas = root.querySelector('#host-draw-canvas');
        if (!canvas) return;
        const repaint = () => {
            const strokes = lastPublic?.cranium?.strokes || [];
            if (strokes.length) paintStrokes(canvas, strokes);
        };
        canvas._resizeHandler = repaint;
    };

    const tickClocks = () => {
        if (destroyed || !lastPublic) return;
        const now = Date.now() + clockOffset;
        root.querySelectorAll('[data-timer]').forEach(el => {
            const deadline = Number(el.dataset.deadline) || 0;
            const duration = Number(el.dataset.duration) || 1;
            const remaining = deadline - now;
            const fraction = Math.max(0, Math.min(1, remaining / duration));
            el.style.setProperty('--p', fraction.toFixed(3));
            const text = el.querySelector('[data-timer-text]');
            if (text) text.textContent = String(Math.max(0, Math.ceil(remaining / 1000)));
            el.classList.toggle('is-low', fraction < 0.25);
        });
    };

    const onClick = event => {
        const button = event.target.closest('[data-action]');
        if (!button || button.disabled) return;
        const action = button.dataset.action;
        const insideLocal = Boolean(button.closest('#host-local-controller'));
        if (insideLocal) {
            if (action === 'quiz-answer') { applyLocalAction({ kind: 'quiz-answer', option: Number(button.dataset.option) }); return; }
            if (action === 'cranium-category') { applyLocalAction({ kind: 'cranium-category', category: button.dataset.category }); return; }
            if (action === 'cranium-trivia') { applyLocalAction({ kind: 'cranium-trivia', option: Number(button.dataset.option) }); return; }
            if (action === 'cranium-correct') { applyLocalAction({ kind: 'cranium-correct' }); return; }
            if (action === 'cranium-skip') { applyLocalAction({ kind: 'cranium-skip' }); return; }
            if (action === 'peek-answer') { localState.peek = !localState.peek; renderLocalController(); return; }
            if (action === 'toggle-local') { toggleLocal(); return; }
            if (action === 'leave-room') { exitToRpg(); return; }
        }
        switch (action) {
            case 'exit-to-rpg': exitToRpg(); break;
            case 'to-lobby': state.stage = 'lobby'; renderNow(); break;
            case 'to-intro': state.stage = 'intro'; renderNow(); break;
            case 'pick-game': state.selectedGame = button.dataset.game === 'cranium' ? 'cranium' : 'quiz'; renderNow(); break;
            case 'pick-deck': state.deckId = QUIZ_DECKS[button.dataset.deck] ? button.dataset.deck : 'flags'; renderNow(); break;
            case 'start-game':
                if (state.players.length < MIN_PLAYERS) break;
                if (state.selectedGame === 'cranium') startCranium(state, Date.now());
                else startQuiz(state, state.deckId, Date.now());
                renderNow();
                break;
            case 'back-lobby':
                state.stage = 'lobby'; state.game = null; state.quiz = null; state.cranium = null; state.seq = state.seq || 0;
                localState.lastKey = '';
                localSecret = null;
                renderNow();
                break;
            case 'replay':
                if (state.game === 'quiz') startQuiz(state, state.deckId, Date.now());
                else if (state.game === 'cranium') startCranium(state, Date.now());
                localState.lastKey = '';
                renderNow();
                break;
            case 'toggle-local': toggleLocal(); break;
            case 'copy-player':
            case 'copy-tv': copyLink(button.dataset.link, button); break;
            default:
        }
    };

    const toggleLocal = () => {
        const panel = root.querySelector('#host-local-controller');
        if (!panel) return;
        panel.hidden = !panel.hidden;
        const openButton = root.querySelector('#host-local-open');
        if (openButton) openButton.hidden = !panel.hidden;
        if (!panel.hidden) renderLocalController();
    };

    const copyLink = async (link, button) => {
        try { await navigator.clipboard.writeText(link); button.textContent = 'Copiato!'; }
        catch { button.textContent = link; }
        setTimeout(() => { if (button.isConnected) button.textContent = button.dataset.action === 'copy-tv' ? 'Copia link TV' : 'Copia link'; }, 1600);
    };

    const exitToRpg = () => {
        if (state?.code) safeRemove(localStorage, HOST_KEY(state.code));
        destroy();
        navigateTo('rpg', container);
    };

    const onSubmit = event => {
        const form = event.target.closest('[data-action="host-join"]');
        if (!form) return;
        event.preventDefault();
        if (localPlayerId) return;
        const input = form.querySelector('input[name="name"]');
        const name = sanitizeName(input?.value || 'Host', 'Host');
        const id = `host-${crypto.randomUUID?.() || Date.now()}`;
        const player = addPlayer(state, { id, name });
        if (!player) return;
        localPlayerId = id;
        saveHostSession(state, localPlayerId);
        lastSig = '';
        renderNow();
    };

    root.addEventListener('click', onClick);
    root.addEventListener('submit', onSubmit);
    const onResize = () => {
        const canvas = root.querySelector('#host-draw-canvas');
        if (canvas && (lastPublic?.cranium?.strokes || []).length) paintStrokes(canvas, lastPublic.cranium.strokes);
    };
    window.addEventListener('resize', onResize);

    // Tick autorevole: timer del quiz, fine turno, passaggio automatico.
    const tickTimer = setInterval(() => {
        if (destroyed) return;
        if (tick(state, Date.now())) renderNow();
        else if (state.stage === 'game') tickClocks();
    }, 200);

    // Heartbeat: stato completo ogni secondo (aggiorna anche presence e orologio TV).
    const heartbeat = setInterval(() => {
        if (destroyed) return;
        saveHostSession(state, localPlayerId);
        host.broadcast();
    }, 1000);

    const destroy = () => {
        if (destroyed) return;
        destroyed = true;
        clearInterval(tickTimer);
        clearInterval(heartbeat);
        window.removeEventListener('resize', onResize);
        try { host.close(); } catch { /* già chiuso */ }
    };

    // Primo disegno: lo stato pubblico locale (senza online ancora noto) va bene.
    saveHostSession(state, localPlayerId);
    paintHost(currentPublic(), true);
    host.broadcast();

    return destroy;
}

function hostSignature(pub, localPlayerId = '') {
    return JSON.stringify({
        stage: pub.stage,
        game: pub.game,
        selectedGame: pub.selectedGame,
        deckId: pub.deckId,
        players: pub.players.map(player => [player.id, player.name, player.score, player.online !== false]),
        quiz: pub.quiz ? { ...pub.quiz, deadline: 0, revealUntil: 0 } : null,
        cranium: pub.cranium ? {
            ...pub.cranium,
            deadline: 0,
            revealUntil: 0,
            strokes: [],
            teams: pub.cranium.teams
        } : null,
        result: pub.result,
        localPlayerId
    });
}

function controllerMarkupNeedsDraw(pub, meId) {
    const cranium = pub.cranium;
    return Boolean(cranium && cranium.phase === 'play' && cranium.actorId === meId && cranium.category === 'disegno');
}

// --------------------------------------------------------------- Player phone

function mountPlayer(container, code, { name: presetName = '' } = {}) {
    let destroyed = false;
    let client = null;
    let lastPub = null;
    let secret = null;
    let clockOffset = 0;
    let lastSig = '';
    let lastKey = '';
    let playerId = '';
    let playerName = '';
    const local = { quizChoice: undefined, triviaChoice: undefined, pendingCategory: '', pendingMark: false, peek: false };
    const root = document.createElement('div');
    root.className = 'party-app party-phone-app';
    container.innerHTML = '';
    container.appendChild(root);
    container.scrollTop = 0;

    const links = partyLinks(code);
    const savedName = presetName || rememberName();
    let savedId = safeGet(sessionStorage, PLAYER_KEY(code)) || '';

    const renderJoin = (message = '') => {
        if (destroyed) return;
        root.innerHTML = `<div class="party-bg" aria-hidden="true"></div>
            <div class="phone-screen phone-join">
                <header class="phone-top">${brandMarkup({ compact: true })}<span class="room-pill">Stanza <b>${esc(code)}</b></span></header>
                <span class="party-eyebrow">ENTRA NEL PARTY GAME</span>
                <h1 class="phone-title">Un nome e sei dentro</h1>
                <p class="phone-lead">Nessun account, nessuna password. Il tuo telefono diventa il controller; il gioco lo vedi sulla TV.</p>
                <form id="phone-join-form" class="phone-form" novalidate>
                    <label for="phone-code">Codice stanza</label>
                    <input id="phone-code" name="code" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(code)}">
                    <label for="phone-name">Il tuo nome</label>
                    <input id="phone-name" name="name" maxlength="16" autocomplete="nickname" placeholder="Es. Giulia" value="${esc(savedName)}">
                    <p class="landing-error" id="phone-error" role="alert">${esc(message)}</p>
                    <button type="submit" class="party-btn party-btn-primary party-btn-wide">Entra nella stanza</button>
                </form>
                <p class="phone-hint">Il codice e il link sono sulla TV: <code>${esc(links.player)}</code></p>
                <button type="button" class="party-btn party-btn-ghost party-btn-wide" data-action="back-rpg">← Torna ai giochi di ruolo</button>
                <nav class="party-legal-links phone-legal" aria-label="Informazioni legali">
                    <a href="/privacy">Privacy</a><span aria-hidden="true">·</span>
                    <a href="/termini">Termini</a><span aria-hidden="true">·</span>
                    <a href="/cookie">Cookie e terzi</a>
                </nav>
            </div>`;
        root.querySelector('[data-action="back-rpg"]').onclick = () => { destroy(); navigateTo('rpg', container); };
        root.querySelector('#phone-join-form').onsubmit = event => {
            event.preventDefault();
            const nextCode = normalizeCode(root.querySelector('#phone-code').value);
            const nextName = sanitizeName(root.querySelector('#phone-name').value, '');
            const error = root.querySelector('#phone-error');
            if (nextCode.length !== 4) { error.textContent = 'Il codice stanza ha 4 lettere, per esempio ABCD.'; return; }
            if (!nextName) { error.textContent = 'Scrivi il tuo nome per entrare.'; return; }
            saveName(nextName);
            if (nextCode !== code) { destroy(); const next = mountPlayer(container, nextCode, { name: nextName }); cleanupRef = next; return; }
            connect(nextName);
        };
    };

    const connect = displayName => {
        playerName = displayName;
        if (!playerId) {
            playerId = savedId || `p-${crypto.randomUUID?.() || `${Date.now()}-${Math.floor(Math.random() * 1e6)}`}`;
            safeSet(sessionStorage, PLAYER_KEY(code), playerId);
        }
        root.innerHTML = `<div class="party-bg" aria-hidden="true"></div>
            <div class="phone-screen phone-waiting">
                <header class="phone-top">${brandMarkup({ compact: true })}<span class="room-pill">${esc(code)}</span></header>
                <div class="party-spinner" aria-hidden="true"></div>
                <h1 class="phone-title">Mi collego alla stanza…</h1>
                <p class="phone-lead">Se non succede nulla, controlla il codice sulla TV.</p>
                <button type="button" class="party-btn party-btn-ghost party-btn-wide" data-action="leave-room">Annulla</button>
            </div>`;
        root.querySelector('[data-action="leave-room"]').onclick = () => { destroy(); navigateTo('rpg', container); };
        client = connectPartyClient({
            code, playerId, name: playerName,
            onState: pub => {
                if (destroyed) return;
                clockOffset = (pub.now || Date.now()) - Date.now();
                lastPub = pub;
                if (!pub.players.some(player => player.id === playerId) && (pub.stage === 'intro' || pub.stage === 'lobby')) {
                    // L'host potrebbe aver riavviato la stanza: il prossimo hello ci riaggiunge.
                }
                paintPhone(pub);
            },
            onSecret: (nextSecret, turn, category) => {
                if (destroyed || !lastPub?.cranium) return;
                if (lastPub.cranium.turn !== turn) return;
                const core = value => value ? JSON.stringify([value.kind, value.word, value.answer, value.answerText, value.banned]) : '';
                if (secret && secret.turn === turn && secret.category === category && core(secret) === core(nextSecret)) return;
                secret = { ...nextSecret, turn, category };
                paintPhone(lastPub, true);
            },
            onStatus: (status, message) => {
                if (destroyed) return;
                const badge = root.querySelector('.party-conn');
                if (badge) badge.textContent = status === 'connected' ? '' : message || '';
                if (status === 'lost' || status === 'reconnecting') {
                    const note = root.querySelector('#phone-connection-note');
                    if (note) note.textContent = message || 'Connessione in corso…';
                }
            },
            onFull: () => {
                destroy();
                renderJoin('La stanza è piena: massimo 12 giocatori.');
            }
        });
        // Se lo stato non arriva entro 8 secondi, mostra un aiuto chiaro.
        setTimeout(() => {
            if (!destroyed && !lastPub) {
                const title = root.querySelector('.phone-title');
                if (title) title.textContent = 'Ancora nessuna risposta dalla stanza…';
            }
        }, 8000);
    };

    const paintPhone = (pub, force = false) => {
        if (destroyed || !pub) return;
        const key = `${pub.stage}|${pub.game}|${pub.quiz?.index}|${pub.quiz?.phase}|${pub.cranium?.turn}|${pub.cranium?.phase}|${pub.cranium?.category}|${pub.cranium?.actorId}`;
        if (key !== lastKey) {
            lastKey = key;
            local.quizChoice = undefined;
            local.triviaChoice = undefined;
            local.pendingCategory = '';
            local.pendingMark = false;
            local.peek = false;
            const cranium = pub.cranium;
            const secretMatches = cranium && secret && secret.turn === cranium.turn && secret.category === cranium.category;
            if (!secretMatches || !['choose', 'play'].includes(cranium?.phase)) secret = null;
        }
        if (pub.cranium && pub.cranium.actorId !== playerId) secret = null;
        if (pub.cranium && ['turnResult', 'done'].includes(pub.cranium.phase)) secret = null;
        const sig = JSON.stringify({
            key, pub: { ...pub, seq: 0, now: 0, cranium: pub.cranium ? { ...pub.cranium, deadline: 0, revealUntil: 0, strokes: [] } : null, quiz: pub.quiz ? { ...pub.quiz, deadline: 0, revealUntil: 0 } : null },
            secret, local, me: playerId
        });
        if (!force && sig === lastSig) { tickPhoneClocks(); return; }
        lastSig = sig;
        const markup = controllerMarkup(pub, playerId, local, secret);
        root.innerHTML = `<div class="party-bg" aria-hidden="true"></div>
            <div class="party-conn" aria-live="polite"></div>
            <div class="phone-view">${markup}</div>
            <p id="phone-connection-note" class="phone-connection-note" role="status"></p>`;
        if (controllerMarkupNeedsDraw(pub, playerId)) setupClientPhoneCanvas(root);
        tickPhoneClocks();
    };

    const tickPhoneClocks = () => {
        if (destroyed || !lastPub) return;
        const now = Date.now() + clockOffset;
        root.querySelectorAll('[data-timer]').forEach(el => {
            const deadline = Number(el.dataset.deadline) || 0;
            const duration = Number(el.dataset.duration) || 1;
            const remaining = deadline - now;
            const fraction = Math.max(0, Math.min(1, remaining / duration));
            el.style.setProperty('--p', fraction.toFixed(3));
            const text = el.querySelector('[data-timer-text]');
            if (text) text.textContent = String(Math.max(0, Math.ceil(remaining / 1000)));
            el.classList.toggle('is-low', fraction < 0.25);
        });
    };

    const setupClientPhoneCanvas = scope => {
        const canvas = scope.querySelector('#phone-draw-canvas');
        if (!canvas) return;
        const ratio = Math.min(2, window.devicePixelRatio || 1);
        const resize = () => {
            canvas.width = Math.max(1, Math.round(canvas.clientWidth * ratio));
            canvas.height = Math.max(1, Math.round(canvas.clientHeight * ratio));
            const c = canvas.getContext('2d');
            if (!c) return;
            c.setTransform(ratio, 0, 0, ratio, 0, 0);
            c.fillStyle = '#faf4e8';
            c.fillRect(0, 0, canvas.clientWidth, canvas.clientHeight);
            c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = 7; c.strokeStyle = '#2b1d3a'; c.fillStyle = '#2b1d3a';
        };
        resize();
        let drawing = false;
        let last = null;
        let batch = [];
        let newStroke = true;
        let flushTimer = null;
        const flush = () => {
            if (!batch.length) return;
            client?.sendStroke(batch, newStroke);
            batch = [];
            newStroke = false;
        };
        const point = event => {
            const rect = canvas.getBoundingClientRect();
            return [
                Number(Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)).toFixed(4)),
                Number(Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)).toFixed(4))
            ];
        };
        const drawLocal = (from, to) => {
            const c = canvas.getContext('2d');
            if (!c) return;
            c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = 7; c.strokeStyle = '#2b1d3a'; c.fillStyle = '#2b1d3a';
            if (from[0] === to[0] && from[1] === to[1]) {
                c.beginPath(); c.arc(to[0] * canvas.clientWidth, to[1] * canvas.clientHeight, 3.5, 0, Math.PI * 2); c.fill();
            } else {
                c.beginPath(); c.moveTo(from[0] * canvas.clientWidth, from[1] * canvas.clientHeight);
                c.lineTo(to[0] * canvas.clientWidth, to[1] * canvas.clientHeight); c.stroke();
            }
        };
        canvas.addEventListener('pointerdown', event => {
            event.preventDefault();
            try { canvas.setPointerCapture(event.pointerId); } catch { /* ok */ }
            drawing = true;
            last = point(event);
            newStroke = true;
            batch = [last];
            drawLocal(last, last);
            flush();
        });
        canvas.addEventListener('pointermove', event => {
            if (!drawing) return;
            event.preventDefault();
            const next = point(event);
            drawLocal(last, next);
            last = next;
            batch.push(next);
            if (!flushTimer) flushTimer = setTimeout(() => { flushTimer = null; flush(); }, 70);
        });
        const finish = event => {
            if (!drawing) return;
            drawing = false;
            try { canvas.releasePointerCapture(event.pointerId); } catch { /* ok */ }
            flush();
        };
        canvas.addEventListener('pointerup', finish);
        canvas.addEventListener('pointercancel', finish);
    };

    const onClick = event => {
        const button = event.target.closest('[data-action]');
        if (!button || button.disabled) return;
        const action = button.dataset.action;
        if (action === 'leave-room') {
            client?.leave();
            safeRemove(sessionStorage, PLAYER_KEY(code));
            destroy(); navigateTo('rpg', container);
            return;
        }
        if (action === 'quiz-answer') {
            if (local.quizChoice !== undefined) return;
            local.quizChoice = Number(button.dataset.option);
            client?.sendAction({ kind: 'quiz-answer', option: Number(button.dataset.option) });
            paintPhone(lastPub, true);
            return;
        }
        if (action === 'cranium-category') {
            if (local.pendingCategory) return;
            local.pendingCategory = button.dataset.category;
            client?.sendAction({ kind: 'cranium-category', category: button.dataset.category });
            paintPhone(lastPub, true);
            return;
        }
        if (action === 'cranium-trivia') {
            if (local.triviaChoice !== undefined) return;
            local.triviaChoice = Number(button.dataset.option);
            client?.sendAction({ kind: 'cranium-trivia', option: Number(button.dataset.option) });
            paintPhone(lastPub, true);
            return;
        }
        if (action === 'cranium-correct' || action === 'cranium-skip') {
            if (local.pendingMark) return;
            local.pendingMark = true;
            client?.sendAction({ kind: action });
            paintPhone(lastPub, true);
            return;
        }
        if (action === 'peek-answer') {
            local.peek = !local.peek;
            paintPhone(lastPub, true);
        }
    };

    root.addEventListener('click', onClick);
    const clockTimer = setInterval(tickPhoneClocks, 100);

    const destroy = () => {
        if (destroyed) return;
        destroyed = true;
        clearInterval(clockTimer);
        try { client?.close(); } catch { /* già chiuso */ }
    };

    if (savedId && savedName && presetName) {
        playerId = savedId;
        connect(savedName);
    } else {
        renderJoin();
    }

    let cleanupRef = () => destroy();
    return () => cleanupRef();
}

// -------------------------------------------------------------------- TV mirror

function mountTv(container, code) {
    let destroyed = false;
    let lastPub = null;
    let lastSig = '';
    let clockOffset = 0;
    const root = document.createElement('div');
    root.className = 'party-app party-tv-app';
    container.innerHTML = '';
    container.appendChild(root);
    container.scrollTop = 0;

    const paint = (pub, force = false) => {
        if (destroyed) return;
        lastPub = pub;
        clockOffset = (pub.now || Date.now()) - Date.now();
        const sig = hostSignature(pub, '');
        if (!force && sig === lastSig) return;
        lastSig = sig;
        root.innerHTML = `<div class="party-bg" aria-hidden="true"></div>
            <div class="party-tv-badge">TV · Stanza ${esc(pub.code)}</div>
            <div class="party-conn" aria-live="polite"></div>
            <div class="host-view">${hostViewMarkup(pub, { admin: false })}</div>`;
        if (pub.cranium?.category === 'disegno' && pub.cranium?.phase === 'play') {
            const canvas = root.querySelector('#host-draw-canvas');
            if (canvas) requestAnimationFrame(() => paintStrokes(canvas, pub.cranium?.strokes || []));
        }
        tickClocks();
    };

    const tickClocks = () => {
        if (destroyed || !lastPub) return;
        const now = Date.now() + clockOffset;
        root.querySelectorAll('[data-timer]').forEach(el => {
            const deadline = Number(el.dataset.deadline) || 0;
            const duration = Number(el.dataset.duration) || 1;
            const remaining = deadline - now;
            const fraction = Math.max(0, Math.min(1, remaining / duration));
            el.style.setProperty('--p', fraction.toFixed(3));
            const text = el.querySelector('[data-timer-text]');
            if (text) text.textContent = String(Math.max(0, Math.ceil(remaining / 1000)));
            el.classList.toggle('is-low', fraction < 0.25);
        });
    };

    const showConnecting = () => {
        if (destroyed || lastPub) return;
        root.innerHTML = `<div class="party-bg" aria-hidden="true"></div>
            <div class="phone-screen phone-waiting tv-waiting">
                <header class="phone-top">${brandMarkup()}<span class="room-pill">TV · Stanza <b>${esc(code)}</b></span></header>
                <div class="party-spinner" aria-hidden="true"></div>
                <h1 class="phone-title">Collegamento alla stanza ${esc(code)}…</h1>
                <p class="phone-lead">Questa schermata mostra il tavolo della TV. L’host deve aver creato la stanza <b>${esc(code)}</b> e averla aperta da un telefono o dalla TV stessa.</p>
                <p class="phone-hint">Link per il telefono: <code>${esc(partyLinks(code).player)}</code></p>
            </div>`;
    };

    showConnecting();

    const client = connectPartyClient({
        code, isTV: true,
        onState: pub => { if (!destroyed) paint(pub); },
        onStroke: (points, newStroke) => {
            if (destroyed) return;
            const canvas = root.querySelector('#host-draw-canvas');
            if (canvas) appendLiveStroke(canvas, points, newStroke);
        },
        onStatus: (status, message) => {
            if (destroyed) return;
            const badge = root.querySelector('.party-conn');
            if (badge) badge.textContent = status === 'lost' || status === 'reconnecting' ? message || '' : '';
        }
    });

    const clockTimer = setInterval(tickClocks, 100);
    const onResize = () => {
        const canvas = root.querySelector('#host-draw-canvas');
        if (canvas && (lastPub?.cranium?.strokes || []).length) paintStrokes(canvas, lastPub.cranium.strokes);
    };
    window.addEventListener('resize', onResize);

    return () => {
        if (destroyed) return;
        destroyed = true;
        clearInterval(clockTimer);
        window.removeEventListener('resize', onResize);
        try { client.close(); } catch { /* già chiuso */ }
    };
}
