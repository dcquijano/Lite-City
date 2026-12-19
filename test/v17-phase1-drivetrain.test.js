import test from 'node:test';
import assert from 'node:assert/strict';
import { integrateDrive } from '../src/vehicles/RoadDynamics.js';
import { createDrivetrainState, evaluateTorqueCurve, drivetrainProfile } from '../src/vehicles/Drivetrain.js';
import { createSuspensionState, stepSuspension } from '../src/vehicles/Suspension.js';
import { VEHICLE_TYPES } from '../src/vehicles/VehicleTypes.js';

const dt = 1 / 60;

test('sedan drivetrain accelerates through gears with shift delay and RPM drops on upshift', () => {
  const type = VEHICLE_TYPES.sedan;
  const state = createDrivetrainState(type);
  const out = {};
  const ctl = { throttle: 1, brake: 0, steer: 0, handbrake: false };
  let speed = 0;
  let sawUpshift = false;
  let rpmBeforeShift = 0;
  let rpmAfterShift = 0;
  let prevGear = state.gear;

  for (let i = 0; i < 600; i++) {
    const prevRpm = state.rpm;
    integrateDrive(out, type, ctl, speed, 0, 0, 'asphalt', 0, 1, dt, 0, 0, state, { handlingMode: 'realistic' });
    speed = out.forward;
    if (state.gear !== prevGear && state.gear > prevGear) {
      if (!sawUpshift) {
        sawUpshift = true;
        rpmBeforeShift = prevRpm;
        // Advance through shift window to observe RPM drop
        for (let k = 0; k < 12; k++) {
          integrateDrive(out, type, ctl, speed, 0, 0, 'asphalt', 0, 1, dt, 0, 0, state, { handlingMode: 'realistic' });
          speed = out.forward;
        }
        rpmAfterShift = state.rpm;
      }
      prevGear = state.gear;
    }
  }

  assert.ok(sawUpshift, 'expected at least one automatic upshift');
  assert.ok(state.gear >= 4, `expected sedan to climb into higher gears, got ${state.gear}`);
  assert.ok(rpmAfterShift < rpmBeforeShift, `expected RPM to drop on upshift (${rpmBeforeShift.toFixed(0)} -> ${rpmAfterShift.toFixed(0)})`);
  assert.ok(state.shiftCount >= 3, 'expected multiple gear shifts recorded');
  assert.ok(speed > 28, `expected brisk sedan speed, got ${speed.toFixed(1)}`);
});

test('drivetrain is identical at 30 FPS vs 60 FPS render cadence using fixed physics steps', () => {
  const type = VEHICLE_TYPES.sedan;
  const runSim = (renderFps) => {
    const state = createDrivetrainState(type);
    const out = {};
    let speed = 0, acc = 0;
    const frameDt = 1 / renderFps;
    const totalFrames = renderFps * 6; // 6 simulated seconds
    for (let f = 0; f < totalFrames; f++) {
      acc += frameDt;
      while (acc >= dt - 1e-9) {
        integrateDrive(out, type, { throttle: 1, brake: 0, steer: 0, handbrake: false }, speed, 0, 0, 'asphalt', 0, 1, dt, 0, 0, state);
        speed = out.forward;
        acc -= dt;
      }
    }
    return { speed, gear: state.gear, rpm: state.rpm, fuel: state.fuel, temp: state.engineTemp, shifts: state.shiftCount };
  };

  const at30 = runSim(30);
  const at60 = runSim(60);
  assert.ok(Math.abs(at30.speed - at60.speed) < 1e-6);
  assert.equal(at30.gear, at60.gear);
  assert.equal(at30.shifts, at60.shifts);
  assert.ok(Math.abs(at30.rpm - at60.rpm) < 1e-5);
  assert.ok(Math.abs(at30.fuel - at60.fuel) < 1e-6);
});

test('uphill grade slows acceleration and triggers automatic downshift under heavy throttle', () => {
  const type = VEHICLE_TYPES.sedan;
  const flatState = createDrivetrainState(type);
  const hillState = createDrivetrainState(type);
  flatState.gear = hillState.gear = 4;
  flatState.rpm = hillState.rpm = 2400;
  let flatSpeed = 16, hillSpeed = 16;
  const ctl = { throttle: 1, brake: 0, steer: 0, handbrake: false };
  const out = {};

  for (let i = 0; i < 120; i++) {
    integrateDrive(out, type, ctl, flatSpeed, 0, 0, 'asphalt', 0, 1, dt, 0, 0, flatState, { grade: 0 });
    flatSpeed = out.forward;
    integrateDrive(out, type, ctl, hillSpeed, 0, 0, 'asphalt', 0, 1, dt, 0, 0, hillState, { grade: 0.16 });
    hillSpeed = out.forward;
  }

  assert.ok(hillSpeed < flatSpeed, `expected uphill speed (${hillSpeed.toFixed(2)}) < flat speed (${flatSpeed.toFixed(2)})`);
  assert.ok(hillState.shiftCount >= 1, 'expected downshift under heavy throttle uphill');
});

test('engine braking slows coasting car and fuel & temperature evolve realistically', () => {
  const type = VEHICLE_TYPES.sedan;
  const state = createDrivetrainState(type);
  const startFuel = state.fuel;
  const startTemp = state.engineTemp;
  let speed = 0;
  const out = {};
  for (let i = 0; i < 360; i++) {
    integrateDrive(out, type, { throttle: 1, brake: 0, steer: 0, handbrake: false }, speed, 0, 0, 'asphalt', 0, 1, dt, 0, 0, state);
    speed = out.forward;
  }
  assert.ok(state.fuel < startFuel, 'fuel must decrease under throttle');
  assert.ok(state.engineTemp > startTemp, 'engine temperature must warm up under load');

  const speedBeforeCoast = speed;
  for (let i = 0; i < 120; i++) {
    integrateDrive(out, type, { throttle: 0, brake: 0, steer: 0, handbrake: false }, speed, 0, 0, 'asphalt', 0, 1, dt, 0, 0, state);
    speed = out.forward;
  }
  assert.ok(speed < speedBeforeCoast - 3.5, 'engine braking + drag should visibly decelerate coasting car');

  // Torque curve peaks smoothly in mid-band
  const p = drivetrainProfile('sedan');
  assert.ok(evaluateTorqueCurve(p, 0.55) > evaluateTorqueCurve(p, 0.05));
  assert.ok(evaluateTorqueCurve(p, 0.55) > evaluateTorqueCurve(p, 0.98));
});

test('individual 4-wheel suspension reacts when one front wheel mounts a curb', () => {
  const type = VEHICLE_TYPES.sedan;
  const susp = createSuspensionState(type);
  const vehicle = { id: 1, type, x: 0, z: 0, yaw: 0, speed: 6, kinematic: false, game: { time: 0 } };
  // Front-left wheel sits on a 0.14m curb (x > 0.4, z > 0.5), other three on road (0.04m)
  const layout = {
    groundY(x, z) { return (x > 0.4 && z > 0.5) ? 0.18 : 0.04; },
    surfaceAt() { return 'asphalt'; },
  };
  const env = { wetF: 0 };
  for (let i = 0; i < 45; i++) {
    stepSuspension(susp, vehicle, layout, null, env, dt, false, 0, 0);
  }
  const fl = susp.wheels.find((w) => w.front && w.px > 0);
  const fr = susp.wheels.find((w) => w.front && w.px < 0);
  assert.ok(fl.wheelOffsetY > 0.09, `front-left wheel should climb curb, got ${fl.wheelOffsetY.toFixed(3)}`);
  assert.ok(Math.abs(fr.wheelOffsetY) < 0.02, `front-right wheel should stay on road, got ${fr.wheelOffsetY.toFixed(3)}`);
  assert.ok(fl.compression > fr.compression + 0.05, 'curb wheel should compress independently');
  assert.ok(Math.abs(susp.roll) > 0.015, 'mounting a curb on one side should roll the chassis');
});
