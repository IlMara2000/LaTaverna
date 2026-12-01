#!/usr/bin/env node
/**
 * UNA CARTA «*» SUL CAMPO, IN UNA PARTITA VERA
 *
 * Riapre la verifica fatta a mano su Boneyard Wurm: gioca contro il Bot con il
 * comandante indicato, lo lancia quando il modello gli dà una costituzione
 * sufficiente a restare in campo, poi scarta carte creatura a fine turno e
 * controlla a ogni turno che la tessera mostri il numero calcolato — non
 * «asterisco/asterisco» e non un valore fermo al primo scarto.
 *
 * Il valore atteso non è scritto nello script: si ricostruisce lo stato dal
 * tavolo (cimiteri, mani, campi, vita) e lo si dà a `dynamicStatsFor`, la stessa
 * funzione che il motore usa per riempire `card.dynamicStats`. Così lo script
 * vale per qualsiasi modello di testo riconosciuto, non solo per i cimiteri.
 *
 *   node scripts/test-magic-star-field.mjs
 *   node scripts/test-magic-star-field.mjs --carta "Serra Avatar" \
 *     --testo "Serra Avatar's power and toughness are each equal to your life total." \
 *     --forza '*' --costituzione '*' --costo '{4}{W}{W}{W}' --colori W
 *
 * Con `--cambia terra` il modello si prova giocando una terra dopo il
 * comandante: il valore si legge prima e subito dopo, nella stessa fase
 * principale, senza passare il turno.
 *
 *   node scripts/test-magic-star-field.mjs --cambia terra --carta Sturmgeist \
 *     --testo "Sturmgeist's power and toughness are each equal to the number of cards in your hand." \
 *     --costo '{3}{U}{U}' --colori U
 *
 * Opzioni (tutte facoltative):
 *   --carta          nome del comandante                     (Boneyard Wurm)
 *   --testo          testo oracolo, cioè il modello da provare
 *   --forza          statistica stampata di forza            (*)
 *   --costituzione   statistica stampata di costituzione     (*)
 *   --costo          costo di mana del comandante            ({1}{G}{G})
 *   --colori         identità di colore, per esempio G o WU  (G)
 *   --scarti         carte creatura da mandare al cimitero   (3)
 *   --cambia         scarto (cimitero) oppure terra (mano)   (scarto)
 *   --passi          fasi principali da giocare al massimo   (45)
 *   --minuti         tempo massimo della partita             (8)
 *   BASE=http://localhost:3000 usa un dev server già acceso.
 *
 * Il mazzo è finto e viene scritto in localStorage (100 carte, comandante
 * compreso): nessun account, Supabase o Scryfall, gira offline. Le carte di
 * riempimento sono Elfi 0/2 con difensore, così il Bot non attacca e il
 * comandante non muore mentre si aspetta lo scarto.
 *
 * Esce con codice 1 se il comandante non arriva in campo, se la tessera mostra
 * un valore diverso da quello calcolato o se il cimitero non cresce abbastanza.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { attendi, collegaCdp, creaBrowser } from './lib/browser-cdp.mjs';
import { serveSorgenti, serverTemporaneo } from './lib/dev-server.mjs';
import { carta, scriviMazzo } from './lib/mazzo-prova.mjs';
import { dynamicStatsFor } from '../src/dashboards/magic/dynamicStats.js';
import { printedStatParts } from '../src/dashboards/magic/printedStats.js';

const radice = join(dirname(fileURLToPath(import.meta.url)), '..');
const argomenti = process.argv.slice(2);

if (argomenti.includes('--aiuto') || argomenti.includes('-h')) {
    console.log('Uso: node scripts/test-magic-star-field.mjs [--carta NOME] [--testo TESTO] [--forza *] [--costituzione *]');
    console.log('     [--costo {1}{G}{G}] [--colori G] [--scarti 3] [--passi 45] [--minuti 8]');
    console.log('Legge BASE dall\'ambiente per usare un dev server già acceso.');
    process.exit(0);
}

const opzione = (nome, predefinito) => {
    const indice = argomenti.indexOf(`--${nome}`);
    if (indice < 0) return predefinito;
    const valore = argomenti[indice + 1];
    if (valore === undefined || valore.startsWith('--')) throw new Error(`--${nome} vuole un valore`);
    return valore;
};

const MIO = 'io';
const AVVERSARIO = 'bot';

const config = {
    carta: opzione('carta', 'Boneyard Wurm'),
    testo: opzione('testo', 'Power and toughness are each equal to the number of creature cards in your graveyard.'),
    forza: opzione('forza', '*'),
    costituzione: opzione('costituzione', '*'),
    costo: opzione('costo', '{1}{G}{G}'),
    colori: opzione('colori', 'G'),
    terra: 'Terra di prova',
    elfo: 'Elfo di prova',
    scarti: Number(opzione('scarti', '3')),
    cambia: opzione('cambia', 'scarto'),
    passi: Number(opzione('passi', '45')),
    minuti: Number(opzione('minuti', '8'))
};

if (!['scarto', 'terra'].includes(config.cambia)) throw new Error('--cambia vuole «scarto» o «terra»');

if (!Number.isInteger(config.scarti) || config.scarti < 1) throw new Error('--scarti vuole un intero almeno 1');
if (!Number.isInteger(config.passi) || config.passi < 4) throw new Error('--passi vuole un intero almeno 4');
if (!Number.isFinite(config.minuti) || config.minuti <= 0) throw new Error('--minuti vuole un numero positivo');

// Valore di mana del costo: «{3}{U}{U}» sono 5 terre, non 3 simboli.
const pips = [...config.costo.matchAll(/\{([^}]+)\}/g)].reduce((somma, trova) => {
    const simbolo = trova[1];
    if (/^x$/i.test(simbolo)) return somma;
    return somma + (Number.isFinite(Number(simbolo)) ? Number(simbolo) : 1);
}, 0);

/* ── mazzo di prova ───────────────────────────────────────────────────────── */

function componiMazzo() {
    const colori = [...new Set(String(config.colori).toUpperCase().split('').filter(c => 'WUBRG'.includes(c)))];
    if (!colori.length) throw new Error('--colori vuole almeno un colore fra W, U, B, R e G');
    // La terra di prova produce i colori dell'identità con un'abilità di mana
    // finta: il tap automatico del tavolo sceglie un colore per volta e non
    // conosce il costo del comandante in zona di comando, quindi una terra base
    // multicolore non pagherebbe mai un costo di due colori. Il tipo «Basic
    // Land» serve al controllo del mazzo per ammettere le 36 copie.
    const comandante = carta('star-comandante', config.carta, 'Legendary Creature', {
        manaCost: config.costo, oracleText: config.testo, power: config.forza, toughness: config.costituzione,
        colors: colori, colorIdentity: colori, cmc: pips
    });
    const terre = carta('star-terra', config.terra, 'Basic Land', {
        colorIdentity: colori, producedMana: colori, cmc: 0,
        oracleText: `{T}: Add ${colori.map(c => `{${c}}`).join('')}.`
    });
    // Creature a costo zero e con difensore: servono solo da scartare, e quelle
    // che il Bot gioca restano ferme invece di attaccare il comandante.
    const elfi = Array.from({ length: 63 }, (_, i) => carta(`star-elfo-${i}`, `${config.elfo} ${i + 1}`, 'Creature — Elf', {
        manaCost: '{0}', power: '0', toughness: '2', keywords: ['defender'], cmc: 0
    }));
    const collezione = [comandante, terre, ...elfi];
    const mazzo = {
        id: 'star-mazzo', name: 'Mazzo «*»', isPublic: false,
        commanders: [comandante.id],
        cards: [{ cardId: terre.id, quantity: 36 }, ...elfi.map(c => ({ cardId: c.id, quantity: 1 }))]
    };
    const cache = Object.fromEntries(collezione.map(c => [c.id, {
        power: c.power, toughness: c.toughness, keywords: c.keywords, colors: c.colors,
        colorIdentity: c.colorIdentity, producedMana: c.producedMana, cmc: c.cmc,
        typeLine: c.typeLine, manaCost: c.manaCost, oracleText: c.oracleText, name: c.name, image: c.image
    }]));
    return { collezione, mazzo, cache, comandante, tipi: new Map(collezione.map(c => [c.name, c.typeLine])) };
}

const mazzoProva = componiMazzo();
const { comandante, tipi } = mazzoProva;

// Riconoscimento del modello prima di accendere il browser: un testo che
// `dynamicStats` non capisce non ha niente da mostrare sul campo, e dirlo qui
// evita una partita intera giocata per niente.
const provaGiocatore = {
    hand: [], battlefield: [], life: 20,
    graveyard: Array.from({ length: 4 }, (_, i) => ({ name: `${config.elfo} ${i + 1}`, typeLine: 'Creature — Elf' }))
};
const provaStato = {
    players: [MIO, AVVERSARIO],
    playersData: {
        [MIO]: provaGiocatore,
        [AVVERSARIO]: { hand: [], graveyard: [], battlefield: [], life: 20 }
    }
};
const partiForza = printedStatParts(comandante.power);
const partiCostituzione = printedStatParts(comandante.toughness);
if (!partiForza?.dynamic && !partiCostituzione?.dynamic) {
    throw new Error(`${config.forza}/${config.costituzione} non è una statistica variabile: serve almeno un «*»`);
}
const riconosciuto = dynamicStatsFor(comandante, provaGiocatore, provaStato);
if (!riconosciuto || (riconosciuto.power === undefined && riconosciuto.toughness === undefined)) {
    throw new Error(`«${config.testo}» non è un modello riconosciuto da dynamicStats.js`);
}

/* ── letture nella pagina ─────────────────────────────────────────────────── */

const STATO_PAGINA = `(() => {
    const etichetta = el => el?.getAttribute('aria-label') || '';
    const nome = el => etichetta(el).split(' · ')[0];
    const pt = el => {
        const pezzo = etichetta(el).split(' · ').find(parte => parte.includes('/'));
        if (!pezzo) return null;
        const [power, toughness] = pezzo.trim().split('/').map(Number);
        return Number.isFinite(power) && Number.isFinite(toughness) ? { power, toughness } : null;
    };
    const campo = selettore => [...document.querySelectorAll(selettore)]
        .map(el => ({ nome: nome(el), pt: pt(el), label: etichetta(el) }));
    const testa = document.querySelector('.mt-opponent-head');
    const conto = (testa?.querySelector('.mt-opponent-head__count')?.textContent || '').trim();
    const vitals = (document.querySelector('[data-slot="vitals"]')?.textContent || '').trim();
    const mano = [...document.querySelectorAll('.mt-hand .mt-card')];
    const terra = ${JSON.stringify(config.terra)};
    const mioCampo = campo('.mt-field--own .mt-card[data-zone="board"]');
    return {
        mano: mano.map(nome),
        campo: mioCampo,
        campoAvversario: campo('.mt-field--opponent .mt-card[data-zone="board"]'),
        vita: Number((vitals.match(/Vite (-?\\d+)/) || [])[1]),
        avversario: {
            inMano: Number((conto.match(/(\\d+) in mano/) || [])[1]) || 0,
            vita: Number((testa?.querySelector('.mt-opponent-head__life b')?.textContent || '').trim()) || 0
        },
        terre: mioCampo.filter(cartaPagina => cartaPagina.nome === terra).length,
        comandanteInCampo: mioCampo.some(cartaPagina => cartaPagina.nome === ${JSON.stringify(config.carta)})
    };
})()`;

const ZONE = `(() => [...document.querySelectorAll('.mt-zones__group')].map(gruppo => {
    const zona = etichetta => {
        const dettaglio = [...gruppo.querySelectorAll('.mt-zones__zone')]
            .find(el => ((el.querySelector('summary')?.firstChild?.textContent) || '').trim() === etichetta);
        if (!dettaglio) return { quante: 0, carte: [] };
        return {
            quante: Number((dettaglio.querySelector('summary b')?.textContent || '0').trim()) || 0,
            carte: [...dettaglio.querySelectorAll('.mt-zones__card')].map(el => el.textContent.trim())
        };
    };
    return {
        nome: ((gruppo.querySelector('.mt-zones__name')?.firstChild?.textContent) || '').trim(),
        cimitero: zona('Cimitero')
    };
}))()`;

const TAVOLO = `(() => {
    const stato = document.querySelector('[data-slot="status"]')?.textContent || '';
    return {
    fase: Boolean(document.querySelector('[data-phase]:not([disabled])')) && /fase principale/i.test(stato),
    passa: Boolean(document.querySelector('[data-phase]:not([disabled])')) && /fase finale/i.test(stato),
    scarto: Boolean(document.querySelector('[data-confirm-discard]')),
    scelta: Boolean(document.querySelector('[data-choice-confirm]:not([disabled])')),
    blocco: Boolean(document.querySelector('[data-declare-block]:not([disabled])')),
    combattimento: Boolean(document.querySelector('[data-resolve-combat]:not([disabled])')),
    priorita: Boolean(document.querySelector('[data-pass-priority]:not([disabled])'))
    };
})()`;

const leggiPagina = cdp => cdp.valuta(STATO_PAGINA);

const apriZone = async cdp => {
    if (await cdp.valuta(`Boolean(document.querySelector('[data-zones-panel].is-open'))`)) return;
    await cdp.valuta(`(() => {
        const menu = document.querySelector('[data-menu-toggle]');
        if (menu && menu.getAttribute('aria-expanded') !== 'true') menu.click();
        return true;
    })()`);
    await attendi(250);
    const aperto = await cdp.valuta(`(() => {
        const zones = document.querySelector('[data-zones]');
        if (!zones) return false;
        zones.click();
        return true;
    })()`);
    if (!aperto) throw new Error('il menu non ha il comando «Cimiteri e zone»');
    await attendi(350);
};

const chiudiZone = async cdp => {
    await cdp.valuta(`(() => {
        const chiudi = document.querySelector('.mt-zones__close');
        if (chiudi) chiudi.click();
        return true;
    })()`);
    await attendi(150);
};

/* ── lo stato che il motore dà a dynamicStats ─────────────────────────────── */

const comeCarta = (nome, pt) => ({
    name: nome,
    typeLine: tipi.get(nome) || '',
    power: pt ? String(pt.power) : '',
    toughness: pt ? String(pt.toughness) : ''
});

const cimiteroDi = gruppo => (gruppo?.cimitero?.carte || []).map(nome => comeCarta(nome));

function statoDaPagina(pagina, zone) {
    const nostro = zone.find(gruppo => /^Tu\b/.test(gruppo.nome)) || zone[0] || { cimitero: { carte: [] } };
    const loro = zone.filter(gruppo => gruppo !== nostro)[0];
    const campo = (carte, mio) => carte.map(cartaPagina => (
        // Il comandante è lo stesso oggetto passato a dynamicStatsFor: così
        // «the greatest power among other creatures» non conta sé stesso.
        mio && cartaPagina.nome === config.carta ? comandante : comeCarta(cartaPagina.nome, cartaPagina.pt)
    ));
    return {
        players: [MIO, AVVERSARIO],
        playersData: {
            [MIO]: {
                life: pagina.vita,
                hand: pagina.mano.map(nome => comeCarta(nome)),
                graveyard: cimiteroDi(nostro),
                battlefield: campo(pagina.campo, true)
            },
            [AVVERSARIO]: {
                life: pagina.avversario.vita,
                hand: Array.from({ length: pagina.avversario.inMano }, () => ({})),
                graveyard: cimiteroDi(loro),
                battlefield: campo(pagina.campoAvversario, false)
            }
        }
    };
}

function valoriAttesi(state) {
    const calcolati = dynamicStatsFor(comandante, state.playersData[MIO], state);
    if (!calcolati || (calcolati.power === undefined && calcolati.toughness === undefined)) return null;
    const somma = (parti, calcolato) => (calcolato === undefined ? parti.fixed : parti.fixed + calcolato);
    return {
        power: somma(partiForza, calcolati.power),
        toughness: somma(partiCostituzione, calcolati.toughness)
    };
}

const creatureNelCimitero = gruppo => (gruppo?.cimitero?.carte || [])
    .filter(nome => /\bcreature\b/i.test(tipi.get(nome) || '')).length;

const fotografia = async cdp => {
    const pagina = await leggiPagina(cdp);
    await apriZone(cdp);
    const zone = await cdp.valuta(ZONE);
    await chiudiZone(cdp);
    return { pagina, zone };
};

// Campo e cimiteri si leggono in due momenti: uno scarto appena confermato
// arriva al tavolo mentre si legge, e la tessera può essere ancora quella di
// prima mentre il pannello zone è già nuovo. Si accetta la lettura solo quando
// due fotografie consecutive coincidono; una tessera ferma invece resta ferma,
// e il confronto con il modello la boccia lo stesso.
const firma = foto => JSON.stringify({
    campo: foto.pagina.campo,
    mano: foto.pagina.mano,
    cimiteri: foto.zone.map(gruppo => gruppo.cimitero.carte),
    vita: foto.pagina.vita
});

async function misura(cdp, turno) {
    let foto = await fotografia(cdp);
    for (let tentativo = 0; tentativo < 4; tentativo++) {
        await attendi(400);
        const dopo = await fotografia(cdp);
        const stabile = firma(dopo) === firma(foto);
        foto = dopo;
        if (stabile) break;
    }
    const state = statoDaPagina(foto.pagina, foto.zone);
    const tessera = foto.pagina.campo.find(cartaPagina => cartaPagina.nome === config.carta);
    const nostro = foto.zone.find(gruppo => /^Tu\b/.test(gruppo.nome)) || foto.zone[0];
    return {
        turno,
        pagina: foto.pagina,
        inCampo: Boolean(tessera),
        atteso: valoriAttesi(state),
        mostrato: tessera?.pt || null,
        etichetta: tessera?.label || '',
        cimitero: nostro?.cimitero?.quante ?? 0,
        creature: creatureNelCimitero(nostro)
    };
}

/* ── comandi sul tavolo ───────────────────────────────────────────────────── */

const clicca = (cdp, selettore) => cdp.valuta(`(() => {
    const el = document.querySelector(${JSON.stringify(selettore)});
    if (!el || el.disabled) return false;
    el.click();
    return true;
})()`);

const giocaTerra = cdp => cdp.valuta(`(() => {
    const terra = ${JSON.stringify(config.terra)};
    const tessera = [...document.querySelectorAll('.mt-hand .mt-card')]
        .find(el => (el.getAttribute('aria-label') || '').split(' · ')[0] === terra);
    const bottone = tessera?.querySelector('[data-play]');
    if (!bottone || bottone.disabled) return false;
    bottone.click();
    return true;
})()`);

const tappaMana = async (cdp, quante) => {
    for (let i = 0; i < quante; i++) {
        const tappata = await cdp.valuta(`(() => {
            const el = document.querySelector('.mt-field--own [data-tap]:not([disabled])');
            if (!el) return false;
            el.click();
            return true;
        })()`);
        if (!tappata) return i;
        await attendi(300);
    }
    return quante;
};

const lanciaComandante = async cdp => {
    const lanciato = await clicca(cdp, '[data-cast-commander]:not([disabled])');
    if (lanciato) await attendi(900);
    return lanciato;
};

const scarta = async cdp => {
    const scelta = await cdp.valuta(`(() => {
        const candidati = [...document.querySelectorAll('.mt-hand .mt-card')].filter(tessera => {
            const bottone = tessera.querySelector('[data-discard]');
            return bottone && !bottone.disabled;
        });
        const tessera = candidati.find(el => (el.getAttribute('aria-label') || '').startsWith(${JSON.stringify(config.elfo)})) || candidati[0];
        if (!tessera) return false;
        tessera.querySelector('[data-discard]').click();
        return true;
    })()`);
    await attendi(300);
    const confermato = await clicca(cdp, '[data-confirm-discard]:not([disabled])');
    await attendi(700);
    return scelta && confermato;
};

// Il tavolo chiede di passare la priorità, dichiarare i blocchi o risolvere un
// combattimento anche mentre si aspetta il proprio turno: si risponde sempre,
// altrimenti il Bot resta fermo su una richiesta che nessuno tocca.
async function attendiMioTurno(cdp, scadenza) {
    while (Date.now() < scadenza) {
        const tavolo = await cdp.valuta(TAVOLO);
        if (tavolo.fase || tavolo.scarto) return tavolo;
        if (tavolo.passa) { await clicca(cdp, '[data-phase]:not([disabled])'); await attendi(600); }
        else if (tavolo.scelta) await clicca(cdp, '[data-choice-confirm]:not([disabled])');
        else if (tavolo.blocco) await clicca(cdp, '[data-declare-block]:not([disabled])');
        else if (tavolo.combattimento) await clicca(cdp, '[data-resolve-combat]:not([disabled])');
        else if (tavolo.priorita) await clicca(cdp, '[data-pass-priority]:not([disabled])');
        await attendi(400);
    }
    return null;
}

// Passa il turno: nel passo degli attaccanti il primo tocco è «Non attaccare»,
// il secondo chiude il turno. Si tocca finché il tasto non sparisce.
async function passaTurno(cdp) {
    for (let i = 0; i < 6; i++) {
        const stato = await cdp.valuta(`(() => ({
            fase: Boolean(document.querySelector('[data-phase]:not([disabled])')),
            scarto: Boolean(document.querySelector('[data-confirm-discard]'))
        }))()`);
        if (stato.scarto || !stato.fase) return;
        await clicca(cdp, '[data-phase]:not([disabled])');
        await attendi(700);
        if (await cdp.valuta(`Boolean(document.querySelector('[data-confirm-discard]'))`)) return;
    }
}

// Le azioni della fase principale: terra finché manca il mana, poi tappa e
// lancia — ma solo se il modello gli dà almeno 1 di costituzione, altrimenti una
// creatura 0/0 morirebbe appena entrata (e il comandante tornerebbe in zona di
// comando con la tassa).
async function azioni(cdp) {
    const pagina = await leggiPagina(cdp);
    if (pagina.comandanteInCampo) return;
    if (pagina.terre < pips && await giocaTerra(cdp)) await attendi(500);
    if (pips > 0) {
        await tappaMana(cdp, pips);
        await attendi(250);
    }
    const lettura = await misura(cdp, 0);
    if (lettura.atteso && lettura.atteso.toughness >= 1) await lanciaComandante(cdp);
}

/* ── partita ──────────────────────────────────────────────────────────────── */

async function avviaPartita(cdp, url) {
    await cdp.invia('Page.navigate', { url });
    await attendi(2500);
    for (let i = 0; i < 40; i++) {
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
}

const riga = lettura => [
    String(lettura.turno).padEnd(7),
    String(lettura.cimitero).padEnd(10),
    String(lettura.creature).padEnd(11),
    (lettura.atteso ? `${lettura.atteso.power}/${lettura.atteso.toughness}` : '—').padEnd(9),
    lettura.mostrato ? `${lettura.mostrato.power}/${lettura.mostrato.toughness}` : '—'
].join('');

function giocaPartita(cdp) {
    const scadenza = Date.now() + config.minuti * 60 * 1000;
    const letture = [];
    const problemi = [];
    let passi = 0;
    let giri = 0;
    let visto = false;
    let sparito = false;
    let terraVerificata = false;

    // Una lettura si registra e si confronta con il modello una volta sola:
    // vale sia per il giro normale sia per la coppia prima/dopo della terra.
    const controlla = (lettura, etichetta) => {
        if (!lettura.inCampo) {
            if (visto && !sparito) {
                sparito = true;
                problemi.push(`passo ${etichetta}: il comandante non è più in campo`);
            }
            return;
        }
        visto = true;
        letture.push(lettura);
        if (!lettura.atteso) {
            problemi.push(`passo ${etichetta}: «${config.testo}» non calcola più un valore`);
        } else if (!lettura.mostrato) {
            problemi.push(`passo ${etichetta}: la tessera mostra «${lettura.etichetta}», non un numero`);
        } else if (lettura.mostrato.power !== lettura.atteso.power || lettura.mostrato.toughness !== lettura.atteso.toughness) {
            problemi.push(`passo ${etichetta}: campo ${lettura.mostrato.power}/${lettura.mostrato.toughness}`
                + ` invece di ${lettura.atteso.power}/${lettura.atteso.toughness}`
                + ` (cimitero ${lettura.cimitero}, di cui ${lettura.creature} creature)`);
        }
    };

    return (async () => {
        while (giri < config.passi * 3 && passi < config.passi && Date.now() < scadenza) {
            giri += 1;
            const attesa = await attendiMioTurno(cdp, scadenza);
            if (!attesa) break;

            if (attesa.scarto) {
                const confermato = await scarta(cdp);
                if (!confermato) problemi.push('lo scarto non è stato confermato');
                await attendi(600);
                continue;
            }

            passi += 1;
            await azioni(cdp);

            // Scenario «terra»: una lettura, la terra, la stessa lettura subito
            // dopo, senza passare il turno. La terra si gioca una volta per
            // turno, quindi se non è disponibile si aspetta il turno dopo.
            if (config.cambia === 'terra' && !terraVerificata) {
                const prima = await misura(cdp, passi);
                controlla(prima, passi);
                if (prima.inCampo && await giocaTerra(cdp)) {
                    await attendi(450);
                    const dopo = await misura(cdp, `${passi} dopo`);
                    controlla(dopo, `${passi} dopo`);
                    if (dopo.pagina.terre <= prima.pagina.terre) {
                        problemi.push(`passo ${passi}: la terra non è finita in campo`);
                    }
                    if (dopo.pagina.mano.length !== prima.pagina.mano.length - 1) {
                        problemi.push(`passo ${passi}: giocare la terra non ha tolto una carta dalla mano`
                            + ` (${prima.pagina.mano.length} → ${dopo.pagina.mano.length})`);
                    }
                    if (prima.atteso && dopo.atteso
                        && prima.atteso.power === dopo.atteso.power
                        && prima.atteso.toughness === dopo.atteso.toughness) {
                        problemi.push(`passo ${passi}: giocare una terra non cambia il valore`
                            + ` (${prima.atteso.power}/${prima.atteso.toughness}): il modello non conta mano o campo`);
                    }
                    terraVerificata = true;
                    break;
                }
                await passaTurno(cdp);
                continue;
            }

            const lettura = await misura(cdp, passi);
            controlla(lettura, passi);

            const raggiunto = letture.length > 0 && lettura.creature >= config.scarti;
            await passaTurno(cdp);
            if (raggiunto) break;
        }

        console.log('\n' + 'passo'.padEnd(7) + 'cimitero'.padEnd(10) + 'creature'.padEnd(11) + 'atteso'.padEnd(9) + 'campo');
        for (const lettura of letture) console.log(riga(lettura));

        if (!letture.length) {
            problemi.push('il comandante non è mai arrivato in campo: nessuna lettura da confrontare');
        } else if (config.cambia === 'terra' && !terraVerificata) {
            problemi.push('non ho mai potuto giocare una terra con il comandante in campo');
        } else if (config.cambia === 'scarto' && letture[letture.length - 1].creature < config.scarti) {
            problemi.push(`il cimitero si è fermato a ${letture[letture.length - 1].creature} carte creatura, non ${config.scarti}`);
        }

        console.log('');
        if (problemi.length) {
            for (const problema of problemi) console.log(`ERRORE · ${problema}`);
            console.log(`\n${problemi.length} controlli falliti.`);
            process.exitCode = 1;
            return;
        }

        const valori = [...new Set(letture.map(lettura => `${lettura.atteso.power}/${lettura.atteso.toughness}`))];
        console.log(`${config.carta} in campo: ${letture.length} letture, tutte uguali al modello (${valori.join(' → ')}).`);
        if (config.cambia === 'terra') {
            const [prima, dopo] = letture.slice(-2);
            console.log(`Terra giocata nella stessa fase principale: ${prima.atteso.power}/${prima.atteso.toughness}`
                + ` → ${dopo.atteso.power}/${dopo.atteso.toughness}.`);
        } else if (valori.length < 2) {
            console.log('Nota: lo scenario non ha cambiato il valore; il modello non dipende dalle carte scartate.');
        }
    })();
}

/* ── avvio ────────────────────────────────────────────────────────────────── */

const sessione = creaBrowser({ radice, nome: 'magic-star' });
const server = serverTemporaneo({ radice, portaIniziale: 4390 });
let base = (process.env.BASE || '').replace(/\/+$/, '');

const conScadenza = (promessa, ms, messaggio) => {
    let timer;
    const scadenza = new Promise((_, no) => { timer = setTimeout(() => no(new Error(messaggio)), ms); });
    return Promise.race([promessa, scadenza]).finally(() => clearTimeout(timer));
};

// Il browser appena avviato può non avere ancora una scheda utile, o perdere
// quella aperta: si riprova invece di restare appesi a una connessione CDP che
// non risponde più.
const apriPartita = async url => {
    let ultimo = null;
    for (let tentativo = 0; tentativo < 3; tentativo++) {
        try {
            return await conScadenza(collegaCdp(sessione.apri(url)), 15000, 'la scheda non risponde');
        } catch (errore) {
            ultimo = errore;
            sessione.chiudi();
            await attendi(700);
        }
    }
    throw ultimo;
};

const eseguiTutto = async () => {
    console.log(`${config.carta} · «${config.testo}»`);
    console.log(`stampata ${config.forza}/${config.costituzione} · costo ${config.costo || '0'} · colori ${config.colori.toUpperCase()}`
        + ` · scarti ${config.scarti}\n`);

    if (!base) base = 'http://localhost:3000';
    if (!(await serveSorgenti(base))) base = await server.avvia();

    const cdp = await apriPartita(`${base}/magic/partita`);
    try {
        await scriviMazzo(cdp, mazzoProva);
        await avviaPartita(cdp, `${base}/magic/partita`);
        await giocaPartita(cdp);
    } finally {
        cdp.chiudi();
        sessione.chiudi();
        await server.ferma();
    }
};

process.on('SIGINT', async () => {
    sessione.chiudi();
    await server.ferma();
    process.exit(130);
});

eseguiTutto().catch(async errore => {
    console.error(`\nVerifica non eseguita: ${errore.message}`);
    sessione.chiudi();
    await server.ferma();
    process.exitCode = 1;
});
