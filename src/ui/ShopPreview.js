import * as THREE from 'three';
import { CharacterModel, gunGeometry } from '../player/CharacterModel.js';
import { acquireModel, releaseModel, VEHICLE_TYPES, wheelGeometry } from '../vehicles/VehicleTypes.js';
import { createSedanInstance, isSedanTemplateReady, loadSedanTemplate } from '../vehicles/SedanModel.js';
import { RIM_COLORS, spoilerGeometry } from '../vehicles/Customization.js';
import { GeoBuilder } from '../utils/GeoBuilder.js';

export class ShopPreview {
  constructor(canvas) {
    this.canvas = canvas;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.05, 24);
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const key = new THREE.DirectionalLight(0xffe4b9, 2.4);
    key.position.set(-3, 5, 4);
    const rim = new THREE.DirectionalLight(0x97bcff, 2);
    rim.position.set(1, 2, -4);
    this.scene.add(key, rim, new THREE.HemisphereLight(0xc7deff, 0x594635, 1.4));
    this.vertex = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 });
    this.glass = new THREE.MeshStandardMaterial({ color: 0x304759, metalness: 0.25, roughness: 0.21 });
    this.pivot = new THREE.Group();
    this.scene.add(this.pivot);
    this.bounds = new THREE.Box3();
    this.center = new THREE.Vector3();
    this.size = new THREE.Vector3();
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)');
    this.angle = 0.65;
    this.last = 0;
    this.dirty = true;
    this.key = null;
    this.extraGeos = [];
    this.extraMats = [];
    canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      this.drag = event.clientX;
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', (event) => {
      if (this.drag == null) return;
      this.angle += (event.clientX - this.drag) * 0.014;
      this.drag = event.clientX;
      this.dirty = true;
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(type, () => { this.drag = null; });
    }
  }

  clear() {
    this.pivot.clear();
    if (this.vehicle) releaseModel(this.vehicle);
    if (this.sedanGlb) { this.sedanGlb.dispose(); this.sedanGlb = null; }
    this.character?.dispose();
    this.itemGeometry?.dispose();
    for (const g of this.extraGeos) g.dispose();
    for (const m of this.extraMats) m.dispose();
    this.extraGeos.length = 0;
    this.extraMats.length = 0;
    this.vehicle = this.character = this.itemGeometry = this.key = null;
  }

  select(item, color) {
    const spec = item.preview ?? {};
    const key = JSON.stringify([item.id, spec, color]);
    if (key === this.key) return;
    this.clear();
    this.key = key;
    this.angle = 0.65;
    const model = new THREE.Group();
    if (spec.vehicle) {
      const type = VEHICLE_TYPES[spec.vehicle];
      const paint = color ?? spec.color ?? type.colors[0];
      if (spec.vehicle === 'sedan' && isSedanTemplateReady()) {
        this.sedanGlb = createSedanInstance(paint, null, true);
        if (this.sedanGlb) model.add(this.sedanGlb.root);
      } else {
        if (spec.vehicle === 'sedan') loadSedanTemplate();
        this.vehicle = acquireModel(spec.vehicle, paint);
        model.add(new THREE.Mesh(this.vehicle.body, this.vertex));
        if (this.vehicle.glass) model.add(new THREE.Mesh(this.vehicle.glass, this.glass));
      }
      const wheel = type.wheel;
      const geometry = wheelGeometry(spec.vehicle);
      const rimHex = spec.rims ? RIM_COLORS[spec.rims] : null;
      let rimGeo = null;
      let rimMat = null;
      if (rimHex != null && !type.tracked) {
        rimGeo = new THREE.CylinderGeometry(wheel.r * 0.56, wheel.r * 0.56, wheel.w + 0.03, 10);
        rimGeo.rotateZ(Math.PI / 2);
        rimMat = new THREE.MeshStandardMaterial({
          color: rimHex,
          metalness: spec.rims === 'dark' ? 0.35 : 0.85,
          roughness: spec.rims === 'dark' ? 0.65 : 0.22,
        });
        this.extraGeos.push(rimGeo);
        this.extraMats.push(rimMat);
      }
      for (const x of wheel.single ? [0] : [-wheel.x, wheel.x]) {
        for (const z of [wheel.zf, wheel.zr]) {
          const mesh = new THREE.Mesh(geometry, this.vertex);
          mesh.position.set(x, wheel.r, z);
          model.add(mesh);
          if (rimGeo && rimMat) {
            const cap = new THREE.Mesh(rimGeo, rimMat);
            cap.position.set(x, wheel.r, z);
            model.add(cap);
          }
        }
      }
      if (spec.spoiler && spec.spoiler !== 'none') {
        const sg = spoilerGeometry(type, spec.spoiler, paint);
        if (sg) {
          this.extraGeos.push(sg);
          model.add(new THREE.Mesh(sg, this.vertex));
        }
      }
    } else if (spec.outfit) {
      this.character = new CharacterModel({ mat: { vertex: this.vertex } }, spec.outfit);
      this.character.mixer.update(0);
      model.add(this.character.group);
    } else if (spec.weapon) {
      const mesh = new THREE.Mesh(gunGeometry(spec.weapon), this.vertex);
      mesh.rotation.z = Math.PI / 2;
      model.add(mesh);
    } else {
      this.itemGeometry = this.supplies(item.id).build();
      model.add(new THREE.Mesh(this.itemGeometry, this.vertex));
    }
    this.bounds.setFromObject(model).getCenter(this.center);
    this.bounds.getSize(this.size);
    model.position.copy(this.center).negate();
    this.pivot.add(model);
    this.radius = Math.max(this.size.length() / 2, 0.14);
    this.dirty = true;
  }

  supplies(id) {
    const b = new GeoBuilder();
    if (id.startsWith('a_')) {
      b.box(0, 0.12, 0, 0.65, 0.24, 0.37, 0x47533c);
      b.box(0, 0.26, 0, 0.67, 0.06, 0.38, 0x6b7754);
      for (let i = -2; i <= 2; i++) {
        b.cyl(i * 0.105, 0.34, 0.12, 0.028, 0.028, 0.15, 8, 0xcba45a);
        b.cyl(i * 0.105, 0.435, 0.12, 0.012, 0.028, 0.04, 8, 0xaa694c);
      }
    } else if (id === 'armor') {
      b.box(0, 0.34, 0, 0.56, 0.5, 0.24, 0x293747);
      b.box(0, 0.3, 0.125, 0.43, 0.3, 0.035, 0x43596d);
      for (const x of [-0.2, 0.2]) b.box(x, 0.64, 0, 0.12, 0.17, 0.24, 0x2a313c);
    } else if (id === 'burger') {
      b.cyl(0, 0.08, 0, 0.26, 0.22, 0.12, 18, 0xd59654);
      b.cyl(0, 0.17, 0, 0.27, 0.27, 0.07, 18, 0x72432e);
      b.cyl(0, 0.22, 0, 0.28, 0.27, 0.035, 18, 0x77a35b);
      b.cyl(0, 0.3, 0, 0.185, 0.26, 0.135, 18, 0xe1a963);
    } else if (id === 'energy' || id === 'adr') {
      const drink = id === 'energy';
      b.cyl(0, 0.24, 0, 0.14, 0.14, 0.44, 16, drink ? 0x4396a0 : 0xafb8ba);
      b.cyl(0, 0.475, 0, 0.13, 0.14, 0.036, 16, 0xc1c7ca);
      b.box(0, 0.24, 0.14, 0.12, 0.16, 0.015, drink ? 0xe3be63 : 0xd35b65);
    } else {
      b.box(0, 0.15, 0, 0.65, 0.3, 0.34, id === 'heal' ? 0xb7c6ca : 0x525f6a);
      b.box(0, 0.31, 0, 0.22, 0.05, 0.08, 0x232c36);
      if (id === 'heal') {
        b.box(0, 0.15, 0.176, 0.19, 0.045, 0.02, 0xb93d4d);
        b.box(0, 0.15, 0.176, 0.045, 0.19, 0.02, 0xb93d4d);
      }
    }
    return b;
  }

  update(now) {
    if (!this.key || (this.reduced.matches && !this.dirty) || now - this.last < 33) return;
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    if (w !== this.width || h !== this.height) {
      this.width = w;
      this.height = h;
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      const d = this.radius * 3.4 * Math.max(1, h / w);
      this.camera.position.set(0, d * 0.34, d);
      this.camera.lookAt(0, 0, 0);
    }
    if (this.dirty) {
      const d = this.radius * 3.4 * Math.max(1, h / w);
      this.camera.position.set(0, d * 0.34, d);
      this.camera.lookAt(0, 0, 0);
    }
    if (this.drag == null && !this.reduced.matches) this.angle += Math.min(now - this.last, 50) * 0.00048;
    this.pivot.rotation.y = this.angle;
    this.renderer.render(this.scene, this.camera);
    this.last = now;
    this.dirty = false;
  }
}
