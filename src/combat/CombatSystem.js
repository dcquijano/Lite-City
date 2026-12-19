import * as THREE from 'three';
import { WEAPONS, WEAPON_ORDER } from './Weapons.js';
import { RAY_SOLID } from '../physics/PhysicsWorld.js';
import { WEAPON_ACTIONS } from '../core/Input.js';
import { angleDiff, clamp } from '../utils/math.js';

const MAX_TRACERS = 18;
const CANNON_RELOAD = 2.4;
const CANNON_RANGE = 165;

/** Melee + hitscan shooting, reloading, ammo and weapon switching. */
export class CombatSystem {
  constructor(game) {
    this.game = game;
    this.cooldown = 0;
    this.reloadT = 0;
    this.reloading = false;
    this.attackT = -1; // melee progress seconds
    this.attackDur = 0.3;
    this.attackHitDone = false;
    this.recoil = 0;
    this.fireHeld = false;
    this.lastShotT = -10;
    this.lastMeleeT = -10;
    this.meleeCombo = 0;
    this.rockets = [];

    // tracers (bullet + plasma energy bolts)
    this.tPos = new Float32Array(MAX_TRACERS * 6);
    this.tLife = new Float32Array(MAX_TRACERS);
    this.tNext = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.tPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.tracerMat = new THREE.LineBasicMaterial({ color: 0xffe6a0, transparent: true, opacity: 0.85, depthWrite: false, fog: false });
    this.tracers = new THREE.LineSegments(geo, this.tracerMat);
    this.tracers.frustumCulled = false;
    game.scene.add(this.tracers);

    this.pPos = new Float32Array(MAX_TRACERS * 6);
    this.pLife = new Float32Array(MAX_TRACERS);
    this.pNext = 0;
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.plasmaMat = new THREE.LineBasicMaterial({ color: 0x38f2ff, transparent: true, opacity: 0.95, depthWrite: false, fog: false });
    this.plasmaTracers = new THREE.LineSegments(pGeo, this.plasmaMat);
    this.plasmaTracers.frustumCulled = false;
    game.scene.add(this.plasmaTracers);

    this.rocketGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.48, 8);
    this.rocketGeo.rotateX(Math.PI / 2);
    this.rocketMat = new THREE.MeshStandardMaterial({ color: 0xc83e2b, emissive: 0xff6a1a, emissiveIntensity: 0.8, roughness: 0.35 });
    this._o = {};
    this._d = new THREE.Vector3();
    this._impact = new THREE.Vector3();
  }

  get eco() {
    return this.game.economy;
  }
  get currentWeapon() {
    return WEAPONS[this.eco.equippedWeapon] || WEAPONS.fist;
  }
  get state() {
    return this.eco.weapons[this.currentWeapon.id] || { owned: true, mag: 0, reserve: 0 };
  }

  refreshWeaponState() {
    const w = this.eco.weapons[this.eco.equippedWeapon];
    if (!w || !w.owned) this.eco.equippedWeapon = 'fist';
    this.game.player.model.setWeapon(this.currentWeapon.model);
    this.game.hud?.updateWeapon();
  }

  ownedList() {
    return WEAPON_ORDER.filter((id) => this.eco.weapons[id]?.owned);
  }

  select(id) {
    if (!this.eco.weapons[id]?.owned) return false;
    if (this.eco.equippedWeapon !== id) {
      this.eco.equippedWeapon = id;
      this.reloading = false;
      this.reloadT = 0;
      this.attackT = -1;
      this.game.audio.click();
    }
    this.refreshWeaponState();
    return true;
  }

  cycle(dir) {
    const list = this.ownedList();
    const i = list.indexOf(this.eco.equippedWeapon);
    this.select(list[(i + dir + list.length) % list.length]);
  }

  startReload() {
    const w = this.currentWeapon;
    const st = this.state;
    if (this.game.cheats?.ammo || w.type !== 'ranged' || this.reloading) return;
    if (st.mag >= w.mag || st.reserve <= 0) return;
    this.reloading = true;
    this.reloadT = w.reload;
    this.game.audio.reload();
    this.game.hud?.toast('Reloading…', 'info', 800);
  }

  update(dt) {
    const g = this.game, p = g.player, inp = g.input;
    this.cooldown -= dt;
    this.recoil = Math.max(0, this.recoil - dt * 6);
    p.anim.recoil = this.recoil;

    // tracers fade
    let any = false;
    let anyP = false;
    for (let i = 0; i < MAX_TRACERS; i++) {
      if (this.tLife[i] > 0) {
        this.tLife[i] -= dt;
        any = true;
        if (this.tLife[i] <= 0) for (let k = 0; k < 6; k++) this.tPos[i * 6 + k] = 0;
      }
      if (this.pLife[i] > 0) {
        this.pLife[i] -= dt;
        anyP = true;
        if (this.pLife[i] <= 0) for (let k = 0; k < 6; k++) this.pPos[i * 6 + k] = 0;
      }
    }
    if (any) this.tracers.geometry.attributes.position.needsUpdate = true;
    if (anyP) this.plasmaTracers.geometry.attributes.position.needsUpdate = true;
    this._updateRockets(dt);

    if (this.reloading) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) {
        const w = this.currentWeapon, st = this.state;
        const fill = Math.min(w.mag - st.mag, st.reserve);
        st.mag += fill;
        st.reserve -= fill;
        this.reloading = false;
        g.hud?.updateWeapon();
      }
    }

    // Interrupted attacks cannot land after entering a vehicle or swimming.
    if (p.swimming || p.inVehicle) this.attackT = -1;
    // melee animation
    if (this.attackT >= 0) {
      this.attackT += dt;
      p.anim.attack = clamp(this.attackT / this.attackDur, 0, 1);
      if (!this.attackHitDone && this.attackT >= this.attackDur * 0.45) {
        this.attackHitDone = true;
        this.meleeHit();
      }
      if (this.attackT >= this.attackDur) {
        this.attackT = -1;
        p.anim.attack = -1;
      }
    } else p.anim.attack = -1;

    if (g.canControl && p.alive && p.inVehicle?.turret) {
      const tank = p.inVehicle;
      tank.turret.rotation.y = g.cam.yaw - tank.yaw;
      if ((inp.isActionDown('attack') || inp.wasActionPressed('attack')) && this.cannonReady(tank)) {
        const aim = g.cam.getAimRay(this._o);
        // Converge on the crosshair, then recheck from the hull for close cover.
        const hit = g.physics.raycast(aim.ox, aim.oy, aim.oz, aim.dx, aim.dy, aim.dz, CANNON_RANGE, RAY_SOLID, tank.collider);
        const ped = this.firstPedHit(aim.ox, aim.oy, aim.oz, aim.dx, aim.dy, aim.dz, hit?.t ?? CANNON_RANGE);
        const t = ped?.distance ?? hit?.t ?? CANNON_RANGE;
        this.fireCannon(tank, aim.ox + aim.dx * t, aim.oy + aim.dy * t, aim.oz + aim.dz * t, 'player', !!(hit || ped));
      }
    }
    if (!g.canControl || p.inVehicle || p.swimming || !p.alive) {
      p.aiming = false;
      return;
    }
    const w = this.currentWeapon;
    // weapon keys
    for (let i = 0; i < WEAPON_ACTIONS.length; i++) {
      if (inp.wasActionPressed(WEAPON_ACTIONS[i])) this.select(WEAPON_ORDER[i]);
    }
    if (inp.wheel) this.cycle(inp.wheel > 0 ? 1 : -1);
    if (inp.wasActionPressed('reload')) this.startReload();

    const lmb = inp.isActionDown('attack'), lmbP = inp.wasActionPressed('attack');
    if (w.type === 'melee') {
      if ((lmbP || (lmb && this.cooldown <= 0)) && this.cooldown <= 0 && this.attackT < 0) this.startMelee();
    } else if (lmb && this.cooldown <= 0 && !this.reloading) {
      if (w.auto || lmbP) this.fire();
    } else if (lmbP && this.reloading) g.audio.empty();
  }

  cannonReady(tank) {
    return !tank.wrecked && (tank.nextShell ?? 0) <= this.game.time;
  }

  get cannonCharge() {
    const remaining = (this.game.player.inVehicle?.nextShell ?? 0) - this.game.time;
    return clamp(1 - remaining / CANNON_RELOAD, 0, 1);
  }

  trackTankTarget(tank, x, z, dt) {
    const g = this.game, p = g.player;
    const d = Math.hypot(x - tank.x, z - tank.z);
    const yaw = Math.atan2(x - tank.x, z - tank.z);
    const diff = angleDiff(tank.yaw + tank.turret.rotation.y, yaw);
    tank.turret.rotation.y += clamp(diff, -1.45 * dt, 1.45 * dt);
    if (!p.alive || g.state !== 'playing' || !g.police.seenNow || Math.abs(diff) > 0.04 ||
        d < 15 || d > 64 || !this.cannonReady(tank)) return;
    if (!g.physics.lineOfSight(tank.x, tank.type.muzzle[0], tank.z, x, 1, z)) return;
    this.fireCannon(tank, x, 0.85, z, 'cop', true);
  }

  fireCannon(tank, x, y, z, source, impact) {
    const g = this.game, player = source === 'player';
    const [height, reach] = tank.type.muzzle;
    const ox = tank.x, oy = tank.group.position.y + height, oz = tank.z;
    const dir = this._d.set(x - ox, y - oy, z - oz);
    const range = dir.length();
    if (range < 0.01) return;
    dir.normalize();
    const hit = g.physics.raycast(ox, oy, oz, dir.x, dir.y, dir.z, range, RAY_SOLID, tank.collider);
    // The physics ray reaches the bed. Shells should splash at the surface.
    const surface = dir.y < 0 ? (0.08 - oy) / dir.y : Infinity;
    const splash = surface > 0 && surface < (hit?.t ?? range) &&
      g.layout.inWater(ox + dir.x * surface, oz + dir.z * surface);
    const travel = splash ? surface : hit?.t ?? range;
    if (!player && (travel < 10 || hit?.owner?.driver === 'cop')) return;
    tank.nextShell = g.time + (player ? CANNON_RELOAD : 5);
    const muzzle = Math.min(travel, reach);
    const mx = ox + dir.x * muzzle, my = oy + dir.y * muzzle, mz = oz + dir.z * muzzle;
    const end = this._impact.set(ox, oy, oz).addScaledVector(dir, travel);
    this.addTracer(mx, my, mz, end.x, end.y, end.z);
    g.effects?.flashMuzzle(mx, my, mz);
    g.fx.sparks(mx, my, mz, 9, 0xffbd56);
    g.audio.gunshot('shotgun', g.camera.position.distanceTo(tank.group.position), tank.group.position);
    if (player) {
      this.lastShotT = g.time;
      g.cam.addShake(0.45);
      g.police.reportCrime('gunfire', ox, oz);
    }
    if (splash) {
      g.fx.waterSplash(end.x, end.y, end.z, 2);
      return;
    }
    if (!hit && !impact) return;
    g.fx.explosion(end.x, end.y, end.z);
    g.audio.explosion(g.camera.position.distanceTo(end), end);
    // Area damage is planar, so a hit high on a building must stay cosmetic.
    if (end.y > 5) return;
    g.onExplosion(end.x, end.z, player ? 7 : 5, player ? 145 : 42, tank, source);
  }

  // ---- melee -----------------------------------------------------------------------------------------
  startMelee() {
    const w = this.currentWeapon, p = this.game.player;
    this.cooldown = w.rate;
    this.attackT = 0;
    this.attackDur = Math.min(0.4, w.rate * 0.7);
    this.attackHitDone = false;
    if (this.game.time - this.lastMeleeT < 0.9) this.meleeCombo = (this.meleeCombo + 1) % 3;
    else this.meleeCombo = 0;
    this.lastMeleeT = this.game.time;
    p.anim.attackKind = w.id === 'bat' ? 'swing' : (this.meleeCombo === 2 ? 'swing' : 'punch');
    p.anim.meleeCombo = this.meleeCombo;
    p.anim.meleeSeq = (p.anim.meleeSeq || 0) + 1;
    this.game.audio.swing();
    // face camera direction (with a little aim assist)
    p.yaw = this.game.cam.yaw;
    let best = null, bd = w.range * 1.6;
    for (const t of this.game.getTargets()) {
      const dx = t.x - p.x, dz = t.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > bd || d < 0.01) continue;
      const dot = (dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw)) / d;
      if (dot < 0.55) continue;
      bd = d; best = t;
    }
    if (best) p.yaw = Math.atan2(best.x - p.x, best.z - p.z);
  }

  meleeHit() {
    const g = this.game, p = g.player, w = this.currentWeapon;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    let hit = false;
    for (const t of g.getTargets()) {
      const dx = t.x - p.x, dz = t.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > w.range) continue;
      if ((dx * fx + dz * fz) / Math.max(d, 0.01) < 0.35) continue;
      t.damage(w.damage, 'player', dx, dz);
      hit = true;
      g.fx.sparks(t.x, 1.2, t.z, 3, 0xffffff);
      if (t.role === 'civ') g.peds.notify('attack', p.x, p.z, 25, 'player');
    }
    if (hit) {
      g.audio.punch();
      g.hud?.hitMarker();
      g.cam.addShake(0.12);
    }
  }

  // ---- shooting -------------------------------------------------------------------------------------------
  muzzle(out) {
    const p = this.game.player, yaw = p.yaw;
    out.x = p.x + (-0.31 * Math.cos(yaw) + 0.7 * Math.sin(yaw));
    out.z = p.z + (0.31 * Math.sin(yaw) + 0.7 * Math.cos(yaw));
    out.y = p.y + (p.crouch ? 0.95 : 1.4);
    return out;
  }

  fire() {
    const g = this.game, p = g.player, w = this.currentWeapon, st = this.state;
    if (!g.cheats?.ammo && st.mag <= 0) {
      if (st.reserve > 0) this.startReload();
      else { g.audio.empty(); g.hud?.toast('Out of ammo — buy more at Gun & Ammo', 'warn', 1500); }
      this.cooldown = 0.3;
      return;
    }
    if (!g.cheats?.ammo) st.mag--;
    this.cooldown = w.rate;
    this.recoil = w.recoil || 0.4;
    this.lastShotT = g.time;
    p.yaw = g.cam.yaw;
    const cam = g.cam.getAimRay(this._o);
    const m = this.muzzle({});
    // ray origin: point on the camera ray just ahead of the player's head
    const hx = p.x, hy = p.y + 1.5, hz = p.z;
    const t0 = Math.max(0.5, (hx - cam.ox) * cam.dx + (hy - cam.oy) * cam.dy + (hz - cam.oz) * cam.dz);
    const ox = cam.ox + cam.dx * t0, oy = cam.oy + cam.dy * t0, oz = cam.oz + cam.dz * t0;
    const moving = p.speedNow > 1 ? 1.6 : 1;
    const spread = w.spread * (p.aiming ? 0.55 : 1.2) * moving * (p.crouch ? 0.7 : 1);
    let anyHit = false;
    if (w.projectile === 'rocket') {
      this._d.set(
        cam.dx + (Math.random() - 0.5) * spread * 2,
        cam.dy + (Math.random() - 0.5) * spread * 2,
        cam.dz + (Math.random() - 0.5) * spread * 2,
      ).normalize();
      this.launchRocket(m.x, m.y, m.z, this._d.x, this._d.y, this._d.z, w);
    } else {
      for (let i = 0; i < w.pellets; i++) {
        this._d.set(cam.dx + (Math.random() - 0.5) * spread * 2, cam.dy + (Math.random() - 0.5) * spread * 2, cam.dz + (Math.random() - 0.5) * spread * 2).normalize();
        const r = this.hitscan(ox, oy, oz, this._d.x, this._d.y, this._d.z, w.range, w.damage, 'player', !!w.energy);
        if (r.hit) anyHit = true;
        if (w.energy) this.addPlasmaTracer(m.x, m.y, m.z, r.px, r.py, r.pz);
        else this.addTracer(m.x, m.y, m.z, r.px, r.py, r.pz);
      }
    }
    // feedback: muzzle flash particle + brief light + brass shell casing (skip brass on plasma/bazooka)
    g.audio.gunshot(w.id, 0);
    if (w.energy) {
      g.fx.emit(m.x, m.y, m.z, 0, 0.2, 0, 0.09, 0.55, 0.95, 0xa8f8ff, 0x16b8ff, 1, 0, 0, false);
      g.fx.sparks(m.x, m.y, m.z, 3, 0x38f2ff);
    } else {
      g.fx.emit(m.x, m.y, m.z, 0, 0.2, 0, 0.06, 0.55, 0.85, 0xfff0b0, 0xff9828, 1, 0, 0, false);
      g.fx.sparks(m.x, m.y, m.z, 2, 0xffd070);
      if (w.projectile !== 'rocket') g.effects?.ejectShell?.(m.x, m.y, m.z, -Math.cos(p.yaw), Math.sin(p.yaw), w.id);
    }
    g.effects?.flashMuzzle?.(m.x, m.y, m.z);
    g.cam.addShake(0.06 + (w.recoil || 0.4) * 0.1);
    g.peds.notify('gunshot', p.x, p.z, w.projectile === 'rocket' ? 85 : 60, 'player');
    g.police.reportCrime('gunfire', p.x, p.z);
    g.traffic.panicNear?.(p.x, p.z);
    if (anyHit) g.hud?.hitMarker();
    g.hud?.updateWeapon();
    if (st.mag === 0 && st.reserve > 0) this.startReload();
  }

  /** Launches a visible shoulder-fired Bazooka rocket projectile. */
  launchRocket(ox, oy, oz, dx, dy, dz, weapon) {
    const g = this.game;
    const mesh = new THREE.Mesh(this.rocketGeo, this.rocketMat);
    mesh.position.set(ox, oy, oz);
    mesh.lookAt(ox + dx, oy + dy, oz + dz);
    g.scene.add(mesh);
    this.rockets.push({
      mesh,
      x: ox, y: oy, z: oz,
      dx, dy, dz,
      speed: 58,
      dist: 0,
      maxDist: weapon.range || 150,
      damage: weapon.damage || 155,
      blastRadius: weapon.blastRadius || 6.8,
      trailT: 0,
    });
  }

  _detonateRocket(r, hx, hy, hz, hitOwner = null, hitPed = null) {
    const g = this.game;
    r.mesh.removeFromParent();
    const distToCam = g.camera?.position ? g.camera.position.distanceTo(this._impact.set(hx, hy, hz)) : 10;
    // Water surface check
    if (hy <= 0.12 && g.layout?.inWater?.(hx, hz)) {
      g.fx.waterSplash?.(hx, 0.12, hz, 2.2);
      g.audio.crash?.(0.7, distToCam, 'water', this._impact);
      return;
    }
    g.fx.explosion?.(hx, hy, hz);
    g.audio.explosion?.(distToCam, this._impact);
    g.cam?.addShake?.(clamp(1 - distToCam / 55, 0, 0.85));
    if (hitPed?.alive) hitPed.damage(r.damage, 'player', r.dx, r.dz);
    if (hitOwner?.isVehicle) {
      g.vehicles.lastImpactSource = 'player';
      hitOwner.damage(r.damage * 0.85, 'player');
      if (hitOwner.aiData && !hitOwner.aiData.disabled) g.traffic?.knock?.(hitOwner, null);
    }
    if (hy <= 5) {
      g.onExplosion?.(hx, hz, r.blastRadius, r.damage * 0.85, null, 'player');
    }
  }

  _updateRockets(dt) {
    const g = this.game;
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      const step = r.speed * dt;
      const wr = g.physics?.raycast(r.x, r.y, r.z, r.dx, r.dy, r.dz, step + 0.3, RAY_SOLID, g.player?.collider);
      const ped = this.firstPedHit(r.x, r.y, r.z, r.dx, r.dy, r.dz, wr?.t ?? step);
      const hitT = ped?.distance ?? wr?.t;
      if (hitT != null && hitT <= step + 0.3) {
        const hx = r.x + r.dx * hitT, hy = r.y + r.dy * hitT, hz = r.z + r.dz * hitT;
        this.rockets.splice(i, 1);
        this._detonateRocket(r, hx, hy, hz, wr?.owner, ped?.victim);
        continue;
      }
      r.x += r.dx * step;
      r.y += r.dy * step;
      r.z += r.dz * step;
      r.dist += step;
      r.mesh.position.set(r.x, r.y, r.z);
      r.trailT -= dt;
      if (r.trailT <= 0) {
        r.trailT = 0.025;
        g.fx.smoke?.(r.x - r.dx * 0.3, r.y - r.dy * 0.3, r.z - r.dz * 0.3, 0.72);
        g.fx.fire?.(r.x - r.dx * 0.25, r.y - r.dy * 0.25, r.z - r.dz * 0.25);
      }
      if (r.y <= 0.08 && g.layout?.inWater?.(r.x, r.z)) {
        this.rockets.splice(i, 1);
        this._detonateRocket(r, r.x, 0.08, r.z);
        continue;
      }
      if (r.dist >= r.maxDist || r.y < -2) {
        this.rockets.splice(i, 1);
        r.mesh.removeFromParent();
      }
    }
  }

  // Pedestrians are animated meshes without Rapier colliders.
  firstPedHit(ox, oy, oz, dx, dy, dz, range) {
    const g = this.game;
    let tBest = range;
    let victim = null, head = false;
    const a = dx * dx + dz * dz;
    if (a < 1e-6) return null;
    for (const t of g.getTargets()) {
      if (!t.alive) continue;
      // ray vs vertical cylinder (xz circle) with y-range check
      const cx = t.x - ox, cz = t.z - oz;
      const b = cx * dx + cz * dz;
      const tc = b / a;
      if (tc < 0 || tc > tBest + 1) continue;
      const px = cx - dx * tc, pz = cz - dz * tc;
      const dist2 = px * px + pz * pz;
      const R = 0.42;
      if (dist2 > R * R) continue;
      const th = Math.sqrt((R * R - dist2) / a);
      const tHit = tc - th;
      if (tHit < 0 || tHit > tBest) continue;
      const y = oy + dy * tHit - g.layout.characterY(t.x, t.z);
      if (y < 0 || y > 1.9) continue;
      tBest = tHit;
      victim = t;
      head = y > 1.5;
    }
    return victim ? { victim, head, distance: tBest } : null;
  }

  /** Generic hitscan. Damages peds / vehicles. Returns {hit, px,py,pz}. */
  hitscan(ox, oy, oz, dx, dy, dz, range, damage, source, energy = false) {
    const g = this.game;
    const wr = g.physics.raycast(ox, oy, oz, dx, dy, dz, range, RAY_SOLID, g.player.collider);
    const ped = this.firstPedHit(ox, oy, oz, dx, dy, dz, wr?.t ?? range);
    const tBest = ped?.distance ?? wr?.t ?? range;
    const px = ox + dx * tBest, py = oy + dy * tBest, pz = oz + dz * tBest;
    if (ped) {
      const { victim, head } = ped;
      victim.damage(damage * (head ? 2.2 : 1), source, dx, dz);
      g.fx.sparks(px, py, pz, energy ? 6 : 3, energy ? 0x38f2ff : 0xff5a3a);
      if (victim.role === 'civ' && victim.alive) g.peds.notify('attack', victim.x, victim.z, 20, source);
      return { hit: true, px, py, pz };
    }
    if (wr?.owner?.isVehicle) {
      const vehicleHit = wr.owner;
      g.vehicles.lastImpactSource = source;
      vehicleHit.damage(damage * (energy ? 0.9 : 0.5), source);
      g.fx.sparks(px, py, pz, energy ? 8 : 4, energy ? 0x38f2ff : 0xffd070);
      if (source === 'player') {
        if (vehicleHit.role === 'police' || vehicleHit.type.sirenMount || vehicleHit.turret) g.police.reportCrime('shoot_cop_car', vehicleHit.x, vehicleHit.z);
        else if (vehicleHit.driver === 'npc') g.police.reportCrime('shoot_vehicle', vehicleHit.x, vehicleHit.z);
        if (vehicleHit.aiData && !vehicleHit.aiData.disabled) g.traffic.knock(vehicleHit, null);
      }
      return { hit: true, px, py, pz };
    }
    if (wr) {
      g.fx.puff(px, py, pz, energy ? 0x8ef7ff : 0xbfb8a8, 2);
      if (energy) g.fx.sparks(px, py, pz, 4, 0x38f2ff);
      g.effects?.addBulletDecal(px, py, pz, wr.nx, wr.ny, wr.nz, energy ? 0.28 : 0.2);
    }
    return { hit: false, px, py, pz };
  }

  addTracer(x0, y0, z0, x1, y1, z1) {
    const i = this.tNext;
    this.tNext = (this.tNext + 1) % MAX_TRACERS;
    const o = i * 6;
    this.tPos[o] = x0; this.tPos[o + 1] = y0; this.tPos[o + 2] = z0;
    this.tPos[o + 3] = x1; this.tPos[o + 4] = y1; this.tPos[o + 5] = z1;
    this.tLife[i] = 0.07;
    this.tracers.geometry.attributes.position.needsUpdate = true;
  }

  addPlasmaTracer(x0, y0, z0, x1, y1, z1) {
    const i = this.pNext;
    this.pNext = (this.pNext + 1) % MAX_TRACERS;
    const o = i * 6;
    this.pPos[o] = x0; this.pPos[o + 1] = y0; this.pPos[o + 2] = z0;
    this.pPos[o + 3] = x1; this.pPos[o + 4] = y1; this.pPos[o + 5] = z1;
    this.pLife[i] = 0.14;
    this.plasmaTracers.geometry.attributes.position.needsUpdate = true;
  }

  dispose() {
    for (const r of this.rockets) r.mesh.removeFromParent();
    this.rockets.length = 0;
    this.rocketGeo.dispose();
    this.rocketMat.dispose();
    this.tracers.geometry.dispose();
    this.tracerMat.dispose();
    this.game.scene.remove(this.tracers);
    this.plasmaTracers.geometry.dispose();
    this.plasmaMat.dispose();
    this.game.scene.remove(this.plasmaTracers);
  }
}
