import * as THREE from 'three';
import { Emitter } from './Emitter.js';
import { Input } from './Input.js';
import { settings } from './Settings.js';
import { Assets } from './Assets.js';
import { Particles } from './Particles.js';
import { WorldEffects } from './Effects.js';
import { RenderPipeline } from './RenderPipeline.js';
import { PhysicsWorld } from '../physics/PhysicsWorld.js';
import { CityLayout } from '../world/CityLayout.js';
import { City } from '../world/City.js';
import { Environment } from '../world/Environment.js';
import { AmbientLife } from '../world/AmbientLife.js';
import { ShadowRig } from '../world/ShadowRig.js';
import { MarkerManager } from '../world/Markers.js';
import { PickupManager } from '../world/Pickups.js';
import { Player } from '../player/Player.js';
import { ThirdPersonCamera } from '../player/ThirdPersonCamera.js';
import { VehicleManager } from '../vehicles/VehicleManager.js';
import { PedestrianManager } from '../ai/PedestrianManager.js';
import { TrafficManager } from '../ai/TrafficManager.js';
import { CombatSystem } from '../combat/CombatSystem.js';
import { PoliceManager } from '../police/PoliceManager.js';
import { MissionSystem } from '../missions/MissionSystem.js';
import { Economy } from '../economy/Economy.js';
import { SaveSystem } from '../economy/SaveSystem.js';
import { SHOP_META } from '../economy/Shops.js';
import { AudioManager } from '../audio/AudioManager.js';
import { UI } from '../ui/UI.js';
import { HUD } from '../ui/HUD.js';
import { clamp, dist2, rand } from '../utils/math.js';

const tick = () => new Promise((r) => setTimeout(r, 0));
const SHOP_KEYS = ['garage', 'hospital', 'gas', 'clothes', 'ammo'];

/** Central orchestrator: owns the renderer, all systems and the game loop. */
export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.events = new Emitter();
    this.state = 'loading'; // loading | menu | playing | paused | dead
    this.time = 0;
    this.fps = 60;
    this.drawDistanceSq = 220 * 220;
    this.waypoint = null;
    this.radioName = '';
    this.dynRes = 1;
    this.frameMsEMA = 16.7;
    this.bench = null;
    this._resCooldownT = 0;
    this._highMsCount = 0;
    this._lowMsCount = 0;
    this._fpsAcc = 0;
    this._fpsFrames = 0;
    this._autosaveT = 0;
    this._targets = [];
    this._targetsFrame = -1;
    this.frameNo = 0;
    this.suppressPause = false;
    this.deadT = 0;
    this.deathKind = null;
    this.shopMarkers = [];
  }

  get worldTime() { return this.time; }
  get canControl() { return this.state === 'playing' && !this.ui.modalOpen; }

  // ======================================================================================================
  // initialisation
  // ======================================================================================================
  async init() {
    const tickP = (f, t) => this.ui?.setLoading(f, t);
    this.audio = new AudioManager();
    this.input = new Input(this.canvas);

    // renderer & scene
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: !!settings.get('antialias'), powerPreference: 'high-performance', stencil: false });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.setClearColor(0x9dbfe0);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.3, 700);
    this.scene.add(this.camera);

    // UI shell first so we can show loading progress
    this.economy = new Economy();
    this.ui = new UI(this);
    this.ui.showLoading(true);
    this.ui.setLoading(0.02, 'Starting physics engine…');
    await tick();

    this.physics = await PhysicsWorld.create();
    tickP(0.1, 'Generating assets…');
    this.assets = new Assets();
    await this.assets.load((f, t) => tickP(0.1 + f * 0.12, t));

    tickP(0.24, 'Planning the city…');
    await tick();
    this.layout = new CityLayout();
    this.city = new City(this);
    await this.city.build((f, t) => tickP(0.25 + f * 0.5, t));

    tickP(0.76, 'Setting up environment…');
    await tick();
    this.env = new Environment(this);
    this.shadowRig = new ShadowRig(this);
    for (const m of Object.values(this.assets.mat)) {
      if (m && m.isMaterial && (m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial)) {
        this.shadowRig.registerMaterial(m);
      }
    }
    this.pipeline = new RenderPipeline(this);
    this.fx = new Particles(this.scene);
    this.effects = new WorldEffects(this);
    this.ambient = new AmbientLife(this);
    this.markers = new MarkerManager(this);
    this.pickups = new PickupManager(this);
    this.cam = new ThirdPersonCamera(this, this.camera);
    this.player = new Player(this);
    this.player.setVisible(false);
    this.vehicles = new VehicleManager(this);
    this.combat = new CombatSystem(this);
    this.peds = new PedestrianManager(this);
    this.traffic = new TrafficManager(this);
    this.police = new PoliceManager(this);
    this.mission = new MissionSystem(this);
    this.hud = new HUD(this);

    tickP(0.82, 'Spawning citizens & traffic…');
    await tick();
    this.peds.init();
    this.traffic.init();
    this.police.init();
    tickP(0.9, 'Parking cars…');
    await tick();
    this.vehicles.spawnAmbient();
    this.mission.init();
    this.pickups.initCollectibles(this.layout);
    this.initShopMarkers();
    this.hud.minimap.buildMap(this.layout);
    this.economy.on('outfit', () => this.player.model.setOutfit(this.economy.outfit));
    this.player.model.setOutfit(this.economy.outfit);

    // events & settings
    settings.on('change', () => this.applyGraphics());
    window.addEventListener('resize', () => this.applyGraphics());
    window.addEventListener('beforeunload', () => { if (this.state === 'playing' || this.state === 'paused') this.saveGame(true); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'playing') this.pause(); });
    this.input.on('unlock', () => {
      if (this.state === 'playing' && !this.suppressPause && !this.ui.modalOpen) this.pause();
    });
    this.input.on('keydown', (code) => this.onKey(code));
    this.canvas.addEventListener('mousedown', () => {
      if (this.state === 'playing' && !this.ui.modalOpen && !this.input.locked && !this.input.fallback) this.input.requestLock();
    });
    this.applyGraphics();

    // put the player in a neutral menu position
    this.player.teleport(0, 20, 0);
    tickP(1, 'Ready');
    await tick();
    this.state = 'menu';
    this.input.enabled = false;
    this.ui.showLoading(false);
    this.ui.showMain();
    this.last = performance.now();
    this.warmup();
    if (settings.fresh) this.runAutoBenchmark();
    requestAnimationFrame((t) => this.frame(t));
  }

  /** Pre-populate traffic/peds so the menu backdrop is alive. */
  warmup() {
    for (let i = 0; i < 40; i++) {
      this.traffic.update(0.5);
      this.peds.update(0.5);
    }
    for (const v of this.traffic.pool) if (!v.active) { this.traffic.spawn(v, true); }
    for (let i = 0; i < 14; i++) this.peds.trySpawn(true);
  }

  initShopMarkers() {
    const S = this.layout.specials;
    for (const key of SHOP_KEYS) {
      const pos = S[key].marker;
      const meta = SHOP_META[key];
      const m = this.markers.create({ x: pos.x, z: pos.z, color: parseInt(meta.color.slice(1), 16), radius: 2.3, height: 14, opacity: 0.2 });
      this.shopMarkers.push({ key, pos, marker: m });
    }
  }

  // ======================================================================================================
  // graphics
  // ======================================================================================================
  applyResolution() {
    const r = this.renderer;
    const w = window.innerWidth, h = window.innerHeight;
    const scale = clamp(settings.get('resScale') * this.dynRes, 0.4, 1);
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * scale);
    r.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.pipeline?.resize();
  }

  applyGraphics() {
    const r = this.renderer;
    this.applyResolution();
    const was = r.shadowMap.enabled;
    this.shadowRig?.apply();
    if (was !== r.shadowMap.enabled) {
      this.scene.traverse((o) => { if (o.material) { for (const m of [].concat(o.material)) m.needsUpdate = true; } });
    }
    this.drawDistanceSq = settings.get('drawDistance') ** 2;
    this.city.applyQuality();
    this.env.applyQuality();
    this.pipeline?.apply();
  }

  // ======================================================================================================
  // session management
  // ======================================================================================================
  async startNewGame() {
    SaveSystem.clear();
    this.startSession(null);
  }
  continueGame() {
    const d = SaveSystem.load();
    if (!d) return this.startNewGame();
    this.startSession(d);
  }
  loadFromSave() {
    const d = SaveSystem.load();
    this.ui.hide('gameover');
    if (d) this.startSession(d);
    else this.startSession(null);
  }

  startSession(save) {
    this.audio.init();
    const p = this.player;
    this.ui.closeAll();
    this.ui.hide('main');
    this.ui.hide('gameover');
    this.mission.abort(true);
    this.mission.last = null;
    this.police.reset();
    this.pickups.clearDrops();
    this.shopOpen = false;
    if (p.inVehicle) p.exitVehicle(p.x, p.z, 0);
    for (const v of [...this.vehicles.list]) if (v.owned || v.mission) this.vehicles.remove(v);
    if (save) {
      this.economy.fromJSON(save.economy);
      this.mission.fromJSON(save.missions);
      this.pickups.applyCollected(save.collected || []);
    } else {
      this.economy.reset();
      this.mission.fromJSON({});
      this.pickups.applyCollected([]);
      this.pickups.resetCollectibles();
    }
    for (const rec of this.economy.vehicles) this.vehicles.spawnOwned(rec);
    // world state
    this.env.time = save?.time ?? 9;
    const S = this.layout.specials.garage;
    const sx = save?.pos?.x ?? S.marker.x, sz = save?.pos?.z ?? S.marker.z + 2.5;
    p.revive();
    p.teleport(sx, sz, save?.pos?.yaw ?? 0);
    p.health = save?.health ?? 100;
    p.armor = save?.armor ?? 0;
    p.crouch = false;
    p.setVisible(true);
    p.model.setOutfit(this.economy.outfit);
    this.cam.yaw = save?.pos?.yaw ?? 0;
    this.cam.pitch = 0.22;
    this.cam.snap = true;
    this.combat.refreshWeaponState();
    this.waypoint = null;
    this.deadT = 0;
    this.state = 'playing';
    this.input.enabled = true;
    this.hud.show();
    this.hud.setWanted(0, false);
    this.hud.setObjective(null);
    this.hud.updateWeapon();
    this.hud.setArrest(0);
    this.audio.resume();
    // living world around the player
    for (const v of this.traffic.pool) if (v.active && v.driver !== 'player') this.traffic.recycle(v);
    for (const q of this.peds.pool) if (q.active) q.despawn();
    for (let i = 0; i < this.traffic.targetCount; i++) {
      const v = this.traffic.pool.find((x) => !x.active);
      if (v) this.traffic.spawn(v, true);
    }
    for (let i = 0; i < this.peds.targetCount; i++) this.peds.trySpawn(true);
    this._autosaveT = 0;
    this.input.requestLock();
    if (!save) {
      this.hud.banner('WELCOME TO LITE CITY', 'Walk to the yellow markers to start missions · Press F to drive', 'info', 4500);
    } else this.hud.toast('Game loaded', 'good', 1800);
    this.events.emit('sessionStart');
  }

  collectSave() {
    const p = this.player;
    this.vehicles.syncOwnedRecords();
    const v = p.inVehicle;
    return {
      economy: this.economy.toJSON(),
      pos: { x: v ? v.x : p.x, z: v ? v.z : p.z, yaw: p.inVehicle ? v.yaw : p.yaw },
      health: p.health, armor: p.armor,
      time: this.env.time,
      missions: this.mission.toJSON(),
      collected: this.pickups.foundIds,
    };
  }

  saveGame(quiet = false) {
    if (this.state === 'menu' || this.state === 'loading' || !this.player.alive) return false;
    const ok = SaveSystem.save(this.collectSave());
    if (!quiet) {
      this.hud.toast(ok ? 'Game saved' : 'Save failed (storage unavailable)', ok ? 'good' : 'bad', 1800);
      if (ok) this.audio.pickup();
    }
    return ok;
  }

  quitToMenu() {
    if (this.player.alive && this.state !== 'menu') this.saveGame(true);
    this.mission.abort(true);
    this.police.reset();
    if (this.player.inVehicle) {
      const v = this.player.inVehicle;
      v.driver = null;
      this.player.exitVehicle(v.x, v.z, 0);
      this.audio.stopEngine();
    }
    this.audio.hornStop();
    this.audio.updateSiren(-1);
    this.ui.closeAll();
    this.hud.hide();
    this.state = 'menu';
    this.input.enabled = false;
    this.suppressUnlock();
    this.input.exitLock();
    this.player.teleport(0, 20, 0);
    this.player.setVisible(false);
    this.audio.resume();
    this.ui.showMain();
  }

  // ======================================================================================================
  // pause / resume / modal helpers
  // ======================================================================================================
  suppressUnlock() {
    this.suppressPause = true;
    setTimeout(() => { this.suppressPause = false; }, 250);
  }

  pause(silent = false) {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.suppressUnlock();
    this.input.exitLock();
    this.input.reset();
    this.audio.hornStop();
    if (!silent) this.ui.showPause();
    this.audio.suspend();
  }

  resume(fromModal = false) {
    if (this.state !== 'paused' && !fromModal) return;
    this.ui.hide('pause');
    this.ui.closeAll();
    this.state = 'playing';
    this.input.enabled = true;
    this.audio.resume();
    this.input.requestLock();
  }

  openShop(id) {
    this.shopOpen = true;
    this.suppressUnlock();
    this.input.exitLock();
    this.ui.openShop(id);
  }
  closeShop() {
    this.shopOpen = false;
    this.ui.closeShop();
    this.input.requestLock();
  }
  openMap() {
    this.suppressUnlock();
    this.input.exitLock();
    this.ui.openMap();
  }
  closeMap() {
    this.ui.hide('map');
    this.input.requestLock();
  }
  openWeapons() {
    this.suppressUnlock();
    this.input.exitLock();
    this.ui.openWeapons();
  }
  closeWeapons() {
    this.ui.hide('weapons');
    this.input.requestLock();
  }

  // ======================================================================================================
  // keys
  // ======================================================================================================
  onKey(code) {
    if (this.state === 'loading' || this.state === 'menu') {
      if (code === 'Escape' && this.ui.modalOpen) this.ui.back();
      return;
    }
    const ui = this.ui;
    if (code === 'Escape') {
      if (ui.stack.includes('confirm')) { ui.hide('confirm'); return; }
      if (ui.stack.includes('shop')) return this.closeShop();
      if (ui.stack.includes('map')) return this.closeMap();
      if (ui.stack.includes('weapons')) return this.closeWeapons();
      if (ui.stack.includes('missionfail')) return;
      if (this.state === 'dead') return;
      if (ui.stack.includes('settings') || ui.stack.includes('controls') || ui.stack.includes('missions')) return ui.back();
      if (this.state === 'playing') return this.pause();
      if (this.state === 'paused') return this.resume();
      return;
    }
    if (this.state !== 'playing') return;
    if (code === 'KeyM') {
      if (ui.stack.includes('map')) this.closeMap();
      else if (!ui.modalOpen) this.openMap();
      return;
    }
    if (code === 'Tab') {
      if (ui.stack.includes('weapons')) this.closeWeapons();
      else if (!ui.modalOpen && !this.player.inVehicle && this.player.alive) this.openWeapons();
      return;
    }
    if (ui.stack.includes('weapons')) {
      const n = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'].indexOf(code);
      if (n >= 0) { const ids = ['fist', 'bat', 'pistol', 'smg', 'shotgun']; if (this.combat.select(ids[n])) this.closeWeapons(); }
      return;
    }
    if (ui.modalOpen || !this.player.alive) return;
    if (code === 'KeyF') {
      if (this.player.inVehicle) this.vehicles.exit();
      else {
        const v = this.vehicles.nearestEnterable();
        if (v) this.vehicles.enter(v);
      }
    } else if (code === 'KeyE') this.interact();
    else if (code === 'KeyQ' && this.player.inVehicle) this.cycleRadio();
  }

  cycleRadio() {
    const a = this.audio;
    if (!a.radioOn) this.radioName = a.toggleRadio();
    else if (a.station === a.stationCount - 1) { a.toggleRadio(); this.radioName = ''; this.hud.toast('Radio off', 'info', 1200); return; }
    else this.radioName = a.nextStation();
    this.hud.toast(`♪ ${this.radioName}`, 'info', 1800);
  }

  nearShop() {
    const p = this.player;
    for (const s of this.shopMarkers) if (Math.hypot(s.pos.x - p.x, s.pos.z - p.z) < 3.4) return s;
    return null;
  }

  interact() {
    const p = this.player;
    const shop = this.nearShop();
    if (shop && !p.inVehicle) {
      this.audio.click();
      this.openShop(shop.key);
      return;
    }
    const m = !this.mission.active ? this.mission.nearbyStart() : null;
    if (m) {
      this.mission.start(m.id);
      return;
    }
    if (shop && p.inVehicle) this.hud.toast('Get out of the vehicle to enter this shop', 'warn', 1500);
  }

  computePrompt() {
    const p = this.player;
    if (!this.canControl || !p.alive) return '';
    const parts = [];
    const shop = this.nearShop();
    if (shop && !p.inVehicle) parts.push(`<kbd>E</kbd>${SHOP_META[shop.key].label}`);
    if (!this.mission.active) {
      const m = this.mission.nearbyStart();
      if (m) parts.push(`<kbd>E</kbd>Start “${m.name}”`);
    }
    if (p.inVehicle) {
      if (p.inVehicle.speedKmh < 25) parts.push('<kbd>F</kbd>Exit vehicle');
    } else {
      const v = this.vehicles.nearestEnterable();
      if (v) parts.push(`<kbd>F</kbd>${v.driver ? 'Hijack' : 'Enter'} ${v.type.name}`);
    }
    return parts.join('&nbsp;&nbsp;&nbsp;');
  }

  // ======================================================================================================
  // world events
  // ======================================================================================================
  getTargets() {
    if (this._targetsFrame === this.frameNo) return this._targets;
    const out = this._targets;
    out.length = 0;
    for (const p of this.peds.pool) if (p.active && p.alive) out.push(p);
    for (const c of this.police.cops) if (c.active && c.alive) out.push(c);
    this._targetsFrame = this.frameNo;
    return out;
  }

  getBlips() {
    return this.mission.getBlips();
  }
  getPoliceBlips() {
    const out = [];
    if (this.police.wanted <= 0) return out;
    for (const v of this.police.cars) if (v.active && !v.wrecked && v.driver === 'cop') out.push(v);
    for (const c of this.police.cops) if (c.active && c.alive) out.push(c);
    return out;
  }

  onPedHurt(ped, source) {
    if (source !== 'player') return;
    if (ped.role === 'cop') this.police.reportCrime('assault_cop', ped.x, ped.z);
    else if (ped.role === 'civ') this.police.reportCrime('hit_ped', ped.x, ped.z);
  }

  onPedKilled(ped, source) {
    const eco = this.economy;
    if (source === 'player') {
      eco.stats.kills++;
      if (ped.role === 'cop') {
        eco.stats.copsKilled++;
        this.police.reportCrime('kill_cop', ped.x, ped.z);
        this.pickups.spawn('ammo', ped.x + rand(-0.5, 0.5), ped.z + rand(-0.5, 0.5), 12);
      } else if (ped.role === 'civ') {
        this.police.reportCrime('kill_ped', ped.x, ped.z);
        if (Math.random() < 0.75) this.pickups.dropCash(ped.x, ped.z, Math.floor(rand(15, 110)));
      }
    }
    if (ped.role === 'civ') this.peds.notify('attack', ped.x, ped.z, 30, source);
    this.audio.thud();
  }

  onExplosion(x, z, radius, damage, vehicle, source) {
    const r2 = radius * radius;
    const p = this.player;
    for (const t of this.getTargets()) {
      const d2 = dist2(t.x, t.z, x, z);
      if (d2 < r2) t.damage(damage * (1 - Math.sqrt(d2) / radius) + 10, source === 'player' ? 'player' : 'explosion', t.x - x, t.z - z);
    }
    for (const v of this.vehicles.list) {
      if (v === vehicle || !v.active || v.wrecked) continue;
      const d2 = dist2(v.x, v.z, x, z);
      if (d2 < r2) {
        v.damage(damage * (1 - Math.sqrt(d2) / radius), source);
        if (!v.kinematic) {
          const d = Math.sqrt(d2) || 1;
          v.body.applyImpulse({ x: ((v.x - x) / d) * v.type.mass * 4, y: 0, z: ((v.z - z) / d) * v.type.mass * 4 }, true);
        } else if (v.aiData) this.traffic.knock(v, null);
      }
    }
    if (p.alive && !p.inVehicle && dist2(p.x, p.z, x, z) < r2) {
      p.takeDamage(damage * (1 - Math.sqrt(dist2(p.x, p.z, x, z)) / radius) * 0.9, 'explosion');
    }
    this.peds.notify('explosion', x, z, 70, source);
    this.cam.addShake(clamp(1 - Math.sqrt(dist2(p.x, p.z, x, z)) / 50, 0, 1));
    if (source === 'player' || (vehicle && vehicle.driver === 'player') || vehicle?.stolen) this.police.reportCrime('explosion', x, z);
  }

  onPlayerDied(source) {
    if (this.state === 'dead') return;
    this.state = 'dead';
    this.deadT = 0;
    this.deathKind = 'wasted';
    this.audio.stopEngine();
    this.audio.hornStop();
    this.hud.banner('WASTED', '', '', 4000);
    this.hud.el.banner.className = 'bad';
    this.failMissionQuietly('You were killed');
    this.events.emit('playerDied', source);
  }

  onBusted() {
    if (this.state !== 'playing') return;
    this.state = 'dead';
    this.deadT = 0;
    this.deathKind = 'busted';
    this.audio.stopEngine();
    this.audio.hornStop();
    if (this.player.inVehicle) {
      const v = this.player.inVehicle;
      v.driver = null;
      v.controls.throttle = 0; v.controls.brake = 1;
      this.player.exitVehicle(v.x, v.z, v.yaw);
    }
    this.hud.banner('BUSTED', '', '', 4000);
    this.failMissionQuietly('You were arrested');
  }

  failMissionQuietly(reason) {
    if (!this.mission.active) return;
    const def = this.mission.active.def;
    this.mission.abort(true);
    this.hud.toast(`Mission failed: ${def.name} — ${reason}`, 'bad', 3500);
    this.audio.missionFail();
  }

  respawn() {
    const kind = this.deathKind;
    const p = this.player;
    const S = this.layout.specials;
    this.ui.hide('gameover');
    let fee;
    let spot;
    if (kind === 'busted') {
      fee = Math.min(this.economy.cash, Math.max(100, Math.floor(this.economy.cash * 0.1)));
      spot = { x: S.police.marker.x, z: S.police.marker.z + 2 };
      for (const id of ['pistol', 'smg', 'shotgun']) {
        const w = this.economy.weapons[id];
        if (w?.owned) w.reserve = Math.floor(w.reserve * 0.5);
      }
    } else {
      fee = Math.min(this.economy.cash, Math.max(100, Math.floor(this.economy.cash * 0.05)));
      spot = { x: S.hospital.marker.x, z: S.hospital.marker.z + 2.5 };
    }
    this.economy.spend(fee);
    this.police.reset();
    p.revive();
    p.armor = 0;
    p.teleport(spot.x, spot.z, 0);
    p.model.group.rotation.set(0, 0, 0);
    this.cam.snap = true;
    this.cam.yaw = 0;
    this.state = 'playing';
    this.input.enabled = true;
    this.hud.setWanted(0, false);
    this.hud.setArrest(0);
    this.hud.updateWeapon();
    this.police.graceT = 4;
    this.hud.toast(kind === 'busted' ? `Released from custody. Fine: $${fee.toLocaleString()}` : `Hospital bill: $${fee.toLocaleString()}`, 'warn', 3500);
    this.saveGame(true);
    this.input.requestLock();
    this.hud.el.banner.classList.add('hidden');
  }

  // ======================================================================================================
  // main loop
  // ======================================================================================================
  frame(now) {
    requestAnimationFrame((t) => this.frame(t));
    const realMs = now - this.last;
    let dt = realMs / 1000;
    this.last = now;
    if (!(dt > 0)) dt = 0.016;
    dt = Math.min(dt, 0.05);
    this.frameNo++;

    if (!document.hidden) {
      if (!this.bench) {
        this.frameMsEMA = this.frameMsEMA ? this.frameMsEMA * 0.9 + realMs * 0.1 : realMs;
      } else {
        const b = this.bench;
        b.t += dt;
        if (b.t >= 0.6) { b.frames++; b.sum += realMs; }
        if (b.t >= 3.0) {
          const avg = b.frames > 0 ? b.sum / b.frames : realMs;
          const tier = avg <= 18.5 ? 'high' : avg <= 30 ? 'medium' : 'low';
          this.bench = null;
          this.frameMsEMA = avg;
          settings.applyPreset(tier, true);
          this.ui?.refreshSettings();
          const msg = `Graphics auto-set to ${tier.toUpperCase()} — change anytime in Settings.`;
          for (const id of ['menu-note', 'settings-msg']) {
            const el = document.getElementById(id);
            if (el) el.textContent = msg;
          }
        }
      }
    }

    // fps + dynamic resolution
    this._fpsAcc += dt; this._fpsFrames++;
    if (this._fpsAcc >= 1) {
      this.fps = this._fpsFrames / this._fpsAcc;
      this._fpsAcc = 0; this._fpsFrames = 0;
      this._resCooldownT = Math.max(0, this._resCooldownT - 1);
      this.adaptResolution();
    }

    try {
      this.step(dt);
    } catch (err) {
      this.fatal(err);
      return;
    }
    this.pipeline.render(dt);
    this.input.endFrame();
  }

  adaptResolution() {
    if (this.bench || (this.state !== 'playing' && this.state !== 'menu')) return;
    if (this._resCooldownT > 0) return;
    const targets = { low: 33.3, medium: 22.2, high: 17.2, custom: 22.2 };
    const target = targets[settings.get('quality')] || 22.2;
    if (this.frameMsEMA > target * 1.15 && this.dynRes > 0.55) {
      this._highMsCount++;
      this._lowMsCount = 0;
      if (this._highMsCount >= 2) {
        this.dynRes = Math.max(0.55, this.dynRes - 0.1);
        this._highMsCount = 0;
        this._resCooldownT = 3;
        this.applyResolution();
      }
    } else if (this.frameMsEMA < target * 1.0 && this.dynRes < 1) {
      this._lowMsCount++;
      this._highMsCount = 0;
      if (this._lowMsCount >= 4) {
        this.dynRes = Math.min(1, this.dynRes + 0.05);
        this._lowMsCount = 0;
        this._resCooldownT = 3;
        this.applyResolution();
      }
    } else {
      this._highMsCount = 0;
      this._lowMsCount = 0;
    }
  }

  runAutoBenchmark() {
    this.bench = { t: 0, frames: 0, sum: 0 };
    this.dynRes = 1;
    settings.applyPreset('medium');
    this.ui?.refreshSettings();
    const msg = 'Detecting best graphics settings…';
    for (const id of ['menu-note', 'settings-msg']) {
      const el = document.getElementById(id);
      if (el) el.textContent = msg;
    }
  }

  step(rawDt) {
    const st = this.state;
    if (st === 'loading') return;
    let scale = 1;
    if (st === 'paused') scale = 0;
    else if (st === 'playing') {
      if (this.ui.stack.includes('weapons')) scale = 0.15;
      else if (this.ui.modalOpen) scale = 0;
    } else if (st === 'dead') scale = 0.35;
    const dt = rawDt * scale;
    const player = this.player;

    if (dt > 0) {
      this.time += dt;
      const playing = st === 'playing' || st === 'dead';
      const inGame = st !== 'menu';

      // --- input -> player / vehicle controls
      let ctl = null;
      if (playing && st === 'playing' && this.canControl && player.alive && !player.inVehicle) {
        const i = this.input;
        ctl = {
          fwd: i.isDown('KeyW'), back: i.isDown('KeyS'), left: i.isDown('KeyA'), right: i.isDown('KeyD'),
          sprint: i.isDown('ShiftLeft') || i.isDown('ShiftRight'), jump: i.wasPressed('Space'), crouchToggle: i.wasPressed('KeyC'),
          walk: i.isDown('AltLeft') || i.isDown('AltRight'), aim: i.mouseDown[2], fire: i.mouseDown[0],
        };
      }

      // --- physics
      this.physics.update(dt, (h) => { this.vehicles.fixedPre(h); this.traffic.fixedStep(h); }, (h) => this.vehicles.fixedPost(h));

      // --- player
      if (inGame) {
        if (player.inVehicle) player.followVehicle(dt);
        else if (st === 'playing' || st === 'dead') player.update(dt, ctl);
        this.vehicles.update(dt);
        this.combat.update(dt);
        this.police.update(dt);
        this.mission.update(dt);
        this.pickups.update(dt);
        this.economy.stats.playTime += dt;
        if (player.alive && player.inVehicle) this.economy.stats.distance += Math.abs(player.inVehicle.speed) * dt;
      } else {
        this.vehicles.update(dt);
      }
      this.traffic.update(dt);
      this.peds.update(dt);
      this.markers.update(dt, this.camera.position);
      this.fx.update(dt, this.camera, this.renderer);
      this.effects.update(dt);

      // --- death sequence
      if (st === 'dead') {
        this.deadT += rawDt;
        if (this.deadT > (this.deathKind === 'busted' ? 1.6 : 2.6) && !this.ui.stack.includes('gameover')) {
          this.suppressUnlock();
          this.input.exitLock();
          this.hud.el.banner.classList.add('hidden');
          const fee = this.deathKind === 'busted' ? 'Police fine: 10% of your cash.' : 'Hospital bill: 5% of your cash.';
          this.ui.showGameOver(this.deathKind, fee);
        }
      }

      // --- autosave
      if (st === 'playing') {
        this._autosaveT += dt;
        if (this._autosaveT > 45) { this._autosaveT = 0; this.saveGame(true); }
      }
    }

    // --- camera (always)
    if (st === 'menu') this.cam.update(rawDt, 'menu');
    else if (dt > 0 || st === 'paused') this.cam.update(Math.min(rawDt, 0.05) * (scale > 0 ? 1 : 0), st === 'dead' ? 'follow' : 'follow');
    this.camera.updateMatrixWorld();

    // --- environment & visuals
    const focus = st === 'menu' ? { x: 0, z: 20 } : player;
    this.env.update(dt, this.camera, focus);
    this.city.update(dt, this.camera.position, this.time);
    this.ambient.update(dt, this.camera.position, this.time);

    // --- audio ambience
    if (st === 'playing' || st === 'menu' || st === 'dead') {
      let trafficNear = 0;
      for (const v of this.traffic.pool) {
        if (!v.active || v.kinematic === false) continue;
        const d = Math.hypot(v.x - this.camera.position.x, v.z - this.camera.position.z);
        trafficNear = Math.max(trafficNear, clamp(1 - d / 60, 0, 1) * clamp(Math.abs(v.speed) / 10, 0.3, 1));
      }
      this.audio.updateAmbient(dt, {
        rain: this.env.rainF, storm: this.env.stormF, night: this.env.nightF,
        trafficNear, speed: 0, wanted: this.police.wanted,
      });
      this.audio.updateSiren(st === 'menu' ? -1 : this.police.sirenDist);
    }

    // --- HUD
    if (st !== 'menu' && st !== 'loading') {
      this.hud.setPrompt(this.computePrompt());
      this.hud.update(rawDt, this.fps);
      const lockHint = st === 'playing' && !this.ui.modalOpen && !this.input.locked && !this.input.fallback;
      this.hud.el.lock.classList.toggle('hidden', !lockHint);
      if (this.ui.stack.includes('map')) this.ui.drawMap();
    }
  }

  fatal(err) {
    console.error(err);
    const el = document.getElementById('fatal');
    el.textContent = 'A runtime error occurred:\n\n' + (err && err.stack ? err.stack : String(err)) + '\n\nReload the page to continue.';
    el.classList.remove('hidden');
    this.state = 'loading';
  }
}
