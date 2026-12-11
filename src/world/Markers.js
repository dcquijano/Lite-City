import * as THREE from 'three';

const ringGeo = new THREE.RingGeometry(0.86, 1, 40);
ringGeo.rotateX(-Math.PI / 2);

/** Light-beam + ground-ring markers used for shops, missions and objectives. */
export class MarkerManager {
  constructor(game) {
    this.game = game;
    this.group = new THREE.Group();
    game.scene.add(this.group);
    this.items = new Set();
    this.mats = new Map();
    this.t = 0;
  }

  _mat(color, opacity) {
    const k = color + ':' + opacity;
    let m = this.mats.get(k);
    if (!m) {
      m = this.game.assets.mat.marker(color, opacity);
      this.mats.set(k, m);
    }
    return m;
  }

  /** opts: {x,z,color,radius,height,opacity,beam,y} */
  create(opts) {
    const { x, z, color = 0xffd23c, radius = 3, height = 26, opacity = 0.28, beam = true, y = 0 } = opts;
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const ring = new THREE.Mesh(ringGeo, this._mat(color, 0.9));
    ring.scale.set(radius, 1, radius);
    ring.position.y = 0.15;
    g.add(ring);
    let cyl = null;
    if (beam) {
      cyl = new THREE.Mesh(this.game.assets.geo.markerCyl, this._mat(color, opacity));
      cyl.scale.set(radius * 0.8, height, radius * 0.8);
      cyl.position.y = height / 2;
      g.add(cyl);
    }
    this.group.add(g);
    const m = { group: g, ring, cyl, x, z, radius, color, opts, visible: true, remove: () => this.remove(m), setPos: (nx, nz) => { m.x = nx; m.z = nz; g.position.x = nx; g.position.z = nz; } };
    this.items.add(m);
    return m;
  }

  remove(m) {
    if (!this.items.has(m)) return;
    this.items.delete(m);
    this.group.remove(m.group);
  }

  clearAll() {
    for (const m of [...this.items]) this.remove(m);
  }

  update(dt, camPos) {
    this.t += dt;
    const dd = this.game.drawDistanceSq * 1.3;
    const pulse = 1 + Math.sin(this.t * 3) * 0.05;
    for (const m of this.items) {
      const dx = m.x - camPos.x, dz = m.z - camPos.z;
      const vis = !m.hidden && dx * dx + dz * dz < dd;
      m.group.visible = vis;
      if (!vis) continue;
      m.ring.scale.set(m.radius * pulse, 1, m.radius * pulse);
      if (m.cyl) m.cyl.rotation.y = this.t * 0.8;
    }
  }

  dispose() {
    this.clearAll();
    this.game.scene.remove(this.group);
  }
}
