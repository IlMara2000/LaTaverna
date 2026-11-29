import {oracleHeaders} from './oracleClient.js';
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { createWorker } from 'tesseract.js';

GlobalWorkerOptions.workerSrc = pdfWorker;
let scanQueue = Promise.resolve();
let nextScanRequestAt = 0;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Worker OCR del progetto: asset serviti dal nostro dominio (nessun CDN, CSP
 * rispettata) e pagina di testo già impostata. `pageseg` 3 = pagina intera,
 * 7 = una riga sola (la riga del nome in una foto). Chi lo crea lo termina.
 */
export async function creaWorkerOcr(pageseg = 7) {
    const worker = await createWorker('eng', 1, {
        workerPath: '/ocr/worker.min.js',
        corePath: '/ocr/tesseract-core-lstm.wasm.js',
        langPath: '/ocr',
        gzip: true
    });
    await worker.setParameters({ tessedit_pageseg_mode: String(pageseg) });
    return worker;
}
const toCompressedJpeg = source => {
    let encoded = '';
    for (const [maxSide, quality] of [[1200, 0.62], [1050, 0.56], [900, 0.5], [760, 0.44]]) {
        const scale = Math.min(1, maxSide / Math.max(source.width, source.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(source.width * scale));
        canvas.height = Math.max(1, Math.round(source.height * scale));
        canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
        encoded = canvas.toDataURL('image/jpeg', quality);
        if (encoded.length <= 3_200_000) break;
    }
    return encoded;
};

const imageData = async (source, maxSide = 1200) => {
    const bitmap = await createImageBitmap(source);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return toCompressedJpeg(canvas);
};

const canvasImageData = canvas => toCompressedJpeg(canvas);
const OCR_CONNECTORS = new Set(['a', 'al', 'an', 'and', 'at', 'da', 'de', 'del', 'della', 'delle', 'dei', 'degli', 'di', 'do', 'e', 'ed', 'il', 'in', 'la', 'le', 'lo', 'of', 'or', 'the', 'to', 'un', 'una']);
const cleanOcrTitle = value => {
    const words = String(value || '').replace(/[^\p{L}\p{N}'’., -]/gu, ' ').replace(/\s+/g, ' ').trim().split(' ');
    const cleaned = [];
    for (const word of words) {
        const alpha = word.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '').replace(/\bI(?=['’])/g, 'l');
        if (!alpha || /^\d+$/.test(alpha) || (/^[A-Z]{2,5}$/.test(alpha))) continue;
        const normalized = alpha.toLocaleLowerCase();
        if (alpha.length <= 2 && !OCR_CONNECTORS.has(normalized)) continue;
        if (cleaned.at(-1)?.toLocaleLowerCase() === normalized) continue;
        cleaned.push(alpha);
    }
    return cleaned.join(' ');
};

const extractProxySheetNames = async (canvas, worker) => {
    await worker.setParameters({ tessedit_pageseg_mode: '3' });
    const { data } = await worker.recognize(canvas, {}, { blocks: true });
    const words = (data.blocks || []).flatMap(block => block.paragraphs || [])
        .flatMap(paragraph => paragraph.lines || []).flatMap(line => line.words || []);
    const width = canvas.width, height = canvas.height;
    const columns = [[0.055, 0.35], [0.355, 0.65], [0.655, 0.96]];
    const rows = [[0.06, 0.096], [0.36, 0.396], [0.66, 0.696]];
    const names = [];
    await worker.setParameters({ tessedit_pageseg_mode: '3' });
    for (let row = 0; row < rows.length; row++) for (let column = 0; column < columns.length; column++) {
        const [top] = rows[row], [left, right] = columns[column];
        const sourceX = Math.round(left * width), sourceY = Math.round(top * height);
        const sourceWidth = Math.round((right - left) * width), sourceHeight = Math.round(0.035 * height);
        const crop = document.createElement('canvas');
        crop.width = sourceWidth * 3; crop.height = sourceHeight * 3;
        crop.getContext('2d').drawImage(canvas, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, crop.width, crop.height);
        const { data: cropData } = await worker.recognize(crop, {}, { blocks: true });
        const cropWords = (cropData.blocks || []).flatMap(block => block.paragraphs || [])
            .flatMap(paragraph => paragraph.lines || []).flatMap(line => line.words || []);
        const primary = cropWords.filter(word => {
            const x = (word.bbox.x0 + word.bbox.x1) / 2 / crop.width;
            const y = (word.bbox.y0 + word.bbox.y1) / 2 / crop.height;
            return x >= 0.05 && x <= 0.78 && y >= 0.12 && y <= 0.88
                && word.confidence >= 25 && /[\p{L}\p{N}]/u.test(word.text);
        }).sort((a, b) => a.bbox.x0 - b.bbox.x0).map(word =>
            (word.text.match(/[\p{L}][\p{L}'’.-]{1,}/gu) || []).join(' ')
        ).filter(Boolean).join(' ');

        const [topBand, bottomBand] = rows[row], [leftBand, rightBand] = columns[column];
        const fallback = words.filter(word => {
            const x = (word.bbox.x0 + word.bbox.x1) / 2 / width;
            const y = (word.bbox.y0 + word.bbox.y1) / 2 / height;
            return x >= leftBand && x <= leftBand + (rightBand - leftBand) * 0.79
                && y >= topBand && y <= bottomBand && word.confidence >= 10 && /[\p{L}\p{N}]/u.test(word.text);
        }).sort((a, b) => a.bbox.x0 - b.bbox.x0).map(word => {
            const parts = word.text.match(/[\p{L}][\p{L}'’.-]{1,}/gu) || [];
            return word.confidence < 35 ? (parts.at(-1) || '') : parts.join(' ');
        }).filter(Boolean).join(' ');
        const primaryName = cleanOcrTitle(primary), fallbackName = cleanOcrTitle(fallback);
        const name = primaryName.length >= 3 ? primaryName : fallbackName;
        if (name.length >= 3 && name.length <= 100 && !isSectionHeading(name)) names.push({
            name,
            quantity: 1,
            alternatives: fallbackName && fallbackName.toLocaleLowerCase() !== name.toLocaleLowerCase() ? [fallbackName] : []
        });
    }
    const merged = new Map();
    for (const candidate of names) {
        const key = candidate.name.toLocaleLowerCase();
        const entry = merged.get(key) || { ...candidate, quantity: 0, alternatives: [] };
        entry.quantity++;
        for (const alternative of candidate.alternatives) {
            if (!entry.alternatives.some(value => value.toLocaleLowerCase() === alternative.toLocaleLowerCase())) entry.alternatives.push(alternative);
        }
        merged.set(key, entry);
    }
    return [...merged.values()];
};

const scanRequest = async (body, onProgress) => {
    for (let attempt = 0; attempt < 3; attempt++) {
        const cooldown = Math.max(0, nextScanRequestAt - Date.now());
        if (cooldown) await wait(cooldown);
        // Lascia un minuto dopo le richieste multi-pagina per non esaurire la
        // quota dei provider gratuiti usati dal gateway.
        nextScanRequestAt = Date.now() + ((body.images?.length || 0) > 1 ? 60000 : 20000);
        const response = await fetch('/api/magic/scan', { method: 'POST', headers: await oracleHeaders(), body: JSON.stringify(body) });
        const payload = await response.json().catch(() => ({}));
        if (response.ok) return (payload.cards || []).filter(card => !isSectionHeading(card?.name));
        if (response.status !== 429 || attempt === 2) throw new Error(payload.error || 'Scansione non disponibile.');
        const headerDelay = Number(response.headers.get('Retry-After')) * 1000;
        const delay = Math.max(Number.isFinite(headerDelay) ? headerDelay : 0, payload.retryAfterMs || 0, 2500 * (2 ** attempt));
        if (delay > 15000) {
            const minutes = Math.max(1, Math.ceil(delay / 60000));
            throw new Error(`Limite temporaneo del gateway AI raggiunto. Riprova tra circa ${minutes} min.`);
        }
        onProgress('Il gateway AI è momentaneamente occupato. Riprovo tra ' + Math.ceil(delay / 1000) + ' secondi…');
        await wait(delay);
    }
    return [];
};

const requestScan = (body, onProgress = () => {}) => {
    const next = scanQueue.then(() => scanRequest(body, onProgress));
    scanQueue = next.catch(() => {});
    return next;
};

const scanImages = async (images, onProgress) => {
    // Keep below the serverless request-body limit, splitting only unusually large scans.
    const body = { images };
    if (JSON.stringify(body).length <= 3_500_000 || images.length <= 1) return requestScan(body, onProgress);
    const midpoint = Math.ceil(images.length / 2);
    return [
        ...await scanImages(images.slice(0, midpoint), onProgress),
        ...await scanImages(images.slice(midpoint), onProgress)
    ];
};

const SKIP_LIST_LINES = /^(?:commander|mainboard|sideboard|maybeboard|considering|deck|cards?|terre|creature|instant|sorcery|enchantment|artifact|planeswalker|battle|total|quantità|quantita|name|nome)$/i;
const isSectionHeading = value => {
    const title = String(value || '').replace(/\s+/g, ' ').trim();
    return /^(?:artifact|creature|enchantment|instant|sorcer(?:y|ies)|land|plane(?:swalker)?|battle|commander|mainboard|sideboard|maybeboard|companion|token)s?(?:\s*\(\s*\d+\s*(?:cards?)?\s*\)|\s+\d+\s*(?:cards?)?)?\s*:?$/i.test(title);
};

export function parseMagicCardList(source) {
    const quantities = new Map();
    const rows = String(source || '').split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#'));
    let matched = 0;
    for (const row of rows) {
        if (/^(?:sideboard|maybeboard|considering)\b/i.test(row) || SKIP_LIST_LINES.test(row) || isSectionHeading(row)) continue;
        const match = row.match(/^(?:(\d{1,3})\s*[x×]?\s+)?(.+?)(?:\s+[x×]\s*(\d{1,3}))?$/i);
        if (!match) continue;
        let name = (match[2] || '').trim().replace(/\s+\([A-Z0-9]{2,8}\)\s+[A-Z0-9-]+(?:\s+\*?[A-Z]?\*?)?$/i, '').replace(/\s+#.*$/, '').trim();
        if (name.length < 2 || name.length > 120 || SKIP_LIST_LINES.test(name) || isSectionHeading(name) || /^\d+$/.test(name)) continue;
        const quantity = Math.min(99, Math.max(1, Number(match[1] || match[3] || 1)));
        quantities.set(name, Math.min(99, (quantities.get(name) || 0) + quantity));
        matched++;
    }
    return { cards: [...quantities].map(([name, quantity]) => ({ name, quantity })), ratio: rows.length ? matched / rows.length : 0 };
}

async function readDocx(file) {
    if (file.size > 10 * 1024 * 1024) throw new Error('Il DOCX supera il limite di 10 MB.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const decoder = new TextDecoder();
    for (let directory = 0; directory + 46 < bytes.length;) {
        if (view.getUint32(directory, true) !== 0x02014b50) { directory++; continue; }
        const method = view.getUint16(directory + 10, true), compressedSize = view.getUint32(directory + 20, true);
        const nameLength = view.getUint16(directory + 28, true), extraLength = view.getUint16(directory + 30, true);
        const commentLength = view.getUint16(directory + 32, true), localOffset = view.getUint32(directory + 42, true);
        const nameStart = directory + 46;
        const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength));
        if (name === 'word/document.xml') {
            const localNameLength = view.getUint16(localOffset + 26, true), localExtraLength = view.getUint16(localOffset + 28, true);
            const dataStart = localOffset + 30 + localNameLength + localExtraLength;
            const compressed = bytes.subarray(dataStart, dataStart + compressedSize);
            let xmlBytes;
            if (method === 0) xmlBytes = compressed;
            else if (method === 8 && typeof DecompressionStream !== 'undefined') {
                const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
                xmlBytes = new Uint8Array(await new Response(stream).arrayBuffer());
            } else throw new Error('Questo DOCX usa una compressione non supportata dal browser.');
            const xml = new DOMParser().parseFromString(decoder.decode(xmlBytes), 'application/xml');
            if (xml.querySelector('parsererror')) throw new Error('Il documento DOCX non è valido.');
            return [...xml.getElementsByTagNameNS('*', 'p')].map(paragraph =>
                [...paragraph.getElementsByTagNameNS('*', 't')].map(node => node.textContent || '').join('')
            ).filter(Boolean).join('\n');
        }
        directory = nameStart + nameLength + extraLength + commentLength;
    }
    throw new Error('Nel DOCX non ho trovato il testo del documento.');
}

/* ── foto della collezione: solo il nome, tutto in locale ───────────────
   La riga del nome è stampata più grande di tipo e testo: si prende la riga
   più alta nella metà superiore della foto. Nessuna immagine lascia il
   dispositivo e nessuna foto viene salvata: alla collezione arriva il nome. */
const FOTO_LATO_MAX = 1600;

/* Il titolo si legge dentro la carta, non nel fotogramma: chi fotografa col
   telefono tiene attorno un po' di tavolo o di mano, e la carta può occupare
   metà o un terzo della foto. Prima si trova il rettangolo della carta (dove
   l'immagine differisce dal tavolo), poi si ritaglia la striscia del titolo da
   lì. Misurato su Sol Ring dal 100% al 40% del fotogramma: la fascia sulla foto
   intera legge il nome solo quando la carta la riempie, quella della carta
   trovata in tutti i casi (confidenza 60–82), mentre le letture sbagliate
   restano sotto 45 e la soglia le scarta. */
const FOTO_CONFIDENZA_MIN = 55;
// Margine bianco attorno alla striscia e ingrandimento doppio: su una carta
// piccola la riga è alta 40–60 px, e a quella misura tesseract non la legge.
const FOTO_BANDA_MARGINE = 24;
const FOTO_BANDA_INGRANDIMENTO = 2;

const lum = (pixel, i) => pixel[i] * 0.299 + pixel[i + 1] * 0.587 + pixel[i + 2] * 0.114;

const trovaRettangoloCarta = tela => {
    // Lavoro su una copia da 240 px: basta a distinguere la carta dal tavolo e
    // costa poco anche su una foto da 1600 px.
    const piccola = document.createElement('canvas');
    piccola.width = 240;
    piccola.height = Math.max(2, Math.round(tela.height * 240 / tela.width));
    const contesto = piccola.getContext('2d', { willReadFrequently: true });
    contesto.drawImage(tela, 0, 0, piccola.width, piccola.height);
    const larghezzaTela = piccola.width, altezzaTela = piccola.height;
    const { data } = contesto.getImageData(0, 0, larghezzaTela, altezzaTela);
    const grigio = (x, y) => lum(data, (y * larghezzaTela + x) * 4);
    // Sfondo: la mediana del bordo del fotogramma, cioè il tavolo o la stanza.
    const bordo = [];
    for (let x = 0; x < larghezzaTela; x++) bordo.push(grigio(x, 0), grigio(x, altezzaTela - 1));
    for (let y = 0; y < altezzaTela; y++) bordo.push(grigio(0, y), grigio(larghezzaTela - 1, y));
    bordo.sort((a, b) => a - b);
    const sfondo = bordo[bordo.length >> 1];
    let sinistra = larghezzaTela, destra = -1, alto = altezzaTela, basso = -1;
    for (let y = 0; y < altezzaTela; y++) {
        for (let x = 0; x < larghezzaTela; x++) {
            if (Math.abs(grigio(x, y) - sfondo) <= 34) continue;
            if (x < sinistra) sinistra = x;
            if (x > destra) destra = x;
            if (y < alto) alto = y;
            if (y > basso) basso = y;
        }
    }
    if (destra <= sinistra) return null;
    const larghezza = destra - sinistra + 1, altezza = basso - alto + 1;
    const area = larghezza * altezza / (larghezzaTela * altezzaTela);
    // Solo un rettangolo con il rapporto di una carta e di dimensioni credibili:
    // un tavolo a pois o un fotogramma tutto occupato non sono una carta.
    const rapporto = larghezza / altezza;
    if (rapporto < 0.55 || rapporto > 0.95 || area < 0.08 || area > 0.97) return null;
    const scala = tela.width / larghezzaTela;
    return { left: sinistra * scala, top: alto * scala, width: larghezza * scala, height: altezza * scala };
};

/* Striscia del titolo: la prima fascia sopra l'arte, ingrandita e con il
   contrasto disteso, perché tesseract legge solo se il nero del titolo e lo
   sfondo della carta sono separati. Il margine bianco tiene la riga lontana
   dal bordo del ritaglio: senza, un pixel di bordo nero cambiava la lettura. */
const bandaDelTitolo = (tela, carta) => {
    const larghezza = carta.width * 0.96, altezza = carta.height * 0.14;
    if (larghezza < 40 || altezza < 10) return null;
    const banda = document.createElement('canvas');
    banda.width = Math.round(larghezza * FOTO_BANDA_INGRANDIMENTO) + FOTO_BANDA_MARGINE * 2;
    banda.height = Math.round(altezza * FOTO_BANDA_INGRANDIMENTO) + FOTO_BANDA_MARGINE * 2;
    const contesto = banda.getContext('2d', { willReadFrequently: true });
    contesto.fillStyle = '#fff';
    contesto.fillRect(0, 0, banda.width, banda.height);
    contesto.drawImage(
        tela,
        carta.left + carta.width * 0.02, carta.top + carta.height * 0.02, larghezza, altezza,
        FOTO_BANDA_MARGINE, FOTO_BANDA_MARGINE, banda.width - FOTO_BANDA_MARGINE * 2, banda.height - FOTO_BANDA_MARGINE * 2
    );
    const immagine = contesto.getImageData(0, 0, banda.width, banda.height);
    const pixel = immagine.data;
    let minimo = 255, massimo = 0;
    for (let i = 0; i < pixel.length; i += 4) {
        const valore = lum(pixel, i);
        pixel[i] = valore;
        if (valore < minimo) minimo = valore;
        if (valore > massimo) massimo = valore;
    }
    const intervallo = Math.max(1, massimo - minimo);
    for (let i = 0; i < pixel.length; i += 4) {
        const valore = Math.round((pixel[i] - minimo) * 255 / intervallo);
        pixel[i] = pixel[i + 1] = pixel[i + 2] = valore;
        pixel[i + 3] = 255;
    }
    contesto.putImageData(immagine, 0, 0);
    return banda;
};

const titoloNellaBanda = async (banda, worker) => {
    const { data } = await worker.recognize(banda, {}, { blocks: true });
    const righe = (data.blocks || []).flatMap(blocco => blocco.paragraphs || [])
        .flatMap(paragrafo => paragrafo.lines || [])
        .filter(riga => /[\p{L}]{3}/u.test(riga.text))
        .sort((a, b) => b.confidence - a.confidence);
    for (const riga of righe) {
        const nome = cleanOcrTitle(riga.text);
        // Un titolo inizia con la maiuscola, e una riga appoggiata al bordo del
        // ritaglio è un titolo tagliato: meglio nessun nome che mezzo nome.
        const tagliata = riga.bbox.x0 <= FOTO_BANDA_MARGINE - 2 || riga.bbox.x1 >= banda.width - FOTO_BANDA_MARGINE + 2;
        if (nome.length < 3 || nome.length > 100 || !/^\p{Lu}/u.test(nome) || tagliata || isSectionHeading(nome)) continue;
        return riga.confidence >= FOTO_CONFIDENZA_MIN ? nome : '';
    }
    return '';
};

const nomeDallaFoto = async (bitmap, worker) => {
    const scala = Math.min(1, FOTO_LATO_MAX / Math.max(bitmap.width, bitmap.height));
    const tela = document.createElement('canvas');
    tela.width = Math.round(bitmap.width * scala);
    tela.height = Math.round(bitmap.height * scala);
    tela.getContext('2d').drawImage(bitmap, 0, 0, tela.width, tela.height);
    bitmap.close();
    // Riconoscere l'intera foto non funziona: su una carta vera tesseract legge
    // il testo della carta (o l'arte) e il nome non esce mai come riga. Senza
    // rettangolo riconosciuto si presume la carta a tutta foto, come prima.
    const altezzaCarta = Math.min(tela.height, tela.width * 88 / 63);
    const carta = trovaRettangoloCarta(tela) || {
        left: (tela.width - altezzaCarta * 63 / 88) / 2,
        top: (tela.height - altezzaCarta) / 2,
        width: altezzaCarta * 63 / 88,
        height: altezzaCarta
    };
    const banda = bandaDelTitolo(tela, carta);
    if (!banda) return '';
    try {
        return await titoloNellaBanda(banda, worker);
    } catch {
        return '';
    }
};

/**
 * Foto di carte (una carta per foto) → nomi da cercare nel catalogo. Il lavoro
 * resta sul dispositivo; `unreadable` conta le foto in cui il nome non si legge.
 */
export async function scanMagicCardPhotos(files, onProgress = () => {}) {
    const worker = await creaWorkerOcr(6);
    const letti = [];
    let illeggibili = 0;
    try {
        for (const [indice, file] of files.entries()) {
            onProgress(`Leggo la foto ${indice + 1} di ${files.length}…`);
            try {
                const nome = await nomeDallaFoto(await createImageBitmap(file), worker);
                if (nome) letti.push(nome);
                else illeggibili++;
            } catch {
                illeggibili++;
            }
        }
    } finally {
        await worker.terminate();
    }
    if (!letti.length) {
        throw new Error(illeggibili
            ? 'In nessuna foto ho letto il nome: inquadra la carta dritta, intera e ben illuminata.'
            : 'Nessuna foto da leggere.');
    }
    const uniti = new Map();
    for (const nome of letti) {
        const chiave = nome.toLocaleLowerCase();
        uniti.set(chiave, { name: nome, quantity: (uniti.get(chiave)?.quantity || 0) + 1 });
    }
    return { cards: [...uniti.values()], unreadable: illeggibili };
}

export async function scanMagicDocument(file, onProgress = () => {}) {
    if (file.name.toLowerCase().endsWith('.docx') || file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
        const source = await readDocx(file);
        const parsed = parseMagicCardList(source);
        if (!parsed.cards.length) throw new Error('Non ho trovato nomi di carte nel DOCX. Usa una carta per riga, per esempio “1 Sol Ring”.');
        onProgress(`Trovate ${parsed.cards.length} carte nel DOCX, senza usare l’AI.`);
        return parsed.cards;
    }
    if (file.name.toLowerCase().endsWith('.txt') || file.type === 'text/plain') {
        if (file.size > 2 * 1024 * 1024) throw new Error('Il file di testo supera il limite di 2 MB.');
        const parsed = parseMagicCardList(await file.text());
        if (!parsed.cards.length) throw new Error('Non ho trovato nomi di carte. Usa una carta per riga, per esempio “1 Sol Ring”.');
        onProgress(`Trovate ${parsed.cards.length} carte dalla lista, senza usare l’AI.`);
        return parsed.cards;
    }
    if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
        // Nessun eval: compatibile con la CSP script-src 'self'.
        const pdf = await getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
        if (pdf.numPages > 30) throw new Error('Il PDF supera il limite di 30 pagine per scansione.');
        let text = '';
        for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
            const page = await pdf.getPage(pageNo), content = await page.getTextContent();
            text += `\n${content.items.map(item => `${item.str || ''}${item.hasEOL ? '\n' : ' '}`).join('')}`;
        }
        if (text.replace(/\s/g, '').length > 40) {
            const parsed = parseMagicCardList(text);
            if (parsed.cards.length && parsed.ratio >= 0.5) {
                onProgress(`Trovate ${parsed.cards.length} carte nel testo del PDF, senza usare l’AI.`);
                return parsed.cards;
            }
            onProgress('Interpreto la lista PDF…');
            return requestScan({ text: text.slice(0, 24000) }, onProgress);
        }
        onProgress('Leggo localmente i titoli delle carte…');
        const all = [];
        let worker = null;
        try {
            worker = await creaWorkerOcr(3);
            for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
                onProgress(`Riconosco i nomi nella pagina ${pageNo} di ${pdf.numPages}…`);
                const page = await pdf.getPage(pageNo), viewport = page.getViewport({ scale: 2 });
                const canvas = document.createElement('canvas'); canvas.width = viewport.width; canvas.height = viewport.height;
                await page.render({ canvas, viewport }).promise;
                all.push(...await extractProxySheetNames(canvas, worker));
            }
        } catch (error) {
            // Se il browser non supporta il core locale, resta disponibile la
            // scansione AI già dichiarata nell'informativa.
            console.warn('OCR locale non disponibile:', error);
        } finally {
            await worker?.terminate();
        }
        if (all.length) {
            const unique = new Map();
            for (const card of all) {
                const key = card.name.toLocaleLowerCase();
                const entry = unique.get(key) || { name: card.name, quantity: 0, alternatives: [] };
                entry.quantity += card.quantity || 1;
                for (const alternative of card.alternatives || []) {
                    if (!entry.alternatives.some(value => value.toLocaleLowerCase() === alternative.toLocaleLowerCase())) entry.alternatives.push(alternative);
                }
                unique.set(key, entry);
            }
            const cards = [...unique.values()];
            onProgress(`Riconosciute ${cards.length} carte in locale, senza inviare le pagine all’AI.`);
            return cards;
        }
        onProgress('OCR locale senza risultati; provo la scansione AI di una pagina alla volta…');
        const images = [];
        for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
            const page = await pdf.getPage(pageNo), viewport = page.getViewport({ scale: 1.25 });
            const canvas = document.createElement('canvas'); canvas.width = viewport.width; canvas.height = viewport.height;
            await page.render({ canvas, viewport }).promise;
            images.push(canvasImageData(canvas));
        }
        return scanImages(images, onProgress);
    }
    if (!file.type.startsWith('image/')) throw new Error('Formato non supportato. Scegli immagini o PDF.');
    onProgress('Analizzo l’immagine con l’Oracolo…');
    return requestScan({ images: [await imageData(file)] }, onProgress);
}
