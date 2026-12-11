import * as THREE from 'three';
import { rand } from '../utils/math.js';

/** Collectable items: cash drops, ammo, health and the hidden packages. */
export class PickupManager {
  constructor(game) {
    this.game = game;
    this.items = [];
    this.group = new THREE.Group();
    game.scene.add(this.group);
    const unit = game.assets.geo.unitBox;
    this.geos = { box: unit };
    this.mats = {
      cash: new THREE.MeshStandardMaterial({ color: 0x3ddc6a, emissive: 0x0b3a1a, roughness: 0.5 }),
      ammo: new THREE.MeshStandardMaterial({ color: 0xe7a23b, emissive: 0x3a2506, roughness: 0.5 }),
      health: new THREE.MeshStandardMaterial({ color: 0xff4a4a, emissive: 0x3a0a0a, roughness: 0.5 }),
      package: new THREE.MeshBasicMaterial({ color: 0xffd23c }),
    };
    for (const k of ['cash', 'ammo', 'health']) game.shadowRig?.registerMaterial(this.mats[k]);
    this.collectibles = [];
    this.t = 0;
  }

  /** Create the 12 hidden packages (persistent exploration challenge). */
  initCollectibles(layout) {
    const L = layout;
    const spots = [
      [L.beach.pier.x, L.beach.pier.z1 - 2.4], // end of the pier
      [-185, 241], // far west beach
      [185, 252], // far east beach
      [L.beach.hut.x + 4, L.beach.hut.z + 4], // lifeguard hut
      [L.specials.park.cx + 13, L.specials.park.cz - 11 + 9.5], // park pond shore
      [L.specials.park.cx - 18, L.specials.park.cz + 18],
      [L.blocks[0].lot.x0 + 1.5, L.blocks[0].lot.z0 + 1.5], // far north-west corner
      [L.node(6, 0).x + 14, -280], // north highway end
      [L.node(0, 6).x - 6, 246],
      [L.specials.hospital.marker.x - 19, L.specials.hospital.block.lot.z1 - 4],
      [L.specials.police.marker.x + 20, L.specials.police.lot.z1 - 4],
      [L.node(4, 2).x + 6, L.node(4, 2).z + 35],
    ];
    spots.forEach(([x, z], i) => {
      const mesh = new THREE.Mesh(this.geos.box, this.mats.package);
      mesh.scale.set(0.8, 0.8, 0.8);
      mesh.position.set(x, 1.2, z);
      this.group.add(mesh);
      const beam = this.game.markers.create({ x, z, color: 0xffd23c, radius: 1.2, height: 9, opacity: 0.18 });
      this.collectibles.push({ id: i, x, z, mesh, beam, found: false });
    });
  }

  applyCollected(ids) {
    for (const c of this.collectibles) {
      c.found = ids.includes(c.id);
      c.mesh.visible = !c.found;
      c.beam.group.visible = !c.found;
      if (c.found) { c.beam.remove(); c.beam.removed = true; }
    }
  }
  resetCollectibles() {
    for (const c of this.collectibles) {
      if (c.beam.removed) {
        c.beam = this.game.markers.create({ x: c.x, z: c.z, color: 0xffd23c, radius: 1.2, height: 9, opacity: 0.18 });
      }
      c.found = false;
      c.mesh.visible = true;
    }
  }
  get foundIds() {
    return this.collectibles.filter((c) => c.found).map((c) => c.id);
  }

  spawn(type, x, z, value = 0) {
    const m = new THREE.Mesh(this.geos.box, this.mats[type]);
    const s = type === 'cash' ? [0.5, 0.12, 0.28] : [0.4, 0.4, 0.4];
    m.scale.set(...s);
    m.position.set(x, 0.6, z);
    this.group.add(m);
    const it = { type, x, z, value, mesh: m, t: rand(0, 6), life: 60 };
    this.items.push(it);
    return it;
  }

  dropCash(x, z, amount) {
    this.spawn('cash', x, z, amount);
  }

  collect(it) {
    const g = this.game;
    if (it.type === 'cash') {
      g.economy.add(it.value, 'pickup');
      g.audio.cash();
      g.hud?.toast(`+$${it.value}`, 'good', 1200);
    } else if (it.type === 'ammo') {
      const w = g.economy.weapons[g.economy.equippedWeapon];
      if (w?.owned && g.combat.currentWeapon.type === 'ranged') w.reserve += it.value;
      else {
        // give to best owned ranged weapon
        for (const id of ['pistol', 'smg', 'shotgun']) if (g.economy.weapons[id]?.owned) { g.economy.weapons[id].reserve += it.value; break; }
      }
      g.audio.pickup();
      g.hud?.toast(`+${it.value} ammo`, 'good', 1200);
      g.hud?.updateWeapon();
    } else if (it.type === 'health') {
      g.player.heal(it.value);
      g.audio.pickup();
    }
  }

  update(dt) {
    const g = this.game, p = g.player;
    this.t += dt;
    const reach = p.inVehicle ? 3 : 1.6;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.t += dt;
      it.life -= dt;
      it.mesh.rotation.y = it.t * 2.2;
      it.mesh.position.y = 0.6 + Math.sin(it.t * 3) * 0.1;
      const dx = it.x - p.x, dz = it.z - p.z;
      if (it.life <= 0 || (p.alive && dx * dx + dz * dz < reach * reach)) {
        if (it.life > 0) this.collect(it);
        this.group.remove(it.mesh);
        this.items.splice(i, 1);
      }
    }
    for (const c of this.collectibles) {
      if (c.found) continue;
      c.mesh.rotation.y = this.t * 1.5;
      c.mesh.rotation.x = 0.4;
      c.mesh.position.y = 1.3 + Math.sin(this.t * 2 + c.id) * 0.2;
      const dx = c.x - p.x, dz = c.z - p.z;
      if (p.alive && dx * dx + dz * dz < (p.inVehicle ? 3.2 : 2.2) ** 2) this.collectPackage(c);
    }
  }

  collectPackage(c) {
    const g = this.game;
    c.found = true;
    c.mesh.visible = false;
    c.beam.remove();
    c.beam.removed = true;
    const n = this.collectibles.filter((x) => x.found).length;
    g.economy.add(250, 'package');
    g.audio.pickup();
    g.hud?.toast(`Hidden package found! ${n}/${this.collectibles.length}  +$250`, 'good', 2600);
    if (n === this.collectibles.length) {
      g.economy.add(5000, 'exploration');
      g.hud?.banner('EXPLORER', 'All hidden packages found  +$5,000', 'good');
      g.audio.missionComplete();
    }
    g.saveGame(true);
  }

  clearDrops() {
    for (const it of this.items) this.group.remove(it.mesh);
    this.items = [];
  }
}
