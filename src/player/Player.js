import { CharacterModel, DEFAULT_OUTFIT } from './CharacterModel.js';
import { clamp, damp, dampAngle, angleDiff } from '../utils/math.js';
import { CG_CHAR } from '../physics/PhysicsWorld.js';
import { SWIM_DEPTH } from '../world/Waterways.js';

const RADIUS = 0.35;
const HALF = 0.5;
const CENTER_Y = RADIUS + HALF; // body centre above feet
const DEAD_POSE = { dead: true };
const RIDE_POSE = { ride: true, speed: 0, lod: 0 };
const DRIVE_POSE = { drive: true, speed: 0, lod: 0 };

export const MAX_HEALTH = 100;
export const MAX_STAMINA = 100;

/** On-foot player: kinematic capsule controller + procedural animation. */
export class Player {
  constructor(game) {
    this.game = game;
    this.model = new CharacterModel(game.assets, { ...DEFAULT_OUTFIT });
    game.scene.add(this.model.group);
    const { body, collider, ctl } = game.physics.createCharacter(0, CENTER_Y + 0.05, 0, RADIUS, HALF);
    this.body = body;
    this.collider = collider;
    this.ctl = ctl;
    game.physics.owners.set(collider.handle, this);
    this.isPlayer = true;

    this.x = 0; this.y = 0; this.z = 0;
    this.yaw = 0;
    this.vy = 0;
    this.vx = 0; this.vz = 0;
    this.health = MAX_HEALTH;
    this.armor = 0;
    this.stamina = MAX_STAMINA;
    this.exhausted = false;
    this.alive = true;
    this.crouch = false;
    this.sprinting = false;
    this.grounded = true;
    this.swimming = false;
    this.waterDepth = 0;
    this.resetDive();
    this.skipBed = col => col.handle !== game.physics.terrain?.handle;
    this.aiming = false;
    this.inVehicle = null;
    this.speedNow = 0;
    this.lastDamageT = -99;
    this.stepAcc = 0;
    this.energyBuff = 0;
    this.anim = { attack: -1, attackKind: 'punch', recoil: 0, meleeCombo: 0, meleeSeq: 0 };
    this.deathT = 0;
    this.sidewalkY = 0;
    this.jumpStartT = 0;
    this.landT = 0;
    this.wasGrounded = true;
    this.hitT = 0;
    this.hitSeq = 0;
    this.enterT = 0;
    this.walkStartT = 0;
    this.turnT = 0;
    this.stopT = 0;
    this.curbT = 0;
    this.stumbleT = 0;
    this._wasMoving = false;
    this._wasSprinting = false;
    this._prevSidewalkY = 0;
    this.movement = { x: 0, y: 0, z: 0 };
    this.animationState = { lod: 0 };
  }

  get pos() {
    return { x: this.x, y: this.y, z: this.z };
  }

  resetDive() {
    this.diveDepth = 0;
    this.air = 100;
    this.surfacing = false;
    this.bubbleT = 0;
    this.ascentBlocked = false;
  }

  updateDive(dt, ctl) {
    const g = this.game;
    if (this.diveDepth > .55 && !g.cheats?.oxygen && !g.cheats?.god) {
      this.air = Math.max(0, this.air - dt * 2.5);
      if (!this.air && !this.surfacing) {
        this.surfacing = true;
        g.hud?.toast('Out of air · Returning to the surface', 'warn', 2500);
      }
    } else {
      this.air = Math.min(100, this.air + dt * 20);
      if (this.air >= 30) this.surfacing = false;
    }
    if (this.diveDepth > .55 && (this.bubbleT -= dt) <= 0) {
      this.bubbleT = .14;
      g.fx.emit?.(this.x + Math.sin(this.yaw)*.45, this.y+1.2, this.z+Math.cos(this.yaw)*.45,
        Math.random()-.5, 1.35, Math.random()-.5, Math.min(2, this.diveDepth*.64),
        .045, .14, 0xe1ffff, 0x74e7ff, .8);
    }
    if (!this.swimming) return 0;
    if (this.surfacing || ctl?.rise) return -5;
    return ctl?.dive ? 4 : 0;
  }

  teleport(x, z, yaw = this.yaw, y = 0) {
    this.resetDive();
    this.waterDepth = this.game.layout.waterDepthAt(x,z);
    this.swimming = this.waterDepth >= SWIM_DEPTH && y <= 0;
    if (this.waterDepth && y <= 0) y = -Math.min(this.waterDepth, SWIM_DEPTH);
    this.grounded = !this.swimming && y <= 0;
    this.wasGrounded = this.grounded;
    this.x = x; this.z = z; this.y = y; this.yaw = yaw;
    this.vy = 0;
    this.sidewalkY = Math.max(0, this.game.layout.groundY(x, z));
    this.body.setTranslation({ x, y: y + CENTER_Y + 0.05, z }, true);
    this.game.physics.world.propagateModifiedBodyPositionsToColliders?.();
    this.model.group.position.set(x, y + this.sidewalkY, z);
    this.model.group.rotation.y = yaw;
  }

  revive() {
    this.alive = true;
    this.health = MAX_HEALTH;
    this.stamina = MAX_STAMINA;
    this.deathT = 0;
    this.exhausted = false;
    this.model.group.rotation.x = 0;
  }

  takeDamage(amount, source = null, sourceX, sourceZ) {
    if (!this.alive || amount <= 0) return;
    const g = this.game;
    if (g.state === 'cutscene' || g.cheats?.god || g.excursions?.active) return;
    this.lastDamageT = g.time;
    let a = amount;
    if (this.armor > 0) {
      const absorbed = Math.min(this.armor, a * 0.7);
      this.armor -= absorbed;
      a -= absorbed;
    }
    this.health -= a;
    this.hitT = 0.24;
    this.hitSeq++;
    if (amount >= 14 || source === 'vehicle' || source === 'explosion') this.stumbleT = 0.46;
    g.hud?.flashDamage(Math.min(1, amount / 25), sourceX, sourceZ);
    g.audio.hurt();
    if (this.health <= 0) {
      this.health = 0;
      this.die(source);
    }
  }

  heal(n) {
    this.health = clamp(this.health + n, 0, MAX_HEALTH);
  }

  die(source) {
    if (!this.alive) return;
    this.alive = false;
    if (this.inVehicle) this.game.vehicles.ejectPlayer(this.inVehicle, true);
    this.game.onPlayerDied(source);
  }

  setVisible(v) {
    this.model.group.visible = v;
  }

  /** Per-frame update while on foot. */
  update(dt, ctl) {
    const g = this.game;
    const m = this.model;
    if (!this.alive) {
      this.deathT += dt;
      m.update(dt, DEAD_POSE);
      m.group.position.set(this.x, this.y + this.sidewalkY, this.z);
      return;
    }
    // ---- intent --------------------------------------------------------------
    let ix = 0, iz = 0;
    if (ctl) {
      ix = (ctl.right ? 1 : 0) - (ctl.left ? 1 : 0);
      iz = (ctl.fwd ? 1 : 0) - (ctl.back ? 1 : 0);
    }
    const hasMove = ix !== 0 || iz !== 0;
    const camYaw = g.cam.yaw;
    const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
    const rx = -fz, rz = fx;
    let dx = fx * iz + rx * ix, dz = fz * iz + rz * ix;
    const dl = Math.hypot(dx, dz);
    if (dl > 0) { dx /= dl; dz /= dl; }

    if (this.waterDepth > .65) this.crouch = false;
    else if (ctl?.crouchToggle) this.crouch = !this.crouch;
    this.aiming = !!ctl?.aim && !this.swimming && !this.inVehicle && g.combat.currentWeapon.type === 'ranged';
    const wantSprint = ctl?.sprint && hasMove && !this.crouch && !this.exhausted && !this.aiming;
    this.sprinting = !!wantSprint && this.stamina > 0;
    let speed = 5.2;
    if (ctl?.walk) speed = 2.4;
    if (this.crouch) speed = 2.2;
    if (this.aiming) speed = Math.min(speed, 3.2);
    if (this.sprinting) speed = 8.6;
    if (this.energyBuff > 0) { speed *= 1.18; this.energyBuff -= dt; }
    if (this.swimming) speed = this.sprinting ? 3.5 : 2.2;
    else if (this.waterDepth > 0 && this.y <= 0) speed *= 1 - .55 * Math.min(1, this.waterDepth / SWIM_DEPTH);
    if (!hasMove) speed = 0;

    // stamina
    if (this.sprinting) {
      this.stamina -= 20 * dt;
      if (this.stamina <= 0) { this.stamina = 0; this.exhausted = true; }
    } else {
      this.stamina = Math.min(MAX_STAMINA, this.stamina + (hasMove ? 12 : 22) * dt);
      if (this.exhausted && this.stamina > 25) this.exhausted = false;
    }

    // accelerate towards target velocity
    const accel = this.grounded ? 22 : 6;
    this.vx = damp(this.vx, dx * speed, accel * 0.5, dt);
    this.vz = damp(this.vz, dz * speed, accel * 0.5, dt);

    // jump
    if (ctl?.jump && this.grounded && this.waterDepth < .65 && this.stamina >= 8 && !this.crouch) {
      this.vy = 8.0;
      this.stamina -= 8;
      this.grounded = false;
      this.jumpStartT = 0.22;
      g.audio.jump();
    }
    this.vy -= 24 * dt;
    if (this.vy < -40) this.vy = -40;

    // collide & move
    const desired = this.movement;
    desired.x = this.vx * dt;
    const diveSpeed = this.updateDive(dt, ctl);
    desired.y = (this.swimming ? -diveSpeed : this.vy) * dt;
    desired.z = this.vz * dt;
    // Slide out from under a submerged arch during an emergency ascent.
    if (this.surfacing && !hasMove && this.ascentBlocked) desired.z = 2.5 * dt;
    // In water, resolve the sloping bed analytically so steep banks can
    // always be climbed. Walls, pier rails and vehicles stay solid.
    this.ctl.computeColliderMovement(this.collider, desired, undefined, CG_CHAR,
      this.waterDepth ? this.skipBed : undefined);
    const mv = this.ctl.computedMovement();
    const t = this.body.translation();
    const nx = t.x + mv.x, nz = t.z + mv.z;
    const depth = g.layout.waterDepthAt(nx,nz);
    const surface = CENTER_Y + .05 - Math.min(depth, SWIM_DEPTH);
    // Restrict vertical movement to the water column and follow rising banks.
    const limit = Math.max(0, depth - SWIM_DEPTH - .35);
    const floor = surface - (this.swimming ? limit : 0);
    // Follow a descending shelf without repeatedly switching into free fall.
    const followBed = depth && this.grounded && this.vy <= 0 && t.y - floor < .2;
    const ny = this.swimming ? clamp(t.y + mv.y, floor, surface)
      : followBed ? floor : Math.max(t.y + mv.y, floor);
    const surf = g.layout.surfaceAt(nx, nz);
    const swimming = depth >= SWIM_DEPTH && ny <= surface + .001;
    this.ascentBlocked = this.surfacing && this.diveDepth > 1 && mv.y < desired.y * .5;
    const previousDepth = this.diveDepth;
    this.diveDepth = swimming ? Math.max(0, surface - ny) : 0;
    if (previousDepth > .55 && this.diveDepth <= .55) g.fx.waterSplash(this.x,.12,this.z,.7);
    if (swimming && !this.swimming) {
      g.fx.waterSplash(this.x, .12, this.z, 1.1);
      g.audio.footstep(1, 'water');
      this.crouch = this.aiming = false;
      this.stepAcc = 0;
    }
    this.waterDepth = depth;
    this.swimming = swimming;
    this.grounded = !swimming && (this.ctl.computedGrounded() || ny <= floor + .001);
    if (swimming) this.vy = 0;
    if (!this.wasGrounded && this.grounded && this.vy < -2.5) {
      this.landT = 0.22;
      g.audio.footstep(1.15, surf);
      if (surf === 'water') g.fx.waterSplash?.(this.x, 0.14, this.z, 1.0);
      else if (surf === 'sand' || surf === 'grass') g.fx.dust?.(this.x, this.sidewalkY + 0.05, this.z, 0, 0);
    }
    this.wasGrounded = this.grounded;
    if (this.jumpStartT > 0) this.jumpStartT = Math.max(0, this.jumpStartT - dt);
    if (this.landT > 0) this.landT = Math.max(0, this.landT - dt);
    if (this.hitT > 0) this.hitT = Math.max(0, this.hitT - dt);
    if (this.enterT > 0) this.enterT = Math.max(0, this.enterT - dt);
    if (this.walkStartT > 0) this.walkStartT = Math.max(0, this.walkStartT - dt);
    if (this.turnT > 0) this.turnT = Math.max(0, this.turnT - dt);
    if (this.stopT > 0) this.stopT = Math.max(0, this.stopT - dt);
    if (this.curbT > 0) this.curbT = Math.max(0, this.curbT - dt);
    if (this.stumbleT > 0) this.stumbleT = Math.max(0, this.stumbleT - dt);
    if (this.grounded && this.vy < 0) this.vy = 0;
    if (mv.y > desired.y + 0.0001 && this.vy > 0 && mv.y < desired.y * 0.5) this.vy = 0; // head bump
    desired.x = nx;
    desired.y = ny;
    desired.z = nz;
    this.body.setTranslation(desired, true);
    g.physics.world.propagateModifiedBodyPositionsToColliders?.();
    this.x = nx; this.z = nz; this.y = ny - (CENTER_Y + 0.05);
    this.speedNow = Math.hypot(mv.x, mv.z) / Math.max(dt, 0.0001);

    // facing & momentum transitions (walk start, sharp turns, sprint stop, curb climb)
    const ranged = g.combat.currentWeapon.type === 'ranged';
    const alignAim = !swimming && (this.anim.attack >= 0 || this.aiming || ctl?.fire || (ranged && !hasMove));
    if (alignAim) this.yaw = dampAngle(this.yaw, camYaw, (this.aiming || ctl?.fire) ? 18 : 10, dt);
    else if (dl > 0 && this.speedNow > 0.4) {
      const targetYaw = Math.atan2(dx, dz);
      if (this.grounded && !this.crouch && this.speedNow > 2.8 && Math.abs(angleDiff(this.yaw, targetYaw)) > 1.75) {
        this.turnT = 0.3;
      }
      this.yaw = dampAngle(this.yaw, targetYaw, 12, dt);
    }

    const movingNow = this.grounded && !swimming && this.speedNow > 0.45;
    if (movingNow && !this._wasMoving && !this.crouch && !this.sprinting) this.walkStartT = 0.26;
    if (this._wasSprinting && !hasMove && this.grounded && !swimming && this.speedNow > 1.8) this.stopT = 0.34;
    this._wasMoving = movingNow;
    this._wasSprinting = this.sprinting && this.speedNow > 5.5;

    // footsteps by surface synced with stride cadence + subtle dust/water feedback
    this.stepAcc += this.speedNow * dt;
    const stride = swimming ? 1.25 : this.sprinting ? 2.55 : this.crouch ? 1.35 : 1.78;
    if (this.stepAcc > stride && (this.grounded || (swimming && this.diveDepth < .55))) {
      this.stepAcc = 0;
      g.audio.footstep(this.sprinting ? 1 : 0.6, surf);
      if (surf === 'water') g.fx.waterSplash?.(this.x, 0.12, this.z, this.sprinting ? 0.9 : 0.45);
      else if ((surf === 'sand' || surf === 'grass') && this.sprinting) g.fx.dust?.(this.x, this.sidewalkY + 0.05, this.z, -this.vx * 0.15, -this.vz * 0.15);
    }

    // regen health slowly
    if (g.time - this.lastDamageT > 12 && this.health < 35) this.health = Math.min(35, this.health + 1.0 * dt);

    // visual (align smoothly with real sidewalk curb height, boardwalk, piers, and lots)
    const onSide = Math.max(0, g.layout.groundY(this.x, this.z));
    if (this.grounded && !swimming && onSide - this._prevSidewalkY > 0.075 && this.speedNow > 0.6) {
      this.curbT = 0.28;
    }
    this._prevSidewalkY = onSide;
    this.sidewalkY = damp(this.sidewalkY, onSide, 20, dt);
    // Compute local ground slope ahead vs behind feet for ankle alignment
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const frontG = g.layout.groundY(this.x + sy * 0.35, this.z + cy * 0.35);
    const backG = g.layout.groundY(this.x - sy * 0.35, this.z - cy * 0.35);
    const footSlope = this.grounded && !swimming ? Math.atan2(frontG - backG, 0.7) : 0;

    m.group.position.set(this.x, this.y + this.sidewalkY, this.z);
    m.group.rotation.y = this.yaw;
    const state = this.animationState;
    if (hasMove || ctl?.jump || ctl?.aim || ctl?.fire || ctl?.crouchToggle || this.hitT>0) g.life?.stopDance();
    state.dance = g.life?.dancing;
    state.speed = this.speedNow;
    state.swim = swimming;
    state.dive = this.diveDepth > .55;
    state.air = !this.grounded && !swimming;
    state.jumpPhase = state.air ? (this.jumpStartT > 0 ? 'start' : 'air') : (this.landT > 0 ? 'land' : null);
    const busted = g.state === 'dead' && g.deathKind === 'busted';
    state.crouch = busted ? false : this.crouch;
    state.armsUp = busted;
    state.aim = !busted && (this.aiming || (ranged && this.anim.attack >= 0));
    state.sprint = this.sprinting;
    state.attack = this.anim.attack;
    state.attackKind = this.anim.attackKind;
    state.meleeCombo = this.anim.meleeCombo;
    state.meleeSeq = this.anim.meleeSeq;
    state.reloading = g.combat.reloading;
    state.recoil = this.anim.recoil;
    state.hitT = this.hitT;
    state.hitSeq = this.hitSeq;
    state.entering = this.enterT > 0;
    state.walkStartT = this.walkStartT;
    state.turnT = this.turnT;
    state.stopT = this.stopT;
    state.curbT = this.curbT;
    state.stumbleT = this.stumbleT;
    state.footSlope = footSlope;
    state.lookYaw = angleDiff(this.yaw, camYaw);
    state.lookPitch = clamp(g.cam.pitch * 0.65, -0.35, 0.35);
    m.update(dt, state);
  }

  enterVehicle(v) {
    this.game.life?.stopDance();
    this.waterDepth = 0;
    this.swimming = false;
    this.resetDive();
    this.inVehicle = v;
    this.body.setEnabled(false);
    this.crouch = false;
    this.aiming = false;
    if (v.typeId === 'motorcycle') {
      this.model.group.visible = true;
      this.model.group.position.set(0, 0.06, -0.24);
      this.model.group.rotation.set(0, 0, 0);
      v.tilt.add(this.model.group);
      this.model.setWeapon('none');
    } else {
      // Visible seated driver cleanly inside the cabin glass below the roof!
      this.model.group.visible = true;
      const sx = v.typeId === 'pickup' ? 0.42 : 0.36;
      const sy = v.typeId === 'sports' ? -0.32 : v.typeId === 'pickup' ? 0.08 : -0.10;
      const sz = v.typeId === 'pickup' ? 0.56 : -0.06;
      this.model.group.position.set(...(v.type.seat || [sx, sy, sz]));
      this.model.group.rotation.set(0, 0, 0);
      v.tilt.add(this.model.group);
      this.model.setWeapon('none');
    }
  }

  exitVehicle(x, z, yaw) {
    const v = this.inVehicle;
    v.siren = false;
    this.inVehicle = null;
    this.game.scene.add(this.model.group);
    this.model.group.visible = true;
    this.model.group.rotation.set(0, yaw, 0);
    this.body.setEnabled(true);
    this.vx = this.vz = 0;
    this.enterT = 0.24;
    this.teleport(x, z, yaw, 0);
    this.game.combat?.refreshWeaponState?.();
  }

  /** While driving, the player follows the car (for AI targeting, minimap…). */
  followVehicle(dt) {
    const v = this.inVehicle;
    if (!v) return;
    this.x = v.x; this.z = v.z; this.y = 0;
    this.speedNow = Math.abs(v.speed);
    this.model.update(dt, v.typeId === 'motorcycle' ? RIDE_POSE : DRIVE_POSE);
    this.stamina = Math.min(MAX_STAMINA, this.stamina + 20 * dt);
  }
}
