import * as THREE from 'three';
import { GeoBuilder } from '../utils/GeoBuilder.js';

export const VEHICLE_TYPES = {
  sedan: {
    id: 'sedan', name: 'Sedan', price: 3500, mass: 1200, maxSpeed: 38, accel: 12, brake: 26, reverse: 9, turn: 1.9, grip: 6.5, hp: 100,
    size: [1.8, 4.5], half: [0.9, 0.55, 2.25], wheel: { r: 0.34, w: 0.24, x: 0.82, zf: 1.4, zr: -1.4 }, engine: 0.9,
    desc: 'Reliable all-rounder. Great for city streets.', colors: [0xc0392b, 0x2e86c1, 0xd5d8dc, 0x1c2833, 0x27ae60, 0xf1c40f, 0x7d3c98, 0xe67e22],
  },
  sports: {
    id: 'sports', name: 'Sports Car', price: 14000, mass: 1050, maxSpeed: 57, accel: 18, brake: 32, reverse: 9, turn: 2.2, grip: 8.2, hp: 90,
    size: [1.95, 4.4], half: [0.97, 0.5, 2.2], wheel: { r: 0.36, w: 0.28, x: 0.88, zf: 1.35, zr: -1.35 }, engine: 1.25,
    desc: 'Blistering acceleration and razor-sharp handling.', colors: [0xe74c3c, 0xf1c40f, 0x2980b9, 0x16a085, 0xecf0f1, 0x8e44ad, 0xff6f00],
  },
  police: {
    id: 'police', name: 'Police Cruiser', price: 0, mass: 1350, maxSpeed: 48, accel: 15, brake: 30, reverse: 9, turn: 2.0, grip: 7.5, hp: 140,
    size: [1.85, 4.6], half: [0.92, 0.55, 2.3], wheel: { r: 0.35, w: 0.24, x: 0.83, zf: 1.45, zr: -1.45 }, engine: 1.1,
    desc: 'Law enforcement interceptor.', colors: [0xffffff],
  },
  pickup: {
    id: 'pickup', name: 'Pickup Truck', price: 6000, mass: 1900, maxSpeed: 33, accel: 9.5, brake: 24, reverse: 8, turn: 1.6, grip: 5.8, hp: 150,
    size: [2.0, 5.0], half: [1.0, 0.65, 2.5], wheel: { r: 0.4, w: 0.28, x: 0.9, zf: 1.6, zr: -1.5 }, engine: 0.7,
    desc: 'Tough, heavy and hard to stop.', colors: [0x7f8c8d, 0xb03a2e, 0x1f618d, 0xd4ac0d, 0x117a65, 0xe5e7e9],
  },
  motorcycle: {
    id: 'motorcycle', name: 'Motorcycle', price: 5000, mass: 320, maxSpeed: 50, accel: 16, brake: 28, reverse: 5, turn: 2.7, grip: 8.5, hp: 55,
    size: [0.65, 2.1], half: [0.34, 0.55, 1.0], wheel: { r: 0.34, w: 0.14, x: 0, zf: 0.82, zr: -0.82, single: true }, engine: 1.6,
    desc: 'Fast, nimble — and fragile.', colors: [0xe74c3c, 0x2c3e50, 0xf39c12, 0x1abc9c, 0xecf0f1],
  },
};

export const TRAFFIC_TYPES = ['sedan', 'sedan', 'sedan', 'pickup', 'pickup', 'sports', 'motorcycle', 'sedan', 'police'];

const GLASS = 0x1b2733, TRIM = 0x17191c, METAL = 0x8d939b;
const HEAD = 0xfff6d8, TAIL = 0xb01818;
const modelCache = new Map(); // key -> {geo, lights, refs}
const wheelCache = new Map();

function buildBodies(type, paint) {
  const b = new GeoBuilder();
  const l = new GeoBuilder();
  switch (type) {
    case 'sedan': {
      b.box(0, 0.36, 0, 1.8, 0.6, 4.5, paint);
      b.taper(0, 0.96, -0.15, 1.66, 2.6, 1.4, 1.6, 0.56, GLASS, 0.0, { top: paint });
      b.taper(0, 0.96, 1.62, 1.7, 0.9, 1.68, 0.8, 0.02, paint);
      b.box(0, 0.3, 2.2, 1.78, 0.3, 0.16, TRIM);
      b.box(0, 0.3, -2.2, 1.78, 0.3, 0.16, TRIM);
      b.box(0, 0.22, 0, 1.7, 0.1, 4.2, TRIM);
      for (const s of [-1, 1]) {
        l.box(s * 0.62, 0.66, 2.255, 0.42, 0.15, 0.04, HEAD);
        l.box(s * 0.62, 0.7, -2.255, 0.42, 0.14, 0.04, TAIL);
      }
      break;
    }
    case 'sports': {
      b.box(0, 0.3, 0, 1.95, 0.46, 4.4, paint);
      b.taper(0, 0.76, -0.2, 1.7, 2.0, 1.3, 1.1, 0.4, GLASS, -0.1, { top: paint });
      b.box(0, 0.7, 1.4, 1.2, 0.08, 1.2, 0x000000, { top: 0x111111 }); // hood intake
      b.box(0, 0.78, -2.0, 1.8, 0.06, 0.4, TRIM);
      for (const s of [-1, 1]) b.box(s * 0.7, 0.55, -2.0, 0.06, 0.3, 0.1, TRIM);
      b.box(0, 0.2, 2.15, 1.95, 0.2, 0.2, TRIM);
      b.box(0, 0.2, -2.15, 1.95, 0.2, 0.2, TRIM);
      b.box(0, 0.755, 0.4, 0.3, 0.015, 3.6, 0xf5f5f5); // racing stripe
      for (const s of [-1, 1]) {
        l.box(s * 0.68, 0.5, 2.205, 0.45, 0.1, 0.04, HEAD);
        l.box(s * 0.66, 0.58, -2.205, 0.5, 0.09, 0.04, TAIL);
      }
      break;
    }
    case 'police': {
      const BLACK = 0x15181d, WHITE = 0xf2f4f6;
      b.box(0, 0.36, 0, 1.85, 0.6, 4.6, BLACK);
      b.box(0, 0.52, 0.0, 1.87, 0.34, 2.3, WHITE);
      b.taper(0, 0.96, -0.15, 1.7, 2.6, 1.42, 1.6, 0.56, GLASS, 0.0, { top: WHITE });
      b.box(0, 0.3, 2.25, 1.83, 0.3, 0.16, TRIM);
      b.box(0, 0.3, -2.25, 1.83, 0.3, 0.16, TRIM);
      b.box(0, 1.52, -0.15, 1.1, 0.1, 0.35, 0x222428); // light bar base
      b.box(0, 0.56, 1.7, 1.2, 0.04, 0.3, 0x2a62d0); // push bar accent
      for (const s of [-1, 1]) {
        l.box(s * 0.62, 0.66, 2.305, 0.42, 0.15, 0.04, HEAD);
        l.box(s * 0.62, 0.7, -2.305, 0.42, 0.14, 0.04, TAIL);
      }
      break;
    }
    case 'pickup': {
      b.box(0, 0.5, 1.2, 2.0, 0.55, 2.6, paint);
      b.taper(0, 1.05, 0.55, 1.8, 1.7, 1.55, 1.2, 0.6, GLASS, 0.0, { top: paint });
      b.box(0, 0.62, -1.4, 2.0, 0.18, 2.3, TRIM);
      for (const s of [-1, 1]) b.box(s * 0.95, 0.78, -1.4, 0.1, 0.5, 2.3, paint);
      b.box(0, 0.78, -2.45, 2.0, 0.5, 0.1, paint);
      b.box(0, 0.78, -0.27, 1.9, 0.5, 0.1, paint);
      b.box(0, 0.36, 2.45, 2.0, 0.34, 0.16, TRIM);
      b.box(0, 0.36, -2.5, 2.0, 0.3, 0.14, TRIM);
      for (const s of [-1, 1]) {
        l.box(s * 0.7, 0.8, 2.505, 0.42, 0.16, 0.04, HEAD);
        l.box(s * 0.85, 0.9, -2.505, 0.2, 0.2, 0.04, TAIL);
      }
      break;
    }
    case 'motorcycle': {
      b.box(0, 0.5, -0.05, 0.28, 0.35, 1.15, 0x24262a);
      b.box(0, 0.84, 0.32, 0.34, 0.26, 0.55, paint);
      b.box(0, 0.8, -0.38, 0.28, 0.12, 0.7, TRIM);
      b.box(0, 0.4, 0.82, 0.08, 0.9, 0.1, METAL);
      b.box(0, 1.08, 0.75, 0.72, 0.05, 0.07, TRIM);
      b.box(0, 0.74, 0.8, 0.22, 0.2, 0.2, paint); // headlight shell
      b.box(0, 0.72, -0.95, 0.24, 0.07, 0.4, paint);
      b.box(0, 0.32, -0.2, 0.2, 0.2, 0.5, METAL); // engine
      b.box(0.17, 0.25, -0.5, 0.07, 0.07, 0.8, METAL); // exhaust
      l.box(0, 0.76, 0.915, 0.14, 0.12, 0.03, HEAD);
      l.box(0, 0.7, -1.16, 0.18, 0.06, 0.03, TAIL);
      break;
    }
    default:
  }
  return { body: b.build(), lights: l.build() };
}

/** Acquire (cached, ref-counted) shared body geometry for a type+colour. */
export function acquireModel(type, color) {
  const key = type + ':' + color;
  let e = modelCache.get(key);
  if (!e) {
    const { body, lights } = buildBodies(type, color);
    e = { key, body, lights, refs: 0 };
    modelCache.set(key, e);
  }
  e.refs++;
  return e;
}
export function releaseModel(entry) {
  if (!entry) return;
  entry.refs--;
  if (entry.refs <= 0) {
    entry.body.dispose();
    entry.lights.dispose();
    modelCache.delete(entry.key);
  }
}

export function wheelGeometry(type) {
  if (wheelCache.has(type)) return wheelCache.get(type);
  const w = VEHICLE_TYPES[type].wheel;
  const b = new GeoBuilder();
  b.cylX(0, 0, 0, w.r, w.w, 10, 0x18191b);
  b.cylX(0, 0, 0, w.r * 0.55, w.w + 0.03, 8, 0xa9aeb5);
  const g = b.build();
  wheelCache.set(type, g);
  return g;
}

export function disposeVehicleCaches() {
  for (const e of modelCache.values()) { e.body.dispose(); e.lights.dispose(); }
  modelCache.clear();
  for (const g of wheelCache.values()) g.dispose();
  wheelCache.clear();
}

export function sirenGeometry() {
  const b = new GeoBuilder();
  b.box(0, 0, 0, 0.5, 0.16, 0.3, 0xffffff);
  return b.build();
}

export const _unused = THREE;
