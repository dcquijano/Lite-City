import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';

globalThis.localStorage = { getItem: () => null, setItem() {} };
const { CityLayout } = await import('../src/world/CityLayout.js');
const { Environment } = await import('../src/world/Environment.js');
const { VEHICLE_TYPES } = await import('../src/vehicles/VehicleTypes.js');
const { getCharacterClips } = await import('../src/player/CharacterRig.js');
const { DRIVER_STYLES, followingSpeed, cruiseSpeed } = await import('../src/ai/DrivingPolicy.js');
const { buildMissionDefs } = await import('../src/missions/MissionSystem.js');
const { lastFerryMission } = await import('../src/missions/Coast.js');
const { ACTIONS, rebind } = await import('../src/core/Input.js');
const { Assets } = await import('../src/core/Assets.js');
const { Vehicle } = await import('../src/vehicles/Vehicle.js');
const { PhysicsWorld } = await import('../src/physics/PhysicsWorld.js');
const { WEAPONS, WEAPON_ORDER } = await import('../src/combat/Weapons.js');
const { gunGeometry } = await import('../src/player/CharacterModel.js');
const { CombatSystem } = await import('../src/combat/CombatSystem.js');
const { weaponIcon } = await import('../src/ui/icons.js');

const ROOT = path.resolve(import.meta.dirname, '..');

test('runtime GLB assets exist and contain valid glTF binary headers and named parts', () => {
  for (const file of ['coastal-sedan.glb', 'coastal-speedboat.glb', 'waterfront-cafe.glb']) {
    const p = path.join(ROOT, 'public', 'assets', 'models', file);
    assert.ok(fs.existsSync(p), `Missing ${file}`);
    const buf = fs.readFileSync(p);
    assert.equal(buf.subarray(0, 4).toString('ascii'), 'glTF', `${file} invalid glTF magic`);
    const jsonLen = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
    const names = new Set((gltf.nodes || []).map((n) => n.name));
    if (file === 'coastal-sedan.glb') {
      for (const req of ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR', 'Door_FL', 'Door_FR', 'Hood', 'Trunk', 'SteeringWheel', 'Wiper_L', 'Wiper_R', 'BrakeLights']) {
        assert.ok(names.has(req), `coastal-sedan.glb missing node ${req}`);
      }
    } else if (file === 'coastal-speedboat.glb') {
      for (const req of ['SteeringWheel', 'Propeller', 'Seat_Helm']) {
        assert.ok(names.has(req), `coastal-speedboat.glb missing node ${req}`);
      }
    } else if (file === 'waterfront-cafe.glb') {
      for (const req of ['Cafe_Door', 'Counter_Main', 'Menu_Board_L', 'Awning_Main']) {
        assert.ok(names.has(req), `waterfront-cafe.glb missing node ${req}`);
      }
    }
  }
});

test('local wetness, sheltered awnings and puddle depth stay coupled and drain cleanly', () => {
  const layout = new CityLayout();
  const assets = new Assets();
  const scene = new THREE.Scene();
  const env = new Environment({ scene, assets, layout, camera: new THREE.PerspectiveCamera(), shadowRig: { update() {} } });
  const storefront = layout.buildings.find((b) => b.y0 === 0 && b.storefront && b.w >= 11);
  assert.ok(storefront);
  const shelteredX = storefront.x;
  const shelteredZ = storefront.z + storefront.d * 0.5 + 1.0;

  env.wetF = 0.8;
  assert.equal(env.isShelteredAt(shelteredX, shelteredZ), true);
  assert.equal(env.puddleDepthAt(shelteredX, shelteredZ), 0);
  const wetSheltered = env.localWetnessAt(shelteredX, shelteredZ);
  const wetOpen = env.localWetnessAt(0, 0);
  assert.ok(wetSheltered < wetOpen, 'sheltered awning pavement must remain drier than open asphalt');

  env.wetF = 0;
  assert.equal(env.puddleDepthAt(0, 0), 0);
  assert.equal(env.localWetnessAt(0, 0), 0);
  env.dispose();
});

test('driver styles differentiate following distance and rain caution', () => {
  assert.ok(DRIVER_STYLES.cautious.gapMult > DRIVER_STYLES.ordinary.gapMult);
  assert.ok(DRIVER_STYLES.ordinary.gapMult > DRIVER_STYLES.impatient.gapMult);
  const cautiousGap = followingSpeed(14, 8, 1, 0, 'cautious');
  const impatientGap = followingSpeed(14, 8, 1, 0, 'impatient');
  assert.ok(cautiousGap < impatientGap, 'cautious drivers leave larger following gaps');
  assert.ok(cruiseSpeed(14, 1, 0, 1, 'cautious') < cruiseSpeed(14, 0, 0, 0, 'ordinary'));
});

test('directional vehicle damage breaks specific lamps and repair restores them', async (t) => {
  const layout = new CityLayout();
  const physics = await PhysicsWorld.create();
  const assets = new Assets();
  assets.mat.vertex = new THREE.MeshStandardMaterial();
  assets.mat.carGlass = new THREE.MeshStandardMaterial();
  assets.mat.carGlassCracked = new THREE.MeshStandardMaterial();
  const game = {
    scene: new THREE.Scene(), time: 0, drawDistanceSq: 220 ** 2, env: { wetF: 0, rainF: 0, lampF: 0, fogF: 0 },
    physics, layout, assets, audio: { ok: false },
    fx: { sparks() {} }, effects: { addDebris() {} },
    cam: { addImpact() {} }, events: { emit() {} },
    vehicles: { lastImpactSource: null },
  };
  const car = new Vehicle(game, 'sedan', VEHICLE_TYPES.sedan.colors[0], 'owned');
  t.after(() => { car.dispose(); physics.dispose(); assets.mat.vertex.dispose(); });

  car.place(0, 0, 0);
  // Hard frontal impact on left corner
  car.onImpact(14, -1, -14);
  assert.ok(car.damageZones.front > 0);
  assert.ok(car.damageZones.headL || car.damageZones.headR);
  car.repair();
  assert.equal(car.damageZones.front, 0);
  assert.equal(car.damageZones.headL, false);
  assert.equal(car.damageZones.headR, false);
});

test('new character locomotion clips and camera action binding exist and rebind cleanly', () => {
  const clips = getCharacterClips();
  for (const k of ['walkStart', 'turnSharp', 'sprintStop', 'climbCurb', 'stumble']) {
    assert.ok(clips[k], `Missing character clip ${k}`);
  }
  assert.ok(ACTIONS.camera);
  assert.equal(rebind('camera', 'KeyC').includes('assigned'), true); // conflicts with crouch
  assert.equal(rebind('camera', 'KeyB'), '');
  rebind('camera', 'KeyV');
});

test('Last Ferry bonus mission preserves 16-mission campaign order with valid coordinates', () => {
  const layout = new CityLayout();
  const defs = buildMissionDefs(layout);
  assert.equal(defs.length, 16);
  const ferry = lastFerryMission();
  assert.equal(ferry.id, 'lastferry');
  assert.equal(ferry.name, 'Last Ferry');
  assert.equal(ferry.bonus, true);
  assert.ok(ferry.stages.length >= 2);
});

test('Heavy MG, Bazooka and Plasma Rifle have valid models, icons, shops, rocket blast and energy tracers', () => {
  for (const id of ['minigun', 'bazooka', 'plasma']) {
    assert.ok(WEAPON_ORDER.includes(id));
    assert.ok(WEAPONS[id].price > 0);
    const geo = gunGeometry(id);
    assert.ok(geo.attributes.position.count > 0);
    assert.ok(weaponIcon(id).includes('<svg'));
  }

  const explosions = [];
  const scene = new THREE.Scene();
  const game = {
    scene,
    time: 10,
    cheats: {},
    camera: new THREE.PerspectiveCamera(),
    layout: { inWater: () => false },
    physics: { raycast: (ox, oy, oz, dx, dy, dz, maxD) => (ox + dx * maxD >= 8 ? { t: 2, nx: -1, ny: 0, nz: 0, owner: null } : null) },
    player: { alive: true, x: 0, y: 0, z: 0, yaw: 0, crouch: false, speedNow: 0, anim: {}, model: { setWeapon() {} } },
    economy: {
      equippedWeapon: 'bazooka',
      weapons: {
        fist: { owned: true, mag: 0, reserve: 0 },
        bazooka: { owned: true, mag: 1, reserve: 3 },
        plasma: { owned: true, mag: 24, reserve: 48 },
      },
    },
    cam: { yaw: 0, getAimRay: () => ({ ox: 0, oy: 1.5, oz: -2, dx: 1, dy: 0, dz: 0 }), addShake() {} },
    audio: { gunshot() {}, explosion() {}, click() {}, reload() {}, empty() {}, crash() {} },
    fx: { emit() {}, sparks() {}, explosion() {}, smoke() {}, fire() {}, puff() {}, waterSplash() {} },
    effects: { flashMuzzle() {}, ejectShell() {}, addBulletDecal() {} },
    peds: { notify() {} },
    police: { reportCrime() {} },
    traffic: { panicNear() {} },
    hud: { updateWeapon() {}, hitMarker() {}, toast() {} },
    getTargets: () => [],
    onExplosion: (x, z, r, d) => explosions.push({ x, z, r, d }),
  };
  const combat = new CombatSystem(game);
  combat.fire();
  assert.equal(combat.rockets.length, 1);
  for (let i = 0; i < 20 && combat.rockets.length > 0; i++) combat.update(0.05);
  assert.equal(combat.rockets.length, 0);
  assert.equal(explosions.length, 1);
  assert.ok(explosions[0].r >= 6);

  combat.select('plasma');
  combat.fire();
  assert.ok(combat.pNext === 1);
  combat.dispose();
});
