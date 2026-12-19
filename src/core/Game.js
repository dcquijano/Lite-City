import { buildAirstrip, field, origin, resetFlight } from '../world/Flight.js';
import { Services } from '../ai/Services.js';
import { Excursions } from '../world/Excursions.js';
import { Neighborhood } from '../social/Neighborhood.js';
import { Director } from './Director.js';
import { ramps, rampMarkers, nearRamp, enterRamp } from '../world/Underground.js';
import { Harbor } from '../world/Harbor.js';
import * as THREE from 'three';
import { Emitter } from './Emitter.js';
import { CheatBuffer, applyCheat } from './Cheats.js';
import { CityLife } from '../social/CityLife.js';
import { Input, bindingLabel } from './Input.js';
import { TouchControls, detectTouch } from '../ui/TouchControls.js';
import { settings } from './Settings.js';
import { Assets } from './Assets.js';
import { Particles } from './Particles.js';
import { WorldEffects } from './Effects.js';
import { RenderPipeline } from './RenderPipeline.js';
import { PhysicsWorld } from '../physics/PhysicsWorld.js';
import { HarborStart, HARBOR } from '../world/HarborStart.js';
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
import { EmergencyManager } from '../ai/EmergencyManager.js';
import { TrafficManager } from '../ai/TrafficManager.js';
import { CombatSystem } from '../combat/CombatSystem.js';
import { WEAPON_ORDER } from '../combat/Weapons.js';
import { PoliceManager } from '../police/PoliceManager.js';
import { MissionSystem } from '../missions/MissionSystem.js';
import { Economy } from '../economy/Economy.js';
import { SaveSystem } from '../economy/SaveSystem.js';
import { PerfCapture } from './PerfCapture.js';
import { SHOP_META } from '../economy/Shops.js';
import { AudioManager } from '../audio/AudioManager.js';
import { UI } from '../ui/UI.js';
import { HUD } from '../ui/HUD.js';
import { clamp, dist2, rand } from '../utils/math.js';

const tick = () => new Promise((r) => setTimeout(r, 0));
const SHOP_KEYS = ['garage', 'hospital', 'gas', 'clothes', 'ammo'];
const TIER_FRAME_MS = { low: 33.3, medium: 22.2, high: 17.2, custom: 22.2 };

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
    this.slowestFrameMs = 16.7;
    this.perfCapture = new PerfCapture();
    this._slowResetT = 0;
    this.bench = null;
    this._resCooldownT = 0;
    this._highMsCount = 0;
    this._lowMsCount = 0;
    this._fpsAcc = 0;
    this._fpsFrames = 0;
    this._autosaveT = 0;
    this._targets = [];
    this._policeBlips = [];
    this._nextRender = 0;
    this._menuFocus = HARBOR;
    this._listenerForward = new THREE.Vector3();
    this._ambience = {};
    this._cityFocusVec = new THREE.Vector3();
    this._playerControls = {};
    this._frameCallback = (now) => this.frame(now);
    this._fixedPre = (dt) => { this.vehicles.fixedPre(dt); this.traffic.fixedStep(dt); this.emergency.fixedStep(dt); this.services.fixedStep(dt); };
    this._fixedPost = (dt) => this.vehicles.fixedPost(dt);
    this._targetsFrame = -1;
    this.frameNo = 0;
    this.suppressPause = false;
    this.deadT = 0;
    this.deathKind = null;
    this.failedMission = null;
    this.shopMarkers = [];
    this.cheatBuffer = new CheatBuffer();
  }

  get worldTime() { return this.time; }
  get canControl() { return this.state === 'playing' && !this.ui.modalOpen; }
  get activeFocus() { return this.excursions?.focusLocation || this.player; }

  // ======================================================================================================
  // initialisation
  // ======================================================================================================
  async init() {
    const tickP = (f, t) => this.ui?.setLoading(f, t);
    this.audio = new AudioManager();
    this.input = new Input(this.canvas);
    if (detectTouch()) this.input.enableTouch();

    // renderer & scene
    const options = { antialias: !!settings.get('antialias'), powerPreference: 'high-performance', stencil: false };
    const context = this.canvas.getContext('webgl2', options);
    this.renderer = context ? new THREE.WebGLRenderer({ canvas: this.canvas, context, ...options }) : null;
    if (this.renderer) {
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1;
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
      this.renderer.setClearColor(0x9dbfe0);
    }
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.3, 700);
    this.scene.add(this.camera);

    // UI shell first so we can show loading progress
    this.economy = new Economy();
    this.ui = new UI(this);
    this.input.gameplayContext = () => this.canControl && this.player?.alive;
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
    if (this.renderer) this.pipeline = new RenderPipeline(this);
    else {
      const { CanvasPipeline } = await import('./software/CanvasPipeline.js');
      this.pipeline = new CanvasPipeline(this);
    }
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
    this.emergency = new EmergencyManager(this);
    this.services = new Services(this);
    this.police = new PoliceManager(this);
    this.mission = new MissionSystem(this);
    this.hud = new HUD(this);
    this.life = new CityLife(this);
    this.excursions = new Excursions(this);
    buildAirstrip(this.excursions);
    this.harbor=new Harbor(this);
    rampMarkers(this);
    this.director=new Director(this);
    this.neighborhood = new Neighborhood(this);
    if (this.input.touch) this.touch = new TouchControls(this);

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
    settings.on('change', (key) => {
      if (key === 'fpsLimit') this._nextRender = 0;
      if (key === 'resScale') this.applyResolution();
      if (['quality', 'drawDistance', 'shadows', 'postfx', 'ibl'].includes(key)) this.applyGraphics();
      if (key === 'fov' && this.state === 'paused') this.cam.update(0);
    });
    window.addEventListener('resize', () => this.applyResolution());
    window.addEventListener('beforeunload', () => { if (this.state === 'playing' || this.state === 'paused') this.saveGame(true); });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.canControl) this.pause();
      this.last = performance.now();
      this._nextRender = this._fpsAcc = this._fpsFrames = 0;
    });
    this.input.on('unlock', () => {
      if (this.state === 'playing' && !this.suppressPause && !this.ui.modalOpen) this.pause();
    });
    this.input.on('keydown', (code, event) => this.onKey(code, event));
    this.canvas.addEventListener('mousedown', () => {
      if (this.state === 'playing' && !this.ui.modalOpen && !this.input.locked && !this.input.fallback) this.input.requestLock(true);
    });
    if (settings.fresh && this.input.touch) settings.applyPreset('low', true);
    this.applyGraphics();

    this.opening = new HarborStart(this);
    this.opening.show();
    tickP(1, 'Ready');
    await tick();
    this.state = 'menu';
    this.input.enabled = false;
    this.ui.showLoading(false);
    this.ui.showMain();
    this.last = performance.now();
    this.warmup();
    if (settings.fresh && this.renderer) this.runAutoBenchmark();
    if(import.meta.env?.DEV && /[?&](studio|preview)\b/.test(location.search)){
      const {launchStudio}=await import('../dev/Studio.js');
      launchStudio(this);
    }
    this._requestId = requestAnimationFrame(this._frameCallback);
  }

  /** Pre-populate traffic/peds so the menu backdrop is alive. */
  warmup() {
    this.traffic.populate(true);
    this.peds.populate(true);
    for (let i = 0; i < 40; i++) {
      this.peds.update(0.5);
    }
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
    const ratio = Math.min(window.devicePixelRatio || 1, this.input?.touch ? 1.5 : 2) * scale;
    if (r && r.getPixelRatio() !== ratio) r.setPixelRatio(ratio);
    if (w !== this._canvasWidth || h !== this._canvasHeight) {
      this._canvasWidth = w;
      this._canvasHeight = h;
      r?.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
    this.pipeline?.resize();
  }

  applyGraphics() {
    const r = this.renderer;
    this.applyResolution();
    const was = r?.shadowMap.enabled;
    this.shadowRig?.apply();
    if (was !== r?.shadowMap.enabled) {
      this.scene.traverse((o) => { if (o.material) { for (const m of [].concat(o.material)) m.needsUpdate = true; } });
    }
    this.drawDistanceSq = settings.get('drawDistance') ** 2;
    this.city.applyQuality();
    this.env.applyQuality();
    this.vehicles.applyQuality();
    this.effects.applyQuality();
    this.pipeline?.apply();
  }

  // ======================================================================================================
  // session management
  // ======================================================================================================
  async startNewGame() {
    this.startSession(null);
    this.saveGame(true);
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
    this.services.reset();
    this.emergency.reset();
    this.cheats = {};
    this.cheatBuffer.clear();
    this.audio.init();
    const p = this.player;
    this.ui.closeAll();
    this.ui.hide('main');
    this.opening.hide();
    this.ui.hide('gameover');
    this.mission.abort(true);
    this.mission.last = this.mission.startCar = null;
    this.police.reset();
    this.pickups.clearDrops();
    this.shopOpen = false;
    this.life.reset(save?.life);
    this.neighborhood.reset();
    this.excursions.reset(save?.properties);
    this.harbor.reset(save?.harbor);
    this.director.reset();
    this.mission.checkpoint = save?.checkpoint ?? null;
    this.mission.freeCare = !!save?.freeCare;
    this.mission.replay = null;
    if (p.inVehicle) {
      p.inVehicle.driver=null;
      p.exitVehicle(p.x, p.z, 0);
      this.audio.stopEngine();
    }
    for (const v of [...this.vehicles.list]) if (v.owned || v.mission || v.role==='depot') this.vehicles.remove(v);
    this.city.dives.found = new Set(save?.relics || []);
    if (save) {
      this.economy.fromJSON(save.economy);
      this.mission.fromJSON(save.missions);
      this.pickups.applyCollected(save.collected || []);
    } else {
      this.economy.reset(this.opening.driver);
      const starter = this.opening.car;
      Object.assign(this.economy.vehicles[0], HARBOR, { type: starter.typeId, color: starter.color, health: starter.maxHealth });
      this.mission.fromJSON({});
      this.pickups.applyCollected([]);
      this.pickups.resetCollectibles();
    }
    for (const rec of this.economy.vehicles) this.vehicles.spawnOwned(rec);
    // world state
    this.env.setTime(save?.time ?? this.opening.hour, true);
    if (save?.weather) this.env.restoreWeather(save.weather);
    const S = this.layout.specials.garage;
    const sx = save?.pos?.x ?? S.marker.x, sz = save?.pos?.z ?? S.marker.z + 2.5;
    p.revive();
    const vehicle = save ? this.economy.vehicles.find(v => v.uid === save.drivingUid)?.live : this.economy.vehicles[0].live;
    p.teleport(vehicle?.x ?? sx, vehicle?.z ?? sz, vehicle?.yaw ?? save?.pos?.yaw ?? 0);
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
    this.failedMission = null;
    this.state = 'playing';
    this.input.enabled = true;
    this.input.lockFails = 0;
    if (!this.input.touch) this.input.fallback = false;
    this.hud.show();
    this.hud.setWanted(0, false);
    this.hud.setObjective(null);
    this.hud.updateWeapon();
    this.hud.setArrest(0);
    this.audio.resume();
    if (vehicle?.active) this.vehicles.enter(vehicle);
    // living world around the player
    for (const v of this.traffic.pool) if (v.active && v.driver !== 'player') this.traffic.recycle(v);
    for (const q of this.peds.pool) if (q.active) q.despawn();
    this.traffic.populate(true);
    this.peds.populate(true);
    this._autosaveT = 0;
    this.perfCapture.markStartupComplete();
    this.input.requestLock();
    if (!save) {
      this.hud.subtitle(`${bindingLabel('forward')} Accelerate   ·   ${bindingLabel('left')} / ${bindingLabel('right')} Steer   ·   ${bindingLabel('map')} Map`, 5500);
    } else this.hud.toast('Game loaded', 'good', 1800);
    this.events.emit('sessionStart');
  }

  collectSave() {
    const p = this.player;
    this.vehicles.syncOwnedRecords();
    const v = p.inVehicle;
    const cafeFocus = this.excursions?.active === 'cafe' ? this.excursions.focusLocation : null;
    return {
      economy: this.economy.toJSON(),
      pos: cafeFocus
        ? { x: cafeFocus.x, z: cafeFocus.z, yaw: 0 }
        : { x: v ? v.x : p.x, z: v ? v.z : p.z, yaw: p.inVehicle ? v.yaw : p.yaw },
      health: p.health, armor: p.armor,
      time: this.env.time,
      drivingUid: v?.owned?.uid ?? null,
      weather: this.env.captureWeather(),
      life: this.life.toJSON(),
      properties:[...this.excursions.owned],
      harbor:{...this.harbor.story,done:[...this.harbor.story.done]},
      checkpoint:this.mission.checkpoint, freeCare:this.mission.freeCare,
      missions: this.mission.toJSON(),
      collected: this.pickups.foundIds,
      relics: [...this.city.dives.found],
    };
  }

  saveGame(quiet = false) {
    if(this.director?.active)return false;
    if (this.state === 'menu' || this.state === 'loading' || !this.player.alive) return false;
    const ok = SaveSystem.save(this.collectSave());
    if (!quiet) {
      this.hud.toast(ok ? 'Game saved' : 'Save failed (storage unavailable)', ok ? 'good' : 'bad', 1800);
      if (ok) this.audio.pickup();
    }
    return ok;
  }

  quitToMenu() {
    this.services.reset();
    this.excursions.exit();
    this.neighborhood.reset();
    this.emergency.reset();
    this.cheatBuffer.clear();
    this.life.stopDance();
    this.life.detach();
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
    this.opening.show();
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
    this.cheatBuffer.clear();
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
    this.input.lockFails = 0;
    if (!this.input.touch) this.input.fallback = false;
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
    if (this.state === 'playing') this.input.requestLock();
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
  onKey(code, event) {
    if(this.director?.active)return this.director.key(code);
    if (this.state === 'loading' || this.state === 'menu') {
      if (code === 'Escape' && this.ui.modalOpen) this.ui.back();
      return;
    }
    const ui = this.ui;
    if (this.canControl && code === 'Backquote') {
      event.preventDefault();
      this.pause();
      document.getElementById('cheat-code').focus();
      return;
    }
    if (code === 'Escape') {
      if (ui.stack.includes('confirm')) { ui.back(); return; }
      if (ui.stack.includes('shop')) return this.closeShop();
      if (ui.stack.includes('map')) return this.closeMap();
      if (ui.stack.includes('weapons')) return this.closeWeapons();
      if (ui.stack.includes('missionfail')) return;
      if (this.state === 'dead') return;
      if (this.state === 'playing') return this.pause();
      if (this.state === 'paused') return this.resume();
      return;
    }
    if(this.excursions.active && this.state==='playing'){
      if(this.excursions.road)return this.excursions.road.key(code);
      if(this.excursions.air&&this.input.matches('reload',code)){
        resetFlight(this.excursions);
        return;
      }
      if(this.input.matches('camera',code)){this.excursions.cockpit=!this.excursions.cockpit;return;}
      if(this.input.matches('vehicle',code) && this.excursions.isWatercraftActive()) {
        this.excursions.disembark();
        return;
      }
      if(this.input.matches('interact',code)) {
        if (this.excursions.isWatercraftActive() && this.excursions.canReturnAtMarina()) this.excursions.returnRental();
        else this.excursions.exit();
      }
      return;
    }
    if (this.input.matches('life',code) && !event?.target?.matches('input, select')) {
      if (this.state==='paused' && ui.stack.at(-1)==='pause') return this.resume();
      if (this.canControl && this.player.alive) {
        this.pause();
        return ui.selectPause('life');
      }
    }
    if (this.state === 'paused' && ui.stack.at(-1) === 'pause' && this.input.matches('map', code)) {
      if (!event?.target?.matches('input, select, canvas')) ui.selectPause('map');
      return;
    }
    if (this.state !== 'playing') return;
    if (this.input.matches('map', code)) {
      if (ui.stack.includes('map') || !ui.modalOpen) event?.preventDefault();
      if (ui.stack.includes('map')) this.closeMap();
      else if (!ui.modalOpen) this.openMap();
      return;
    }
    if (this.input.matches('weaponWheel', code) && !event?.shiftKey) {
      if (ui.stack.includes('weapons')) { event?.preventDefault(); this.closeWeapons(); }
      else if (!ui.modalOpen && !this.player.inVehicle && this.player.alive) { event?.preventDefault(); this.openWeapons(); }
      return;
    }
    if (ui.stack.includes('weapons')) {
      const n = this.input.weaponSlot(code);
      if (n >= 0) {
        event?.preventDefault();
        if (this.combat.select(WEAPON_ORDER[n])) this.closeWeapons();
      }
      return;
    }
    if (ui.modalOpen || !this.player.alive) return;
    // Direct GTA-style keyboard cheat typing during live gameplay (no pause or console needed).
    if (!event?.ctrlKey && !event?.altKey && !event?.metaKey && !event?.target?.matches?.('input, select, textarea')) {
      const matched = this.cheatBuffer.push(event?.key || code);
      if (matched) {
        const result = applyCheat(this, matched);
        if (result) {
          this.audio.click();
          this.hud.toast(`Cheat: ${result}`, 'good', 2600);
        }
      }
    }
    if (this.input.matches('dance',code)) return this.life.toggleDance();
    if (this.input.matches('camera', code) && this.player.inVehicle) return this.cam.toggleView();
    if (this.input.matches('vehicle', code)) {
      if (this.vehicles.transition?.kind === 'enter') {
        this.vehicles.cancelTransition();
      } else if (this.player.inVehicle) {
        this.vehicles.beginExit(false);
      } else {
        const v = this.vehicles.nearestEnterable();
        if (v) this.vehicles.beginEnter(v);
      }
    } else if (this.input.matches('interact', code)) this.interact();
    else if (this.input.matches('radio', code) && this.player.inVehicle) this.cycleRadio();
  }

  cycleRadio() {
    const a = this.audio;
    if (!a.radioOn) this.radioName = a.toggleRadio();
    else if (a.station === a.stationCount - 1) { a.toggleRadio(); this.radioName = ''; this.hud.toast('Radio off', 'info', 1200); return; }
    else this.radioName = a.nextStation();
    this.hud.toast(`♪ ${this.radioName}`, 'info', 1800);
    this.hud.subtitle(`Radio · ${this.radioName}`);
  }

  nearShop() {
    const p = this.player;
    for (const s of this.shopMarkers) if (Math.hypot(s.pos.x - p.x, s.pos.z - p.z) < 3.4) return s;
    return null;
  }

  _strandedVehicle() {
    const p = this.player;
    if (p.inVehicle) {
      const v = p.inVehicle;
      return v.outOfFuel && !v.wrecked && Math.abs(v.speedKmh) < 5 ? v : null;
    }
    const nearV = this.vehicles.nearestEnterable();
    return nearV && nearV.outOfFuel && !nearV.wrecked ? nearV : null;
  }

  /** Deliver emergency roadside fuel to a stranded vehicle (free goodwill splash if broke). */
  callRoadsideHelp(v) {
    if (!v || !v.outOfFuel || v.wrecked) return false;
    const fee = this.economy.canAfford(45) ? 45 : 0;
    const frac = fee > 0 ? 0.25 : 0.15;
    if (fee > 0) this.economy.spend(fee);
    v.refuel(v.drivetrain.fuelMax * frac);
    this.audio.click();
    this.hud.toast(
      fee > 0
        ? `Roadside help delivered ${Math.round(frac * 100)}% fuel ($${fee})`
        : `Roadside help delivered ${Math.round(frac * 100)}% emergency fuel`,
      'good',
      2400,
    );
    return true;
  }

  interact() {
    const p = this.player;
    const ramp=nearRamp(this);
    if(ramp)return enterRamp(this,ramp);
    const shop = this.nearShop();
    if (shop && !p.inVehicle) {
      this.audio.click();
      this.openShop(shop.key);
      return;
    }
    const stranded = this._strandedVehicle();
    if (stranded && p.inVehicle) {
      this.callRoadsideHelp(stranded);
      return;
    }
    const m = !this.mission.active ? this.mission.nearbyStart() : null;
    if (m) {
      this.mission.start(m.id);
      return;
    }
    const craft = !p.inVehicle ? this.excursions.nearestBoardable(p) : null;
    if (craft) {
      this.audio.click();
      this.excursions.boardCraft(craft.id);
      return;
    }
    if (this.mission.active?.divert && this.mission.active.stage===1 && !this.mission.active.clinic) return this.mission.active.divert();
    const point=this.harbor.nearby();
    if(point)return this.harbor.use(point);
    if (this.life.interact()) return;
    const civilian = this.peds.talkTarget();
    if (civilian && this.peds.talk(civilian)) return;
    if (shop && p.inVehicle) {
      this.hud.toast('Get out of the vehicle to enter this shop', 'warn', 1500);
      return;
    }
    if (stranded) this.callRoadsideHelp(stranded);
  }

  computePrompt() {
    const p = this.player;
    if (!this.canControl || !p.alive) { this.hud.setPrompt(''); return; }
    const shop = this.nearShop();
    const ramp=nearRamp(this);
    if(ramp)return this.hud.setPrompt('<span><kbd>'+bindingLabel('interact')+'</kbd>'+ramp.label+'</span>',ramp.x,2,ramp.z);
    const strandedInCar = p.inVehicle ? this._strandedVehicle() : null;
    const mission = this.mission.active || (shop && !p.inVehicle) || strandedInCar ? null : this.mission.nearbyStart();
    const vehicle = p.inVehicle || this.vehicles.nearestEnterable();
    const social = !shop && !mission && this.life.nearby();
    const craft = !shop && !mission && !social && !p.inVehicle ? this.excursions.nearestBoardable(p) : null;
    const point=!shop&&!mission&&!craft&&this.harbor.nearby();
    if(point)return this.hud.setPrompt('<span><kbd>'+bindingLabel('interact')+'</kbd>'+point.label+'</span>',
      point.x,this.layout.groundY(point.x,point.z)+1.85,point.z);
    const civilian = !shop && !mission && !social && !craft && this.peds.talkTarget();
    const divert = this.mission.active?.divert && this.mission.active.stage===1 && !this.mission.active.clinic && (!shop || p.inVehicle);
    const stranded = strandedInCar || (!shop && !mission && !social && !craft && !civilian && !divert ? this._strandedVehicle() : null);
    const roadsideLabel = this.economy.canAfford(45) ? 'Call roadside fuel ($45)' : 'Call roadside fuel (Free)';
    const craftLabel = craft ? `Board ${craft.id === 'ski' ? 'Jet ski' : 'Speedboat'}` : '';
    const interact = divert ? 'Divert to clinic' : civilian ? 'Talk' : social ? social.label : craftLabel ? craftLabel : shop && !p.inVehicle ? SHOP_META[shop.key].label : mission ? `Start “${mission.name}”` : stranded ? roadsideLabel : '';
    const enter = vehicle && (!p.inVehicle || Math.abs(vehicle.speedKmh) < 25)
      ? (p.inVehicle ? 'Exit vehicle' : `${vehicle.driver ? 'Hijack' : 'Enter'} ${vehicle.type.name}`) : '';
    const target = divert ? p : interact ? (mission?.start ?? shop?.pos ?? civilian ?? social ?? craft ?? stranded) : enter ? vehicle : null;
    if (!target) { this.hud.setPrompt(''); return; }
    const bindings = settings.get('bindings');
    if (interact !== this._promptInteract || enter !== this._promptEnter || bindings !== this._promptBindings || bindingLabel('interact')!==this._promptKey) {
      this._promptKey=bindingLabel('interact');
      this._promptInteract = interact;
      this._promptEnter = enter;
      this._promptBindings = bindings;
      this._promptHtml = (interact ? `<span><kbd>${bindingLabel('interact')}</kbd>${interact}</span>` : '')
        + (enter ? `<span><kbd>${bindingLabel('vehicle')}</kbd>${enter}</span>` : '');
    }
    this.hud.setPrompt(this._promptHtml, target.x, this.layout.groundY(target.x, target.z) + 1.85, target.z);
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
    const medic = this.emergency.medic;
    if (medic?.active && medic.alive) out.push(medic);
    this._targetsFrame = this.frameNo;
    return out;
  }

  getBlips() {
    const blips = [...this.mission.getBlips(), origin,field,...ramps,...this.harbor.blips];
    const response = this.emergency.blip;
    return response ? [...blips, response] : blips;
  }
  getPoliceBlips() {
    const out = this._policeBlips;
    out.length = 0;
    if (this.police.wanted <= 0) return out;
    for (const v of this.police.cars) if (v.active && !v.wrecked && v.driver === 'cop') out.push(v);
    for (const c of this.police.cops) if (c.active && c.alive) out.push(c);
    for (const b of this.police.roadblocks.blips) out.push(b);
    if (this.police.heli.blip) out.push(this.police.heli.blip);
    return out;
  }

  onPedHurt(ped, source) {
    if (source !== 'player') return;
    if (ped.role === 'cop') this.police.reportCrime('assault_cop', ped.x, ped.z);
    else if (ped.role === 'civ' || ped.role === 'medic') this.police.reportCrime('hit_ped', ped.x, ped.z);
  }

  onPedKilled(ped, source) {
    const eco = this.economy;
    if (source === 'player') {
      eco.stats.kills++;
      if (ped.role === 'cop') {
        eco.stats.copsKilled++;
        this.police.reportCrime('kill_cop', ped.x, ped.z);
        this.pickups.spawn('ammo', ped.x + rand(-0.5, 0.5), ped.z + rand(-0.5, 0.5), 12);
      } else if (ped.role === 'civ' || ped.role === 'medic') {
        this.police.reportCrime('kill_ped', ped.x, ped.z);
        if (ped.role === 'civ' && Math.random() < 0.75) this.pickups.dropCash(ped.x, ped.z, Math.floor(rand(15, 110)));
      }
    }
    if (ped.role === 'civ') this.peds.notify('attack', ped.x, ped.z, 30, source);
    this.audio.thud(ped.model.group.position);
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
      p.takeDamage(damage * (1 - Math.sqrt(dist2(p.x, p.z, x, z)) / radius) * 0.9, 'explosion', x, z);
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
    this.hud.banner('EMERGENCY EXTRACTION', '', 'bad', 4000);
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
    this.player.crouch = false;
    this.player.aiming = false;
    this.player.model.setWeapon('none');
    this.hud.banner('TAKEN INTO CUSTODY', 'Hands up — surrendering to police', 'warn', 4000);
    this.failMissionQuietly('You were arrested');
  }

  failMissionQuietly(reason) {
    this.failedMission = this.mission.active?.def ?? null;
    if (!this.mission.active) return;
    const def = this.mission.active.def;
    this.mission.abort(true);
    this.hud.toast(`Mission failed: ${def.name} — ${reason}`, 'bad', 3500);
    this.audio.missionFail();
  }

  retryAfterDeath() {
    const def = this.failedMission;
    if (!def) return;
    this.respawn();
    if (def.bus) return this.life.driveBus(true);
    if (def.needsVehicle) {
      const { x, z } = def.start;
      const vehicle = this.vehicles.nearestVehicle(x, z, 28, (v) => !v.driver)
        ?? this.vehicles.create('sedan', 0x526878, 'parked');
      vehicle.place(x, z, def.start.yaw ?? 0);
      this.vehicles.enter(vehicle);
    } else {
      this.player.teleport(def.start.x, def.start.z, def.start.yaw ?? 0);
    }
    this.mission.start(def.id);
  }

  respawn() {
    const kind = this.deathKind;
    const p = this.player;
    const S = this.layout.specials;
    this.ui.hide('gameover');
    this.failedMission = null;
    let fee;
    let spot;
    if (kind === 'busted') {
      fee = Math.min(this.economy.cash, Math.max(100, Math.floor(this.economy.cash * 0.1)));
      spot = { x: S.police.marker.x, z: S.police.marker.z + 2 };
      for (const id of WEAPON_ORDER) {
        const w = this.economy.weapons[id];
        if (w?.owned && w.reserve) w.reserve = Math.floor(w.reserve * 0.5);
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
    this.input.lockFails = 0;
    if (!this.input.touch) this.input.fallback = false;
    this.hud.setWanted(0, false);
    this.hud.setArrest(0);
    this.combat.refreshWeaponState();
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
    this._requestId = requestAnimationFrame(this._frameCallback);
    const limit = this.bench ? 0 : settings.get('fpsLimit');
    if (limit > 0) {
      if (now < this._nextRender - 0.5) return;
      const period = 1000 / limit;
      this._nextRender = (this._nextRender > now - period ? this._nextRender : now) + period;
    }
    const realMs = Math.max(0, now - this.last);
    const elapsed = realMs / 1000;
    this.last = now;
    const dt = Math.min(elapsed || 0.016, 0.05);
    this.frameNo++;

    if (!document.hidden) {
      if (!this.bench) {
        this.frameMsEMA = this.frameMsEMA ? this.frameMsEMA * 0.9 + realMs * 0.1 : realMs;
        this._slowResetT += elapsed;
        if (this._slowResetT > 4) { this.slowestFrameMs = realMs; this._slowResetT = 0; }
        else if (realMs > this.slowestFrameMs && realMs < 500) this.slowestFrameMs = realMs;
      } else {
        const b = this.bench;
        b.t += elapsed;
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
    if (!document.hidden && realMs > 0) {
      this._fpsAcc += elapsed;
      this._fpsFrames++;
      if (this._fpsAcc >= 1) {
        this.fps = this._fpsFrames / this._fpsAcc;
        if (this.state==='playing' && !this.bench) {
          const budget = Math.min(settings.get('fpsLimit') || 60, this.input.touch ? 30 : 48);
          const ratio = this.fps / budget;
          this.populationScale = clamp((this.populationScale ?? 1) + (ratio<.78 ? -.08 : ratio>.94 ? .04 : 0), .55, 1);
        }
        this._fpsAcc = this._fpsFrames = 0;
        this._resCooldownT = Math.max(0, this._resCooldownT - 1);
        this.adaptResolution();
      }
    }

    try {
      const trip=this.excursions;
      this.input.pollController(dt,!!(this.player.inVehicle||trip.road?.driving||trip.air||trip.isWatercraftActive()));
      this.ui.update(now);
      if(this.director.active)this.director.update(dt);
      else{
        this.step(dt);
        this.director.record();
      }
      this.pipeline.render(dt);
      if(this.director.photo)this.director.exportPhoto();
    } catch (err) {
      this.fatal(err);
      return;
    }
    this.input.endFrame();
  }

  adaptResolution() {
    if (this.bench || (this.state !== 'playing' && this.state !== 'menu')) return;
    if (this._resCooldownT > 0) return;
    const limit = settings.get('fpsLimit');
    const target = Math.max(this.renderer ? TIER_FRAME_MS[settings.get('quality')] || 22.2 : 40, limit ? 1000 / limit : 0);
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
    const activityActive = !!this.excursions.active;
    const player = this.player;

    if (dt > 0) {
      this.time += dt;
      this.harbor?.update(dt);
      const playing = st === 'playing' || st === 'dead';
      const inGame = st !== 'menu';

      let ctl = null;
      if (activityActive) {
        this.excursions.update(dt);
      } else {
        // --- input -> player / vehicle controls
        if (playing && st === 'playing' && this.canControl && player.alive && !player.inVehicle) {
          const i = this.input;
          ctl = this._playerControls;
          ctl.fwd = i.isActionDown('forward');
          ctl.back = i.isActionDown('back');
          ctl.left = i.isActionDown('left');
          ctl.right = i.isActionDown('right');
          ctl.sprint = i.isActionDown('sprint');
          ctl.jump = i.wasActionPressed('jump');
          ctl.dive = i.isActionDown('crouch');
          ctl.rise = i.isActionDown('jump');
          ctl.crouchToggle = i.wasActionPressed('crouch');
          ctl.walk = i.isActionDown('walk');
          ctl.aim = i.isActionDown('aim');
          ctl.fire = i.isActionDown('attack');
        }

        // Sample once before simulation so a slow frame never advances multiple
        // physics ticks using a stale brake or steering command.
        this.vehicles.sampleControls(dt);
      }

      // --- physics
      this.physics.update(dt, this._fixedPre, this._fixedPost);

      // --- player & world systems (shared single city tick even during activities)
      if (inGame) {
        if (!activityActive) {
          if (player.inVehicle) player.followVehicle(dt);
          else if (st === 'playing' || st === 'dead') player.update(dt, ctl);
        }
        this.vehicles.update(dt);
        if (!activityActive) {
          this.combat.update(dt);
          this.police.update(dt);
          this.mission.update(dt);
          this.life.update(dt);
          this.pickups.update(dt);
          if (player.alive && player.inVehicle) this.economy.stats.distance += Math.abs(player.inVehicle.speed) * dt;
        }
        this.emergency.update(dt);
        this.services.update(dt);
        this.excursions.syncWorldCraft?.(this.time);
        this.economy.stats.playTime += dt;
      } else {
        this.vehicles.update(dt);
      }
      this.traffic.update(dt);
      this.peds.update(dt);
      this.neighborhood.update(dt);
      this.markers.update(dt, this.camera.position);
      this.fx.update(dt, this.camera, this.renderer);
      this.effects.update(dt);

      // --- death sequence
      if (st === 'dead' && !activityActive) {
        this.deadT += rawDt;
        if (this.deadT > (this.deathKind === 'busted' ? 2.1 : 2.6) && !this.ui.stack.includes('gameover')) {
          this.suppressUnlock();
          this.input.exitLock();
          this.hud.el.banner.classList.add('hidden');
          const fee = this.deathKind === 'busted' ? 'Police fine: 10% of your cash.' : 'Hospital bill: 5% of your cash.';
          this.ui.showGameOver(this.deathKind, fee);
        }
      }

      // --- autosave
      if (st === 'playing' && !activityActive) {
        this._autosaveT += dt;
        if (this._autosaveT > 45) { this._autosaveT = 0; this.saveGame(true); }
      }
    }

    // --- camera (always)
    if (st === 'menu') this.opening.frame(rawDt);
    else if (!activityActive && (dt > 0 || st === 'paused')) this.cam.update(dt > 0 ? rawDt : 0);
    if (!activityActive && this.mission.active && this.mission.intro>0) {
      const t=this.mission.intro/2.4, a=this.cam.yaw+1.2*t;
      this.camera.position.set(player.x-Math.sin(a)*(6+12*t),3+11*t,player.z-Math.cos(a)*(6+12*t));
      this.camera.lookAt(player.x,1,player.z);
    }
    this.city.landmarks.frameFinale(this, dt);
    this.camera.updateMatrixWorld();

    // --- environment & visuals
    const focus = st === 'menu' ? this._menuFocus : this.activeFocus;
    this.env.update(dt, this.camera, focus);
    const underwater = st !== 'menu' && !activityActive && player.swimming && this.camera.position.y < 0;
    this.env.sky.visible = this.env.stars.visible = this.env.moonSprite.visible = !underwater;
    if (underwater) {
      const fog = this.scene.fog;
      fog.color.setHex(player.diveDepth > 15 ? 0x07476a : 0x117d89);
      fog.near = .5;
      fog.far = 44 - player.diveDepth * .45;
      this.renderer?.setClearColor(fog.color);
      this.env.rain.visible = this.env.splashMesh.visible = false;
    }
    const cityTarget = activityActive
      ? this._cityFocusVec.set(focus.x, this.excursions.indoor ? 0 : this.camera.position.y, focus.z)
      : this.camera.position;
    this.city.update(dt, cityTarget, this.time);
    this.ambient.update(dt, cityTarget, this.time);
    if (activityActive) this.touch?.sync(st === 'playing' && !this.ui.modalOpen, false);

    // The camera is the spatial listener. Menus and enclosed cabins filter the world bus.
    if (this.audio.ok) {
      const vehicle = player.inVehicle;
      const cameraPosition = this.camera.position;
      const forward = this.camera.getWorldDirection(this._listenerForward);
      this.audio.updateListener(cameraPosition, Math.atan2(forward.x, forward.z));
      const inCockpit = this.cam?.mode === 'cockpit' && !!vehicle && vehicle.typeId !== 'motorcycle';
      const room = underwater ? 'underwater' : (this.excursions?.indoor ? this.excursions.active : null);
      this.audio.setWorldMix(underwater || !!room || (!!vehicle && vehicle.typeId !== 'motorcycle'), st === 'paused' || (st !== 'menu' && this.ui.modalOpen), inCockpit, room, 0);
      this.audio.setDucking?.((this.hud?._subtitleT || 0) > 0.05 || (this.police?.wanted > 0 && !!this.police?.sirenVehicle && this.police.sirenDist < 65));

      let trafficNear = 0;
      const pvX = vehicle?.vx ?? 0, pvZ = vehicle?.vz ?? 0;
      for (const v of this.traffic.pool) {
        if (!v.active || !v.kinematic) continue;
        const d2 = dist2(v.x, v.z, cameraPosition.x, cameraPosition.z);
        if (d2 >= 60 ** 2) continue;
        const d = Math.sqrt(d2);
        trafficNear = Math.max(trafficNear, (1 - d / 60) * clamp(Math.abs(v.speed) / 10, 0.3, 1));
        if (d < 14) {
          const relSpd = Math.hypot((v.vx || 0) - pvX, (v.vz || 0) - pvZ);
          if (relSpd > 11) this.audio.passingTraffic?.(relSpd, d, v.group.position, this.env.wetF);
        }
      }
      const ambience = this._ambience;
      ambience.rain = this.env.rainF;
      ambience.storm = this.env.stormF;
      ambience.night = this.env.nightF;
      ambience.trafficNear = trafficNear;
      ambience.speed = vehicle ? Math.abs(vehicle.speed) / vehicle.type.maxSpeed : 0;
      ambience.wanted = this.police.wanted;
      ambience.district = this.layout.districtAt(focus.x, focus.z)?.id;
      this.audio.updateAmbient(dt, ambience);
      const siren = st === 'menu' ? null : this.police.sirenVehicle;
      this.audio.updateSiren(siren ? this.police.sirenDist : -1, siren?.group.position, rawDt, siren);
    }

    // --- HUD
    if (!activityActive && st !== 'menu' && st !== 'loading') {
      this.computePrompt();
      this.hud.update(rawDt, this.fps);
      const lockHint = st === 'playing' && !this.ui.modalOpen && !this.input.locked && !this.input.fallback;
      this.hud.el.lock.classList.toggle('hidden', !lockHint);
    }
    this.touch?.sync(
      st === 'playing' && !this.ui.modalOpen && !!this.player?.alive,
      activityActive ? !!this.excursions.road?.driving : !!this.player?.inVehicle,
    );
  }

  fatal(err) {
    cancelAnimationFrame(this._requestId);
    console.error(err);
    const el = document.getElementById('fatal');
    el.textContent = 'A runtime error occurred:\n\n' + (err && err.stack ? err.stack : String(err)) + '\n\nReload the page to continue.';
    el.classList.remove('hidden');
    this.state = 'loading';
  }
}
