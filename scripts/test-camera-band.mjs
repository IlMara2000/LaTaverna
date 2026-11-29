// Prova ripetibile della catena «fascia del titolo → OCR → candidati», senza
// webcam: node scripts/test-camera-band.mjs
//
// Prende tre carte da Scryfall, ritaglia la fascia con le stesse frazioni di
// fotogramma() in src/dashboards/magic.js (4% ai lati, 3% dall'alto, 13% di
// altezza sulla carta 63:88) più l'8% di respiro, la dà a tesseract (blocco di
// testo, riga più sicura) e passa il nome letto alla stessa sequenza di
// riconosciNomi(): collezione esatta → name: → lang:it → fuzzy.
// Esce con codice 1 se una carta non viene riconosciuta.
import { createWorker } from 'tesseract.js';

const CARTE = ['Sol Ring', 'Swords to Plowshares', 'Counterspell'];
const API = 'https://api.scryfall.com';
const RESPIRO = 0.08;
// Immagini `large` (672×936): la fascia esce a ~717 px, vicina ai ~900 px che
// fotogramma() costruisce ingrandendo la camera.
// Fascia del titolo dentro il riquadro carta, come in magic-viewer.css.
const FASCIA = { sinistra: 0.04, alto: 0.03, larghezza: 0.92, altezza: 0.13 };

const attesa = ms => new Promise(resolve => setTimeout(resolve, ms));
// Scryfall rifiuta le richieste senza intestazioni di un client vero.
const scryfall = (url, init = {}) => fetch(url, {
    ...init,
    headers: { Accept: 'application/json', 'User-Agent': 'LaTaverna/1.1 (verifica fotocamera)', ...init.headers }
});

// La stessa pulizia di testoLetto() in magic.js.
const testoLetto = voce => String(voce || '').replace(/[^\p{L}' ]/gu, ' ').replace(/\s+/g, ' ').trim()
    .split(' ').filter(parola => parola.length >= 2).slice(0, 6).join(' ').slice(0, 60);

// Dimensioni del JPEG senza dipendenze: cerca il marcatore SOF.
function dimensioniJpeg(buffer) {
    let offset = 2;
    while (offset < buffer.length) {
        if (buffer[offset] !== 0xff) { offset += 1; continue; }
        const marcatore = buffer[offset + 1];
        if (marcatore >= 0xc0 && marcatore <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marcatore)) {
            return { altezza: buffer.readUInt16BE(offset + 5), larghezza: buffer.readUInt16BE(offset + 7) };
        }
        offset += 2 + buffer.readUInt16BE(offset + 2);
    }
    throw new Error('Dimensioni del JPEG non trovate.');
}

const cerca = async query => {
    const risposta = await scryfall(`${API}/cards/search?q=${encodeURIComponent(query)}&unique=cards&order=name`);
    return risposta.ok ? ((await risposta.json()).data || []).slice(0, 5).map(carta => carta.printed_name || carta.name) : [];
};

// La sequenza di riconosciNomi() in magic.js, con le stesse query.
async function candidati(testo) {
    const collezione = await scryfall(`${API}/cards/collection`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifiers: [{ name: testo }] })
    });
    const esatta = ((collezione.ok ? await collezione.json() : { data: [] }).data || [])[0];
    if (esatta) return { passaggio: 'esatta', lista: [esatta.name] };
    const perNome = await cerca(`name:${testo}`);
    if (perNome.length) return { passaggio: 'name:', lista: perNome };
    const italiane = await cerca(`!"${testo}" lang:it`);
    if (italiane.length === 1) return { passaggio: 'lang:it esatta', lista: italiane };
    const perNomeIt = italiane.length ? italiane : await cerca(`name:"${testo}" lang:it`);
    if (perNomeIt.length) return { passaggio: 'lang:it', lista: perNomeIt };
    await attesa(120);
    const fuzzy = await scryfall(`${API}/cards/named?fuzzy=${encodeURIComponent(testo)}`);
    return { passaggio: 'fuzzy', lista: fuzzy.ok ? [(await fuzzy.json()).name] : [] };
}

async function cartaImmagine(nome) {
    const risposta = await scryfall(`${API}/cards/named?exact=${encodeURIComponent(nome)}`);
    if (!risposta.ok) throw new Error(`Scryfall non trova «${nome}» (${risposta.status})`);
    const carta = await risposta.json();
    const url = carta.image_uris?.large || carta.card_faces?.[0]?.image_uris?.large;
    if (!url) throw new Error(`«${nome}» non ha un'immagine normale.`);
    const immagine = await scryfall(url);
    if (!immagine.ok || !String(immagine.headers.get('content-type')).startsWith('image/')) {
        throw new Error(`Immagine di «${nome}» non scaricata (${immagine.status} ${immagine.headers.get('content-type')}).`);
    }
    const buffer = Buffer.from(await immagine.arrayBuffer());
    return { buffer, ...dimensioniJpeg(buffer) };
}

// Ritaglio in pixel dell'immagine: fascia + 8% di respiro, come fotogramma().
function ritaglio({ larghezza, altezza }) {
    const sinistra = larghezza * FASCIA.sinistra, alto = altezza * FASCIA.alto;
    const larghezzaFascia = larghezza * FASCIA.larghezza, altezzaFascia = altezza * FASCIA.altezza;
    const margineX = larghezzaFascia * RESPIRO, margineY = altezzaFascia * RESPIRO;
    return {
        left: Math.round(sinistra - margineX),
        top: Math.round(alto - margineY),
        width: Math.round(larghezzaFascia + margineX * 2),
        height: Math.round(altezzaFascia + margineY * 2)
    };
}

const worker = await createWorker('eng', 1, { langPath: 'public/ocr', gzip: true });
await worker.setParameters({ tessedit_pageseg_mode: '6' });
const esiti = [];
try {
    for (const nome of CARTE) {
        const immagine = await cartaImmagine(nome);
        const area = ritaglio(immagine);
        const { data } = await worker.recognize(immagine.buffer, { rectangle: area }, { blocks: true });
        // La riga più sicura fra quelle con almeno quattro lettere, come in leggi().
        const righe = (data.blocks || []).flatMap(blocco => blocco.paragraphs || []).flatMap(paragrafo => paragrafo.lines || []);
        const migliore = righe.filter(riga => /[\p{L}]{4,}/u.test(riga.text)).sort((a, b) => (b.confidence || 0) - (a.confidence || 0))[0];
        const letto = testoLetto(migliore?.text || data.text);
        const esito = letto ? await candidati(letto) : { passaggio: '—', lista: [] };
        const giusta = esito.lista.some(candidato => candidato.toLowerCase().includes(nome.toLowerCase()));
        esiti.push({ nome, area, letto, confidenza: Math.round(migliore?.confidence || 0), passaggio: esito.passaggio, lista: esito.lista.slice(0, 3), giusta });
        await attesa(150);
    }
} finally {
    await worker.terminate();
}

for (const esito of esiti) {
    const area = `${esito.area.width}×${esito.area.height}`;
    console.log(`${esito.giusta ? 'OK  ' : 'NO  '} ${esito.nome.padEnd(22)} letto «${esito.letto || '—'}» (${esito.confidenza}) · fascia ${area} · ${esito.passaggio} · ${esito.lista.join(' | ') || 'nessun candidato'}`);
}
const giuste = esiti.filter(esito => esito.giusta).length;
console.log(`\n${giuste}/${esiti.length} carte riconosciute`);
process.exitCode = giuste === esiti.length ? 0 : 1;
