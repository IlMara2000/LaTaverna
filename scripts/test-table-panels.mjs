#!/usr/bin/env node
/**
 * MISURA DEI PANNELLI DEI TAVOLI DI CARTE
 *
 * I test di impaginazione esistenti coprono la scheda carta e il tavolo Magic:
 * i dialoghi dei minigiochi venivano misurati a mano, giocando una smazzata, e
 * per questo tre bug di altezza sono arrivati in produzione uno dopo l'altro.
 * Qui si misura il dialog di Scopa — l'unico <dialog> in top layer dei tavoli,
 * quindi l'unico che sta nel viewport del telefono invece che nel palco
 * ruotato — in due stati: l'aiuto (testo lungo, può scorrere) e il risultato
 * della smazzata (deve stare intero).
 *
 *   npm run test:panels
 *   BASE=http://localhost:3000 npm run test:panels
 *
 * Se la porta indicata non serve i sorgenti il test si accende un Vite suo,
 * come gli altri test di misura. Esce con codice 1 se, a una delle misure:
 *  - il dialog esce dal viewport o non è aperto;
 *  - un elemento esce dal riquadro del dialog;
 *  - un testo scende sotto i 10 px (docs/game-design-taverna.md, "Soglie
 *    misurate, non percepite": mai sotto 10 px a 390x844);
 *  - nel risultato il contenuto richiede scroll interno al dialog.
 *
 * Scala 40 e Solitario non sono <dialog> ma `section` dentro il palco ruotato:
 * la loro altezza si misura sullo stage, e table-landscape.css lo dichiara.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { attendi, collegaCdp, creaBrowser, emulaTelefono, emulaTocco } from './lib/browser-cdp.mjs';
import { serveSorgenti, serverTemporaneo } from './lib/dev-server.mjs';

const radice = join(dirname(fileURLToPath(import.meta.url)), '..');
let base = (process.env.BASE || '').replace(/\/+$/, '');
const server = serverTemporaneo({ radice, portaIniziale: 4380 });

// Soglia del documento di game design: nessun testo di gioco sotto 10 px.
const TESTO_MINIMO = 10;
const TOLLERANZA = 1; // un pixel di arrotondamento sui rect

const MISURE = [
    { nome: 'verticale 390x844', w: 390, h: 844 },
    { nome: 'verticale 360x780', w: 360, h: 780 },
    { nome: 'orizzontale 844x390', w: 844, h: 390 }
];

const browser = creaBrowser({ radice, nome: 'table-panels' });
let cdp = null;
const errori = [];
const righe = [];

const clicca = selettore => cdp.valuta(`(() => {
    const elemento = document.querySelector(${JSON.stringify(selettore)});
    if (!elemento) return false;
    elemento.click();
    return true;
})()`);

// Misura il dialog aperto: posizione, scroll interno, elementi fuori e testo
// più piccolo visibile. Il minimo si calcola solo sui nodi di testo, così i
// contenitori senza testo non falsano la soglia.
const MISURA_DIALOG = `(() => {
    const dialog = document.querySelector('.scopa-dialog');
    if (!dialog || !dialog.open) return { errore: 'dialog non aperto' };
    const riquadro = dialog.getBoundingClientRect();
    const visibile = elemento => {
        const stile = getComputedStyle(elemento);
        if (stile.display === 'none' || stile.visibility === 'hidden' || Number(stile.opacity) === 0) return false;
        const rect = elemento.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    };
    const fuori = [];
    let minimo = { px: 999, testo: '' };
    for (const elemento of dialog.querySelectorAll('*')) {
        if (!visibile(elemento)) continue;
        const rect = elemento.getBoundingClientRect();
        // In orizzontale e fuori dal viewport: questi restano errori anche
        // quando lo scroll interno è ammesso.
        if (rect.left < riquadro.left - ${TOLLERANZA} || rect.right > riquadro.right + ${TOLLERANZA}
            || rect.top < riquadro.top - ${TOLLERANZA}) {
            fuori.push(elemento.tagName.toLowerCase() + '.' + String(elemento.className || '').split(' ')[0]);
        }
        const testo = [...elemento.childNodes]
            .filter(nodo => nodo.nodeType === 3 && nodo.textContent.trim())
            .map(nodo => nodo.textContent.trim()).join(' ');
        if (!testo) continue;
        const px = parseFloat(getComputedStyle(elemento).fontSize);
        if (px < minimo.px) minimo = {
            px: Math.round(px * 10) / 10, testo: testo.slice(0, 30),
            chi: elemento.tagName.toLowerCase() + '.' + String(elemento.className || '').split(' ')[0]
        };
    }
    return {
        htmlClass: document.documentElement.className,
        radice: getComputedStyle(document.documentElement).fontSize,
        viewport: { w: innerWidth, h: innerHeight },
        riquadro: {
            w: Math.round(riquadro.width), h: Math.round(riquadro.height),
            top: Math.round(riquadro.top), bottom: Math.round(riquadro.bottom)
        },
        maxHeight: getComputedStyle(dialog).maxHeight,
        scroll: {
            altezza: dialog.scrollHeight, visibile: dialog.clientHeight,
            larghezza: dialog.scrollWidth, larghezzaVisibile: dialog.clientWidth
        },
        fuori, minimo
    };
})()`;

const misuraDialogo = async (stato, { w, h, nome }, { consentiScroll }) => {
    await emulaTelefono(cdp, { w, h });
    await attendi(500);
    const dati = await cdp.valuta(MISURA_DIALOG);
    if (dati.errore) {
        errori.push(`${stato} ${nome}: ${dati.errore}`);
        return;
    }
    const { riquadro, scroll, fuori, minimo } = dati;
    const problemi = [];
    if (dati.viewport.w !== w || dati.viewport.h !== h) problemi.push(`viewport ${dati.viewport.w}x${dati.viewport.h}`);
    if (riquadro.top < -TOLLERANZA || riquadro.bottom > h + TOLLERANZA) problemi.push(`fuori dal viewport (${riquadro.top}–${riquadro.bottom})`);
    if (fuori.length) problemi.push(`${fuori.length} elementi fuori (${fuori.slice(0, 3).join(', ')})`);
    if (minimo.px < TESTO_MINIMO) problemi.push(`testo ${minimo.px}px («${minimo.testo}»)`);
    if (!consentiScroll && (scroll.altezza > scroll.visibile + TOLLERANZA || scroll.larghezza > scroll.larghezzaVisibile + TOLLERANZA)) {
        problemi.push(`scroll interno ${scroll.altezza}/${scroll.visibile}`);
    }
    righe.push({
        stato, nome,
        dialog: `${riquadro.w}x${riquadro.h} @${riquadro.top}`,
        maxHeight: dati.maxHeight,
        scroll: `${scroll.altezza}/${scroll.visibile}`,
        testo: `${minimo.px}px`,
        problemi
    });
    if (problemi.length) errori.push(`${stato} ${nome}: ${problemi.join('; ')}`);
    if (process.env.DETTAGLI) {
        console.log(`   ${stato} ${nome}: html="${dati.htmlClass}" radice=${dati.radice} minimo=${minimo.px}px su ${minimo.chi} (${scroll.larghezza}/${scroll.larghezzaVisibile} in larghezza)`);
    }
};

// Una smazzata vera: si clicca la presa o la carta finché il risultato arriva.
// Non si inietta il markup, così il test misura quello che il gioco disegna.
const AVANZA = `(() => {
    const dialog = document.querySelector('.scopa-dialog');
    if (dialog?.open && dialog.querySelector('.scopa-result-table')) return 'risultato';
    if (dialog?.open) return 'dialog';
    const scelta = document.querySelector('.scopa-capture-choice:not(:disabled)')
        || document.querySelector('.scopa-player-hand [data-hand-index]:not(:disabled)');
    if (!scelta) return 'attesa';
    scelta.click();
    return 'clic';
})()`;

const giocaFinoAlRisultato = async () => {
    const tetto = Date.now() + 90_000;
    while (Date.now() < tetto) {
        const esito = await cdp.valuta(AVANZA);
        if (esito === 'risultato') return true;
        await attendi(300);
    }
    return false;
};

const stampa = () => {
    const colonne = ['stato', 'misura', 'dialog', 'max-height', 'scroll', 'testo min'];
    const larghezze = colonne.map(titolo => Math.max(titolo.length, ...righe.map(riga => String(riga[titolo === 'misura' ? 'nome' : titolo === 'testo min' ? 'testo' : titolo === 'max-height' ? 'maxHeight' : titolo]).length)));
    const riga = valori => valori.map((valore, i) => String(valore).padEnd(larghezze[i])).join('  ');
    console.log(riga(colonne));
    console.log(riga(larghezze.map(n => '-'.repeat(n))));
    for (const dato of righe) {
        console.log(riga([dato.stato, dato.nome, dato.dialog, dato.maxHeight, dato.scroll, dato.testo])
            + (dato.problemi.length ? `  ← ${dato.problemi.join('; ')}` : ''));
    }
};

const main = async () => {
    if (!(await serveSorgenti(base))) base = await server.avvia();
    cdp = await collegaCdp(browser.apri(`${base}/carte/giochi`));
    await emulaTocco(cdp);
    await attendi(1200);

    // Il banner cookie copre i comandi: si accetta, come farebbe una persona.
    await clicca('[data-consent="accept"]');

    if (!(await clicca('[data-launch-game="scopa"]'))) throw new Error('gioco Scopa non trovato in /carte/giochi');
    await attendi(800);

    // 1. Aiuto: testo lungo, lo scroll interno è ammesso.
    if (!(await clicca('[data-action="help"]'))) throw new Error('pulsante aiuto di Scopa non trovato');
    await attendi(500);
    for (const misura of MISURE) await misuraDialogo('aiuto', misura, { consentiScroll: true });
    await clicca('[data-action="close-dialog"]');
    await attendi(300);

    // 2. Risultato: deve stare intero in ogni misura.
    if (!(await clicca('[data-action="start"]'))) throw new Error('pulsante «GIOCA A SCOPA» non trovato');
    await attendi(600);
    if (!(await giocaFinoAlRisultato())) throw new Error('la smazzata non è arrivata al risultato entro 90s');
    for (const misura of MISURE) await misuraDialogo('risultato', misura, { consentiScroll: false });
};

let uscita = 0;
try {
    await main();
} catch (errore) {
    console.error(`\nTest interrotto: ${errore.message}`);
    uscita = 1;
} finally {
    if (righe.length) {
        console.log('');
        stampa();
    }
    cdp?.chiudi();
    browser.chiudi();
    await server.ferma();
    if (errori.length) {
        console.error(`\n${errori.length} problemi:`);
        for (const errore of errori) console.error(` - ${errore}`);
        uscita = 1;
    } else if (righe.length) {
        console.log('\nPannelli dentro il viewport, sopra i 10 px, senza scroll interno.');
    }
}
process.exit(uscita);
