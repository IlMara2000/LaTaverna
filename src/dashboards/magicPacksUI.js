// UI dei pack giornalieri Magic: il pannello "Apri i tuoi 2 pack" della sezione
// Magic. Reveal CSS-only (flip + rise), niente asset pesanti, immagini da
// Scryfall. Il pannello è montato dentro magic.js come sezione aggiuntiva e usa
// i servizi esistenti (magicLibrary per la collezione, magicPacks per il loop).

import { openPack, packState, PACK_SIZE, DAILY_LIMIT } from '../data/magicPacks.js';
import { esc } from '../services/communityUi.js';

const FORMAT_LABEL = { pauper: 'Pauper', commander: 'Commander' };

function cardHtml(card) {
    const image = card.image
        ? `<img class="pack-card-img" src="${esc(card.image)}" alt="${esc(card.name)}" loading="lazy">`
        : `<div class="pack-card-img pack-card-img-empty" aria-hidden="true">?</div>`;
    const mana = card.mana ? `<span class="pack-card-mana">${esc(card.mana)}</span>` : '';
    return `<article class="pack-card" data-rarity="${esc(card.rarity)}">
        ${image}
        <div class="pack-card-body">
            <strong class="pack-card-name">${esc(card.name)}</strong>
            <span class="pack-card-type">${esc(card.type)}</span>
            ${mana}
            <span class="pack-card-rarity" aria-label="Rarità ${esc(card.rarity)}">${esc(card.rarity)}</span>
        </div>
    </article>`;
}

/**
 * Monta il pannello pack dentro un contenitore. options: { account, onCardsAdded }.
 * Restituisce un cleanup.
 */
export function mountMagicPacks(container, options = {}) {
    if (!container) return () => {};
    let disposed = false;
    let busy = false;

    const state = packState();
    container.innerHTML = `<section class="magic-packs" aria-label="Pack giornalieri Magic">
        <header class="magic-packs-head">
            <h3>Pack giornalieri</h3>
            <p class="magic-packs-sub">Apri ${DAILY_LIMIT} pack al giorno, gratis. Carte Pauper (solo common) o Commander.</p>
        </header>
        <div class="magic-packs-actions">
            <button type="button" class="pack-open-btn" data-format="pauper">
                <span class="pack-open-glyph" aria-hidden="true">🂠</span>
                <span>Apri pack Pauper</span>
            </button>
            <button type="button" class="pack-open-btn" data-format="commander">
                <span class="pack-open-glyph" aria-hidden="true">👑</span>
                <span>Apri pack Commander</span>
            </button>
        </div>
        <p class="magic-packs-status" role="status" aria-live="polite"></p>
        <div class="pack-reveal" hidden aria-label="Carte del pack"></div>
    </section>`;

    const root = container;
    const status = root.querySelector('.magic-packs-status');
    const reveal = root.querySelector('.pack-reveal');
    const buttons = root.querySelectorAll('.pack-open-btn');

    function renderState() {
        const s = packState();
        buttons.forEach(btn => {
            btn.disabled = !s.canOpen || busy;
            btn.title = s.canOpen ? '' : 'Pack di oggi finiti';
        });
        status.textContent = s.canOpen
            ? `${s.remaining} ${s.remaining === 1 ? 'pack disponibile' : 'pack disponibili'} oggi.`
            : 'Pack di oggi finiti. Torna domani.';
    }

    async function open(format) {
        if (busy) return;
        busy = true;
        renderState();
        status.textContent = 'Stando aprendo il pack…';
        reveal.hidden = false;
        reveal.innerHTML = '<p class="pack-loading">Le carte arrivano…</p>';
        try {
            const result = await openPack(format, options.account);
            if (disposed) return;
            reveal.innerHTML = `<div class="pack-reveal-grid">${result.cards.map(cardHtml).join('')}</div>`;
            status.textContent = result.addedToCollection
                ? `${result.cards.length} carte nel pack · ${result.addedToCollection} aggiunte alla collezione.`
                : `${result.cards.length} carte nel pack.`;
            options.onCardsAdded?.(result);
        } catch (error) {
            if (disposed) return;
            reveal.hidden = true;
            status.textContent = error?.message || 'Il pack non si è aperto. Riprova.';
        } finally {
            busy = false;
            if (!disposed) renderState();
        }
    }

    buttons.forEach(btn => {
        btn.addEventListener('click', () => open(btn.dataset.format));
    });
    renderState();

    return () => {
        disposed = true;
        container.innerHTML = '';
    };
}