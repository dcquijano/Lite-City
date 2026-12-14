import * as THREE from 'three';
import { CSM } from 'three/addons/csm/CSM.js';
import { settings } from '../core/Settings.js';
import { clamp } from '../utils/math.js';
import { installPatches, rewrapAfterCsm } from '../utils/patch.js';

const _right = new THREE.Vector3(), _up = new THREE.Vector3(), _tgt = new THREE.Vector3(), _fwd = new THREE.Vector3();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler();
const WORLD_UP = new THREE.Vector3(0, 1, 0);

/** Soft contact shadows under characters and vehicles on every tier. */
class BlobShadows {
  constructor(game, max = 120) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
    g.addColorStop(0, 'rgba(0,0,0,0.85)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.45)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    this.tex = new THREE.CanvasTexture(c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mat = new THREE.MeshBasicMaterial({
      map: this.tex, transparent: true, depthWrite: false, color: 0x000000, opacity: 0.6, fog: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.InstancedMesh(game.assets.geo.plane, this.mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.count = 0;
    this.max = max;
    this.n = 0;
    game.scene.add(this.mesh);
  }
  begin() { this.n = 0; }
  add(x, z, sx, sz, yaw, y = 0.08) {
    if (this.n >= this.max) return;
    _p.set(x, y, z);
    _q.setFromEuler(_e.set(0, yaw, 0));
    _s.set(sx, 1, sz);
    _m.compose(_p, _q, _s);
    this.mesh.setMatrixAt(this.n++, _m);
  }
  end() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.tex.dispose();
    this.mat.dispose();
  }
}

/**
 * Owns every shadow technique and switches between them by quality tier:
 *  - 'off'    : no shadow maps; cheap blob shadows under characters/vehicles
 *  - 'single' : one directional shadow map that follows the player and snaps to the texel grid
 *  - 'csm'    : 3 cascaded shadow maps (official three/addons CSM)
 */
export class ShadowRig {
  constructor(game) {
    this.game = game;
    this.mode = 'off';
    this.csm = null;
    this.materials = new Set();
    this.blobs = new BlobShadows(game);
    this._lastFov = 0;
    this._lastAspect = 0;
    this.texel = 0;
  }

  registerMaterial(m) {
    if (!m || !m.isMaterial || m.isMeshBasicMaterial) return;
    this.materials.add(m);
    if (this.csm) {
      this.csm.setupMaterial(m);
      rewrapAfterCsm(m);
      m.needsUpdate = true;
    }
  }
  unregisterMaterial(m) {
    this.materials.delete(m);
    this.csm?.shaders.delete(m);
  }

  /** (Re)build the rig for the current shadow setting. */
  apply() {
    const g = this.game, r = g.renderer, sun = g.env.sun;
    const size = r ? settings.get('shadows') : 0;
    const mode = size >= 2048 ? 'csm' : size > 0 ? 'single' : 'off';
    if (r) r.shadowMap.enabled = mode !== 'off';
    if (mode !== this.mode) this._teardown();
    this.mode = mode;
    this.blobs.mesh.visible = true;

    if (mode === 'single') {
      sun.visible = true;
      sun.castShadow = true;
      if (sun.shadow.mapSize.x !== 1024) {
        sun.shadow.mapSize.set(1024, 1024);
        sun.shadow.dispose();
        sun.shadow.map = null;
        sun.shadow.mapPass = null;
      }
      const sc = sun.shadow.camera;
      const ext = 55;
      sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 10; sc.far = 320;
      sc.updateProjectionMatrix();
      sun.shadow.bias = -0.0004;
      sun.shadow.normalBias = 0.06;
      sun.shadow.radius = 2;
      this.texel = (ext * 2) / 1024;
    } else if (mode === 'csm') {
      sun.castShadow = false;
      sun.visible = false;
      g.scene.traverse((o) => {
        if (!o.material) return;
        for (const m of [].concat(o.material)) {
          if (m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial) this.materials.add(m);
        }
      });
      if (!this.csm) {
        this.csm = new CSM({
          camera: g.camera, parent: g.scene, cascades: 3, maxFar: 170, mode: 'practical', shadowMapSize: 1024,
          shadowBias: -0.0003, lightDirection: new THREE.Vector3(0, -1, 0), lightIntensity: 3, lightNear: 1, lightFar: 700, lightMargin: 120,
        });
        this.csm.fade = true;
        for (const l of this.csm.lights) { l.shadow.normalBias = 0.07; }
        for (const m of this.materials) { this.csm.setupMaterial(m); rewrapAfterCsm(m); }
        for (const m of this.materials) m.needsUpdate = true;
        this._lastFov = 0;
      }
    } else {
      sun.visible = true;
      sun.castShadow = false;
    }
  }

  _teardown() {
    if (this.mode === 'single') {
      const shadow = this.game.env.sun.shadow;
      shadow.dispose();
      shadow.map = null;
      shadow.mapPass = null;
    }
    if (!this.csm) return;
    this.csm.remove();
    this.csm.dispose();
    for (const light of this.csm.lights) light.dispose();
    this.csm = null;
    for (const m of this.materials) { installPatches(m); m.needsUpdate = true; }
    this.game.env.sun.visible = true;
  }

  /** Per-frame: position the light(s), snap to texels, refresh blob shadows. */
  update(ldir, intensity, color, focus, camera) {
    const g = this.game, sun = g.env.sun;
    if (this.mode === 'csm' && this.csm) {
      if (Math.abs(camera.fov - this._lastFov) > 0.75 || camera.aspect !== this._lastAspect) {
        this._lastFov = camera.fov; this._lastAspect = camera.aspect;
        this.csm.updateFrustums();
      }
      this.csm.lightDirection.copy(ldir).negate();
      this.csm.update();
      for (const l of this.csm.lights) { l.intensity = intensity; l.color.copy(color); }
    } else {
      sun.intensity = intensity;
      sun.color.copy(color);
      _tgt.set(focus.x, 0, focus.z);
      if (this.mode === 'single') {
        // snap the shadow frustum centre to whole shadow-map texels (in light space) => no shimmering
        _fwd.copy(ldir);
        _right.crossVectors(WORLD_UP, _fwd).normalize();
        _up.crossVectors(_fwd, _right).normalize();
        const t = this.texel || 0.1;
        const x = _tgt.dot(_right), y = _tgt.dot(_up);
        const sx = Math.round(x / t) * t, sy = Math.round(y / t) * t;
        _tgt.addScaledVector(_right, sx - x).addScaledVector(_up, sy - y);
      }
      sun.target.position.copy(_tgt);
      sun.position.copy(_tgt).addScaledVector(ldir, 140);
      sun.target.updateMatrixWorld();
    }
    this._updateBlobs(intensity);
  }

  _updateBlobs(intensity) {
    const g = this.game, b = this.blobs, L = g.layout;
    // A short-range contact core keeps tires and feet grounded even in diffuse light.
    b.mat.opacity = this.mode === 'off' ? 0.62 + 0.23 * clamp(intensity / 3, 0, 1) : 0.48;
    b.begin();
    const cam = g.camera.position;
    const lim = 60 * 60;
    const p = g.player;
    if (p.alive && !p.inVehicle && g.state !== 'menu') b.add(p.x, p.z, 1.0, 1.0, p.yaw, L.groundY(p.x, p.z) + 0.03);
    if (g.state === 'menu' && g.opening) {
      const car = g.opening.car;
      const { x, z } = g.opening.actor.group.position;
      b.add(x, z, 1.1, 0.85, 0, L.groundY(x, z) + 0.033);
      b.add(car.x, car.z, 3.3, 6.7, car.yaw, L.groundY(car.x, car.z) + 0.031);
    }
    for (const v of g.vehicles.list) {
      if (!v.active || !v.group.visible) continue;
      const dx = v.x - cam.x, dz = v.z - cam.z;
      if (dx * dx + dz * dz > lim) continue;
      b.add(v.x, v.z, v.type.size[0] * 1.68, v.type.size[1] * 1.42, v.yaw, L.groundY(v.x, v.z) + 0.03);
    }
    for (const {car} of g.mission?.active?.grid?.cars || []) {
      if (car.group.visible) b.add(car.x,car.z,3.3,6.7,car.yaw,L.groundY(car.x,car.z)+.03);
    }
    if (g.life?.state.together && !p.inVehicle && g.life.lia.group.visible) {
      const q=g.life.lia.group.position;
      b.add(q.x,q.z,.92,.85,0,q.y+.03);
    }
    if (g.city?.club?.crowd.visible) for(const person of g.city.club.people) {
      const q=person.group.position;
      b.add(q.x,q.z,.92,.85,0,q.y+.03);
    }
    const lim2 = 40 * 40;
    for (const q of g.peds.pool) {
      if (!q.active) continue;
      const dx = q.x - cam.x, dz = q.z - cam.z;
      if (dx * dx + dz * dz > lim2) continue;
      b.add(q.x, q.z, q.alive ? 0.9 : 1.5, q.alive ? 0.9 : 0.8, q.yaw, L.groundY(q.x, q.z) + 0.03);
    }
    for (const q of g.police.cops) {
      if (!q.active) continue;
      b.add(q.x, q.z, 0.9, 0.9, q.yaw, L.groundY(q.x, q.z) + 0.03);
    }
    b.end();
  }

  dispose() {
    this._teardown();
    this.blobs.dispose();
  }
}
