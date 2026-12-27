// Motore autorevole del Party Game: lo tiene l'host (TV o telefono) e pubblica
// solo lo stato pubblico. Le parti segrete (risposta corretta del quiz, parola
// del mimo, del disegno o dell'anagramma) restano in `state.quiz`/`secret` e
// non entrano mai in `publicState` prima della rivelazione.
import {
    FLAGS, SONGS, QUIZ_DECKS, CRANIUM_CATEGORIES, CRANIUM_CARDS, CRANIUM_MAX_PLAYS
} from '../data/partyContent.js';

export const MAX_PLAYERS = 12;
export const MIN_PLAYERS = 2;
export const QUIZ_ROUNDS = 10;
export const QUIZ_QUESTION_SECONDS = 20;
export const QUIZ_REVEAL_MS = 4500;
export const CRANIUM_REVEAL_MS = 3800;

export const PLAYER_COLORS = [
    '#b985ea', '#f0b35a', '#5fd0c2', '#ff8fa7', '#8ab4ff', '#b6e36b',
    '#ff9d5c', '#c7a7ff', '#7fd6f0', '#f2d16b', '#ff7a90', '#9be7b0'
];
export const PLAYER_AVATARS = ['✶', '✦', '◆', '♞', '♠', '♥', '♣', '♦', '☾', '❖', '▲', '●'];

export const TEAM_INFO = {
    A: { id: 'A', name: 'Squadra Ametista', color: '#b985ea' },
    B: { id: 'B', name: 'Squadra Brace', color: '#f0b35a' }
};

export const CATEGORY_MAP = Object.fromEntries(CRANIUM_CATEGORIES.map(category => [category.id, category]));

export function seededRandom(seed = Date.now()) {
    let value = Number(seed) >>> 0 || 1;
    return () => {
        value += 0x6d2b79f5;
        let t = value;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function shuffle(list, rng = Math.random) {
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rng() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

export function sanitizeName(raw, fallback = 'Giocatore') {
    const clean = String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 16);
    return clean || fallback;
}

export function createState(code) {
    return {
        code: String(code || '').toUpperCase(),
        seq: 0,
        stage: 'intro',
        game: null,
        selectedGame: 'quiz',
        deckId: 'flags',
        players: [],
        quiz: null,
        cranium: null
    };
}

export function findPlayer(state, playerId) {
    return state.players.find(player => player.id === playerId) || null;
}

export function addPlayer(state, { id, name } = {}) {
    const playerId = String(id || '').slice(0, 64);
    if (!playerId) return null;
    const existing = findPlayer(state, playerId);
    if (existing) {
        if (name) existing.name = sanitizeName(name, existing.name);
        return existing;
    }
    if (state.players.length >= MAX_PLAYERS) return null;
    const index = state.players.length;
    const player = {
        id: playerId,
        name: sanitizeName(name),
        color: PLAYER_COLORS[index % PLAYER_COLORS.length],
        avatar: PLAYER_AVATARS[index % PLAYER_AVATARS.length],
        score: 0
    };
    state.players.push(player);
    return player;
}

export function removePlayer(state, playerId) {
    const index = state.players.findIndex(player => player.id === playerId);
    if (index === -1) return false;
    state.players.splice(index, 1);
    return true;
}

function resetScores(state) {
    state.players.forEach(player => { player.score = 0; });
}

// ------------------------------------------------------------------ Guess Quiz

function pickDistractors(pool, correct, count, rng, key = item => item) {
    const values = [...new Set(pool.map(key).filter(value => value !== correct))];
    return shuffle(values, rng).slice(0, count);
}

function buildFlagQuestion(item, rng) {
    const options = shuffle([item.name, ...pickDistractors(FLAGS, item.name, 3, rng, flag => flag.name)], rng);
    return {
        kind: 'flag',
        subject: item.flag,
        prompt: 'Di quale Paese è questa bandiera?',
        options,
        answerIndex: options.indexOf(item.name),
        answerText: item.name
    };
}

function buildSongQuestion(item, index, rng) {
    const askTitle = index % 2 === 0;
    const correct = askTitle ? item.title : item.artist;
    const distractors = askTitle
        ? pickDistractors(SONGS, item.title, 3, rng, song => song.title)
        : pickDistractors(SONGS, item.artist, 3, rng, song => song.artist);
    const options = shuffle([correct, ...distractors], rng);
    return {
        kind: 'song',
        subject: '♫',
        prompt: askTitle ? `Quale brano è di ${item.artist}?` : `Chi canta «${item.title}»?`,
        options,
        answerIndex: options.indexOf(correct),
        answerText: correct
    };
}

export function buildQuizRound(deckId, count, rng = Math.random) {
    if (deckId === 'songs') {
        return shuffle(SONGS, rng).slice(0, count).map((song, index) => buildSongQuestion(song, index, rng));
    }
    if (deckId === 'mixed') {
        const flagCount = Math.ceil(count / 2);
        const songCount = count - flagCount;
        const flags = shuffle(FLAGS, rng).slice(0, flagCount).map(item => buildFlagQuestion(item, rng));
        const songs = shuffle(SONGS, rng).slice(0, songCount).map((song, index) => buildSongQuestion(song, index, rng));
        return shuffle([...flags, ...songs], rng);
    }
    return shuffle(FLAGS, rng).slice(0, count).map(item => buildFlagQuestion(item, rng));
}

export function startQuiz(state, deckId = 'flags', now = Date.now(), rng = Math.random) {
    const deck = QUIZ_DECKS[deckId] ? deckId : 'flags';
    const seconds = QUIZ_DECKS[deck].seconds;
    const questions = buildQuizRound(deck, QUIZ_ROUNDS, rng);
    resetScores(state);
    state.stage = 'game';
    state.game = 'quiz';
    state.deckId = deck;
    state.cranium = null;
    state.quiz = {
        deckId: deck,
        questions,
        index: 0,
        phase: 'question',
        deadline: now + seconds * 1000,
        revealUntil: 0,
        totalSeconds: seconds,
        answers: {},
        gains: {}
    };
    return state;
}

function revealQuiz(state, now) {
    const quiz = state.quiz;
    if (!quiz || quiz.phase !== 'question') return false;
    quiz.phase = 'reveal';
    quiz.revealUntil = now + QUIZ_REVEAL_MS;
    const question = quiz.questions[quiz.index];
    quiz.gains = {};
    for (const player of state.players) {
        const answer = quiz.answers[player.id];
        if (!answer || answer.option !== question.answerIndex) continue;
        const remaining = Math.max(0, quiz.deadline - answer.at);
        const bonus = Math.round(50 * (remaining / (quiz.totalSeconds * 1000)));
        const gain = 100 + bonus;
        player.score += gain;
        quiz.gains[player.id] = gain;
    }
    return true;
}

export function quizAnswer(state, playerId, optionIndex, now = Date.now()) {
    if (state.game !== 'quiz' || state.stage !== 'game' || !state.quiz) return false;
    const quiz = state.quiz;
    if (quiz.phase !== 'question') return false;
    if (!findPlayer(state, playerId)) return false;
    if (quiz.answers[playerId]) return false;
    const option = Number(optionIndex);
    if (!Number.isInteger(option) || option < 0 || option > 3) return false;
    quiz.answers[playerId] = { option, at: now };
    if (state.players.every(player => quiz.answers[player.id])) revealQuiz(state, now);
    return true;
}

function advanceQuiz(state, now, rng) {
    const quiz = state.quiz;
    quiz.index += 1;
    if (quiz.index >= quiz.questions.length) {
        state.stage = 'result';
        quiz.phase = 'done';
        quiz.deadline = 0;
        quiz.revealUntil = 0;
        return;
    }
    quiz.phase = 'question';
    quiz.deadline = now + quiz.totalSeconds * 1000;
    quiz.revealUntil = 0;
    quiz.answers = {};
    quiz.gains = {};
}

// --------------------------------------------------------------- Quattro Arti

function scrambledWord(answer, rng) {
    const letters = answer.split('');
    for (let attempt = 0; attempt < 30; attempt += 1) {
        const mixed = shuffle(letters, rng).join('');
        if (mixed !== answer) return mixed;
    }
    return `${answer.slice(1)}${answer[0]}`;
}

function actorFor(cranium, turn) {
    const team = cranium.teams.find(item => item.id === (turn % 2 === 0 ? 'A' : 'B'));
    const playIndex = Math.floor(turn / 2);
    return { team, actorId: team?.members?.[playIndex % Math.max(1, team.members.length)] || '' };
}

function prepareCraniumRound(state) {
    const cranium = state.cranium;
    cranium.totalTurns = cranium.playsPerTeam * 2;
    const active = cranium.turn % 2 === 0 ? 'A' : 'B';
    const { actorId } = actorFor(cranium, cranium.turn);
    cranium.activeTeam = active;
    cranium.actorId = actorId;
    cranium.phase = 'choose';
    cranium.category = null;
    cranium.card = null;
    cranium.secret = null;
    cranium.deadline = 0;
    cranium.duration = 0;
    cranium.solved = null;
    cranium.revealUntil = 0;
    cranium.reveal = null;
    cranium.strokes = [];
}

export function startCranium(state, now = Date.now(), rng = Math.random) {
    if (state.players.length < MIN_PLAYERS) return false;
    resetScores(state);
    const ordered = shuffle(state.players, rng);
    const teamA = [], teamB = [];
    ordered.forEach((player, index) => {
        if (index % 2 === 0) teamA.push(player.id); else teamB.push(player.id);
    });
    state.stage = 'game';
    state.game = 'cranium';
    state.quiz = null;
    state.cranium = {
        teams: [
            { ...TEAM_INFO.A, score: 0, members: teamA },
            { ...TEAM_INFO.B, score: 0, members: teamB }
        ],
        turn: 0,
        playsPerTeam: CRANIUM_MAX_PLAYS,
        totalTurns: CRANIUM_MAX_PLAYS * 2,
        activeTeam: 'A',
        actorId: '',
        phase: 'choose',
        category: null,
        card: null,
        secret: null,
        deadline: 0,
        duration: 0,
        solved: null,
        reveal: null,
        revealUntil: 0,
        strokes: [],
        used: { trivia: [], mimo: [], disegno: [], parola: [] }
    };
    prepareCraniumRound(state);
    return true;
}

function drawCraniumCard(cranium, category, rng) {
    const pool = CRANIUM_CARDS[category] || [];
    const used = cranium.used[category] || [];
    let available = pool.map((_, index) => index).filter(index => !used.includes(index));
    if (!available.length) {
        cranium.used[category] = [];
        available = pool.map((_, index) => index);
    }
    const index = available[Math.floor(rng() * available.length)];
    cranium.used[category].push(index);
    return pool[index];
}

export function chooseCraniumCategory(state, playerId, categoryId, now = Date.now(), rng = Math.random) {
    const cranium = state.cranium;
    if (state.game !== 'cranium' || state.stage !== 'game' || !cranium) return false;
    if (cranium.phase !== 'choose' || playerId !== cranium.actorId) return false;
    const info = CATEGORY_MAP[categoryId];
    if (!info) return false;
    const card = drawCraniumCard(cranium, categoryId, rng);
    cranium.category = categoryId;
    cranium.duration = info.seconds;
    cranium.deadline = now + info.seconds * 1000;
    cranium.phase = 'play';
    cranium.solved = null;
    cranium.reveal = null;
    cranium.strokes = [];
    if (categoryId === 'trivia') {
        cranium.card = { q: card.q, options: [...card.options] };
        cranium.secret = { kind: 'trivia', answer: card.answer, answerText: card.options[card.answer] };
    } else if (categoryId === 'mimo') {
        cranium.card = {};
        cranium.secret = { kind: 'mimo', word: card.word, answerText: card.word };
    } else if (categoryId === 'disegno') {
        cranium.card = {};
        cranium.secret = { kind: 'disegno', word: card.word, answerText: card.word };
    } else if (card.kind === 'anagram') {
        const scrambled = scrambledWord(card.answer, rng);
        cranium.card = { kind: 'anagram', scrambled, hint: card.hint };
        cranium.secret = { kind: 'anagram', answer: card.answer, answerText: card.answer };
    } else {
        // Parola e parole vietate restano nel segreto: la TV non deve rivelarle.
        cranium.card = { kind: 'taboo' };
        cranium.secret = { kind: 'taboo', word: card.word, banned: [...card.banned], answerText: card.word };
    }
    return true;
}

function endCraniumTurn(state, now, solved, extra = {}) {
    const cranium = state.cranium;
    if (!cranium || cranium.phase !== 'play') return false;
    const info = CATEGORY_MAP[cranium.category];
    cranium.phase = 'turnResult';
    cranium.solved = Boolean(solved);
    const points = solved ? info.points : 0;
    if (solved) {
        const team = cranium.teams.find(item => item.id === cranium.activeTeam);
        if (team) team.score += points;
    }
    cranium.reveal = {
        solved: Boolean(solved),
        timeout: Boolean(extra.timeout),
        points,
        answerText: cranium.secret?.answerText || '',
        chosen: extra.chosen ?? null
    };
    cranium.revealUntil = now + CRANIUM_REVEAL_MS;
    cranium.deadline = 0;
    return true;
}

export function craniumTriviaAnswer(state, playerId, optionIndex, now = Date.now()) {
    const cranium = state.cranium;
    if (!cranium || cranium.phase !== 'play' || cranium.category !== 'trivia') return false;
    if (playerId !== cranium.actorId) return false;
    const option = Number(optionIndex);
    if (!Number.isInteger(option) || option < 0 || option > 3) return false;
    const solved = option === cranium.secret.answer;
    return endCraniumTurn(state, now, solved, { chosen: option });
}

export function craniumMark(state, playerId, solved, now = Date.now()) {
    const cranium = state.cranium;
    if (!cranium || cranium.phase !== 'play' || cranium.category === 'trivia') return false;
    if (playerId !== cranium.actorId) return false;
    return endCraniumTurn(state, now, Boolean(solved));
}

export function craniumStroke(state, playerId, points, newStroke = true) {
    const cranium = state.cranium;
    if (!cranium || cranium.phase !== 'play' || cranium.category !== 'disegno') return false;
    if (playerId !== cranium.actorId || !Array.isArray(points)) return false;
    const clean = points
        .filter(point => Array.isArray(point) && point.length >= 2)
        .map(([x, y]) => [Math.min(1, Math.max(0, Number(x) || 0)), Math.min(1, Math.max(0, Number(y) || 0))]);
    if (!clean.length) return false;
    if (newStroke) cranium.strokes.push(clean);
    else if (cranium.strokes.length) cranium.strokes[cranium.strokes.length - 1].push(...clean);
    else cranium.strokes.push(clean);
    // Limite prudente per il payload dello stato.
    let count = cranium.strokes.reduce((sum, stroke) => sum + stroke.length, 0);
    while (count > 4000 && cranium.strokes.length > 1) {
        count -= cranium.strokes[0].length;
        cranium.strokes.shift();
    }
    return true;
}

// --------------------------------------------------------------------- Timer

export function tick(state, now = Date.now(), rng = Math.random) {
    if (state.stage !== 'game') return false;
    if (state.game === 'quiz' && state.quiz) {
        const quiz = state.quiz;
        if (quiz.phase === 'question' && now >= quiz.deadline) return revealQuiz(state, now);
        if (quiz.phase === 'reveal' && now >= quiz.revealUntil) {
            advanceQuiz(state, now, rng);
            return true;
        }
    }
    if (state.game === 'cranium' && state.cranium) {
        const cranium = state.cranium;
        if (cranium.phase === 'play' && now >= cranium.deadline) return endCraniumTurn(state, now, false, { timeout: true });
        if (cranium.phase === 'turnResult' && now >= cranium.revealUntil) {
            cranium.turn += 1;
            if (cranium.turn >= cranium.totalTurns) {
                state.stage = 'result';
                cranium.phase = 'done';
                cranium.revealUntil = 0;
                cranium.deadline = 0;
                return true;
            }
            prepareCraniumRound(state);
            return true;
        }
    }
    return false;
}

// --------------------------------------------------------------- Stato pubblico

export function quizRanking(state) {
    return [...state.players]
        .map(player => ({ id: player.id, name: player.name, color: player.color, avatar: player.avatar, score: player.score }))
        .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

export function publicState(state, now = Date.now()) {
    const copy = {
        code: state.code,
        seq: state.seq,
        stage: state.stage,
        game: state.game,
        selectedGame: state.selectedGame,
        deckId: state.deckId,
        now,
        players: state.players.map(player => ({
            id: player.id, name: player.name, color: player.color, avatar: player.avatar, score: player.score
        })),
        quiz: null,
        cranium: null,
        result: null
    };
    if (state.quiz) {
        const quiz = state.quiz;
        const question = quiz.questions[quiz.index] || null;
        const revealed = quiz.phase !== 'question';
        copy.quiz = {
            deckId: quiz.deckId,
            index: quiz.index,
            total: quiz.questions.length,
            phase: quiz.phase,
            deadline: quiz.deadline,
            revealUntil: quiz.revealUntil,
            totalSeconds: quiz.totalSeconds,
            answers: Object.fromEntries(Object.entries(quiz.answers).map(([id, answer]) => [id, answer.option])),
            gains: { ...quiz.gains },
            question: question ? {
                kind: question.kind || (question.subject === '♫' ? 'song' : 'flag'),
                subject: question.subject,
                prompt: question.prompt,
                options: [...question.options],
                ...(revealed ? { answerIndex: question.answerIndex, answerText: question.answerText } : {})
            } : null
        };
    }
    if (state.cranium) {
        const cranium = state.cranium;
        copy.cranium = {
            teams: cranium.teams.map(team => ({ ...team, members: [...team.members] })),
            turn: cranium.turn,
            totalTurns: cranium.totalTurns,
            playsPerTeam: cranium.playsPerTeam,
            activeTeam: cranium.activeTeam,
            actorId: cranium.actorId,
            phase: cranium.phase,
            category: cranium.category,
            card: cranium.card ? structuredClone(cranium.card) : null,
            deadline: cranium.deadline,
            duration: cranium.duration,
            solved: cranium.solved,
            reveal: cranium.reveal ? { ...cranium.reveal } : null,
            revealUntil: cranium.revealUntil,
            strokes: cranium.strokes.map(stroke => stroke.map(point => [...point]))
        };
    }
    if (state.stage === 'result') {
        if (state.game === 'quiz') {
            copy.result = { game: 'quiz', ranking: quizRanking(state) };
        } else if (state.game === 'cranium' && state.cranium) {
            const teams = state.cranium.teams.map(team => ({ id: team.id, name: team.name, color: team.color, score: team.score }));
            const top = Math.max(...teams.map(team => team.score));
            copy.result = { game: 'cranium', teams, winners: teams.filter(team => team.score === top).map(team => team.id) };
        }
    }
    return copy;
}
