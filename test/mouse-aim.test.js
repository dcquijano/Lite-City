import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const winListeners = {};
const docListeners = {};
globalThis.window = {
  addEventListener(type, fn) { (winListeners[type] ||= []).push(fn); },
};
globalThis.document = {
  pointerLockElement: null,
  documentElement: { dataset: {} },
  addEventListener(type, fn) { (docListeners[type] ||= []).push(fn); },
  exitPointerLock() { globalThis.document.pointerLockElement = null; },
};

const { Input } = await import('../src/core/Input.js');
const { ThirdPersonCamera } = await import('../src/player/ThirdPersonCamera.js');
const { Player } = await import('../src/player/Player.js');
const { PhysicsWorld } = await import('../src/physics/PhysicsWorld.js');
const { Assets } = await import('../src/core/Assets.js');

function emit(map, type, event) {
  for (const fn of map[type] || []) fn(event);
}

test('programmatic pointer-lock rejection preserves capture mode, while 3 failed user clicks fall back and lock-in skips recenter spike', async () => {
  for (const k of Object.keys(winListeners)) winListeners[k].length = 0;
  for (const k of Object.keys(docListeners)) docListeners[k].length = 0;
  globalThis.document.pointerLockElement = null;

  const targetListeners = {};
  let mode = 'reject';
  const target = {
    addEventListener(type, fn) { (targetListeners[type] ||= []).push(fn); },
    requestPointerLock() {
      if (mode === 'reject') return Promise.reject(new Error('SecurityError cooldown'));
      globalThis.document.pointerLockElement = target;
      emit(docListeners, 'pointerlockchange', {});
      return Promise.resolve();
    },
  };

  const inp = new Input(target);
  inp.enabled = true;

  // 1) Programmatic requestLock(false) (e.g. Esc/M close) rejecting does NOT permanently trap into fallback.
  inp.requestLock(false);
  await Promise.resolve();
  assert.equal(inp.fallback, false);
  assert.equal(inp.lockFails, undefined);

  // 2) Initial click to capture pointer lock must not misfire weapon Mouse0.
  for (const fn of targetListeners.mousedown || []) fn({ button: 0 });
  assert.equal(inp.mousePressed[0], false);
  assert.equal(inp.mouseDown[0], false);

  // 3) 3 real click-triggered failures switch to free-look fallback cleanly.
  inp.requestLock(true);
  await Promise.resolve();
  assert.equal(inp.fallback, false);
  inp.requestLock(true);
  await Promise.resolve();
  assert.equal(inp.fallback, false);
  inp.requestLock(true);
  await Promise.resolve();
  assert.equal(inp.fallback, true);

  // 4) Once pointer lock succeeds, synthetic recenter spike is dropped and normal deltas are clamped cleanly.
  mode = 'grant';
  inp.requestLock(true);
  await Promise.resolve();
  assert.equal(inp.locked, true);
  assert.equal(inp.fallback, false);

  emit(winListeners, 'mousemove', { clientX: 600, clientY: 400, movementX: 850, movementY: -400 });
  assert.deepEqual([inp.dx, inp.dy], [0, 0]);
  emit(winListeners, 'mousemove', { clientX: 620, clientY: 410, movementX: 25, movementY: -10 });
  assert.deepEqual([inp.dx, inp.dy], [25, -10]);
  emit(winListeners, 'mousemove', { clientX: 640, clientY: 420, movementX: 900, movementY: 0 });
  assert.deepEqual([inp.dx, inp.dy], [245, -10]);
});

test('ranged weapon frames clear over-the-shoulder offset and aligns idle player yaw with camera mouse aim', async (t) => {
  const physics = await PhysicsWorld.create();
  const assets = new Assets();
  assets.mat.vertex = new THREE.MeshStandardMaterial();
  let wallHit = null;
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.3, 700);
  const game = {
    time: 1,
    state: 'playing',
    canControl: true,
    ui: { modalOpen: false },
    scene: new THREE.Scene(),
    physics: {
      createCharacter: (...args) => physics.createCharacter(...args),
      owners: physics.owners,
      world: physics.world,
      raycast: (...args) => wallHit ? wallHit(args) : null,
    },
    layout: {
      waterDepthAt: () => 0,
      groundY: () => 0,
      surfaceAt: () => 'asphalt',
    },
    combat: { currentWeapon: { type: 'ranged', id: 'smg' }, reloading: false },
    assets,
    audio: { footstep() {}, jump() {}, hurt() {} },
    input: { locked: true, fallback: false, dx: 0, dy: 0, isActionDown: () => false },
    cheats: {},
  };
  game.cam = new ThirdPersonCamera(game, camera);
  const player = new Player(game);
  game.player = player;
  t.after(() => {
    assets.mat.vertex.dispose();
    physics.dispose();
  });

  // Standing still holding a ranged weapon: camera clears shoulder so crosshair never sits on player's back.
  game.cam.yaw = Math.PI * 0.5;
  game.cam.snap = true;
  game.cam.update(0.016);
  assert.ok(game.cam.shoulder >= 0.45, `ranged hip shoulder (${game.cam.shoulder}) should clear torso`);

  // Player yaw aligns smoothly with mouse/camera yaw even when idle with a gun equipped.
  player.yaw = 0;
  for (let i = 0; i < 30; i++) player.update(1 / 60, null);
  assert.ok(Math.abs(player.yaw - Math.PI * 0.5) < 0.2, `player.yaw (${player.yaw}) should align toward cam.yaw`);

  // With melee/fists equipped, shoulder stays low and camera orbits freely without spinning idle player.
  game.combat.currentWeapon = { type: 'melee', id: 'fist' };
  game.cam.yaw = -Math.PI * 0.5;
  game.cam.snap = true;
  game.cam.update(0.016);
  assert.ok(game.cam.shoulder < 0.25);
  const prevYaw = player.yaw;
  player.update(1 / 60, null);
  assert.equal(player.yaw, prevYaw);
});
