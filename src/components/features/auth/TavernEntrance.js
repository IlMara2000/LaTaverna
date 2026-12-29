import { prefersReducedMotion } from '../../../services/motionSystem.js';

const INTERIOR_ART = '/assets/entrance/interior.webp';

// The door is a real DOM layer: logo, plaque and handle move with the hinges.
export function renderTavernEntrance(container, onEnter) {
    container.scrollTop = 0;
    container.classList.remove('has-auth-page');
    container.classList.add('has-tavern-entrance');
    document.documentElement.classList.add('tavern-entrance-mode');
    document.documentElement.classList.remove('taverna-inner-mode');
    container.innerHTML = `
        <section class="tavern-entrance" id="entry-screen" aria-label="La porta della Taverna">
            <div class="tavern-entrance-stage">
                <div class="tavern-doorway">
                    <img class="tavern-door-interior" alt="" aria-hidden="true" decoding="async">
                    <div class="tavern-door-leaf">
                        <div class="tavern-door-window">
                            <img src="/assets/logo.webp" alt="La Taverna" class="tavern-glass-logo" width="512" height="512">
                        </div>
                        <span class="tavern-door-hinge hinge-top" aria-hidden="true"></span>
                        <span class="tavern-door-hinge hinge-bottom" aria-hidden="true"></span>
                        <p class="tavern-door-plaque">Ogni grande storia<br>comincia insieme.</p>
                        <button class="tavern-door-handle" type="button" aria-label="Entra nella Taverna">
                            <span class="tavern-handle-plate" aria-hidden="true"><span class="tavern-handle-lever"></span><span class="tavern-keyhole"></span></span>
                        </button>
                        <svg class="tavern-door-arrow" viewBox="0 0 80 48" aria-hidden="true" focusable="false">
                            <path d="M8 35 C12 9 39 8 62 23 L53 10 L72 26 L51 32 L62 23"/>
                        </svg>
                    </div>
                </div>
            </div>
            <nav class="tavern-door-legal" aria-label="Informazioni legali">
                <a href="/privacy">Privacy</a><span aria-hidden="true">·</span>
                <a href="/termini">Termini</a><span aria-hidden="true">·</span>
                <a href="/cookie">Cookie e terzi</a>
            </nav>
            <p class="tavern-door-status" role="status" aria-live="polite"></p>
        </section>`;
    const scene = container.querySelector('.tavern-entrance');
    const door = scene.querySelector('.tavern-door-leaf');
    const handle = scene.querySelector('.tavern-door-handle');
    const status = scene.querySelector('.tavern-door-status');

    // Le immagini pesanti della porta (esterno ~284 KB, legno ~337 KB,
    // interno ~363 KB) partono dopo il primo paint e non bloccano l'ingresso.
    // Prima restano i colori pieni della porta, mai una fascia vuota.
    let artStarted = false;
    const startArt = () => {
        if (artStarted || !scene.isConnected) return;
        artStarted = true;
        scene.classList.add('has-art');
    };
    if (window.__tavernaReady) {
        setTimeout(startArt, 60);
    } else {
        window.addEventListener('taverna:boot-visible', startArt, { once: true });
        setTimeout(startArt, 900);
    }

    const enter = () => {
        if (!scene.isConnected) return;
        container.classList.remove('has-tavern-entrance');
        document.documentElement.classList.remove('tavern-entrance-mode');
        onEnter();
        container.querySelector('.auth-panel')?.focus({ preventScroll: true });
    };

    const animateWithin = async (element, frames, options, timeout) => {
        if (!element.animate) return;
        try {
            const animation = element.animate(frames, { ...options, fill: 'forwards' });
            const finished = animation && animation.finished;
            if (!finished || typeof finished.then !== 'function') return;
            await Promise.race([
                finished.catch(() => {}),
                new Promise(resolve => setTimeout(resolve, timeout))
            ]);
        } catch {
            /* An animation must never trap the user on the door. */
        }
    };

    handle.addEventListener('click', async () => {
        if (handle.disabled) return;
        handle.disabled = true;
        scene.setAttribute('aria-busy', 'true');
        scene.classList.add('is-opening', 'is-busy');
        if (status) status.textContent = 'La porta si apre…';

        // Carica la sala solo ora: serve quando la porta si apre.
        const interior = scene.querySelector('.tavern-door-interior');
        if (interior && !interior.getAttribute('src')) interior.src = INTERIOR_ART;

        let entered = false;
        const enterOnce = () => {
            if (entered) return;
            entered = true;
            enter();
        };
        // Via d'uscita garantita: la porta non può restare bloccata se
        // l'animazione o il telefono sono lenti.
        setTimeout(enterOnce, 900);

        if (!prefersReducedMotion()) {
            await animateWithin(door, [
                { transform: 'rotateY(0deg)' },
                { transform: 'rotateY(-102deg)' }
            ], { duration: 420, easing: 'cubic-bezier(.35,0,.2,1)' }, 450);
            if (!scene.isConnected) return;
            await animateWithin(scene, [
                { transform: 'scale(1)', filter: 'blur(0)', opacity: 1 },
                { transform: 'scale(1.32)', filter: 'blur(10px)', opacity: 0 }
            ], { duration: 180, easing: 'cubic-bezier(.55,0,1,.7)' }, 220);
        }
        enterOnce();
    });
}
