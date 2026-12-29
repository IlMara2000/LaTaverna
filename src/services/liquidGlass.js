/**
 * Liquid Glass per LaTaverna — vetro WebGL2 con rifrazione vera.
 *
 * Modello: skill `liquid-glass` (rifrazione SDF, dispersione cromatica,
 * edge light, rim + glint, corpo tinto/frostato, ombra). Un canvas WebGL2
 * fisso sta dietro l'interfaccia e disegna lo sfondo della taverna più le
 * forme di vetro che seguono gli elementi DOM reali (pulsanti, tab, barra di
 * navigazione, slider, pill, card dei giochi, pannelli, modali). Il contenuto
 * HTML resta sopra: l'elemento tracciato riceve `.lg-gl` (sfondo trasparente)
 * e il vetro del canvas si vede attraverso di esso.
 *
 * Prestazioni: al massimo 3 canvas (una zona di rifrazione per gruppo, max 8
 * forme ciascuno), DPR limitato, 30 fps, pausa quando la scheda è nascosta.
 * Fallback: senza WebGL2, con prefers-reduced-motion o su dispositivi deboli
 * resta il materiale CSS già presente (liquid-glass.css). Nessun canvas nero.
 */

const VERT = `#version 300 es
out vec2 vUv;
void main(){
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2      uRes;
uniform sampler2D uBg;
uniform vec2      uBgScale;
uniform float     uTime;

uniform int   uCount;
uniform vec4  uShape[8];   // cx, cy, hw, hh  (device px, y down)
uniform float uRadius[8];
uniform vec2  uCenter;
uniform float uMinDim;   // thinnest shape in the layer: the refraction zone

uniform float uStrength, uScaleZone, uIor, uThickness, uTintOpacity, uOpacity, uOpaque;
uniform float uIntensity, uSoftness, uEdgeWidth, uLightAngle, uAberration;
uniform float uFeather, uEdgeBlur, uNormalMix, uMerge, uRimLight, uRimWidth;
uniform float uGlint, uGlintSize, uSide, uSmoothing, uBackLight;
uniform float uHighlightDistance, uShadow, uShadowOpacity, uShadowDistance, uShadowSoftness;
uniform vec3  uTint, uLightColor, uShadowColor;

float sdRound(vec2 p, vec2 c, vec2 b, float r){
  vec2 q = abs(p - c) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float smin(float a, float b, float k){
  if (k < 0.0001) return min(a, b);
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

float sdf(vec2 p){
  float d = 1e9;
  for (int i = 0; i < 8; i++){
    if (i >= uCount) break;
    float di = sdRound(p, uShape[i].xy, uShape[i].zw, uRadius[i]);
    d = (i == 0) ? di : smin(d, di, uMerge);
  }
  return d;
}

vec2 sdfNormal(vec2 p, float e){
  vec2 n = vec2(sdf(p + vec2(e, 0.0)) - sdf(p - vec2(e, 0.0)),
                sdf(p + vec2(0.0, e)) - sdf(p - vec2(0.0, e)));
  return length(n) > 1e-5 ? normalize(n) : vec2(0.0, -1.0);
}

vec2 bgUv(vec2 uv){ return (uv - 0.5) * uBgScale + 0.5; }
vec3 bgAt(vec2 uv){ return texture(uBg, clamp(bgUv(uv), vec2(0.0), vec2(1.0))).rgb; }

void main(){
  vec2  uv   = vec2(vUv.x, 1.0 - vUv.y);   // top-down: same space as the shape rects
  vec2  p    = uv * uRes;
  float d    = sdf(p);
  float px   = uRes.y / 1080.0;
  float cover = 1.0 - smoothstep(-max(uFeather, 0.5), max(uFeather, 0.5), d);

  /* ---- refraction ------------------------------------------------------- */
  float zone   = max(1.0, uScaleZone / 100.0 * uMinDim);
  float inside = clamp(-d / zone, 0.0, 1.0);
  float band   = pow(inside, 1.6);
  float iorK   = clamp((uIor - 1.0) / 0.5, 0.0, 6.0);
  vec2  n      = sdfNormal(p, 1.5);
  float bend   = band * uStrength * px * iorK;

  vec2 inward = uCenter - p;
  inward = length(inward) > 1e-4 ? normalize(inward) : vec2(0.0, -1.0);
  vec2 alongEdge = vec2(n.y, -n.x);
  vec2 dir = mix(inward, alongEdge, clamp(uNormalMix / 100.0, 0.0, 1.0));
  vec2 off = dir * bend;

  /* slow caustic drift inside the glass (0 when motion is reduced) */
  float flow = sin(p.y * 0.012 + uTime * 0.9) + 0.5 * sin(p.y * 0.027 - uTime * 1.3);
  float flow2 = cos(p.x * 0.010 - uTime * 0.8) + 0.5 * cos(p.x * 0.023 + uTime * 1.1);
  off += vec2(flow, flow2) * (band * uStrength * px * 0.035);

  /* ---- frost / smoothing width ------------------------------------------ */
  float blur = uThickness / 100.0 * 40.0 * px;
  blur += max(0.0, uSmoothing - 30.0) / 170.0 * 12.0;
  blur += uEdgeBlur / 50.0 * 20.0 * inside;

  /* ---- sample, split per channel (dispersion) ---------------------------- */
  float ab = uAberration / 50.0 * 0.18;
  vec3 glass = vec3(0.0);
  float ws = 0.0;
  for (int y = 0; y < 4; y++){
    for (int x = 0; x < 4; x++){
      if (float(x) >= uSide || float(y) >= uSide) continue;
      vec2 o  = (vec2(float(x), float(y)) + 0.5) / uSide - 0.5;
      vec2 suv = uv + (off + o * blur) / uRes;
      glass.r += bgAt(suv + off * ab / uRes).r;
      glass.g += bgAt(suv).g;
      glass.b += bgAt(suv - off * ab / uRes).b;
      ws += 1.0;
    }
  }
  glass /= max(ws, 1.0);
  glass = mix(glass, uTint, clamp(uTintOpacity / 100.0, 0.0, 1.0));

  /* ---- light ------------------------------------------------------------ */
  float a   = radians(uLightAngle);
  vec2  L   = vec2(sin(a), -cos(a));            // 0 = from the top
  float ndl = dot(n, L);
  float lit = pow(clamp(ndl, 0.0, 1.0),
                  mix(6.0, 1.2, clamp(uHighlightDistance / 100.0, 0.0, 1.0)));
  float soft  = clamp(uSoftness / 200.0, 0.0, 1.0);
  float width = max(uEdgeWidth, 0.5) * px * mix(0.25, 4.0, soft);
  float fall  = exp(-max(-d, 0.0) / width);
  float edge  = pow(fall, mix(2.2, 0.6, soft)) * lit * uIntensity / 100.0;
  float rimMask = 1.0 - smoothstep(0.0, max(uRimWidth, 0.5) * px, max(-d, 0.0));
  float rim   = rimMask * uRimLight / 100.0 * mix(0.35, 1.0, 0.5 + 0.5 * ndl);
  float back  = uBackLight / 100.0 * fall * clamp(-ndl, 0.0, 1.0);
  float blob  = length(p - uCenter - L * uMinDim * 0.25) / (uMinDim * uGlintSize / 200.0 + 1.0);
  float glint = exp(-blob * blob) * lit * uGlint / 100.0;

  vec3 body = glass + uLightColor * (edge + rim + back + glint) * cover;

  /* ---- shadow + composite ----------------------------------------------- */
  vec3  bgCol = bgAt(uv);
  float ds    = sdf(p - L * uShadowDistance * px);
  float sh    = (1.0 - smoothstep(0.0, max(uShadowSoftness, 0.5) * px, ds))
              * uShadow * uShadowOpacity / 100.0;
  vec3  base  = mix(bgCol, uShadowColor, clamp(sh, 0.0, 1.0));
  float op    = cover * clamp(uOpacity / 100.0, 0.0, 1.0);
  vec3  col   = clamp(mix(base, clamp(body, 0.0, 1.0), op), 0.0, 1.0);

  if (uOpaque > 0.5) {
    // canvas di sfondo: copre tutto
    fragColor = vec4(col, 1.0);
  } else {
    // layer di vetro: trasparente fuori dalle forme, premoltiplicato
    float alpha = clamp(max(op, sh), 0.0, 1.0);
    fragColor = vec4(col * alpha, alpha);
  }
}`;

// Materiali LaTaverna (ametista): tinta scura per il testo chiaro, frost solo
// dove serve leggibilità (card e pannelli). Aberrazione bassa sui testi.
const MATERIALS = {
    // Pulsanti, tab, navigazione, pill: vetro chiaro, bordo luminoso
    controls: {
        strength: 85, scale: 115, ior: 1.45, thickness: 10,
        tint: [0.07, 0.05, 0.12], tintOpacity: 34, opacity: 100,
        intensity: 62, softness: 55, edgeWidth: 5, lightAngle: -35,
        lightColor: [0.95, 0.88, 1.0], highlightDistance: 55, aberration: 7,
        feather: 1.2, edgeBlur: 0, normalMix: 52, merge: 0,
        rimLight: 36, rimWidth: 1.4, glint: 0, glintSize: 120,
        quality: 1, smoothing: 34, backLight: 26,
        shadow: true, shadowOpacity: 22, shadowDistance: 12, shadowSoftness: 24,
        shadowColor: [0, 0, 0],
    },
    // Card e pannelli: Frost Card, spesso e tinto per reggere testi e carte
    surfaces: {
        strength: 70, scale: 100, ior: 1.45, thickness: 50,
        tint: [0.075, 0.05, 0.12], tintOpacity: 66, opacity: 100,
        intensity: 46, softness: 60, edgeWidth: 5, lightAngle: -35,
        lightColor: [0.96, 0.9, 1.0], highlightDistance: 45, aberration: 4,
        feather: 2, edgeBlur: 6, normalMix: 45, merge: 0,
        rimLight: 28, rimWidth: 1.3, glint: 0, glintSize: 110,
        quality: 1, smoothing: 48, backLight: 18,
        shadow: true, shadowOpacity: 24, shadowDistance: 16, shadowSoftness: 34,
        shadowColor: [0, 0, 0],
    },
    // Pulsanti chiari del Party Game: vetro chiaro, testo scuro
    light: {
        strength: 60, scale: 110, ior: 1.4, thickness: 34,
        tint: [0.96, 0.95, 0.93], tintOpacity: 66, opacity: 100,
        intensity: 58, softness: 55, edgeWidth: 4, lightAngle: -35,
        lightColor: [1, 1, 1], highlightDistance: 55, aberration: 4,
        feather: 1.5, edgeBlur: 4, normalMix: 45, merge: 0,
        rimLight: 38, rimWidth: 1.2, glint: 0, glintSize: 110,
        quality: 1, smoothing: 40, backLight: 20,
        shadow: true, shadowOpacity: 26, shadowDistance: 12, shadowSoftness: 26,
        shadowColor: [0, 0, 0],
    },
};

// Gruppi di forme: una zona di rifrazione per gruppo (max 8 forme visibili).
const GROUPS = [
    {
        id: 'surfaces',
        material: 'surfaces',
        selector: [
            '.catalog-game-card', '.community-panel', '.rpg-party-card',
            '.glass-box', '.glass-card', '.action-card', '.login-auth-card',
            '.profile-glass-card', '.settings-group', '.dnd-panel',
            '.reading-shelf', '.scopa-welcome', '.briscola-modal-card',
            '.scopa-dialog', '.solitario-dialog', '.party-panel', '.party-card',
            '.party-stage-card', '.party-join-card', '.party-lobby-card',
        ].join(', '),
    },
    {
        id: 'controls',
        material: 'controls',
        selector: [
            '.btn-primary', '.btn-glass', '.sidebar-nav-item', '.floating-trigger',
            '.taverna-home-dock button', '.taverna-home-dock',
            '.session-tool-switcher button', '.dnd-tabs button', '.reading-tabs button',
            '.catalog-filter button', '.game-card', '.app-back-button',
            '.manual-filter-button', '.manual-complete-button',
            '.reading-primary', '.reading-secondary', '.reading-star',
            '.scopa-button', '.scopa-capture-choice', '.scopa-cancel-choice',
            '.solitario-control', '.briscola-exit-button', '.briscola-top-actions button',
            '.briscola-icon-button', '.briscola-text-button', '.briscola-level-button',
            '.game-level-button', '.briscola-modal-actions button',
            '.dnd-tool-actions button', '.dnd-tools-dice button', '.dnd-ability-modes button',
            '.party-btn-ghost', '.party-chip',
            '.party-score-chip', '.room-pill', '.learning-pill',
            '.music-playlist-select', '.music-track', '.settings-nav button',
        ].join(', '),
    },
    {
        id: 'light',
        material: 'light',
        selector: '.party-btn:not(.party-btn-ghost)',
    },
];

const MAX_SHAPES = 8;

/* PRNG deterministico per lo sfondo procedurale */
function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Sfondo della taverna disegnato una volta su un canvas 2D: luci violette e
 * dorate, vetrata geometrica, travi, polvere luminosa, grana. Serve dettaglio
 * vero alla rifrazione (un gradiente piatto non piega nulla).
 */
function paintBackdrop() {
    const W = 1024, H = 576;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const x = c.getContext('2d');
    const rnd = mulberry32(0x7a3e);

    const base = x.createLinearGradient(0, 0, W, H);
    base.addColorStop(0, '#1a0f2e');
    base.addColorStop(0.45, '#120b20');
    base.addColorStop(1, '#0a0612');
    x.fillStyle = base;
    x.fillRect(0, 0, W, H);

    // Luci calde e fredde (bokeh)
    const blobs = [
        [150, 110, 290, '255 180 90', 0.34],
        [420, 90, 240, '150 90 230', 0.38],
        [820, 170, 320, '120 70 210', 0.34],
        [640, 420, 360, '70 40 140', 0.32],
        [250, 470, 280, '255 150 80', 0.20],
        [930, 500, 240, '90 60 170', 0.24],
    ];
    for (const [cx, cy, r, rgb, a] of blobs) {
        const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
        g.addColorStop(0, `rgb(${rgb} / ${a})`);
        g.addColorStop(1, `rgb(${rgb} / 0)`);
        x.fillStyle = g;
        x.fillRect(cx - r, cy - r, r * 2, r * 2);
    }

    // Vetrata gotica: archi e montanti luminosi (dettaglio per la rifrazione)
    x.save();
    x.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 5; i++) {
        const bx = 110 + i * 200;
        x.strokeStyle = i % 2 ? 'rgb(255 200 110 / 0.22)' : 'rgb(170 120 240 / 0.24)';
        x.lineWidth = 3;
        x.beginPath();
        x.moveTo(bx, 420);
        x.lineTo(bx, 200);
        x.quadraticCurveTo(bx + 52, 90, bx + 104, 200);
        x.lineTo(bx + 104, 420);
        x.stroke();
        x.strokeStyle = 'rgb(255 220 160 / 0.10)';
        x.lineWidth = 1;
        for (let k = 1; k < 5; k++) {
            x.beginPath();
            x.moveTo(bx, 420 - k * 44);
            x.lineTo(bx + 104, 420 - k * 44);
            x.stroke();
        }
        x.beginPath();
        x.moveTo(bx + 52, 420);
        x.lineTo(bx + 52, 170);
        x.stroke();
    }
    x.restore();

    // Travi scure del soffitto
    x.save();
    for (let i = 0; i < 8; i++) {
        const bx = i * 148 - 40;
        const beam = x.createLinearGradient(bx, 0, bx + 56, 0);
        beam.addColorStop(0, 'rgb(8 4 14 / 0.0)');
        beam.addColorStop(0.45, 'rgb(8 4 14 / 0.55)');
        beam.addColorStop(0.62, 'rgb(255 190 120 / 0.10)');
        beam.addColorStop(1, 'rgb(8 4 14 / 0.0)');
        x.fillStyle = beam;
        x.fillRect(bx, 0, 56, H);
    }
    x.restore();

    // Polvere e stelle
    for (let i = 0; i < 420; i++) {
        const px = rnd() * W, py = rnd() * H;
        const r = 0.5 + rnd() * 2.2;
        const warm = rnd() > 0.55;
        x.fillStyle = warm
            ? `rgb(255 214 140 / ${0.10 + rnd() * 0.5})`
            : `rgb(214 190 255 / ${0.08 + rnd() * 0.42})`;
        x.beginPath();
        x.arc(px, py, r, 0, Math.PI * 2);
        x.fill();
    }

    // Bokeh tondi sfocati
    x.save();
    x.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 26; i++) {
        const cx = rnd() * W, cy = rnd() * H * 0.75, r = 8 + rnd() * 34;
        const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
        const col = rnd() > 0.5 ? '255 205 130' : '190 150 255';
        g.addColorStop(0, `rgb(${col} / 0.22)`);
        g.addColorStop(0.7, `rgb(${col} / 0.08)`);
        g.addColorStop(1, `rgb(${col} / 0)`);
        x.fillStyle = g;
        x.beginPath();
        x.arc(cx, cy, r, 0, Math.PI * 2);
        x.fill();
    }
    x.restore();

    // Grana fine
    const grain = x.getImageData(0, 0, W, H);
    const d = grain.data;
    for (let i = 0; i < d.length; i += 4) {
        const n = (rnd() - 0.5) * 18;
        d[i] = Math.max(0, Math.min(255, d[i] + n));
        d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
        d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
    }
    x.putImageData(grain, 0, 0);

    // Vignettatura
    const vg = x.createRadialGradient(W / 2, H / 2, H * 0.32, W / 2, H / 2, H * 0.92);
    vg.addColorStop(0, 'rgb(0 0 0 / 0)');
    vg.addColorStop(1, 'rgb(4 2 8 / 0.62)');
    x.fillStyle = vg;
    x.fillRect(0, 0, W, H);
    return c;
}

function webgl2Available() {
    try {
        return !!document.createElement('canvas').getContext('webgl2');
    } catch {
        return false;
    }
}

class GlassRenderer {
    constructor(canvas, params, opaque = false) {
        this.canvas = canvas;
        this.params = { ...params };
        this.opaque = opaque;
        this.shapes = [];
        this.targets = null;
        this.source = null;
        this.aspect = 1;
        this.dirty = true;
        this._buf = new Float32Array(32);
        this._rad = new Float32Array(8);
        const gl = canvas.getContext('webgl2', {
            alpha: true,
            antialias: true,
            premultipliedAlpha: true,
            powerPreference: 'low-power',
            preserveDrawingBuffer: false,
        });
        if (!gl) throw new Error('liquid-glass: WebGL2 non disponibile');
        this.gl = gl;
        this._init();
    }

    _init() {
        const gl = this.gl;
        const compile = (type, src) => {
            const s = gl.createShader(type);
            gl.shaderSource(s, src);
            gl.compileShader(s);
            if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
                throw new Error('liquid-glass shader: ' + gl.getShaderInfoLog(s));
            }
            return s;
        };
        const program = gl.createProgram();
        gl.attachShader(program, compile(gl.VERTEX_SHADER, VERT));
        gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAG));
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            throw new Error('liquid-glass link: ' + gl.getProgramInfoLog(program));
        }
        gl.useProgram(program);
        this.program = program;

        const n = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
        this.u = {};
        for (let i = 0; i < n; i++) {
            const info = gl.getActiveUniform(program, i);
            if (!info) continue;
            this.u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(program, info.name);
        }

        this.tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this.tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    }

    setBackground(src, aspect) {
        this.source = src;
        this.aspect = aspect || 1;
        this.dirty = true;
        return this;
    }

    _resize(dpr) {
        const c = this.canvas;
        // Viewport reale, non clientHeight: su mobile/WebKit il canvas può
        // riportare un'altezza di layout diversa da quella visibile.
        const w = Math.max(1, Math.round((window.innerWidth || 1280) * dpr));
        const h = Math.max(1, Math.round((window.innerHeight || 720) * dpr));
        if (c.width !== w || c.height !== h) {
            c.width = w;
            c.height = h;
            this.dirty = true;
        }
        return dpr;
    }

    _uploadBackground() {
        if (!this.source) return;
        if (!this.dirty) return;
        const gl = this.gl;
        gl.bindTexture(gl.TEXTURE_2D, this.tex);
        try {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.source);
        } catch { /* sorgente non ancora decodificabile */ }
    }

    _readShapes(dpr) {
        // Il canvas è fisso agli angoli del viewport: l'origine è (0, 0).
        const base = { left: 0, top: 0 };
        const out = [];
        for (const el of this.targets || []) {
            const r = el.getBoundingClientRect();
            if (r.width < 2 || r.height < 2) continue;
            const raw = getComputedStyle(el).borderTopLeftRadius || '0';
            const radius = raw.trim().endsWith('%')
                ? (Math.min(r.width, r.height) * parseFloat(raw)) / 100
                : parseFloat(raw) || 0;
            out.push({
                x: (r.left - base.left) * dpr,
                y: (r.top - base.top) * dpr,
                w: r.width * dpr,
                h: r.height * dpr,
                r: radius * dpr,
            });
            if (out.length >= MAX_SHAPES) break;
        }
        return out;
    }

    render(dpr, time) {
        const gl = this.gl;
        const p = this.params;
        dpr = this._resize(dpr);
        this._uploadBackground();
        const cw = this.canvas.width, ch = this.canvas.height;
        gl.viewport(0, 0, cw, ch);
        gl.disable(gl.BLEND);
        gl.clearColor(0, 0, 0, 0);
        gl.useProgram(this.program);

        const shapes = this._readShapes(dpr);
        const buf = this._buf, rad = this._rad;
        let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9, thin = 1e9;
        shapes.forEach((s, i) => {
            buf[i * 4] = s.x + s.w / 2;
            buf[i * 4 + 1] = s.y + s.h / 2;
            buf[i * 4 + 2] = s.w / 2;
            buf[i * 4 + 3] = s.h / 2;
            rad[i] = Math.min(s.r, s.w / 2, s.h / 2);
            minX = Math.min(minX, s.x); minY = Math.min(minY, s.y);
            maxX = Math.max(maxX, s.x + s.w); maxY = Math.max(maxY, s.y + s.h);
            thin = Math.min(thin, s.w, s.h);
        });
        const count = shapes.length;
        const minDim = count ? thin : ch;

        // Layer di vetro: scissor sul riquadro delle forme (+ ombra/bordo).
        // Fuori da lì il frammento è trasparente, quindi la GPU non lo disegna:
        // su TV e schermi larghi il risparmio è grande.
        if (!this.opaque) {
            if (!count) {
                gl.disable(gl.SCISSOR_TEST);
                gl.clear(gl.COLOR_BUFFER_BIT);
                return 0;
            }
            const margin = (p.shadow ? (p.shadowDistance || 0) + (p.shadowSoftness || 0) : 0) + (p.feather || 0) + 12;
            const m = margin * dpr;
            const sx = Math.max(0, Math.floor(minX - m));
            const sy = Math.max(0, Math.floor(minY - m));
            const sw = Math.min(cw, Math.ceil(maxX + m)) - sx;
            const shh = Math.min(ch, Math.ceil(maxY + m)) - sy;
            if (sw <= 0 || shh <= 0) {
                gl.disable(gl.SCISSOR_TEST);
                gl.clear(gl.COLOR_BUFFER_BIT);
                return 0;
            }
            gl.enable(gl.SCISSOR_TEST);
            gl.scissor(sx, ch - (sy + shh), sw, shh);
            gl.clear(gl.COLOR_BUFFER_BIT);
        } else {
            gl.disable(gl.SCISSOR_TEST);
            gl.clear(gl.COLOR_BUFFER_BIT);
        }

        const ca = cw / ch;
        const m = this.aspect >= ca ? [ca / this.aspect, 1] : [1, this.aspect / ca];

        const u = this.u;
        gl.uniform2f(u.uRes, cw, ch);
        gl.uniform2f(u.uBgScale, m[0], m[1]);
        gl.uniform1f(u.uTime, time);
        gl.uniform1i(u.uCount, count);
        gl.uniform4fv(u.uShape, buf);
        gl.uniform1fv(u.uRadius, rad);
        gl.uniform2f(u.uCenter, count ? (minX + maxX) / 2 : cw / 2, count ? (minY + maxY) / 2 : ch / 2);
        gl.uniform1f(u.uMinDim, minDim);

        gl.uniform1f(u.uSide, 1);
        gl.uniform1f(u.uStrength, p.strength);
        gl.uniform1f(u.uScaleZone, p.scale);
        gl.uniform1f(u.uIor, p.ior);
        gl.uniform1f(u.uThickness, p.thickness);
        gl.uniform1f(u.uTintOpacity, p.tintOpacity);
        gl.uniform1f(u.uOpacity, p.opacity);
        gl.uniform1f(u.uOpaque, this.opaque ? 1 : 0);
        gl.uniform1f(u.uIntensity, p.intensity);
        gl.uniform1f(u.uSoftness, p.softness);
        gl.uniform1f(u.uEdgeWidth, p.edgeWidth);
        gl.uniform1f(u.uLightAngle, p.lightAngle);
        gl.uniform1f(u.uAberration, p.aberration);
        gl.uniform1f(u.uFeather, p.feather);
        gl.uniform1f(u.uEdgeBlur, p.edgeBlur);
        gl.uniform1f(u.uNormalMix, p.normalMix);
        gl.uniform1f(u.uMerge, p.merge || 0);
        gl.uniform1f(u.uRimLight, p.rimLight);
        gl.uniform1f(u.uRimWidth, p.rimWidth);
        gl.uniform1f(u.uGlint, p.glint || 0);
        gl.uniform1f(u.uGlintSize, p.glintSize);
        gl.uniform1f(u.uSmoothing, p.smoothing);
        gl.uniform1f(u.uBackLight, p.backLight);
        gl.uniform1f(u.uHighlightDistance, p.highlightDistance);
        gl.uniform1f(u.uShadow, p.shadow ? 1 : 0);
        gl.uniform1f(u.uShadowOpacity, p.shadowOpacity);
        gl.uniform1f(u.uShadowDistance, p.shadowDistance);
        gl.uniform1f(u.uShadowSoftness, p.shadowSoftness);
        gl.uniform3fv(u.uTint, p.tint);
        gl.uniform3fv(u.uLightColor, p.lightColor);
        gl.uniform3fv(u.uShadowColor, p.shadowColor || [0, 0, 0]);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.tex);
        gl.uniform1i(u.uBg, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        if (!this.opaque) gl.disable(gl.SCISSOR_TEST);
        this.dirty = false;
        return count;
    }

    destroy() {
        const gl = this.gl;
        try {
            const ext = gl.getExtension('WEBGL_lose_context');
            if (ext) ext.loseContext();
        } catch { /* nulla */ }
    }
}

function isLowPower() {
    const nav = navigator;
    const mem = nav.deviceMemory || 8;
    const cores = nav.hardwareConcurrency || 8;
    if (nav.connection && nav.connection.saveData) return true;
    if (mem <= 2) return true;
    if (cores <= 2) return true;
    return false;
}

/** GPU software (anteprime, TV senza accelerazione): parte già più lenta. */
function isSoftwareGPU(gl) {
    try {
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
        return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
    } catch {
        return false;
    }
}

/**
 * Installa il vetro liquido: luce che segue il puntatore + scena WebGL2 se il
 * dispositivo la regge. Senza WebGL2, con movimento ridotto o dispositivo
 * debole resta solo il materiale CSS.
 */
export function installAmethystLiquidGlass() {
    const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

    // Light che segue il puntatore (vale sia per WebGL sia per il CSS)
    let frame = 0;
    const lightSelector = [
        '.glass-box', '.glass-card', '.action-card', '.login-auth-card',
        '.profile-glass-card', '.settings-group', '.dnd-panel', '.reading-shelf',
        '.catalog-game-card', '.scopa-welcome', '.community-panel',
        '.briscola-modal-card', '.scopa-dialog', '.solitario-dialog',
    ].join(', ');
    window.addEventListener('pointermove', (event) => {
        if (reduceQuery.matches || frame) return;
        frame = requestAnimationFrame(() => {
            frame = 0;
            const target = event.target instanceof Element
                ? event.target.closest(lightSelector)
                : null;
            if (!target) return;
            const rect = target.getBoundingClientRect();
            target.style.setProperty('--lg-light-x', `${((event.clientX - rect.left) / rect.width) * 100}%`);
            target.style.setProperty('--lg-light-y', `${((event.clientY - rect.top) / rect.height) * 100}%`);
        });
    }, { passive: true });

    // Controllo WebGL2 / dispositivo
    const full = document.documentElement;
    if (reduceQuery.matches || isLowPower() || !webgl2Available()) return;

    const ui = document.getElementById('ui');
    if (!ui) return;

    let backdrop;
    try { backdrop = paintBackdrop(); } catch { return; }

    // Tetto di pixel per canvas: su schermi larghi (TV, desktop >= 1600px) si
    // punta a 1:1 (1920x1080 nitido, niente ingrandimento morbido); su schermi
    // piccoli resta il budget leggero di prima. I layer di vetro possono
    // scendere di qualità solo se la GPU non tiene il passo (quality < 1).
    let slowMode = false;
    let quality = 1;
    const dprFor = (forLayer = false) => {
        const vw = window.innerWidth || 1280, vh = window.innerHeight || 720;
        const budgetPx = (vw >= 1600 ? 2_100_000 : 1_200_000) * (forLayer ? quality * quality : 1);
        const budget = Math.sqrt(budgetPx / Math.max(1, vw * vh));
        const cap = vw < 800 ? 1.25 : 1.5;
        return Math.max(0.5, Math.min(window.devicePixelRatio || 1, cap, budget));
    };

    // Canvas 0: solo lo sfondo della taverna, opaco e statico (ridisegnato
    // solo al resize). I layer di vetro sopra sono trasparenti fuori dalle
    // forme, così si sommano senza coprirsi.
    let backdropRenderer = null;
    let backdropCanvas = null;
    try {
        backdropCanvas = document.createElement('canvas');
        backdropCanvas.className = 'lg-canvas lg-canvas-backdrop';
        backdropCanvas.setAttribute('aria-hidden', 'true');
        ui.insertBefore(backdropCanvas, ui.firstChild);
        backdropRenderer = new GlassRenderer(backdropCanvas, MATERIALS.surfaces, true);
        backdropRenderer.setBackground(backdrop, backdrop.width / backdrop.height);
        slowMode = isSoftwareGPU(backdropRenderer.gl);
        backdropRenderer.render(dprFor(), 0);
    } catch {
        backdropCanvas?.remove();
        backdropCanvas = null;
        backdropRenderer = null;
    }

    const layers = GROUPS.map((group) => {
        const layer = {
            ...group,
            canvas: null,
            renderer: null,
            pool: [],
            tracked: new Set(),
            visible: [],
            hadShapes: false,
            trackedClass: `lg-gl lg-gl-${group.id}`,
        };
        const canvas = document.createElement('canvas');
        canvas.className = `lg-canvas lg-canvas-${layer.id}`;
        canvas.setAttribute('aria-hidden', 'true');
        ui.appendChild(canvas);
        layer.canvas = canvas;
        return layer;
    });

    function ensureRenderer(layer) {
        if (layer.renderer) return layer.renderer;
        try {
            const renderer = new GlassRenderer(layer.canvas, MATERIALS[layer.material]);
            renderer.setBackground(backdrop, backdrop.width / backdrop.height);
            layer.renderer = renderer;
        } catch {
            layer.renderer = null;
        }
        return layer.renderer;
    }

    function refreshPools() {
        // Un elemento ruotato (tavoli in verticale su telefono) ha un bounding
        // box scambiato: il canvas disegnerebbe una lastra sbagliata, quindi
        // resta sul vetro CSS, che ruota insieme al contenuto.
        const rotated = (el) => {
            let node = el, depth = 0;
            while (node && node !== document.body && depth++ < 20) {
                const t = getComputedStyle(node).transform;
                if (t && t !== 'none') {
                    const m = t.match(/matrix\(([^)]+)\)/);
                    if (m) {
                        const p = m[1].split(',');
                        if (Math.abs(parseFloat(p[1])) > 0.01 || Math.abs(parseFloat(p[2])) > 0.01) return true;
                    }
                }
                node = node.parentElement;
            }
            return false;
        };
        for (const layer of layers) {
            try {
                layer.pool = Array.from(document.querySelectorAll(layer.selector)).filter((el) => !rotated(el));
            } catch {
                layer.pool = [];
            }
        }
    }

    function isVisible(el, vw, vh) {
        if (!el.isConnected) return false;
        if (el.classList.contains('lg-no-gl')) return false;
        const r = el.getBoundingClientRect();
        if (r.width < 8 || r.height < 8) return false;
        if (r.bottom < -8 || r.top > vh + 8 || r.right < -8 || r.left > vw + 8) return false;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity) < 0.05) return false;
        return true;
    }

    function updateTargets() {
        const vw = window.innerWidth, vh = window.innerHeight;
        for (const layer of layers) {
            const visible = [];
            for (const el of layer.pool) {
                if (isVisible(el, vw, vh)) visible.push(el);
            }
            // Preferisci gli elementi più grandi e più dentro lo schermo
            visible.sort((a, b) => {
                const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
                const ca = Math.abs(ra.left + ra.width / 2 - vw / 2) / vw + Math.abs(ra.top + ra.height / 2 - vh / 2) / vh;
                const cb = Math.abs(rb.left + rb.width / 2 - vw / 2) / vw + Math.abs(rb.top + rb.height / 2 - vh / 2) / vh;
                return (rb.width * rb.height) / (1 + cb) - (ra.width * ra.height) / (1 + ca);
            });
            const chosen = new Set(visible.slice(0, MAX_SHAPES));
            for (const el of layer.tracked) {
                if (!chosen.has(el)) {
                    el.classList.remove(...layer.trackedClass.split(' '));
                }
            }
            for (const el of chosen) {
                if (!layer.tracked.has(el)) el.classList.add(...layer.trackedClass.split(' '));
            }
            layer.tracked = chosen;
            layer.visible = visible.slice(0, MAX_SHAPES);
            if (layer.visible.length) {
                ensureRenderer(layer);
                if (layer.renderer) layer.renderer.targets = layer.visible;
            }
        }
    }

    function clearTracked() {
        for (const layer of layers) {
            for (const el of layer.tracked) el.classList.remove(...layer.trackedClass.split(' '));
            layer.tracked = new Set();
            layer.visible = [];
        }
    }

    full.classList.add('lg-webgl-on');
    refreshPools();
    updateTargets();

    // Aggiorna il gruppo di elementi quando cambia la pagina (SPA)
    let refreshTimer = 0;
    const scheduleRefresh = () => {
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => { refreshPools(); updateTargets(); }, 120);
    };
    const observer = new MutationObserver((records) => {
        for (const rec of records) {
            if (rec.addedNodes.length || rec.removedNodes.length) { scheduleRefresh(); return; }
        }
    });
    observer.observe(ui, { childList: true, subtree: true });
    const onResize = () => {
        scheduleRefresh();
        try { backdropRenderer?.render(dprFor(), 0); } catch { /* nulla */ }
    };
    window.addEventListener('popstate', scheduleRefresh);
    window.addEventListener('resize', onResize);

    let raf = 0;
    let time = 0;
    let lastTs = 0;
    let lastDrawTs = 0;
    let slowFrames = 0;
    let probeCount = 0;
    let lastRafTs = 0;
    let slowRaf = 0;
    let fastRaf = 0;
    const minFrameMs = slowMode ? 50 : 33; // GPU software: si parte da ~20 fps
    let frameMs = minFrameMs;

    function loop(ts) {
        if (!raf) return;
        raf = requestAnimationFrame(loop);
        if (document.hidden) { lastTs = ts; lastDrawTs = 0; lastRafTs = ts; return; }
        // Cadenza reale del browser: se anche i frame in cui non disegniamo
        // arrivano tardi, il costo è del compositing/GPU (schermo grande o TV
        // lenta). In quel caso si alleggerisce il vetro abbassandone i pixel.
        const rafGap = lastRafTs ? ts - lastRafTs : 16;
        lastRafTs = ts;
        if (rafGap > 45) {
            fastRaf = 0;
            if (++slowRaf >= 20 && quality > 0.6) {
                quality = Math.max(0.6, quality - 0.1);
                frameMs = Math.min(150, frameMs + 8);
                slowRaf = 0;
            }
        } else {
            slowRaf = Math.max(0, slowRaf - 1);
            if (rafGap < 22 && ++fastRaf >= 180 && quality < 1) {
                fastRaf = 0;
                quality = Math.min(1, quality + 0.05);
            }
        }
        if (ts - lastTs < frameMs) return;
        const dt = Math.min(0.1, (ts - lastTs) / 1000 || 0);
        lastTs = ts;
        time += dt;
        const t0 = performance.now();
        const backdropDpr = dprFor(false);
        const layerDpr = dprFor(true);
        updateTargets();
        // WebKit a volte monta il canvas prima che il layout sia pronto: lo
        // sfondo statico si ridisegna appena la dimensione reale cambia.
        if (backdropRenderer && backdropCanvas) {
            const bw = Math.max(1, Math.round(window.innerWidth * backdropDpr));
            const bh = Math.max(1, Math.round(window.innerHeight * backdropDpr));
            if (backdropCanvas.width !== bw || backdropCanvas.height !== bh) {
                backdropRenderer.render(backdropDpr, 0);
            }
        }
        let drew = false;
        for (const layer of layers) {
            const has = layer.visible.length > 0;
            if (!has && !layer.hadShapes) continue;
            if (!layer.renderer) { layer.hadShapes = has; continue; }
            layer.renderer.render(layerDpr, time);
            layer.hadShapes = has;
            drew = true;
        }
        // Frame pacing adattivo: guarda sia il tempo CPU della draw sia il
        // tempo reale tra un frame disegnato e il successivo (che include la
        // GPU). Su GPU lenta si abbassano gli fps, poi la risoluzione del
        // vetro, senza mai bloccarsi.
        const cost = performance.now() - t0;
        const gap = lastDrawTs ? ts - lastDrawTs : frameMs;
        lastDrawTs = ts;
        if (gap > frameMs * 1.9 + 24) {
            frameMs = Math.min(150, frameMs + 8);
            if (++slowFrames > 45 && quality > 0.6) {
                quality = Math.max(0.6, quality - 0.15);
                slowFrames = 0;
            }
        } else {
            slowFrames = Math.max(0, slowFrames - 1);
            if (cost < 8 && gap < frameMs * 1.3) frameMs = Math.max(minFrameMs, frameMs - 3);
            else if (cost > 22) frameMs = Math.min(150, frameMs + 8);
        }
        // Sonda GPU ogni 30 frame: gl.finish() aspetta la fine del disegno,
        // quindi misura il lavoro vero della GPU (non solo la CPU). Se la GPU
        // è lenta si allungano i tempi e, se serve, cala la risoluzione del
        // vetro; quando torna veloce risale.
        if (drew && ++probeCount >= 30) {
            probeCount = 0;
            const t1 = performance.now();
            for (const layer of layers) {
                if (layer.renderer && layer.hadShapes) {
                    try { layer.renderer.gl.finish(); } catch { /* nulla */ }
                }
            }
            const gpu = performance.now() - t1;
            if (gpu > 10) {
                if (quality > 0.6) quality = Math.max(0.6, quality - 0.1);
                frameMs = Math.min(150, frameMs + 8);
            } else if (gpu < 4 && quality < 1) {
                quality = Math.min(1, quality + 0.05);
            }
        }
    }
    raf = requestAnimationFrame(loop);

    function teardown() {
        cancelAnimationFrame(raf);
        raf = 0;
        clearTimeout(refreshTimer);
        observer.disconnect();
        window.removeEventListener('popstate', scheduleRefresh);
        window.removeEventListener('resize', onResize);
        clearTracked();
        full.classList.remove('lg-webgl-on');
        for (const layer of layers) {
            layer.renderer?.destroy();
            layer.canvas?.remove();
        }
        backdropRenderer?.destroy();
        backdropCanvas?.remove();
    }

    // Movimento ridotto attivato a runtime: si torna al CSS
    const onReduceChange = () => {
        if (reduceQuery.matches) teardown();
    };
    if (reduceQuery.addEventListener) reduceQuery.addEventListener('change', onReduceChange);

    if (import.meta.hot) import.meta.hot.dispose(teardown);
}
