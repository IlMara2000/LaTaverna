// Sistema di compressione asset della Taverna.
//
// Uso:
//   node scripts/compress-assets.mjs           -> solo report (non tocca niente)
//   node scripts/compress-assets.mjs --apply   -> converte, aggiorna i riferimenti
//                                                 e rimuove gli originali sostituiti
//
// Cosa fa, senza cambiare la struttura (stesse cartelle, stessi nomi):
//   - Immagini JPG/PNG sopra i 50 KB in public/ -> WebP qualità 80
//     (le icone logo*.png sono escluse: servono in PNG per touch-icon/manifest).
//   - WebP sopra i 250 KB -> ricodifica qualità 80, sostituiti solo se
//     risparmiano almeno il 15%.
//   - Audio MP3 in public/audio/ -> AAC .m4a a 96 kbps con afconvert (macOS).
//     I sottofondi non hanno bisogno dei 160 kbps originali.
// Con --apply i riferimenti in src/, index.html e vercel.json vengono
// aggiornati alla nuova estensione e l'originale viene rimosso solo dopo
// aver verificato che il file compresso esista e pesi meno.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const apply = process.argv.includes('--apply');
const IMAGE_MIN_BYTES = 50 * 1024;
const WEBP_REENCODE_MIN_BYTES = 250 * 1024;
const WEBP_MIN_SAVING = 0.15;
const IMAGE_QUALITY = 80;
const AUDIO_BITRATE = 96000;
const SKIP_IMAGE = /(^|\/)logo\d*\.png$/i;

let sharp = null;
try { sharp = (await import('sharp')).default; } catch { /* segnalato sotto */ }
const hasAfconvert = (() => {
    try { execFileSync('which', ['afconvert'], { stdio: 'ignore' }); return true; }
    catch { return false; }
})();

const kb = bytes => `${Math.round(bytes / 1024)} KB`;
const walk = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
});
const publicFiles = walk(path.join(root, 'public'));
const replacements = []; // { from: '/audio/x.mp3', to: '/audio/x.m4a', fromFile, toFile }
let savedBytes = 0;

async function compressImages() {
    if (!sharp) {
        console.log('Immagini: sharp non disponibile, salto. (npm install -D sharp)');
        return;
    }
    for (const file of publicFiles) {
        const rel = path.relative(path.join(root, 'public'), file);
        const ext = path.extname(file).toLowerCase();
        const size = statSync(file).size;
        if (['.jpg', '.jpeg', '.png'].includes(ext) && size > IMAGE_MIN_BYTES && !SKIP_IMAGE.test(rel)) {
            const out = file.replace(/\.(jpe?g|png)$/i, '.webp');
            const buffer = await sharp(file).webp({ quality: IMAGE_QUALITY }).toBuffer();
            console.log(`IMG  ${rel} ${kb(size)} -> ${path.basename(out)} ${kb(buffer.length)}`);
            if (buffer.length < size) {
                savedBytes += size - buffer.length;
                if (apply) {
                    writeFileSync(out, buffer);
                    replacements.push({ from: `/${rel}`, to: `/${rel.replace(/\.(jpe?g|png)$/i, '.webp')}`, fromFile: file, toFile: out });
                }
            }
        } else if (ext === '.webp' && size > WEBP_REENCODE_MIN_BYTES) {
            const buffer = await sharp(file).webp({ quality: IMAGE_QUALITY }).toBuffer();
            const saving = 1 - buffer.length / size;
            console.log(`WEBP ${rel} ${kb(size)} -> ${kb(buffer.length)} (${Math.round(saving * 100)}%)`);
            if (saving >= WEBP_MIN_SAVING) {
                savedBytes += size - buffer.length;
                if (apply) writeFileSync(file, buffer);
            }
        }
    }
}

function compressAudio() {
    if (!hasAfconvert) {
        console.log('Audio: afconvert non disponibile (serve macOS), salto.');
        return;
    }
    for (const file of publicFiles) {
        if (path.extname(file).toLowerCase() !== '.mp3') continue;
        const rel = path.relative(path.join(root, 'public'), file);
        const out = file.replace(/\.mp3$/i, '.m4a');
        const size = statSync(file).size;
        const tmp = `${out}.tmp.m4a`;
        execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', String(AUDIO_BITRATE), file, tmp]);
        const newSize = statSync(tmp).size;
        console.log(`AUD  ${rel} ${kb(size)} -> ${path.basename(out)} ${kb(newSize)}`);
        if (newSize < size) {
            savedBytes += size - newSize;
            if (apply) {
                execFileSync('mv', [tmp, out]);
                replacements.push({ from: `/${rel}`, to: `/${rel.replace(/\.mp3$/i, '.m4a')}`, fromFile: file, toFile: out });
            } else unlinkSync(tmp);
        } else unlinkSync(tmp);
    }
}

function updateReferences() {
    const targets = [
        ...walk(path.join(root, 'src')).filter(f => /\.(js|css|json|html)$/.test(f)),
        path.join(root, 'index.html'),
        path.join(root, 'vercel.json'),
    ];
    for (const target of targets) {
        let text = readFileSync(target, 'utf8');
        const before = text;
        for (const { from, to } of replacements) text = text.split(from).join(to);
        if (text !== before) {
            writeFileSync(target, text);
            console.log(`REF  aggiornati in ${path.relative(root, target)}`);
        }
    }
}

await compressImages();
compressAudio();

if (apply && replacements.length) {
    updateReferences();
    for (const { fromFile, toFile } of replacements) {
        if (existsSync(toFile) && statSync(toFile).size > 0 && statSync(toFile).size < statSync(fromFile).size) {
            unlinkSync(fromFile);
            console.log(`DEL  ${path.relative(root, fromFile)} (sostituito da ${path.basename(toFile)})`);
        } else {
            console.log(`KEEP ${path.relative(root, fromFile)} (verifica non superata, originale tenuto)`);
        }
    }
}

console.log(`\n${apply ? 'Risparmio applicato' : 'Risparmio stimato'}: ${(savedBytes / 1048576).toFixed(2)} MB`);
if (!apply) console.log('Nessun file toccato. Riesegui con --apply per applicare.');
