// Forza e costituzione stampate sulla carta.
//
// Il valore può essere un numero («2», «-1») oppure una parte fissa più una
// variabile: «*» (tutta variabile) e «1+*» / «*+1» (parte fissa 1). La variabile
// è definita da un'abilità della carta (CR 208.2): la calcola
// `magic/dynamicStats.js` e finisce in `card.dynamicStats`.
//
// Il dato davvero assente — la collezione salva solo nome e tipo — resta
// `null`, e non va confuso con zero: è quello che protegge dalla 704.5f le
// creature entrate senza numeri veri.

const NUMBER = /^[+-]?\d+$/;

/**
 * Le due parti della statistica stampata, oppure `null` se la carta non la
 * dichiara: `{ fixed, dynamic }`. «*» → { 0, true }, «1+*» → { 1, true },
 * «2» → { 2, false }, «» → null.
 */
export function printedStatParts(value) {
    const text = String(value ?? '').trim();
    if (!text) return null;
    if (NUMBER.test(text)) return { fixed: Number(text), dynamic: false };
    // Un valore non numerico senza variabile (per esempio «∞») non ha parti da
    // sommare: resta sconosciuto invece di diventare zero.
    if (!text.includes('*')) return null;
    const fixed = [...text.matchAll(/[+-]?\d+/g)].reduce((sum, found) => sum + Number(found[0]), 0);
    return Number.isFinite(fixed) ? { fixed, dynamic: true } : null;
}

/** La parte fissa della statistica, oppure `null` quando il dato manca. */
export const printedStat = value => printedStatParts(value)?.fixed ?? null;

/**
 * Il valore effettivo della statistica: parte fissa più parte variabile
 * calcolata dall'abilità. Se l'abilità non è riconosciuta la creatura non
 * diventa 0/0: la costituzione vale almeno 1 (la forza almeno 0), così resta
 * in campo e muore per danno come le altre, invece di essere immortale.
 */
export function statValue(card, which) {
    const parts = printedStatParts(card?.[which]);
    if (!parts) return 0;
    if (!parts.dynamic) return parts.fixed;
    const computed = Number(card?.dynamicStats?.[which]);
    if (Number.isFinite(computed)) return parts.fixed + computed;
    return which === 'toughness' ? Math.max(1, parts.fixed) : parts.fixed;
}

export const printedPower = card => printedStat(card?.power);
export const printedToughness = card => printedStat(card?.toughness);
