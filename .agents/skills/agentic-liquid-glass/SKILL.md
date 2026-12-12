---
name: agentic-liquid-glass
description: Liquid-glass material for UI (clear centre, bright rim, inner caustic, pointer specular, optional 0–4px blur), not a milky blur. Use when a UI needs a "liquid glass" / "glassmorphism" material, a glass button, card, dock, dialog or nav bar, or when a backdrop-filter blur looks foggy and flat. Ships a framework-agnostic JS + CSS implementation, a React wrapper, and a demo with a glass-vs-blur toggle.
---

# Agentic Liquid Glass

Liquid glass is a **thin panel with a defined edge**, not a grey veil.
`backdrop-filter: blur(24px)` can only make fog: no rim, no caustic, no light.
Real glass keeps the centre almost clear, draws the edge with a 1px light line,
throws a little light inward, and moves a specular highlight with the pointer.
If the result looks the same as `blur(12px)`, it is not liquid glass yet.

## Read this before you promise refraction

**The bend at the rim cannot be built on the live backdrop today.**
Chromium (tested on Chrome 158) does not pass `feImage` to a filter used by
`backdrop-filter`. The displacement map arrives empty. `feDisplacementMap` then
moves the whole backdrop by `scale / 2` and the R/B split paints colour fringes
over the entire surface, while no border bends.

Never ship `backdrop-filter: url(#filter-with-feImage)`. It does not do nothing:
it degrades every panel.

- Reproduce: a neutral map and a real ring map give the same result.
- Control: `backdrop-filter: blur(0px)` gives 0px shift on all four sides.
- The same filter on an element with `filter:` bends correctly, so the map is fine.
- Chart the shift with a red/green ramp background: `dx` and `dy` read directly
  from the two channels.
- Open bugs: WebKit 245510, w3c/svgwg issue 1142. The platform has no
  interoperable way to displace a live backdrop.

So this material bends nothing and says so. Its edge is light, not lens.

## When to use

- A glass material for cards, dialogs, buttons, docks, nav bars, tooltips, chips.
- A UI that already uses `backdrop-filter: blur()` and looks foggy or milky.
- A dark, high-detail background (photo, video, gradient with lines, canvas).

## When NOT to use

- **Never as a generic blur replacement.** If you only need "see-through", use a
  translucent surface with a tint.
- Not on top of content that must be read through it (long text, tables, PDF).
  Text goes *inside* the glass, never *behind* it.
- Not on the whole page at once, not on more than ~20 glass elements at a time.
- Not where `backdrop-filter` is the only layout mechanism: the fallback must
  still look like a finished panel.

## Core principles

1. **Clear centre, sharp rim.** The middle stays close to the backdrop; the edge
   is a 1px light border plus an inner caustic, never a soft blur fade.
2. **Light, not lens.** All the character lives in the rim: the border, the
   caustic, the specular sheen that follows the pointer.
3. **Blur is small and optional.** 0–4px, only to keep text readable over busy
   footage. It is not the effect.
4. **The backdrop must have detail.** Glass over a flat colour shows nothing.
   Say this out loud when you hand the work over.
5. **Tint for the worst case.** The tint must keep text readable where the
   backdrop is brightest, not only where it looks best.

## How it works

- One CSS class, `.liquid-glass`, paints the panel: tint gradient, 1px rim,
  `backdrop-filter: blur(0–4px) saturate() brightness()`.
- `::before` is the specular sheen. `::after` is the inner caustic (inset
  shadows, no blur).
- `installLiquidGlass()` writes `--lg-px` / `--lg-py` on the surface under the
  pointer, at most once per frame. No filter, no canvas, no map, no resize work.
- Content sits above both layers with `z-index: 1`.

## Parameters (CSS custom properties on `.liquid-glass`)

| Property | Default | Range | What it does | Failure sign |
| --- | --- | --- | --- | --- |
| `--lg-radius` | `24px` | 8–40px | Shape radius | corners look cut |
| `--lg-blur` | `0px` | 0–4px | Small readability blur | above 4 = frosted |
| `--lg-tint` | `rgb(18 14 28 / 34%)` | colour | Body tint | too light = text unreadable |
| `--lg-rim` | `rgb(255 255 255 / 55%)` | colour | Border light | 1px pure white reads as CSS |
| `--lg-specular` | `0.5` | 0–1 | Sheen strength | 1 = sticker |

## Do

- Keep the rim thin and bright; the edge sells the material.
- Put a contrasting backdrop under the demo, and test with 8+ glass elements.
- Keep text inside the glass, with enough tint for the worst backdrop region.
- Keep the fallback: translucent tint + border + shadow, never a clear card.
- Test on a phone width and a desktop width before you hand it over.

## Don't

- Don't ship `blur(24px)` and call it liquid glass.
- Don't ship `url()` refraction with `feImage`. See the section above.
- Don't fake the bend with a copy of the page background unless the panel really
  sits on that background; over other cards or images the seam shows.
- Don't animate the glass itself; animate transform/opacity only.
- Don't rely on the rim light for contrast.

## Fallback rules

- `prefers-reduced-transparency: reduce` → solid tint, no filter, same border.
- `prefers-reduced-motion: reduce` → no pointer specular.
- No `backdrop-filter` support → solid tint, same border and caustic.
- No WebGL, no canvas, no `readPixels`: this material is CSS plus one pointer
  listener.

## Files

- `assets/liquid-glass.css` — `.liquid-glass` class, rim, caustic, fallbacks.
- `assets/liquid-glass.js` — pointer specular, `installLiquidGlass()`.
- `assets/LiquidGlass.jsx` — thin React wrapper with props.
- `demo/index.html` — dark flowing background, 4 cards, glass-vs-blur toggle.
  Serve it over HTTP (`python3 -m http.server`), not `file://`.
