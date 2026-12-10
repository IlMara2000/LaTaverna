// Le rotte della SPA e le rewrite di vercel.json sono due elenchi separati:
// /carte, /giochi-di-ruolo, /library e /profilo sono stati 404 in produzione
// perché mancavano nel secondo. Questo test tiene allineati i due elenchi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { PUBLIC_ROUTES } from '../../src/services/publicRoutes.js';

const config = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'));
const rewrites = config.rewrites || [];
// Una sezione (/dnd) può essere coperta solo dal suo sottopercorso (/dnd/:path*).
const sectionSource = path => `/${path.split('/')[1]}/:path*`;

const findingRewrite = path => rewrites.find(rewrite => (
    rewrite.source === path
    || rewrite.source === `${path}/:path*`
    || rewrite.source === sectionSource(path)
));

test('ogni rotta pubblica ha la sua rewrite verso index.html', () => {
    for (const [name, path] of Object.entries(PUBLIC_ROUTES)) {
        const rewrite = findingRewrite(path);
        assert.ok(rewrite, `${name} (${path}) non ha una rewrite in vercel.json`);
        assert.equal(rewrite.destination, '/index.html', `${path} deve servire /index.html`);
    }
});
