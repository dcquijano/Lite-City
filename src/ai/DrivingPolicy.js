import { clamp } from '../utils/math.js';
import { traction } from '../vehicles/RoadDynamics.js';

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

// A stopping envelope and a time headway. A moving leader can keep its pace
// without all following cars continually braking and accelerating.
export function followingSpeed(gap, leaderSpeed, wetness, fog) {
  const usable = Math.max(0, gap - 2.25);
  const headway = 1.1 + 0.65 * wetness + 0.55 * fog;
  const safe = Math.sqrt(leaderSpeed ** 2 + 2 * 6 * traction('asphalt', wetness) * usable);
  return Math.min(safe, usable / headway);
}

export function cruiseSpeed(speed, wetness, fog, storm) {
  return speed * clamp(1 - 0.16 * wetness - 0.35 * fog - 0.12 * storm, 0.46, 1);
}

export function approachSpeed(distance, exitSpeed, wetness) {
  return Math.sqrt(exitSpeed ** 2 + 2 * 4.8 * traction('asphalt', wetness) * Math.max(0, distance));
}
