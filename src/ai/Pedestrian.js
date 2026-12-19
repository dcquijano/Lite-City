import { inBounds } from '../world/CityLayout.js';
import { SWIM_DEPTH } from '../world/Waterways.js';
import { CharacterModel, SKIN_TONES, NPC_VARIANTS } from '../player/CharacterModel.js';
import { angleDiff, dampAngle, pick, rand } from '../utils/math.js';
import { settings } from '../core/Settings.js';

const SHIRTS = [0xd32f2f, 0x1f3f8f, 0x4a6b2f, 0xf2c230, 0xf2f0ea, 0x7b3fa8, 0x2a2a2e, 0xe8732a, 0x2e9aa8, 0xb0b0b8];
const SUITS = [0x232832, 0x343a44, 0x2b3648, 0x4a4640];
const BEACH_SHIRTS = [0xff7a45, 0x2db8b0, 0xf4cc44, 0xf5f5f2, 0xe85a70];
const PANTS = [0x2f4d80, 0x1b1b1f, 0xb59f6a, 0x58673b, 0x4a4a52, 0x6a4a35];
const HAIRS = [0x2b1d14, 0x14100c, 0x6a4a2a, 0xc9a56a, 0x8a8a8a, 0x331a0e];
const CIV_VARIANTS = NPC_VARIANTS.slice(0, 6);
const DEAD_POSE = { dead: true, lod: 0 };
const IDLE_POSE = { speed: 0 };

export function randomOutfit() {
  const v = pick(CIV_VARIANTS);
  const shirt = v.id === 'business' ? pick(SUITS) : v.id === 'beach' ? pick(BEACH_SHIRTS) : v.id === 'worker' ? 0x3e4650 : pick(SHIRTS);
  const pants = v.id === 'business' ? shirt : pick(PANTS);
  const hat = v.id === 'worker' ? (Math.random() < 0.7 ? 'helmet' : 'cap')
    : v.id === 'street' ? (Math.random() < 0.55 ? 'beanie' : 'cap')
    : Math.random() < 0.2 ? pick(['cap', 'beanie']) : 'none';
  const hatColor = v.id === 'worker' ? 0xf2be18 : pick(SHIRTS);
  return {
    skin: pick(SKIN_TONES), hair: pick(HAIRS), shirt, pants,
    shoes: pick([0x1c1c1c, 0xf0f0f0, 0x6b4a2e]),
    hat, hatColor,
    style: v.style, hairStyle: v.hairStyle, shorts: v.shorts, backpack: v.backpack,
    build: [v.build[0] * rand(0.96, 1.04), v.build[1] * rand(0.95, 1.05)],
  };
}

/** Shared pedestrian body used for civilians, cops and fleeing drivers. */
export class Pedestrian {
  constructor(game, role = 'civ', outfit = null) {
    this.game = game;
    this.role = role;
    this.isPed = true;
    this.model = new CharacterModel(game.assets, outfit || randomOutfit());
    game.scene.add(this.model.group);
    this.model.group.visible = false;
    this.active = false;
    this.alive = true;
    this.x = 0; this.z = 0; this.yaw = 0;
    this.speed = 0;
    this.stepDistance = 0;
    this.radius = 0.4;
    this.maxHealth = 50;
    this.health = 50;
    this.state = 'walk';
    this.stateT = 0;
    this.kx = 0; this.kz = 0; // knock-back velocity
    this.deadT = 0;
    this.brave = false;
    this.ring = null; this.s = 0; this.dir = 1; this.lastCorner = -1;
    this.cross = null;
    this.threatX = 0; this.threatZ = 0;
    this.attackT = 0;
    this.attackAnim = -1;
    this.armsUp = false;
    this.fireT = 0;
    this.aimPose = false;
    this.cd = 0;
    this.hitT = 0;
    this.hitSeq = 0;
    this.body = null; // cop-specific extras
    this.sw = 0;
    this.animationState = { attackKind: 'punch' };
  }

  spawn(x, z, yaw = 0) {
    this.active = true;
    this.alive = true;
    this.x = x; this.z = z; this.yaw = yaw;
    this.health = this.maxHealth;
    this.kx = this.kz = 0;
    this.deadT = 0;
    this.speed = 0;
    this.animationState.stridePhase = Math.abs(x + z) % 1;
    this.stepDistance = this.animationState.stridePhase * .7;
    this.gesture = null;
    this.conversation = null;
    this.talkCooldown = 0;
    this.awaitingMedic = false;
    this.attackAnim = -1;
    this.hitT = 0;
    this.aimPose = false;
    this.armsUp = false;
    this.model.group.visible = true;
    this.model.group.rotation.set(0, yaw, 0);
    this.model.group.position.set(x, 0, z);
    this.model.update(0.016, IDLE_POSE);
  }

  destroy() {
    this.model.group.removeFromParent();
    this.model.dispose();
  }

  despawn() {
    this.active = false;
    this.conversation = null;
    this.talkCooldown = 0;
    this.awaitingMedic = false;
    this.model.group.visible = false;
    this.state = 'walk';
  }

  /** Move with simple building collision (axis separated sliding). */
  move(dx, dz) {
    const lay = this.game.layout;
    if (lay.waterDepthAt(this.x,this.z) >= SWIM_DEPTH) { dx *= .5; dz *= .5; }
    const r = this.radius;
    const nx = this.x + dx;
    if (!lay.insideBuilding(nx, this.z, r) && inBounds(nx, this.z, 3)) this.x = nx;
    const nz = this.z + dz;
    if (!lay.insideBuilding(this.x, nz, r) && inBounds(this.x, nz, 3) && nz < 262) this.z = nz;
  }

  damage(amount, source = null, hx = 0, hz = 0) {
    if (!this.alive) return;
    this.health -= amount;
    this.hitT = 0.28;
    this.hitSeq++;
    if (hx || hz) {
      const l = Math.hypot(hx, hz) || 1;
      this.kx += (hx / l) * 1.5; this.kz += (hz / l) * 1.5;
    }
    // Reserve injured civilians for the crew before entering the usual
    // death/recycling path. A rescue is an injury, not a kill or cash drop.
    const roadInjury = source === 'vehicle' || (source === 'player' && this.game.player.inVehicle);
    if (this.role === 'civ' && this.health <= this.maxHealth / 2 &&
        (this.health > 0 || roadInjury) && this.game.emergency?.dispatch(this)) {
      this.alive = false;
      this.state = 'down';
      this.deadT = this.speed = 0;
      this.health = 1;
      this.game.onPedHurt(this, source);
      this.game.peds.notify('attack', this.x, this.z, 25, source);
      return;
    }
    if (this.health <= 0) {
      this.kill(source);
      return;
    }
    this.game.audio.hitMarker();
    this.game.onPedHurt(this, source);
  }

  kill(source) {
    if (!this.alive) return;
    this.alive = false;
    this.state = 'dead';
    this.deadT = 0;
    this.speed = 0;
    this.game.onPedKilled(this, source);
  }

  /** Animate and place the mesh with 3-tier distance LOD and head look-at. */
  animate(dt, camPos, drawDistSq) {
    const m = this.model;
    const dx = this.x - camPos.x, dz = this.z - camPos.z;
    const d2 = dx * dx + dz * dz;
    const vis = d2 < drawDistSq;
    m.group.visible = vis;
    if (!vis) return;
    if (this.hitT > 0) this.hitT = Math.max(0, this.hitT - dt);
    m.group.position.set(this.x, this.game.layout.characterY(this.x, this.z)+(this.onStretcher ? .76 : 0), this.z);
    m.group.rotation.y = this.yaw;
    if (this.alive && this.speed > 0.4 && d2 < 15 ** 2 && this.game.audio.ok) {
      this.stepDistance += this.speed * dt;
      const stride = this.speed > 3 ? 0.92 : 0.7;
      if (this.stepDistance >= stride) {
        this.stepDistance %= stride;
        this.game.audio.footstep(this.speed > 3 ? 0.8 : 0.5,
          this.game.layout.surfaceAt(this.x, this.z), m.group.position);
      }
    }

    // 3-tier NPC LOD: 0 = near full (<36m), 1 = mid simplified (<80m), 2 = far frozen
    const lod = d2 < 36 * 36 ? 0 : d2 < 80 * 80 ? 1 : 2;
    const sh = settings.get('shadows');
    m.mesh.castShadow = sh >= 1024 && (lod === 0 || (lod === 1 && sh >= 2048));

    if (!this.alive) {
      m.update(dt, DEAD_POSE);
      return;
    }
    let lookYaw = 0;
    if (lod === 0) {
      const p = this.game.player;
      const pdx = p.x - this.x, pdz = p.z - this.z;
      if (pdx * pdx + pdz * pdz < 18 * 18) {
        lookYaw = angleDiff(this.yaw, Math.atan2(pdx, pdz));
      }
    }
    const state = this.animationState;
    state.swim = m.group.position.y <= -SWIM_DEPTH;
    state.gesture = null;
    state.gait = null;
    if (this.role === 'civ') {
      if (this.state === 'wait') state.gesture = 'lookBothWays';
      if (this.state === 'idle') state.gesture = this.gesture;
      if (this.state === 'walk') {
        if (this.walkPace > 3.6) state.gait = 'jog';
        else if (this.walkPace < 1.48) state.gait = 'stroll';
      }
      if (this.conversation && !this.conversation.withPlayer) lookYaw = 0;
    } else if (this.role === 'medic') {
      state.gesture = this.gesture;
    }
    if (state.gesture && state.gesture !== 'greet') lookYaw = 0;
    state.speed = this.speed;
    state.aim = this.aimPose;
    state.attack = this.attackAnim;
    state.hitT = this.hitT;
    state.hitSeq = this.hitSeq;
    state.armsUp = this.armsUp;
    state.lookYaw = lookYaw;
    state.lod = lod;
    m.update(dt, state);
  }

  faceTo(tx, tz, lambda, dt) {
    this.yaw = dampAngle(this.yaw, Math.atan2(tx - this.x, tz - this.z), lambda, dt);
  }
}

export const _r = rand;
