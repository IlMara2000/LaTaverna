import { sanitizeText } from './http.js';

// Il contesto della chat Magic arriva già ridotto dal browser: qui si limitano
// testi e quantità, così una lista enorme non gonfia il prompt né il costo.
const sanitizeCardList = (value, max) => (Array.isArray(value) ? value : [])
    .slice(0, max)
    .map(card => (card && typeof card === 'object'
        ? { nome: sanitizeText(card.nome, 120), copie: Math.min(99, Math.max(1, Number.parseInt(card.copie, 10) || 1)) }
        : null))
    .filter(card => card && card.nome);

export const sanitizeMagicDeckContext = context => {
    if (!context || typeof context !== 'object' || Array.isArray(context)) return {};
    const deck = context.mazzo && typeof context.mazzo === 'object' ? context.mazzo : null;
    return {
        formato: 'Commander',
        mazzo: deck ? {
            nome: sanitizeText(deck.nome, 80),
            comandanti: (Array.isArray(deck.comandanti) ? deck.comandanti : []).slice(0, 2).map(card => ({
                nome: sanitizeText(card?.nome, 120),
                costo: sanitizeText(card?.costo, 40),
                tipo: sanitizeText(card?.tipo, 160),
                testo: sanitizeText(card?.testo, 700)
            })).filter(card => card.nome),
            carte: sanitizeCardList(deck.carte, 120)
        } : null,
        collezione: sanitizeCardList(context.collezione, 300),
        wantlist: (Array.isArray(context.wantlist) ? context.wantlist : []).slice(0, 200).map(name => sanitizeText(name, 120)).filter(Boolean)
    };
};
