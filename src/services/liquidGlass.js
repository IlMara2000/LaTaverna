/**
 * Ametista liquid glass — luce speculare del vetro.
 *
 * La rifrazione con `backdrop-filter: url(#...)` non c'è più. Chrome (158)
 * non consegna le mappe `feImage` al filtro del backdrop: la mappa arriva
 * vuota, `feDisplacementMap` sposta l'intera superficie di `scale / 2` e la
 * dispersione lascia frange RGB su tutta la card, senza piegare nessun bordo.
 * Quindi il materiale resta in CSS (tinta, saturazione, bordo, caustica) e
 * qui resta solo la luce che segue il puntatore.
 */
const LIGHT_SELECTOR = [
    '.glass-box', '.glass-card', '.action-card', '.login-auth-card',
    '.profile-glass-card', '.settings-group', '.dnd-panel', '.reading-shelf',
    '.catalog-game-card', '.scopa-welcome',
    '.briscola-modal-card', '.scopa-dialog', '.solitario-dialog',
].join(', ');

export function installAmethystLiquidGlass() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let frame = 0;
    window.addEventListener('pointermove', (event) => {
        if (frame) return;
        frame = requestAnimationFrame(() => {
            frame = 0;
            const target = event.target instanceof Element
                ? event.target.closest(LIGHT_SELECTOR)
                : null;
            if (!target) return;
            const rect = target.getBoundingClientRect();
            target.style.setProperty('--lg-light-x', `${((event.clientX - rect.left) / rect.width) * 100}%`);
            target.style.setProperty('--lg-light-y', `${((event.clientY - rect.top) / rect.height) * 100}%`);
        });
    }, { passive: true });
}
