import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CityLayout } from '../src/world/CityLayout.js';
import { makeRng } from '../src/utils/math.js';
import { CheatBuffer, applyCheat } from '../src/core/Cheats.js';
import { canOvertakeTarget } from '../src/ai/DrivingPolicy.js';
import { Assets } from '../src/core/Assets.js';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { PhysicsWorld, RAPIER } = await import('../src/physics/PhysicsWorld.js');
await RAPIER.init();
const { settings } = await import('../src/core/Settings.js');
const { TrafficManager } = await import('../src/ai/TrafficManager.js');
const { PedestrianManager } = await import('../src/ai/PedestrianManager.js');
const { VehicleManager } = await import('../src/vehicles/VehicleManager.js');
const { Economy } = await import('../src/economy/Economy.js');
const { getShop } = await import('../src/economy/Shops.js');
const { ShopPreview } = await import('../src/ui/ShopPreview.js');
const { ThirdPersonCamera } = await import('../src/player/ThirdPersonCamera.js');

const layout = new CityLayout();

function createStreetHarness(t) {
  const random = Math.random;
  Math.random = makeRng(1501);
  settings.applyPreset('medium');
  settings.set('trafficDensity', 1);
  const assets = new Assets();
  assets.mat.vertex = new THREE.MeshStandardMaterial();
  assets.mat.carGlass = new THREE.MeshBasicMaterial();
  assets.mat.carGlassCracked = new THREE.MeshBasicMaterial();
  assets.mat.plate = new THREE.MeshBasicMaterial();
  const game = {
    layout,
    state: 'playing',
    time: 0,
    worldTime: 0,
    drawDistanceSq: 200 * 200,
    player: { x: 0, z: 0, yaw: 0, alive: true, inVehicle: null, aiming: false, takeDamage() {}, enterVehicle() {} },
    vehicles: { list: [] },
    camera: new THREE.PerspectiveCamera(62, 16 / 9, 0.3, 700),
    physics: new PhysicsWorld(),
    scene: new THREE.Scene(),
    assets,
    audio: { ok: false, honkAt() {}, thud() {}, hitMarker() {}, punch() {}, footstep() {} },
    police: { reportCrime() {} },
    fx: { smoke() {}, fire() {}, exhaust() {}, sparks() {}, tireSmoke() {}, dust() {}, waterSplash() {}, spray() {} },
    env: { rainF: 0, wetF: 0, fogF: 0, stormF: 0, lampF: 0, hourOfDay: 12 },
    combat: { currentWeapon: { type: 'melee' } },
  };
  game.cam = new ThirdPersonCamera(game, game.camera);
  game.peds = new PedestrianManager(game);
  game.peds.init();
  const traffic = new TrafficManager(game);
  traffic.init();
  t.after(() => {
    Math.random = random;
    for (const v of traffic.pool) v.dispose();
    for (const p of game.peds.pool) p.destroy();
    assets.mat.vertex.dispose();
    assets.mat.carGlass.dispose();
    assets.mat.carGlassCracked.dispose();
    assets.mat.plate.dispose();
    game.physics.world.free();
  });
  return { game, traffic };
}

test('v1.5 cheats work via applyCheat and live CheatBuffer typing (vehicles, weather, time, vehicle tuning)', async (t) => {
  const physics = await PhysicsWorld.create();
  const assets = new Assets();
  assets.mat.vertex = new THREE.MeshStandardMaterial();
  assets.mat.carGlass = new THREE.MeshBasicMaterial();
  assets.mat.plate = new THREE.MeshBasicMaterial();
  const weatherLog = [];
  const timeLog = [];
  let lightning = 0;
  const game = {
    time: 10,
    scene: new THREE.Scene(),
    layout,
    physics,
    assets,
    economy: new Economy(),
    cheats: { god: false, ammo: false, oxygen: false },
    combat: { reloading: false },
    police: { setWanted() {}, reset() {} },
    hud: { updateWeapon() {}, setArrest() {}, hint() {} },
    fx: { sparks() {} },
    env: {
      wetF: 0,
      setWeather(w, instant) { weatherLog.push([w, instant]); },
      setTime(h, instant) { timeLog.push([h, instant]); },
      triggerLightning() { lightning++; },
    },
    player: { x: 0, z: 3.5, yaw: Math.PI / 2, alive: true, inVehicle: null, heal() {} },
  };
  game.vehicles = new VehicleManager(game);
  t.after(() => {
    for (const v of game.vehicles.list) v.dispose();
    assets.mat.vertex.dispose();
    assets.mat.carGlass.dispose();
    assets.mat.plate.dispose();
    physics.dispose();
  });

  // Live keyboard CheatBuffer recognizes all 7 new codes.
  const buf = new CheatBuffer(2000);
  let now = 1000;
  for (const code of ['TANK', 'SPORTS', 'SUNNY', 'STORM', 'NIGHT', 'NOFLATS', 'FASTCAR']) {
    let matched = null;
    for (const ch of code.toLowerCase()) {
      matched = buf.push(ch, now);
      now += 80;
    }
    assert.equal(matched, code);
  }

  // Spawn TANK and tuned SPORTS vehicles nearby.
  assert.ok(applyCheat(game, 'tank'));
  const tank = game.vehicles.list.find((v) => v.typeId === 'tank');
  assert.ok(tank && tank.active);

  assert.ok(applyCheat(game, 'sports'));
  const sports = game.vehicles.list.find((v) => v.typeId === 'sports');
  assert.ok(sports && sports.active);
  assert.equal(sports.upgrades.engine, 2);
  assert.equal(sports.upgrades.brakes, 1);
  assert.equal(sports.upgrades.tires, 1);
  assert.equal(sports.upgrades.spoiler, 'gt');
  assert.equal(sports.upgrades.rims, 'gold');

  // Weather & time cheats.
  assert.ok(applyCheat(game, 'SUNNY'));
  assert.ok(applyCheat(game, 'STORM'));
  assert.ok(applyCheat(game, 'NIGHT'));
  assert.deepEqual(weatherLog, [['clear', true], ['storm', true]]);
  assert.deepEqual(timeLog, [[10.5, true], [21.5, true]]);
  assert.equal(lightning, 1);

  // NOFLATS and FASTCAR require being inside a vehicle, then upgrade & repair flats.
  assert.equal(applyCheat(game, 'NOFLATS'), 'Enter a vehicle first');
  assert.equal(applyCheat(game, 'FASTCAR'), 'Enter a vehicle first');
  const sedan = game.vehicles.create('sedan', null, 'parked');
  sedan.place(12, 3.5, 0);
  sedan.puncture(3);
  assert.equal(sedan.flat, 3);
  game.player.inVehicle = sedan;

  applyCheat(game, 'NOFLATS');
  assert.equal(sedan.flat, 0);
  assert.equal(sedan.upgrades.tires, 1);

  applyCheat(game, 'FASTCAR');
  assert.equal(sedan.upgrades.engine, 2);
  assert.equal(sedan.upgrades.brakes, 1);
});

test('Dockside Garage preview specs and ShopPreview render live spoilers and custom rims with proper cleanup', async (t) => {
  const physics = await PhysicsWorld.create();
  const assets = new Assets();
  assets.mat.vertex = new THREE.MeshStandardMaterial();
  assets.mat.carGlass = new THREE.MeshBasicMaterial();
  assets.mat.plate = new THREE.MeshBasicMaterial();
  const economy = new Economy();
  economy.add(20000);
  const game = {
    time: 2,
    scene: new THREE.Scene(),
    layout,
    physics,
    assets,
    economy,
    player: { x: layout.specials.garage.marker.x, z: layout.specials.garage.marker.z, inVehicle: null },
    fx: { sparks() {} },
    env: { wetF: 0 },
  };
  game.vehicles = new VehicleManager(game);
  const car = game.vehicles.spawnOwned(economy.vehicles[0]);
  car.place(layout.specials.garage.marker.x + 2, layout.specials.garage.marker.z, 0);
  t.after(() => {
    for (const v of game.vehicles.list) v.dispose();
    assets.mat.vertex.dispose();
    assets.mat.carGlass.dispose();
    assets.mat.plate.dispose();
    physics.dispose();
  });

  const garage = getShop(game, 'garage');
  const customItems = garage.tabs.find((tab) => tab.id === 'custom').items;
  const spoilerItem = customItems.find((i) => i.id === 'cust_spoiler');
  const rimsItem = customItems.find((i) => i.id === 'cust_rims');
  assert.equal(spoilerItem.preview.spoiler, 'street');
  assert.equal(rimsItem.preview.rims, 'chrome');

  // Exercise ShopPreview.select & clear directly without requiring a WebGL canvas context.
  const preview = Object.create(ShopPreview.prototype);
  preview.pivot = new THREE.Group();
  preview.vertex = new THREE.MeshStandardMaterial({ vertexColors: true });
  preview.glass = new THREE.MeshStandardMaterial();
  preview.bounds = new THREE.Box3();
  preview.center = new THREE.Vector3();
  preview.size = new THREE.Vector3();
  preview.extraGeos = [];
  preview.extraMats = [];
  preview.key = null;

  preview.select({ id: 'stock', preview: { vehicle: 'sedan', color: car.color, spoiler: 'none', rims: 'stock' } });
  const stockMeshCount = preview.pivot.children[0].children.length;
  assert.equal(preview.extraGeos.length, 0);

  preview.select({ id: 'tuned', preview: { vehicle: 'sedan', color: car.color, spoiler: 'gt', rims: 'gold' } });
  const tunedMeshCount = preview.pivot.children[0].children.length;
  // 1 spoiler mesh + 4 wheel rim cap meshes = +5 meshes, 2 extra geometries (rim + spoiler), 1 extra rim material.
  assert.equal(tunedMeshCount, stockMeshCount + 5);
  assert.equal(preview.extraGeos.length, 2);
  assert.equal(preview.extraMats.length, 1);

  preview.clear();
  assert.equal(preview.extraGeos.length, 0);
  assert.equal(preview.extraMats.length, 0);
  assert.equal(preview.pivot.children.length, 0);
  preview.vertex.dispose();
  preview.glass.dispose();
});

test('vehicle hazard lights blink both indicators simultaneously and clear on reset or player entry', async (t) => {
  const { game, traffic } = createStreetHarness(t);
  const v = traffic.pool.find((o) => o.typeId === 'sedan');
  const node = layout.nearestNode(70, 0);
  const entry = layout.entryPoint(node, 0);
  traffic.spawn(v, { d: 0, node, entry, x: 15, z: entry.z, remaining: entry.x - 15 });
  v.driver = null;
  v.hazards = true;

  // Blink ON window: Math.floor(time * 3.2) % 2 === 0 -> time = 0.1
  game.time = 0.1;
  v.update(1 / 60, new THREE.Vector3(15, 2, 10));
  assert.equal(v.indLMesh.visible, true);
  assert.equal(v.indRMesh.visible, true);

  // Blink OFF window: Math.floor(time * 3.2) % 2 === 1 -> time = 0.4
  game.time = 0.4;
  v.update(1 / 60, new THREE.Vector3(15, 2, 10));
  assert.equal(v.indLMesh.visible, false);
  assert.equal(v.indRMesh.visible, false);

  v.resetState();
  assert.equal(v.hazards, false);
});

test('roadside breakdown activates hazards, stops smoothly, releases inspecting driver who returns to sidewalk', (t) => {
  const { game, traffic } = createStreetHarness(t);
  const v = traffic.pool.find((o) => o.typeId === 'sedan');
  const node = layout.nearestNode(70, 0);
  const entry = layout.entryPoint(node, 0);
  game.worldTime = 40 - node.off; // green light for d=0
  traffic.spawn(v, { d: 0, node, entry, x: 12, z: entry.z, remaining: entry.x - 12 });
  v.aiData.dout = 0;

  assert.equal(traffic.triggerBreakdown(v), true);
  assert.equal(v.hazards, true);
  assert.equal(v.aiData.breakdown, true);

  // Step 2.6 seconds: car brakes to a halt, switches to sleeping dynamic body, and driver steps out to inspect.
  for (let i = 0; i < 160; i++) {
    game.physics.update(1 / 60, (dt) => traffic.fixedStep(dt));
  }
  assert.equal(v.driver, null);
  assert.equal(v.hazards, true);
  assert.equal(v.aiData.breakdownExited, true);
  assert.equal(v.kinematic, false);
  assert.ok(Math.abs(v.speed) < 0.2);

  const driverPed = game.peds.pool.find((p) => p.active);
  assert.ok(driverPed, 'breakdown driver should step out beside the vehicle');
  assert.equal(driverPed.state, 'idle');
  assert.equal(driverPed.ring, null);
  assert.ok(['wipeBrow', 'checkWatch'].includes(driverPed.gesture));

  // Once the inspection timer finishes, the ringless driver must safely enter 'return' (not crash _walk).
  driverPed.stateT = 0.05;
  game.peds.maintainT = 99;
  game.peds.update(0.1);
  assert.equal(driverPed.state, 'return');
  game.peds.update(0.1);
  assert.ok(driverPed.ring, 'returning driver should acquire nearest sidewalk ring');
});

test('traffic overtakes a broken-down car when clear, yields to oncoming traffic, and respects normal queues', (t) => {
  const { game, traffic } = createStreetHarness(t);
  const node = layout.nearestNode(70, 0);
  const entry = layout.entryPoint(node, 0);
  game.worldTime = 40 - node.off; // green light for eastbound d=0
  game.player.x = 25; game.player.z = 22; // off the road so player doesn't block

  const broken = traffic.pool.find((o) => o.typeId === 'sedan');
  const passer = traffic.pool.find((o) => o !== broken && o.typeId === 'sedan');
  const oncoming = traffic.pool.find((o) => o !== broken && o !== passer && o.typeId === 'sedan');

  // Place a stopped broken-down car mid-block at x=30, z=entry.z (lane center).
  traffic.spawn(broken, { d: 0, node, entry, x: 30, z: entry.z, remaining: entry.x - 30 });
  broken.speed = 0;
  broken.vx = broken.vz = 0;
  broken.driver = null;
  broken.hazards = true;
  broken.aiData.breakdown = true;
  broken.setKinematic(false);
  broken.body.sleep();

  // First: place an oncoming car in the opposing lane approaching (x=52, z=entry.z - 7, yaw=-PI/2).
  oncoming.setActive(true);
  oncoming.setKinematic(true);
  oncoming.place(52, entry.z - 7, -Math.PI / 2);
  oncoming.speed = 11;
  oncoming.vx = -11;
  oncoming.vz = 0;

  // Spawn passer behind broken car at x=16.
  traffic.spawn(passer, { d: 0, node, entry, x: 16, z: entry.z, remaining: entry.x - 16 });
  passer.aiData.dout = 0;

  // Step 2.5 seconds while oncoming car blocks the passing strip: passer must wait, not initiate overtake.
  for (let i = 0; i < 150; i++) {
    oncoming.place(52, entry.z - 7, -Math.PI / 2); // hold oncoming in conflict zone
    game.physics.update(1 / 60, (dt) => traffic.fixedStep(dt));
  }
  assert.equal(passer.aiData.passing, null, 'must yield while oncoming traffic occupies passing strip');
  assert.ok(passer.x < broken.x - 3, 'must remain behind broken car while oncoming lane is blocked');

  // Clear oncoming car -> passer should signal left, pull out into the passing lane, overtake, and pass broken.x!
  oncoming.setActive(false);
  let sawLeftSignal = false;
  let sawPassing = false;
  let minZ = entry.z;
  for (let i = 0; i < 420; i++) {
    game.physics.update(1 / 60, (dt) => traffic.fixedStep(dt));
    if (passer.aiData?.passing === broken) sawPassing = true;
    if (passer.aiData?.signal === -1) sawLeftSignal = true;
    if (passer.z < minZ) minZ = passer.z;
  }
  assert.equal(sawPassing, true, 'car should initiate overtake once passing lane is clear');
  assert.equal(sawLeftSignal, true, 'car should blink left turn signal while overtaking');
  assert.ok(minZ < entry.z - 1.5, `car should shift laterally left around obstruction (minZ=${minZ.toFixed(2)}, lane=${entry.z})`);
  assert.equal(traffic.isAiDriven(passer), true, 'overtaking car must pass cleanly without getting knocked');
  assert.ok(passer.x > broken.x + 5, `car should advance past broken car (passer.x=${passer.x.toFixed(1)}, broken.x=${broken.x})`);

  // Normal stopped AI queue car (no hazards, no breakdown, active NPC driver) must NEVER be overtaken.
  const queueLead = traffic.pool.find((o) => o !== broken && o !== passer && o !== oncoming && o.typeId === 'sedan');
  traffic.spawn(queueLead, { d: 0, node, entry, x: 30, z: entry.z, remaining: entry.x - 30 });
  queueLead.speed = 0;
  traffic.recycle(passer);
  traffic.spawn(passer, { d: 0, node, entry, x: 20, z: entry.z, remaining: entry.x - 20 });
  passer.aiData.dout = 0;
  assert.equal(canOvertakeTarget(passer, queueLead, false, 40), false);

  // Slower moving aligned vehicle on a straight clear block CAN be overtaken by a faster car.
  queueLead.speed = 6.5;
  passer.aiData.cruise = 14;
  assert.equal(canOvertakeTarget(passer, queueLead, false, 42, 14), true);
});

test('moderate collision activates hazards and spawns inspecting driver while severe smash makes driver flee', (t) => {
  const { game, traffic } = createStreetHarness(t);
  const node = layout.nearestNode(70, 0);
  const entry = layout.entryPoint(node, 0);

  // Moderate fender-bender (relative speed ~5 m/s) -> hazards on + inspecting driver ('idle').
  const mildCar = traffic.pool.find((o) => o.typeId === 'sedan');
  traffic.spawn(mildCar, { d: 0, node, entry, x: 20, z: entry.z, remaining: entry.x - 20 });
  mildCar.vx = 2; mildCar.vz = 0; mildCar.speed = 1;
  traffic.knock(mildCar, { vx: 7, vz: 0, driver: 'player' });
  assert.equal(mildCar.hazards, true);
  assert.equal(mildCar.aiData.disabled, true);
  traffic._disabled(mildCar, 1.6);
  assert.equal(mildCar.driver, null);
  const mildDriver = game.peds.pool.find((p) => p.active);
  assert.ok(mildDriver);
  assert.equal(mildDriver.state, 'idle');

  // Severe high-speed smash (relative speed ~18 m/s) -> hazards on + fleeing driver ('flee').
  mildDriver.despawn();
  const hardCar = traffic.pool.find((o) => o !== mildCar && o.typeId === 'sedan');
  traffic.spawn(hardCar, { d: 0, node, entry, x: 35, z: entry.z, remaining: entry.x - 35 });
  hardCar.vx = 0; hardCar.vz = 0; hardCar.speed = 0;
  traffic.knock(hardCar, { vx: 18, vz: 0, driver: 'player' });
  assert.equal(hardCar.hazards, true);
  traffic._disabled(hardCar, 1.6);
  assert.equal(hardCar.driver, null);
  const hardDriver = game.peds.pool.find((p) => p.active);
  assert.ok(hardDriver);
  assert.equal(hardDriver.state, 'flee');
});
