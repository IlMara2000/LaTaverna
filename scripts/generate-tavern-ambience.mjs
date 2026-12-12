// Genera l'ambienza di base della Taverna: loop procedurale, nessun campione
// esterno e nessuna musica protetta. Camino, brusio lontano, bicchieri e legno
// sono sintetizzati da rumore filtrato ed eventi casuali con seme fisso, così
// la traccia è riproducibile identica a ogni generazione.
//
// Uso: node scripts/generate-tavern-ambience.mjs
// Scrive public/audio/tavern-ambience.m4a (AAC 48 kbps, richiede afconvert/macOS;
// senza afconvert lascia il WAV accanto allo script e lo segnala).
import { execFileSync } from 'node:child_process';
import { writeFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAMPLE_RATE = 44100;
const DURATION = 45;          // secondi di loop
const CROSSFADE = 2.5;        // secondi di incrocio testa/coda per loop pulito
const TOTAL = DURATION + CROSSFADE;
const frames = Math.floor(TOTAL * SAMPLE_RATE);

// RNG con seme: stessa traccia a ogni generazione.
let seed = 20261212;
const random = () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
};
const between = (min, max) => min + random() * (max - min);

const left = new Float32Array(frames);
const right = new Float32Array(frames);
const add = (i, value, pan) => {
    if (i < 0 || i >= frames) return;
    left[i] += value * Math.cos((pan + 1) * Math.PI / 4);
    right[i] += value * Math.sin((pan + 1) * Math.PI / 4);
};

// --- Camino: rumore marrone filtrato, con lenta variazione di intensità ---
for (const [channel, pan] of [[0, -0.25], [1, 0.25]]) {
    let brown = 0, low = 0, wander = 0.8;
    for (let i = 0; i < frames; i++) {
        brown = (brown + 0.02 * (random() * 2 - 1)) / 1.02;
        low += 0.08 * (brown * 3.5 - low);               // passa-basso ~350 Hz
        if (i % 4410 === 0) wander = Math.min(1.15, Math.max(0.55, wander + between(-0.12, 0.12)));
        const t = i / SAMPLE_RATE;
        const swell = 0.85 + 0.15 * Math.sin(2 * Math.PI * t / 17 + channel * 2.1);
        add(i, low * 0.5 * wander * swell, pan);
    }
}
// Scoppiettii del fuoco: brevi impulsi di rumore con decadimento rapido.
for (let n = 0; n < 260; n++) {
    const start = Math.floor(random() * frames);
    const length = Math.floor(between(0.004, 0.03) * SAMPLE_RATE);
    const pan = between(-0.7, 0.7), level = between(0.02, 0.16);
    let prev = 0;
    for (let j = 0; j < length; j++) {
        const noise = random() * 2 - 1;
        const bright = noise - prev; prev = noise;       // enfasi sugli acuti
        add(start + j, bright * level * Math.exp(-j / (length * 0.35)), pan);
    }
}

// --- Brusio lontano: voci inintelligibili, rumore in banda con gating sillabico ---
for (let voice = 0; voice < 7; voice++) {
    const pan = between(-0.85, 0.85);
    const level = between(0.012, 0.03);
    const period = between(23, 31);
    let lowA = 0, lowB = 0, gate = 0, gateTarget = 0, nextGate = 0;
    for (let i = 0; i < frames; i++) {
        if (i >= nextGate) {
            gateTarget = random() < 0.62 ? between(0.35, 1) : 0;
            nextGate = i + Math.floor(between(0.09, 0.42) * SAMPLE_RATE);
        }
        gate += 0.004 * (gateTarget - gate);
        const noise = random() * 2 - 1;
        lowA += 0.16 * (noise - lowA);                   // taglia gli acuti
        lowB += 0.035 * (lowA - lowB);                   // taglia i gravi: resta la banda vocale
        const t = i / SAMPLE_RATE;
        const presence = 0.7 + 0.3 * Math.sin(2 * Math.PI * t / period + voice * 1.7);
        add(i, (lowA - lowB) * level * gate * presence * 2.4, pan);
    }
}

// --- Bicchieri e boccali: parziali sinusoidali con decadimento ---
for (let n = 0; n < 12; n++) {
    const start = Math.floor(between(0.03, 0.97) * frames);
    const pan = between(-0.8, 0.8), level = between(0.008, 0.028);
    const base = between(2100, 3300);
    for (const [ratio, gain] of [[1, 1], [1.34, 0.55], [1.92, 0.3]]) {
        const length = Math.floor(0.45 * SAMPLE_RATE);
        for (let j = 0; j < length; j++) {
            const t = j / SAMPLE_RATE;
            add(start + j, Math.sin(2 * Math.PI * base * ratio * t) * level * gain * Math.exp(-t * 14), pan);
        }
    }
}
// --- Legno: tonfi sordi e un paio di scricchiolii ---
for (let n = 0; n < 8; n++) {
    const start = Math.floor(between(0.03, 0.97) * frames);
    const pan = between(-0.6, 0.6), level = between(0.03, 0.07), freq = between(70, 110);
    const length = Math.floor(0.28 * SAMPLE_RATE);
    for (let j = 0; j < length; j++) {
        const t = j / SAMPLE_RATE;
        add(start + j, Math.sin(2 * Math.PI * freq * t) * level * Math.exp(-t * 16), pan);
    }
}
for (let n = 0; n < 3; n++) {
    const start = Math.floor(between(0.05, 0.9) * frames);
    const pan = between(-0.7, 0.7), length = Math.floor(between(0.5, 0.9) * SAMPLE_RATE);
    let phase = 0;
    for (let j = 0; j < length; j++) {
        const p = j / length;
        const freq = 320 - 140 * p + 30 * Math.sin(p * 40);
        phase += 2 * Math.PI * freq / SAMPLE_RATE;
        add(start + j, Math.sin(phase) * 0.012 * Math.sin(Math.PI * p) * (0.6 + 0.4 * Math.sin(p * 90)), pan);
    }
}

// --- Loop pulito: incrocia la coda sulla testa con dissolvenza equal-power ---
const outFrames = Math.floor(DURATION * SAMPLE_RATE);
const fadeFrames = Math.floor(CROSSFADE * SAMPLE_RATE);
const outL = new Float32Array(outFrames);
const outR = new Float32Array(outFrames);
for (let i = 0; i < outFrames; i++) {
    if (i < fadeFrames) {
        const p = i / fadeFrames;
        const a = Math.cos(p * Math.PI / 2), b = Math.sin(p * Math.PI / 2);
        outL[i] = left[outFrames + i] * a + left[i] * b;
        outR[i] = right[outFrames + i] * a + right[i] * b;
    } else {
        outL[i] = left[i];
        outR[i] = right[i];
    }
}
// Normalizza a picco -12 dB: sottofondo presente ma mai invadente.
let peak = 0;
for (let i = 0; i < outFrames; i++) peak = Math.max(peak, Math.abs(outL[i]), Math.abs(outR[i]));
const gain = Math.pow(10, -12 / 20) / peak;

// --- Scrive WAV 16 bit e converte in AAC leggero ---
const wav = Buffer.alloc(44 + outFrames * 4);
wav.write('RIFF', 0); wav.writeUInt32LE(36 + outFrames * 4, 4); wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22);
wav.writeUInt32LE(SAMPLE_RATE, 24); wav.writeUInt32LE(SAMPLE_RATE * 4, 28);
wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36);
wav.writeUInt32LE(outFrames * 4, 40);
for (let i = 0; i < outFrames; i++) {
    wav.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(outL[i] * gain * 32767))), 44 + i * 4);
    wav.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(outR[i] * gain * 32767))), 46 + i * 4);
}
const wavPath = path.join(root, 'scripts', 'tavern-ambience.wav');
const m4aPath = path.join(root, 'public', 'audio', 'tavern-ambience.m4a');
writeFileSync(wavPath, wav);
try {
    execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '48000', wavPath, m4aPath]);
    unlinkSync(wavPath);
    console.log(`Ambience generata: ${m4aPath}`);
} catch {
    console.log(`afconvert non disponibile: WAV lasciato in ${wavPath}, convertilo in AAC 48 kbps.`);
}
