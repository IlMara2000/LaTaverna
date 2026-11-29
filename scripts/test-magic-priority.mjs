#!/usr/bin/env node
/**
 * SMOKE TEST DEI PULSANTI IN MANO (tavolo Magic)
 *
 * Gioca una vera partita contro il Bot e campiona il tavolo dieci volte al
 * secondo per controllare una regola sola, quella che si era rotta in silenzio:
 *
 *  - con la priorità al Bot nessun «Gioca terra»/«Lancia» in mano è abilitato
 *    (il motore li rifiuterebbe, quindi il pulsante non deve invitare a toccarli);
 *  - «Rispondi» compare solo quando c'è con cosa pagare: almeno una Foresta
 *    stappata o una riserva di mana non vuota. Prima compariva appena avevi la
 *    priorità e il tocco finiva in «Mana insufficiente o colori errati».
 *
 * Il campione non è un'istantanea: la priorità passa al Bot a ogni tua mossa, e
 * la finestra sbagliata dura poche centinaia di millisecondi. Se il test non
 * vede né pulsanti con la priorità al Bot né un solo «Rispondi», esce con 1
 * dicendo che la regola non è stata messa alla prova: un verde non deve
 * significare «non ho guardato».
 *
 *   npm run test:priority
 *   BASE=http://localhost:3000 npm run test:priority
 *
 * Se la porta indicata non serve i sorgenti (tipico con `npm run serve`, che
 * espone la build statica) il test si accende un Vite suo su una porta libera e
 * lo spegne all'uscita. Il mazzo è finto ma valido: nessun account, nessuna
 * rete, nessuna carta scaricata.
 */
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { serveSorgenti, serverTemporaneo } from './lib/dev-server.mjs';

const radice = join(dirname(fileURLToPath(import.meta.url)), '..');
const browser = process.env.AGENT_BROWSER || 'agent-browser';
const sessione = `magic-priority-${process.pid}`;
let base = (process.env.BASE || 'http://localhost:3000').replace(/\/+$/, '');

// Quanto dura la partita campionata e ogni quanto si guarda il tavolo. La
// finestra della priorità al Bot si apre dopo ogni mossa: 90 ms la vedono.
const DURATA_MS = 60000;
const CAMPIONE_MS = 90;

const esegui = (...argomenti) => {
    try {
        return execFileSync(browser, ['--session', sessione, ...argomenti], {
            cwd: radice, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe']
        });
    } catch (errore) {
        const dettaglio = String(errore.stderr || errore.message || '').trim().split('\n').slice(-2).join(' ');
        throw new Error(`${browser} ${argomenti[0]} non riuscito: ${dettaglio}`);
    }
};

// `agent-browser eval` stampa il risultato come JSON: un oggetto così com'è, o
// una stringa che contiene JSON (quando la pagina fa `JSON.stringify`).
const leggi = uscita => {
    const testo = String(uscita).trim();
    let valore;
    try {
        valore = JSON.parse(testo);
    } catch {
        const inizio = testo.indexOf('{');
        const fine = testo.lastIndexOf('}');
        if (inizio < 0 || fine <= inizio) throw new Error(`la pagina non ha restituito JSON: ${testo.slice(0, 200)}`);
        valore = JSON.parse(testo.slice(inizio, fine + 1));
    }
    return typeof valore === 'string' ? JSON.parse(valore) : valore;
};

const valuta = codice => leggi(esegui('eval', codice));

/* ── mazzo di prova ───────────────────────────────────────────────────────── */

// 100 carte tutte verdi: terre per pagare, istantanee da un mana per avere una
// risposta in mano, e qualche creatura perché il Bot non chiuda la partita
// prima che il campione abbia visto qualcosa.
const ARTE = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='488' height='680'%3E%3Crect width='488' height='680' fill='%23241a38'/%3E%3C/svg%3E";

const carta = (id, nome, typeLine, extra = {}) => ({
    id, name: nome, typeLine, image: ARTE, manaCost: extra.manaCost || '',
    oracleText: extra.oracleText || '', power: extra.power ?? '', toughness: extra.toughness ?? '',
    keywords: extra.keywords || [], colors: extra.colors || [], colorIdentity: extra.colorIdentity || [],
    cmc: extra.cmc || 0, producedMana: extra.producedMana || [], rarity: 'common', set: 'prova'
});

const NOME_TERRA = 'Foresta di Prova';

const MAZZO_PROVA = () => {
    const comandante = carta('prova-comandante', 'Guardiano di Prova', 'Legendary Creature — Treefolk', {
        manaCost: '{2}{G}', power: '2', toughness: '4',
        colors: ['G'], colorIdentity: ['G'], cmc: 3
    });
    const terra = carta('prova-foresta', NOME_TERRA, 'Basic Land — Forest', {
        colorIdentity: ['G'], producedMana: ['G'], oracleText: '{T}: Add {G}.'
    });
    const istantanee = Array.from({ length: 40 }, (_, indice) => carta(`prova-istantanea-${indice}`, `Istantanea ${indice + 1}`, 'Instant', {
        manaCost: '{G}', colors: ['G'], colorIdentity: ['G'], cmc: 1,
        oracleText: 'Target creature gets +3/+3 until end of turn.'
    }));
    const creature = Array.from({ length: 23 }, (_, indice) => carta(`prova-creatura-${indice}`, `Bestia ${indice + 1}`, 'Creature — Beast', {
        manaCost: '{1}{G}', power: '2', toughness: '2', colors: ['G'], colorIdentity: ['G'], cmc: 2
    }));
    const collezione = [comandante, terra, ...istantanee, ...creature];
    const mazzo = {
        id: 'prova-mazzo', name: 'Mazzo di prova', isPublic: false,
        commanders: [comandante.id],
        cards: [
            { cardId: terra.id, quantity: 36 },
            ...istantanee.map(c => ({ cardId: c.id, quantity: 1 })),
            ...creature.map(c => ({ cardId: c.id, quantity: 1 }))
        ]
    };
    // La cache dei dettagli evita la richiesta a Scryfall: `hydrateCards` la usa
    // quando ha già immagine, forza e parole chiave.
    const cache = Object.fromEntries(collezione.map(c => [c.id, {
        power: c.power, toughness: c.toughness, keywords: c.keywords, colors: c.colors,
        colorIdentity: c.colorIdentity, producedMana: c.producedMana, cmc: c.cmc,
        typeLine: c.typeLine, manaCost: c.manaCost, oracleText: c.oracleText, name: c.name, image: c.image
    }]));
    return { collezione, mazzo, cache };
};

const scriviMazzo = () => {
    const { collezione, mazzo, cache } = MAZZO_PROVA();
    const esito = valuta(`(() => {
        localStorage.setItem('taverna_magic_collection_v1', ${JSON.stringify(JSON.stringify(collezione))});
        localStorage.setItem('taverna_magic_decks_v1', ${JSON.stringify(JSON.stringify([mazzo]))});
        localStorage.setItem('taverna_magic_card_details_v1', ${JSON.stringify(JSON.stringify(cache))});
        localStorage.setItem('taverna_magic_match_deck', ${JSON.stringify(mazzo.id)});
        return JSON.stringify({ mazzi: JSON.parse(localStorage.getItem('taverna_magic_decks_v1')).length });
    })()`);
    if (esito.mazzi !== 1) throw new Error(`mazzo di prova non salvato (mazzi: ${esito.mazzi})`);
};

/* ── preparazione della partita dentro la pagina ──────────────────────────── */

const PREPARA = `(async () => {
    const attendi = ms => new Promise(r => setTimeout(r, ms));
    const q = s => document.querySelector(s);
    const attesa = async (selettore, limite = 25000) => {
        const fine = Date.now() + limite;
        while (Date.now() < fine) { if (q(selettore)) return true; await attendi(200); }
        return false;
    };
    const avviabile = await attesa('[data-start-bot]');
    q('[data-start-bot]')?.click();
    const mulligan = await attesa('[data-mulligan="keep"]');
    q('[data-mulligan="keep"]')?.click();
    const mano = await attesa('.mt-hand', 30000);
    const priorita = await attesa('.mt-priority', 30000);
    return JSON.stringify({
        avviabile, mulligan, mano, priorita,
        avviso: (q('#play-notice')?.textContent || '').trim().slice(0, 80)
    });
})()`;

/* ── campione: invarianti e copertura, dentro la pagina ───────────────────── */

// Il pilota tiene la mano leggera (una terra a turno, tre magie in tutto) così
// le Foreste restano stappate e le istantanee in mano: senza mana aperto la
// regola di «Rispondi» non si potrebbe mettere alla prova.
const CAMPIONE = `(() => {
    if (window.__priorita) return 'gia avviato';
    const attendi = ms => new Promise(r => setTimeout(r, ms));
    const q = s => document.querySelector(s);
    const qa = s => [...document.querySelectorAll(s)];
    const avviso = () => (q('#play-notice')?.textContent || '').trim();
    const R = window.__priorita = {
        campioni: 0, prioritaSua: 0, prioritaSuaConPulsanti: 0, apertiConPrioritaMia: 0,
        risposteViste: 0, risposteRifiutate: 0, risposte: [],
        violazioni: [], risposteSenzaMana: [], turni: 0, fine: ''
    };

    // Una Foresta stappata sul campo o una riserva non vuota: sono le due sole
    // fonti con cui il motore può pagare un'instantanea da {G} di questo mazzo.
    const manaAperto = () => {
        const foreste = qa('.mt-field--own .mt-card')
            .filter(el => /^${NOME_TERRA}/.test(el.getAttribute('aria-label') || '') && !el.classList.contains('is-tapped'))
            .length;
        return foreste > 0 || Boolean(q('.mp-mana__pool'));
    };

    const campiona = () => {
        const prio = q('.mt-priority');
        if (!prio) return null;
        const mia = prio.dataset.mine === 'true';
        const pulsanti = qa('[data-play]');
        const aperti = pulsanti.filter(b => !b.disabled);
        const rispondi = qa('[data-respond]');
        R.campioni += 1;
        if (mia) {
            if (aperti.length) R.apertiConPrioritaMia += 1;
        } else {
            R.prioritaSua += 1;
            if (pulsanti.length) R.prioritaSuaConPulsanti += 1;
            if (aperti.length && R.violazioni.length < 6) {
                R.violazioni.push(aperti.map(b => b.textContent.trim()).slice(0, 3));
            }
        }
        if (rispondi.length && !manaAperto() && R.risposteSenzaMana.length < 6) {
            R.risposteSenzaMana.push({
                quante: rispondi.length,
                turnoMio: Boolean(q('[data-phase]')),
                avviso: avviso().slice(0, 60)
            });
        }
        return { mia, pulsanti: pulsanti.length, aperti: aperti.length, rispondi: rispondi.length };
    };

    const clicca = el => { if (!el || el.disabled) return false; el.click(); return true; };
    const campionatore = setInterval(campiona, ${CAMPIONE_MS});

    (async () => {
        const scadenza = Date.now() + ${DURATA_MS};
        let firma = '', fermo = Date.now(), lanci = 0, eraMio = false;
        while (Date.now() < scadenza) {
            if (/PARTITA CONCLUSA/.test(document.body.innerText)) { R.fine = 'partita'; break; }
            const mio = Boolean(q('[data-phase]'));
            if (mio && !eraMio) R.turni += 1;
            eraMio = mio;
            const ora = [mio, q('.mt-priority')?.textContent, qa('.mt-card').length, avviso(), qa('[data-respond]').length].join('|');
            if (ora !== firma) { firma = ora; fermo = Date.now(); }
            else if (Date.now() - fermo > 25000) { R.fine = 'stallo'; break; }

            campiona();

            // Scarto di fine turno: prima le carte scelte, poi la conferma.
            if (q('[data-confirm-discard]')) {
                const conferma = q('[data-confirm-discard]');
                if (!conferma.disabled) { clicca(conferma); await attendi(500); continue; }
                if (clicca(qa('[data-discard]').find(b => b.textContent.trim() === 'Scarta'))) { await attendi(250); continue; }
            }

            // La risposta si prova davvero: un pulsante che il motore rifiuta è
            // proprio il sintomo che questo test deve intercettare.
            const rispondi = qa('[data-respond]')[0];
            if (rispondi) {
                const prima = avviso();
                const manoPrima = qa('.mt-hand .mt-card').length;
                rispondi.click();
                R.risposteViste += 1;
                await attendi(1100);
                const dopo = avviso();
                if (/Mana insufficiente/i.test(dopo)) R.risposteRifiutate += 1;
                R.risposte.push({
                    prima: prima.slice(0, 50), dopo: dopo.slice(0, 50),
                    mano: manoPrima + '→' + qa('.mt-hand .mt-card').length
                });
                continue;
            }

            if (q('[data-declare-block]')) {
                const rifiutato = /non pu(ò|o) bloccare|volare|minaccia/i.test(avviso());
                const attaccanti = [...new Set(qa('[data-block-with]').map(b => b.dataset.blockWith))];
                if (rifiutato) {
                    for (const b of qa('[data-block-with]').filter(x => x.classList.contains('is-marked'))) { b.click(); await attendi(80); }
                } else if (attaccanti[0]) {
                    const scelte = () => qa('[data-block-with]').filter(b => b.dataset.blockWith === attaccanti[0]);
                    const primaScelta = scelte()[0];
                    if (primaScelta) { clicca(scelte().find(b => b.dataset.blocker === primaScelta.dataset.blocker)); await attendi(150); }
                }
                if (clicca(q('[data-declare-block]'))) { await attendi(800); continue; }
            }

            if (mio) {
                const aperti = qa('[data-play]').filter(b => !b.disabled);
                const terra = aperti.find(b => /Gioca terra/.test(b.textContent));
                if (terra) { clicca(terra); await attendi(450); continue; }
                // Due magie in tutto: le terre avanzate devono restare aperte.
                const magia = lanci < 2 ? aperti.find(b => /Lancia/.test(b.textContent)) : null;
                if (magia) { clicca(magia); lanci += 1; await attendi(650); continue; }
            }

            if (q('[data-resolve-combat]')) { clicca(q('[data-resolve-combat]')); await attendi(700); continue; }
            if (clicca(q('[data-pass-priority]'))) { await attendi(300); continue; }
            if (clicca(q('[data-phase]'))) { await attendi(350); continue; }
            await attendi(200);
        }
        clearInterval(campionatore);
        campiona();
        R.fine = R.fine || 'tempo';
    })();

    return 'avviato';
})()`;

/* ── giro completo ────────────────────────────────────────────────────────── */

const server = serverTemporaneo({ radice, portaIniziale: 4340 });
const chiudiBrowser = () => { try { esegui('close'); } catch { /* nessuna sessione aperta */ } };

const stampa = report => {
    console.log('\nPULSANTI IN MANO — tavolo Magic\n');
    console.log(`  campioni del tavolo            ${report.campioni}`);
    console.log(`  priorità al Bot                ${report.prioritaSua} (con pulsanti in mano: ${report.prioritaSuaConPulsanti})`);
    console.log(`  pulsanti accesi con priorità   ${report.apertiConPrioritaMia}`);
    console.log(`  «Rispondi» visti / rifiutati   ${report.risposteViste} / ${report.risposteRifiutate}`);
    console.log(`  turni del giocatore            ${report.turni}`);
    console.log(`  fine                           ${report.fine}`);
};

const controlla = report => {
    const problemi = [];
    if (report.campioni < 10) {
        problemi.push(`il tavolo ha prodotto ${report.campioni} campioni: la partita non è partita`);
    }
    if (!report.prioritaSuaConPulsanti) {
        problemi.push('mai vista la priorità al Bot con pulsanti in mano: la regola dei pulsanti spenti non è stata messa alla prova');
    }
    for (const violazione of report.violazioni) {
        problemi.push(`con la priorità al Bot questi pulsanti erano accesi: ${violazione.join(' · ')}`);
    }
    if (!report.risposteViste) {
        problemi.push('nessun «Rispondi» osservato: la regola del mana aperto non è stata messa alla prova');
    }
    for (const caso of report.risposteSenzaMana) {
        problemi.push(`«Rispondi» comparso senza mana aperto (${caso.quante} pulsanti, turno mio: ${caso.turnoMio})`);
    }
    for (const rifiuto of report.risposte.filter(r => /Mana insufficiente/i.test(r.dopo))) {
        problemi.push(`«Rispondi» rifiutato dal motore: «${rifiuto.dopo}» (prima: «${rifiuto.prima}») — mano ${rifiuto.mano}`);
    }
    return problemi;
};

const eseguiTutto = async () => {
    if (!(await serveSorgenti(base))) {
        console.log(`Nessun dev server con i sorgenti su ${base}: ne avvio uno temporaneo.`);
        base = await server.avvia();
    }
    console.log(`Tavolo Magic: una partita contro il Bot, ${Math.round(DURATA_MS / 1000)}s di campione su ${base}`);

    esegui('set', 'viewport', '1280', '800');
    esegui('open', `${base}/magic/partita`);
    scriviMazzo();
    esegui('reload');
    esegui('wait', '--load', 'load');

    const preparazione = valuta(PREPARA);
    if (!preparazione.mano || !preparazione.priorita) {
        throw new Error(`partita non avviata (avviabile: ${preparazione.avviabile}, mulligan: ${preparazione.mulligan}, mano: ${preparazione.mano}, priorità: ${preparazione.priorita}) «${preparazione.avviso}»`);
    }

    esegui('eval', CAMPIONE);
    let report = null;
    for (let giro = 0; giro < Math.ceil(DURATA_MS / 1000) + 60; giro++) {
        await new Promise(risolvi => setTimeout(risolvi, 1000));
        report = valuta('JSON.stringify(window.__priorita || null)');
        if (report && report.fine) break;
    }
    if (!report) throw new Error('la pagina non ha campionato il tavolo: nessun dato da window.__priorita');

    stampa(report);
    const problemi = controlla(report);
    if (problemi.length) {
        for (const problema of problemi) console.log(`ERRORE · ${problema}`);
        console.log(`\n${problemi.length} controlli falliti.`);
        process.exitCode = 1;
        return;
    }
    console.log('\nNessun pulsante in mano acceso fuori dalla propria priorità, e «Rispondi» solo con mana aperto.');
};

try {
    await eseguiTutto();
} catch (errore) {
    console.error(`\nSmoke test non eseguito: ${errore.message}`);
    process.exitCode = 1;
} finally {
    chiudiBrowser();
    await server.ferma();
}
