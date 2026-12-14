import * as THREE from 'three';
import { settings } from '../Settings.js';
import { Rasterizer } from './Rasterizer.js';
import { fillSky, drawWeather } from './Sky.js';

/**
 * Emergency software path for computers with WebGL 2 disabled. Read the same
 * Three scene, animated meshes, camera, fog and textures as the GPU pipeline.
 * Skip shader-only effects and limit fill rate independently of display DPI.
 */
export class CanvasPipeline {
  constructor(game) {
    this.game = game;
    this.ctx = game.canvas.getContext('2d', { alpha: false });
    this.raster = new Rasterizer();
    this.textures = new WeakMap();
    this.matrix = new THREE.Matrix4();
    this.instance = new THREE.Matrix4();
    this.frustum = new THREE.Frustum();
    this.sphere = new THREE.Sphere();
    this.point = new THREE.Vector3();
    this.light = new THREE.Vector3();
    this.view = new THREE.Matrix4();
    this.vertices = [];
    this.blended = [];
    this.style = {};
    this.visit = mesh => {
      if (!mesh.isMesh || !mesh.material.visible || mesh.material.isShaderMaterial || !mesh.material.color) return;
      if (mesh.material.transparent && !mesh.material.depthWrite) this.blended.push(mesh);
      else this.drawMesh(mesh);
    };
  }

  apply() { this.resize(); }

  resize() {
    const scale = Math.min(1, Math.sqrt(360000 / (innerWidth * innerHeight)))
      * settings.get('resScale') * Math.sqrt(this.game.dynRes);
    const w = Math.max(1, Math.round(innerWidth * scale)), h = Math.max(1, Math.round(innerHeight * scale));
    if (this.image?.width === w && this.image.height === h) return;
    this.game.canvas.width = w;
    this.game.canvas.height = h;
    this.image = this.ctx.createImageData(w, h);
    this.raster.resize(this.image);
  }

  texture(map) {
    if (!map?.image?.getContext) return null;
    if (!this.textures.has(map)) {
      const c = map.image;
      const { width, height } = c;
      const { data } = c.getContext('2d').getImageData(0, 0, width, height);
      this.textures.set(map, { width, height, data });
    }
    return this.textures.get(map);
  }

  render() {
    const { scene, camera, env } = this.game;
    scene.updateMatrixWorld();
    this.image.data.fill(0);
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.light.copy(env.lightDir).transformDirection(camera.matrixWorldInverse);
    const fog = scene.fog, color = fog.color.clone().convertLinearToSRGB().multiplyScalar(255);
    this.raster.begin(camera, { start: fog.near, inverseRange: 1 / (fog.far - fog.near), r: color.r, g: color.g, b: color.b });
    this.blended.length = 0;
    scene.traverseVisible(this.visit);
    fillSky(this.raster, camera, env);
    for (const mesh of this.blended) this.drawMesh(mesh);
    this.ctx.putImageData(this.image, 0, 0);
    drawWeather(this.ctx, this.raster, this.game);
  }

  drawMesh(mesh) {
    const geo = mesh.geometry;
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    const count = mesh.isInstancedMesh ? mesh.count : 1;
    for (let i = 0; i < count; i++) {
      if (mesh.isInstancedMesh) {
        mesh.getMatrixAt(i, this.instance);
        this.matrix.multiplyMatrices(mesh.matrixWorld, this.instance);
      } else this.matrix.copy(mesh.matrixWorld);
      const sphere = this.sphere.copy(geo.boundingSphere).applyMatrix4(this.matrix);
      if (sphere.radius < 1e-5 || !this.frustum.intersectsSphere(sphere)) continue;
      const d = sphere.center.distanceTo(this.game.camera.position) - sphere.radius;
      if (d > this.game.scene.fog.far || (mesh.isInstancedMesh && d > 100)
        || (mesh.isSkinnedMesh && d > 58) || (mesh.name === 'dec' && d > 42)) continue;
      this.drawGeometry(mesh, i, d);
    }
  }

  drawGeometry(mesh, instance, distance) {
    const { camera, env, assets } = this.game;
    const m = mesh.material, geo = mesh.geometry, attrs = geo.attributes;
    const pos = attrs.position.array, uv = attrs.uv?.array, colors = m.vertexColors && attrs.color?.array;
    const view = this.view.multiplyMatrices(camera.matrixWorldInverse, this.matrix).elements;
    const vertices = this.vertices;
    const n = attrs.position.count;
    while (vertices.length < n) vertices.push({ x: 0, y: 0, z: 0, u: 0, v: 0, clip: 0 });
    const clipX = 1 / camera.projectionMatrix.elements[0], clipY = 1 / camera.projectionMatrix.elements[5];
    for (let i = 0, k = 0; i < n; i++, k += 3) {
      let x = pos[k], y = pos[k + 1], z = pos[k + 2];
      if (mesh.isSkinnedMesh) {
        mesh.applyBoneTransform(i, this.point.set(x, y, z));
        x = this.point.x; y = this.point.y; z = this.point.z;
      }
      const v = vertices[i];
      v.x = view[0] * x + view[4] * y + view[8] * z + view[12];
      v.y = view[1] * x + view[5] * y + view[9] * z + view[13];
      v.z = -(view[2] * x + view[6] * y + view[10] * z + view[14]);
      v.clip = (v.x < -v.z * clipX ? 1 : 0) | (v.x > v.z * clipX ? 2 : 0)
        | (v.y < -v.z * clipY ? 4 : 0) | (v.y > v.z * clipY ? 8 : 0) | (v.z < camera.near ? 16 : 0);
      v.u = uv ? uv[i * 2] : 0;
      v.v = uv ? uv[i * 2 + 1] : 0;
    }

    const s = this.style;
    s.tex = this.texture(m.map);
    s.emit = this.texture(m.emissiveMap);
    s.light = m.emissiveIntensity || 0;
    s.cutout = m.alphaTest * 255;
    s.add = m.blending === THREE.AdditiveBlending;
    s.write = m.depthWrite;
    s.double = m.side === THREE.DoubleSide;
    s.alpha = m.opacity;
    if (m === assets.mat.carGlass) s.alpha = 0.94;
    const ic = mesh.instanceColor?.array, ci = instance * 3;
    const r = m.color.r * (ic ? ic[ci] : 1), g = m.color.g * (ic ? ic[ci + 1] : 1), b = m.color.b * (ic ? ic[ci + 2] : 1);
    const index = geo.index?.array, count = index ? index.length : n;
    const sun = this.light, gold = env.goldF;
    const base = 0.64 + 0.12 * env.dayF - 0.36 * env.nightF - 0.09 * env.overcastF + env.lightningF;
    // Only nearby characters need smooth shading. Their unused UV channel
    // carries light through the same perspective correction as textured geometry.
    s.smooth = !!mesh.isSkinnedMesh && !!index && !s.tex && distance < 9;
    if (s.smooth) this.lightCharacter(n, index, count, base, colors);
    const road = m === assets.mat.road, glass = m === assets.mat.carGlass;
    const sky = this.raster.fog;
    for (let i = 0; i < count; i += 3) {
      const id = index ? index[i] : i;
      const a = vertices[id], v = vertices[index ? index[i + 1] : i + 1], c = vertices[index ? index[i + 2] : i + 2];
      if (a.clip & v.clip & c.clip) continue;
      const ax = v.x - a.x, ay = v.y - a.y, az = a.z - v.z;
      const bx = c.x - a.x, by = c.y - a.y, bz = a.z - c.z;
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const facing = nz * a.z - nx * a.x - ny * a.y;
      if (facing <= 0 && !s.double) continue;
      const inverse = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
      const diffuse = Math.max(0, (sun.x * nx + sun.y * ny + sun.z * nz) * inverse);
      const direct = m.isMeshBasicMaterial || s.smooth ? 0 : diffuse * env.lightIntensity * 0.17;
      const ambient = m.isMeshBasicMaterial || s.smooth ? 1 : base + (ny * inverse) * 0.10;
      const k = id * 3;
      s.r = 255 * Math.sqrt(r * (colors ? colors[k] : 1)) * (ambient * (1 - 0.12 * env.nightF) + direct);
      s.g = 255 * Math.sqrt(g * (colors ? colors[k + 1] : 1)) * (ambient + direct * (1 - gold * 0.28));
      s.b = 255 * Math.sqrt(b * (colors ? colors[k + 2] : 1)) * (ambient * (1 + 0.14 * env.nightF) + direct * (1 - gold * 0.54));
      if (glass || m.userData.carPaint) {
        const toward = Math.min(1, Math.abs(facing) * inverse / Math.max(0.01, Math.hypot(a.x, a.y, a.z)));
        const up = Math.max(0, ny * inverse);
        const rim = (1 - toward) ** 3;
        const spec = (Math.max(0, diffuse * 0.57 + toward * 0.43) ** 18) * env.dayF;
        const glint = (glass ? 0.1 + up * 0.50 : 0.015 + up ** 3 * 0.15) + rim * 0.22 + spec * 0.40;
        s.r = (s.r * (glass ? 0.66 : 1.24)) + sky.r * glint;
        s.g = (s.g * (glass ? 0.78 : 1.10)) + sky.g * glint;
        s.b = s.b + sky.b * glint;
      } else if (road || m === assets.mat.water) {
        const reflect = road ? 0.24 * env.wetF : 0.30;
        if (m === assets.mat.water) { s.r *= 0.06; s.g *= 0.38; s.b *= 0.52; }
        s.r += (sky.r - s.r) * reflect;
        s.g += (sky.g - s.g) * reflect;
        s.b += (sky.b - s.b) * reflect;
      }
      this.raster.draw(a, v, c, s);
    }
  }

  // Accumulate area-weighted normals after skinning, in camera space.
  lightCharacter(n, index, count, base, colors) {
    const points = this.vertices, sun = this.light;
    const portrait = this.game.state === 'menu';
    const power = this.game.env.lightIntensity * 0.16;
    for (let i = 0; i < n; i++) points[i].nx = points[i].ny = points[i].nz = 0;
    for (let i = 0; i < count; i += 3) {
      const a = points[index[i]], b = points[index[i + 1]], c = points[index[i + 2]];
      const bx = b.x - a.x, by = b.y - a.y, bz = a.z - b.z;
      const cx = c.x - a.x, cy = c.y - a.y, cz = a.z - c.z;
      const x = by * cz - bz * cy, y = bz * cx - bx * cz, z = bx * cy - by * cx;
      a.nx += x; a.ny += y; a.nz += z;
      b.nx += x; b.ny += y; b.nz += z;
      c.nx += x; c.ny += y; c.nz += z;
    }
    for (let i = 0; i < n; i++) {
      const p = points[i];
      const inv = 1 / (Math.sqrt(p.nx ** 2 + p.ny ** 2 + p.nz ** 2) || 1);
      const x = p.nx * inv, y = p.ny * inv, z = p.nz * inv;
      const diffuse = Math.max(0, x * sun.x + y * sun.y + z * sun.z);
      const fill = portrait ? 0.38 * Math.max(0, z + y * 0.57 - x * 0.55) + 0.05 : 0;
      // Each cross section has one base hue and a varying occlusion tint.
      const k = i * 3;
      p.v = colors ? Math.sqrt(Math.max(0.0001, colors[k], colors[k + 1], colors[k + 2])) : 1;
      p.u = p.v * Math.max(0.05, base + y * 0.14 + diffuse * power + fill);
    }
  }
}
