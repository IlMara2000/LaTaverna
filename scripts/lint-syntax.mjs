// `npm run lint`: controllo sintassi server + controllo scala tipografica bottoni.
// Il controllo sintassi parsava il codice server; il controllo bottoni impedisce
// regressioni come il RIMUOVI a 9.28px: segnala font-size letterale in regole
// `.btn-*` e inline style con font-size su un elemento <button>.
import { execFile } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, '..');
const TARGETS = ['api', 'worker', 'scripts'];

const walk = async directory => {
    const entries = await readdir(directory, { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
        if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
        const full = path.join(directory, entry.name);
        if (entry.isDirectory()) files.push(...await walk(full));
        else if (/\.(m?js)$/.test(entry.name)) files.push(full);
    }
    return files;
};

// ---------- 1. sintassi server ----------
const serverFiles = [];
for (const target of TARGETS) {
    try {
        serverFiles.push(...await walk(path.join(ROOT, target)));
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;
    }
}

let failed = 0;
for (const file of serverFiles) {
    try {
        await run(process.execPath, ['--check', file]);
    } catch (error) {
        failed += 1;
        console.error(`\n✘ ${path.relative(ROOT, file)}\n${error.stderr || error.message}`);
    }
}

// ---------- 2. scala tipografica bottoni ----------
// Allowlist: eccezioni preesistenti intenzionali, documentate. Chiave = "relPath::marker".
const ALLOWLIST = new Set([
    // Pannelli densi: bottoni volutamente più piccoli della base.
    'src/styles/global.css::.token-inspector-actions .btn-primary',
    'src/styles/global.css::.token-inspector-actions .btn-back-glass',
    'src/styles/global.css::.game-master-header .game-btn-action',
    'src/styles/global.css::.game-master-header .btn-back-glass',
    // CTA grandi del form personaggi: volutamente più grandi della base.
    'src/components/features/characters/CharList.js::openCreateChar',
    'src/components/features/characters/CharList.js::submitCharBtn',
    // Bottone primario amethyst glow: font-size 13px parte del suo design.
    'src/components/ui/AuthInput.js::${id}',
    'src/components/ui/PrimaryBtn.js::${id}',
]);

const buttonViolations = [];

// 2a. CSS: font-size letterale in regole il cui selettore contiene .btn-*
const walkFiles = async (dir, exts) => {
    const out = [];
    let entries;
    try { entries = await readdir(dir, { withFileTypes: true }); }
    catch (e) { if (e.code === 'ENOENT') return out; throw e; }
    for (const entry of entries) {
        if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...await walkFiles(full, exts));
        else if (exts.some(e => entry.name.endsWith(e))) out.push(full);
    }
    return out;
};

const parseCssRules = (text) => {
    const rules = [];
    const strip = text.replace(/\/\*[\s\S]*?\*\//g, '');
    function walk(str) {
        let selStart = 0;
        let i = 0;
        while (i < str.length) {
            if (str[i] === '{') {
                const sel = str.slice(selStart, i).trim();
                let d = 1, j = i + 1;
                while (j < str.length && d > 0) {
                    if (str[j] === '{') d++;
                    else if (str[j] === '}') d--;
                    j++;
                }
                const body = str.slice(i + 1, j - 1);
                if (sel.startsWith('@')) {
                    walk(body);
                } else {
                    rules.push({ selector: sel, body, index: selStart });
                }
                i = j;
                selStart = j;
            } else {
                i++;
            }
        }
    }
    walk(strip);
    return rules;
};

const cssFiles = await walkFiles(path.join(ROOT, 'src'), ['.css']);
for (const file of cssFiles) {
    const text = await readFile(file, 'utf8');
    const rel = path.relative(ROOT, file);
    for (const rule of parseCssRules(text)) {
        if (!/\.btn[-\w]*/.test(rule.selector)) continue;
        const m = rule.body.match(/font-size\s*:\s*([^;]+)/i);
        if (!m) continue;
        const val = m[1].trim();
        // letterale = contiene una cifra (es. 12px, 0.78rem, clamp(...)); var(...) è ok
        if (!/\d/.test(val)) continue;
        if (/^var\(/.test(val)) continue;
        const selectorKey = rule.selector.replace(/\s+/g, ' ').trim();
        const parts = selectorKey.split(',').map(s => s.trim());
        if (parts.some(p => ALLOWLIST.has(`${rel}::${p}`))) continue;
        const line = text.slice(0, rule.index).split('\n').length;
        buttonViolations.push(`${rel}:${line} — regola .btn-* con font-size letterale: ${selectorKey} { font-size: ${val}; }`);
    }
}

// 2b. JS/JSX/TS/TSX/HTML: inline style con font-size su un elemento <button>
const codeFiles = await walkFiles(path.join(ROOT, 'src'), ['.js', '.jsx', '.ts', '.tsx', '.html']);
const buttonTagRe = /<button\b([\s\S]*?)>/gi;
for (const file of codeFiles) {
    const text = await readFile(file, 'utf8');
    const rel = path.relative(ROOT, file);
    let m;
    buttonTagRe.lastIndex = 0;
    while ((m = buttonTagRe.exec(text)) !== null) {
        const attrs = m[1];
        if (!/font-?[sS]ize/.test(attrs)) continue;
        // estrai il valore
        const valMatch = attrs.match(/font-?[sS]ize\s*[:=]\s*['"`]?([^'"`)>}]+)/);
        const val = valMatch ? valMatch[1].trim() : '';
        if (val && !/\d/.test(val)) continue;
        // marker per allowlist: id="..." oppure class="..."
        const idMatch = attrs.match(/\bid\s*=\s*["']([^"']+)["']/);
        const classMatch = attrs.match(/\bclass(?:Name)?\s*=\s*["']([^"']+)["']/);
        const marker = idMatch ? idMatch[1] : (classMatch ? classMatch[1].split(/\s+/)[0] : attrs.slice(0, 40).trim());
        const allowKey = `${rel}::${marker}`;
        if (ALLOWLIST.has(allowKey)) continue;
        const line = text.slice(0, m.index).split('\n').length;
        buttonViolations.push(`${rel}:${line} — <button> con font-size inline (marker: ${marker})`);
    }
}

if (buttonViolations.length) {
    console.error(`\nBottoni: ${buttonViolations.length} font-size letterale non consentito:`);
    for (const v of buttonViolations) console.error(`  ✘ ${v}`);
    console.error(`\nUsa var(--btn-font)/var(--btn-font-sm) o rimuovi il font-size inline; aggiorna ALLOWLIST solo per eccezioni documentate.`);
}

if (failed || buttonViolations.length) {
    if (failed) console.error(`\nSintassi non valida in ${failed} file su ${serverFiles.length}.`);
    process.exit(1);
}

console.log(`Sintassi verificata su ${serverFiles.length} file (api/, worker/, scripts/).`);
console.log(`Bottoni: nessun font-size letterale non consentito.`);
