import { GeoBuilder } from '../utils/GeoBuilder.js';

const rubber = 0x151922, steel = 0x465261, white = 0xe6eff4, olive = 0x414d32, sand = 0x929563;

// Flat stencil runs face outward on both flanks and across the rear doors.
// They use the body material, so they work in the software renderer too.
function stencil(b, side, scale, z, y) {
  const letters = [
    '111 1   1 111 111',
    '1   1   1 1 1  1 ',
    '111 1 1 1 111  1 ',
    '  1 1 1 1 1 1  1 ',
    '111  1 1  1 1  1 ',
  ];
  const point = (u, v) => {
    const x = (u - letters[0].length / 2) * scale;
    return side ? [side * 1.101, y + v * scale, z - side * x] : [-x, y + v * scale, z];
  };
  for (const [row, line] of letters.entries()) {
    for (const run of line.matchAll(/1+/g)) {
      const a = run.index, c = a + run[0].length, h = 4 - row;
      b.quad(point(a, h), point(c, h), point(c, h + 1), point(a, h + 1), white);
    }
  }
}

export function swatTruck(b, glass, paint, head, tail, rev, left, right) {
  // Recessed wheel wells under a high hood and a split, raked windscreen.
  b.box(0, 0.39, -0.01, 1.63, 0.63, 5.16, rubber, { bottom: true });
  b.box(0, 0.51, 0.08, 2.16, 0.57, 2.24, paint);
  b.box(0, 0.99, -0.04, 2.18, 0.36, 5.12, paint);
  b.taper(0, 1.35, 1.87, 2.16, 1.28, 1.82, 1.16, 0.145, paint, -0.06);
  b.box(0, 1.35, -0.62, 2.18, 0.72, 3.94, paint);
  b.taper(0, 2.07, -0.62, 2.18, 3.94, 1.87, 3.8, 0.21, paint, -0.07);
  b.taper(0, 1.48, 1.345, 2.12, 0.46, 1.96, 0.2, 0.59, paint, -0.095);
  b.box(0, 1.08, 2.537, 1.18, 0.3, 0.06, rubber);
  for (let i = 0; i < 4; i++) b.box(0, 1.1 + i * 0.076, 2.57, 1.14, 0.025, 0.025, steel);
  b.box(0, 0.52, 2.59, 2.25, 0.28, 0.28, rubber);
  b.box(0, 0.8, 2.47, 2.16, 0.23, 0.26, paint);
  b.box(0, 1.32, 2.672, 1.22, 0.08, 0.09, steel);
  b.box(0, 0.92, 2.672, 1.22, 0.08, 0.09, steel);
  b.box(0, 0.48, -2.59, 2.28, 0.24, 0.27, rubber);
  b.box(0, 0.72, -2.43, 2.16, 0.27, 0.35, paint);
  for (const s of [-1, 1]) {
    glass.taper(s * 0.47, 1.565, 1.547, 0.82, 0.021, 0.8, 0.021, 0.433, white, -0.165);
    b.box(s * 0.55, 0.7, 2.677, 0.105, 0.7, 0.1, rubber);
    b.box(s * 0.84, 1, 2.537, 0.46, 0.26, 0.055, rubber);
    head.box(s * 0.811, 1.045, 2.57, 0.328, 0.146, 0.028, white);
    const signal = s > 0 ? left : right;
    signal.box(s * 1.03, 1.045, 2.564, 0.064, 0.144, 0.041, white);
    b.box(s * 1.086, 0.435, 0.08, 0.23, 0.085, 2.15, steel);
    for (const z of [-1.62, 1.78]) {
      b.taper(s * 1.06, 0.95, z, 0.224, 1.257, 0.18, 1, 0.14, rubber);
    }
    // Driver door, mirrors, window frames and blue-white reflective stripe.
    b.box(s * 1.095, 0.62, 0.623, 0.025, 1.424, 1.236, steel);
    b.box(s * 1.11, 0.65, 0.623, 0.018, 1.37, 1.19, paint);
    b.box(s * 1.13, 1.344, 0.215, 0.042, 0.062, 0.23, rubber);
    b.box(s * 1.168, 1.64, 1.23, 0.23, 0.055, 0.07, steel);
    b.box(s * 1.28, 1.61, 1.23, 0.15, 0.274, 0.12, rubber);
    for (const [z, w, h] of [[0.64, 1.037, 0.404], [-0.445, 0.53, 0.236], [-1.216, 0.53, 0.236], [-1.987, 0.53, 0.236]]) {
      b.box(s * 1.12, 1.813 - h / 2 - 0.037, z, 0.044, h + 0.074, w + 0.081, rubber);
      glass.box(s * 1.148, 1.813 - h / 2, z, 0.015, h, w, white);
    }
    b.box(s * 1.12, 1.103, -0.64, 0.04, 0.086, 3.856, 0x347cb8);
    b.box(s * 1.12, 1.192, -0.64, 0.04, 0.027, 3.856, white);
    stencil(b, s, 0.067, -1.253, 1.255);
    // Split armored rear doors with protected lamps and grab handles.
    b.box(s * 0.423, 0.77, -2.602, 0.81, 1.343, 0.055, steel);
    b.box(s * 0.423, 0.8, -2.636, 0.75, 1.282, 0.03, paint);
    glass.box(s * 0.423, 1.65, -2.658, 0.53, 0.288, 0.03, white);
    b.box(s * 0.115, 0.964, -2.677, 0.049, 0.218, 0.042, rubber);
    b.box(s * 0.952, 0.75, -2.62, 0.212, 0.614, 0.06, rubber);
    tail.box(s * 0.952, 0.926, -2.66, 0.157, 0.245, 0.024, white);
    rev.box(s * 0.952, 0.8, -2.66, 0.157, 0.102, 0.024, white);
    signal.box(s * 0.952, 1.195, -2.66, 0.157, 0.102, 0.024, white);
    b.box(s * 0.821, 2.28, -0.934, 0.065, 0.104, 2.73, rubber);
    b.box(s * 0.32, 2.42, 0.72, 0.434, 0.128, 0.268, s > 0 ? 0x801b28 : 0x1c3d86);
  }
  stencil(b, 0, 0.066, -2.658, 1.235);
  b.cyl(0, 2.28, -0.58, 0.504, 0.48, 0.08, 12, rubber);
  b.cyl(0, 2.36, -0.58, 0.408, 0.408, 0.036, 12, steel);
  b.box(0, 2.28, 0.72, 1.27, 0.14, 0.35, rubber);
  b.box(0, 2.42, 0.72, 0.2, 0.115, 0.267, white);
}

// The running gear stays aligned with the hull. Only the road wheels rotate.
export function trackWheel(b, w) {
  b.cylX(0, 0, 0, w.r, w.w, 16, 0x30352f);
  b.cylX(0, 0, 0, w.r * 0.81, w.w + 0.027, 16, olive);
  b.cylX(0, 0, 0, w.r * 0.37, w.w + 0.056, 10, sand);
  for (const s of [-1, 1]) {
    const x = s * (w.w / 2 + 0.016);
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      const p = (r, d) => [x, r * Math.cos(a + d * s), r * Math.sin(a + d * s)];
      b.quad(p(0.15, -0.17), p(0.24, -0.15), p(0.24, 0.15), p(0.15, 0.17), rubber);
    }
  }
}

function belts(w) {
  const b = new GeoBuilder();
  for (const x of [-w.x, w.x]) {
    b.box(x, 0.025, 0, 0.426, 0.87, 4.4, rubber, { bottom: true });
    for (const end of [-1, 1]) {
      b.cylX(x, 0.46, end * 2.2, 0.435, 0.457, 16, rubber);
      b.cylX(x, 0.457, end * 2.345, 0.121, 0.478, 12, steel);
      // Steel shoes continue around each rounded end of the belt.
      for (let i = 0; i < 8; i++) {
        const p = (side, t) => [x + side * 0.3, 0.46 + Math.cos(t) * 0.46, end * (2.2 + Math.sin(t) * 0.46)];
        const a = i * Math.PI / 8, c = a + 0.32;
        b.quad(p(-end, a), p(-end, c), p(end, c), p(end, a), steel);
        for (const s of [-1, 1]) {
          const outer = (t, r) => [x + s * 0.3, 0.46 + Math.cos(t) * r, end * (2.2 + Math.sin(t) * r)];
          const points = [outer(a, 0.376), outer(a, 0.46), outer(c, 0.46), outer(c, 0.376)];
          b.quad(...(s === end ? points : points.reverse()), 0x323938);
        }
      }
    }
    for (let i = -10; i <= 10; i++) b.box(x, 0, i * 0.21, 0.61, 0.084, 0.173, 0x323938);
  }
  return b.build();
}

function gun(t, y, reach) {
  // Barrel, thermal sleeve, painted identification band and muzzle.
  const profile = [
    [1.07, 0.172, olive], [1.65, 0.172, olive], [1.74, 0.122, steel],
    [2.95, 0.122, olive], [3.07, 0.122, white], [reach - 0.42, 0.122, olive],
    [reach - 0.36, 0.161, steel], [reach, 0.161, olive], [reach, 0.097, steel], [reach, 0, rubber],
  ];
  for (let i = 0; i < 10; i++) {
    const point = ([z, r], n) => [r * Math.cos(n * Math.PI / 5), y + r * Math.sin(n * Math.PI / 5), z];
    for (let j = 1; j < profile.length; j++) {
      const a = profile[j - 1], c = profile[j];
      if (c[1]) t.quad(point(a, i), point(a, i + 1), point(c, i + 1), point(c, i), c[2]);
      else t.tri(point(a, i), point(a, i + 1), point(c, i), c[2]);
    }
  }
}

export function armyTank(type, b, paint, head, tail, rev) {
  b.box(0, 0.34, -0.02, 1.94, 0.58, 5.1, olive, { bottom: true });
  b.taper(0, 0.77, 0, 2.47, 5.36, 2.87, 5.47, 0.19, olive);
  b.taper(0, 0.96, 0, 2.87, 5.47, 2.31, 4.32, 0.376, paint, -0.396);
  b.cyl(0, 1.336, 0, 0.965, 0.925, 0.092, 16, rubber);
  b.box(0, 0.65, -2.649, 1.872, 0.37, 0.166, olive);
  for (let i = 0; i < 5; i++) b.box(0, 0.59 + i * 0.091, -2.742, 1.07, 0.046, 0.026, rubber);
  for (let i = 0; i < 8; i++) b.box(0, 1.336, -2.36 + i * 0.104, 1.425, 0.027, 0.06, olive);

  const t = new GeoBuilder();
  t.taper(0, 1.41, -0.06, 1.756, 2.234, 2.07, 2.472, 0.205, olive);
  t.taper(0, 1.615, -0.06, 2.07, 2.472, 1.577, 1.93, 0.439, paint, -0.14);
  t.box(0, 1.496, 1.056, 0.561, 0.463, 0.49, olive, { bottom: true });
  gun(t, ...type.muzzle);
  t.cyl(0.377, 2.054, -0.241, 0.354, 0.32, 0.141, 12, olive);
  t.cyl(0.377, 2.195, -0.241, 0.362, 0.324, 0.055, 12, sand);
  t.box(-0.424, 2.054, 0.214, 0.393, 0.175, 0.405, olive);
  t.box(-0.424, 2.101, 0.422, 0.277, 0.082, 0.022, 0x75a4ac);
  t.cyl(-0.642, 2.054, -0.82, 0.021, 0.008, 0.868, 5, rubber);
  t.box(0, 1.558, -1.397, 1.844, 0.397, 0.36, olive, { bottom: true });
  for (const s of [-1, 1]) {
    // Segmented side skirts, sand-coloured camo and chevrons.
    for (let i = -2; i <= 2; i++) {
      const color = i === -1 || i === 2 ? olive : paint;
      b.taper(s * 1.347, 0.678, i, 0.24, 0.963, 0.227, 0.981, 0.421, color);
      const patch = i % 2 || i === 2 ? sand : olive;
      b.box(s * 1.459, 0.886, i - 0.075, 0.021, 0.107, 0.526, patch);
      b.box(s * 1.459, 0.785, i * 1.082, 0.021, 0.104, 0.307, patch);
    }
    b.box(s * 1.038, 0.943, 2.585, 0.482, 0.232, 0.32, olive);
    head.box(s * 1.038, 0.995, 2.75, 0.307, 0.123, 0.036, white);
    tail.box(s * 1.092, 0.924, -2.723, 0.263, 0.138, 0.05, white);
    rev.box(s * 0.675, 0.81, -2.73, 0.204, 0.083, 0.042, white);
    b.box(s * 0.717, 0.586, -2.738, 0.196, 0.115, 0.127, steel);
    t.box(s * 0.943, 1.607, -0.392, 0.273, 0.363, 1.546, olive, { bottom: true });
    t.box(s * 0.465, 1.563, -1.493, 0.824, 0.35, 0.24, paint);
    for (const z of [-0.64, -0.178]) {
      const p = (a, h) => [s * 1.084, 1.786 + h, z + s * a];
      t.quad(p(-0.203, 0.124), p(-0.104, 0.124), p(0.05, -0.119), p(-0.049, -0.119), white);
      t.quad(p(0.104, 0.124), p(0.203, 0.124), p(0.05, -0.119), p(-0.049, -0.119), white);
    }
  }
  return { turret: t.build(), tracks: belts(type.wheel) };
}
