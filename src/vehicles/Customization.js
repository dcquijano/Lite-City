import { GeoBuilder } from '../utils/GeoBuilder.js';
import { clamp } from '../utils/math.js';

export const PAINT_SWATCHES = [
  0xc0392b, // crimson
  0x1e5aa8, // coastal blue
  0xf2b705, // harbor gold
  0x1d232c, // obsidian
  0xf1f4f8, // pearl white
  0x16a085, // seafoam teal
  0xe85d26, // sunset orange
  0x7b3fa8, // midnight violet
];

export const SPOILER_STYLES = ['none', 'street', 'gt'];
export const RIM_STYLES = ['stock', 'chrome', 'gold', 'dark'];
export const RIM_COLORS = {
  stock: null,
  chrome: 0xdce4ee,
  gold: 0xd9a834,
  dark: 0x22262e,
};

export const DEFAULT_UPGRADES = Object.freeze({
  engine: 0,
  brakes: 0,
  tires: 0,
  spoiler: 'none',
  rims: 'stock',
});

export function normalizeUpgrades(raw) {
  const u = raw && typeof raw === 'object' ? raw : {};
  return {
    engine: clamp(Math.round(Number(u.engine) || 0), 0, 2),
    brakes: clamp(Math.round(Number(u.brakes) || 0), 0, 1),
    tires: clamp(Math.round(Number(u.tires) || 0), 0, 1),
    spoiler: SPOILER_STYLES.includes(u.spoiler) ? u.spoiler : 'none',
    rims: RIM_STYLES.includes(u.rims) ? u.rims : 'stock',
  };
}

/** True when a vehicle type can mount a rear trunk spoiler. */
export function supportsSpoiler(type) {
  if (!type || type.tracked) return false;
  return !['motorcycle', 'bus', 'swat', 'ambulance', 'tank'].includes(type.id);
}

/**
 * Returns a tuned copy of vehicle performance parameters without mutating VEHICLE_TYPES.
 * Reuses caller-supplied `out` object to avoid per-frame allocations.
 */
export function applyPerformanceSpec(out, type, upgrades) {
  const eng = upgrades?.engine || 0;
  const brk = upgrades?.brakes || 0;
  const speedMult = 1 + eng * 0.1;
  const accelMult = 1 + eng * 0.12;
  const brakeMult = 1 + brk * 0.18;
  const gripMult = 1 + brk * 0.1;
  out.id = type.id;
  out.maxSpeed = type.maxSpeed * speedMult;
  out.accel = type.accel * accelMult;
  out.brake = type.brake * brakeMult;
  out.reverse = type.reverse * speedMult;
  out.turn = type.turn;
  out.grip = type.grip * gripMult;
  out.driftGrip = type.driftGrip;
  out.tracked = !!type.tracked;
  out.wheel = type.wheel;
  return out;
}

/** Builds a procedural rear spoiler sized to the vehicle's body dimensions. */
export function spoilerGeometry(type, style, wingColor = null) {
  if (!supportsSpoiler(type) || style === 'none') return null;
  const [w, len] = type.size;
  const b = new GeoBuilder();
  const gt = style === 'gt';
  const deckY = type.id === 'pickup' ? 1.12 : type.id === 'summit' ? 1.48 : 0.96;
  const rearZ = -len * 0.44;
  const span = w * (gt ? 0.96 : 0.86);
  const strutH = gt ? 0.34 : 0.16;
  const strutX = span * 0.34;
  const accent = 0x1c2028;

  for (const s of [-1, 1]) {
    b.box(s * strutX, deckY, rearZ, 0.06, strutH, 0.22, accent);
  }
  b.box(0, deckY + strutH, rearZ - (gt ? 0.04 : 0), span, 0.06, gt ? 0.32 : 0.22, wingColor ?? (gt ? 0x22262e : 0xf0f4f8));
  if (gt) {
    for (const s of [-1, 1]) {
      b.box(s * (span / 2 + 0.02), deckY + strutH - 0.06, rearZ - 0.04, 0.04, 0.24, 0.38, wingColor ?? accent);
    }
  }
  return b.build();
}
