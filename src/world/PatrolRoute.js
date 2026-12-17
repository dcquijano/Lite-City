export const PATROL_PERIOD = 62;
const rate = 2 * Math.PI / PATROL_PERIOD;

// The tilted oval clears both piers and the offshore headland. Start the
// westbound pass above the palms in the harbor title shot.
export function posePatrol(group, time) {
  const phase = 0.62 + (time % PATROL_PERIOD) * rate;
  const x = -270 * Math.sin(phase), z = -185 * Math.cos(phase - 0.52);
  group.position.set(-65 + x, 26 + 10 * Math.sin(2 * phase), 475 + z);

  // Point the nose (+X) along the tangent. Project the horizontal acceleration
  // -rate² * (x, z) onto starboard (+Z) to bank into each turn.
  const vx = -270 * rate * Math.cos(phase);
  const vz = 185 * rate * Math.sin(phase - 0.52);
  const vy = 20 * rate * Math.cos(2 * phase);
  const speed = Math.hypot(vx, vz);
  const lateral = rate * rate * (vz * x - vx * z) / speed;
  group.rotation.set(Math.atan2(lateral, 9.81), Math.atan2(-vz, vx), Math.atan2(vy, speed), 'YZX');
}
