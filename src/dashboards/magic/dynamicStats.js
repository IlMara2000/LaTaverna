// Forza e costituzione definite da un'abilità della carta (CR 208.2), cioè i
// valori stampati «*», «1+*» e «*+1».
//
// Il motore non è un interprete completo delle regole: qui si leggono i modelli
// di testo più comuni — carte in mano, cimiteri (anche per tipo di carta),
// permanenti che controlli, totale di vita, forza più alta fra le creature che
// controlli, creature sul campo di battaglia. Il risultato è la parte
// **variabile**: quella fissa resta stampata («1+*» aggiunge 1 al conteggio).
//
// Ciò che non è riconosciuto non viene inventato: la statistica resta senza
// valore calcolato e `printedStats.statValue` applica il minimo (costituzione
// almeno 1), così una creatura «*» non è 0/0.

import { printedStatParts, statValue } from './printedStats.js';

const TIPI_CARTA = ['creature', 'instant', 'sorcery', 'artifact', 'enchantment', 'land', 'planeswalker', 'battle'];

const CREATURA = /\bcreature\b/i;
const ISTANTANEO_O_STREGONERIA = /\b(?:instant|sorcery)\b/i;

const campo = player => player?.battlefield || [];
const cimitero = player => player?.graveyard || [];
const typeLine = card => String(card?.typeLine || '');

/** Quanti tipi di carta distinti ci sono in un mucchio di carte (Tarmogoyf). */
function tipiFraCarte(carte) {
    const tipi = new Set();
    for (const card of carte) {
        const line = typeLine(card).toLowerCase();
        for (const tipo of TIPI_CARTA) if (line.includes(tipo)) tipi.add(tipo);
    }
    return tipi.size;
}

/** I cimiteri di tutti i giocatori, e i permanenti di tutti i campi. */
const cimiteriTutti = state => (state.players || []).flatMap(id => cimitero(state.playersData?.[id]));
const permanentiTutti = state => (state.players || []).flatMap(id => campo(state.playersData?.[id]));

/** Quante carte del mucchio corrispondono al filtro (senza filtro: tutte). */
const contaCarte = (carte, filtro) => carte.filter(card => !filtro || filtro.test(typeLine(card))).length;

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

/** I permanenti, fra quelli dati, che corrispondono al sostantivo. */
function contaControllati(nome, carte) {
    const forme = formeDelTipo(nome);
    if (forme.includes('permanent')) return carte.length;
    const modello = new RegExp(`\\b(?:${forme.map(escapeRegExp).join('|')})\\b`, 'i');
    return carte.filter(card => modello.test(typeLine(card))).length;
}

/**
 * La forza più alta fra le altre creature che controlli. La carta stessa è
 * esclusa: è il valore che stiamo calcolando, quindi non può contarsi.
 */
function potenzaMaggiore(player, esclusa) {
    // La forza effettiva, come la conta il motore: stampata più i bonus.
    const potenze = campo(player).filter(card => card !== esclusa).map(card => statValue(card, 'power')
        + (card?.counters?.plusOne || 0) + (card?.turnBoost?.power || 0) + (card?.anthemBoost?.power || 0));
    return Math.max(0, ...potenze);
}

/**
 * Il conteggio descritto dalla frase («cards in your hand», «forests you
 * control», …), oppure `null` se la frase non è un modello riconosciuto.
 */
function conta(frase, player, state, card) {
    const text = String(frase || '').trim();
    if (/^cards? in your hand$/.test(text)) return (player?.hand || []).length;
    if (/^cards? in your graveyard$/.test(text)) return cimitero(player).length;
    if (/^cards? in all graveyards$/.test(text)) return cimiteriTutti(state).length;
    if (/^cards? in all players' hands$/.test(text)) {
        return (state.players || []).flatMap(id => state.playersData?.[id]?.hand || []).length;
    }
    if (/^card types among cards in your graveyard$/.test(text)) return tipiFraCarte(cimitero(player));
    if (/^card types among cards in all graveyards$/.test(text)) return tipiFraCarte(cimiteriTutti(state));
    if (/^instant and sorcery cards? in your graveyard$/.test(text)) return contaCarte(cimitero(player), ISTANTANEO_O_STREGONERIA);
    if (/^instant and sorcery cards? in all graveyards$/.test(text)) return contaCarte(cimiteriTutti(state), ISTANTANEO_O_STREGONERIA);
    if (/^(?:other )?creature cards? in your graveyard$/.test(text)) return contaCarte(cimitero(player), CREATURA);
    if (/^(?:other )?creature cards? in all graveyards$/.test(text)) return contaCarte(cimiteriTutti(state), CREATURA);
    if (/^(?:other )?creatures? on the battlefield$/.test(text)) {
        const esclusa = /^other /.test(text) ? card : null;
        return permanentiTutti(state).filter(permanente => permanente !== esclusa && CREATURA.test(typeLine(permanente))).length;
    }
    if (/^the greatest power among (?:other )?creatures you control$/.test(text)) return potenzaMaggiore(player, card);
    const possesso = text.match(/^(other )?(.+?) you control$/);
    if (possesso) {
        const carte = possesso[1] ? campo(player).filter(permanente => permanente !== card) : campo(player);
        return contaControllati(possesso[2], carte);
    }
    return null;
}

// «… equal to X»: la frase finisce alla punteggiatura o alla proposizione
// successiva, non a metà del conteggio.
const VALORE = '([^.]+?)(?=\\s*(?:\\.|,| and its | plus |$))';

/**
 * Il valore dopo «equal to»: un conteggio, il totale di vita del giocatore o la
 * forza più alta fra le creature che controlla. `null` se non è riconosciuto.
 */
function valoreDi(frase, player, state, card) {
    const text = String(frase || '').trim().replace(/^the (?:total )?number of /, '');
    if (text === 'your life total') {
        const vita = Number(player?.life);
        return Number.isFinite(vita) ? vita : null;
    }
    return conta(text, player, state, card);
}

/**
 * La parte variabile di forza e costituzione, come `{ power, toughness }`.
 * Ogni campo resta `undefined` quando l'abilità non è riconosciuta. `null`
 * quando la carta non ha statistiche variabili.
 */
export function dynamicStatsFor(card, player, state) {
    const power = printedStatParts(card?.power);
    const toughness = printedStatParts(card?.toughness);
    if (!power?.dynamic && !toughness?.dynamic) return null;
    const text = String(card?.oracleText || '').toLowerCase();
    const values = {};

    const entrambe = text.match(new RegExp(`power and toughness are each equal to ${VALORE}`));
    if (entrambe) {
        const valore = valoreDi(entrambe[1], player, state, card);
        if (valore !== null) { values.power = valore; values.toughness = valore; }
    }
    if (values.power === undefined) {
        const soloPotenza = text.match(new RegExp(`power is equal to ${VALORE}`));
        if (soloPotenza) {
            const valore = valoreDi(soloPotenza[1], player, state, card);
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
        const soloCostituzione = text.match(new RegExp(`toughness is equal to ${VALORE}`));
        if (soloCostituzione) {
            const valore = valoreDi(soloCostituzione[1], player, state, card);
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
