// Compatibilità per Chrome/WebView Android vecchi usati ancora su telefoni
// piccoli: il percorso di ingresso non deve bloccarsi per un'API mancante.
// Il build Vite transpila la sintassi (optional chaining, nullish, ...); qui
// aggiungiamo solo le API runtime usate dall'app che mancano fino a Chrome 85+.

if (typeof String.prototype.replaceAll !== 'function') {
    Object.defineProperty(String.prototype, 'replaceAll', {
        configurable: true,
        writable: true,
        value(search, replacement) {
            if (search instanceof RegExp) {
                if (!search.global) throw new TypeError('replaceAll must be called with a global RegExp');
                return this.replace(search, replacement);
            }
            const needle = String(search);
            if (needle === '') return Array.from(this).join(String(replacement));
            return this.split(needle).join(String(replacement));
        }
    });
}

if (typeof Array.prototype.at !== 'function') {
    Object.defineProperty(Array.prototype, 'at', {
        configurable: true,
        writable: true,
        value(index) {
            const i = Math.trunc(Number(index)) || 0;
            return this[i < 0 ? this.length + i : i];
        }
    });
}

if (typeof Object.fromEntries !== 'function') {
    Object.defineProperty(Object, 'fromEntries', {
        configurable: true,
        writable: true,
        value(entries) {
            const out = {};
            for (const entry of entries) out[entry[0]] = entry[1];
            return out;
        }
    });
}

if (typeof globalThis.structuredClone !== 'function') {
    const clone = (value, seen) => {
        if (value === null || typeof value !== 'object') return value;
        if (seen.has(value)) return seen.get(value);
        if (value instanceof Date) return new Date(value.getTime());
        if (value instanceof RegExp) return new RegExp(value.source, value.flags);
        if (value instanceof Map) {
            const out = new Map();
            seen.set(value, out);
            value.forEach((v, k) => out.set(clone(k, seen), clone(v, seen)));
            return out;
        }
        if (value instanceof Set) {
            const out = new Set();
            seen.set(value, out);
            value.forEach(v => out.add(clone(v, seen)));
            return out;
        }
        if (typeof ArrayBuffer !== 'undefined' && value instanceof ArrayBuffer) return value.slice(0);
        if (ArrayBuffer.isView && ArrayBuffer.isView(value)) return new value.constructor(value);
        if (Array.isArray(value)) {
            const out = [];
            seen.set(value, out);
            value.forEach((v, i) => { out[i] = clone(v, seen); });
            return out;
        }
        const out = {};
        seen.set(value, out);
        Object.keys(value).forEach(key => { out[key] = clone(value[key], seen); });
        return out;
    };
    globalThis.structuredClone = value => clone(value, new WeakMap());
}
