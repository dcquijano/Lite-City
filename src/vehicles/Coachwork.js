import { clamp } from '../utils/math.js';

const graphite = 0x151821, rubber = 0x0c0f14, silver = 0xb2bcc4;
const white = 0xffffff;

// Longitudinal sections of a fastback. Wheel cutouts follow the same axle
// positions and tire radii used by the suspension and contact model.
export function coachwork(type, paint, body, glass, head, tail, reverse, left, right) {
  const sport = type.id === 'sports';
  const w = type.size[0] / 2, wheel = type.wheel;
  const rear = -2.22, nose = 2.22, belt = sport ? 0.84 : 0.97;
  const h = sport ? 1.24 : 1.44;
  const points = [rear, -2.11, -1.95, -0.62, -0.23, -0.15, 0.32, 0.76, 1.94, 2.12, nose];
  for (const axle of [wheel.zr, wheel.zf]) {
    for (let i = 0; i <= 10; i++) points.push(axle - Math.cos(i * Math.PI / 10) * (wheel.r + 0.055));
  }
  points.sort((a, b) => a - b);
  const section = z => {
    const end = Math.max(0, (Math.abs(z) - 1.88) / 0.34);
    const arch = Math.min(Math.abs(z - wheel.zf), Math.abs(z - wheel.zr));
    const haunch = Math.max(0, 1 - (arch / 0.84) ** 2);
    const sill = arch <= wheel.r + 0.056
      ? wheel.r + Math.sqrt(Math.max(0, (wheel.r + 0.055) ** 2 - arch ** 2)) : 0.19;
    const y = belt - 0.045 * end - Math.max(0, z - 1.02) * 0.09 + haunch * 0.025;
    const x = w - 0.034 + haunch * 0.045 - end * end * 0.127;
    const cabin = clamp(Math.min((z + 1.78) / 1.01, (1.25 - z) / 0.96), 0, 1);
    const crown = y + (h - y) * cabin;
    const roof = cabin === 1 ? 0.025 : 0;
    const top = x - 0.10 - cabin * 0.11;
    const side = s => [
      [s * (x - 0.098), sill, z], [s * x, sill + 0.018, z],
      [s * (x - 0.018), Math.max(sill + 0.03, y - 0.20), z],
      [s * x, y - 0.125, z], [s * (x - 0.012), y - 0.068, z],
      [s * (x - 0.052), y - 0.015, z], [s * (x - 0.10), y, z],
      [s * (x - 0.104), y + 0.014, z], [s * top, crown, z],
      [s * (top - 0.055), crown + 0.024, z], [s * top * 0.5, crown + 0.04 + roof, z],
    ];
    return { z, left: side(1), right: side(-1) };
  };
  const sections = points.map(section);
  for (let i = 1; i < sections.length; i++) {
    const a = sections[i - 1], b = sections[i], z = (a.z + b.z) / 2;
    const cabin = z > -1.78 && z < 1.25;
    const pane = z > -1.39 && z < 1.02 && (sport || z < -0.23 || z > -0.15);
    const windshield = (z < -0.77 && z > -1.72) || (z > 0.30 && z < 1.22);
    for (const side of ['left', 'right']) {
      const p = a[side], q = b[side];
      for (let j = 0; j < p.length - 1; j++) {
        const window = (j === 7 && pane) || (j === 9 && windshield);
        const mat = window ? glass : body;
        const col = window ? white : j === 0 ? rubber : j === 6 && cabin ? graphite : paint;
        if (side === 'left') mat.quad(p[j], p[j + 1], q[j + 1], q[j], col);
        else mat.quad(q[j], q[j + 1], p[j + 1], p[j], col);
      }
    }
    const material = windshield ? glass : body;
    material.quad(a.right[10], b.right[10], b.left[10], a.left[10], windshield ? white : paint);
  }

  for (const end of [sections[0], sections.at(-1)]) {
    const l = end.z === nose ? end.right : end.left, r = end.z === nose ? end.left : end.right;
    for (let j = 0; j < l.length - 1; j++) body.quad(l[j], r[j], r[j + 1], l[j + 1], j < 1 ? graphite : paint);
  }
  // Splitter, rear valance, trunk lip, light housings and registration recess.
  body.box(0, 0.17, 0, 1.48, 0.15, 4.25, rubber, { bottom: true });
  body.box(0, 0.17, rear + 0.04, w * 1.7, 0.14, 0.21, graphite);
  body.box(0, 0.17, nose - 0.045, w * 1.76, 0.075, 0.2, graphite);
  body.box(0, 0.30, nose, 0.88, 0.315, 0.045, rubber);
  body.box(0, 0.39, rear, 0.6, 0.22, 0.047, graphite);
  body.box(0, belt - 0.294, rear, w * 1.74, 0.164, 0.068, graphite);
  body.box(0, belt - 0.013, rear + 0.036, w * 1.72, 0.038, 0.19, sport ? graphite : paint);
  tail.box(0, belt - 0.18, rear - 0.04, w * 1.58, 0.021, 0.014, white);
  for (const s of [-1, 1]) {
    body.box(s * w * 0.94, 0.16, 0, 0.094, 0.09, 1.93, graphite);
    body.box(s * (w - 0.017), belt - 0.19, 0.07, 0.034, 0.026, 0.173, silver);
    if (!sport) body.box(s * (w - 0.01), belt - 0.19, -0.83, 0.036, 0.026, 0.17, silver);
    body.box(s * (w - 0.015), belt, 0.79, 0.22, 0.047, 0.067, graphite);
    body.taper(s * (w + 0.101), belt + 0.034, 0.75, 0.19, 0.145, 0.145, 0.096, 0.092, paint);
    body.box(s * (w + 0.103), belt + 0.05, 0.686, 0.161, 0.064, 0.025, graphite);
    // Seat backs and head restraints are visible through the tinted cabin.
    body.box(s * 0.37, 0.72, -0.22, 0.47, 0.38, 0.14, graphite);
    body.box(s * 0.37, 1.06, -0.23, 0.22, 0.135, 0.118, rubber);
    body.box(s * 0.60, 0.26, nose, 0.26, 0.18, 0.042, graphite);
    body.box(s * 0.61, belt - 0.302, nose, 0.39, 0.128, 0.052, rubber);
    head.box(s * 0.61, belt - 0.232, nose + 0.028, 0.375, 0.032, 0.016, white);
    for (const dx of [-0.09, 0, 0.09]) head.box(s * (0.61 + dx), belt - 0.286, nose + 0.027, 0.065, 0.04, 0.02, white);
    tail.box(s * 0.58, belt - 0.248, rear - 0.041, 0.31, 0.03, 0.02, white);
    tail.box(s * 0.739, belt - 0.247, rear - 0.041, 0.034, 0.086, 0.02, white);
    reverse.box(s * 0.318, belt - 0.258, rear - 0.04, 0.113, 0.036, 0.02, white);
    const indicator = s > 0 ? left : right;
    indicator.box(s * 0.763, belt - 0.28, nose + 0.04, 0.07, 0.052, 0.022, white);
    indicator.box(s * 0.62, belt - 0.298, rear - 0.042, 0.25, 0.033, 0.02, white);
    body.box(s * 0.59, 0.2, rear - 0.058, 0.189, 0.082, 0.067, silver);
    body.box(s * 0.59, 0.212, rear - 0.073, 0.154, 0.059, 0.056, rubber);
    for (let i = 1; i <= 3; i++) body.box(s * (0.052 + 0.094 * i), 0.135, rear, 0.02, 0.135, 0.16, rubber);
  }
  if (sport) {
    body.box(0, 0.99, -2.07, 1.85, 0.04, 0.24, graphite);
    for (const side of [-1, 1]) body.box(side * 0.58, 0.83, -2.04, 0.055, 0.17, 0.12, graphite);
  }
}

export function alloyWheel(b, w) {
  b.cylX(0, 0, 0, w.r, w.w, 24, rubber);
  b.cylX(0, 0, 0, w.r * 0.735, w.w + 0.012, 22, silver);
  b.cylX(0, 0, 0, w.r * 0.68, w.w + 0.016, 22, graphite);
  b.cylX(0, 0, 0, w.r * 0.18, w.w + 0.038, 12, silver);
  for (const side of [-1, 1]) {
    const x = side * (w.w / 2 + 0.011);
    for (let i = 0; i < 10; i++) {
      const a = Math.PI * 0.2 * i;
      const p = (r, da) => [x, Math.cos(a + da * side) * r * w.r, Math.sin(a + da * side) * r * w.r];
      b.quad(p(0.16, -0.16), p(0.7, -0.03), p(0.7, 0.09), p(0.16, 0.16), silver);
    }
  }
}
