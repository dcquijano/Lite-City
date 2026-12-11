import { CharacterModel, SKIN_TONES } from '../player/CharacterModel.js';
import { dampAngle, pick, rand } from '../utils/math.js';

const SHIRTS = [0xd32f2f, 0x1f3f8f, 0x4a6b2f, 0xf2c230, 0xffffff, 0x7b3fa8, 0x2a2a2e, 0xff7a2f, 0x2e9aa8, 0xb0b0b8];
const PANTS = [0x2f4d80, 0x1b1b1f, 0xb59f6a, 0x58673b, 0x4a4a52, 0x6a4a35];
const HAIRS = [0x2b1d14, 0x14100c, 0x6a4a2a, 0xc9a56a, 0x8a8a8a, 0x331a0e];

export function randomOutfit() {
  return {
    skin: pick(SKIN_TONES), hair: pick(HAIRS), shirt: pick(SHIRTS), pants: pick(PANTS), shoes: pick([0x1c1c1c, 0xf0f0f0, 0x6b4a2e]),
    hat: Math.random() < 0.2 ? pick(['cap', 'beanie']) : 'none', hatColor: pick(SHIRTS),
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
    this.body = null; // cop-specific extras
    this.sw = 0;
  }

  spawn(x, z, yaw = 0) {
    this.active = true;
    this.alive = true;
    this.x = x; this.z = z; this.yaw = yaw;
    this.health = this.maxHealth;
    this.kx = this.kz = 0;
    this.deadT = 0;
    this.speed = 0;
    this.armsUp = false;
    this.model.group.visible = true;
    this.model.group.rotation.set(0, yaw, 0);
    this.model.group.position.set(x, 0, z);
    this.model.update(0.016, { speed: 0 });
  }

  destroy() {
    this.model.group.removeFromParent();
    this.model.dispose();
  }

  despawn() {
    this.active = false;
    this.model.group.visible = false;
    this.state = 'walk';
  }

  /** Move with simple building collision (axis separated sliding). */
  move(dx, dz) {
    const lay = this.game.layout;
    const r = this.radius;
    const nx = this.x + dx;
    if (!lay.insideBuilding(nx, this.z, r) && Math.abs(nx) < 296) this.x = nx;
    const nz = this.z + dz;
    if (!lay.insideBuilding(this.x, nz, r) && Math.abs(nz) < 262) this.z = nz;
  }

  damage(amount, source = null, hx = 0, hz = 0) {
    if (!this.alive) return;
    this.health -= amount;
    if (hx || hz) {
      const l = Math.hypot(hx, hz) || 1;
      this.kx += (hx / l) * 1.5; this.kz += (hz / l) * 1.5;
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

  /** Animate and place the mesh. */
  animate(dt, camPos, drawDistSq) {
    const m = this.model;
    const dx = this.x - camPos.x, dz = this.z - camPos.z;
    const vis = dx * dx + dz * dz < drawDistSq;
    m.group.visible = vis;
    if (!vis) return;
    m.group.position.set(this.x, this.game.layout.groundY(this.x, this.z), this.z);
    m.group.rotation.y = this.yaw;
    if (!this.alive) {
      m.update(dt, { dead: true });
      return;
    }
    m.update(dt, {
      speed: this.speed, aim: this.aimPose, attack: this.attackAnim, attackKind: 'punch',
    });
    if (this.armsUp) {
      m.armL.rotation.x = m.armR.rotation.x = -2.8;
      m.armL.rotation.z = 0.3; m.armR.rotation.z = -0.3;
    }
  }

  faceTo(tx, tz, lambda, dt) {
    this.yaw = dampAngle(this.yaw, Math.atan2(tx - this.x, tz - this.z), lambda, dt);
  }
}

export const _r = rand;
