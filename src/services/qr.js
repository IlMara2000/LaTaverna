// Generatore QR minimale (byte mode, correzione M, versioni 1–10) senza
// dipendenze esterne: serve solo per il link della stanza del Party Game.
// Il link è corto (circa 40–60 caratteri), quindi bastano le versioni basse.

// [ec codewords per blocco, blocchi gruppo 1, dati per blocco gruppo 1, blocchi gruppo 2, dati per blocco gruppo 2]
const ECC_M = {
    1: [10, 1, 16, 0, 0], 2: [16, 1, 28, 0, 0], 3: [26, 1, 44, 0, 0], 4: [18, 2, 32, 0, 0],
    5: [24, 2, 43, 0, 0], 6: [16, 4, 27, 0, 0], 7: [18, 4, 31, 0, 0], 8: [22, 2, 38, 2, 39],
    9: [22, 3, 36, 2, 37], 10: [26, 4, 43, 1, 44]
};
const ALIGN = {
    1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30],
    6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50]
};

const gfExp = new Uint8Array(512);
const gfLog = new Uint8Array(256);
(() => {
    let value = 1;
    for (let i = 0; i < 255; i += 1) {
        gfExp[i] = value;
        gfLog[value] = i;
        value <<= 1;
        if (value & 0x100) value ^= 0x11d;
    }
    for (let i = 255; i < 512; i += 1) gfExp[i] = gfExp[i - 255];
})();
const gfMul = (a, b) => (a === 0 || b === 0 ? 0 : gfExp[gfLog[a] + gfLog[b]]);
const gfPow = exponent => gfExp[(exponent % 255 + 255) % 255];

function generatorPolynomial(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i += 1) {
        const next = new Array(poly.length + 1).fill(0);
        const root = gfPow(i);
        for (let j = 0; j < poly.length; j += 1) {
            next[j] ^= poly[j];
            next[j + 1] ^= gfMul(poly[j], root);
        }
        poly = next;
    }
    return poly;
}

function reedSolomon(data, ecLength) {
    const generator = generatorPolynomial(ecLength);
    const remainder = data.concat(new Array(ecLength).fill(0));
    for (let i = 0; i < data.length; i += 1) {
        const factor = remainder[i];
        if (!factor) continue;
        for (let j = 0; j < generator.length; j += 1) {
            remainder[i + j] ^= gfMul(generator[j], factor);
        }
    }
    return remainder.slice(data.length);
}

function dataCapacity(version) {
    const [, blocks1, data1, blocks2, data2] = ECC_M[version];
    return blocks1 * data1 + blocks2 * data2;
}

const utf8 = text => Array.from(new TextEncoder().encode(String(text)));

function encodeCodewords(bytes, version) {
    const bits = [];
    const push = (value, length) => {
        for (let i = length - 1; i >= 0; i -= 1) bits.push((value >> i) & 1);
    };
    push(0b0100, 4); // byte mode
    push(bytes.length, version <= 9 ? 8 : 16);
    bytes.forEach(byte => push(byte, 8));
    const capacityBits = dataCapacity(version) * 8;
    for (let i = 0; i < 4 && bits.length < capacityBits; i += 1) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    const codewords = [];
    for (let i = 0; i < bits.length; i += 8) {
        let value = 0;
        for (let j = 0; j < 8; j += 1) value = (value << 1) | bits[i + j];
        codewords.push(value);
    }
    const pads = [0xec, 0x11];
    let padIndex = 0;
    while (codewords.length < dataCapacity(version)) {
        codewords.push(pads[padIndex % 2]);
        padIndex += 1;
    }
    return codewords;
}

function buildCodewords(bytes, version) {
    const [ecLength, blocks1, data1, blocks2, data2] = ECC_M[version];
    const all = encodeCodewords(bytes, version);
    const blocks = [];
    let offset = 0;
    for (let i = 0; i < blocks1; i += 1) {
        const data = all.slice(offset, offset + data1);
        offset += data1;
        blocks.push({ data, ec: reedSolomon(data, ecLength) });
    }
    for (let i = 0; i < blocks2; i += 1) {
        const data = all.slice(offset, offset + data2);
        offset += data2;
        blocks.push({ data, ec: reedSolomon(data, ecLength) });
    }
    const result = [];
    const maxData = Math.max(...blocks.map(block => block.data.length));
    for (let i = 0; i < maxData; i += 1) {
        blocks.forEach(block => { if (i < block.data.length) result.push(block.data[i]); });
    }
    for (let i = 0; i < ecLength; i += 1) {
        blocks.forEach(block => result.push(block.ec[i]));
    }
    return result;
}

const bchDigit = value => {
    let digit = 0;
    let current = value;
    while (current !== 0) { digit += 1; current >>>= 1; }
    return digit;
};
function bchFormat(data) {
    let value = data << 10;
    while (bchDigit(value) - bchDigit(0x537) >= 0) value ^= 0x537 << (bchDigit(value) - bchDigit(0x537));
    return ((data << 10) | value) ^ 0x5412;
}
function bchVersion(version) {
    let value = version << 12;
    while (bchDigit(value) - bchDigit(0x1f25) >= 0) value ^= 0x1f25 << (bchDigit(value) - bchDigit(0x1f25));
    return (version << 12) | value;
}

const maskTest = (mask, row, col) => {
    switch (mask) {
        case 0: return (row + col) % 2 === 0;
        case 1: return row % 2 === 0;
        case 2: return col % 3 === 0;
        case 3: return (row + col) % 3 === 0;
        case 4: return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
        case 5: return ((row * col) % 2) + ((row * col) % 3) === 0;
        case 6: return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
        default: return (((row * col) % 3) + ((row + col) % 2)) % 2 === 0;
    }
};

function penalty(matrix) {
    const size = matrix.length;
    let score = 0;
    // Regole 1 e 3: righe e colonne con moduli uguali consecutivi / pattern finder-like.
    const lineScore = line => {
        let run = 1;
        let total = 0;
        for (let i = 1; i < line.length; i += 1) {
            if (line[i] === line[i - 1]) run += 1;
            else {
                if (run >= 5) total += 3 + run - 5;
                run = 1;
            }
        }
        if (run >= 5) total += 3 + run - 5;
        const text = line.map(cell => (cell ? '1' : '0')).join('');
        for (const pattern of ['10111010000', '00001011101']) {
            let index = text.indexOf(pattern);
            while (index !== -1) { total += 40; index = text.indexOf(pattern, index + 1); }
        }
        return total;
    };
    for (let i = 0; i < size; i += 1) {
        score += lineScore(matrix[i]);
        score += lineScore(matrix.map(row => row[i]));
    }
    // Regola 2: blocchi 2x2 dello stesso colore.
    for (let r = 0; r < size - 1; r += 1) {
        for (let c = 0; c < size - 1; c += 1) {
            const v = matrix[r][c];
            if (v === matrix[r][c + 1] && v === matrix[r + 1][c] && v === matrix[r + 1][c + 1]) score += 3;
        }
    }
    // Regola 4: bilanciamento chiaro/scuro.
    const dark = matrix.reduce((sum, row) => sum + row.filter(Boolean).length, 0);
    const total = size * size;
    score += Math.floor(Math.abs(dark * 100 / total - 50) / 5) * 10;
    return score;
}

function buildMatrix(codewords, version, mask) {
    const size = version * 4 + 17;
    const modules = Array.from({ length: size }, () => new Array(size).fill(false));
    const reserved = Array.from({ length: size }, () => new Array(size).fill(false));
    const set = (row, col, dark, isFunction = true) => {
        if (row < 0 || col < 0 || row >= size || col >= size) return;
        modules[row][col] = Boolean(dark);
        if (isFunction) reserved[row][col] = true;
    };
    // Finder + separatori.
    const finder = (top, left) => {
        for (let r = -1; r <= 7; r += 1) {
            for (let c = -1; c <= 7; c += 1) {
                const row = top + r, col = left + c;
                if (row < 0 || col < 0 || row >= size || col >= size) continue;
                const inBorder = r === -1 || r === 7 || c === -1 || c === 7;
                const dark = !inBorder && (
                    r === 0 || r === 6 || c === 0 || c === 6
                    || (r >= 2 && r <= 4 && c >= 2 && c <= 4)
                );
                set(row, col, dark);
            }
        }
    };
    finder(0, 0);
    finder(0, size - 7);
    finder(size - 7, 0);
    // Timing.
    for (let i = 0; i < size; i += 1) {
        reserved[6][i] = true;
        reserved[i][6] = true;
        if (i >= 8 && i <= size - 9) {
            set(6, i, i % 2 === 0);
            set(i, 6, i % 2 === 0);
        }
    }
    // Alignment.
    const positions = ALIGN[version];
    const last = positions.length - 1;
    positions.forEach((row, ri) => positions.forEach((col, ci) => {
        if ((ri === 0 && ci === 0) || (ri === 0 && ci === last) || (ri === last && ci === 0)) return;
        for (let dr = -2; dr <= 2; dr += 1) {
            for (let dc = -2; dc <= 2; dc += 1) {
                const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
                set(row + dr, col + dc, dark);
            }
        }
    }));
    // Aree riservate per formato, modulo scuro e versione.
    for (let i = 0; i <= 8; i += 1) {
        reserved[8][i] = true;
        reserved[i][8] = true;
    }
    for (let i = size - 8; i < size; i += 1) {
        reserved[8][i] = true;
        reserved[i][8] = true;
    }
    reserved[size - 8][8] = true;
    set(size - 8, 8, true);
    if (version >= 7) {
        for (let r = 0; r < 6; r += 1) {
            for (let c = size - 11; c <= size - 9 && c >= 0; c += 1) {
                reserved[r][c] = true;
                reserved[c][r] = true;
            }
        }
    }
    // Dati: serpentina a coppie di colonne da destra a sinistra.
    let bitIndex = 0;
    const totalBits = codewords.length * 8;
    const bitAt = index => (index < totalBits ? (codewords[index >> 3] >> (7 - (index & 7))) & 1 : 0);
    let upward = true;
    for (let right = size - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5;
        for (let step = 0; step < size; step += 1) {
            const row = upward ? size - 1 - step : step;
            for (let offset = 0; offset < 2; offset += 1) {
                const col = right - offset;
                if (reserved[row][col]) continue;
                let bit = bitAt(bitIndex);
                bitIndex += 1;
                if (maskTest(mask, row, col)) bit ^= 1;
                modules[row][col] = Boolean(bit);
            }
        }
        upward = !upward;
    }
    // Formato (ECC M = 00) e maschera.
    const formatBits = bchFormat((0b00 << 3) | mask);
    for (let i = 0; i < 15; i += 1) {
        const bit = (formatBits >> i) & 1;
        let row, col;
        if (i < 6) { row = i; col = 8; }
        else if (i < 8) { row = i + 1; col = 8; }
        else { row = size - 15 + i; col = 8; }
        modules[row][col] = Boolean(bit);
        if (i < 8) { row = 8; col = size - i - 1; }
        else if (i < 9) { row = 8; col = 15 - i; }
        else { row = 8; col = 15 - i - 1; }
        modules[row][col] = Boolean(bit);
    }
    // Versione (solo da 7 in su).
    if (version >= 7) {
        const versionBits = bchVersion(version);
        for (let i = 0; i < 18; i += 1) {
            const bit = (versionBits >> i) & 1;
            modules[Math.floor(i / 3)][i % 3 + size - 11] = Boolean(bit);
            modules[i % 3 + size - 11][Math.floor(i / 3)] = Boolean(bit);
        }
    }
    return modules;
}

export function qrMatrix(text) {
    const bytes = utf8(text);
    let version = 1;
    while (version <= 10) {
        const headerBits = 4 + (version <= 9 ? 8 : 16);
        if (bytes.length * 8 + headerBits <= dataCapacity(version) * 8) break;
        version += 1;
    }
    if (version > 10) throw new Error('Testo troppo lungo per il QR.');
    const codewords = buildCodewords(bytes, version);
    let best = null;
    let bestScore = Infinity;
    for (let mask = 0; mask < 8; mask += 1) {
        const matrix = buildMatrix(codewords, version, mask);
        const score = penalty(matrix);
        if (score < bestScore) { best = matrix; bestScore = score; }
    }
    return best;
}

export function qrSvg(text, { margin = 4, dark = '#0e0f12', light = '#ffffff', label = 'Codice QR per entrare nella stanza' } = {}) {
    const matrix = qrMatrix(text);
    const size = matrix.length;
    const total = size + margin * 2;
    let path = '';
    for (let r = 0; r < size; r += 1) {
        for (let c = 0; c < size; c += 1) {
            if (matrix[r][c]) path += `M${c + margin} ${r + margin}h1v1h-1z`;
        }
    }
    return `<svg class="party-qr" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" role="img" aria-label="${label}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" rx="1.5" fill="${light}"/><path d="${path}" fill="${dark}"/></svg>`;
}
