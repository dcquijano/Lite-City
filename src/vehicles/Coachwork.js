import { clamp } from '../utils/math.js';

const graphite = 0x171d29, rubber = 0x0d1018, silver = 0xbcc5d2, white = 0xffffff;
const tau = Math.PI * 2;
const mix = (a, b, f) => a + (b - a) * f;
const ease = f => f * f * (3 - 2 * f);

// Average the normals of adjoining panels, keeping folds, trim and door reveals sharp.
function smoothPanels(b) {
  const map = new Map(), normals = b.nor.slice();
  for (let i = 0; i < b.pos.length; i += 3) {
    const key = b.pos[i] + '/' + b.pos[i + 1] + '/' + b.pos[i + 2];
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(i);
  }
  for (const list of map.values()) {
    for (const i of list) {
      let x = 0, y = 0, z = 0;
      for (const j of list) {
        const a = normals[j], c = normals[j + 1], d = normals[j + 2];
        if (a * normals[i] + c * normals[i + 1] + d * normals[i + 2] < 0.57) continue;
        x += a; y += c; z += d;
      }
      const n = Math.hypot(x, y, z) || 1;
      b.nor[i] = x / n; b.nor[i + 1] = y / n; b.nor[i + 2] = z / n;
    }
  }
}

function lamp(b, x, y, z, rx, ry, color) {
  const p = (a, k) => [x + rx * Math.cos(a) * k, y + ry * Math.sin(a) * k, z];
  for (let i = 0; i < 20; i++) {
    const a = -tau * i / 20, d = a - tau / 20;
    b.quad(p(a, 1), p(d, 1), p(d, 0.65), p(a, 0.65), color);
  }
}

export function coachwork(type, paint, body, glass, head, tail, reverse, left, right) {
  const open = type.id === 'spider', suv = type.id === 'summit', gt = type.id === 'volta';
  const sport = type.id === 'sports' || gt || open;
  const w = type.size[0] / 2, wheel = type.wheel;
  const rear = -2.22, nose = 2.22, belt = suv ? 1.14 : gt ? 0.86 : sport ? 0.88 : 0.965;
  const h = suv ? 1.731 : gt ? 1.181 : sport ? 1.257 : 1.427;
  const back = suv ? -2.145 : gt ? -1.68 : -1.81;
  const peak = suv ? -1.79 : gt ? -0.61 : -0.76;
  const front = gt ? 1.52 : open ? 0.99 : suv ? 1.36 : 1.25;
  const brow = gt ? 0.464 : suv ? 0.57 : 0.29;
  const points = [back, peak, brow, front, -0.23, -0.13, -0.56];
  for (let i = 0; i <= 40; i++) points.push(mix(rear, nose, i / 40));
  for (const axle of [wheel.zr, wheel.zf]) {
    for (let i = 0; i <= 16; i++) points.push(axle - Math.cos(i * Math.PI / 16) * (wheel.r + 0.048));
  }
  points.sort((a, b) => a - b);
  const section = z => {
    const end = Math.max(0, (Math.abs(z) - 1.85) / 0.37);
    const arch = Math.min(Math.abs(z - wheel.zf), Math.abs(z - wheel.zr));
    const bulge = Math.max(0, 1 - (arch / 0.77) ** 2);
    const cut = wheel.r + 0.048;
    const sill = arch <= cut + 0.0001 ? wheel.r + Math.sqrt(Math.max(0, cut * cut - arch * arch)) : suv ? 0.27 : 0.176;
    const y = Math.max(sill + 0.063, belt - end ** 2 * 0.078 - Math.max(0, z - 1) * (gt ? 0.151 : 0.09) + bulge * 0.026);
    const x = w - (gt ? 0.078 : 0.041) * (1 - bulge) - end * end * (suv ? 0.09 : 0.142);
    let cabin = clamp(Math.min((z - back) / (peak - back), (front - z) / (front - brow)), 0, 1);
    cabin = mix(cabin, ease(cabin), 0.42);
    if (open && z < brow) cabin = 0;
    const roof = y + (h - y) * cabin;
    const top = x - 0.096 - cabin * (suv ? 0.077 : gt ? 0.246 : 0.155);
    const side = s => {
      const base = Math.max(sill, y - 0.234);
      return [
        [s * (x - 0.12), sill, z], [s * (x - 0.019), sill, z],
        [s * (x - 0.014), mix(sill, base, 0.13), z],
        [s * (x - (gt ? 0.06 : 0.028)), mix(sill, base, 0.58), z],
        [s * (x - 0.008), base, z], [s * x, mix(base, y, 0.53), z],
        [s * (x - 0.006), mix(base, y, 0.77), z], [s * (x - 0.033), y - 0.009, z],
        [s * (x - 0.083), y, z], [s * (x - 0.094), y + 0.012, z],
        [s * (top + 0.028 * cabin), roof - cabin * 0.045 + 0.013, z],
        [s * top, roof + 0.003, z], [s * (top - 0.044), roof + 0.029, z],
        [s * top * 0.72, roof + 0.044 - bulge * 0.027, z],
        [s * top * 0.57, roof + 0.043 - bulge * 0.048, z],
        [s * top * 0.26, roof + 0.056 - bulge * 0.058, z],
      ];
    };
    return { z, left: side(1), right: side(-1) };
  };
  const sections = points.filter((z, i) => i === 0 || z - points[i - 1] > 0.00001).map(section);
  for (let i = 1; i < sections.length; i++) {
    const a = sections[i - 1], b = sections[i], z = (a.z + b.z) / 2;
    const cockpit = open && z > -0.58 && z < brow;
    const pane = !open && z > back + 0.25 && z < front - 0.14 && (sport || z < -0.23 || z > -0.13);
    const windshield = (!open && z < peak && z > back + 0.055) || (z > brow && z < front - 0.026);
    const roofPanel = (suv || gt) && z > peak + 0.1 && z < brow - 0.07;
    for (const side of ['left', 'right']) {
      const p = a[side], q = b[side];
      for (let j = 0; j < p.length - 1; j++) {
        if (cockpit && j >= 11) continue;
        const window = (j === 9 && pane) || (j >= 12 && (windshield || roofPanel));
        const mat = window ? glass : body;
        const trim = j === 0 || (j === 8 && z > back && z < front) || (j >= 10 && suv && z < brow)
          || (j === 1 && suv) || (j >= 10 && gt && z > back && z < brow);
        const col = window ? white : trim ? graphite : paint;
        if (side === 'left') mat.quad(p[j], p[j + 1], q[j + 1], q[j], col);
        else mat.quad(q[j], q[j + 1], p[j + 1], p[j], col);
      }
    }
    if (!cockpit) {
      const mat = windshield || roofPanel ? glass : body;
      mat.quad(a.right[15], b.right[15], b.left[15], a.left[15], mat === glass ? white : paint);
    }
  }
  for (const end of [sections[0], sections.at(-1)]) {
    const l = end.z === nose ? end.right : end.left, r = end.z === nose ? end.left : end.right;
    for (let j = 0; j < l.length - 1; j++) body.quad(l[j], r[j], r[j + 1], l[j + 1], j < 1 ? graphite : paint);
  }
  smoothPanels(body);
  smoothPanels(glass);
  const trim = open ? 0x8c4126 : graphite;
  for (const axle of [wheel.zr,wheel.zf]) {
    // Close the wheel well behind the rotating tire even when viewed end-on.
    body.cylX(0,wheel.r+.024,axle,wheel.r+.023,wheel.x*2-.13,32,rubber);
  }
  body.box(0, 0.161, 0, 1.41, 0.15, 4.18, rubber, { bottom: true });
  body.taper(0, 0.161, rear + 0.077, 1.52, 0.203, 1.615, 0.147, 0.17, graphite);
  body.box(0, 0.157, nose - 0.045, w * 1.7, 0.064, 0.21, graphite);
  body.taper(0, 0.267, nose, suv ? 1.28 : 1.07, 0.043, suv ? 1.29 : 0.84, 0.065, suv ? 0.54 : 0.285, rubber);
  for (let j = 0; j < (suv ? 7 : 4); j++) body.box(0, 0.3 + j * 0.068, nose + 0.037, suv ? 1.15 : 0.88, 0.014, 0.024, suv ? silver : 0x303541);
  body.box(0, 0.369, rear, 0.6, 0.216, 0.048, graphite);
  if (!open) {
    body.taper(0, belt - 0.29, rear, w * 1.49, 0.066, w * 1.714, 0.07, 0.153, graphite);
    tail.box(0, belt - 0.185, rear - 0.04, w * 1.61, 0.025, 0.014, white);
  } else {
    body.box(0, 0.46, 0, 1.56, 0.096, 1.61, rubber);
    body.box(0, 0.69, 0.41, 1.47, 0.204, 0.29, trim);
    body.box(0, 0.75, 0.01, 0.2, 0.075, 0.88, graphite);
    body.box(0, h - 0.014, brow, 1.363, 0.052, 0.046, graphite);
  }
  for (const s of [-1, 1]) {
    // Door shut lines and wheel-arch liners follow the actual panel profile.
    for (const at of sport ? [-0.6,0.9] : [-0.94,-0.18,0.94]) {
      const left=section(at-.007).left,right=section(at+.007).left;
      const outer=([x,y,z])=>[s*(x+.011),y,z];
      for(let j=1;j<8;j++) {
        const points=[outer(left[j]),outer(left[j+1]),outer(right[j+1]),outer(right[j])];
        body.quad(...(s>0 ? points : points.reverse()),0x32373f);
      }
    }
    for(const axle of [wheel.zr,wheel.zf]) {
      for(let j=0;j<16;j++) {
        const arch=(angle,r)=>{
          const z=axle+Math.cos(angle)*r;
          return [s*(section(z).left[1][0]+.007),wheel.r+Math.sin(angle)*r,z];
        };
        const a=j*Math.PI/16,b=(j+1)*Math.PI/16;
        const points=[arch(a,wheel.r+.013),arch(a,wheel.r+.053),arch(b,wheel.r+.053),arch(b,wheel.r+.013)];
        body.quad(...(s>0 ? points : points.reverse()),rubber);
      }
    }
    body.box(s * (w - 0.061), suv ? 0.239 : 0.153, 0, 0.097, 0.083, 1.916, graphite);
    for (const z of sport ? [-0.43] : [0.02, -1]) {
      const edge = section(z).left[5];
      body.box(s * edge[0], edge[1], z, 0.035, 0.025, 0.166, silver);
    }
    body.box(s * (w - 0.028), belt, 0.74, 0.222, 0.045, 0.053, graphite);
    body.taper(s * (w + 0.091), belt + 0.027, 0.71, 0.205, 0.154, 0.146, 0.096, 0.094, paint);
    body.box(s * (w + 0.09), belt + 0.05, 0.651, 0.164, 0.069, 0.027, graphite);
    const seatY = type.seat?.[1] ?? (sport ? -0.32 : -0.1);
    body.taper(s * 0.37, 0.586 + seatY, -0.32, 0.473, 0.153, 0.41, 0.12, 0.634, trim, -0.065);
    body.taper(s * 0.37, 1.21 + seatY, -0.384, 0.224, 0.125, 0.2, 0.11, 0.143, trim);
    body.taper(s * 0.627, 0.254, nose, 0.28, 0.075, 0.21, 0.034, 0.169, graphite);
    const y = belt - (gt ? 0.325 : 0.276);
    body.taper(s * 0.619, y - 0.038, nose, 0.344, 0.052, 0.427, 0.059, 0.115, graphite);
    // U-shaped running lights and separate projector elements.
    head.box(s*.794,y+.012,nose+.036,.014,.084,.025,white);
    head.box(s*.722,y-.03,nose+.036,.155,.014,.025,white);
    head.box(s * 0.613, y + 0.045, nose + 0.032, 0.373, 0.027, 0.021, white);
    for (const dx of [-0.085, 0, 0.085]) head.box(s * (0.62 + dx), y - 0.017, nose + 0.032, 0.067, 0.03, 0.015, white);
    if (open) {
      for (const dx of [0.49, 0.691]) {
        body.box(s * dx, belt - 0.322, rear, 0.201, 0.189, 0.051, graphite);
        lamp(tail, s * dx, belt - 0.226, rear - 0.037, 0.081, 0.081, white);
      }
    } else {
      for (let i = 0; i < (gt ? 4 : 2); i++) tail.box(s * (0.686 - i * 0.078), belt - 0.279, rear - 0.043, 0.045, 0.087, 0.021, white);
    }
    reverse.box(s * 0.354, belt - 0.262, rear - 0.043, 0.094, 0.032, 0.021, white);
    const indicator = s > 0 ? left : right;
    indicator.box(s * 0.769, y - 0.027, nose + 0.043, 0.049, 0.063, 0.022, white);
    indicator.box(s * 0.618, belt - 0.317, rear - 0.044, 0.21, 0.033, 0.023, white);
    for (const dx of [0.491, 0.631]) {
      body.box(s * dx, 0.215, rear - 0.044, 0.141, 0.117, 0.106, rubber);
      lamp(body, s * dx, 0.274, rear - 0.103, 0.064, 0.055, silver);
    }
    for (let i = 1; i <= 3; i++) body.box(s * (0.047 + 0.093 * i), 0.135, rear, 0.018, 0.144, 0.16, rubber);
    if (suv) {
      body.box(s * 0.649, h + 0.046, -0.58, 0.047, 0.049, 2.176, silver);
      body.box(s * 0.949, 0.325, 0, 0.096, 0.049, 1.821, silver);
    }
    if (gt) {
      for (let k = 0; k < 5; k++) body.box(s * (w - 0.036), 0.412 + k * 0.059, -0.74, 0.09, 0.036, 0.25 + k * 0.061, graphite);
      body.taper(s * 0.934, 1.033, -2.037, 0.036, 0.401, 0.029, 0.242, 0.155, graphite, -0.062);
    }
  }
  if (type.id === 'sports' || gt) {
    body.taper(0, gt ? 1.083 : 0.99, -2.056, 1.72, 0.281, gt ? 1.871 : 1.801, 0.246, 0.055, graphite);
    for (const s of [-1, 1]) body.box(s * 0.579, 0.804, -2.024, 0.049, gt ? 0.28 : 0.199, 0.113, graphite);
  }
}

export function alloyWheel(b, w) {
  b.cylX(0, 0, 0, w.r, w.w * 0.85, 32, rubber);
  b.cylX(0, 0, 0, w.r * 0.96, w.w, 32, 0x191c24);
  b.cylX(0, 0, 0, w.r * 0.789, w.w + 0.012, 28, w.alloy || silver);
  b.cylX(0, 0, 0, w.r * 0.738, w.w + 0.016, 28, graphite);
  b.cylX(0, 0, 0, w.r * 0.572, w.w + 0.018, 24, 0x555a61);
  b.cylX(0, 0, 0, w.r * 0.183, w.w + 0.042, 12, w.alloy || silver);
  b.cylX(0, 0, 0, w.r * 0.104, w.w + 0.044, 12, rubber);
  for (const side of [-1, 1]) {
    const x = side * (w.w / 2 + 0.013), n = w.spokes || 10;
    for (let i = 0; i < n; i++) {
      const a = tau * i / n;
      const p = (r, da) => [x, Math.cos(a + da * side) * r * w.r, Math.sin(a + da * side) * r * w.r];
      for (const d of [-1, 1]) b.quad(p(0.15, -0.15), p(0.769, d * 0.074 - 0.031), p(0.769, d * 0.074 + 0.031), p(0.15, 0.15), w.alloy || silver);
    }
  }
}
