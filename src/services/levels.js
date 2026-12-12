import { getPreference, setPreference } from './userPreferences.js';
import {
    getLevelDifficultyChance,
    getLevelWindow,
    LEVEL_DIFFICULTY_STEP,
    normalizeLevel
} from './levelProgression.js';

export {
    getLevelDifficultyChance,
    getLevelWindow,
    LEVEL_DIFFICULTY_STEP,
    LEVEL_WINDOW_SIZE
} from './levelProgression.js';

const levelCache = new Map();
const prefKey = (gameName) => `levels.${gameName}`;

// Il livello sbloccato vive anche sul dispositivo. La preferenza Supabase è la
// verità condivisa tra device, ma è legata all'utente: dopo un ricaricamento con
// sessione scaduta o dopo un nuovo accesso anonimo l'utente cambia e la riga non
// c'è più. La copia locale tiene il livello anche in quei casi.
const LOCAL_KEY = 'taverna:levels:v1';

function readLocalLevels() {
    try {
        const parsed = JSON.parse(localStorage.getItem(LOCAL_KEY) || '{}');
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

function writeLocalLevel(gameName, level) {
    try {
        const levels = readLocalLevels();
        if (normalizeLevel(levels[gameName]) >= level) return;
        levels[gameName] = level;
        localStorage.setItem(LOCAL_KEY, JSON.stringify(levels));
    } catch {
        // Storage negato: resta la preferenza Supabase.
    }
}

export function getUnlockedLevel(gameName) {
    const cached = levelCache.get(gameName) || 1;
    const local = normalizeLevel(readLocalLevels()[gameName]);
    return Math.max(cached, local);
}

async function hydrateLevel(gameName, containerElement, onLevelSelect, options = {}) {
    const stored = normalizeLevel(await getPreference(prefKey(gameName), 1));
    writeLocalLevel(gameName, stored);
    const nextLevel = Math.max(stored, getUnlockedLevel(gameName));
    // La lettura dal server può arrivare dopo una vittoria già avvenuta in
    // questa sessione: un livello sbloccato non si richiude mai.
    if (nextLevel > (levelCache.get(gameName) || 1)) {
        levelCache.set(gameName, nextLevel);
        renderLevelLadder(gameName, containerElement, onLevelSelect, true, options);
    }
}

export function unlockNextLevel(gameName, currentLevel) {
    const maxLevel = getUnlockedLevel(gameName);
    const completedLevel = normalizeLevel(currentLevel);
    if (completedLevel >= maxLevel) {
        const nextLevel = completedLevel + 1;
        levelCache.set(gameName, nextLevel);
        writeLocalLevel(gameName, nextLevel);
        setPreference(prefKey(gameName), nextLevel);
    }
}

export function renderLevelLadder(gameName, containerElement, onLevelSelect, hydrated = false, options = {}) {
    containerElement.innerHTML = '';
    const maxLevel = getUnlockedLevel(gameName);
    const visibleLevels = getLevelWindow(maxLevel, options.windowSize || undefined);
    containerElement.classList.add('game-level-ladder');
    containerElement.setAttribute(
        'aria-label',
        `Livelli disponibili dal ${visibleLevels[0]} al ${visibleLevels[visibleLevels.length - 1]}`
    );

    visibleLevels.forEach((level) => {
        const btn = document.createElement('button');
        const isCurrent = level === maxLevel;
        // Un gioco può avere una curva più ripida del passo condiviso: il
        // poker passa `options.step` per non dire «+0.5%» quando sale del 6%.
        const step = Number(options.step) > 0 ? Number(options.step) : LEVEL_DIFFICULTY_STEP;
        const difficultyIncrease = ((level - 1) * step * 100).toFixed(1);
        btn.className = `game-level-button ${isCurrent ? 'active' : 'past'}`;
        btn.setAttribute('aria-label', `Livello ${level}, difficoltà aumentata del ${difficultyIncrease}%`);
        btn.innerHTML = `
            <span class="game-level-number">${level}</span>
            <span class="game-level-copy">
                <strong>LIVELLO ${level}</strong>
                <small>DIFFICOLTÀ +${difficultyIncrease}%</small>
            </span>
            <span class="game-level-state">${isCurrent ? 'ATTUALE' : 'RIGIOCA'}</span>
        `;
        btn.onclick = (e) => {
            e.preventDefault();
            onLevelSelect(level);
        };

        containerElement.appendChild(btn);
    });

    if (!hydrated) hydrateLevel(gameName, containerElement, onLevelSelect, options);
}
