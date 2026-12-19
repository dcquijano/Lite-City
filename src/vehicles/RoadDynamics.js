import { clamp, damp, lerp } from '../utils/math.js';
import { stepDrivetrain } from './Drivetrain.js';

// Use retained surface moisture, including the minutes after a shower.
// Entries are [dry traction, wet traction, rolling resistance].
const SURFACES = {
  asphalt: [1, 0.69, 1],
  concrete: [0.96, 0.66, 1.1],
  wood: [0.88, 0.52, 1.25],
  sand: [0.69, 0.63, 2.45],
  grass: [0.76, 0.48, 2],
  water: [0.46, 0.35, 3],
};

export function traction(surface, wetness) {
  const [dry, wet] = SURFACES[surface] || SURFACES.asphalt;
  return lerp(dry, wet, clamp(wetness, 0, 1));
}

/**
 * One fixed step in vehicle-local space. Rapier resolves world contacts separately.
 * Optional `drivetrain` enables real RPM, torque curves, gear ratios, shift delay,
 * engine braking, uphill grade load, fuel consumption and engine temperature.
 */
export function integrateDrive(
  out,
  type,
  controls,
  forward,
  lateral,
  yawRate,
  surface,
  wetness,
  health,
  dt,
  flat = 0,
  pull = 0,
  drivetrain = null,
  options = null,
) {
  // Each shredded tire costs speed, traction and acceleration, and the car drags toward its bad side.
  const flatF = clamp(flat, 0, 4) / 4;
  const wheelGripMult = options?.wheelGrip ?? 1;
  const grip = traction(surface, wetness) * (1 - 0.3 * flatF) * clamp(wheelGripMult, 0.45, 1.15);
  const resistance = (SURFACES[surface] || SURFACES.asphalt)[2];
  const { throttle, brake } = controls;
  const handbrake = controls.handbrake;
  const steer = flatF ? clamp(controls.steer + pull * flatF * Math.min(1, Math.abs(forward) / 8), -1, 1) : controls.steer;
  const max = type.maxSpeed * (health < 0.3 ? 0.78 : 1) * (1 - 0.62 * flatF)
    * (resistance >= 2 ? (type.id === 'pickup' ? 0.92 : 0.76) : 1);
  const speed = Math.abs(forward);
  // Longitudinal braking and cornering share the available tire force.
  const stopping = (brake && forward > 0) || (throttle && forward < 0);
  const brakeForce = stopping ? type.brake * (forward > 0 ? brake : throttle) : 0;
  const demand = handbrake ? 1 : brakeForce / type.brake;

  const grade = options?.grade ?? 0;
  const realistic = drivetrain && options?.handlingMode !== 'arcade';
  const dtRes = drivetrain
    ? stepDrivetrain(drivetrain, type, controls, forward, grip, health, dt, grade, !!options?.infiniteFuel)
    : null;

  let next = forward;
  if (stopping || handbrake) {
    next -= Math.sign(next) * Math.min(speed, Math.max(brakeForce, handbrake ? type.brake * 0.82 : 0) * grip * dt);
  } else if (throttle > 0 && speed < max) {
    if (realistic) {
      const speedHeadroom = clamp(1.12 - (speed / max) * 0.9, 0.08, 1.15);
      next += (dtRes.driveAccel * speedHeadroom + dtRes.gradeAccel * 0.55) * dt;
      if (next < 0 && forward >= 0) next = 0;
    } else {
      next += type.accel * throttle * Math.min(1.15 - speed / max * 0.95, 1.15 * grip) * dt;
    }
  } else if (brake > 0 && !throttle) {
    const revFactor = realistic && drivetrain.outOfFuel ? 0.25 : 1;
    next -= type.accel * 0.65 * brake * grip * revFactor * Math.max(0, 1 - speed / type.reverse) * dt;
  } else if (!throttle) {
    const aeroRolling = 1.45 * resistance + speed * 0.055;
    const engBrake = realistic ? dtRes.engineBrake * 0.65 : 0;
    const totalDrag = aeroRolling + engBrake;
    next -= Math.sign(next) * Math.min(speed, totalDrag * dt);
    if (realistic && Math.abs(dtRes.gradeAccel) > 0.05 && speed > 0.2) {
      next += dtRes.gradeAccel * 0.4 * dt;
    }
  }
  if (next > max) next = damp(next, max, 1.4, dt);

  const slip = clamp(Math.abs(lateral) / 6.5, 0, 1);
  const cornerGrip = lerp(type.grip, type.driftGrip * 1.65, slip * 0.55);
  const lateralRate = handbrake ? type.driftGrip : cornerGrip * (1 - 0.32 * demand);
  const low = Math.min(1, Math.abs(next) / 3.5);
  const high = 1 - 0.58 * Math.min(1, speed / type.maxSpeed);
  const steerGrip = lerp(1, Math.sqrt(grip), Math.min(speed / 12, 1));
  // Approximate a friction circle. At speed, applying full steering cannot
  // instantly turn a car as tightly as it can turn at a walking pace.
  const maxYaw = 1.22 * type.brake * grip * (1 - 0.32 * demand) / Math.max(1, speed);
  // Counter-rotating tracks let the hull pivot even with no forward input.
  const steering = type.tracked ? (next < -0.1 ? -1 : 1) : low * Math.sign(next);
  const requested = -steer * type.turn * steering * high * steerGrip;
  const yaw = clamp(requested, -maxYaw, maxYaw);
  out.forward = next;
  out.lateral = lateral * Math.exp(-lateralRate * grip * dt);
  out.yawRate = damp(yawRate, yaw * (handbrake && speed > 6 ? 1.55 : 1), handbrake ? 8.5 : 12.5, dt);
  out.braking = !!(stopping || handbrake);
  if (drivetrain) {
    out.rpm = drivetrain.rpm;
    out.rpmNorm = drivetrain.rpmNorm;
    out.gear = drivetrain.gear;
    out.load = drivetrain.load;
    out.shifting = drivetrain.shifting;
  }
  return out;
}
