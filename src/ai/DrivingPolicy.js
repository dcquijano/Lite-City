import { clamp } from '../utils/math.js';
import { traction } from '../vehicles/RoadDynamics.js';

// Ramp demand gradually so a change of hour never replaces a street at once.
export function trafficDemand(hour = 12) {
  const morning = clamp(Math.min(hour - 6, 10 - hour), 0, 1);
  const evening = clamp(Math.min(hour - 15.5, 19.5 - hour), 0, 1);
  const night = clamp(Math.max(6 - hour, (hour - 21) / 3), 0, 1);
  return 1 + .25 * (morning + evening) - .35 * night;
}

// Cars in a junction clear it. Cars approaching the stop line leave the
// crossing free, even on green, while a siren is approaching on either road.
export function sirenResponse(v, responders, dx, dz) {
  const { node } = v.aiData;
  let pullOver = false;
  for (const o of responders) {
    const ux = Math.sin(o.yaw), uz = Math.cos(o.yaw);
    const vx = v.x - o.x, vz = v.z - o.z;
    const along = vx * ux + vz * uz;
    if (along < -6 || along > 56) continue;
    if (Math.abs(ux * dx + uz * dz) > .87 && Math.abs(vx * dz - vz * dx) < 13) {
      pullOver = true;
      continue;
    }
    const nx = node.x - o.x, nz = node.z - o.z;
    const toNode = nx * ux + nz * uz;
    if (toNode > -8 && toNode < 43 && Math.abs(nx * uz - nz * ux) < 7) return 'wait';
  }
  return pullOver ? 'shoulder' : null;
}

// Leave a vehicle length beyond the far crosswalk before entering a junction.
// This prevents a backed-up turn or bus stop blocking the perpendicular road.
export function exitBlocked(v, vehicles) {
  const { exit, outDir } = v.aiData;
  const [dx, dz] = outDir;
  for (const o of vehicles) {
    if (o === v || !o.active || Math.abs(o.speed) > 2) continue;
    const x = o.x - exit.x, z = o.z - exit.z;
    const along = x * dx + z * dz;
    if (along < 0 || along > v.type.size[1] + o.type.size[1] / 2 + 3) continue;
    if (Math.abs(x * dz - z * dx) < (v.type.size[0] + o.type.size[0]) / 2 + .3) return true;
  }
  return false;
}

/** Decide once on entering a road segment, so a driver can signal and slow before turning. */
export function planExit(layout, node, direction, random = Math.random) {
  const straight = layout.neighbor(node, direction);
  const left = (direction + 3) % 4, right = (direction + 1) % 4;
  const leftWeight = layout.neighbor(node, left) ? 0.225 : 0;
  const rightWeight = layout.neighbor(node, right) ? 0.225 : 0;
  const choice = random() * (leftWeight + rightWeight + (straight ? 0.55 : 0));
  if (choice < leftWeight) return left;
  if (choice < leftWeight + rightWeight) return right;
  return direction;
}

export function turnSignal(incoming, outgoing) {
  if (incoming === outgoing) return 0;
  return (outgoing - incoming + 4) % 4 === 1 ? 1 : -1;
}

export const DRIVER_STYLES = {
  cautious:  { gapMult: 1.32, reactDelay: 0.34, turnSpeed: 5.4, cruiseMult: 0.88 },
  ordinary:  { gapMult: 1.0,  reactDelay: 0.2,  turnSpeed: 6.4, cruiseMult: 1.0 },
  impatient: { gapMult: 0.78, reactDelay: 0.1,  turnSpeed: 7.4, cruiseMult: 1.12 },
};

// A stopping envelope and a time headway. A moving leader can keep its pace
// without all following cars continually braking and accelerating.
export function followingSpeed(gap, leaderSpeed, wetness, fog, style = 'ordinary') {
  const st = DRIVER_STYLES[style] || DRIVER_STYLES.ordinary;
  const usable = Math.max(0, gap - 2.25 * st.gapMult);
  const headway = (1.1 + 0.65 * wetness + 0.55 * fog) * st.gapMult;
  const safe = Math.sqrt(leaderSpeed ** 2 + 2 * 6 * traction('asphalt', wetness) * usable);
  return Math.min(safe, usable / headway);
}

export function cruiseSpeed(speed, wetness, fog, storm, style = 'ordinary') {
  const st = DRIVER_STYLES[style] || DRIVER_STYLES.ordinary;
  return speed * st.cruiseMult * clamp(1 - 0.16 * wetness - 0.35 * fog - 0.16 * storm, 0.42, 1.12);
}

export function approachSpeed(distance, exitSpeed, wetness, storm = 0) {
  return Math.sqrt(exitSpeed ** 2 + 2 * 4.8 * traction('asphalt', clamp(wetness + storm * 0.25, 0, 1)) * Math.max(0, distance));
}

/**
 * True when a traffic car on a straight block may safely initiate an overtake around
 * a stopped obstruction (breakdown, crash, parked/abandoned car) or a noticeably slower
 * moving vehicle — never breaking normal standing queues or cutting off an angled player car.
 */
export function canOvertakeTarget(v, blocker, waitingForLight, along, desiredSpeed = v?.aiData?.cruise) {
  if (!blocker || waitingForLight || along <= 20) return false;
  const a = v.aiData;
  if (!a || a.mode !== 'lane' || a.pullingOver || a.breakdown || a.passing) return false;
  if (v.typeId === 'bus') return false;
  const bSpeed = blocker.speed || 0;
  if (Math.abs(bSpeed) < 1.2) {
    return !!(
      blocker.hazards
      || blocker.wrecked
      || blocker.aiData?.breakdown
      || blocker.aiData?.disabled
      || blocker.driver === null
    );
  }
  if (bSpeed >= 2.0 && along > 34 && a.d === a.dout && bSpeed < (desiredSpeed ?? a.cruise) - 2.4) {
    const aligned = Math.sin(blocker.yaw ?? v.yaw) * Math.sin(v.yaw) + Math.cos(blocker.yaw ?? v.yaw) * Math.cos(v.yaw);
    return aligned > 0.92;
  }
  return false;
}
