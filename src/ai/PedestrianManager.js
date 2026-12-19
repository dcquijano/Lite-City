import { Pedestrian } from './Pedestrian.js';
import { StreetConversations } from './StreetConversations.js';
import { settings } from '../core/Settings.js';
import { clamp, dist2, rand, pick } from '../utils/math.js';
import { CityLayout } from '../world/CityLayout.js';
import * as THREE from 'three';

const POOL = 72;
const NEAR = 36, SPAWN_MAX = 96, DESPAWN = 108;
const SLOT_SPACING = 3.6;
const MIN_SPACING = 2.2;
const RECYCLE_DISTANCE = NEAR + 10;
const _tmp = {};
const _frustum = new THREE.Frustum();
const _pv = new THREE.Matrix4();
const _sph = new THREE.Sphere();
const _crossPoint = {};

/** Civilian pedestrians: sidewalk walking, crossing with lights, reactions. */
export class PedestrianManager {
  constructor(game) {
    this.game = game;
    this.pool = [];
    this.conversations = new StreetConversations(game, this.pool);
    this.maintainT = 0;
    this.lastX = this.lastZ = 0;
  }

  init() {
    for (let i = 0; i < POOL; i++) {
      const p = new Pedestrian(this.game, 'civ');
      p.brave = Math.random() < 0.2;
      this.pool.push(p);
    }
  }

  get active() {
    return this.pool.filter((p) => p.active);
  }
  get targetCount() {
    return Math.min(POOL, Math.round((this.game.populationScale ?? 1) * (settings.get('quality') === 'high' ? 60 : 48) * settings.get('pedDensity') * settings.preset.maxPeds));
  }

  talkTarget() { return this.conversations.talkTarget(); }
  talk(ped) { return this.conversations.talk(ped); }

  recycle(p) {
    this.conversations.end(p);
    p.despawn();
  }

  placeOnRing(p, ring, s, dir) {
    this.conversations.end(p);
    p.talkCooldown = 0;
    p.ring = ring; p.s = s; p.dir = dir; p.lastCorner = -1;
    this.positionWalker(p);
    p.state = 'walk';
    p.cross = p.ringTarget = null;
    const hour = this.game.env?.hourOfDay ?? 12;
    const roleRoll = Math.random();
    if (hour >= 21 || hour < 6) p.routineRole = roleRoll < 0.65 ? 'nightWorker' : 'tourist';
    else if (hour >= 7 && hour <= 9.5) p.routineRole = roleRoll < 0.5 ? 'commuter' : roleRoll < 0.78 ? 'student' : 'vendor';
    else if (hour >= 11.5 && hour <= 14) p.routineRole = roleRoll < 0.35 ? 'vendor' : roleRoll < 0.7 ? 'commuter' : 'tourist';
    else p.routineRole = roleRoll < 0.3 ? 'tourist' : roleRoll < 0.55 ? 'student' : roleRoll < 0.8 ? 'commuter' : 'vendor';
    const paceMul = p.routineRole === 'commuter' ? 1.15 : p.routineRole === 'tourist' ? 0.82 : p.routineRole === 'nightWorker' ? 1.05 : 1.0;
    p.walkPace = Math.random() < .14 ? rand(3.7, 4.2) : rand(1.18, 1.82) * paceMul;
    p.friendly = Math.random() < (p.routineRole === 'tourist' ? 0.6 : 0.4);
    p.speed = p.walkPace;
  }

  pause(p, seconds) {
    p.state = 'idle';
    p.stateT = seconds;
    p.speed = 0;
    if (p.walkPace > 3.6) {
      p.gesture = seconds >= 3.8 && Math.random() < .6 ? 'stretch' : 'wipeBrow';
    } else {
      p.gesture = pick(['checkWatch', 'checkWatch', seconds >= 3.8 ? 'stretch' : null, null]);
    }
  }

  // Opposing walkers pass on separate sides of the pavement, easing
  // back onto the crosswalk line at each corner.
  positionWalker(p) {
    const r = p.ring;
    this.game.layout.ringPoint(r, p.s, _tmp);
    const end = _tmp.dx ? Math.min(_tmp.x-r.x0, r.x1-_tmp.x) : Math.min(_tmp.z-r.z0, r.z1-_tmp.z);
    const side = .38 * p.dir * Math.min(1, end / 1.5);
    p.x = _tmp.x - _tmp.dz * side;
    p.z = _tmp.z + _tmp.dx * side;
    p.yaw = Math.atan2(_tmp.dx * p.dir, _tmp.dz * p.dir);
  }

  inView(x, z) {
    _sph.center.set(x, 1, z);
    _sph.radius = 2;
    return _frustum.intersectsSphere(_sph);
  }

  // Fill nearby pavement first and keep a reserve on streets the player
  // is approaching. A pedestrian behind a building doesn't fill that quota.
  populate(initial = false) {
    const { player, camera, vehicles, cam } = this.game;
    const focus = this.game.activeFocus || player;
    const { x, z } = focus;
    this.lastX = x;
    this.lastZ = z;
    if (initial) this.conversations.subtitleT = 0;
    const yaw = initial ? player.inVehicle?.yaw ?? focus.yaw ?? player.yaw : cam.yaw;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    _pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pv);

    const free = [], distant = [];
    let near = 0, ahead = 0, reserved = 0;
    for (const p of this.pool) {
      if (p.active) {
        const d = Math.hypot(p.x-x, p.z-z);
        // Keep a casualty available to the rescue crew, even behind the camera.
        if (!p.alive && p.awaitingMedic && d <= 140) { reserved++; continue; }
        const hidden = !this.inView(p.x,p.z);
        if ((!p.alive && (p.awaitingMedic || p.deadT > 10)) || d > DESPAWN+60 || (d > DESPAWN && hidden)) {
          this.recycle(p);
        } else if (p.alive) {
          if (d <= NEAR) near++;
          else if ((p.x-x)*fx + (p.z-z)*fz > .75*d) ahead++;
          if (hidden && (p.state === 'walk' || p.state === 'idle')) distant.push({p,d});
        }
      }
      if (!p.active) free.push(p);
    }

    const target = Math.min(this.targetCount, this.pool.length - reserved);
    let active = this.pool.length - free.length - reserved;
    distant.sort((a,b)=>a.d-b.d);
    while (active > target && distant.length) {
      this.recycle(distant.pop().p);
      active--;
    }
    const moving = Math.abs(player.inVehicle?.speed || 0) > 4;
    const nearGoal = Math.round(target * (moving ? .36 : .5));
    const aheadGoal = Math.round(target * (moving ? .48 : .27));
    const canRecycle = () => distant.length && distant.at(-1).d >= RECYCLE_DISTANCE;
    if (active >= target && ((near >= nearGoal && ahead >= aheadGoal) || !canRecycle())) return;

    const { front, local, approach, other } = this.spawnSlots(initial, fx, fz);
    let budget = initial ? target : 10;
    const fill = (slots, count) => {
      let added = 0;
      while (slots.length && added < count && budget > 0) {
        const i = Math.floor(Math.random() * slots.length);
        const { x, z, ring, s } = slots[i];
        slots[i] = slots[slots.length-1];
        slots.pop();
        if (this.pool.some(p => p.active && dist2(p.x,p.z,x,z) < MIN_SPACING**2)) continue;
        if (vehicles.list.some(v => v.active && dist2(v.x,v.z,x,z)<64 && v.distTo(x,z)<1.2)) continue;
        let ped;
        if (active < target) {
          ped = free.pop();
          active++;
        } else {
          if (!canRecycle()) break;
          ped = distant.pop().p;
          this.recycle(ped);
        }
        ped.spawn(x,z);
        ped.brave = Math.random() < .2;
        this.placeOnRing(ped,ring,s,Math.random()<.5 ? 1 : -1);
        if (Math.random() < .16) this.pause(ped, rand(2.5, 6));
        added++;
        budget--;
      }
      return added;
    };
    near += fill(front, Math.min(nearGoal-near, Math.ceil(target*.21)));
    fill(local, nearGoal-near);
    fill(approach, aheadGoal-ahead);
    for (const slots of [other,front,local,approach]) fill(slots, target-active);
    if (initial) this.conversations.meet(true);
  }

  // Sample by sidewalk length so long promenades and small downtown
  // blocks have the same chance to attract a walker per metre.
  spawnSlots(initial, fx, fz) {
    const { player: { x, z }, layout } = this.game;
    const front = [], local = [], approach = [], other = [];
    for (const ring of layout.rings) {
      if (ring.x1 < x-SPAWN_MAX || ring.x0 > x+SPAWN_MAX ||
          ring.z1 < z-SPAWN_MAX || ring.z0 > z+SPAWN_MAX) continue;
      for (let s = Math.random()*SLOT_SPACING; s < ring.P; s += rand(SLOT_SPACING-.9, SLOT_SPACING+.9)) {
        layout.ringPoint(ring, s, _tmp);
        const dx = _tmp.x-x, dz = _tmp.z-z, d = Math.hypot(dx,dz);
        if (d < (initial ? 6 : 12) || d > SPAWN_MAX) continue;
        if (!initial && d < 58 && this.inView(_tmp.x,_tmp.z)) continue;
        const forward = dx*fx + dz*fz > .79*d;
        let clear = true;
        if (forward || d <= NEAR) {
          for (let t=3; t<d; t+=3) {
            if (layout.insideBuilding(x+dx*t/d, z+dz*t/d)) { clear=false; break; }
          }
        }
        let group = other;
        if (clear && d <= NEAR) group = forward ? front : local;
        else if (clear && forward) group = approach;
        group.push({ring,s,x:_tmp.x,z:_tmp.z});
      }
    }
    return {front, local, approach, other};
  }

  /** Spawn a fleeing civilian (ejected driver). */
  spawnFleeing(x, z, fromX, fromZ) {
    const free = this.pool.find((p) => !p.active);
    if (!free) return null;
    free.spawn(x, z, 0);
    free.ring = null;
    this.flee(free, fromX, fromZ, 8);
    return free;
  }

  /** Spawn a driver who stepped out to check a breakdown or minor crash. */
  spawnAccidentDriver(x, z, carX, carZ, duration = 6) {
    const free = this.pool.find((p) => !p.active);
    if (!free) return null;
    free.spawn(x, z, Math.atan2(carX - x, carZ - z));
    free.ring = null;
    free.ringTarget = null;
    free.friendly = false;
    free.state = 'idle';
    free.stateT = duration;
    free.gesture = pick(['wipeBrow', 'checkWatch']);
    return free;
  }

  ejectDriver(v, wasCop) {
    const sy = Math.sin(v.yaw), cy = Math.cos(v.yaw);
    const offset = v.type.size[0] / 2 + 0.75;
    const x = v.x + cy * offset, z = v.z - sy * offset;
    if (wasCop) {
      this.game.police.spawnCopAt(x, z, v.typeId === 'tank' ? 'army' : v.typeId);
    } else {
      this.spawnFleeing(x, z, this.game.player.x, this.game.player.z);
    }
    v.driver = null;
  }

  flee(p, tx, tz, dur = 7) {
    if (!p.alive) return;
    this.conversations.end(p);
    p.state = 'flee';
    p.stateT = dur;
    p.threatX = tx; p.threatZ = tz;
    p.armsUp = false;
    p.cross = null;
  }

  /** World event broadcast: gunshots, explosions, attacks. */
  notify(type, x, z, radius, source = null) {
    const r2 = radius * radius;
    for (const p of this.pool) {
      if (!p.active || !p.alive) continue;
      if (dist2(p.x, p.z, x, z) > r2) continue;
      if (p.state === 'flee' || p.state === 'fight') continue;
      this.conversations.end(p);
      if (type === 'explosion' || type === 'gunshot') {
        if (Math.random() < 0.9) this.flee(p, x, z, rand(6, 11));
        else { p.state = 'cower'; p.stateT = 5; p.armsUp = true; }
      } else if (type === 'attack') {
        if (p.brave && source === 'player') {
          p.state = 'fight'; p.stateT = 14;
        } else this.flee(p, x, z, rand(6, 10));
      }
    }
  }

  update(dt) {
    const g = this.game;
    const cam = g.camera.position;
    const focus = g.activeFocus || g.player;
    const px = focus.x, pz = focus.z;
    const ddSq = g.drawDistanceSq * 0.55;
    this.conversations.subtitleT -= dt;
    this.conversations.nextMeeting -= dt;
    this.maintainT -= dt;
    const relocated = dist2(px,pz,this.lastX,this.lastZ) > 50**2;
    if (this.maintainT <= 0 || relocated) {
      this.maintainT = .22;
      this.populate(relocated);
    }
    if (this.conversations.nextMeeting <= 0) this.conversations.meet();

    const lay = g.layout;
    const player = g.player;
    const vehicles = g.vehicles.list;
    const time = g.time;
    for (const p of this.pool) {
      if (!p.active) continue;
      if (!p.alive) {
        this.conversations.end(p);
        p.deadT += dt;
        p.animate(dt, cam, ddSq);
        continue;
      }
      p.stateT -= dt;
      if (p.talkCooldown > 0) p.talkCooldown -= dt;
      p.cd -= dt;
      // knockback
      if (p.kx || p.kz) {
        p.move(p.kx * dt * 4, p.kz * dt * 4);
        p.kx *= Math.max(0, 1 - 6 * dt); p.kz *= Math.max(0, 1 - 6 * dt);
        if (Math.abs(p.kx) + Math.abs(p.kz) < 0.05) p.kx = p.kz = 0;
      }
      // vehicle awareness / run-over
      for (let i = 0; i < vehicles.length; i++) {
        const v = vehicles[i];
        if (!v.active) continue;
        const dx = v.x - p.x, dz = v.z - p.z;
        if (dx * dx + dz * dz > 100) continue;
        const sp = Math.abs(v.speed);
        if (sp < 2.5 || v.wrecked) continue;
        const d = v.distTo(p.x, p.z);
        if (d < 0.5 && v.driver !== null) {
          const src = v.driver === 'player' ? 'player' : 'vehicle';
          p.damage(sp * 7 + 8, src, p.x - v.x, p.z - v.z);
          p.kx += v.vx * 0.2; p.kz += v.vz * 0.2;
          if (src === 'player') {
            g.audio.thud(p.model.group.position);
          }
        } else if (d < 7 && (p.state === 'walk' || p.state === 'wait' || p.state === 'idle' || p.state === 'cross')) {
          if (v.driver === 'player' && sp > 6) {
            // React to an approaching car, not one safely passing in its lane.
            const lateral = dx*Math.cos(v.yaw) - dz*Math.sin(v.yaw);
            if (Math.abs(lateral) < v.type.size[0]/2 + 1.4 && dx*v.vx + dz*v.vz < 0)
              this.flee(p, v.x, v.z, 4);
          }
        }
        if (!p.alive) break;
      }
      if (!p.alive) { this.conversations.end(p); p.animate(dt, cam, ddSq); continue; }

      switch (p.state) {
        case 'walk': this._walk(p, dt, lay, time); break;
        case 'idle':
          p.speed = 0;
          if (p.conversation) { this.conversations.faceSpeaker(p, dt); break; }
          if (p.stateT <= 0) {
            p.gesture = null;
            p.state = p.ring ? 'walk' : 'return';
          } else if (p.friendly && dist2(p.x,p.z,player.x,player.z) < 49) {
            p.faceTo(player.x, player.z, 4, dt);
            if (p.stateT > 1.2) p.gesture = 'greet';
          }
          break;
        case 'wait': this._wait(p, dt, lay, time); break;
        case 'cross': this._cross(p, dt, lay, time); break;
        case 'flee': this._flee(p, dt); break;
        case 'return': this._return(p, dt, lay); break;
        case 'cower':
          p.speed = 0;
          if (p.stateT <= 0) { p.armsUp = false; this.flee(p, p.threatX, p.threatZ, 6); }
          p.faceTo(player.x, player.z, 8, dt);
          break;
        case 'fight': this._fight(p, dt, player); break;
        default: p.state = 'walk';
      }

      // keep out of the player
      const pdx = p.x - player.x, pdz = p.z - player.z;
      const pd = Math.hypot(pdx, pdz);
      if (pd < 0.7 && pd > 0.001 && !player.inVehicle) {
        p.move((pdx / pd) * (0.7 - pd) * 0.6, (pdz / pd) * (0.7 - pd) * 0.6);
      }
      // player aiming a gun at us -> hands up
      if (player.aiming && g.combat.currentWeapon.type === 'ranged' && pd < 14 && p.state !== 'flee' && p.state !== 'cower' && p.state !== 'fight') {
        if (this._facingPlayer(p, player, pd)) {
          this.conversations.end(p);
          p.state = 'cower'; p.stateT = rand(3, 5); p.armsUp = true;
          p.threatX = player.x; p.threatZ = player.z;
        }
      }
      p.animate(dt, cam, ddSq);
    }
  }

  _facingPlayer(p, player, pd) {
    // is the ped inside the player's aim cone?
    const yaw = this.game.cam.yaw;
    const dx = p.x - player.x, dz = p.z - player.z;
    return (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / Math.max(pd, 0.01) > 0.93;
  }

  // ---- behaviours ------------------------------------------------------------------------------
  _walk(p, dt, lay, time) {
    const ring = p.ring;
    if (!ring) { p.state = 'return'; return; }
    const rain = this.game.env.rainF;
    const sheltered = rain > 0.25 && this.game.env.isShelteredAt?.(p.x, p.z);
    if (sheltered && p.routineRole !== 'commuter' && Math.random() < dt * 0.45) {
      this.pause(p, rand(4, 8));
      return;
    }
    let pace = (p.walkPace ?? 1.45) * (1 + rain * (sheltered ? 0 : 0.38));
    // Ease into a queue behind slower walkers instead of merging their meshes, and skip dense scans at long range.
    const cam = this.game.camera?.position;
    const nearCam = !cam || dist2(p.x, p.z, cam.x, cam.z) < 48 * 48;
    if (nearCam) {
      for (const other of this.pool) {
        if (!other.active || !other.alive || other === p || other.ring !== ring || other.dir !== p.dir) continue;
        if (!['walk', 'idle', 'wait'].includes(other.state)) continue;
        const gap = ((other.s - p.s) * p.dir % ring.P + ring.P) % ring.P;
        if (gap < 2.5) pace = Math.min(pace, Math.max(0, (gap - 0.82) * 1.6));
      }
    }
    p.speed += clamp(pace - p.speed, -dt * 3, dt * 1.6);
    const step = p.speed * dt;
    // corner detection
    let nearest = Infinity, nk = -1;
    for (let k = 0; k < 4; k++) {
      const cs = lay.ringCornerS(ring, k);
      let d = p.dir > 0 ? cs - p.s : p.s - cs;
      d = ((d % ring.P) + ring.P) % ring.P;
      if (d < nearest) { nearest = d; nk = k; }
    }
    if (nearest > 2.2) p.lastCorner = -1;
    if (nearest <= step + 0.02 && p.lastCorner !== nk) {
      p.lastCorner = nk;
      const cs = lay.ringCornerS(ring, nk);
      p.s = cs;
      lay.ringPoint(ring, p.s, _tmp);
      p.x = _tmp.x; p.z = _tmp.z;
      // decide: cross a road, idle or go on
      if (ring.block && Math.random() < 0.45) {
        const options = CityLayout.cornerDirs(nk).map((d) => lay.crossing(ring.block, nk, d)).filter(Boolean);
        if (options.length) {
          p.cross = pick(options);
          p.state = 'wait';
          p.stateT = 28;
          p.speed = 0;
          return;
        }
      }
      if (Math.random() < 0.2) {
        this.pause(p, rand(2, 7));
        return;
      }
      if (Math.random() < 0.15) p.dir *= -1;
      return;
    }
    // random idle on straights
    if (Math.random() < dt * 0.042 * (1 - rain * 0.9)) {
      this.pause(p, rand(2, 6));
      return;
    }
    p.s = (p.s + p.dir * step + ring.P) % ring.P;
    this.positionWalker(p);
    void time;
  }

  _crossTarget(p, lay) {
    const t = p.cross;
    return lay.ringPoint(t.target, lay.ringCornerS(t.target, t.corner), _crossPoint);
  }

  _wait(p, dt, lay, time) {
    p.speed = 0;
    const t = this._crossTarget(p, lay);
    p.faceTo(t.x, t.z, 10, dt);
    const dist = Math.hypot(t.x - p.x, t.z - p.z);
    const need = dist / 1.6 + 1.5;
    const rem = lay.redRemaining(p.cross.node, p.cross.axis, time);
    // wait for red lights (cars stopped) and a clear lane
    if (rem >= need && !this._carsNear(p, t)) {
      p.state = 'cross';
      return;
    }
    if (p.stateT <= 0) {
      p.cross = null;
      p.state = 'walk';
      p.dir *= -1;
    }
  }

  _carsNear(p, t) {
    const mx = (p.x + t.x) / 2, mz = (p.z + t.z) / 2;
    const len = Math.hypot(t.x - p.x, t.z - p.z) / 2 + 2;
    for (const v of this.game.vehicles.list) {
      if (!v.active || Math.abs(v.speed) < 0.8) continue;
      if (v.distTo(mx, mz) < len && v.distTo(p.x, p.z) < 12) return true;
    }
    return false;
  }

  _cross(p, dt, lay, time) {
    const t = this._crossTarget(p, lay);
    const dx = t.x - p.x, dz = t.z - p.z;
    const d = Math.hypot(dx, dz);
    const rem = lay.redRemaining(p.cross.node, p.cross.axis, time);
    const sp = rem < 4 ? 3.4 : Math.max(1.7, p.walkPace || 0) + this.game.env.rainF * 0.5;
    p.speed = sp;
    if (d < sp * dt + 0.05) {
      p.x = t.x; p.z = t.z;
      p.ring = p.cross.target;
      p.s = lay.ringCornerS(p.ring, p.cross.corner);
      p.dir = Math.random() < 0.5 ? 1 : -1;
      p.lastCorner = p.cross.corner;
      p.cross = null;
      p.state = 'walk';
      return;
    }
    p.x += (dx / d) * sp * dt;
    p.z += (dz / d) * sp * dt;
    p.yaw = Math.atan2(dx, dz);
  }

  _flee(p, dt) {
    const dx = p.x - p.threatX, dz = p.z - p.threatZ;
    const d = Math.hypot(dx, dz) || 1;
    p.speed = Math.min(p.speed + dt * 8, 6.4);
    const px = dx / d, pz = dz / d;
    // steer around buildings by testing candidate headings
    const lay = this.game.layout;
    let hx = px, hz = pz;
    for (let k = 0; k < 6; k++) {
      const a = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.6;
      const c = Math.cos(a), s = Math.sin(a);
      const tx = px * c - pz * s, tz = px * s + pz * c;
      if (!lay.insideBuilding(p.x + tx * 1.6, p.z + tz * 1.6, p.radius)) { hx = tx; hz = tz; break; }
    }
    p.move(hx * p.speed * dt, hz * p.speed * dt);
    p.yaw = dampAngleSimple(p.yaw, Math.atan2(hx, hz), 12 * dt);
    if (p.stateT <= 0 || d > 70) { p.state = 'return'; p.armsUp = false; }
  }

  _return(p, dt, lay) {
    // walk back to the nearest sidewalk ring
    if (!p.ring || !p.ringTarget) {
      let best = null, bd = Infinity, bs = 0;
      for (const r of lay.rings) {
        const s = lay.ringNearestS(r, p.x, p.z);
        lay.ringPoint(r, s, _tmp);
        const d = dist2(_tmp.x, _tmp.z, p.x, p.z);
        if (d < bd) { bd = d; best = r; bs = s; }
      }
      if (!best) return;
      p.ring = best; p.s = bs;
      lay.ringPoint(best, bs, _tmp);
      p.ringTarget = { x: _tmp.x, z: _tmp.z };
    }
    const t = p.ringTarget;
    const dx = t.x - p.x, dz = t.z - p.z;
    const d = Math.hypot(dx, dz);
    p.speed = 2.6;
    if (d < 0.6) {
      p.ringTarget = null;
      p.dir = Math.random() < 0.5 ? 1 : -1;
      p.state = 'walk';
      p.lastCorner = -1;
      return;
    }
    p.move((dx / d) * p.speed * dt, (dz / d) * p.speed * dt);
    p.yaw = Math.atan2(dx, dz);
    if (p.stateT < -25) { p.ringTarget = null; p.state = 'walk'; }
  }

  _fight(p, dt, player) {
    const dx = player.x - p.x, dz = player.z - p.z;
    const d = Math.hypot(dx, dz);
    p.faceTo(player.x, player.z, 12, dt);
    if (d > 1.3) {
      p.speed = 3.6;
      p.move((dx / d) * p.speed * dt, (dz / d) * p.speed * dt);
      p.attackAnim = -1;
    } else {
      p.speed = 0;
      p.attackT -= dt;
      if (p.attackT <= 0) {
        p.attackT = 1.1;
        p.attackAnim = 0;
        if (!player.inVehicle) player.takeDamage(7, 'ped', p.x, p.z);
        this.game.audio.punch();
      }
    }
    if (p.attackAnim >= 0) {
      p.attackAnim += dt * 3.5;
      if (p.attackAnim >= 1) p.attackAnim = -1;
    }
    if (p.stateT <= 0 || player.inVehicle) { p.state = 'flee'; p.stateT = 6; p.threatX = player.x; p.threatZ = player.z; p.attackAnim = -1; }
  }
}

function dampAngleSimple(a, b, t) {
  let d = (b - a + Math.PI) % (Math.PI * 2);
  if (d < 0) d += Math.PI * 2;
  d -= Math.PI;
  return a + d * clamp(t, 0, 1);
}
