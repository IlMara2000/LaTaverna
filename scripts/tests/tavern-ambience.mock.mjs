/**
 * Test dell'ambience di base della Taverna e del suo rapporto con la libreria:
 * parte al primo gesto, la scelta di una traccia la stoppa, stop/default la
 * fanno ripartire, l'on/off musica resta coerente.
 *
 * `mock.module` richiede `--experimental-test-module-mocks`: per questo il file
 * non si chiama `*.test.mjs`. Si lancia con `npm run test:ambience`.
 */
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

import { useDom } from './helpers/view-dom.mjs';

useDom();

const moduleUrl = path => new URL(path, import.meta.url).href;
mock.module(moduleUrl('../../src/services/appNavigation.js'), {
    exports: { navigateTo: () => {} }
});
mock.module(moduleUrl('../../src/services/userPreferences.js'), {
    exports: {
        getPreferences: async defaults => defaults,
        setPreference: async () => {}
    }
});
mock.module(moduleUrl('../../src/services/appPreferences.js'), {
    exports: {
        getCachedAppPreference: (key, fallback) => fallback,
        updateAppPreferences: async () => {}
    }
});

const audios = [];
class FakeAudio {
    constructor() {
        this.paused = true;
        this.src = '';
        this.loop = false;
        this.volume = 1;
        this.preload = '';
        this.currentTime = 0;
        this.listeners = {};
        audios.push(this);
    }
    setAttribute() {}
    removeAttribute(name) { if (name === 'src') this.src = ''; }
    addEventListener(event, callback) { (this.listeners[event] ||= []).push(callback); }
    emit(event) { (this.listeners[event] || []).forEach(callback => callback()); }
    play() { this.paused = false; this.emit('playing'); return Promise.resolve(); }
    pause() { this.paused = true; this.emit('pause'); }
    load() {}
}
globalThis.Audio = FakeAudio;
window.Audio = FakeAudio;

const { AudioManager } = await import('../../src/components/ui/AudioManager.js');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const ambience = () => audios.filter(a => a.src.includes('tavern-ambience')).at(-1);

test('ambience: parte al primo gesto, libreria la stoppa, stop la fa ripartire', async () => {
    assert.equal(audios.length, 0, 'nessun audio prima di un gesto dell utente');

    window.dispatchEvent(new window.Event('pointerdown'));
    await wait(450);
    const first = ambience();
    assert.ok(first, 'ambience creata dopo il primo gesto');
    assert.equal(first.loop, true, 'ambience in loop');
    assert.equal(first.paused, false, 'ambience in riproduzione');

    AudioManager.play('/audio/bards-tale.m4a', false, { playlistKey: 'tavern', trackName: 'Racconti del bardo' });
    assert.equal(first.paused, true, 'la libreria stoppa l ambience');
    assert.equal(first.src, '', 'ambience rilasciata');
    const library = audios.at(-1);
    assert.ok(library.src.includes('bards-tale.m4a') && !library.paused, 'traccia libreria in riproduzione');

    AudioManager.stop();
    const second = ambience();
    assert.ok(second && second !== first, 'stop torna al default: nuova ambience');
    assert.equal(second.paused, false, 'ambience ripartita');

    AudioManager.setMusicEnabled(false);
    assert.equal(second.paused, true, 'musica off: ambience in pausa');
    AudioManager.setMusicEnabled(true);
    assert.equal(second.paused, false, 'musica on: ambience riprende');

    AudioManager.play('/audio/cave-theme.m4a', false, { playlistKey: 'dnd', trackName: 'Esplorazione sotterranea' });
    const cave = audios.at(-1);
    AudioManager.setMusicEnabled(false);
    assert.equal(cave.paused, true, 'musica off: libreria in pausa');
    const count = audios.length;
    AudioManager.setMusicEnabled(true);
    assert.equal(cave.paused, false, 'musica on: riprende la libreria');
    assert.equal(audios.length, count, 'nessuna nuova ambience sopra la libreria');
});
