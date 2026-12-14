// Vehicle dimensions are in metres. Positive Z is the nose.
export const FLEET = {
  spider: {
    id: 'spider', name: 'Reef Spider', price: 11200, mass: 1040, maxSpeed: 53, accel: 9.4, brake: 11.8,
    reverse: 9, turn: 2.36, grip: 8.1, driftGrip: 1.67, hp: 95, rollFactor: 0.009, pitchFactor: 0.004,
    suspStiff: 36, suspDamp: 7, size: [1.88, 4.46], half: [0.94, 0.48, 2.23],
    wheel: { r: 0.35, w: 0.26, x: 0.85, zf: 1.39, zr: -1.37, spokes: 7, alloy: 0xffcc81 },
    engine: 1.18, exhaust: [0.56, 0.25, -2.26], seat: [0.37, -0.22, -0.04],
    desc: 'Open cockpit, saddle leather and gold wheels. Built for coastal bends.',
    colors: [0xff684d, 0xf6eaca, 0x27d4c1, 0x8f5488, 0x163555, 0xfbba32],
  },
  volta: {
    id: 'volta', name: 'Volta R', price: 21800, mass: 1190, maxSpeed: 68, accel: 12.9, brake: 12.85,
    reverse: 10, turn: 2.18, grip: 9.8, driftGrip: 2, hp: 105, rollFactor: 0.006, pitchFactor: 0.0031,
    suspStiff: 42, suspDamp: 8, size: [2.04, 4.5], half: [1.02, 0.46, 2.25],
    wheel: { r: 0.363, w: 0.29, x: 0.91, zf: 1.42, zr: -1.4, spokes: 5, alloy: 0xe5f6ff },
    engine: 1.4, exhaust: [0.23, 0.32, -2.25], seat: [0.36, -0.33, -0.04],
    desc: 'Twin rear fins, carbon aero and a high-revving engine for runway sprints.',
    colors: [0x12cde2, 0xffa120, 0xcd2948, 0xa29bfa, 0xf3f5fc, 0x547741],
  },
  summit: {
    id: 'summit', name: 'Summit LX', price: 9800, mass: 1890, maxSpeed: 47, accel: 7.8, brake: 10.4,
    reverse: 9, turn: 1.82, grip: 7.5, driftGrip: 1.45, hp: 170, rollFactor: 0.016, pitchFactor: 0.005,
    suspStiff: 26, suspDamp: 5.7, size: [2.02, 4.5], half: [1.01, 0.74, 2.25],
    wheel: { r: 0.417, w: 0.292, x: 0.911, zf: 1.43, zr: -1.4, spokes: 12, alloy: 0xc4cbd0 },
    engine: 0.83, exhaust: [0.56, 0.3, -2.26], seat: [0.41, 0.17, 0.19],
    desc: 'Two-tone luxury SUV with a panoramic roof and all-terrain tires.',
    colors: [0xf5eece, 0x173952, 0x556658, 0x914839, 0x8d949b, 0x30303a],
  },
  bus: {
    id: 'bus', name: 'Coastliner 02', price: 0, mass: 6200, maxSpeed: 29, accel: 4.3, brake: 8.9,
    reverse: 6, turn: 1.19, grip: 6.7, driftGrip: 1.8, hp: 260, rollFactor: 0.017, pitchFactor: 0.006,
    suspStiff: 21, suspDamp: 5, size: [2.48, 8.2], half: [1.24, 1.39, 4.1],
    wheel: { r: 0.48, w: 0.32, x: 1.104, zf: 2.35, zr: -2.4, spokes: 8 },
    engine: 0.54, exhaust: [0.9, 0.34, -4.1], seat: [0.54, 0.58, 3.18],
    desc: 'Low-floor city shuttle with a long wheelbase.', colors: [0x0b9f9c, 0xd55338, 0x2a68b8],
  },
};

// A continuous two-tone skirt, recessed destination boards, doors, seats and roof equipment.
export function coastliner(b, g, paint, head, tail, reverse, left, right) {
  const cream = 0xfff4de, ink = 0x142738, silver = 0xa8b7bd, gold = 0xffb82c;
  b.box(0, 0.28, 0, 2.36, 0.78, 8.1, paint, { bottom: true });
  b.box(0, 1.04, 0, 2.4, 0.45, 8.08, cream);
  b.box(0, 1.09, 0, 2.43, 0.075, 8.1, gold);
  b.box(0, 1.48, 0, 2.39, 1.32, 8.09, ink);
  b.taper(0, 2.8, 0, 2.46, 8.15, 2.29, 7.94, 0.24, cream);
  b.box(0, 3.015, -1.24, 1.76, 0.25, 3.55, silver);
  for (let i = 0; i < 12; i++) b.box(0, 3.26, -2.6 + i * 0.24, 1.51, 0.015, 0.05, ink);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 8; i++) {
      const z = -3.5 + i;
      const door = side === -1 && (i === 3 || i === 7);
      if (door) {
        b.box(-1.215, 0.32, z, 0.044, 2.36, 0.99, ink);
        for (const k of [-0.232, 0.232]) {
          g.box(-1.24, 0.58, z + k, 0.025, 1.94, 0.375, 0xffffff);
          b.box(-1.26, 0.53, z + k, 0.04, 0.05, 0.37, gold);
        }
      } else {
        g.box(side * 1.206, 1.55, z, 0.028, 1.085, 0.917, 0xffffff);
        b.box(side * 1.225, 2.41, z, 0.016, 0.022, 0.917, ink);
      }
      b.box(side * 1.211, 1.225, z, 0.025, 0.09, 0.054, paint);
    }
    b.box(side * 1.235, 2.43, 3.85, 0.46, 0.066, 0.06, ink);
    b.box(side * 1.44, 2.08, 3.86, 0.14, 0.41, 0.15, ink);
    b.box(side * 1.05, 0.32, 0, 0.25, 0.11, 3.66, ink);
    g.box(side * 0.566, 1.1, 4.06, 1.079, 1.3, 0.024, 0xffffff);
    g.box(side * 0.563, 1.62, -4.06, 1.06, 0.76, 0.025, 0xffffff);
    b.box(side * 0.864, 0.53, 4.052, 0.55, 0.235, 0.094, ink);
    head.box(side * 0.86, 0.61, 4.109, 0.435, 0.094, 0.025, 0xfff5de);
    tail.box(side * 1.058, 0.61, -4.075, 0.15, 0.63, 0.05, 0xff433f);
    reverse.box(side * 0.817, 0.61, -4.074, 0.18, 0.082, 0.051, cream);
    const indicator = side > 0 ? left : right;
    for (const end of [-1, 1]) {
      indicator.box(side * 1.064, 0.84, end * 4.074, 0.16, 0.074, 0.03, gold);
      b.box(0, 0.32, end * 4.05, 2.405, 0.168, 0.12, ink);
    }
  }
  for (let i = 0; i < 5; i++) b.box(0, 0.83 + i * 0.09, -4.063, 1.42, 0.037, 0.032, ink);
  for (const side of [-1, 1]) {
    const z = side * 4.071;
    b.box(0, 2.414, z, 1.76, 0.361, 0.042, 0x091421);
    for (const [i, digit] of ['111101101101111', '111001111100111'].entries()) {
      for (let cell = 0; cell < digit.length; cell++) {
        if (digit[cell] === '1') head.box(side * ((cell % 3 + i * 4) - 3) * 0.052,
          2.681 - Math.floor(cell / 3) * 0.056, z + side * 0.032, 0.045, 0.047, 0.02, gold);
      }
    }
    for (const s of [-1, 1]) head.box(s * 0.52, 2.56, z + side * 0.034, 0.39, 0.038, 0.02, gold);
  }
}
