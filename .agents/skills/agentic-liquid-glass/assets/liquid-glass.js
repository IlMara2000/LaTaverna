/**
 * Agentic Liquid Glass — pointer light for the rim.
 *
 * There is no SVG filter and no displacement map here on purpose.
 * Chromium does not pass `feImage` to a filter used by `backdrop-filter`:
 * the map arrives empty, the whole backdrop moves by `scale / 2` and the
 * colour split leaves fringes over the entire surface, while no border bends.
 * See SKILL.md, "Read this before you promise refraction".
 *
 * So the material is CSS, and this file only moves the specular sheen.
 */

const SELECTOR = '.liquid-glass';
let installed = false;

export function installLiquidGlass() {
    if (installed) return { destroy() {} };
    installed = true;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;

    const onPointer = (event) => {
        if (reducedMotion.matches || frame) return;
        frame = requestAnimationFrame(() => {
            frame = 0;
            const target = event.target instanceof Element ? event.target.closest(SELECTOR) : null;
            if (!target) return;
            const rect = target.getBoundingClientRect();
            target.style.setProperty('--lg-px', `${((event.clientX - rect.left) / rect.width) * 100}%`);
            target.style.setProperty('--lg-py', `${((event.clientY - rect.top) / rect.height) * 100}%`);
        });
    };

    window.addEventListener('pointermove', onPointer, { passive: true });

    return {
        destroy() {
            window.removeEventListener('pointermove', onPointer);
            installed = false;
        },
    };
}
