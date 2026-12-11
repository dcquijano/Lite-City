import * as THREE from 'three';
import { settings } from './Settings.js';

const MAX_SKIDS = 240;
const MAX_DECALS = 80;
const MAX_SHELLS = 48;

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _up = new THREE.Vector3(0, 0, 1);
const _n = new THREE.Vector3();
const _c = new THREE.Color();
const _zero = new THREE.Matrix4().makeScale(0, 0, 0);

function makeBulletDecalTex() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 64, 64);
  const g = ctx.createRadialGradient(32, 32, 3, 32, 32, 30);
  g.addColorStop(0, 'rgba(8,8,10,0.96)');
  g.addColorStop(0.28, 'rgba(28,26,24,0.85)');
  g.addColorStop(0.55, 'rgba(72,68,62,0.45)');
  g.addColorStop(1, 'rgba(40,38,34,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Pooled lightweight world effects (3 draw calls total + 1 brief muzzle light):
 *  - Tire skid marks (InstancedMesh ring buffer)
 *  - Bullet impact decals (InstancedMesh ring buffer, aligned to hit normal)
 *  - Ejected brass / shotgun shell casings (InstancedMesh with bounce physics)
 *  - Brief muzzle flash PointLight (Medium / High)
 */
export class WorldEffects {
  constructor(game) {
    this.game = game;
    const scene = game.scene;

    // 1. Tire skid marks
    this.skidMat = new THREE.MeshBasicMaterial({
      color: 0x16171a, transparent: true, opacity: 0.56, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    this.skidMesh = new THREE.InstancedMesh(game.assets.geo.plane, this.skidMat, MAX_SKIDS);
    this.skidMesh.frustumCulled = false;
    this.skidMesh.renderOrder = 1;
    this.skidMesh.count = 0;
    this.skidNext = 0;
    this.skidFilled = false;
    scene.add(this.skidMesh);

    // 2. Bullet impact decals
    this.decalTex = makeBulletDecalTex();
    this.decalMat = new THREE.MeshBasicMaterial({
      map: this.decalTex, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5,
    });
    this.decalMesh = new THREE.InstancedMesh(game.assets.geo.quad, this.decalMat, MAX_DECALS);
    this.decalMesh.frustumCulled = false;
    this.decalMesh.renderOrder = 2;
    this.decalMesh.count = 0;
    this.decalNext = 0;
    this.decalFilled = false;
    scene.add(this.decalMesh);

    // 3. Ejected shell casings
    this.shellGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.045, 5);
    this.shellMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.85 });
    game.shadowRig?.registerMaterial(this.shellMat);
    this.shellMesh = new THREE.InstancedMesh(this.shellGeo, this.shellMat, MAX_SHELLS);
    this.shellMesh.frustumCulled = false;
    for (let i = 0; i < MAX_SHELLS; i++) {
      this.shellMesh.setMatrixAt(i, _zero);
      this.shellMesh.setColorAt(i, _c.setHex(0xd8b24c));
    }
    this.shellMesh.instanceMatrix.needsUpdate = true;
    this.shellMesh.instanceColor.needsUpdate = true;
    scene.add(this.shellMesh);

    this.shells = Array.from({ length: MAX_SHELLS }, () => ({
      life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, wx: 0, wy: 0, wz: 0, groundY: 0.05,
    }));
    this.shellNext = 0;
    this._shellsActive = false;

    // 4. Pooled brief muzzle flash light
    this.muzzleLight = new THREE.PointLight(0xffb84d, 0, 12, 2);
    this.muzzleLight.visible = false;
    this.muzzleT = 0;
    scene.add(this.muzzleLight);
  }

  addSkid(x, y, z, yaw, width = 0.24, length = 0.95) {
    if (settings.get('quality') === 'low' && (this.skidNext & 1)) return;
    _p.set(x, y + 0.015, z);
    _q.setFromEuler(_e.set(0, yaw, 0));
    _s.set(width, 1, length);
    _m.compose(_p, _q, _s);
    this.skidMesh.setMatrixAt(this.skidNext, _m);
    this.skidNext = (this.skidNext + 1) % MAX_SKIDS;
    if (this.skidNext === 0) this.skidFilled = true;
    this.skidMesh.count = this.skidFilled ? MAX_SKIDS : this.skidNext;
    this.skidMesh.instanceMatrix.needsUpdate = true;
  }

  addBulletDecal(x, y, z, nx, ny, nz, size = 0.22) {
    _n.set(nx, ny, nz);
    if (_n.lengthSq() < 0.001) _n.set(0, 1, 0);
    else _n.normalize();
    _p.set(x + _n.x * 0.018, y + _n.y * 0.018, z + _n.z * 0.018);
    _q.setFromUnitVectors(_up, _n);
    _s.set(size, size, 1);
    _m.compose(_p, _q, _s);
    this.decalMesh.setMatrixAt(this.decalNext, _m);
    this.decalNext = (this.decalNext + 1) % MAX_DECALS;
    if (this.decalNext === 0) this.decalFilled = true;
    this.decalMesh.count = this.decalFilled ? MAX_DECALS : this.decalNext;
    this.decalMesh.instanceMatrix.needsUpdate = true;
  }

  ejectShell(x, y, z, rx, rz, kind = 'pistol') {
    if (settings.get('quality') === 'low') return;
    const i = this.shellNext;
    this.shellNext = (this.shellNext + 1) % MAX_SHELLS;
    const sh = this.shells[i];
    sh.life = 2.4;
    sh.x = x; sh.y = y; sh.z = z;
    const spd = 2.1 + Math.random() * 1.4;
    sh.vx = rx * spd + (Math.random() - 0.5) * 0.6;
    sh.vy = 1.6 + Math.random() * 0.9;
    sh.vz = rz * spd + (Math.random() - 0.5) * 0.6;
    sh.rx = Math.random() * 6; sh.ry = Math.random() * 6; sh.rz = Math.random() * 6;
    sh.wx = 14 + Math.random() * 12; sh.wy = 10 + Math.random() * 10; sh.wz = 16 + Math.random() * 12;
    sh.groundY = this.game.layout.groundY(x, z) + 0.02;
    this.shellMesh.setColorAt(i, _c.setHex(kind === 'shotgun' ? 0xc22820 : 0xdcb448));
    this.shellMesh.instanceColor.needsUpdate = true;
    this._shellsActive = true;
  }

  flashMuzzle(x, y, z) {
    if (!this.muzzleLight.visible) return;
    this.muzzleLight.position.set(x, y, z);
    this.muzzleLight.intensity = 16;
    this.muzzleT = 0.055;
  }

  applyQuality() {
    this.muzzleLight.visible = settings.get('quality') !== 'low';
    if (!this.muzzleLight.visible) {
      this.muzzleLight.intensity = 0;
      this.muzzleT = 0;
    }
  }

  update(dt) {
    if (this.muzzleT > 0) {
      this.muzzleT -= dt;
      if (this.muzzleT <= 0) {
        this.muzzleLight.intensity = 0;
      } else {
        this.muzzleLight.intensity = 16 * (this.muzzleT / 0.055);
      }
    }

    if (!this._shellsActive) return;
    let any = false;
    for (let i = 0; i < MAX_SHELLS; i++) {
      const sh = this.shells[i];
      if (sh.life <= 0) continue;
      sh.life -= dt;
      if (sh.life <= 0) {
        this.shellMesh.setMatrixAt(i, _zero);
        continue;
      }
      any = true;
      sh.vy -= 14 * dt;
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      sh.z += sh.vz * dt;
      if (sh.y < sh.groundY) {
        sh.y = sh.groundY;
        sh.vy = -sh.vy * 0.35;
        sh.vx *= 0.62;
        sh.vz *= 0.62;
        sh.wx *= 0.5; sh.wy *= 0.5; sh.wz *= 0.5;
      }
      sh.rx += sh.wx * dt; sh.ry += sh.wy * dt; sh.rz += sh.wz * dt;
      _p.set(sh.x, sh.y, sh.z);
      _q.setFromEuler(_e.set(sh.rx, sh.ry, sh.rz));
      _s.set(1, 1, 1);
      _m.compose(_p, _q, _s);
      this.shellMesh.setMatrixAt(i, _m);
    }
    this.shellMesh.instanceMatrix.needsUpdate = true;
    this._shellsActive = any;
  }

  dispose() {
    this.skidMesh.removeFromParent();
    this.decalMesh.removeFromParent();
    this.shellMesh.removeFromParent();
    this.muzzleLight.removeFromParent();
    this.skidMat.dispose();
    this.decalMat.dispose();
    this.decalTex.dispose();
    this.shellGeo.dispose();
    this.game.shadowRig?.unregisterMaterial(this.shellMat);
    this.shellMat.dispose();
  }
}
