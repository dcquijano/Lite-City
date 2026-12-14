import { BOUNDS, CURB_H, RING_INSET, SHORE_Z } from './CityLayout.js';
import { signAtlasUV } from '../core/Assets.js';

/**
 * Decorates procedural buildings (modular base, middle, cornice, balconies,
 * AC units, rooftop props, storefronts & awnings) and special landmarks / beach.
 */

const slotPaint = (P, s, w = 2.8, d = 5.4, y = 0.098) => {
  const c = 0xe8e8e8, t = 0.14;
  const hx = w / 2, hz = d / 2;
  P.flat(s.x - hx, s.z - hz, s.x - hx + t, s.z + hz, y, c);
  P.flat(s.x + hx - t, s.z - hz, s.x + hx, s.z + hz, y, c);
  P.flat(s.x - hx, s.z - hz, s.x + hx, s.z - hz + t, y, c);
};

const sign = (ctx, text, x, y, z, w, h, yaw, bg, fg, accent) => ctx.signs.push({ text, x, y, z, w, h, yaw, bg, fg, accent });

/** Emit a front-facing quad on the shared signAtlas builder. */
export function addAtlasQuad(S, cx, cy, cz, w, h, yaw, signIdx) {
  if (!S) return;
  const [u0, v0, u1, v1] = signAtlasUV(signIdx);
  const hw = w / 2, hh = h / 2;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const pt = (lx, ly) => [cx + lx * c, cy + ly, cz - lx * s];
  S.quadUV(pt(-hw, -hh), pt(hw, -hh), pt(hw, hh), pt(-hw, hh), u0, v0, u1, v1, 0xffffff);
}

const door = (D, x, z, w, h, side, color = 0x20262e, y0 = CURB_H) => {
  D.box(x, y0, z + 0.08 * side, w + 0.24, h + 0.14, 0.14, 0x454a52, { noBottom: true });
  D.box(x, y0, z + 0.12 * side, w, h, 0.12, color, { noBottom: true });
};

/** Add raised parapet walls + projecting cornice to a flat roof. */
function addParapet(D, b, corniceCol = 0x8b8e94) {
  const top = b.y0 + b.h;
  const t = 0.36, ph = 0.58;
  // Projecting cornice lip
  D.box(b.x, top - 0.18, b.z, b.w + 0.48, 0.24, b.d + 0.48, corniceCol);
  // 4 perimeter parapet walls (hollow roof well)
  D.box(b.x, top, b.z + b.d / 2 - t / 2, b.w + 0.08, ph, t, corniceCol, { noBottom: true });
  D.box(b.x, top, b.z - b.d / 2 + t / 2, b.w + 0.08, ph, t, corniceCol, { noBottom: true });
  D.box(b.x + b.w / 2 - t / 2, top, b.z, t, ph, b.d - t * 2, corniceCol, { noBottom: true });
  D.box(b.x - b.w / 2 + t / 2, top, b.z, t, ph, b.d - t * 2, corniceCol, { noBottom: true });
}

/** Add a rooftop wooden water tower on steel stilts. */
function addWaterTower(D, x, y, z) {
  for (const [dx, dz] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) {
    D.box(x + dx, y, z + dz, 0.14, 2.2, 0.14, 0x3b4048);
  }
  D.box(x, y + 2.15, z, 2.1, 0.14, 2.1, 0x454a52);
  D.cyl(x, y + 2.25, z, 1.05, 1.05, 2.3, 10, 0x826243);
  D.cyl(x, y + 4.55, z, 1.2, 0.05, 0.95, 10, 0x4a4d52);
}

/** Add an HVAC chiller + louver box on roof. */
function addHvac(D, x, y, z, w, d) {
  D.box(x, y, z, w, 1.35, d, 0x878c94);
  D.box(x, y + 1.35, z, w * 0.88, 0.12, d * 0.88, 0x5c6068);
  D.box(x, y + 0.35, z + d / 2 + 0.04, w * 0.65, 0.72, 0.06, 0x30343a);
  D.cyl(x + w * 0.3, y + 1.35, z, 0.22, 0.22, 0.55, 6, 0x6c7078);
}

export function decorateBuilding(ctx, b) {
  const { D, S, N } = ctx;
  const top = b.h + b.y0;
  const baseY = b.y0 === 0 ? CURB_H : b.y0;
  const fz = b.z + b.d / 2;
  const bz = b.z - b.d / 2;
  const seed = b.uo || 1;

  // Grounded stone/concrete base plinth on every ground-level building
  if (b.y0 === 0 && b.kind !== 'house') {
    const plinthCol = b.district === 'industrial' ? 0x5e5c58 : b.district === 'harbor' ? 0x9c988e : 0x6b7078;
    D.box(b.x, CURB_H, b.z, b.w + 0.32, 0.65, b.d + 0.32, plinthCol, { noTop: false });
  }

  switch (b.kind) {
    case 'apt': case 'mid': case 'podium': case 'tower': {
      const trimCol = b.district === 'harbor' ? 0xd2ccc0 : b.district === 'industrial' ? 0x6c6e73 : 0x8d939c;
      addParapet(D, b, trimCol);

      // Horizontal belt courses every 2 floors on mid-rises & towers
      if (b.h >= 9.6) {
        const step = b.kind === 'tower' ? 9.6 : 6.4;
        for (let fy = b.y0 + step; fy < top - 1.5; fy += step) {
          D.box(b.x, fy - 0.1, b.z, b.w + 0.24, 0.2, b.d + 0.24, trimCol, { noTop: true });
        }
      }

      // Ground-floor storefront with recessed display glass, awning & shared atlas sign
      if (b.y0 === 0 && b.storefront && b.w >= 11) {
        const sw = Math.min(b.w - 3, 14);
        // Dark storefront fascia + recessed glass bays
        D.box(b.x, baseY, fz + 0.06, sw + 0.6, 3.05, 0.16, 0x30363e, { noBottom: true });
        D.box(b.x - sw * 0.28, baseY + 0.42, fz + 0.11, sw * 0.34, 2.15, 0.12, 0x1b2c3d);
        D.box(b.x + sw * 0.28, baseY + 0.42, fz + 0.11, sw * 0.34, 2.15, 0.12, 0x1b2c3d);
        door(D, b.x, fz, 2.0, 2.45, 1, 0x203042, baseY);
        // Sloped fabric awning over shopfront
        D.taper(b.x, baseY + 2.65, fz + 0.72, sw + 0.4, 1.35, sw + 0.4, 0.25, 0.55, b.awningColor, -0.55);
        // Original shop sign panel (shared Sign Atlas => 1 draw call citywide!)
        const signW = Math.min(sw * 0.68, 6.2), signH = 1.15;
        D.box(b.x, baseY + 3.25, fz + 0.14, signW + 0.22, signH + 0.18, 0.2, 0x242830);
        addAtlasQuad(S, b.x, baseY + 3.25 + signH / 2 + 0.09, fz + 0.26, signW, signH, 0, b.signIdx);
        // Emissive neon storefront tube accents + vertical street marquee (visible from every avenue direction)
        if (N && (['downtown', 'harbor', 'heights', 'solara'].includes(b.district))) {
          const neonCols = [0x38e4ff, 0xff54a8, 0xffca48, 0x4cff9e, 0xff7040];
          const nc = neonCols[b.signIdx % neonCols.length];
          const nc2 = neonCols[(b.signIdx + 2) % neonCols.length];
          N.box(b.x, baseY + 3.16, fz + 0.30, signW + 0.3, 0.13, 0.08, nc);
          N.box(b.x, baseY + 3.25 + signH + 0.20, fz + 0.30, signW + 0.3, 0.13, 0.08, nc);
          // Side & north street-facing cornice neon accents so avenues glow from every angle
          N.box(b.x, baseY + 3.35, bz - 0.16, Math.min(b.w * 0.55, 7.5), 0.14, 0.09, nc2);
          N.box(b.x - b.w / 2 - 0.16, baseY + 3.35, b.z, 0.09, 0.14, Math.min(b.d * 0.45, 7.0), nc);
          if (b.h >= 6.4) {
            // Projecting vertical neon blade signs on both side-street faces
            for (const sgn of [-1, 1]) {
              const bx = b.x + sgn * (b.w / 2 + 0.24);
              D.box(bx, baseY + 3.5, b.z, 0.26, 3.8, 0.68, 0x20242c);
              N.box(bx + 0.15, baseY + 3.6, b.z, 0.08, 3.5, 0.14, sgn > 0 ? nc : nc2);
              N.box(bx - 0.15, baseY + 3.6, b.z, 0.08, 3.5, 0.14, sgn > 0 ? nc : nc2);
              N.box(bx, baseY + 3.6, b.z + 0.36, 0.14, 3.5, 0.08, sgn > 0 ? nc : nc2);
              N.box(bx, baseY + 3.6, b.z - 0.36, 0.14, 3.5, 0.08, sgn > 0 ? nc : nc2);
            }
          }
        }
      } else if (b.y0 === 0 && b.kind !== 'tower') {
        door(D, b.x, fz, 2.4, 2.55, 1, 0x222d38, baseY);
        D.box(b.x, baseY + 2.65, fz + 0.65, 3.6, 0.2, 1.3, 0x4b515a); // entry canopy
      }

      // Balconies with steel railings on apartments & harbor condos
      if (b.balconies && b.h >= 6.4) {
        const floors = Math.floor(b.h / 3.2);
        const cols = b.w >= 16 ? [-b.w * 0.27, b.w * 0.27] : [0];
        for (let f = 1; f < floors; f++) {
          if (floors > 4 && f % 2 === 0) continue;
          const by = b.y0 + f * 3.2;
          for (const dx of cols) {
            const bw = 3.2, bd = 1.05;
            const zc = fz + bd / 2;
            D.box(b.x + dx, by, zc, bw, 0.16, bd, 0xb8b8b2);
            // Front + side railings
            D.box(b.x + dx, by + 0.9, fz + bd - 0.04, bw, 0.07, 0.07, 0x2f343c);
            D.box(b.x + dx - bw / 2 + 0.04, by + 0.9, zc, 0.07, 0.07, bd, 0x2f343c);
            D.box(b.x + dx + bw / 2 - 0.04, by + 0.9, zc, 0.07, 0.07, bd, 0x2f343c);
            for (const px of [-bw / 2 + 0.05, 0, bw / 2 - 0.05]) {
              D.box(b.x + dx + px, by + 0.16, fz + bd - 0.04, 0.06, 0.78, 0.06, 0x2f343c);
            }
          }
        }
      }

      // Wall-mounted AC units on side walls
      if (b.kind !== 'tower' && b.h >= 6.4) {
        const floors = Math.min(4, Math.floor(b.h / 3.2));
        for (let f = 1; f < floors; f++) {
          if (((Math.floor(seed * 13) + f) % 2) === 0) continue;
          const side = ((Math.floor(seed * 7) + f) % 2) === 0 ? 1 : -1;
          const ay = b.y0 + f * 3.2 + 0.35;
          const az = b.z + (((seed * 5 + f * 0.37) % 1) - 0.5) * (b.d - 4);
          D.box(b.x + side * (b.w / 2 + 0.25), ay, az, 0.48, 0.58, 0.85, 0xc9cbd0);
          D.box(b.x + side * (b.w / 2 + 0.5), ay + 0.08, az, 0.04, 0.4, 0.62, 0x353940);
        }
      }

      // Rooftop mechanical props
      const hvacN = b.kind === 'tower' ? 2 : 1;
      for (let k = 0; k < hvacN; k++) {
        const rx = b.x + (((seed * 7 + k * 0.43) % 1) - 0.5) * b.w * 0.45;
        const rz = b.z + (((seed * 3 + k * 0.61) % 1) - 0.5) * b.d * 0.45;
        addHvac(D, rx, top, rz, Math.min(3.2, b.w * 0.26), Math.min(2.8, b.d * 0.26));
      }
      if (b.waterTower && b.w >= 13 && b.d >= 12) {
        addWaterTower(D, b.x - b.w * 0.24, top, b.z - b.d * 0.22);
      }
      if (b.kind === 'tower') {
        // Stepped mechanical penthouse + spire + red aviation warning beacon
        const pw = b.w * 0.52, pd = b.d * 0.52;
        D.box(b.x, top, b.z, pw, 3.2, pd, 0x5c636e);
        D.box(b.x, top + 3.2, b.z, pw + 0.4, 0.22, pd + 0.4, 0x858d99);
        const spireH = 8 + (seed % 5);
        D.cyl(b.x, top + 3.4, b.z, 0.24, 0.08, spireH, 6, 0xb8bec6);
        D.box(b.x, top + 3.4 + spireH, b.z, 0.42, 0.42, 0.42, 0xff2b2b);
      } else if (b.kind === 'mid' || b.kind === 'apt') {
        // Stairwell access penthouse
        D.box(b.x + b.w * 0.22, top, b.z - b.d * 0.18, 3.4, 2.3, 3.0, 0x7a7f87);
        D.box(b.x + b.w * 0.22, top + 2.3, b.z - b.d * 0.18, 3.7, 0.16, 3.3, 0x555961);
      }
      break;
    }

    case 'warehouse': {
      addParapet(D, b, 0x565a60);
      // Corrugated steel trim stripe + wide roll-up freight doors
      D.box(b.x, top - 1.1, b.z, b.w + 0.16, 0.45, b.d + 0.16, b.awningColor, { noTop: true });
      const nBays = b.w >= 18 ? 2 : 1;
      for (let k = 0; k < nBays; k++) {
        const bx = nBays === 2 ? b.x + (k === 0 ? -b.w * 0.22 : b.w * 0.22) : b.x;
        D.box(bx, baseY, fz + 0.08, 4.4, 3.8, 0.18, 0x454b54, { noBottom: true });
        D.box(bx, baseY + 3.8, fz + 0.18, 4.8, 0.24, 0.34, 0xd49a24);
        // Yellow concrete crash bollards flanking loading dock
        D.cyl(bx - 2.45, baseY, fz + 0.55, 0.14, 0.14, 1.0, 6, 0xe0a81e);
        D.cyl(bx + 2.45, baseY, fz + 0.55, 0.14, 0.14, 1.0, 6, 0xe0a81e);
      }
      // Rooftop industrial skylight monitor & exhaust vents
      D.box(b.x, top, b.z, b.w * 0.65, 1.1, 2.4, 0x626870);
      D.box(b.x, top + 0.25, b.z + 1.22, b.w * 0.6, 0.6, 0.06, 0x2c4257);
      for (const dx of [-b.w * 0.28, b.w * 0.28]) {
        D.cyl(b.x + dx, top, b.z - b.d * 0.25, 0.42, 0.32, 1.2, 7, 0x9aa0a8);
      }
      if (b.waterTower) addWaterTower(D, b.x - b.w * 0.3, top, b.z + b.d * 0.22);
      break;
    }

    case 'house': {
      // Foundation plinth + porch deck with overhanging canopy + brick chimney
      D.box(b.x, CURB_H, b.z, b.w + 0.26, 0.42, b.d + 0.26, 0x7c7870);
      const px = b.x + b.w * 0.18;
      door(D, px, fz, 1.15, 2.15, 1, 0x5c3926, CURB_H + 0.18);
      // Porch platform, steps, posts & awning roof
      D.box(px, CURB_H, fz + 0.95, 3.6, 0.22, 1.9, 0x9c988f);
      D.box(px, CURB_H + 2.45, fz + 0.95, 3.8, 0.18, 2.0, b.roof);
      D.box(px - 1.65, CURB_H + 0.22, fz + 1.78, 0.14, 2.25, 0.14, 0xebe8e0);
      D.box(px + 1.65, CURB_H + 0.22, fz + 1.78, 0.14, 2.25, 0.14, 0xebe8e0);
      // Brick chimney on roof slope
      D.box(b.x - b.w * 0.26, top + 0.5, bz + b.d * 0.28, 0.95, 2.6, 0.95, 0x8c4738);
      D.box(b.x - b.w * 0.26, top + 3.1, bz + b.d * 0.28, 1.1, 0.14, 1.1, 0x5d5f64);
      break;
    }

    default:
  }
}

export function decorateSpecials(ctx, layout) {
  const { D, P, A, G, F, N } = ctx;
  const S = layout.specials;

  // ---- garage ------------------------------------------------------------
  if (S.garage) {
    const g = S.garage, b = g.building, L = g.lot;
    A.flat(L.x0, L.z0 + 19, L.x1, L.z1, 0.085, 0xd2d2d6);
    for (const s of g.slots) slotPaint(ctx.P, s);
    const fz = b.z + b.d / 2;
    for (const dx of [-8, 0, 8]) {
      D.box(b.x + dx, 0.085, fz + 0.08, 6, 4.6, 0.2, 0x3a424c, { noBottom: true });
      D.box(b.x + dx, 4.65, fz + 0.1, 6.4, 0.3, 0.3, 0xf2b200);
    }
    D.box(b.x, b.h, b.z, b.w + 0.6, 0.6, b.d + 0.6, 0xf2b200);
    sign(ctx, 'GARAGE', b.x, b.h - 1.1, fz + 0.3, 11, 2.7, 0, '#111111', '#ffcc00', '#ffcc00');
    for (const dx of [-20, 20]) D.cyl(b.x + dx, 0.085, fz + 3, 0.45, 0.45, 1, 8, 0xc0392b);
  }

  // ---- police ------------------------------------------------------------
  if (S.police) {
    const p = S.police, b = p.building, L = p.lot;
    A.flat(L.x0, L.z0 + 24, L.x1, L.z1, 0.085, 0xd6d6dc);
    for (const s of p.slots) slotPaint(P, s);
    const fz = b.z + b.d / 2;
    D.box(b.x, 3.3, fz + 2, 12, 0.4, 4, 0x234a9a);
    D.box(b.x - 5.5, 0.085, fz + 3.6, 0.5, 3.3, 0.5, 0xdddddd);
    D.box(b.x + 5.5, 0.085, fz + 3.6, 0.5, 3.3, 0.5, 0xdddddd);
    door(D, b.x, fz, 3.4, 2.8, 1, 0x1c2a40, CURB_H);
    D.box(b.x, b.h, b.z, b.w + 0.4, 0.8, b.d + 0.4, 0x234a9a);
    D.box(b.x - 2, b.h + 0.8, b.z, 1.8, 0.5, 0.8, 0xe02020);
    D.box(b.x + 2, b.h + 0.8, b.z, 1.8, 0.5, 0.8, 0x2050ff);
    sign(ctx, 'POLICE', b.x, 5.2, fz + 0.3, 9, 2.2, 0, '#0b1d44', '#ffffff', '#4a7bff');
    D.box(b.x, 6.2, b.z, b.w + 0.1, 0.6, b.d + 0.1, 0x234a9a, { noTop: true });
  }

  // ---- hospital ----------------------------------------------------------
  if (S.hospital) {
    const h = S.hospital, b = h.building, w2 = h.wing;
    const fz = b.z + b.d / 2;
    D.box(b.x, 3.6, fz + 2.5, 11, 0.4, 5, 0xe84a4a);
    D.box(b.x - 5, 0.085, fz + 4.6, 0.5, 3.6, 0.5, 0xffffff);
    D.box(b.x + 5, 0.085, fz + 4.6, 0.5, 3.6, 0.5, 0xffffff);
    door(D, b.x, fz, 4, 2.9, 1, 0x7fb4c9, CURB_H);
    D.box(b.x, b.h, b.z, b.w + 0.5, 0.5, b.d + 0.5, 0xd24a4a);
    sign(ctx, '+ HOSPITAL', b.x, 8.5, fz + 0.3, 12, 2.8, 0, '#ffffff', '#d11f1f', '#d11f1f');
    if (N) {
      // Glowing red hospital beacon cross on upper facade
      N.box(b.x, 14.2, fz + 0.15, 0.65, 3.0, 0.12, 0xff2828);
      N.box(b.x, 15.38, fz + 0.15, 3.0, 0.65, 0.12, 0xff2828);
    }
    h.helipad = { x: w2.x, z: w2.z, y: w2.h };
    D.box(w2.x, w2.h, w2.z, 9, 0.12, 9, 0x3b3f46);
    D.box(w2.x - 2, w2.h + 0.12, w2.z, 1, 0.05, 5, 0xffffff);
    D.box(w2.x + 2, w2.h + 0.12, w2.z, 1, 0.05, 5, 0xffffff);
    D.box(w2.x, w2.h + 0.12, w2.z, 4, 0.05, 1, 0xffffff);
    A.flat(S.hospital.block.lot.x0, S.hospital.block.lot.z0 + 28, S.hospital.block.lot.x1 - 16, S.hospital.block.lot.z1, 0.085, 0xd2d2d6);
  }

  // ---- gas station -------------------------------------------------------
  if (S.gas) {
    const g = S.gas, c = g.canopy, s = g.shop, L = g.lot;
    A.flat(L.x0, L.z0, L.x1, L.z1, 0.085, 0xc8c8cc);
    A.flat(L.x0 + 4, L.z0 + 17, L.x1 - 4, L.z1 - 3, 0.09, 0xe0e0e4);
    D.box(c.x, c.h, c.z, c.w, 0.6, c.d, 0xe8e8e8);
    D.box(c.x, c.h + 0.1, c.z - c.d / 2, c.w, 0.6, 0.3, 0xd33030);
    D.box(c.x, c.h + 0.1, c.z + c.d / 2, c.w, 0.6, 0.3, 0xd33030);
    if (N) {
      N.box(c.x, c.h + 0.05, c.z + c.d / 2 + 0.18, c.w - 0.6, 0.12, 0.08, 0xff4538);
      N.box(c.x, c.h + 0.05, c.z - c.d / 2 - 0.18, c.w - 0.6, 0.12, 0.08, 0xff4538);
    }
    for (const [dx, dz] of [[-8, -4], [8, -4], [-8, 4], [8, 4]]) {
      D.box(c.x + dx, 0.085, c.z + dz, 0.5, c.h, 0.5, 0xcfcfcf);
      ctx.col(c.x + dx, c.h / 2, c.z + dz, 0.3, c.h / 2, 0.3);
    }
    for (const dx of [-4, 4]) {
      for (const dz of [-2, 2]) {
        D.box(c.x + dx, 0.085, c.z + dz, 0.72, 1.5, 0.52, 0xe0e0e0);
        D.box(c.x + dx, 1.2, c.z + dz, 0.74, 0.4, 0.54, 0x2a3a50);
        D.box(c.x + dx, 1.5, c.z + dz, 0.74, 0.12, 0.54, 0xd33030);
        ctx.col(c.x + dx, 0.8, c.z + dz, 0.4, 0.8, 0.3);
      }
    }
    D.box(L.x1 - 3, 0.085, L.z1 - 6, 0.4, 7, 0.4, 0x666a72);
    sign(ctx, 'GAS  1.89', L.x1 - 3, 7, L.z1 - 5.7, 3.4, 1.9, 0, '#d33030', '#ffffff', '#ffffff');
    door(D, s.x, s.z + s.d / 2, 3, 2.5, 1, 0x7fb4c9, 0.085);
    D.box(s.x, 3.2, s.z + s.d / 2 + 0.8, s.w, 0.3, 1.6, 0xd33030);
    sign(ctx, 'MARKET', s.x, 4.4, s.z + s.d / 2 + 0.2, 7, 1.4, 0, '#fff4d6', '#c42b2b', null);
  }

  // ---- clothes + ammo shops ---------------------------------------------
  for (const key of ['clothes', 'ammo']) {
    const sp = S[key];
    if (!sp) continue;
    const b = sp.building, fz = b.z + b.d / 2;
    const col = key === 'clothes' ? 0xd9488f : 0x6b7f3a;
    D.taper(b.x, 3.15, fz + 1.1, b.w - 2, 2.1, b.w - 2, 0.3, 0.55, col, -0.9);
    D.box(b.x - 6, CURB_H, fz + 0.08, 7, 2.8, 0.18, 0x24364a, { noBottom: true });
    D.box(b.x + 6, CURB_H, fz + 0.08, 7, 2.8, 0.18, 0x24364a, { noBottom: true });
    door(D, b.x, fz, 2.4, 2.6, 1, 0x1e2a36, CURB_H);
    D.box(b.x, b.h, b.z, b.w + 0.4, 0.5, b.d + 0.4, col);
    sign(ctx, key === 'clothes' ? 'URBAN THREADS' : 'GUN & AMMO', b.x, 5.1, fz + 0.3, 12, 2.2,
      0, key === 'clothes' ? '#3a0f27' : '#1f2a12', '#ffffff', key === 'clothes' ? '#ff5fb0' : '#a9d34a');
    if (N) {
      const nc = key === 'clothes' ? 0xff4ea8 : 0xa6e038;
      N.box(b.x, 6.26, fz + 0.32, 12.2, 0.1, 0.08, nc);
      N.box(b.x, 3.92, fz + 0.32, 12.2, 0.1, 0.08, nc);
    }
  }

  // ---- parking lot -------------------------------------------------------
  if (S.parking) {
    const p = S.parking, L = p.lot;
    A.flat(L.x0, L.z0, L.x1, L.z1, 0.085, 0xd2d2d6);
    for (const s of p.slots) slotPaint(P, s);
    sign(ctx, 'P', L.x0 + 4, 4.5, L.z1 - 3, 3, 3, 0, '#1d4fa8', '#ffffff', null);
    D.box(L.x0 + 4, 0.085, L.z1 - 3.2, 0.3, 4.4, 0.3, 0x777b82);
  }

  // ---- park -------------------------------------------------------------
  if (S.park) {
    const p = S.park, L = p.lot;
    G.flat(L.x0, L.z0, L.x1, L.z1, CURB_H + 0.015, 0xffffff);
    const path = 0xd8cfb2;
    P.flat(L.x0, p.cz - 2, L.x1, p.cz + 2, CURB_H + 0.028, path);
    P.flat(p.cx - 2, L.z0, p.cx + 2, L.z1, CURB_H + 0.028, path);
    // Fountain
    D.cyl(p.cx, CURB_H, p.cz, 3.6, 3.6, 0.88, 14, 0xb9bdc4);
    D.cyl(p.cx, CURB_H + 0.85, p.cz, 3.1, 3.1, 0.05, 14, 0x3d8fc0);
    D.cyl(p.cx, CURB_H + 0.85, p.cz, 0.5, 0.35, 2.2, 8, 0xc9ccd2);
    D.cyl(p.cx, CURB_H + 2.85, p.cz, 1.4, 0.2, 0.5, 8, 0xc9ccd2);
    // Pond
    D.cyl(p.cx + 13, CURB_H + 0.02, p.cz - 11, 8.6, 8.6, 0.03, 16, 0x7a6a50);
    D.cyl(p.cx + 13, CURB_H + 0.05, p.cz - 11, 8, 8, 0.03, 16, 0x2f7ea8);
    for (const b of layout.benches) {
      D.box(b.x, CURB_H + 0.38, b.z, b.w, 0.1, b.d, 0x8a5a32);
      D.box(b.x + (b.w < b.d ? -0.35 : 0), CURB_H + 0.42, b.z + (b.w < b.d ? 0 : -0.35),
        b.w < b.d ? 0.09 : b.w, 0.62, b.w < b.d ? b.d : 0.09, 0x8a5a32);
      D.box(b.x, CURB_H, b.z, b.w * 0.85, 0.38, b.d * 0.85, 0x353940);
    }
    sign(ctx, 'CENTRAL PARK', p.cx, 3.1, L.z1 + 0.1, 8, 1.5, 0, '#1e5a2c', '#ffffff', '#8fe08a');
    D.box(p.cx - 4, CURB_H, L.z1 + 0.05, 0.3, 3, 0.3, 0x555a60);
    D.box(p.cx + 4, CURB_H, L.z1 + 0.05, 0.3, 3, 0.3, 0x555a60);
  }

  // ---- residential lawns --------------------------------------------------
  for (const b of layout.blocks) {
    if (b.type === 'res' && b.district === 'residential') {
      G.flat(b.lot.x0, b.lot.z0, b.lot.x1, b.lot.z1, CURB_H + 0.012, 0xffffff);
    } else if (b.type === 'res' && b.district === 'industrial') {
      A.flat(b.lot.x0, b.lot.z0, b.lot.x1, b.lot.z1, CURB_H + 0.01, 0x9b9b9f);
    }
  }
  void RING_INSET;
  void F;
}

/** Helper to construct a timber pier with pilings, rails, and mooring bollards. */
function buildPier(D, W, col, p, endRail = true) {
  const len = p.z1 - p.z0;
  const cz = (p.z0 + p.z1) / 2;
  W.box(p.x, 0, cz, p.w, p.y, len, 0x9a7a52, { noBottom: true });
  W.flat(p.x - p.w / 2, p.z0, p.x + p.w / 2, p.z1, p.y + 0.01, 0xffffff, 1 / 3);
  col(p.x, p.y / 2, cz, p.w / 2, p.y / 2 + 0.02, len / 2);
  for (let z = p.z0 + 4; z <= p.z1; z += 6) {
    for (const sx of [-1, 1]) {
      D.cyl(p.x + sx * (p.w / 2 - 0.25), -0.6, z, 0.22, 0.2, 1.7, 7, 0x4f3d2b);
      if (z > SHORE_Z && z % 12 < 6) {
        // Cast-iron mooring bollard on dock deck
        D.cyl(p.x + sx * (p.w / 2 - 0.55), p.y, z, 0.16, 0.2, 0.42, 7, 0x2c3038);
      }
    }
  }
  for (const sx of [-1, 1]) {
    D.box(p.x + sx * (p.w / 2), p.y + 0.78, cz, 0.14, 0.12, len, 0x6a5238);
    D.box(p.x + sx * (p.w / 2), p.y + 0.42, cz, 0.1, 0.09, len, 0x6a5238);
    col(p.x + sx * (p.w / 2), 0.6, cz, 0.1, 0.7, len / 2);
  }
  if (endRail) {
    D.box(p.x, p.y + 0.78, p.z1 - 1.5, p.w, 0.12, 0.14, 0x6a5238);
    col(p.x, 0.6, p.z1, p.w / 2, 0.7, 0.1);
  }
}

/** Waterfront: boardwalk, main pier, marina pier, lighthouse, lifeguard hut, umbrellas. */
export function decorateBeach(ctx, layout) {
  const { D, W } = ctx;
  const beach = layout.beach;
  W.flat(BOUNDS.west, 217, BOUNDS.east, 224, 0.1, 0xffffff, 1 / 3);
  W.box(0, 0.0, 220.5, 600, 0.1, 7, 0xd0b08a, { noTop: true, noBottom: true });

  // Main boardwalk pier + East marina pier
  buildPier(D, W, ctx.col, beach.pier, true);
  if (beach.marinaPier) buildPier(D, W, ctx.col, beach.marinaPier, false);

  // Coastal Harbor Lighthouse on east stone breakwater jetty
  if (beach.lighthouse) {
    const lh = beach.lighthouse;
    D.box(lh.x, -0.3, (SHORE_Z + lh.z) / 2, 8.5, 0.9, lh.z - SHORE_Z + 8, 0x6f7276);
    D.cyl(lh.x, 0.6, lh.z, 2.6, 2.0, 4.5, 10, 0xebeae4);
    D.cyl(lh.x, 5.1, lh.z, 2.0, 1.65, 3.6, 10, 0xc9342c);
    D.cyl(lh.x, 8.7, lh.z, 1.65, 1.35, 3.6, 10, 0xebeae4);
    D.cyl(lh.x, 12.3, lh.z, 1.85, 1.85, 0.35, 10, 0x30363e); // gallery deck
    D.cyl(lh.x, 12.65, lh.z, 1.15, 1.15, 1.8, 10, 0xfff0b0); // lantern room
    D.cyl(lh.x, 14.45, lh.z, 1.4, 0.05, 1.3, 10, 0xc9342c); // lantern cap
    ctx.col(lh.x, 6, lh.z, 2.7, 6, 2.7);
  }

  // Lifeguard hut (elevated deck + stairs + striped roof)
  const h = beach.hut;
  D.box(h.x, 0, h.z, h.w + 0.6, 0.7, h.d + 0.6, 0x7a5c3e);
  D.box(h.x, 0.7, h.z, h.w, 2.7, h.d, 0xf2f2f2);
  D.box(h.x, 3.4, h.z, h.w + 0.9, 0.38, h.d + 0.9, 0xe03030);
  D.box(h.x, 0.7, h.z + h.d / 2 + 0.06, 1.2, 2.1, 0.15, 0x2a3a50);
  D.box(h.x, 0.1, h.z + h.d / 2 + 1.1, 1.6, 0.6, 1.1, 0x8a6a46);

  // Beach umbrellas + loungers
  for (const u of beach.umbrellas) {
    D.cyl(u.x, 0, u.z, 0.07, 0.07, 2.4, 5, 0xdddddd);
    D.cyl(u.x, 2.15, u.z, 1.75, 0.1, 0.62, 8, u.color);
    D.box(u.x + 2.05, 0.02, u.z + 0.35, 1.85, 0.22, 0.78, 0xf4f0e8);
    D.box(u.x + 2.7, 0.22, u.z + 0.35, 0.55, 0.25, 0.74, u.color);
  }
}
