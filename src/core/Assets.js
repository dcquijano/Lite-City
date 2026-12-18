import * as THREE from 'three';
import { makeRng } from '../utils/math.js';
import { patchMaterial } from '../utils/patch.js';

const tick = () => new Promise((r) => setTimeout(r, 0));

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function toTexture(c, { repeat = true, srgb = true, aniso = 2, mip = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  t.generateMipmaps = mip;
  t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Convert a tileable scalar height array [0..1] into a tangent-space normal canvas. */
function heightToNormalCanvas(heights, w, h, strength = 2.0) {
  const [c, ctx] = canvas(w, h);
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    const ym = (y - 1 + h) % h, yp = (y + 1) % h;
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w, xp = (x + 1) % w;
      const dx = (heights[y * w + xp] - heights[y * w + xm]) * strength;
      const dy = (heights[yp * w + x] - heights[ym * w + x]) * strength;
      const nx = -dx, ny = dy, nz = 1.0;
      const inv = 1 / Math.hypot(nx, ny, nz);
      const idx = (y * w + x) * 4;
      d[idx] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function noiseFill(ctx, w, h, base, amount, rng, dots = 1500) {
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < dots; i++) {
    const v = Math.floor(rng() * 255);
    ctx.fillStyle = `rgba(${v},${v},${v},${rng() * amount})`;
    ctx.fillRect(rng() * w, rng() * h, 1 + rng() * 2, 1 + rng() * 2);
  }
}

/** Original storefront & billboard atlas definitions (2 cols x 6 rows). */
export const SIGN_DEFS = [
  { text: 'METRO CAFE', bg: '#261b16', fg: '#f7e6c9', accent: '#d99a4e', sub: 'ESPRESSO · BAKERY' },
  { text: 'APEX HARDWARE', bg: '#1e2730', fg: '#ffffff', accent: '#e06d24', sub: 'TOOLS & LUMBER' },
  { text: 'BAYSIDE DINER', bg: '#123942', fg: '#fff3d6', accent: '#e85d56', sub: 'OPEN 24 HOURS' },
  { text: 'SUNSET MART', bg: '#182442', fg: '#ffe07a', accent: '#f28b30', sub: 'GROCERY & FRESH' },
  { text: 'NOVA TECH', bg: '#12161e', fg: '#d6f7ff', accent: '#28c4e8', sub: 'AUDIO · COMPUTERS' },
  { text: 'HARBOR BOOKS', bg: '#1c3627', fg: '#f3ebd8', accent: '#8ec47a', sub: 'NEW & RARE' },
  { text: 'CREST PHARMACY', bg: '#f0f4f5', fg: '#155945', accent: '#24a678', sub: 'HEALTH · WELLNESS' },
  { text: 'PACIFIC ROAST', bg: '#22262e', fg: '#f5dec2', accent: '#c9783c', sub: 'SMALL BATCH COFFEE' },
  { text: 'COASTAL MOTORS', bg: '#1a1c22', fg: '#f4f4f6', accent: '#d93636', sub: 'SERVICE & PARTS' },
  { text: 'SOLAR GRID', bg: '#0f2340', fg: '#ffdf6e', accent: '#f5a623', sub: 'CLEAN CITY POWER' },
  { text: 'SKYLINE TOWER', bg: '#1b2030', fg: '#dce6f5', accent: '#6fa0d6', sub: 'OFFICE LEASING' },
  { text: 'MARINA SUPPLY', bg: '#13283d', fg: '#ffffff', accent: '#f0c430', sub: 'BOATS · TACKLE' },
];

export function signAtlasUV(index) {
  const i = ((index % SIGN_DEFS.length) + SIGN_DEFS.length) % SIGN_DEFS.length;
  const col = i % 2;
  const row = Math.floor(i / 2);
  const padX = 0.008, padY = 0.006;
  const u0 = col * 0.5 + padX;
  const u1 = (col + 1) * 0.5 - padX;
  // Canvas Y=0 is top, WebGL V=1 is top
  const v1 = 1 - row / 6 - padY;
  const v0 = 1 - (row + 1) / 6 + padY;
  return [u0, v0, u1, v1];
}

/** Text sign texture (used for landmark signs). */
export function makeSignTexture(text, bg = '#1b2838', fg = '#ffffff', w = 256, h = 64, accent = null) {
  const [c, ctx] = canvas(w, h);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  if (accent) {
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, w, 6);
    ctx.fillRect(0, h - 6, w, 6);
  }
  ctx.fillStyle = fg;
  ctx.font = `bold ${Math.floor(h * 0.54)}px "Bahnschrift", "Segoe UI", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 2);
  return toTexture(c, { repeat: false, mip: true, aniso: 4 });
}

/**
 * Builds and owns all shared textures, materials, and world shader uniforms.
 * Every texture is procedurally synthesized offline (no CDN, low VRAM footprint).
 */
export class Assets {
  constructor() {
    this.tex = {};
    this.mat = {};
    this.geo = {};
    this.uniforms = {
      uTime: { value: 0 },
      uWind: { value: 1 },
      uLampF: { value: 0 },
      uSkyCol: { value: new THREE.Color(0x9ac6ee) },
      uRainF: { value: 0 },
      uWetF: { value: 0 },
      uRoadReflection: { value: null },
      uRoadProjection: { value: new THREE.Matrix4() },
      uMirrorMix: { value: 0 },
    };
    this._disposables = [];
  }

  async load(progress = () => {}) {
    const rng = makeRng(777);
    const steps = [
      ['Generating architectural facades…', () => this._facade(rng)],
      ['Generating PBR roads & ground…', () => this._ground(rng)],
      ['Generating foliage & water maps…', () => this._nature(rng)],
      ['Creating signs & sprites…', () => this._sprites()],
      ['Compiling PBR materials…', () => this._materials()],
      ['Creating shared geometry…', () => this._geometry()],
    ];
    for (let i = 0; i < steps.length; i++) {
      progress(i / steps.length, steps[i][0]);
      await tick();
      steps[i][1]();
    }
    progress(1, 'Assets ready');
  }

  _facade(rng) {
    const S = 512;
    const [c, ctx] = canvas(S, S);
    const [e, ectx] = canvas(S, S);
    const [rc, rctx] = canvas(S, S);
    const hMap = new Float32Array(S * S);
    hMap.fill(0.75);

    // Base plaster / masonry wall (neutral white tinted by vertex colour)
    ctx.fillStyle = '#ecebe7';
    ctx.fillRect(0, 0, S, S);
    rctx.fillStyle = 'rgb(255,222,0)'; // matte masonry ~0.87 roughness
    rctx.fillRect(0, 0, S, S);
    ectx.fillStyle = '#000000';
    ectx.fillRect(0, 0, S, S);

    // Subtle masonry & stucco grain
    for (let i = 0; i < 4500; i++) {
      const gx = Math.floor(rng() * S), gy = Math.floor(rng() * S);
      const v = rng() < 0.5 ? 235 : 210;
      ctx.fillStyle = `rgba(${v},${v},${v - 4},0.22)`;
      ctx.fillRect(gx, gy, 2 + rng() * 3, 2);
    }

    // Horizontal concrete spandrel / floor band trim every floor (2 floors per 512px)
    for (let row = 0; row < 2; row++) {
      const yBase = row * 256;
      // Floor slab ledge + soft shadow underneath
      ctx.fillStyle = '#d3d2ce';
      ctx.fillRect(0, yBase, S, 18);
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.fillRect(0, yBase + 18, S, 8);
      ctx.fillStyle = '#dad9d5';
      ctx.fillRect(0, yBase + 244, S, 12);
      for (let y = yBase; y < yBase + 18; y++) for (let x = 0; x < S; x++) hMap[y * S + x] = 0.94;
      for (let y = yBase + 18; y < yBase + 24; y++) for (let x = 0; x < S; x++) hMap[y * S + x] = 0.65;
      // Vertical pilaster seams between the 4 bays
      for (let col = 0; col < 4; col++) {
        const px = col * 128;
        ctx.fillStyle = 'rgba(0,0,0,0.08)';
        ctx.fillRect(px, yBase + 18, 4, 226);
        for (let y = yBase + 18; y < yBase + 244; y++) {
          hMap[y * S + px] = 0.6;
          hMap[y * S + ((px + 1) % S)] = 0.6;
        }
      }
    }

    // 4 bays x 2 floors = 8 detailed recessed windows
    const lights = ['#ffd488', '#ffe9b8', '#ffbe66', '#d6ecff', '#fff0cc'];
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 4; col++) {
        const x = col * 128 + 24, y = row * 256 + 44, w = 80, h = 158;
        // Outer stone/metal surround + recessed reveal shadow
        ctx.fillStyle = '#8b8d92';
        ctx.fillRect(x - 7, y - 7, w + 14, h + 14);
        // Projecting lintel & sill
        ctx.fillStyle = '#c8c7c2';
        ctx.fillRect(x - 10, y - 12, w + 20, 8);
        ctx.fillStyle = '#b9b8b2';
        ctx.fillRect(x - 10, y + h + 5, w + 20, 10);
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.fillRect(x - 8, y + h + 15, w + 16, 7);

        // Deep dark interior recess border (gives window depth)
        ctx.fillStyle = '#1c232d';
        ctx.fillRect(x - 3, y - 3, w + 6, h + 6);

        // Glass gradient + interior hint (blinds / room depth)
        const g = ctx.createLinearGradient(x, y, x + w * 0.6, y + h);
        g.addColorStop(0, '#3e5e80');
        g.addColorStop(0.45, '#223852');
        g.addColorStop(1, '#142235');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, w, h);

        // Interior blinds / half-curtain variation
        const blindH = Math.floor((0.18 + rng() * 0.32) * h);
        ctx.fillStyle = 'rgba(225,228,232,0.14)';
        ctx.fillRect(x + 2, y + 2, w - 4, blindH);
        for (let by = y + 6; by < y + blindH; by += 6) {
          ctx.fillStyle = 'rgba(10,18,28,0.22)';
          ctx.fillRect(x + 2, by, w - 4, 2);
        }

        // Diagonal specular sky glint on glass
        ctx.fillStyle = 'rgba(255,255,255,0.11)';
        ctx.beginPath();
        ctx.moveTo(x + 4, y + h);
        ctx.lineTo(x + w * 0.45, y);
        ctx.lineTo(x + w * 0.66, y);
        ctx.lineTo(x + w * 0.22, y + h);
        ctx.fill();

        // Mullions (vertical center + horizontal transom)
        ctx.fillStyle = '#6f747d';
        ctx.fillRect(x + w / 2 - 2, y, 4, h);
        ctx.fillRect(x, y + Math.floor(h * 0.36), w, 4);
        ctx.fillRect(x, y + h - 4, w, 4);

        // Roughness: glossy glass (0.10), satin frames (0.48)
        rctx.fillStyle = 'rgb(255,125,0)';
        rctx.fillRect(x - 7, y - 7, w + 14, h + 14);
        rctx.fillStyle = 'rgb(255,26,0)';
        rctx.fillRect(x, y, w, h);
        rctx.fillStyle = 'rgb(255,135,0)';
        rctx.fillRect(x + w / 2 - 2, y, 4, h);
        rctx.fillRect(x, y + Math.floor(h * 0.36), w, 4);

        // Height map for normal map: projecting sill/lintel + recessed glass pane
        for (let yy = y - 12; yy < y - 4; yy++) for (let xx = x - 10; xx < x + w + 10; xx++) hMap[yy * S + xx] = 0.98;
        for (let yy = y + h + 5; yy < y + h + 15; yy++) for (let xx = x - 10; xx < x + w + 10; xx++) hMap[yy * S + xx] = 1.0;
        for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) hMap[yy * S + xx] = 0.22;
        for (let yy = y; yy < y + h; yy++) for (let xx = x + w / 2 - 2; xx < x + w / 2 + 2; xx++) hMap[yy * S + xx] = 0.46;
        for (let yy = y + Math.floor(h * 0.36); yy < y + Math.floor(h * 0.36) + 4; yy++) {
          for (let xx = x; xx < x + w; xx++) hMap[yy * S + xx] = 0.46;
        }

        // Emissive mask: ALL windows get warm/cool interior glow; per-window shader hash switches them randomly!
        const litCol = lights[Math.floor(rng() * lights.length)];
        const eg = ectx.createLinearGradient(x, y, x, y + h);
        eg.addColorStop(0, '#5a4e38');
        eg.addColorStop(0.28, litCol);
        eg.addColorStop(1, litCol);
        ectx.fillStyle = eg;
        ectx.fillRect(x + 2, y + 2, w - 4, h - 4);
        // Darken mullions & blind shadow in emissive map
        ectx.fillStyle = '#000000';
        ectx.fillRect(x + w / 2 - 2, y, 4, h);
        ectx.fillRect(x, y + Math.floor(h * 0.36), w, 4);
        ectx.fillStyle = 'rgba(0,0,0,0.42)';
        ectx.fillRect(x + 2, y + 2, w - 4, Math.floor(blindH * 0.85));
      }
    }

    this.tex.facade = toTexture(c, { aniso: 4 });
    this.tex.facadeEmissive = toTexture(e, { aniso: 4 });
    this.tex.facadeRough = toTexture(rc, { aniso: 4, srgb: false });
    this.tex.facadeNormal = toTexture(heightToNormalCanvas(hMap, S, S, 3.0), { aniso: 4, srgb: false });
  }

  _ground(rng) {
    // ---- PBR Asphalt (512x512): aggregate grain + wheel wear + tar cracks + patches ----
    const A = 512;
    let [c, ctx] = canvas(A, A);
    const [arc, arctx] = canvas(A, A);
    const aH = new Float32Array(A * A);
    ctx.fillStyle = '#454951';
    ctx.fillRect(0, 0, A, A);
    arctx.fillStyle = 'rgb(255,232,0)'; // ~0.91 roughness
    arctx.fillRect(0, 0, A, A);

    // Subtle wheel-track wear bands
    const wg = ctx.createLinearGradient(0, 0, A, 0);
    wg.addColorStop(0, 'rgba(0,0,0,0)');
    wg.addColorStop(0.22, 'rgba(18,20,24,0.18)');
    wg.addColorStop(0.38, 'rgba(0,0,0,0)');
    wg.addColorStop(0.65, 'rgba(18,20,24,0.16)');
    wg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = wg;
    ctx.fillRect(0, 0, A, A);
    // Slightly smoother worn tracks in roughness map
    arctx.fillStyle = 'rgba(0,192,0,0.35)';
    arctx.fillRect(A * 0.14, 0, A * 0.18, A);
    arctx.fillRect(A * 0.56, 0, A * 0.18, A);

    // Fine aggregate stone speckles + height field
    for (let i = 0; i < 24000; i++) {
      const x = Math.floor(rng() * A), y = Math.floor(rng() * A);
      const bright = rng() < 0.48;
      const v = bright ? 95 + Math.floor(rng() * 50) : 22 + Math.floor(rng() * 26);
      ctx.fillStyle = `rgba(${v},${v},${v + 2},${0.22 + rng() * 0.25})`;
      const sz = rng() < 0.8 ? 1 : 2;
      ctx.fillRect(x, y, sz, sz);
      aH[y * A + x] = bright ? 0.65 : 0.35;
    }

    // Asphalt repair patches
    for (let p = 0; p < 3; p++) {
      const px = Math.floor(rng() * (A - 90)), py = Math.floor(rng() * (A - 70));
      const pw = 45 + Math.floor(rng() * 65), ph = 35 + Math.floor(rng() * 55);
      ctx.fillStyle = 'rgba(30,32,37,0.52)';
      ctx.fillRect(px, py, pw, ph);
      ctx.strokeStyle = 'rgba(16,17,20,0.72)';
      ctx.lineWidth = 2;
      ctx.strokeRect(px, py, pw, ph);
      arctx.fillStyle = 'rgb(255,204,0)';
      arctx.fillRect(px, py, pw, ph);
    }

    // Tar-sealed cracks
    ctx.strokeStyle = 'rgba(14,15,18,0.72)';
    arctx.strokeStyle = 'rgb(255,148,0)';
    for (let k = 0; k < 5; k++) {
      let cx = rng() * A, cy = rng() * A;
      ctx.lineWidth = 1.2 + rng() * 1.1;
      arctx.lineWidth = 2;
      ctx.beginPath(); arctx.beginPath();
      ctx.moveTo(cx, cy); arctx.moveTo(cx, cy);
      for (let s = 0; s < 10; s++) {
        cx += (rng() - 0.5) * 34;
        cy += (rng() - 0.5) * 34;
        ctx.lineTo(cx, cy); arctx.lineTo(cx, cy);
        const ix = ((Math.round(cx) % A) + A) % A;
        const iy = ((Math.round(cy) % A) + A) % A;
        aH[iy * A + ix] = 0.08;
      }
      ctx.stroke(); arctx.stroke();
    }
    this.tex.asphalt = toTexture(c, { aniso: 4 });
    this.tex.asphaltRough = toTexture(arc, { aniso: 4, srgb: false });
    this.tex.asphaltNormal = toTexture(heightToNormalCanvas(aH, A, A, 1.8), { aniso: 4, srgb: false });

    // ---- PBR Sidewalk concrete slabs (256x256) ----
    const P = 256;
    [c, ctx] = canvas(P, P);
    const [prc, prctx] = canvas(P, P);
    const pH = new Float32Array(P * P);
    pH.fill(0.7);
    ctx.fillStyle = '#c1c0b9';
    ctx.fillRect(0, 0, P, P);
    prctx.fillStyle = 'rgb(255,220,0)';
    prctx.fillRect(0, 0, P, P);
    // 2x2 slab tone variations
    const tones = ['#c4c3bc', '#bcbcb5', '#c7c5be', '#b8b8b1'];
    for (let sy = 0; sy < 2; sy++) {
      for (let sx = 0; sx < 2; sx++) {
        ctx.fillStyle = tones[sy * 2 + sx];
        ctx.fillRect(sx * 128, sy * 128, 128, 128);
      }
    }
    for (let i = 0; i < 4500; i++) {
      const x = Math.floor(rng() * P), y = Math.floor(rng() * P);
      const v = rng() < 0.5 ? 215 : 145;
      ctx.fillStyle = `rgba(${v},${v},${v - 4},0.16)`;
      ctx.fillRect(x, y, 2, 2);
      pH[y * P + x] = 0.65 + (rng() - 0.5) * 0.1;
    }
    // Expansion joints + subtle grime along seams
    ctx.strokeStyle = '#7e7f7a';
    ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, P - 3, P - 3);
    ctx.beginPath();
    ctx.moveTo(128, 0); ctx.lineTo(128, P);
    ctx.moveTo(0, 128); ctx.lineTo(P, 128);
    ctx.stroke();
    prctx.strokeStyle = 'rgb(255,248,0)';
    prctx.lineWidth = 4;
    prctx.strokeRect(1.5, 1.5, P - 3, P - 3);
    prctx.beginPath();
    prctx.moveTo(128, 0); prctx.lineTo(128, P);
    prctx.moveTo(0, 128); prctx.lineTo(P, 128);
    prctx.stroke();
    for (let i = 0; i < P; i++) {
      for (const s of [0, 1, 2, 127, 128, 129, P - 1]) {
        pH[s * P + i] = 0.18;
        pH[i * P + s] = 0.18;
      }
    }
    this.tex.pavement = toTexture(c, { aniso: 4 });
    this.tex.pavementRough = toTexture(prc, { aniso: 4, srgb: false });
    this.tex.pavementNormal = toTexture(heightToNormalCanvas(pH, P, P, 2.2), { aniso: 4, srgb: false });

    // ---- Grass (256x256) with richer botanical blade & soil tone variation ----
    [c, ctx] = canvas(256, 256);
    noiseFill(ctx, 256, 256, '#4f7a38', 0.16, rng, 3600);
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = rng() < 0.5 ? 'rgba(110,148,66,0.22)' : 'rgba(54,84,36,0.25)';
      ctx.fillRect(rng() * 256, rng() * 256, 1 + rng() * 2, 4 + rng() * 5);
    }
    this.tex.grass = toTexture(c, { aniso: 4 });

    // ---- Sand (256x256) with wind ripples ----
    [c, ctx] = canvas(256, 256);
    noiseFill(ctx, 256, 256, '#dac58f', 0.12, rng, 3000);
    ctx.strokeStyle = 'rgba(182,155,102,0.22)';
    ctx.lineWidth = 2;
    for (let y = 4; y < 256; y += 14) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= 256; x += 32) ctx.lineTo(x, y + Math.sin((x / 256) * Math.PI * 4 + y) * 2.5);
      ctx.stroke();
    }
    this.tex.sand = toTexture(c, { aniso: 4 });

    // ---- Wood planks (128x128) for boardwalk & piers ----
    [c, ctx] = canvas(128, 128);
    noiseFill(ctx, 128, 128, '#8a6b49', 0.18, rng, 900);
    for (let y = 0; y < 128; y += 16) {
      ctx.fillStyle = rng() < 0.5 ? 'rgba(255,240,210,0.06)' : 'rgba(40,24,10,0.08)';
      ctx.fillRect(0, y, 128, 15);
      ctx.fillStyle = '#4f3a25';
      ctx.fillRect(0, y, 128, 2);
    }
    this.tex.wood = toTexture(c, { aniso: 4 });

    // ---- Manhole cover decal (128x128) ----
    [c, ctx] = canvas(128, 128);
    ctx.clearRect(0, 0, 128, 128);
    ctx.fillStyle = '#2d3035';
    ctx.beginPath(); ctx.arc(64, 64, 58, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#565a62';
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(64, 64, 52, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#1b1d20';
    ctx.lineWidth = 2;
    for (let r = 18; r <= 44; r += 12) {
      ctx.beginPath(); ctx.arc(64, 64, r, 0, Math.PI * 2); ctx.stroke();
    }
    for (let a = 0; a < 8; a++) {
      const th = (a / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(64 + Math.cos(th) * 14, 64 + Math.sin(th) * 14);
      ctx.lineTo(64 + Math.cos(th) * 48, 64 + Math.sin(th) * 48);
      ctx.stroke();
    }
    this.tex.manhole = toTexture(c, { repeat: false, aniso: 4 });
  }

  _nature(rng) {
    // ---- Alpha-tested deciduous leaf cluster (256x256) ----
    let [c, ctx] = canvas(256, 256);
    ctx.clearRect(0, 0, 256, 256);
    // Layered irregular foliage leaves (darker interior -> brighter sunlit tips, no dangling twig lines)
    for (let pass = 0; pass < 3; pass++) {
      const n = pass === 0 ? 64 : pass === 1 ? 74 : 48;
      for (let i = 0; i < n; i++) {
        const ang = rng() * Math.PI * 2;
        const rad = (pass === 0 ? 0.36 : 0.78) * Math.sqrt(rng()) * 98;
        const lx = 128 + Math.cos(ang) * rad;
        const ly = 128 + Math.sin(ang) * rad * 0.9;
        const rx = 12 + rng() * 15, ry = 8 + rng() * 10;
        const luma = pass === 0 ? 112 : pass === 1 ? 168 : 214;
        const g = Math.min(255, luma + Math.floor(rng() * 34));
        const r = Math.floor(g * (0.64 + rng() * 0.14));
        const b = Math.floor(g * (0.42 + rng() * 0.1));
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(rng() * Math.PI * 2);
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    this.tex.leaf = toTexture(c, { repeat: false, aniso: 4 });

    // ---- Alpha-tested palm frond (256x256) ----
    [c, ctx] = canvas(256, 256);
    ctx.clearRect(0, 0, 256, 256);
    // Central rachis spine
    ctx.strokeStyle = '#6c8738';
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(128, 252); ctx.lineTo(128, 12); ctx.stroke();
    // Serrated leaflets radiating along both sides
    for (let y = 236; y >= 22; y -= 9) {
      const frac = 1 - Math.abs((y - 120) / 135);
      const len = Math.max(18, frac * 116);
      for (const s of [-1, 1]) {
        const shade = 82 + Math.floor((1 - y / 256) * 44 + rng() * 24);
        ctx.fillStyle = `rgb(${Math.floor(shade * 0.38)},${shade},${Math.floor(shade * 0.52)})`;
        ctx.beginPath();
        ctx.moveTo(128, y);
        ctx.quadraticCurveTo(128 + s * len * 0.55, y - 14, 128 + s * len, y - 6 + rng() * 8);
        ctx.quadraticCurveTo(128 + s * len * 0.5, y + 1, 128, y + 9);
        ctx.fill();
      }
    }
    this.tex.palmLeaf = toTexture(c, { repeat: false, aniso: 4 });

    // ---- Alpha-tested grass tuft (128x128) ----
    [c, ctx] = canvas(128, 128);
    ctx.clearRect(0, 0, 128, 128);
    for (let i = 0; i < 24; i++) {
      const bx = 22 + rng() * 84;
      const h = 42 + rng() * 72;
      const lean = (rng() - 0.5) * 34;
      const g = 130 + Math.floor(rng() * 70);
      const grad = ctx.createLinearGradient(bx, 128, bx + lean, 128 - h);
      grad.addColorStop(0, `rgb(${Math.floor(g * 0.45)},${Math.floor(g * 0.65)},${Math.floor(g * 0.25)})`);
      grad.addColorStop(1, `rgb(${Math.floor(g * 0.72)},${Math.min(255, g + 30)},${Math.floor(g * 0.42)})`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(bx - 3.5, 128);
      ctx.quadraticCurveTo(bx + lean * 0.45, 128 - h * 0.55, bx + lean, 128 - h);
      ctx.quadraticCurveTo(bx + lean * 0.45 + 3, 128 - h * 0.5, bx + 3.5, 128);
      ctx.fill();
    }
    this.tex.grassTuft = toTexture(c, { repeat: false, aniso: 2 });

    // ---- Tileable procedural ocean wave normal map (256x256) ----
    const W = 256;
    const wH = new Float32Array(W * W);
    const TAU = Math.PI * 2;
    const waves = [
      [2, 1, 0.35, 0.4], [1, 3, 0.28, 1.7], [4, -2, 0.18, 2.9],
      [-3, 5, 0.14, 0.9], [7, 4, 0.08, 4.1], [-6, -7, 0.06, 2.1],
    ];
    for (let y = 0; y < W; y++) {
      const ty = (y / W) * TAU;
      for (let x = 0; x < W; x++) {
        const tx = (x / W) * TAU;
        let v = 0;
        for (const [fx, fy, amp, ph] of waves) v += Math.sin(tx * fx + ty * fy + ph) * amp;
        wH[y * W + x] = v * 0.5 + 0.5;
      }
    }
    this.tex.waterNormal = toTexture(heightToNormalCanvas(wH, W, W, 2.6), { aniso: 4, srgb: false });
    // Keep water diffuse tex for backwards-compat references if any
    [c, ctx] = canvas(64, 64);
    ctx.fillStyle = '#1d5d86';
    ctx.fillRect(0, 0, 64, 64);
    this.tex.water = toTexture(c);
  }

  _sprites() {
    // ---- Shared Storefront & Billboard Sign Atlas (512x512, 2x6) ----
    let [c, ctx] = canvas(512, 512);
    const cw = 256, ch = 512 / 6;
    SIGN_DEFS.forEach((def, idx) => {
      const col = idx % 2, row = Math.floor(idx / 2);
      const x = col * cw, y = row * ch;
      ctx.fillStyle = def.bg;
      ctx.fillRect(x, y, cw, ch);
      ctx.fillStyle = def.accent;
      ctx.fillRect(x, y, cw, 6);
      ctx.fillRect(x, y + ch - 6, cw, 6);
      ctx.fillRect(x + 8, y + 12, 5, ch - 24);
      ctx.fillStyle = def.fg;
      ctx.font = '700 24px "Bahnschrift", "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(def.text, x + cw / 2 + 2, y + ch * 0.42);
      ctx.fillStyle = def.accent;
      ctx.font = '600 11px "Segoe UI", Arial, sans-serif';
      ctx.fillText(def.sub, x + cw / 2 + 2, y + ch * 0.74);
    });
    this.tex.signAtlas = toTexture(c, { repeat: false, aniso: 4 });

    // ---- Glow sprite ----
    [c, ctx] = canvas(64, 64);
    let g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    this.tex.glow = toTexture(c, { repeat: false, mip: false });

    // ---- Headlight cone sprite ----
    [c, ctx] = canvas(64, 64);
    g = ctx.createLinearGradient(0, 32, 64, 32);
    g.addColorStop(0, 'rgba(255,240,200,0.85)');
    g.addColorStop(1, 'rgba(255,240,200,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, 26); ctx.lineTo(64, 4); ctx.lineTo(64, 60); ctx.lineTo(0, 38);
    ctx.fill();
    this.tex.beam = toTexture(c, { repeat: false, mip: false });

    // ---- Volumetric streetlight cone gradient (top bright -> bottom feathered fade) ----
    [c, ctx] = canvas(64, 128);
    g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, 'rgba(255,232,175,0.68)');
    g.addColorStop(0.28, 'rgba(255,222,155,0.28)');
    g.addColorStop(0.75, 'rgba(255,212,140,0.06)');
    g.addColorStop(1, 'rgba(255,210,140,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 128);
    this.tex.lightCone = toTexture(c, { repeat: false, mip: false });

    // ---- Rain splash ring sprite (64x64) ----
    [c, ctx] = canvas(64, 64);
    ctx.clearRect(0, 0, 64, 64);
    ctx.strokeStyle = 'rgba(215,232,250,0.88)';
    ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.arc(32, 32, 22, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(215,232,250,0.38)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(32, 32, 12, 0, Math.PI * 2); ctx.stroke();
    this.tex.splash = toTexture(c, { repeat: false, mip: false });

    // ---- Cracked car windshield texture (256x256) ----
    [c, ctx] = canvas(256, 256);
    ctx.fillStyle = '#141f2c';
    ctx.fillRect(0, 0, 256, 256);
    const drawCrack = (ox, oy, rays) => {
      ctx.strokeStyle = 'rgba(225,240,255,0.78)';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < rays; i++) {
        const a = (i / rays) * Math.PI * 2 + (i % 3) * 0.14;
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        let rx = ox, ry = oy;
        for (let s = 1; s <= 5; s++) {
          const r = s * (16 + (i % 4) * 5);
          rx = ox + Math.cos(a + Math.sin(s * 2.1 + i) * 0.12) * r;
          ry = oy + Math.sin(a + Math.cos(s * 1.7 + i) * 0.12) * r;
          ctx.lineTo(rx, ry);
        }
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(205,230,248,0.48)';
      ctx.lineWidth = 1;
      for (const rad of [18, 36, 58]) {
        ctx.beginPath(); ctx.arc(ox, oy, rad, 0, Math.PI * 2); ctx.stroke();
      }
    };
    drawCrack(88, 128, 12);
    drawCrack(178, 110, 9);
    this.tex.carGlassCracked = toTexture(c, { repeat: true, aniso: 2 });

    // ---- Vehicle License Plate texture (128x64) ----
    [c, ctx] = canvas(128, 64);
    ctx.fillStyle = '#eceee8';
    ctx.fillRect(0, 0, 128, 64);
    ctx.fillStyle = '#1f4f8f';
    ctx.fillRect(0, 0, 128, 16);
    ctx.strokeStyle = '#1c2430';
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, 124, 60);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 10px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('LITE CITY', 64, 12);
    ctx.fillStyle = '#182436';
    ctx.font = '700 28px "Bahnschrift", "Segoe UI", Arial, sans-serif';
    ctx.fillText('LC 4820', 64, 46);
    this.tex.plate = toTexture(c, { repeat: false, aniso: 2 });
  }

  _materials() {
    const m = this.mat;
    const U = this.uniforms;
    const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, ...o });

    // ---- Buildings: PBR facade + per-window world-hash night illumination ----
    m.building = std({
      map: this.tex.facade, vertexColors: true,
      roughness: 1, roughnessMap: this.tex.facadeRough,
      normalMap: this.tex.facadeNormal, normalScale: new THREE.Vector2(0.85, 0.85),
      emissive: 0xffffff, emissiveMap: this.tex.facadeEmissive, emissiveIntensity: 0,
    });
    patchMaterial(m.building, 'winHash', (shader) => {
      shader.uniforms.uLampF = U.uLampF;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBldWPos;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec4 bldWp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            bldWp = instanceMatrix * bldWp;
          #endif
          vBldWPos = (modelMatrix * bldWp).xyz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform float uLampF;
          varying vec3 vBldWPos;
          float bldHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }`)
        .replace('#include <emissivemap_fragment>', `
          #ifdef USE_EMISSIVEMAP
            vec4 emissiveColor = texture2D(emissiveMap, vEmissiveMapUv);
            // Use the same bay grid as the painted facade, including its U offset.
            vec2 bay = vEmissiveMapUv * vec2(4.0, 2.0);
            vec3 wallN = transformDirectionByInverseViewMatrix(nonPerturbedNormal, viewMatrix);
            float street = abs(wallN.x) > 0.5 ? vBldWPos.x : vBldWPos.z;
            vec3 winCell = vec3(floor(bay), floor(street + 0.5));
            float h = bldHash(winCell);
            float hBld = bldHash(vec3(floor(street + 0.5), 1.0, sign(wallN.x + wallN.z)));
            float litThresh = mix(0.28, 0.58, hBld);
            float on = step(h, litThresh) * smoothstep(h * 0.85, h * 0.85 + 0.22, uLampF);
            vec3 tint = mix(vec3(1.0, 0.9, 0.72), vec3(0.84, 0.94, 1.05), step(0.76, fract(h * 19.3)));
            // Offset a virtual rear wall behind the glass. Frames remain fixed
            // while the ceiling, window reveals and pools of light move in perspective.
            vec3 eye = normalize(cameraPosition - vBldWPos);
            float cosine = max(0.12, abs(dot(eye, wallN)));
            vec2 pane = (fract(bay) - vec2(0.1875, 0.211)) / vec2(0.625, 0.617);
            vec2 ray = vec2(abs(wallN.x) > 0.5 ? eye.z : eye.x, eye.y);
            vec2 rear = pane - ray * (0.20 / cosine);
            vec2 gap = min(rear, 1.0 - rear);
            float back = smoothstep(-0.025, 0.02, min(gap.x, gap.y));
            float lamp = max(0.0, 1.0 - length((rear - vec2(0.24 + h, 0.68)) * vec2(1.5, 2.2)));
            float room = mix(0.34, 0.67 + lamp * 0.95, back);
            float curtain = smoothstep(fract(h * 13.7) * 0.22, 0.25, min(pane.x, 1.0 - pane.x));
            totalEmissiveRadiance *= emissiveColor.rgb * tint * on * room * mix(0.38, 1.0, curtain);
            diffuseColor.rgb *= mix(1.0, 0.70 + room * 0.38, emissiveColor.r);
          #endif`);
    });

    m.vertex = std({ vertexColors: true, roughness: 0.82 });
    // One material per character. Sample in bind space so creases move with the cloth.
    m.character = std({ vertexColors: true, roughness: 0.85 });
    patchMaterial(m.character, 'characterSurfaces', (shader) => {
      const vars = 'varying vec3 vRest; varying float vSurface;';
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float surfaceType; ' + vars)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position; vSurface = surfaceType;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + vars)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float skinMask = 1.0 - step(0.5, abs(vSurface - 1.0));
          float hairMask = step(1.5, vSurface);
          float cloth = 1.0 - skinMask - hairMask;
          float crease = sin(86.0*vRest.y + 19.0*vRest.x + 26.0*vRest.z);
          float fold = exp(-12.0*abs(vRest.y-1.08)) + exp(-18.0*abs(vRest.y-0.46));
          float fibers = sin(510.0*vRest.x + 70.0*sin(8.0*vRest.y) + 210.0*vRest.z);
          float detail = 1.0 - smoothstep(0.002, 0.014, length(fwidth(vRest)));
          diffuseColor.rgb *= 1.0 + cloth * fold * crease * 0.105 + hairMask * fibers * detail * 0.19;
          float cheek = exp(-60.0 * abs(vRest.y - 1.676)) * smoothstep(0.025, 0.075, vRest.z);
          diffuseColor.rgb *= mix(vec3(1.0), vec3(1.1, 0.89, 0.89), cheek * skinMask);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = 0.86 - 0.31 * skinMask - 0.41 * hairMask;`)
        .replace('#include <opaque_fragment>', `
          float rim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
          outgoingLight += diffuseColor.rgb * rim * vec3(0.24, 0.11, 0.065) * skinMask;
          #include <opaque_fragment>`);
    });
    m.vertexFlat = std({ vertexColors: true, flatShading: true, roughness: 0.9 });
    m.basic = new THREE.MeshBasicMaterial({ vertexColors: true });

    // ---- Roads: PBR asphalt + macro variation + wet darkening + noise-mask puddles ----
    m.road = std({
      map: this.tex.asphalt, vertexColors: true,
      roughness: 1, roughnessMap: this.tex.asphaltRough,
      normalMap: this.tex.asphaltNormal, normalScale: new THREE.Vector2(0.55, 0.55),
      envMapIntensity: 1.45,
    });
    patchMaterial(m.road, 'asphaltMacro', (shader) => {
      shader.uniforms.uRoadReflection = U.uRoadReflection;
      shader.uniforms.uRoadProjection = U.uRoadProjection;
      shader.uniforms.uMirrorMix = U.uMirrorMix;
      shader.uniforms.uRainF = U.uRainF;
      shader.uniforms.uWetF = U.uWetF;
      shader.uniforms.uTime = U.uTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vRoadWPos;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvRoadWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform float uRainF;
          uniform float uWetF;
          uniform float uTime;
          varying vec3 vRoadWPos;
          uniform sampler2D uRoadReflection;
          uniform mat4 uRoadProjection;
          uniform float uMirrorMix;
          float roadN(vec2 p) {
            vec2 i = floor(p), f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
            float b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
            float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
            float d = fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
            return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
          }
          float roadPuddle(vec2 xz) {
            float n = roadN(xz * 0.13) * 0.65 + roadN(xz * 0.34 + 3.7) * 0.35;
            return smoothstep(0.53, 0.69, n) * uWetF;
          }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float rn = roadN(vRoadWPos.xz * 0.045) * 0.65 + roadN(vRoadWPos.xz * 0.15) * 0.35;
          float pud = roadPuddle(vRoadWPos.xz);
          float wetDark = mix(1.0, 0.56, uWetF) * mix(1.0, 0.72, pud);
          diffuseColor.rgb *= mix(0.84, 1.12, rn) * wetDark;`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          float rn2 = roadN(vRoadWPos.xz * 0.08 + 7.3);
          float pudR = roadPuddle(vRoadWPos.xz);
          float baseR = clamp(roughnessFactor + (rn2 - 0.5) * 0.14 - uWetF * 0.52, 0.22, 1.0);
          roughnessFactor = mix(baseR, 0.045, pudR);`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          float pudN = roadPuddle(vRoadWPos.xz);
          if (pudN > 0.05) {
            // Smooth mirror normal inside puddles + subtle animated raindrop ripples
            vec3 flatN = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
            float rip = sin(length(fract(vRoadWPos.xz * 0.85) - 0.5) * 28.0 - uTime * 9.0) * 0.025 * uRainF;
            normal = normalize(mix(normal, flatN + vec3(rip, 0.0, rip), pudN * 0.88));
          }`)
        .replace('#include <opaque_fragment>', `
          if (uMirrorMix > 0.0) {
            vec4 projected = uRoadProjection * vec4(vRoadWPos, 1.0);
            vec2 coord = projected.xy / max(0.001, projected.w) * 0.5 + 0.5;
            vec2 edge = min(coord, 1.0 - coord);
            float weight = smoothstep(0.0, 0.035, min(edge.x, edge.y));
            vec3 ray = normalize(cameraPosition - vRoadWPos);
            float fresnel = pow(1.0 - clamp(ray.y, 0.0, 1.0), 3.0);
            vec3 worldN = transformDirectionByInverseViewMatrix(normal, viewMatrix);
            vec3 reflection = texture2D(uRoadReflection, coord + worldN.xz * 0.023).rgb;
            float film = mix(0.055 * uWetF, 0.47, pud) * (0.32 + fresnel);
            outgoingLight = mix(outgoingLight, reflection, weight * uMirrorMix * film);
          }
          #include <opaque_fragment>`);
    });

    m.paint = std({ vertexColors: true, roughness: 0.72, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    m.manhole = std({
      map: this.tex.manhole, transparent: true, alphaTest: 0.35, roughness: 0.55, metalness: 0.5,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    m.grass = std({ map: this.tex.grass, vertexColors: true, roughness: 0.98 });
    m.sand = std({ map: this.tex.sand, vertexColors: true, roughness: 0.96 });
    m.wetSand = std({ map: this.tex.sand, color: 0x8f7c54, roughness: 0.22, metalness: 0.05, envMapIntensity: 1.2 });
    m.pavement = std({
      map: this.tex.pavement, vertexColors: true,
      roughness: 1, roughnessMap: this.tex.pavementRough,
      normalMap: this.tex.pavementNormal, normalScale: new THREE.Vector2(0.55, 0.55),
      envMapIntensity: 1.25,
    });
    patchMaterial(m.pavement, 'pavementWet', (shader) => {
      shader.uniforms.uWetF = U.uWetF;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vPavWPos;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvPavWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform float uWetF;
          varying vec3 vPavWPos;
          float pavN(vec2 p) {
            vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
            float b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
            float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
            float d = fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
            return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
          }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float pp = smoothstep(0.6, 0.78, pavN(vPavWPos.xz * 0.16)) * uWetF;
          diffuseColor.rgb *= mix(1.0, 0.68, uWetF) * mix(1.0, 0.78, pp);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          float ppR = smoothstep(0.6, 0.78, pavN(vPavWPos.xz * 0.16)) * uWetF;
          roughnessFactor = mix(clamp(roughnessFactor - uWetF * 0.45, 0.28, 1.0), 0.06, ppR);`);
    });
    m.wood = std({ map: this.tex.wood, vertexColors: true, roughness: 0.85 });
    m.carGlass = new THREE.MeshStandardMaterial({
      color: 0x162432, roughness: 0.16, metalness: 0.15, transparent: true, opacity: 0.72, envMapIntensity: 1.5,
    });
    m.carGlassCracked = new THREE.MeshStandardMaterial({
      map: this.tex.carGlassCracked, color: 0xdce8f4, roughness: 0.34, metalness: 0.1, transparent: true, opacity: 0.86, envMapIntensity: 1.1,
    });
    m.plate = std({ map: this.tex.plate, roughness: 0.45, metalness: 0.25 });

    // ---- Shared Storefront & Billboard Sign Atlas (slightly emissive at night) ----
    m.signAtlas = std({
      map: this.tex.signAtlas, emissive: 0xffffff, emissiveMap: this.tex.signAtlas,
      emissiveIntensity: 0.18, roughness: 0.45, metalness: 0.05,
    });

    // ---- Vegetation with alpha-tested foliage + shader wind sway ----
    const addWind = (mat, key, amp, heightScale, useUvY = false) => {
      patchMaterial(mat, key, (shader) => {
        shader.uniforms.uTime = U.uTime;
        shader.uniforms.uWind = U.uWind;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWind;')
          .replace('#include <begin_vertex>', `#include <begin_vertex>
            vec2 wSeed = position.xz;
            #ifdef USE_INSTANCING
              wSeed += instanceMatrix[3].xz;
            #endif
            float wMask = ${useUvY ? 'clamp(uv.y, 0.0, 1.0)' : `clamp((position.y - 1.2) * ${heightScale.toFixed(3)}, 0.0, 1.4)`};
            float ph = wSeed.x * 0.23 + wSeed.y * 0.19;
            float sway = (sin(uTime * 1.9 + ph) * 0.7 + sin(uTime * 3.7 + ph * 2.1) * 0.3) * ${amp.toFixed(3)} * uWind * wMask;
            transformed.x += sway;
            transformed.z += sway * 0.55;`);
      });
    };

    m.leaf = std({ map: this.tex.leaf, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.86 });
    addWind(m.leaf, 'windLeaf', 0.16, 0.25, false);

    m.palmLeaf = std({ map: this.tex.palmLeaf, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.8 });
    addWind(m.palmLeaf, 'windPalm', 0.26, 0.16, false);

    m.grassTuft = std({ map: this.tex.grassTuft, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.92 });
    addWind(m.grassTuft, 'windGrass', 0.11, 1.0, true);

    // ---- Water: dual scrolling normal maps, Fresnel, depth tint, shoreline foam, IBL reflections ----
    m.water = std({
      color: 0xffffff,
      normalMap: this.tex.waterNormal, normalScale: new THREE.Vector2(0.85, 0.85),
      side: THREE.DoubleSide, transparent: true, opacity: 0.94, roughness: 0.08, metalness: 0.08, envMapIntensity: 1.35,
    });
    patchMaterial(m.water, 'waterFx', (shader) => {
      shader.uniforms.uTime = U.uTime;
      shader.uniforms.uSkyCol = U.uSkyCol;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nattribute float coastDepth;\nvarying vec3 vWatWPos;\nvarying float vShoreDistance;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 wTmp = (modelMatrix * vec4(transformed, 1.0)).xyz;
          vShoreDistance = coastDepth;
          float wDepth = clamp(vShoreDistance / 8.0, 0.0, 1.0) * smoothstep(0.025, 0.09, wTmp.y);
          transformed.y += (sin(wTmp.x * 0.11 + uTime * 1.45) * cos(wTmp.z * 0.09 + uTime * 1.1) * 0.065) * wDepth;`)
        .replace('#include <project_vertex>', '#include <project_vertex>\nvWatWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform vec3 uSkyCol;\nvarying vec3 vWatWPos;\nvarying float vShoreDistance;')
        .replace('#include <normal_fragment_maps>', `
          #if defined( USE_NORMALMAP_TANGENTSPACE )
            vec2 wUv1 = vNormalMapUv * 1.35 + vec2(uTime * 0.022, uTime * 0.014);
            vec2 wUv2 = vNormalMapUv * 2.45 + vec2(-uTime * 0.017, uTime * 0.025);
            vec3 mapN = normalize((texture2D(normalMap, wUv1).xyz * 2.0 - 1.0) + (texture2D(normalMap, wUv2).xyz * 2.0 - 1.0));
            mapN.xy *= normalScale;
            normal = normalize(tbn * mapN);
          #endif`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float wDist = max(0.0, vShoreDistance);
          float depthF = smoothstep(0.0, 8.0, wDist);
          vec3 shallowCol = vec3(0.055, 0.42, 0.43);
          vec3 deepCol = mix(vec3(0.012, 0.085, 0.18), vec3(0.004, 0.023, 0.072), smoothstep(8.0, 28.0, wDist));
          vec3 baseWater = mix(shallowCol, deepCol, depthF);
          float fres = pow(1.0 - max(dot(normalize(vViewPosition), normalize(vNormal)), 0.0), 3.2);
          baseWater = mix(baseWater, uSkyCol * 0.52, fres * 0.38);
          float waveLap = sin(wDist * 7.5 - uTime * 2.5 + sin(vWatWPos.x * 0.16) * 2.0);
          float shoreFoam = (1.0 - smoothstep(0.0, 0.95, wDist)) * smoothstep(0.15, 0.78, waveLap + (1.0 - wDist));
          diffuseColor.rgb = mix(baseWater, vec3(0.88, 0.93, 0.96), clamp(shoreFoam, 0.0, 0.92));
          diffuseColor.a = mix(0.44, 0.99, smoothstep(0.0, 2.8, wDist));`);
    });

    // ---- Power line material ----
    m.wire = new THREE.LineBasicMaterial({ color: 0x1e2126 });

    // ---- Emissive neon tubes/signs (bloom cleanly on High, vibrant on Low/Medium) ----
    m.neon = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });

    // ---- Volumetric streetlight & headlight cones (soft Fresnel-faded additive shafts) ----
    const makeConeMat = (hex) => new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide, fog: false,
      uniforms: {
        uColor: { value: new THREE.Color(hex) },
        uOpacity: { value: 0 },
        uMaxDist: { value: 110 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vN;
        varying vec3 vView;
        varying float vDist;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          #ifdef USE_INSTANCING
            mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
            vN = normalize(normalMatrix * mat3(instanceMatrix) * normal);
          #else
            vN = normalize(normalMatrix * normal);
          #endif
          vView = -mv.xyz;
          vDist = length(mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        uniform float uMaxDist;
        varying vec2 vUv;
        varying vec3 vN;
        varying vec3 vView;
        varying float vDist;
        void main() {
          float fres = pow(abs(dot(normalize(vN), normalize(vView))), 1.15);
          float axial = pow(clamp(vUv.y, 0.0, 1.0), 1.45) * smoothstep(1.0, 0.88, vUv.y);
          float distFade = 1.0 - smoothstep(uMaxDist * 0.45, uMaxDist, vDist);
          float a = uOpacity * fres * axial * distFade;
          if (a < 0.002) discard;
          gl_FragColor = vec4(uColor, a);
        }`,
    });
    m.lampCone = makeConeMat(0xffd48a);
    m.headCone = makeConeMat(0xfff0cc);
    m.headCone.uniforms.uMaxDist.value = 65;

    // ---- Emissive / additive sprites ----
    m.glow = new THREE.MeshBasicMaterial({
      map: this.tex.glow, color: 0xffd9a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    m.lampHead = new THREE.MeshBasicMaterial({ color: 0xfff2c8 });
    m.lampHead.userData.base = new THREE.Color(0xfff2c8);
    m.brakePool = new THREE.MeshBasicMaterial({
      map: this.tex.glow, color: 0xff2519, transparent: true, opacity: 0.3,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    m.beam = new THREE.MeshBasicMaterial({
      map: this.tex.beam, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    m.red = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
    m.yellow = new THREE.MeshBasicMaterial({ color: 0xffc928 });
    m.green = new THREE.MeshBasicMaterial({ color: 0x2aff6a });
    m.marker = (color, opacity = 0.35) => new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    });
  }

  /** Car paint: standard PBR, upgraded to clear-coated physical material on High. */
  makeBodyMaterial(physical = false) {
    const o = { vertexColors: true, roughness: 0.27, metalness: 0.39, envMapIntensity: 1.54 };
    const paint = physical
      ? new THREE.MeshPhysicalMaterial({ ...o, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.065 })
      : new THREE.MeshStandardMaterial(o);
    paint.userData.carPaint = true;
    return paint;
  }

  _geometry() {
    this.geo.unitBox = new THREE.BoxGeometry(1, 1, 1);
    this.geo.markerCyl = new THREE.CylinderGeometry(1, 1, 1, 20, 1, true);
    this.geo.sphere = new THREE.SphereGeometry(1, 10, 8);
    this.geo.plane = new THREE.PlaneGeometry(1, 1);
    this.geo.plane.rotateX(-Math.PI / 2);
    this.geo.quad = new THREE.PlaneGeometry(1, 1);

    // Volumetric forward headlight cones (single + twin merged, tip at origin -> +z slightly pitched down)
    const mkCone = (r0, r1, len, dx = 0) => {
      const g = new THREE.CylinderGeometry(r0, r1, len, 10, 1, true);
      g.translate(0, -len * 0.5, 0);
      g.rotateX(-Math.PI / 2 + 0.11);
      if (dx) g.translate(dx, 0, 0);
      return g;
    };
    this.geo.bikeCone = mkCone(0.09, 0.78, 5.8, 0);
    // Merge left & right headlight cones into 1 draw call per car
    const cL = mkCone(0.11, 0.88, 6.2, -0.60);
    const cR = mkCone(0.11, 0.88, 6.2, 0.60);
    const pL = cL.attributes.position.array, pR = cR.attributes.position.array;
    const nL = cL.attributes.normal.array, nR = cR.attributes.normal.array;
    const uL = cL.attributes.uv.array, uR = cR.attributes.uv.array;
    const iL = cL.index.array, iR = cR.index.array;
    const vCount = pL.length / 3;
    const pos = new Float32Array(pL.length + pR.length);
    pos.set(pL, 0); pos.set(pR, pL.length);
    const nrm = new Float32Array(nL.length + nR.length);
    nrm.set(nL, 0); nrm.set(nR, nL.length);
    const uv = new Float32Array(uL.length + uR.length);
    uv.set(uL, 0); uv.set(uR, uL.length);
    const idx = new Uint16Array(iL.length + iR.length);
    idx.set(iL, 0);
    for (let k = 0; k < iR.length; k++) idx[iL.length + k] = iR[k] + vCount;
    const hc = new THREE.BufferGeometry();
    hc.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    hc.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    hc.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    hc.setIndex(new THREE.BufferAttribute(idx, 1));
    cL.dispose(); cR.dispose();
    this.geo.headCone = hc;
  }

  dispose() {
    for (const t of Object.values(this.tex)) t.dispose();
    for (const m of Object.values(this.mat)) if (m.dispose) m.dispose();
    for (const g of Object.values(this.geo)) g.dispose();
  }
}
