import { clamp, lerp } from '../utils/math.js';
import { RAY_STATIC } from '../physics/PhysicsWorld.js';
import { traction } from './RoadDynamics.js';

const MAX_TRAVEL = 0.16;
const MIN_TRAVEL = -0.14;

/**
 * Allocates per-wheel suspension state (zero per-step allocations).
 * Matches the wheel layout created in Vehicle.js (axles x left/right or single).
 */
export function createSuspensionState(type) {
  const w = type.wheel;
  const axles = w.axles ?? 2;
  const wheels = [];
  for (let i = 0; i < axles; i++) {
    const pz = w.zf + (w.zr - w.zf) * i / (axles - 1);
    for (const px of w.single ? [0] : [w.x, -w.x]) {
      wheels.push({
        px,
        pz,
        front: i === 0,
        rear: i === axles - 1,
        groundY: 0.04,
        surface: 'asphalt',
        wetness: 0,
        compression: 0,
        vel: 0,
        load: 0.25,
        contact: true,
        wheelOffsetY: 0,
      });
    }
  }
  return {
    wheels,
    heave: 0,
    heaveVel: 0,
    pitch: 0,
    roll: 0,
    grade: 0,
    gripFactor: 1,
    groundedCount: wheels.length,
    avgWetness: 0,
    avgGroundY: 0.04,
  };
}

/**
 * Runs individual wheel ground probing, spring compression, damping,
 * weight transfer (accel/braking + cornering), and per-wheel grip aggregation.
 *
 * Notice Rapier's vehicle body locks Y translation and X/Z rotations so vehicles
 * stay rock-solid against city curbs without flipping; this solver computes true
 * per-wheel heights, spring compression and chassis attitude on top of the
 * Rapier body while feeding road grade and per-wheel tire grip back into physics.
 */
export function stepSuspension(susp, vehicle, layout, physics, env, dt, detailed = true, accLong = 0, accLat = 0) {
  const wheels = susp.wheels;
  const count = wheels.length;
  if (!count) return susp;

  const T = vehicle.type;
  const sy = Math.sin(vehicle.yaw);
  const cy = Math.cos(vehicle.yaw);
  const centerY = layout.groundY(vehicle.x, vehicle.z);
  const stiff = (T.suspStiff || 28) * 1.15;
  const dampK = (T.suspDamp || 5.5) * 1.15;
  const wheelbase = Math.max(0.8, Math.abs(T.wheel.zf - T.wheel.zr));
  const track = Math.max(0.5, (T.wheel.x || 0.4) * 2);

  // Longitudinal & lateral weight transfer (clamped to realistic street fractions)
  const longTransfer = clamp(-accLong * 0.018, -0.24, 0.24); // positive = rear squats, negative = nose dives
  const latTransfer = clamp(accLat * 0.022, -0.26, 0.26);

  let frontY = 0, frontN = 0, rearY = 0, rearN = 0;
  let leftComp = 0, leftN = 0, rightComp = 0, rightN = 0;
  let frontComp = 0, rearComp = 0;
  let totalGrip = 0, totalLoad = 0, totalWet = 0, totalGround = 0, grounded = 0;

  for (let i = 0; i < count; i++) {
    const wh = wheels[i];
    const wx = vehicle.x + sy * wh.pz + cy * wh.px;
    const wz = vehicle.z + cy * wh.pz - sy * wh.px;

    let gy = layout.groundY(wx, wz);
    // Optional short downward Rapier probe for player/nearby vehicles to feel curbs/bridges precisely
    if (detailed && physics && !vehicle.kinematic) {
      const hit = physics.raycast(wx, centerY + 0.65, wz, 0, -1, 0, 1.25, RAY_STATIC, vehicle.collider);
      if (hit && hit.ny > 0.55) {
        const hitY = (centerY + 0.65) - hit.t;
        if (Math.abs(hitY - gy) < 0.35) gy = Math.max(gy, hitY);
      }
    }

    const surf = layout.surfaceAt(wx, wz);
    const localWet = env?.localWetnessAt ? env.localWetnessAt(wx, wz) : (env?.wetF ?? 0);

    // Wheel vertical delta relative to chassis base height
    const relGround = clamp(gy - centerY, MIN_TRAVEL, MAX_TRAVEL);

    // Load shift onto this corner from acceleration/braking and turning
    const longBias = wh.front ? -longTransfer : wh.rear ? longTransfer : 0;
    const latBias = wh.px > 0 ? latTransfer : wh.px < 0 ? -latTransfer : 0;
    const cornerLoad = clamp((1 / count) * (1 + longBias + latBias), 0.05, 0.6);

    // Target compression = curb lift + dynamic weight transfer squat/dive + off-road washboard
    let washboard = 0;
    if ((surf === 'sand' || surf === 'grass') && Math.abs(vehicle.speed) > 2.5) {
      washboard = Math.sin((vehicle.game?.time || 0) * 24 + i * 1.9 + vehicle.id) * 0.028 * clamp(Math.abs(vehicle.speed) / 14, 0, 1);
    }
    const targetComp = clamp(relGround + (longBias + latBias) * 0.14 + washboard, MIN_TRAVEL, MAX_TRAVEL);

    // Spring-damper integration (clamped to fixed-step stability)
    const force = stiff * (targetComp - wh.compression) - dampK * wh.vel;
    wh.vel += force * dt;
    wh.compression = clamp(wh.compression + wh.vel * dt, MIN_TRAVEL, MAX_TRAVEL);

    // Contact check: wheel loses contact momentarily if ground drops sharply below travel
    wh.contact = (gy - centerY) >= MIN_TRAVEL - 0.04;
    wh.groundY = gy;
    wh.surface = surf;
    wh.wetness = localWet;
    wh.load = wh.contact ? cornerLoad : 0.02;
    // Tire sits on the local ground height without sinking into curbs
    wh.wheelOffsetY = clamp(lerp(wh.wheelOffsetY, relGround, clamp(dt * 24, 0, 1)), MIN_TRAVEL, MAX_TRAVEL);

    if (wh.contact) grounded++;
    const wGrip = traction(surf, localWet);
    totalGrip += wGrip * wh.load;
    totalLoad += wh.load;
    totalWet += localWet;
    totalGround += gy;

    if (wh.front) { frontY += gy; frontN++; frontComp += wh.compression; }
    if (wh.rear) { rearY += gy; rearN++; rearComp += wh.compression; }
    if (wh.px > 0.01) { leftComp += wh.compression; leftN++; }
    else if (wh.px < -0.01) { rightComp += wh.compression; rightN++; }
  }

  susp.groundedCount = grounded;
  susp.avgWetness = totalWet / count;
  susp.avgGroundY = totalGround / count;

  const avgFrontY = frontN ? frontY / frontN : centerY;
  const avgRearY = rearN ? rearY / rearN : centerY;
  susp.grade = clamp(Math.atan2(avgFrontY - avgRearY, wheelbase), -0.35, 0.35);

  const avgComp = (frontComp / Math.max(1, frontN) + rearComp / Math.max(1, rearN)) * 0.5;
  susp.heave = clamp(avgComp * 0.55, -0.1, 0.12);

  // Chassis pitch from front/rear compression difference (positive = nose up)
  const pitchFromWheels = ((rearComp / Math.max(1, rearN)) - (frontComp / Math.max(1, frontN))) / wheelbase;
  susp.pitch = clamp(pitchFromWheels * 0.85, -0.085, 0.085);

  // Chassis roll from left/right compression difference (mounting a curb on one side tilts the car!)
  const rollFromWheels = (leftN && rightN)
    ? ((rightComp / rightN) - (leftComp / leftN)) / track
    : 0;
  susp.roll = clamp(rollFromWheels * 0.9, -0.15, 0.15);

  // Per-wheel weighted grip normalized relative to dry asphalt
  const weightedGrip = totalLoad > 0 ? totalGrip / totalLoad : 1;
  const baseGrip = traction(layout.surfaceAt(vehicle.x, vehicle.z), susp.avgWetness);
  susp.gripFactor = clamp(weightedGrip / Math.max(0.25, baseGrip), 0.45, 1.15) * (grounded > 0 ? clamp(0.45 + 0.55 * (grounded / count), 0.45, 1) : 0.25);

  return susp;
}
