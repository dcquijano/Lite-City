import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.window = { addEventListener() {} };
class FakeEl {
  constructor(tag) {
    this.tag = tag; this.children = []; this.listeners = {}; this.style = {}; this.dataset = {}; this.cls = new Set();
    this.classList = {
      add: (c) => this.cls.add(c), remove: (c) => this.cls.delete(c), contains: (c) => this.cls.has(c),
      toggle: (c, force) => { if (force ?? !this.cls.has(c)) this.cls.add(c); else this.cls.delete(c); },
    };
  }
  set className(v) { this.cls = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get className() { return [...this.cls].join(' '); }
  append(...nodes) { this.children.push(...nodes); }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  setPointerCapture() {}
  hasPointerCapture() { return false; }
  releasePointerCapture() {}
  get firstChild() { return this.children[0]; }
}
const fakeApp = new FakeEl('div');
globalThis.document = {
  addEventListener() {}, pointerLockElement: null, documentElement: { dataset: {} },
  createElement: (tag) => new FakeEl(tag), createTextNode: (textContent) => ({ textContent }),
  getElementById: () => fakeApp,
};
const { Input, rebind } = await import('../src/core/Input.js');
const { TouchControls } = await import('../src/ui/TouchControls.js');
const { compareVersions, pickAndroidUpdate, createAndroidBridge } = await import('../src/ui/AndroidApp.js');

function makeInput() {
  let lockRequests = 0;
  const target = { addEventListener() {}, requestPointerLock() { lockRequests++; } };
  const input = new Input(target);
  input.enabled = true;
  return { input, locks: () => lockRequests };
}

test('touch mode skips pointer lock and always applies look deltas', () => {
  const { input, locks } = makeInput();
  input.enableTouch();
  input.requestLock();
  assert.equal(locks(), 0);
  assert.equal(input.fallback, true);
  input.addLook(12, -5);
  input.addLook(3, 2);
  assert.deepEqual([input.dx, input.dy], [15, -3]);
  input.endFrame();
  assert.deepEqual([input.dx, input.dy], [0, 0]);
  input.enabled = false;
  input.addLook(40, 40);
  assert.deepEqual([input.dx, input.dy], [0, 0]);
});

test('virtual actions mirror keys, edges and the mouse buttons', () => {
  const { input } = makeInput();
  input.virtualAction('forward', true);
  assert.equal(input.isActionDown('forward'), true);
  assert.equal(input.wasActionPressed('forward'), true);
  input.virtualAction('forward', true); // a held finger never re-triggers
  input.endFrame();
  assert.equal(input.wasActionPressed('forward'), false);
  assert.equal(input.isActionDown('forward'), true);
  input.virtualAction('forward', false);
  assert.equal(input.isActionDown('forward'), false);
  assert.equal(input.wasReleased('KeyW'), true);

  input.virtualAction('attack', true);
  assert.equal(input.isActionDown('attack'), true);
  assert.equal(input.wasActionPressed('attack'), true);
  input.virtualAction('attack', false);
  assert.equal(input.isActionDown('attack'), false);
  assert.equal(input.mouseReleased[0], true);
});

test('virtual keys follow rebinding and still reach menu handlers while paused', () => {
  const { input } = makeInput();
  assert.equal(rebind('interact', 'KeyJ'), '');
  input.virtualAction('interact', true);
  assert.equal(input.isDown('KeyJ'), true);
  assert.equal(input.isDown('KeyE'), false);
  input.virtualAction('interact', false);
  assert.equal(rebind('interact', 'KeyE'), '');

  input.enabled = false; // paused: gameplay state is not recorded, but the keydown event still fires
  const seen = [];
  input.on('keydown', (code, event) => seen.push([code, typeof event.preventDefault]));
  input.virtualKey('Escape', true);
  assert.deepEqual(seen, [['Escape', 'function']]);
  assert.equal(input.isDown('Escape'), false);
  input.virtualKey('Escape', false);
});

test('version comparison ignores prefixes and compares numerically', () => {
  assert.equal(compareVersions('v1.10.0', '1.9.3'), 1);
  assert.equal(compareVersions('1.1.0', 'v1.1.0'), 0);
  assert.equal(compareVersions('1.0.9', '1.1.0'), -1);
  assert.equal(compareVersions('2', '1.9.9'), 1);
});

const release = (tag, extra = {}) => ({
  tag_name: tag, draft: false, prerelease: false, body: 'Notes',
  assets: [
    { name: 'Lite-City-Setup-1.2.0.exe', browser_download_url: 'https://x/setup.exe' },
    { name: 'Lite-City-1.2.0.apk', browser_download_url: 'https://x/app.apk', size: 99 },
  ],
  ...extra,
});

test('android update picker only offers newer, published releases that ship an APK', () => {
  assert.deepEqual(pickAndroidUpdate(release('v1.2.0'), '1.1.0'), { version: '1.2.0', url: 'https://x/app.apk', size: 99, notes: 'Notes' });
  assert.equal(pickAndroidUpdate(release('v1.1.0'), '1.1.0'), null);
  assert.equal(pickAndroidUpdate(release('v1.2.0', { prerelease: true }), '1.1.0'), null);
  assert.equal(pickAndroidUpdate(release('v1.2.0', { assets: [] }), '1.1.0'), null);
});

test('android bridge reports updates, stays quiet offline on launch and surfaces manual failures', async () => {
  const ok = (body) => async () => ({ ok: true, json: async () => body });
  const states = [];
  const bridge = createAndroidBridge('1.1.0', ok(release('v1.2.0')));
  bridge.onUpdateState((s) => states.push(s.status));
  const found = await bridge.checkForUpdates();
  assert.equal(found.status, 'available');
  assert.equal(found.availableVersion, '1.2.0');
  assert.deepEqual(states, ['checking', 'available']);

  const current = createAndroidBridge('1.2.0', ok(release('v1.2.0')));
  assert.equal((await current.checkForUpdates()).status, 'not-available');

  const offline = async () => { throw new Error('offline'); };
  const quiet = createAndroidBridge('1.1.0', offline);
  assert.equal((await quiet.checkForUpdates({ silent: true })).status, 'idle');
  const loud = createAndroidBridge('1.1.0', offline);
  assert.equal((await loud.checkForUpdates()).status, 'error');
  assert.equal((await bridge.getInfo()).canUninstall, false);
});


function makeTouchUi() {
  const { input } = makeInput();
  input.enableTouch();
  const game = { input, audio: { init() {} } };
  const ui = new TouchControls(game);
  const [lookPad, movePad] = ui.root.children;
  const button = (label, mode) => ui.buttons.find((b) => b.children[0].textContent === label && (!mode || b.dataset.mode === mode));
  const fire = (el, type, props = {}) => { for (const fn of el.listeners[type] || []) fn({ pointerId: 1, clientX: 0, clientY: 0, preventDefault() {}, stopPropagation() {}, ...props }); };
  return { input, ui, lookPad, movePad, button, fire };
}

test('touch buttons hold and release the bound action, and the overlay follows the game state', () => {
  const { input, ui, button, fire } = makeTouchUi();
  assert.equal(ui.root.classList.contains('hidden'), true);
  ui.sync(true, false);
  assert.equal(ui.root.classList.contains('hidden'), false);
  assert.equal(ui.root.dataset.mode, 'foot');

  const attack = button('FIRE', 'foot');
  fire(attack, 'pointerdown');
  assert.equal(input.isActionDown('attack'), true);
  assert.equal(attack.classList.contains('down'), true);
  fire(attack, 'pointerup');
  assert.equal(input.isActionDown('attack'), false);

  fire(button('FIRE', 'foot'), 'pointerdown');
  ui.sync(true, true); // getting into a car releases anything still held
  assert.equal(input.isActionDown('attack'), false);
  assert.equal(ui.root.dataset.mode, 'veh');

  fire(button('GAS', 'veh'), 'pointerdown');
  assert.equal(input.isActionDown('forward'), true);
  ui.sync(false, true); // a menu opens
  assert.equal(input.isActionDown('forward'), false);
  assert.equal(ui.root.classList.contains('hidden'), true);
});

test('only a tank gets the driving FIRE control and leaving releases it', () => {
  const { input, ui, button, fire } = makeTouchUi();
  ui.game.player = { inVehicle: {} };
  const cannon = button('FIRE', 'veh');
  ui.sync(true, true);
  assert.ok(cannon.classList.contains('hidden'));
  ui.game.player.inVehicle = { turret: {} };
  ui.sync(true, true);
  assert.ok(!cannon.classList.contains('hidden'));
  fire(cannon, 'pointerdown');
  assert.equal(input.isActionDown('attack'), true);
  ui.game.player.inVehicle = null;
  ui.sync(true, false);
  assert.equal(input.isActionDown('attack'), false);
});

test('the floating joystick maps to movement keys, sprints at full tilt and clears on release', () => {
  const { input, ui, movePad, fire } = makeTouchUi();
  ui.sync(true, false);
  const down = (name) => input.isActionDown(name);
  fire(movePad, 'pointerdown', { clientX: 120, clientY: 300 });
  assert.equal(down('forward') || down('left'), false); // dead zone
  fire(movePad, 'pointermove', { clientX: 120, clientY: 262 });
  assert.equal(down('forward'), true);
  assert.equal(down('sprint'), false);
  fire(movePad, 'pointermove', { clientX: 120, clientY: 200 });
  assert.equal(down('sprint'), true);
  fire(movePad, 'pointermove', { clientX: 60, clientY: 300 });
  assert.deepEqual([down('left'), down('forward'), down('right')], [true, false, false]);
  fire(movePad, 'pointermove', { clientX: 180, clientY: 340 });
  assert.deepEqual([down('right'), down('back')], [true, true]);
  fire(movePad, 'pointerup');
  assert.deepEqual(['forward', 'back', 'left', 'right', 'sprint'].map(down), [false, false, false, false, false]);

  ui.sync(true, true); // in a car the same push steers but never sprints
  fire(movePad, 'pointerdown', { clientX: 120, clientY: 300 });
  fire(movePad, 'pointermove', { clientX: 120, clientY: 200 });
  assert.deepEqual([down('forward'), down('sprint')], [true, false]);
  fire(movePad, 'pointerup');
});

test('dragging the look pad turns the camera and PAUSE reaches the game as Escape', () => {
  const { input, ui, lookPad, button, fire } = makeTouchUi();
  ui.sync(true, false);
  fire(lookPad, 'pointerdown', { clientX: 500, clientY: 100 });
  fire(lookPad, 'pointermove', { clientX: 510, clientY: 96 });
  assert.ok(Math.abs(input.dx - 19) < 1e-9 && Math.abs(input.dy + 7.6) < 1e-9);
  fire(lookPad, 'pointerup');
  fire(lookPad, 'pointermove', { clientX: 540, clientY: 96 });
  assert.ok(Math.abs(input.dx - 19) < 1e-9); // a released finger no longer steers

  const seen = [];
  input.on('keydown', (code) => seen.push(code));
  const chip = ui.root.children[2].children.find((b) => b.children[0].textContent === 'PAUSE');
  fire(chip, 'pointerdown');
  fire(chip, 'pointerup');
  assert.deepEqual(seen, ['Escape']);
});
