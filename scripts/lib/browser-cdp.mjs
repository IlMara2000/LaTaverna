/**
 * BROWSER E TELEFONO EMULATO PER I TEST DEL TAVOLO
 *
 * Le parti comuni a `test-magic-table.mjs` e `test-magic-keywords.mjs`: la
 * sessione `agent-browser`, il client CDP minimo che basta a leggere il DOM e
 * l'emulazione di un telefono touch. Stanno qui perché altrimenti i due script
 * divergono, e una correzione all'emulazione deve valere per entrambi.
 *
 * Senza emulazione il tavolo diventa un riquadro 16:9 e le regole da telefono
 * non entrano in gioco: il test misurerebbe un'altra cosa.
 *
 * Niente dipendenze: WebSocket globale (Node 22 o superiore) e la CLI
 * `agent-browser` (o quella indicata in AGENT_BROWSER).
 */
import { execFileSync } from 'node:child_process';

export const attendi = ms => new Promise(risolvi => setTimeout(risolvi, ms));

/* Una sessione per script: due test in parallelo non si rubano la scheda.
   `apri` carica la pagina e restituisce l'indirizzo CDP da cui collegarsi. */
export const creaBrowser = ({ radice, nome }) => {
    const comando = process.env.AGENT_BROWSER || 'agent-browser';
    const sessione = `${nome}-${process.pid}`;

    const esegui = (...argomenti) => {
        try {
            return execFileSync(comando, ['--session', sessione, ...argomenti], {
                cwd: radice, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe']
            });
        } catch (errore) {
            const dettaglio = String(errore.stderr || errore.message || '').trim().split('\n').slice(-2).join(' ');
            throw new Error(`${comando} ${argomenti[0]} non riuscito: ${dettaglio}`);
        }
    };

    const chiudi = () => {
        try { esegui('close'); } catch { /* nessuna sessione aperta */ }
    };

    const apri = url => {
        esegui('open', url);
        const cdp = esegui('get', 'cdp-url').trim();
        if (!cdp.startsWith('ws')) throw new Error(`indirizzo CDP inatteso: ${cdp}`);
        return cdp;
    };

    return { comando, sessione, esegui, apri, chiudi };
};

// Client CDP minimo: serve solo a emulare il telefono e a leggere il DOM.
export const collegaCdp = async url => {
    if (typeof WebSocket !== 'function') {
        throw new Error('Node senza WebSocket globale: aggiorna a Node 22 o superiore');
    }
    const ws = new WebSocket(url);
    const attesa = new Map();
    let sequenza = 0;
    ws.addEventListener('message', evento => {
        const messaggio = JSON.parse(evento.data);
        const pendente = messaggio.id && attesa.get(messaggio.id);
        if (!pendente) return;
        attesa.delete(messaggio.id);
        if (messaggio.error) pendente.no(new Error(JSON.stringify(messaggio.error)));
        else pendente.si(messaggio.result);
    });
    await new Promise((risolvi, rifiuta) => {
        ws.addEventListener('open', risolvi, { once: true });
        ws.addEventListener('error', () => rifiuta(new Error('connessione CDP rifiutata')), { once: true });
    });
    const invia = (metodo, parametri = {}, sessionId) => new Promise((si, no) => {
        const id = ++sequenza;
        attesa.set(id, { si, no });
        ws.send(JSON.stringify({ id, method: metodo, params: parametri, ...(sessionId ? { sessionId } : {}) }));
    });
    const { targetInfos } = await invia('Target.getTargets');
    const pagina = targetInfos.find(t => t.type === 'page' && t.url.startsWith('http'));
    if (!pagina) throw new Error('nessuna scheda aperta nel browser');
    const { sessionId } = await invia('Target.attachToTarget', { targetId: pagina.targetId, flatten: true });
    await invia('Page.enable', {}, sessionId);
    await invia('Runtime.enable', {}, sessionId);
    return {
        invia: (metodo, parametri) => invia(metodo, parametri, sessionId),
        valuta: async espressione => {
            const esito = await invia('Runtime.evaluate', {
                expression: espressione, awaitPromise: true, returnByValue: true
            }, sessionId);
            if (esito.exceptionDetails) {
                const dettaglio = esito.exceptionDetails.exception?.description || esito.exceptionDetails.text || 'errore nella pagina';
                throw new Error(String(dettaglio).split('\n').slice(0, 3).join(' '));
            }
            return esito.result.value;
        },
        chiudi: () => { try { ws.close(); } catch { /* già chiusa */ } }
    };
};

// Viewport mobile con il doppio dei pixel per lato e l'orientamento che segue
// le misure: in verticale le regole del tavolo sono diverse che in orizzontale.
export const emulaTelefono = (cdp, { w, h }) => cdp.invia('Emulation.setDeviceMetricsOverride', {
    width: w, height: h, deviceScaleFactor: 2, mobile: true, screenWidth: w, screenHeight: h,
    screenOrientation: { type: w > h ? 'landscapePrimary' : 'portraitPrimary', angle: w > h ? 90 : 0 }
});

// Le media feature non si possono forzare dal CSS: qui si dichiara che il
// puntatore è un dito, così valgono le regole `(pointer: coarse)`.
export const emulaTocco = async cdp => {
    await cdp.invia('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await cdp.invia('Emulation.setEmulatedMedia', {
        features: [
            { name: 'pointer', value: 'coarse' },
            { name: 'any-pointer', value: 'coarse' },
            { name: 'hover', value: 'none' }
        ]
    });
};
