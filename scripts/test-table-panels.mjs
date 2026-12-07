#!/usr/bin/env node
/**
 * MISURA DEI PANNELLI DEI TAVOLI DI CARTE
 *
 * I test di impaginazione esistenti coprono la scheda carta e il tavolo Magic:
 * i dialoghi dei minigiochi venivano misurati a mano, giocando, e per questo
 * tre bug di altezza sono arrivati in produzione uno dopo l'altro.
 *
 * I pannelli hanno due nature diverse e vanno misurati di conseguenza:
 *  - Scopa usa un <dialog> in top layer: non eredita la rotazione del tavolo,
 *    sta nel viewport del telefono e si misura su `innerWidth/innerHeight`;
 *  - Scala 40 e Solitario sono `section` dentro il palco ruotato: le loro
 *    misure sono quelle dello stage (390x844 diventa 844x390) e il pannello
 *    può starci solo se non richiede scroll.
 *
 *   npm run test:panels
 *   BASE=http://localhost:3000 npm run test:panels
 *
 * Esce con codice 1 se, a una delle misure:
 *  - il pannello non si apre o esce dallo schermo;
 *  - un elemento esce dal riquadro del pannello (in larghezza sempre, in
 *    altezza solo quando lo scroll interno non è ammesso);
 *  - un testo scende sotto i 10 px (docs/game-design-taverna.md, "Soglie
 *    misurate, non percepite");
 *  - il risultato di Scopa richiede scroll interno.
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
    { nome: 'verticale 375x667', w: 375, h: 667 },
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

// Misura un pannello aperto: posizione, scroll interno, elementi fuori e testo
// più piccolo visibile. Il minimo si calcola solo sui nodi di testo, così i
// contenitori senza testo non falsano la soglia.
const misuraPannello = (selettore, { w, h, nome }, { stato, consentiScroll }) => cdp.valuta(`(() => {
    const pannello = document.querySelector(${JSON.stringify(selettore)});
    if (!pannello) return { errore: 'pannello assente' };
    const nascosto = pannello.hidden || getComputedStyle(pannello).display === 'none';
    if (nascosto) return { errore: 'pannello chiuso' };
    const riquadro = pannello.getBoundingClientRect();
    if (!riquadro.width || !riquadro.height) return { errore: 'pannello senza dimensioni' };
    const visibile = elemento => {
        const stile = getComputedStyle(elemento);
        if (stile.display === 'none' || stile.visibility === 'hidden' || Number(stile.opacity) === 0) return false;
        const rect = elemento.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    };
    const fuori = [];
    let minimo = { px: 999, testo: '', chi: '' };
    for (const elemento of pannello.querySelectorAll('*')) {
        if (!visibile(elemento)) continue;
        const rect = elemento.getBoundingClientRect();
        // In orizzontale e sopra il bordo: errori sempre. Sotto il bordo solo
        // quando lo scroll interno non è ammesso (il test decide).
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
    const stile = getComputedStyle(pannello);
    return {
        htmlClass: document.documentElement.className,
        radice: getComputedStyle(document.documentElement).fontSize,
        viewport: { w: innerWidth, h: innerHeight },
        riquadro: {
            w: Math.round(riquadro.width), h: Math.round(riquadro.height),
            top: Math.round(riquadro.top), bottom: Math.round(riquadro.bottom)
        },
        maxHeight: stile.maxHeight,
        overflow: stile.overflowY,
        scroll: {
            altezza: pannello.scrollHeight, visibile: pannello.clientHeight,
            larghezza: pannello.scrollWidth, larghezzaVisibile: pannello.clientWidth
        },
        fuori, minimo
    };
})()`).then(dati => {
    if (dati.errore) {
        errori.push(`${stato} ${nome}: ${dati.errore}`);
        return;
    }
    const { riquadro, scroll, fuori, minimo } = dati;
    const problemi = [];
    // In un pannello ruotato il contenuto che scorre finisce, in coordinate di
    // pagina, "a sinistra" del riquadro: è normale. Il controllo elemento per
    // elemento vale quindi solo quando il pannello non scorre; quando scorre
    // resta il controllo dello scroll orizzontale, che è in coordinate sue.
    const scorre = scroll.altezza > scroll.visibile + TOLLERANZA;
    // Nel palco ruotato le misure del pannello sono dentro lo stage, quindi si
    // confrontano con lo stage (le due dimensioni si scambiano), non con il
    // viewport del telefono.
    const limiteAlto = Math.max(dati.viewport.w, dati.viewport.h);
    if (riquadro.top < -TOLLERANZA || riquadro.bottom > limiteAlto + TOLLERANZA) problemi.push(`fuori dal palco (${riquadro.top}–${riquadro.bottom})`);
    if (fuori.length && !(consentiScroll && scorre)) problemi.push(`${fuori.length} elementi fuori (${fuori.slice(0, 3).join(', ')})`);
    if (minimo.px < TESTO_MINIMO) problemi.push(`testo ${minimo.px}px («${minimo.testo}»)`);
    if (!consentiScroll && (scorre || scroll.larghezza > scroll.larghezzaVisibile + TOLLERANZA)) {
        problemi.push(`scroll interno ${scroll.altezza}/${scroll.visibile}`);
    }
    // Lo scroll orizzontale non è mai ammesso: vuol dire che una riga esce dal
    // pannello invece di andare a capo.
    if (scroll.larghezza > scroll.larghezzaVisibile + TOLLERANZA) {
        problemi.push(`scroll orizzontale ${scroll.larghezza}/${scroll.larghezzaVisibile}`);
    }
    righe.push({
        stato, nome,
        pannello: `${riquadro.w}x${riquadro.h} @${riquadro.top}`,
        maxHeight: dati.maxHeight,
        scroll: `${scroll.altezza}/${scroll.visibile}`,
        testo: `${minimo.px}px`,
        problemi
    });
    if (problemi.length) errori.push(`${stato} ${nome}: ${problemi.join('; ')}`);
    if (process.env.DETTAGLI) {
        console.log(`   ${stato} ${nome}: html="${dati.htmlClass}" ${riquadro.w}x${riquadro.h} max-height=${dati.maxHeight} overflow-y=${dati.overflow} minimo=${minimo.px}px su ${minimo.chi} (larghezza ${scroll.larghezza}/${scroll.larghezzaVisibile})`);
    }
});

// Apre il gioco e, se serve, avvia la partita. La pagina cookie va accettata
// una volta sola: senza, il banner copre i comandi.
const apriGioco = async (gioco, selettoreAvvio) => {
    await cdp.valuta(`document.querySelector('[data-consent="accept"]')?.click()`);
    if (!(await clicca(`[data-launch-game="${gioco}"]`))) throw new Error(`gioco ${gioco} non trovato in /carte/giochi`);
    await attendi(900);
    if (selettoreAvvio && !(await clicca(selettoreAvvio))) throw new Error(`avvio di ${gioco} non trovato (${selettoreAvvio})`);
    await attendi(800);
};

const tornaAiGiochi = async () => {
    await cdp.invia('Page.navigate', { url: `${base}/carte/giochi` });
    await attendi(1500);
};

// Una smazzata vera di Scopa: si clicca la presa o la carta finché il
// risultato arriva. Non si inietta il markup, così si misura quello che il
// gioco disegna.
const AVANZA_SCOPA = `(() => {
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
        const esito = await cdp.valuta(AVANZA_SCOPA);
        if (esito === 'risultato') return true;
        await attendi(300);
    }
    return false;
};

const stampa = () => {
    const chiavi = [['stato', 'stato'], ['misura', 'nome'], ['pannello', 'pannello'], ['max-height', 'maxHeight'], ['scroll', 'scroll'], ['testo min', 'testo']];
    const larghezze = chiavi.map(([titolo, chiave]) => Math.max(titolo.length, ...righe.map(riga => String(riga[chiave]).length)));
    const riga = valori => valori.map((valore, i) => String(valore).padEnd(larghezze[i])).join('  ');
    console.log(riga(chiavi.map(([titolo]) => titolo)));
    console.log(riga(larghezze.map(n => '-'.repeat(n))));
    for (const dato of righe) {
        console.log(riga(chiavi.map(([, chiave]) => dato[chiave]))
            + (dato.problemi.length ? `  ← ${dato.problemi.join('; ')}` : ''));
    }
};

const main = async () => {
    if (!(await serveSorgenti(base))) base = await server.avvia();
    cdp = await collegaCdp(browser.apri(`${base}/carte/giochi`));
    await emulaTocco(cdp);
    await attendi(1200);

    // --- Scopa: <dialog> in top layer -----------------------------------
    await apriGioco('scopa');
    if (!(await clicca('[data-action="help"]'))) throw new Error('pulsante aiuto di Scopa non trovato');
    await attendi(500);
    for (const misura of MISURE) {
        await emulaTelefono(cdp, { w: misura.w, h: misura.h });
        await attendi(500);
        await misuraPannello('.scopa-dialog', misura, { stato: 'scopa aiuto', consentiScroll: true });
    }
    await clicca('[data-action="close-dialog"]');
    await attendi(300);
    if (!(await clicca('[data-action="start"]'))) throw new Error('pulsante «GIOCA A SCOPA» non trovato');
    await attendi(600);
    if (!(await giocaFinoAlRisultato())) throw new Error('la smazzata di Scopa non è arrivata al risultato entro 90s');
    for (const misura of MISURE) {
        await emulaTelefono(cdp, { w: misura.w, h: misura.h });
        await attendi(500);
        await misuraPannello('.scopa-dialog', misura, { stato: 'scopa risultato', consentiScroll: false });
    }

    // --- Scala 40: aiuto e risultato, pannelli nel palco ruotato --------
    await tornaAiGiochi();
    await apriGioco('scala40');
    if (!(await clicca('[data-s40="help"]'))) throw new Error('pulsante aiuto di Scala 40 non trovato');
    await attendi(500);
    for (const misura of MISURE) {
        await emulaTelefono(cdp, { w: misura.w, h: misura.h });
        await attendi(600);
        await misuraPannello('[data-s40-help] .s40-panel', misura, { stato: 'scala40 aiuto', consentiScroll: true });
    }
    await clicca('[data-s40="help-close"]');
    await attendi(300);

    // --- Solitario: regole rapide ---------------------------------------
    await tornaAiGiochi();
    await apriGioco('solitario');
    if (!(await clicca('.solitario-control[data-action="help"]'))) throw new Error('pulsante aiuto di Solitario non trovato');
    await attendi(500);
    for (const misura of MISURE) {
        await emulaTelefono(cdp, { w: misura.w, h: misura.h });
        await attendi(600);
        await misuraPannello('#solitario-help .solitario-dialog', misura, { stato: 'solitario aiuto', consentiScroll: true });
    }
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
        console.log('\nPannelli dentro lo schermo, sopra i 10 px, senza scroll interno dove serve.');
    }
}
process.exit(uscita);
