import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

const { Neighborhood, BUS_CAPACITY } = await import('../src/social/Neighborhood.js');
const { ResidentRoutines } = await import('../src/social/ResidentRoutines.js');
const { COAST_STOPS } = await import('../src/world/Transit.js');
const { CityLayout } = await import('../src/world/CityLayout.js');

function makeNeighborhoodGame() {
  const layout = new CityLayout();
  const scene = new THREE.Scene();
  const bus = {
    active: true,
    typeId: 'bus',
    wrecked: false,
    speed: 0,
    x: COAST_STOPS[0].x,
    z: COAST_STOPS[0].z,
    yaw: Math.PI / 2,
    doorBusy: false,
    tilt: new THREE.Group(),
  };
  const game = {
    layout,
    scene,
    time: 0,
    player: { x: COAST_STOPS[0].x, z: COAST_STOPS[0].z + 8, inVehicle: null },
    vehicles: { list: [bus] },
    peds: { pool: [] },
    env: { hour: 8, rainF: 0 },
    assets: { mat: { vertex: new THREE.MeshStandardMaterial() } },
    traffic: { closedNodes: new Set() },
  };
  return { game, bus };
}

test('Coastliner stop queue boards multiple riders, enforces exit-first, capacity, blocked doorway, skipped stop, and wreck cleanup', () => {
  const { game, bus } = makeNeighborhoodGame();
  const nb = new Neighborhood(game);

  const stop0 = COAST_STOPS[0];
  const stop1 = COAST_STOPS[1];
  const initialQueueLen = nb.stopQueues.get(stop0.name).length;
  assert.ok(initialQueueLen >= 2);

  // Board all queued riders at stop0 (each takes 1.0s)
  for (let i = 0; i < 6; i++) nb.update(0.5);
  const manifest = nb.getBusManifest(bus);
  assert.equal(manifest.length, initialQueueLen);
  assert.equal(nb.stopQueues.get(stop0.name).length, 0);
  assert.equal(bus.doorBusy, false);

  // Move to stop1 where at least one onboard rider has dest === stop1.name -> exit-first before boarding
  manifest[0].dest = stop1.name;
  bus.x = stop1.x;
  bus.z = stop1.z;
  game.player.x = stop1.x;
  game.player.z = stop1.z + 8;

  // Step slightly to start exiting
  nb.update(0.2);
  assert.equal(nb.busPhase, 'exiting');
  assert.equal(bus.doorBusy, true);

  // Block the doorway with the player on foot -> doorBusy stays true and progress pauses
  const dx = bus.x + 1.8 * Math.cos(bus.yaw) + 3 * Math.sin(bus.yaw);
  const dz = bus.z - 1.8 * Math.sin(bus.yaw) + 3 * Math.cos(bus.yaw);
  game.player.x = dx;
  game.player.z = dz;
  const pausedProgress = nb.progress;
  nb.update(0.4);
  assert.equal(nb.doorBlocked, true);
  assert.equal(bus.doorBusy, true);
  assert.equal(nb.progress, pausedProgress);

  // Clear doorway and finish exiting + boarding
  game.player.z = stop1.z + 8;
  for (let i = 0; i < 12; i++) nb.update(0.5);
  assert.equal(bus.doorBusy, false);

  // Full bus capacity check: fill manifest to BUS_CAPACITY -> remaining stop queue waits
  while (manifest.length < BUS_CAPACITY) manifest.push({ id: 900 + manifest.length, dest: COAST_STOPS[5].name });
  nb.stopQueues.get(COAST_STOPS[2].name).push({ id: 999, dest: COAST_STOPS[4].name });
  bus.x = COAST_STOPS[2].x;
  bus.z = COAST_STOPS[2].z;
  game.player.x = COAST_STOPS[2].x;
  game.player.z = COAST_STOPS[2].z + 8;
  nb.update(0.5);
  assert.equal(manifest.length, BUS_CAPACITY);
  assert.ok(nb.stopQueues.get(COAST_STOPS[2].name).length >= 1);

  // Skipped stop (speed > 0.6) and wrecked bus release doorBusy cleanly
  bus.speed = 4;
  nb.update(0.2);
  assert.equal(bus.doorBusy, false);
  bus.speed = 0;
  bus.wrecked = true;
  nb.update(0.2);
  assert.equal(bus.doorBusy, false);
});

test('ResidentRoutines simulate dock worker, cafe server, and commuter across hours, rain, closures, and distant culling', () => {
  const rr = new ResidentRoutines();
  assert.equal(rr.residents.length, 3);
  assert.equal(new Set(rr.residents.map((r) => r.id)).size, 3);

  // Morning dry -> Mateo on Marina Pier, Elena at Marina Cafe, Devon at Harbor West bus stop
  rr.step(0, { hour: 8, rainF: 0 });
  assert.equal(rr.getById('mateo').targetX, 118);
  assert.equal(rr.getById('elena').targetX, 23);
  assert.equal(rr.getById('devon').targetX, -175);

  // Heavy rain diverts outdoor dock worker & commuter under shelter
  rr.step(10, { hour: 8, rainF: 0.8 });
  assert.equal(rr.getById('mateo').sheltered, true);
  assert.equal(rr.getById('mateo').targetX, 23);

  // Road closure diverts commuter when dry
  rr.step(0, { hour: 8, rainF: 0, roadClosed: true });
  assert.equal(rr.getById('devon').sheltered, true);

  // Distant Neighborhood update moves routine coordinates without showing actor meshes > 55m away
  const { game } = makeNeighborhoodGame();
  game.player.x = -500;
  game.player.z = -500;
  const nb = new Neighborhood(game);
  nb.update(1);
  assert.equal(nb.routines.residents.every((r) => r.visible === false), true);
});
