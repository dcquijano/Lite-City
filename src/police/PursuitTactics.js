import { BOUNDS } from '../world/CityLayout.js';
import { clamp, dist2 } from '../utils/math.js';

const MARGIN = 20;

function clampWorld(out, x, z) {
  out.x = clamp(x, BOUNDS.west + MARGIN, BOUNDS.east - MARGIN);
  out.z = clamp(z, BOUNDS.north + MARGIN, BOUNDS.south - MARGIN);
  return out;
}

/**
 * Computes a coordinated pursuit destination into caller-owned `out` (`{ x, z, mode }`).
 * - Lead units chase directly.
 * - Intercept units (4+ stars) cut ahead of a moving player vehicle.
 * - Flank units (5+ stars) pinch laterally to box the player in.
 * - While searching (not seen), units fan out across search points near `lastKnown`.
 */
export function computePursuitTarget(out, {
  roleIndex = 0,
  stars = 1,
  seen = false,
  player,
  vehicle,
  lastKnown,
  searchPoint = null,
  maxSpeed = 28,
}) {
  if (!seen) {
    const target = searchPoint || lastKnown || player;
    out.mode = 'search';
    return clampWorld(out, target.x, target.z);
  }

  const pv = player?.inVehicle;
  const slot = ((roleIndex % 3) + 3) % 3;
  if (!pv || stars < 4 || slot === 0) {
    out.mode = 'lead';
    return clampWorld(out, player.x, player.z);
  }

  const vx = Number.isFinite(pv.vx) ? pv.vx : Math.sin(pv.yaw || 0) * (pv.speed || 0);
  const vz = Number.isFinite(pv.vz) ? pv.vz : Math.cos(pv.yaw || 0) * (pv.speed || 0);
  const speed = Math.hypot(vx, vz);

  if (slot === 1) {
    out.mode = 'intercept';
    if (speed < 3.5) return clampWorld(out, player.x, player.z);
    const d = Math.hypot(player.x - vehicle.x, player.z - vehicle.z);
    const leadT = clamp(d / Math.max(12, maxSpeed), 0.45, 2.2);
    return clampWorld(out, player.x + vx * leadT, player.z + vz * leadT);
  }

  // Slot 2: box-in / flanker at 5+ stars (falls back to direct chase at 4 stars).
  if (stars < 5) {
    out.mode = 'lead';
    return clampWorld(out, player.x, player.z);
  }
  out.mode = 'flank';
  const fx = speed > 1 ? vx / speed : Math.sin(pv.yaw || 0);
  const fz = speed > 1 ? vz / speed : Math.cos(pv.yaw || 0);
  const rx = -fz, rz = fx;
  const side = Math.floor(roleIndex / 3) % 2 === 0 ? 1 : -1;
  return clampWorld(out, player.x + fx * 6 + rx * side * 5.2, player.z + fz * 6 + rz * side * 5.2);
}

/**
 * Picks a dry street intersection within 1-2 blocks of `lastKnown` so searching patrol cars
 * sweep the surrounding area rather than piling onto a single coordinate.
 */
export function pickSearchNode(layout, lastKnown, slotIndex = 0, step = 0) {
  const origin = layout.nearestNode(lastKnown.x, lastKnown.z);
  if (!origin) return { x: lastKnown.x, z: lastKnown.z };
  const ring = [origin];
  const seenIds = new Set([origin.id]);
  for (let d = 0; d < 4; d++) {
    const n1 = layout.neighbor(origin, d);
    if (!n1 || seenIds.has(n1.id)) continue;
    seenIds.add(n1.id);
    if (layout.waterDepthAt(n1.x, n1.z) <= 0) ring.push(n1);
    for (let d2 = 0; d2 < 4; d2++) {
      const n2 = layout.neighbor(n1, d2);
      if (!n2 || seenIds.has(n2.id)) continue;
      seenIds.add(n2.id);
      if (dist2(n2.x, n2.z, lastKnown.x, lastKnown.z) <= 150 * 150 && layout.waterDepthAt(n2.x, n2.z) <= 0) {
        ring.push(n2);
      }
    }
  }
  const idx = ((slotIndex * 3 + step) % ring.length + ring.length) % ring.length;
  const chosen = ring[idx];
  return { x: chosen.x, z: chosen.z };
}

/**
 * Picks a dry, walkable point around `lastKnown` for a searching foot officer.
 */
export function pickFootSearchPoint(layout, lastKnown, slotIndex = 0, step = 0) {
  const baseAngle = slotIndex * 1.618 + step * 2.1;
  for (let attempt = 0; attempt < 8; attempt++) {
    const a = baseAngle + attempt * 0.785;
    const r = 10 + ((slotIndex + step + attempt) % 4) * 5;
    const x = clamp(lastKnown.x + Math.cos(a) * r, BOUNDS.west + MARGIN, BOUNDS.east - MARGIN);
    const z = clamp(lastKnown.z + Math.sin(a) * r, BOUNDS.north + MARGIN, BOUNDS.south - MARGIN);
    if (layout.waterDepthAt(x, z) <= 0 && !layout.insideBuilding(x, z, 0.8)) {
      return { x, z };
    }
  }
  return { x: lastKnown.x, z: lastKnown.z };
}
