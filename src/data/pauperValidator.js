// Validazione mazzi Pauper e Pauper Commander. Il builder Commander esistente
// (magicBuild.js) copre il formato Commander; qui aggiungiamo le due regole del
// formato Pauper che il builder non conosce:
//  1. Pauper: 60 carte, solo common (la banlist è in pauperBanlist.js).
//  2. Pauper Commander (PDH): 100 carte singleton, comandante common legale.
// Le funzioni sono pure: prendono una lista di carte e restituiscono i problemi,
// così la UI può mostrarli senza side effect.

import { isPauperBanned } from './pauperBanlist.js';

/** Problemi di un mazzo Pauper (60 common, niente banlist). */
export function validatePauperDeck(cards) {
    const problems = [];
    const list = Array.isArray(cards) ? cards : [];
    if (list.length !== 60) problems.push(`Un mazzo Pauper ha esattamente 60 carte (ora: ${list.length}).`);
    for (const card of list) {
        if (isPauperBanned(card?.name)) problems.push(`«${card.name}» è vietata in Pauper (banlist ufficiale).`);
        else if (String(card?.rarity || '').toLowerCase() !== 'common') {
            problems.push(`«${card.name}» non è common: in Pauper si gioca solo il common.`);
        }
    }
    return problems;
}

/** Problemi di un mazzo Pauper Commander (100 singleton, comandante common). */
export function validatePauperCommanderDeck(cards, commanderIds = []) {
    const problems = [];
    const list = Array.isArray(cards) ? cards : [];
    if (list.length !== 100) problems.push(`Un mazzo Pauper Commander ha 100 carte (ora: ${list.length}).`);
    const commanderSet = new Set(commanderIds.map(String));
    const commanders = list.filter(c => commanderSet.has(String(c?.id)));
    if (commanders.length === 0) problems.push('Scegli un comandante per il mazzo.');
    for (const commander of commanders) {
        if (isPauperBanned(commander?.name)) problems.push(`Il comandante «${commander.name}» è vietato in Pauper Commander.`);
        else if (String(commander?.rarity || '').toLowerCase() !== 'common') {
            problems.push(`Il comandante «${commander.name}» deve essere common in Pauper Commander.`);
        }
    }
    const seen = new Map();
    for (const card of list) {
        const key = String(card?.id || card?.name || '');
        if (!key) continue;
        seen.set(key, (seen.get(key) || 0) + 1);
    }
    for (const [key, qty] of seen) {
        if (qty > 1 && !commanderSet.has(key)) problems.push(`«${key}» aparece ${qty} volte: in Commander/PDH le carte sono singleton (tranne le basi).`);
    }
    for (const card of list) {
        if (isPauperBanned(card?.name)) problems.push(`«${card.name}» è vietata in Pauper Commander.`);
        else if (String(card?.rarity || '').toLowerCase() !== 'common') {
            problems.push(`«${card.name}» non è common: in Pauper Commander si gioca solo il common.`);
        }
    }
    return problems;
}