import * as THREE from 'three';
import { GeoBuilder } from '../utils/GeoBuilder.js';

export const VEHICLE_TYPES = {
  sedan: {
    id: 'sedan', name: 'Sedan', price: 3500, mass: 1250, maxSpeed: 39, accel: 13, brake: 28, reverse: 10, turn: 1.95, grip: 6.8, driftGrip: 1.45, hp: 100,
    rollFactor: 0.014, pitchFactor: 0.005, suspStiff: 28, suspDamp: 5.5,
    size: [1.84, 4.55], half: [0.92, 0.55, 2.27], wheel: { r: 0.34, w: 0.24, x: 0.84, zf: 1.42, zr: -1.4 }, engine: 0.9,
    exhaust: [0.52, 0.28, -2.28],
    desc: 'Balanced city sedan with crisp handling.', colors: [0xc0392b, 0x2e86c1, 0xd5d8dc, 0x1c2833, 0x27ae60, 0xf1c40f, 0x7d3c98, 0xe67e22],
  },
  sports: {
    id: 'sports', name: 'Sports Car', price: 14000, mass: 1080, maxSpeed: 58, accel: 19, brake: 35, reverse: 10, turn: 2.25, grip: 8.6, driftGrip: 1.8, hp: 90,
    rollFactor: 0.008, pitchFactor: 0.0038, suspStiff: 38, suspDamp: 7.2,
    size: [1.98, 4.45], half: [0.99, 0.48, 2.22], wheel: { r: 0.36, w: 0.28, x: 0.89, zf: 1.38, zr: -1.36 }, engine: 1.25,
    exhaust: [0.46, 0.26, -2.24],
    desc: 'Low-slung coupe with razor-sharp grip and high top speed.', colors: [0xe74c3c, 0xf1c40f, 0x2980b9, 0x16a085, 0xecf0f1, 0x8e44ad, 0xff6f00],
  },
  police: {
    id: 'police', name: 'Police Cruiser', price: 0, mass: 1420, maxSpeed: 49, accel: 16, brake: 32, reverse: 10, turn: 2.05, grip: 7.8, driftGrip: 1.6, hp: 145,
    rollFactor: 0.012, pitchFactor: 0.0046, suspStiff: 32, suspDamp: 6.2,
    size: [1.88, 4.65], half: [0.94, 0.55, 2.32], wheel: { r: 0.35, w: 0.25, x: 0.85, zf: 1.46, zr: -1.44 }, engine: 1.1,
    exhaust: [0.54, 0.28, -2.32],
    desc: 'Heavy-duty patrol interceptor with bull bar and lightbar.', colors: [0xffffff],
  },
  pickup: {
    id: 'pickup', name: 'Pickup Truck', price: 6000, mass: 1950, maxSpeed: 34, accel: 10, brake: 25, reverse: 8.5, turn: 1.65, grip: 6.0, driftGrip: 1.25, hp: 155,
    rollFactor: 0.019, pitchFactor: 0.0065, suspStiff: 22, suspDamp: 4.8,
    size: [2.02, 5.05], half: [1.01, 0.65, 2.52], wheel: { r: 0.41, w: 0.29, x: 0.91, zf: 1.62, zr: -1.52 }, engine: 0.7,
    exhaust: [0.68, 0.34, -2.52],
    desc: 'High-clearance utility pickup built for rough streets and sand.', colors: [0x7f8c8d, 0xb03a2e, 0x1f618d, 0xd4ac0d, 0x117a65, 0xe5e7e9],
  },
  motorcycle: {
    id: 'motorcycle', name: 'Motorcycle', price: 5000, mass: 310, maxSpeed: 52, accel: 17.5, brake: 30, reverse: 5, turn: 2.8, grip: 8.8, driftGrip: 2.2, hp: 55,
    rollFactor: 0.032, pitchFactor: 0.007, suspStiff: 34, suspDamp: 6.5,
    size: [0.68, 2.15], half: [0.34, 0.55, 1.04], wheel: { r: 0.34, w: 0.14, x: 0, zf: 0.82, zr: -0.82, single: true }, engine: 1.6,
    exhaust: [0.18, 0.26, -0.96],
    desc: 'Agile street bike that leans hard into every corner.', colors: [0xe74c3c, 0x2c3e50, 0xf39c12, 0x1abc9c, 0xecf0f1],
  },
};

export const TRAFFIC_TYPES = ['sedan', 'sedan', 'sedan', 'pickup', 'pickup', 'sports', 'motorcycle', 'sedan', 'police'];

const TRIM = 0x181b20, METAL = 0x9aa0a8, CHROME = 0xcfd4dc, DARK = 0x111317, BED = 0x26292e;
const HEAD = 0xfff6d8, TAIL = 0xff2222, REV = 0xf4f8ff, AMBER = 0xffa818;
const modelCache = new Map();
const wheelCache = new Map();

function addPlate(pl, x, y, z, w, h, facingBack = false) {
  const hw = w / 2, hh = h / 2;
  if (facingBack) {
    pl.quadUV([x + hw, y - hh, z], [x - hw, y - hh, z], [x - hw, y + hh, z], [x + hw, y + hh, z], 0, 0, 1, 1, 0xffffff);
  } else {
    pl.quadUV([x - hw, y - hh, z], [x + hw, y - hh, z], [x + hw, y + hh, z], [x - hw, y + hh, z], 0, 0, 1, 1, 0xffffff);
  }
}

function addSideMirrors(b, x, y, z, color) {
  for (const s of [-1, 1]) {
    b.box(s * (x + 0.05), y, z, 0.12, 0.04, 0.05, TRIM); // arm
    b.box(s * (x + 0.14), y + 0.02, z - 0.01, 0.14, 0.09, 0.08, color); // housing
  }
}

function addWheelArches(b, x, zf, zr, y, r) {
  for (const s of [-1, 1]) {
    for (const z of [zf, zr]) {
      b.box(s * x, y + r * 0.65, z, 0.08, 0.09, r * 2.15, TRIM);
    }
  }
}

function buildBodies(type, paint) {
  const b = new GeoBuilder(); // painted chassis + trim + mirrors + pillars + bumpers
  const g = new GeoBuilder(); // reflective cabin glass (separate material -> cracks on damage!)
  const pl = new GeoBuilder(); // license plates
  const head = new GeoBuilder();
  const tail = new GeoBuilder();
  const rev = new GeoBuilder();
  const indL = new GeoBuilder();
  const indR = new GeoBuilder();

  switch (type) {
    case 'sedan': {
      // Lower body + sculpted sloped hood & trunk
      b.box(0, 0.34, 0, 1.82, 0.44, 4.46, paint);
      b.taper(0, 0.78, 0.05, 1.82, 4.38, 1.72, 3.95, 0.18, paint, -0.05);
      // Roof cap + pillars framing the cabin glass
      b.box(0, 1.44, -0.18, 1.4, 0.08, 1.62, paint);
      // Glass greenhouse (slightly inset behind pillars so pillars look sculpted)
      g.taper(0, 0.94, -0.18, 1.66, 2.48, 1.38, 1.56, 0.52, 0xffffff, 0.0);
      // A/B/C pillars
      for (const s of [-1, 1]) {
        b.box(s * 0.72, 0.94, -0.18, 0.08, 0.5, 0.12, TRIM); // B-pillar
        b.box(s * 0.89, 0.74, 0.18, 0.04, 0.04, 0.16, CHROME); // door handles
        b.box(s * 0.89, 0.74, -0.62, 0.04, 0.04, 0.16, CHROME);
      }
      addSideMirrors(b, 0.84, 0.98, 0.62, paint);
      addWheelArches(b, 0.91, 1.42, -1.4, 0.34, 0.35);
      // Front chrome grille + bumpers + exhaust + plates
      b.box(0, 0.56, 2.24, 0.84, 0.24, 0.06, DARK);
      b.box(0, 0.62, 2.26, 0.86, 0.04, 0.04, CHROME);
      b.box(0, 0.52, 2.26, 0.86, 0.04, 0.04, CHROME);
      b.box(0, 0.28, 2.23, 1.84, 0.24, 0.16, TRIM);
      b.box(0, 0.28, -2.23, 1.84, 0.24, 0.16, TRIM);
      b.box(0, 0.22, 0, 1.66, 0.12, 4.1, DARK);
      b.cyl(0.52, 0.25, -2.28, 0.045, 0.045, 0.18, 6, CHROME);
      addPlate(pl, 0, 0.42, 2.32, 0.42, 0.16, false);
      addPlate(pl, 0, 0.54, -2.31, 0.42, 0.16, true);
      // 4-channel lighting
      for (const s of [-1, 1]) {
        head.box(s * 0.64, 0.64, 2.255, 0.36, 0.14, 0.04, HEAD);
        tail.box(s * 0.64, 0.68, -2.255, 0.34, 0.13, 0.04, TAIL);
        rev.box(s * 0.4, 0.68, -2.255, 0.12, 0.1, 0.04, REV);
      }
      indL.box(0.84, 0.64, 2.24, 0.09, 0.12, 0.05, AMBER);
      indL.box(0.84, 0.68, -2.24, 0.09, 0.12, 0.05, AMBER);
      indR.box(-0.84, 0.64, 2.24, 0.09, 0.12, 0.05, AMBER);
      indR.box(-0.84, 0.68, -2.24, 0.09, 0.12, 0.05, AMBER);
      break;
    }

    case 'sports': {
      // Wide low wedge chassis + front splitter + rear diffuser + racing stripe + spoiler
      b.box(0, 0.26, 0, 1.98, 0.34, 4.4, paint);
      b.taper(0, 0.6, 0.05, 1.98, 4.35, 1.78, 3.8, 0.18, paint, -0.1);
      b.box(0, 1.15, -0.26, 1.32, 0.07, 1.18, paint); // low coupe roof
      g.taper(0, 0.76, -0.22, 1.66, 2.08, 1.3, 1.12, 0.41, 0xffffff, -0.06);
      // Hood vent + twin racing stripes
      b.box(0, 0.74, 1.25, 0.85, 0.05, 0.85, DARK);
      b.box(0.16, 0.775, 0.35, 0.14, 0.015, 3.6, 0xf2f4f6);
      b.box(-0.16, 0.775, 0.35, 0.14, 0.015, 3.6, 0xf2f4f6);
      // Aerodynamic rear spoiler
      b.box(0, 0.94, -2.02, 1.88, 0.055, 0.34, TRIM);
      for (const s of [-1, 1]) {
        b.box(s * 0.68, 0.72, -2.02, 0.06, 0.24, 0.14, TRIM);
        b.box(s * 0.94, 0.91, -2.02, 0.04, 0.14, 0.38, paint); // endplates
        b.cyl(s * 0.44, 0.24, -2.24, 0.05, 0.05, 0.2, 6, CHROME); // twin exhausts
      }
      addSideMirrors(b, 0.88, 0.8, 0.42, paint);
      addWheelArches(b, 0.98, 1.38, -1.36, 0.32, 0.37);
      b.box(0, 0.19, 2.18, 2.0, 0.16, 0.24, TRIM); // splitter
      b.box(0, 0.19, -2.18, 2.0, 0.18, 0.24, TRIM); // diffuser
      b.box(0, 0.42, 2.21, 1.1, 0.18, 0.05, DARK); // front intake
      addPlate(pl, 0, 0.34, 2.26, 0.4, 0.15, false);
      addPlate(pl, 0, 0.44, -2.26, 0.4, 0.15, true);
      for (const s of [-1, 1]) {
        head.box(s * 0.72, 0.54, 2.21, 0.4, 0.1, 0.04, HEAD);
        tail.box(s * 0.68, 0.6, -2.21, 0.44, 0.09, 0.04, TAIL);
        rev.box(s * 0.36, 0.6, -2.21, 0.12, 0.08, 0.04, REV);
      }
      indL.box(0.92, 0.54, 2.18, 0.08, 0.09, 0.05, AMBER);
      indL.box(0.92, 0.6, -2.18, 0.08, 0.09, 0.05, AMBER);
      indR.box(-0.92, 0.54, 2.18, 0.08, 0.09, 0.05, AMBER);
      indR.box(-0.92, 0.6, -2.18, 0.08, 0.09, 0.05, AMBER);
      break;
    }

    case 'police': {
      const BLACK = 0x14171d, WHITE = 0xf2f4f7;
      b.box(0, 0.34, 0, 1.86, 0.46, 4.56, BLACK);
      b.taper(0, 0.8, 0.04, 1.86, 4.46, 1.74, 4.02, 0.18, BLACK, -0.05);
      // Two-tone patrol doors + white roof
      b.box(0, 0.4, -0.1, 1.88, 0.54, 2.24, WHITE);
      b.box(0, 1.46, -0.18, 1.42, 0.08, 1.66, WHITE);
      g.taper(0, 0.96, -0.18, 1.68, 2.52, 1.4, 1.6, 0.52, 0xffffff, 0.0);
      // Heavy steel bull bar / push bumper + A-pillar spotlight
      b.box(0, 0.28, 2.34, 1.86, 0.26, 0.18, TRIM);
      for (const s of [-1, 1]) {
        b.box(s * 0.38, 0.34, 2.46, 0.09, 0.52, 0.1, TRIM);
      }
      b.box(0, 0.78, 2.46, 0.88, 0.07, 0.08, TRIM);
      b.box(0, 0.56, 2.46, 0.88, 0.07, 0.08, TRIM);
      b.box(0.86, 1.08, 0.75, 0.12, 0.12, 0.16, CHROME); // patrol spotlight
      // Roof lightbar mounting bracket & housing
      b.box(0, 1.54, -0.15, 1.18, 0.09, 0.32, 0x20232a);
      b.box(0, 1.62, -0.15, 0.18, 0.12, 0.28, 0xd8dce2); // center white module
      addSideMirrors(b, 0.86, 1.0, 0.64, BLACK);
      addWheelArches(b, 0.93, 1.46, -1.44, 0.35, 0.36);
      b.box(0, 0.28, -2.3, 1.86, 0.24, 0.16, TRIM);
      b.cyl(0.54, 0.25, -2.32, 0.048, 0.048, 0.18, 6, CHROME);
      addPlate(pl, 0, 0.44, 2.44, 0.42, 0.16, false);
      addPlate(pl, 0, 0.55, -2.36, 0.42, 0.16, true);
      for (const s of [-1, 1]) {
        head.box(s * 0.64, 0.66, 2.31, 0.36, 0.15, 0.04, HEAD);
        tail.box(s * 0.64, 0.7, -2.31, 0.36, 0.14, 0.04, TAIL);
        rev.box(s * 0.4, 0.7, -2.31, 0.12, 0.11, 0.04, REV);
      }
      indL.box(0.85, 0.66, 2.29, 0.09, 0.12, 0.05, AMBER);
      indL.box(0.85, 0.7, -2.29, 0.09, 0.12, 0.05, AMBER);
      indR.box(-0.85, 0.66, 2.29, 0.09, 0.12, 0.05, AMBER);
      indR.box(-0.85, 0.7, -2.29, 0.09, 0.12, 0.05, AMBER);
      break;
    }

    case 'pickup': {
      // High-clearance pickup chassis + sculpted cab + open utility bed + chrome rollbar
      b.box(0, 0.46, 1.15, 2.0, 0.54, 2.66, paint);
      b.taper(0, 1.0, 1.35, 1.98, 2.1, 1.88, 1.75, 0.12, paint); // sculpted hood
      b.box(0, 1.66, 0.54, 1.54, 0.08, 1.24, paint); // cab roof
      g.taper(0, 1.08, 0.56, 1.82, 1.74, 1.52, 1.2, 0.6, 0xffffff, 0.0);
      // Open cargo bed + walls + tailgate + rollbar
      b.box(0, 0.56, -1.38, 1.98, 0.22, 2.32, BED);
      for (const s of [-1, 1]) {
        b.box(s * 0.94, 0.76, -1.38, 0.12, 0.54, 2.34, paint);
        b.box(s * 0.84, 0.78, -0.34, 0.09, 0.96, 0.09, CHROME); // rollbar uprights
      }
      b.box(0, 1.68, -0.34, 1.76, 0.09, 0.09, CHROME); // rollbar crossbar
      b.box(0, 0.76, -2.49, 1.98, 0.54, 0.12, paint); // tailgate
      b.box(0, 0.76, -0.24, 1.88, 0.54, 0.12, paint);
      // Heavy chrome front/rear bumpers & grille
      b.box(0, 0.64, 2.49, 1.12, 0.32, 0.06, DARK);
      b.box(0, 0.74, 2.51, 1.14, 0.05, 0.05, CHROME);
      b.box(0, 0.58, 2.51, 1.14, 0.05, 0.05, CHROME);
      b.box(0, 0.36, 2.48, 2.04, 0.28, 0.18, CHROME);
      b.box(0, 0.36, -2.52, 2.04, 0.26, 0.16, CHROME);
      b.cyl(0.68, 0.32, -2.54, 0.055, 0.055, 0.22, 6, METAL);
      addSideMirrors(b, 0.92, 1.22, 1.05, TRIM);
      addWheelArches(b, 1.01, 1.62, -1.52, 0.42, 0.42);
      addPlate(pl, 0, 0.44, 2.58, 0.44, 0.17, false);
      addPlate(pl, 0, 0.5, -2.6, 0.44, 0.17, true);
      for (const s of [-1, 1]) {
        head.box(s * 0.74, 0.82, 2.5, 0.38, 0.17, 0.04, HEAD);
        tail.box(s * 0.86, 0.94, -2.55, 0.18, 0.24, 0.04, TAIL);
        rev.box(s * 0.86, 0.78, -2.55, 0.14, 0.1, 0.04, REV);
      }
      indL.box(0.95, 0.82, 2.48, 0.09, 0.14, 0.05, AMBER);
      indL.box(0.86, 1.1, -2.55, 0.16, 0.09, 0.05, AMBER);
      indR.box(-0.95, 0.82, 2.48, 0.09, 0.14, 0.05, AMBER);
      indR.box(-0.86, 1.1, -2.55, 0.16, 0.09, 0.05, AMBER);
      break;
    }

    case 'motorcycle': {
      // Tubular frame + sculpted fuel tank + front fairing + windshield + forks + handlebars + exhaust
      b.box(0, 0.46, -0.05, 0.26, 0.34, 1.16, 0x20242a); // chassis frame
      b.taper(0, 0.78, 0.28, 0.36, 0.62, 0.26, 0.42, 0.28, paint, 0.02); // sculpted fuel tank
      b.box(0, 0.76, -0.38, 0.28, 0.12, 0.72, TRIM); // contoured saddle
      b.box(0, 0.7, -0.94, 0.24, 0.09, 0.44, paint); // tail cowl
      // Front forks + handlebars + mirrors
      for (const s of [-1, 1]) {
        b.cyl(s * 0.11, 0.34, 0.74, 0.03, 0.03, 0.76, 6, CHROME);
        b.box(s * 0.34, 1.16, 0.68, 0.09, 0.06, 0.04, TRIM); // mirrors
      }
      b.box(0, 1.08, 0.68, 0.76, 0.045, 0.055, TRIM); // handlebars
      b.taper(0, 0.72, 0.78, 0.32, 0.34, 0.24, 0.2, 0.3, paint, 0.04); // front fairing
      g.taper(0, 0.98, 0.78, 0.24, 0.16, 0.2, 0.06, 0.22, 0xffffff, -0.06); // windshield
      b.box(0, 0.32, -0.15, 0.24, 0.24, 0.54, METAL); // engine block
      b.cyl(0.18, 0.26, -0.58, 0.048, 0.055, 0.72, 7, CHROME); // muffler
      addPlate(pl, 0, 0.62, -1.16, 0.22, 0.14, true);
      head.box(0, 0.82, 0.96, 0.18, 0.12, 0.04, HEAD);
      tail.box(0, 0.72, -1.16, 0.18, 0.07, 0.04, TAIL);
      indL.box(0.18, 0.72, -1.14, 0.07, 0.05, 0.04, AMBER);
      indR.box(-0.18, 0.72, -1.14, 0.07, 0.05, 0.04, AMBER);
      break;
    }
    default:
  }

  return {
    body: b.build(),
    glass: g.vertexCount ? g.build() : null,
    plates: pl.vertexCount ? pl.build() : null,
    head: head.vertexCount ? head.build() : null,
    tail: tail.vertexCount ? tail.build() : null,
    rev: rev.vertexCount ? rev.build() : null,
    indL: indL.vertexCount ? indL.build() : null,
    indR: indR.vertexCount ? indR.build() : null,
  };
}

/** Acquire (cached, ref-counted) shared geometry bundle for a type+colour. */
export function acquireModel(type, color) {
  const key = type + ':' + color;
  let e = modelCache.get(key);
  if (!e) {
    e = { key, ...buildBodies(type, color), refs: 0 };
    modelCache.set(key, e);
  }
  e.refs++;
  return e;
}

export function releaseModel(entry) {
  if (!entry) return;
  entry.refs--;
  if (entry.refs <= 0) {
    for (const k of ['body', 'glass', 'plates', 'head', 'tail', 'rev', 'indL', 'indR']) entry[k]?.dispose();
    modelCache.delete(entry.key);
  }
}

export function wheelGeometry(type) {
  if (wheelCache.has(type)) return wheelCache.get(type);
  const w = VEHICLE_TYPES[type].wheel;
  const b = new GeoBuilder();
  b.cylX(0, 0, 0, w.r, w.w, 12, 0x16181b); // tire tread
  b.cylX(0, 0, 0, w.r * 0.62, w.w + 0.02, 10, 0xb8bec6); // alloy rim
  b.cylX(0, 0, 0, w.r * 0.24, w.w + 0.036, 8, 0x353a42); // hub cap
  const g = b.build();
  wheelCache.set(type, g);
  return g;
}

export function disposeVehicleCaches() {
  for (const e of modelCache.values()) {
    for (const k of ['body', 'glass', 'plates', 'head', 'tail', 'rev', 'indL', 'indR']) e[k]?.dispose();
  }
  modelCache.clear();
  for (const g of wheelCache.values()) g.dispose();
  wheelCache.clear();
}

export function sirenGeometry() {
  const b = new GeoBuilder();
  b.box(0, 0, 0, 0.44, 0.14, 0.28, 0xffffff);
  return b.build();
}

export const _unused = THREE;
