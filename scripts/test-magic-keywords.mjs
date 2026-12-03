#!/usr/bin/env node
/**
 * MISURA DI STRISCIA E PANNELLO DELLE PAROLE CHIAVE SU TELEFONO TOUCH
 *
 * Riapre la verifica fatta a mano più volte su più telefoni emulati: gioca una
 * partita vera contro il Bot con il campo pieno di permanenti e misura, a
 * quattro misure di telefono in verticale, la striscia a un chip sulla carta e
 * l'elenco completo che si apre toccando il «+N».
 *
 *   npm run test:keywords
 *   BASE=http://localhost:3000 npm run test:keywords
 *
 * Emula un dispositivo touch (`pointer: coarse`, touch a 5 punti, viewport
 * mobile): con il puntatore fine il tavolo diventa un riquadro 16:9 e le regole
 * da telefono non entrano in gioco.
 *
 * Esce con codice 1 se, a una delle misure:
 *  - la striscia non occupa almeno l'85% della larghezza della carta, o non sta
 *    dentro la carta;
 *  - il chip della striscia scende sotto i 9 px di testo o viene troncato (a 92
 *    px di carta la striscia è larga 86 px e il chip «Volare» 33 px);
 *  - un permanente non ha la striscia o il «+N» con cui aprire l'elenco;
 *  - il pannello esce dallo schermo o supera i 260 px di larghezza;
 *  - il pannello copre la carta che si sta leggendo, o sta dal lato sbagliato
 *    (sopra se c'è posto, sotto se non c'è);
 *  - un chip dell'elenco scende sotto i 12 px, viene troncato o esce dal
 *    pannello (il senso dell'elenco è proprio leggere invece di accorciare);
 *  - con l'elenco aperto, dopo un paio di turni del bot il pannello si chiude
 *    da solo, cambia carta o finisce fuori dallo schermo.
 *
 * Il caso «senza spazio sopra» è giocato a parte: a finestra bassa il pannello
 * non ci sta sopra la carta e deve aprirsi sotto, con lo stesso margine, senza
 * finire fuori dallo schermo.
 *
 * Il mazzo è finto (100 carte, comandante compreso) e viene scritto in
 * localStorage: nessun account, Supabase o Scryfall, gira offline.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { attendi, collegaCdp, creaBrowser, emulaTelefono, emulaTocco } from './lib/browser-cdp.mjs';
import { serveSorgenti, serverTemporaneo } from './lib/dev-server.mjs';
import { carta, scriviMazzo } from './lib/mazzo-prova.mjs';

const radice = join(dirname(fileURLToPath(import.meta.url)), '..');
let base = (process.env.BASE || '').replace(/\/+$/, '');

// Sessione del browser: client CDP ed emulazione del telefono stanno nella
// libreria condivisa, come il mazzo finto, così i due test non divergono.
const sessioneBrowser = creaBrowser({ radice, nome: 'magic-keywords' });
const chiudiBrowser = sessioneBrowser.chiudi;

// Soglie in px CSS: sotto questi valori il testo non si legge più.
const SOGLIE = {
    quotaStriscia: 85,   // striscia / larghezza carta in % (93 a 92 px di carta)
    chipStriscia: 9,     // testo del chip sulla striscia (9 px, è il minimo del CSS)
    altezzaChip: 13,     // chip sulla striscia: 15 px con un tocco di 3 px sopra e sotto
    chipPannello: 12,    // testo dei chip nell'elenco (non proporzionale alla carta)
    altezzaChipPannello: 22, // chip dell'elenco: 24 px
    larghezzaPannello: 260,  // max-inline-size del pannello
    passo: 6,            // distanza fra pannello e carta, sopra o sotto
    scarto: 2            // tolleranza per arrotondamenti dei subpixel
};

const MISURE = [
    { nome: 'iPhone SE 1ª gen', w: 320, h: 568 },
    { nome: 'Android piccolo', w: 360, h: 640 },
    { nome: 'iPhone SE 2ª/3ª', w: 375, h: 667 },
    { nome: 'iPhone 14', w: 390, h: 844 }
];

// Caso opposto: finestra bassa, sopra la carta il pannello non ci sta e deve
// aprirsi sotto. La partita è la stessa, cambia solo l'altezza dell'area: si
// scende finché lo spazio sopra finisce davvero, così il caso non dipende
// dalla misura esatta con cui il tavolo decide dove sta la corsia.
const FINESTRA_BASSA = { nome: 'finestra bassa (sotto la carta)', w: 375, altezze: [430, 390, 350, 310, 280] };
const PERMANENTI = 7;
// Turni del bot con il pannello aperto: il giocatore continua a giocare con
// l'elenco a schermo, quindi deve restare agganciato alla stessa carta.
const TURNI_BOT = 2;

/* ── server di sviluppo ───────────────────────────────────────────────────── */

const server = serverTemporaneo({ radice, portaIniziale: 4360 });

/* ── mazzo di prova ───────────────────────────────────────────────────────── */


// 99 creature distinte a costo zero: ogni pescata entra subito, così il campo
// si riempie senza aspettare il mana. Con il comandante il mazzo è di 100
// carte, come pretende il controllo Commander. Parole chiave minuscole: sono
// quelle che il motore sa etichettare in italiano.
const MAZZO_PROVA = () => {
    const comandante = carta('kw-comandante', 'Comandante della Prova', 'Legendary Creature — Angel', {
        manaCost: '{3}{W}', power: '3', toughness: '3', keywords: ['flying'], oracleText: 'Flying',
        colors: ['W'], colorIdentity: ['W'], cmc: 4
    });
    const bestie = Array.from({ length: 99 }, (_, i) => carta(`kw-bestia-${i}`, `Bestia ${i + 1}`, 'Creature — Beast', {
        manaCost: '{0}', power: '2', toughness: '2', cmc: 0, colors: ['W'], colorIdentity: ['W'],
        keywords: ['flying', 'vigilance', 'trample', 'ward'],
        oracleText: 'Flying, vigilance, trample, ward {2}'
    }));
    const collezione = [comandante, ...bestie];
    const mazzo = {
        id: 'kw-mazzo', name: 'Mazzo parole chiave', isPublic: false,
        commanders: [comandante.id],
        cards: bestie.map(c => ({ cardId: c.id, quantity: 1 }))
    };
    const cache = Object.fromEntries(collezione.map(c => [c.id, {
        power: c.power, toughness: c.toughness, keywords: c.keywords, colors: c.colors,
        colorIdentity: c.colorIdentity, producedMana: c.producedMana, cmc: c.cmc,
        typeLine: c.typeLine, manaCost: c.manaCost, oracleText: c.oracleText, name: c.name, image: c.image
    }]));
    return { collezione, mazzo, cache };
};

/* ── letture nella pagina ─────────────────────────────────────────────────── */

const STRISCE = `(() => {
    const arrotonda = n => Math.round(n);
    const riquadro = el => {
        const b = el.getBoundingClientRect();
        return { x: arrotonda(b.x), y: arrotonda(b.y), w: arrotonda(b.width), h: arrotonda(b.height), r: arrotonda(b.right), b: arrotonda(b.bottom) };
    };
    const visibile = nodo => nodo && getComputedStyle(nodo).display !== 'none';
    return [...document.querySelectorAll('.mt-field--own [data-keywords]')].map(el => {
        const carta = el.closest('.mt-card');
        if (!carta) return null;
        const c = carta.getBoundingClientRect();
        const s = el.getBoundingClientRect();
        const stretto = el.querySelector('.mt-card__chips--narrow');
        const chip = stretto?.querySelector('.mt-card__keyword');
        const piu = stretto?.querySelector('.mt-card__keyword--more');
        const rr = nodo => { const b = nodo.getBoundingClientRect(); return { w: arrotonda(b.width), h: arrotonda(b.height) }; };
        return {
            formato: visibile(stretto) ? 'stretto' : visibile(el.querySelector('.mt-card__chips--wide')) ? 'largo' : 'nessuno',
            quota: Math.round(1000 * s.width / c.width) / 10,
            chip: chip ? {
                testo: chip.textContent.trim(), px: parseFloat(getComputedStyle(chip).fontSize),
                ...rr(chip), tagliato: chip.scrollWidth > chip.clientWidth + 1
            } : null,
            piu: piu ? { testo: piu.textContent.trim(), px: parseFloat(getComputedStyle(piu).fontSize), ...rr(piu) } : null,
            dentroCarta: s.left >= c.left - 1 && s.right <= c.right + 1 && s.top >= c.top - 1 && s.bottom <= c.bottom + 1,
            carta: { w: arrotonda(c.width), h: arrotonda(c.height) }
        };
    }).filter(Boolean);
})()`;

const PANNELLO = `(() => {
    const arrotonda = n => Math.round(n);
    const riquadro = el => {
        const b = el.getBoundingClientRect();
        return { x: arrotonda(b.x), y: arrotonda(b.y), w: arrotonda(b.width), h: arrotonda(b.height), r: arrotonda(b.right), b: arrotonda(b.bottom) };
    };
    const pop = document.querySelector('.mt-keywords-pop');
    if (!pop) return { aperto: false };
    const striscia = document.querySelector('.mt-field--own [data-keywords][aria-expanded="true"]');
    const carta = striscia?.closest('.mt-card') || null;
    const p = pop.getBoundingClientRect();
    const c = carta?.getBoundingClientRect() || null;
    const chip = [...pop.querySelectorAll('.mt-card__keyword')];
    const elenco = riquadro(pop);
    const sopra = c ? p.bottom <= c.top + 1 : false;
    const sotto = c ? p.top >= c.bottom - 1 : false;
    return {
        aperto: true,
        riquadro: elenco,
        cartaId: carta?.dataset.cardId || '',
        margini: {
            sopra: arrotonda(p.top), sotto: arrotonda(innerHeight - p.bottom),
            sinistra: arrotonda(p.left), destra: arrotonda(innerWidth - p.right)
        },
        schermo: { w: innerWidth, h: innerHeight },
        lato: !c ? 'nessuna carta' : sopra ? 'sopra' : sotto ? 'sotto' : 'sovrapposta',
        passo: !c ? null : sopra ? arrotonda(c.top - p.bottom) : arrotonda(p.top - c.bottom),
        // Spazio che resta sopra la carta togliendo pannello, passo e margine:
        // negativo vuol dire che il pannello sopra non ci sta.
        spazioSopra: c ? arrotonda(c.top - p.height - 6 - 8) : null,
        carta: c ? riquadro(carta) : null,
        etichetta: pop.querySelector('.mt-keywords-pop__label')?.textContent.trim() || '',
        chip: chip.map(el => ({
            testo: el.textContent.trim(), px: parseFloat(getComputedStyle(el).fontSize),
            riquadro: riquadro(el), tagliato: el.scrollWidth > el.clientWidth + 1
        }))
    };
})()`;

// Apre l'elenco toccando il «+N» della striscia: come farebbe un dito.
const apri = (cdp, indice) => cdp.valuta(`(() => {
    const el = [...document.querySelectorAll('.mt-field--own [data-keywords]')][${indice}];
    if (!el) return false;
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const bottone = el.querySelector('.mt-card__keyword--more') || el;
    bottone.dispatchEvent(new PointerEvent('click', { bubbles: true, pointerType: 'touch' }));
    return el.getAttribute('aria-expanded') === 'true' || true;
})()`);

const chiudi = cdp => cdp.valuta(`(() => {
    const el = document.querySelector('.mt-field--own [data-keywords][aria-expanded="true"]');
    if (!el) return false;
    el.dispatchEvent(new PointerEvent('click', { bubbles: true, pointerType: 'touch' }));
    return !document.querySelector('.mt-keywords-pop');
})()`);

/* ── partita di prova ─────────────────────────────────────────────────────── */

// Avvia la partita contro il Bot e tiene la mano: sette creature a costo zero.
const avviaPartita = async (cdp, url) => {
    await cdp.invia('Page.navigate', { url });
    await attendi(2500);
    for (let i = 0; i < 30; i++) {
        const pronto = await cdp.valuta(`(() => {
            if (document.querySelector('[data-mulligan="keep"]')) return 'mulligan';
            const avvia = document.querySelector('[data-start-bot]');
            if (avvia && !avvia.disabled) { avvia.click(); return 'avviata'; }
            return document.querySelectorAll('.mt-hand .mt-card').length ? 'mano' : '';
        })()`);
        if (pronto === 'mano') break;
        if (pronto === 'mulligan') await cdp.valuta(`document.querySelector('[data-mulligan="keep"]').click()`);
        await attendi(500);
    }
    await attendi(900);
};

// Riempie il campo giocando le creature a costo zero e cedendo la priorità per
// far tornare il turno. Non passa mai il turno: il Bot attaccherebbe senza
// blocchi e la partita finirebbe prima di aver misurato.
const riempi = async cdp => {
    for (let i = 0; i < 140; i++) {
        const campo = await cdp.valuta(`document.querySelectorAll('.mt-field--own .mt-card').length`);
        if (campo >= PERMANENTI) return campo;
        const mossa = await cdp.valuta(`(() => {
            const carta = [...document.querySelectorAll('.mt-hand .mt-card')]
                .find(el => (el.getAttribute('aria-label') || '').includes('Bestia'));
            const gioca = carta?.querySelector('[data-play]');
            if (gioca && !gioca.disabled) { gioca.dispatchEvent(new PointerEvent('click', { bubbles: true, pointerType: 'touch' })); return 'gioca'; }
            for (const selettore of ['[data-declare-block]', '[data-resolve-combat]', '[data-confirm-discard]']) {
                const el = document.querySelector(selettore);
                if (el && !el.disabled) { el.click(); return selettore; }
            }
            const passa = document.querySelector('[data-pass-priority]');
            if (passa && !passa.disabled) { passa.click(); return 'priorita'; }
            return '' ;
        })()`);
        await attendi(mossa === 'gioca' ? 420 : 620);
        if (!mossa) break;
    }
    return cdp.valuta(`document.querySelectorAll('.mt-field--own .mt-card').length`);
};

/* ── il bot gioca con il pannello aperto ──────────────────────────────────── */

// Un comando che fa andare avanti la partita senza chiudere l'elenco: si cede
// la priorità, si chiudono le richieste di combattimento e, quando il tavolo
// aspetta solo il tasto del turno, lo si preme — è così che il turno passa al
// bot, che altrimenti non giocherebbe mai. Restituisce il selettore toccato,
// vuoto se il bot sta giocando e non c'è nulla da toccare.
const CEDI = `(() => {
    for (const selettore of ['[data-declare-block]', '[data-resolve-combat]', '[data-confirm-discard]', '[data-discard]']) {
        const el = document.querySelector(selettore);
        if (el && !el.disabled) { el.click(); return selettore; }
    }
    const passa = document.querySelector('[data-pass-priority]');
    if (passa && !passa.disabled) { passa.click(); return '[data-pass-priority]'; }
    const fase = document.querySelector('[data-phase]');
    if (fase && !fase.disabled) { fase.click(); return '[data-phase]'; }
    return '';
})()`;

// Un turno del bot: si gioca (o si cede la priorità) finché il tavolo lo
// chiede, saltando le attese in cui tocca al bot, e si lascia passare il turno.
// Il pannello resta aperto per tutto il tempo: chi lo chiude è un ridisegno del
// campo che perde `state.keywordOpenId`, e si vede nella lettura che segue.
const turnoBot = async cdp => {
    const mosse = [];
    for (let i = 0; i < 8; i++) {
        const mossa = await cdp.valuta(CEDI);
        // Nessun comando: il bot sta giocando, si aspetta invece di chiudere il turno.
        if (!mossa) { await attendi(500); continue; }
        mosse.push(mossa);
        await attendi(600);
    }
    // Il bot finisce di giocare prima che il turno torni al giocatore.
    await attendi(1200);
    return mosse;
};

/* ── controlli ────────────────────────────────────────────────────────────── */

const oltre = (valore, soglia, scarto = SOGLIE.scarto) => valore < soglia - scarto;

const controllaStrisce = (nome, strisce, problemi) => {
    if (strisce.length < PERMANENTI) {
        problemi.push(`${nome}: ${strisce.length} strisce invece di ${PERMANENTI} (campo non pieno)`);
    }
    strisce.forEach((s, i) => {
        const dove = `${nome}, carta ${i + 1}`;
        if (s.formato === 'nessuno') problemi.push(`${dove}: nessuna striscia visibile`);
        if (oltre(s.quota, SOGLIE.quotaStriscia)) problemi.push(`${dove}: striscia al ${s.quota}% della carta (minimo ${SOGLIE.quotaStriscia}%)`);
        if (!s.dentroCarta) problemi.push(`${dove}: striscia fuori dalla carta`);
        if (!s.chip) problemi.push(`${dove}: nessun chip nella striscia`);
        else {
            if (oltre(s.chip.px, SOGLIE.chipStriscia, 0.5)) problemi.push(`${dove}: chip «${s.chip.testo}» a ${s.chip.px} px (minimo ${SOGLIE.chipStriscia})`);
            if (oltre(s.chip.h, SOGLIE.altezzaChip, 1)) problemi.push(`${dove}: chip alto ${s.chip.h} px (minimo ${SOGLIE.altezzaChip})`);
            if (s.chip.tagliato) problemi.push(`${dove}: chip «${s.chip.testo}» troncato`);
        }
        if (!s.piu || !/^\+\d+$/.test(s.piu.testo)) problemi.push(`${dove}: manca il «+N» per aprire l'elenco`);
        else if (s.piu.h < SOGLIE.altezzaChip - 1) problemi.push(`${dove}: «${s.piu.testo}» alto ${s.piu.h} px (minimo ${SOGLIE.altezzaChip})`);
    });
    return problemi;
};

const controllaPannello = (nome, p, atteso, problemi) => {
    if (!p.aperto) {
        problemi.push(`${nome}: l'elenco non si è aperto`);
        return problemi;
    }
    const m = p.margini;
    if (m.sopra < 0 || m.sotto < 0 || m.sinistra < 0 || m.destra < 0) {
        problemi.push(`${nome}: pannello fuori dallo schermo (margini sopra ${m.sopra}, sotto ${m.sotto}, sinistra ${m.sinistra}, destra ${m.destra})`);
    }
    if (p.riquadro.w > SOGLIE.larghezzaPannello + 1) problemi.push(`${nome}: pannello largo ${p.riquadro.w} px (massimo ${SOGLIE.larghezzaPannello})`);
    if (p.etichetta !== 'Parole chiave') problemi.push(`${nome}: etichetta «${p.etichetta}» invece di «Parole chiave»`);
    if (p.lato !== atteso) problemi.push(`${nome}: pannello ${p.lato}, atteso ${atteso}`);
    if (atteso === 'sopra' && p.spazioSopra < 0) problemi.push(`${nome}: pannello sopra senza spazio (${p.spazioSopra} px)`);
    if (atteso === 'sotto' && p.spazioSopra >= 0) problemi.push(`${nome}: spazio sopra ancora disponibile (${p.spazioSopra} px), il caso «sotto» non è provato`);
    if (p.passo < SOGLIE.passo - SOGLIE.scarto || p.passo > SOGLIE.passo + SOGLIE.scarto) {
        problemi.push(`${nome}: pannello a ${p.passo} px dalla carta (atteso ${SOGLIE.passo})`);
    }
    if (p.chip.length < 4) problemi.push(`${nome}: ${p.chip.length} chip nell'elenco invece di 4`);
    p.chip.forEach(c => {
        if (oltre(c.px, SOGLIE.chipPannello, 0.5)) problemi.push(`${nome}: chip «${c.testo}» a ${c.px} px (minimo ${SOGLIE.chipPannello})`);
        if (oltre(c.riquadro.h, SOGLIE.altezzaChipPannello, 1)) problemi.push(`${nome}: chip «${c.testo}» alto ${c.riquadro.h} px (minimo ${SOGLIE.altezzaChipPannello})`);
        if (c.tagliato) problemi.push(`${nome}: chip «${c.testo}» troncato nell'elenco`);
        const dentro = c.riquadro.x >= p.riquadro.x - 1 && c.riquadro.r <= p.riquadro.r + 1
            && c.riquadro.y >= p.riquadro.y - 1 && c.riquadro.b <= p.riquadro.b + 1;
        if (!dentro) problemi.push(`${nome}: chip «${c.testo}» esce dal pannello`);
    });
    if (p.carta && p.lato !== 'sovrapposta') {
        const coperta = !(p.riquadro.b <= p.carta.y + 1 || p.riquadro.y >= p.carta.b - 1);
        if (coperta) problemi.push(`${nome}: pannello sopra la carta che si sta leggendo`);
    }
    return problemi;
};

// Tenuta del pannello: dopo ogni turno del bot deve essere ancora aperto, sulla
// stessa carta, dallo stesso lato e dentro lo schermo. Se il tavolo non ha mai
// chiesto una mossa al giocatore il turno non è passato, e il caso non è provato.
const controllaTenuta = (nome, prima, { mosse, letture }, problemi) => {
    if (!mosse.length) {
        problemi.push(`${nome}: la partita non è andata avanti (nessun comando toccabile), la tenuta dell'elenco non è provata`);
    }
    letture.forEach((dopo, turno) => {
        const dove = `${nome}, dopo ${turno + 1} turni del bot`;
        if (!dopo.aperto) {
            problemi.push(`${dove}: l'elenco si chiude da solo, senza tocco`);
            return;
        }
        if (prima.cartaId && dopo.cartaId && dopo.cartaId !== prima.cartaId) {
            problemi.push(`${dove}: l'elenco passa alla carta «${dopo.cartaId}» invece di restare su «${prima.cartaId}»`);
        }
        controllaPannello(dove, dopo, prima.lato, problemi);
    });
    return problemi;
};

/* ── tabella e giro completo ──────────────────────────────────────────────── */

const rigaStriscia = (nome, s) => [
    `${nome}`.slice(0, 32).padEnd(32),
    (s ? `${s.carta.w}x${s.carta.h}` : '—').padEnd(9),
    (s ? `${Math.round(s.quota * 100) / 100}%` : '—').padEnd(6),
    (s?.chip ? `«${s.chip.testo}» ${s.chip.px}px ${s.chip.w}x${s.chip.h}` : '—').padEnd(26),
    s?.piu ? s.piu.testo : '—'
].join('');

const rigaPannello = (nome, p) => [
    `${nome}`.padEnd(32),
    (p.aperto ? `${p.riquadro.w}x${p.riquadro.h}` : '—').padEnd(9),
    (p.aperto ? `${p.riquadro.x},${p.riquadro.y}` : '—').padEnd(11),
    (p.aperto ? p.lato : '—').padEnd(7),
    (p.aperto ? `${p.chip.length} chip ${p.chip[0]?.px || '—'}px` : '—').padEnd(14),
    (p.aperto ? `margini ${p.margini.sinistra}/${p.margini.destra}/${p.margini.sopra}/${p.margini.sotto}` : '')
].join(' ');

const eseguiTutto = async () => {
    if (!base) base = 'http://localhost:3000';
    if (!(await serveSorgenti(base))) base = await server.avvia();
    const cdp = await collegaCdp(sessioneBrowser.apri(`${base}/magic/partita`));
    const problemi = [];
    try {
        await scriviMazzo(cdp, MAZZO_PROVA());
        console.log('misura delle parole chiave · telefono touch (pointer: coarse), campo pieno\n');
        console.log('misura'.padEnd(32) + 'carta'.padEnd(9) + 'striscia'.padEnd(9) + 'chip'.padEnd(26) + 'extra');
        for (const misura of MISURE) {
            await emulaTelefono(cdp, misura);
            await emulaTocco(cdp);
            // Ricarica dopo l'emulazione: il layout deve nascere da telefono.
            await avviaPartita(cdp, `${base}/magic/partita`);
            const campo = await riempi(cdp);
            if (campo < PERMANENTI) problemi.push(`${misura.nome}: campo con ${campo} permanenti, non ${PERMANENTI}`);

            const strisce = await cdp.valuta(STRISCE);
            controllaStrisce(misura.nome, strisce, problemi);
            console.log(rigaStriscia(misura.nome, strisce[0]));

            for (const indice of [0, strisce.length - 1]) {
                if (indice < 0) continue;
                await apri(cdp, indice);
                await attendi(500);
                const pannello = await cdp.valuta(PANNELLO);
                // Negli scatti normali il pannello deve stare sopra la carta.
                controllaPannello(`${misura.nome} carta ${indice + 1}`, pannello, 'sopra', problemi);
                console.log(rigaPannello(`${misura.nome} carta ${indice + 1}`, pannello));
                // Con il pannello aperto si gioca: due turni del bot e si
                // rilegge, perché l'elenco deve restare agganciato alla carta.
                if (indice === 0) {
                    const mosse = [];
                    const letture = [];
                    for (let turno = 0; turno < TURNI_BOT; turno++) {
                        mosse.push(...await turnoBot(cdp));
                        letture.push(await cdp.valuta(PANNELLO));
                    }
                    controllaTenuta(`${misura.nome} carta 1`, pannello, { mosse, letture }, problemi);
                    console.log(`${rigaPannello(`${misura.nome} · ${TURNI_BOT} turni bot`, letture[letture.length - 1])}  ${mosse.length} mosse`);
                }
                await chiudi(cdp);
                await attendi(250);
            }
        }

        // Senza spazio sopra: la carta resta dove sta, l'area si abbassa e il
        // pannello deve aprirsi sotto, non schiacciarsi contro il bordo.
        let basso = null;
        let altezzaBassa = 0;
        for (const h of FINESTRA_BASSA.altezze) {
            await emulaTelefono(cdp, { w: FINESTRA_BASSA.w, h });
            await attendi(900);
            const strisceBasse = await cdp.valuta(STRISCE);
            if (!strisceBasse.length) continue;
            await apri(cdp, 0);
            await attendi(500);
            const prova = await cdp.valuta(PANNELLO);
            await chiudi(cdp);
            await attendi(200);
            if (!prova.aperto || prova.lato !== 'sotto') continue;
            basso = prova;
            altezzaBassa = h;
            break;
        }
        if (!basso) {
            problemi.push(`${FINESTRA_BASSA.nome}: a nessuna altezza (${FINESTRA_BASSA.altezze.join(', ')} px) il pannello si apre sotto la carta`);
        } else {
            controllaPannello(`${FINESTRA_BASSA.nome} ${FINESTRA_BASSA.w}x${altezzaBassa}`, basso, 'sotto', problemi);
            console.log(rigaPannello(`${FINESTRA_BASSA.nome} ${FINESTRA_BASSA.w}x${altezzaBassa}`, basso));
            await apri(cdp, 0);
            await attendi(400);
            if (!(await chiudi(cdp))) problemi.push(`${FINESTRA_BASSA.nome}: l'elenco non si chiude toccando la striscia`);
        }
    } finally {
        cdp.chiudi();
        chiudiBrowser();
        await server.ferma();
    }

    console.log('');
    if (problemi.length) {
        for (const problema of problemi) console.log(`ERRORE · ${problema}`);
        console.log(`\n${problemi.length} controlli fuori soglia.`);
        process.exitCode = 1;
        return;
    }
    console.log(`Striscia e pannello dentro le soglie su ${MISURE.length} telefoni, nel caso senza spazio sopra e per ${TURNI_BOT} turni del bot a pannello aperto.`);
};

process.on('SIGINT', async () => { chiudiBrowser(); await server.ferma(); process.exit(130); });

eseguiTutto().catch(async errore => {
    console.error(`\nMisura non eseguita: ${errore.message}`);
    chiudiBrowser();
    await server.ferma();
    process.exitCode = 1;
});
