import { clamp, lerp } from '../utils/math.js';

/**
 * Per-vehicle drivetrain profiles: RPM range, torque curve control points,
 * forward/reverse gear ratios, final drive, shift timing, engine braking,
 * fuel tank capacity and thermal properties.
 */
const DEFAULT_CURVE = [0.56, 0.72, 0.88, 0.98, 1.0, 0.94, 0.84, 0.72];

export const DRIVETRAIN_PROFILES = {
  sedan: {
    idleRpm: 820, redlineRpm: 6800,
    gears: [3.48, 2.08, 1.42, 1.04, 0.82, 0.67],
    reverseRatio: 3.25, finalDrive: 3.72,
    shiftTime: 0.16, upshiftFull: 0.89, upshiftLight: 0.56, downshiftBase: 0.34, kickdownRpm: 0.64,
    engineBrake: 2.35, coastDecel: 0.9,
    torqueCurve: [0.55, 0.74, 0.9, 0.98, 1.0, 0.95, 0.85, 0.74],
    fuelCapacity: 55, fuelBurn: 0.036, normalTemp: 90, overheatTemp: 116,
  },
  sports: {
    idleRpm: 980, redlineRpm: 8200,
    gears: [3.26, 2.12, 1.52, 1.14, 0.89, 0.72],
    reverseRatio: 3.1, finalDrive: 3.42,
    shiftTime: 0.095, upshiftFull: 0.92, upshiftLight: 0.6, downshiftBase: 0.38, kickdownRpm: 0.68,
    engineBrake: 2.8, coastDecel: 1.0,
    torqueCurve: [0.48, 0.64, 0.82, 0.94, 1.0, 0.99, 0.94, 0.86],
    fuelCapacity: 58, fuelBurn: 0.048, normalTemp: 93, overheatTemp: 118,
  },
  spider: {
    idleRpm: 940, redlineRpm: 7800,
    gears: [3.32, 2.1, 1.48, 1.1, 0.86, 0.7],
    reverseRatio: 3.15, finalDrive: 3.55,
    shiftTime: 0.11, upshiftFull: 0.91, upshiftLight: 0.58, downshiftBase: 0.36, kickdownRpm: 0.66,
    engineBrake: 2.6, coastDecel: 0.95,
    torqueCurve: [0.5, 0.68, 0.86, 0.96, 1.0, 0.97, 0.9, 0.81],
    fuelCapacity: 52, fuelBurn: 0.044, normalTemp: 92, overheatTemp: 117,
  },
  volta: {
    idleRpm: 900, redlineRpm: 7600,
    gears: [3.36, 2.09, 1.46, 1.08, 0.84, 0.69],
    reverseRatio: 3.2, finalDrive: 3.58,
    shiftTime: 0.12, upshiftFull: 0.9, upshiftLight: 0.58, downshiftBase: 0.36, kickdownRpm: 0.66,
    engineBrake: 2.55, coastDecel: 0.95,
    torqueCurve: [0.62, 0.8, 0.94, 1.0, 0.99, 0.94, 0.86, 0.78],
    fuelCapacity: 54, fuelBurn: 0.04, normalTemp: 90, overheatTemp: 116,
  },
  summit: {
    idleRpm: 740, redlineRpm: 6000,
    gears: [3.75, 2.25, 1.5, 1.08, 0.84, 0.68],
    reverseRatio: 3.4, finalDrive: 3.88,
    shiftTime: 0.2, upshiftFull: 0.86, upshiftLight: 0.54, downshiftBase: 0.33, kickdownRpm: 0.6,
    engineBrake: 2.4, coastDecel: 0.85,
    torqueCurve: [0.68, 0.86, 0.98, 1.0, 0.94, 0.84, 0.72, 0.62],
    fuelCapacity: 74, fuelBurn: 0.046, normalTemp: 91, overheatTemp: 116,
  },
  police: {
    idleRpm: 840, redlineRpm: 7000,
    gears: [3.44, 2.08, 1.44, 1.06, 0.82, 0.66],
    reverseRatio: 3.25, finalDrive: 3.52,
    shiftTime: 0.13, upshiftFull: 0.9, upshiftLight: 0.57, downshiftBase: 0.35, kickdownRpm: 0.66,
    engineBrake: 2.6, coastDecel: 0.95,
    torqueCurve: [0.62, 0.8, 0.94, 1.0, 0.98, 0.92, 0.84, 0.74],
    fuelCapacity: 68, fuelBurn: 0.045, normalTemp: 92, overheatTemp: 118,
  },
  pickup: {
    idleRpm: 700, redlineRpm: 5600,
    gears: [3.9, 2.32, 1.54, 1.08, 0.82],
    reverseRatio: 3.55, finalDrive: 4.1,
    shiftTime: 0.22, upshiftFull: 0.85, upshiftLight: 0.52, downshiftBase: 0.32, kickdownRpm: 0.58,
    engineBrake: 2.5, coastDecel: 0.88,
    torqueCurve: [0.74, 0.9, 1.0, 0.98, 0.9, 0.78, 0.66, 0.56],
    fuelCapacity: 82, fuelBurn: 0.052, normalTemp: 90, overheatTemp: 116,
  },
  motorcycle: {
    idleRpm: 1250, redlineRpm: 11600,
    gears: [2.85, 2.02, 1.58, 1.28, 1.08, 0.94],
    reverseRatio: 2.9, finalDrive: 3.9,
    shiftTime: 0.08, upshiftFull: 0.92, upshiftLight: 0.6, downshiftBase: 0.38, kickdownRpm: 0.68,
    engineBrake: 3.1, coastDecel: 1.05,
    torqueCurve: [0.44, 0.58, 0.74, 0.88, 0.98, 1.0, 0.95, 0.86],
    fuelCapacity: 18, fuelBurn: 0.018, normalTemp: 89, overheatTemp: 115,
  },
  bus: {
    idleRpm: 620, redlineRpm: 3400,
    gears: [4.2, 2.58, 1.72, 1.2, 0.88],
    reverseRatio: 3.9, finalDrive: 4.45,
    shiftTime: 0.28, upshiftFull: 0.84, upshiftLight: 0.54, downshiftBase: 0.32, kickdownRpm: 0.56,
    engineBrake: 2.9, coastDecel: 0.95,
    torqueCurve: [0.78, 0.94, 1.0, 0.96, 0.88, 0.76, 0.64, 0.52],
    fuelCapacity: 190, fuelBurn: 0.095, normalTemp: 88, overheatTemp: 114,
  },
  ambulance: {
    idleRpm: 680, redlineRpm: 4600,
    gears: [3.95, 2.38, 1.58, 1.12, 0.84],
    reverseRatio: 3.6, finalDrive: 4.15,
    shiftTime: 0.23, upshiftFull: 0.86, upshiftLight: 0.55, downshiftBase: 0.33, kickdownRpm: 0.58,
    engineBrake: 2.7, coastDecel: 0.9,
    torqueCurve: [0.75, 0.92, 1.0, 0.96, 0.88, 0.78, 0.66, 0.56],
    fuelCapacity: 115, fuelBurn: 0.068, normalTemp: 90, overheatTemp: 116,
  },
  firetruck: {
    idleRpm: 640, redlineRpm: 3600,
    gears: [4.15, 2.52, 1.68, 1.18, 0.86],
    reverseRatio: 3.85, finalDrive: 4.35,
    shiftTime: 0.27, upshiftFull: 0.84, upshiftLight: 0.54, downshiftBase: 0.32, kickdownRpm: 0.56,
    engineBrake: 2.9, coastDecel: 0.95,
    torqueCurve: [0.78, 0.94, 1.0, 0.96, 0.88, 0.76, 0.64, 0.54],
    fuelCapacity: 170, fuelBurn: 0.088, normalTemp: 90, overheatTemp: 116,
  },
  towtruck: {
    idleRpm: 650, redlineRpm: 3800,
    gears: [4.1, 2.48, 1.66, 1.16, 0.86],
    reverseRatio: 3.8, finalDrive: 4.3,
    shiftTime: 0.26, upshiftFull: 0.84, upshiftLight: 0.54, downshiftBase: 0.32, kickdownRpm: 0.56,
    engineBrake: 2.8, coastDecel: 0.92,
    torqueCurve: [0.78, 0.94, 1.0, 0.95, 0.87, 0.75, 0.64, 0.52],
    fuelCapacity: 150, fuelBurn: 0.078, normalTemp: 90, overheatTemp: 116,
  },
  swat: {
    idleRpm: 680, redlineRpm: 4400,
    gears: [3.95, 2.38, 1.58, 1.12, 0.84],
    reverseRatio: 3.6, finalDrive: 4.2,
    shiftTime: 0.23, upshiftFull: 0.86, upshiftLight: 0.55, downshiftBase: 0.33, kickdownRpm: 0.58,
    engineBrake: 2.75, coastDecel: 0.9,
    torqueCurve: [0.76, 0.92, 1.0, 0.96, 0.88, 0.78, 0.66, 0.56],
    fuelCapacity: 130, fuelBurn: 0.074, normalTemp: 91, overheatTemp: 118,
  },
  tank: {
    idleRpm: 580, redlineRpm: 2800,
    gears: [4.6, 2.85, 1.85, 1.25],
    reverseRatio: 4.1, finalDrive: 4.6,
    shiftTime: 0.3, upshiftFull: 0.84, upshiftLight: 0.56, downshiftBase: 0.34, kickdownRpm: 0.56,
    engineBrake: 3.4, coastDecel: 1.2,
    torqueCurve: [0.82, 0.96, 1.0, 0.96, 0.88, 0.78, 0.68, 0.58],
    fuelCapacity: 420, fuelBurn: 0.19, normalTemp: 92, overheatTemp: 122,
  },
};

export function drivetrainProfile(typeId) {
  return DRIVETRAIN_PROFILES[typeId] || DRIVETRAIN_PROFILES.sedan;
}

/** Smoothly evaluates normalized engine torque [0..1] across normalized RPM [0..1]. */
export function evaluateTorqueCurve(profile, rpmNorm) {
  const curve = profile.torqueCurve || DEFAULT_CURVE;
  const n = curve.length - 1;
  const scaled = clamp(rpmNorm, 0, 1) * n;
  const idx = Math.min(n - 1, Math.floor(scaled));
  const frac = scaled - idx;
  return lerp(curve[idx], curve[idx + 1], frac);
}

/** Allocates a reusable drivetrain state for a vehicle (zero per-step allocations). */
export function createDrivetrainState(type) {
  const p = drivetrainProfile(type?.id);
  return {
    rpm: p.idleRpm,
    rpmNorm: 0,
    redlineRpm: p.redlineRpm,
    idleRpm: p.idleRpm,
    gear: 1, // 1..N or 'R'
    targetGear: 1,
    shiftT: 0,
    shiftDur: p.shiftTime,
    shifting: false,
    shiftCount: 0,
    lastShiftDir: 0, // +1 upshift, -1 downshift
    shiftCooldown: 0,
    load: 0,
    torque: 0,
    engineBrakeForce: 0,
    wheelRpm: 0,
    fuel: p.fuelCapacity,
    fuelMax: p.fuelCapacity,
    engineTemp: 76,
    overheating: false,
    outOfFuel: false,
    grade: 0,
  };
}

/** Resets fuel, temperature and transmission state (used on repair / respawn / reset). */
export function resetDrivetrainState(state, type, { keepFuel = false } = {}) {
  const p = drivetrainProfile(type?.id);
  state.rpm = p.idleRpm;
  state.rpmNorm = 0;
  state.redlineRpm = p.redlineRpm;
  state.idleRpm = p.idleRpm;
  state.gear = 1;
  state.targetGear = 1;
  state.shiftT = 0;
  state.shiftDur = p.shiftTime;
  state.shifting = false;
  state.lastShiftDir = 0;
  state.shiftCooldown = 0;
  state.load = 0;
  state.torque = 0;
  state.engineBrakeForce = 0;
  state.wheelRpm = 0;
  state.fuelMax = p.fuelCapacity;
  if (!keepFuel) state.fuel = p.fuelCapacity;
  state.engineTemp = 78;
  state.overheating = false;
  state.outOfFuel = state.fuel <= 0.01;
  state.grade = 0;
  return state;
}

/**
 * Computes wheel-driven engine RPM for a given forward speed (m/s) and gear ratio.
 * Scales final drive cleanly against the vehicle's tuned maxSpeed so top gear
 * approaches redline near maxSpeed even with Stage 1 / Stage 2 engine tunes.
 */
export function coupledRpmForGear(profile, wheelRadius, maxSpeed, speed, gear) {
  const topRatio = profile.gears[profile.gears.length - 1];
  const r = Math.max(0.2, wheelRadius || 0.34);
  const maxWheelRpm = (Math.max(10, maxSpeed) / (2 * Math.PI * r)) * 60;
  // Calibrate effective final drive so top gear reaches ~94% redline at maxSpeed.
  const effectiveFinal = (profile.redlineRpm * 0.94) / Math.max(1, maxWheelRpm * topRatio);
  const ratio = gear === 'R' ? profile.reverseRatio : profile.gears[clamp((gear | 0) - 1, 0, profile.gears.length - 1)];
  const wheelRpm = (Math.abs(speed) / (2 * Math.PI * r)) * 60;
  return {
    rpm: wheelRpm * ratio * effectiveFinal,
    ratio,
    effectiveFinal,
    wheelRpm,
  };
}

/**
 * Advances engine RPM, automatic gearbox, shift delay, torque output, engine braking,
 * fuel consumption and coolant temperature in the fixed 60 Hz physics step.
 * Returns longitudinal drive acceleration (m/s^2) and engine braking deceleration (m/s^2).
 */
export function stepDrivetrain(state, type, controls, forward, grip, health, dt, grade = 0, infiniteFuel = false) {
  const profile = drivetrainProfile(type.id);
  const span = Math.max(500, profile.redlineRpm - profile.idleRpm);
  const wheelR = type.wheel?.r || 0.34;
  const maxSpeed = type.maxSpeed || 39;
  const throttle = clamp(controls.throttle || 0, 0, 1);
  const brake = clamp(controls.brake || 0, 0, 1);
  const handbrake = !!controls.handbrake;
  const speed = Math.abs(forward);
  const numGears = profile.gears.length;

  state.grade = clamp(grade, -0.35, 0.35);
  state.redlineRpm = profile.redlineRpm;
  state.idleRpm = profile.idleRpm;

  // Fuel check
  state.outOfFuel = !infiniteFuel && state.fuel <= 0.001;
  const fuelFactor = state.outOfFuel ? 0.12 : 1; // limp crawl if dry so player is never hard-stuck
  const tempFactor = state.overheating ? 0.72 : 1;
  const healthFactor = health < 0.3 ? 0.78 : 1;

  // Reverse vs forward gear selection
  const wantReverse = forward < -0.25 || (brake > 0.1 && throttle <= 0.05 && forward <= 0.15 && !handbrake);
  if (wantReverse) {
    if (state.gear !== 'R') {
      state.gear = 'R';
      state.targetGear = 'R';
      state.shifting = false;
      state.shiftT = 0;
      state.shiftCount++;
      state.lastShiftDir = -1;
    }
  } else if (state.gear === 'R' && (throttle > 0.05 || forward > 0.15)) {
    state.gear = 1;
    state.targetGear = 1;
    state.shifting = false;
    state.shiftT = 0;
    state.shiftCount++;
    state.lastShiftDir = 1;
  }

  // Advance active shift timer
  if (state.shiftCooldown > 0) state.shiftCooldown = Math.max(0, state.shiftCooldown - dt);
  if (state.shifting) {
    state.shiftT -= dt;
    if (state.shiftT <= 0) {
      state.shifting = false;
      state.shiftT = 0;
      state.gear = state.targetGear;
    }
  }

  const activeGear = state.shifting ? state.targetGear : state.gear;
  const coupled = coupledRpmForGear(profile, wheelR, maxSpeed, forward, activeGear);
  state.wheelRpm = coupled.wheelRpm;

  // Clutch engagement at low speed lets the engine rev smoothly off the line without stalling.
  const launchClutch = clamp(speed / 3.2, 0, 1);
  const freeRevTarget = profile.idleRpm + throttle * span * 0.42;
  let targetRpm = Math.max(profile.idleRpm, lerp(freeRevTarget, coupled.rpm, launchClutch));

  // If reversing under throttle, rev smoothly with reverse speed
  if (activeGear === 'R') {
    const revInput = brake > 0 && !throttle ? brake : 0;
    targetRpm = Math.max(profile.idleRpm, coupled.rpm + revInput * span * 0.18 * (1 - launchClutch));
  }

  // Automatic transmission shift logic (only when in forward gears and not mid-shift)
  if (!state.shifting && activeGear !== 'R' && !handbrake) {
    const curRpmNorm = clamp((coupled.rpm - profile.idleRpm) / span, 0, 1.15);
    const upThreshold = lerp(profile.upshiftLight, profile.upshiftFull, throttle);
    const downThreshold = throttle > 0.72
      ? profile.kickdownRpm + Math.max(0, state.grade) * 0.6
      : profile.downshiftBase + Math.max(0, state.grade) * 0.35;

    if (activeGear < numGears && throttle > 0.08 && curRpmNorm >= upThreshold && state.shiftCooldown <= 0 && speed > 4.5) {
      const nextGear = activeGear + 1;
      const nextCoupled = coupledRpmForGear(profile, wheelR, maxSpeed, forward, nextGear);
      state.targetGear = nextGear;
      state.gear = nextGear;
      state.shifting = true;
      state.shiftDur = profile.shiftTime;
      state.shiftT = profile.shiftTime;
      state.shiftCooldown = profile.shiftTime + 0.24;
      state.shiftCount++;
      state.lastShiftDir = 1;
      // Pull RPM immediately toward the lower post-upshift RPM so tachometer & audio drop in lockstep.
      targetRpm = Math.max(profile.idleRpm, nextCoupled.rpm);
    } else if (activeGear > 1 && state.shiftCooldown <= 0) {
      const lowerGear = activeGear - 1;
      const lowerCoupled = coupledRpmForGear(profile, wheelR, maxSpeed, forward, lowerGear);
      const lowerNorm = (lowerCoupled.rpm - profile.idleRpm) / span;
      const needKickdown = throttle > 0.72 && curRpmNorm < downThreshold && lowerNorm < 0.86;
      const needCoastDown = curRpmNorm < profile.downshiftBase && lowerNorm < 0.76;
      if (needKickdown || needCoastDown) {
        state.targetGear = lowerGear;
        state.gear = lowerGear;
        state.shifting = true;
        state.shiftDur = profile.shiftTime * 0.85;
        state.shiftT = state.shiftDur;
        state.shiftCooldown = state.shiftDur + 0.22;
        state.shiftCount++;
        state.lastShiftDir = -1;
        targetRpm = Math.min(profile.redlineRpm * 0.96, Math.max(profile.idleRpm, lowerCoupled.rpm));
      }
    }
  }

  // Smooth RPM response (faster drop on upshift, brisk rev-match on downshift)
  const rpmRate = state.shifting ? (state.lastShiftDir > 0 ? 18 : 22) : (throttle > 0.05 ? 14 : 9);
  state.rpm += (clamp(targetRpm, profile.idleRpm * 0.92, profile.redlineRpm * 1.03) - state.rpm) * (1 - Math.exp(-rpmRate * dt));
  state.rpmNorm = clamp((state.rpm - profile.idleRpm) / span, 0, 1);

  // Torque & wheel drive acceleration
  const curveVal = evaluateTorqueCurve(profile, state.rpmNorm);
  const torqueCut = state.shifting ? (state.lastShiftDir > 0 ? 0.14 : 0.35) : 1;
  // Ratio advantage gives snappy low-gear launch while preserving tuned accel feel
  const gearRatio = activeGear === 'R' ? profile.reverseRatio : profile.gears[clamp((activeGear | 0) - 1, 0, numGears - 1)];
  const gearAdvantage = clamp(0.58 + (gearRatio / profile.gears[0]) * 0.64, 0.52, 1.24);
  const revLimiter = state.rpm > profile.redlineRpm * 0.995 ? 0.15 : 1;

  const effectiveThrottle = activeGear === 'R' ? (brake > 0 && !throttle ? brake : 0) : throttle;
  const load = clamp(effectiveThrottle * (0.45 + 0.55 * curveVal) + Math.max(0, state.grade) * 1.4, 0, 1);
  state.load = load;
  state.torque = curveVal * torqueCut * revLimiter;

  // Longitudinal drive acceleration (m/s^2), calibrated to vehicle's base type.accel
  const driveAccel = type.accel * effectiveThrottle * (0.48 + 0.68 * curveVal) * gearAdvantage
    * torqueCut * revLimiter * fuelFactor * tempFactor * healthFactor
    * Math.min(1.18, 1.15 * grip);

  // Engine braking when off-throttle in gear (stronger in lower gears & higher RPM)
  const offThrottle = activeGear !== 'R' && throttle < 0.04 && forward > 0.4;
  const engineBrake = offThrottle
    ? profile.engineBrake * (0.28 + 0.72 * state.rpmNorm) * (0.55 + 0.45 * (gearRatio / profile.gears[0]))
    : 0;
  state.engineBrakeForce = engineBrake;

  // Gravity component along road grade (uphill resists forward motion, downhill aids)
  const gradeAccel = -9.81 * Math.sin(state.grade);

  // Fuel consumption (liters/sec)
  if (!infiniteFuel && state.fuel > 0) {
    const burn = profile.fuelBurn * (0.08 + 0.35 * state.rpmNorm + 0.85 * load * (0.35 + 0.65 * state.rpmNorm));
    state.fuel = Math.max(0, state.fuel - burn * dt);
  }

  // Engine temperature (°C)
  const ambient = 24;
  const heatIn = (0.35 + 1.55 * load * (0.4 + 0.9 * state.rpmNorm) + (state.rpmNorm > 0.86 ? 1.4 : 0))
    * (health < 0.45 ? 1.55 : 1.0);
  const airflow = 0.45 + clamp(speed / 28, 0, 1.4);
  const targetTemp = clamp(
    profile.normalTemp - 8 + heatIn * 14.5 / airflow + (health < 0.3 ? 16 : 0),
    ambient,
    profile.overheatTemp + 8,
  );
  const thermalRate = targetTemp > state.engineTemp ? 0.055 : 0.095 * airflow;
  state.engineTemp += (targetTemp - state.engineTemp) * (1 - Math.exp(-thermalRate * dt));
  if (state.engineTemp >= profile.overheatTemp) state.overheating = true;
  else if (state.engineTemp <= profile.overheatTemp - 8) state.overheating = false;

  return {
    driveAccel,
    engineBrake,
    gradeAccel,
    torqueCut,
  };
}
