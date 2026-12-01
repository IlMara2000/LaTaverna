// Forza e costituzione definite da un'abilità della carta (CR 208.2), cioè i
// valori stampati «*», «1+*» e «*+1».
//
// Il motore non è un interprete completo delle regole: qui si leggono i modelli
// di conteggio che compaiono sulle carte comuni — «pari al numero di carte
// nella tua mano», «… nei cimiteri», «… di tipi di carta fra i cimiteri», «… di
// <qualcosa> che controlli». Il risultato è la parte **variabile**: quella
// fissa resta stampata («1+*» aggiunge 1 al conteggio, non due).
//
// Ciò che non è riconosciuto non viene inventato: la statistica resta senza
// valore calcolato e `printedStats.statValue` applica il minimo (costituzione
// almeno 1), così una creatura «*» non è 0/0.

import { printedStatParts } from './printedStats.js';

const TIPI_CARTA = ['creature', 'instant', 'sorcery', 'artifact', 'enchantment', 'land', 'planeswalker', 'battle'];

const campo = player => player?.battlefield || [];
const cimitero = player => player?.graveyard || [];
const typeLine = card => String(card?.typeLine || '');

/** Il testo Oracle con il nome della carta sostituito: «Maro's power…» → «this's power…». */
function testoNormalizzato(card) {
    const text = String(card?.oracleText || '').toLowerCase();
    const name = String(card?.name || '').trim().toLowerCase();
    return name ? text.split(name).join('this') : text;
}

/** Quanti tipi di carta distinti ci sono fra tutti i cimiteri (Tarmogoyf). */
function contaTipiDiCarta(state) {
    const tipi = new Set();
    for (const id of state.players || []) {
        for (const card of cimitero(state.playersData?.[id])) {
            const line = typeLine(card).toLowerCase();
            for (const tipo of TIPI_CARTA) if (line.includes(tipo)) tipi.add(tipo);
        }
    }
    return tipi.size;
}

/** Le carte nei cimiteri, tutte o solo quelle che rispettano un filtro. */
function contaCimiteri(state, filtro) {
    let total = 0;
    for (const id of state.players || []) {
        for (const card of cimitero(state.playersData?.[id])) {
            if (!filtro || filtro.test(typeLine(card))) total += 1;
        }
    }
    return total;
}

// I soli plurali irregolari che sono sottotipi di carta: «Elves you control»
// sono Elfi, non «elv». Gli altri li ricava la regola regolare qui sotto.
const PLURALI_IRREGOLARI = new Map([
    ['elves', 'elf'], ['dwarves', 'dwarf'], ['wolves', 'wolf'],
    ['mice', 'mouse'], ['fungi', 'fungus']
]);

const escapeRegExp = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Le forme con cui cercare il sostantivo nel type line (che usa il singolare):
 * quella scritta e i possibili singolari — «elves» → «elf», «forests» →
 * «forest», «zombies» → «zombie». Le forme in più sono innocue.
 */
function formeDelTipo(nome) {
    const parola = String(nome || '').trim().replace(/^the\s+/i, '').toLowerCase();
    if (!parola) return [];
    const forme = new Set([parola]);
    const irregolare = PLURALI_IRREGOLARI.get(parola);
    if (irregolare) forme.add(irregolare);
    if (/ies$/.test(parola)) {
        forme.add(`${parola.slice(0, -3)}y`);   // mercenaries → mercenary
        forme.add(parola.slice(0, -1));         // zombies → zombie
    } else if (/(?:es|s)$/.test(parola)) {
        forme.add(parola.slice(0, -2));         // sphinxes → sphinx
        forme.add(parola.slice(0, -1));         // forests → forest
    }
    return [...forme].filter(Boolean);
}

/** I permanenti che controlli e che corrispondono al sostantivo. */
function contaControllati(nome, player) {
    const forme = formeDelTipo(nome);
    if (!forme.length) return null;
    if (forme.includes('permanent')) return campo(player).length;
    const modello = new RegExp(`\\b(?:${forme.map(escapeRegExp).join('|')})\\b`, 'i');
    return campo(player).filter(card => modello.test(typeLine(card))).length;
}

/**
 * Il conteggio descritto dalla frase («cards in your hand», «forests you
 * control», …), oppure `null` se la frase non è un modello riconosciuto.
 */
function conta(frase, player, state) {
    const text = String(frase || '').trim();
    if (/^cards? in your hand$/.test(text)) return (player?.hand || []).length;
    if (/^cards? in your graveyard$/.test(text)) return cimitero(player).length;
    if (/^cards? in all graveyards$/.test(text)) return contaCimiteri(state);
    if (/^card types among cards in all graveyards$/.test(text)) return contaTipiDiCarta(state);
    if (/^instant and sorcery cards? in all graveyards$/.test(text)) return contaCimiteri(state, /\b(?:instant|sorcery)\b/i);
    if (/^instant and sorcery cards? in your graveyard$/.test(text)) {
        return cimitero(player).filter(card => /\b(?:instant|sorcery)\b/i.test(typeLine(card))).length;
    }
    const possesso = text.match(/^(.+?) you control$/);
    if (possesso) return contaControllati(possesso[1], player);
    return null;
}

// «… equal to the number of X»: la frase finisce alla punteggiatura o alla
// proposizione successiva, non a metà del conteggio.
const NUMERO_DI = 'the number of ([^.]+?)(?=\\s*(?:\\.|,| and its | plus |$))';

/**
 * La parte variabile di forza e costituzione, come `{ power, toughness }`.
 * Ogni campo resta `undefined` quando l'abilità non è riconosciuta. `null`
 * quando la carta non ha statistiche variabili.
 */
export function dynamicStatsFor(card, player, state) {
    const power = printedStatParts(card?.power);
    const toughness = printedStatParts(card?.toughness);
    if (!power?.dynamic && !toughness?.dynamic) return null;
    const text = testoNormalizzato(card);
    const values = {};

    const entrambe = text.match(new RegExp(`power and toughness are each equal to ${NUMERO_DI}`));
    if (entrambe) {
        const valore = conta(entrambe[1], player, state);
        if (valore !== null) { values.power = valore; values.toughness = valore; }
    }
    if (values.power === undefined) {
        const soloPotenza = text.match(new RegExp(`power is equal to ${NUMERO_DI}`));
        if (soloPotenza) {
            const valore = conta(soloPotenza[1], player, state);
            if (valore !== null) values.power = valore;
        }
    }
    // «… and its toughness is equal to that number plus 1» (Tarmogoyf).
    if (values.toughness === undefined && values.power !== undefined) {
        const piu = text.match(/toughness is equal to that number plus (\d+)/);
        if (piu) values.toughness = values.power + Number(piu[1]);
        else if (/toughness is equal to that number\b/.test(text)) values.toughness = values.power;
    }
    if (values.toughness === undefined) {
        const soloCostituzione = text.match(new RegExp(`toughness is equal to ${NUMERO_DI}`));
        if (soloCostituzione) {
            const valore = conta(soloCostituzione[1], player, state);
            if (valore !== null) values.toughness = valore;
        }
    }

    // Il motore somma parte fissa e variabile: qui si toglie la parte già
    // stampata, così «1+*» non conta due volte il +1.
    return {
        power: values.power === undefined ? undefined : values.power - (power?.fixed ?? 0),
        toughness: values.toughness === undefined ? undefined : values.toughness - (toughness?.fixed ?? 0)
    };
}
