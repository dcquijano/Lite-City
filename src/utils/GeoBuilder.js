import * as THREE from 'three';

const _c = new THREE.Color();
export const WALL_UV = [0.015, 0.5]; // plain-wall texel in the facade atlas
export const TILE_W = 16; // world metres per facade tile (4 bays x 4.0m)
export const TILE_H = 6.4; // world metres per facade tile (2 floors x 3.2m)

/**
 * Tiny geometry builder producing merged, vertex-coloured, flat-shaded
 * BufferGeometry. Used for buildings, props and vehicle bodies so that
 * everything is only a handful of draw calls.
 */
export class GeoBuilder {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.col = [];
    this.uv = [];
    this.idx = [];
  }

  get vertexCount() {
    return this.pos.length / 3;
  }

  /** Adds a quad given 4 corners (CCW seen from the front). */
  quad(p0, p1, p2, p3, color, uvs = null) {
    _c.set(color);
    const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
    const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    let l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const base = this.pos.length / 3;
    const pts = [p0, p1, p2, p3];
    for (let i = 0; i < 4; i++) {
      this.pos.push(pts[i][0], pts[i][1], pts[i][2]);
      this.nor.push(nx, ny, nz);
      this.col.push(_c.r, _c.g, _c.b);
      if (uvs) this.uv.push(uvs[i * 2], uvs[i * 2 + 1]);
      else this.uv.push(WALL_UV[0], WALL_UV[1]);
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    return this;
  }

  /** Quad mapped to a rectangular UV sub-region [u0,v0]..[u1,v1]. */
  quadUV(p0, p1, p2, p3, u0, v0, u1, v1, color = 0xffffff) {
    return this.quad(p0, p1, p2, p3, color, [u0, v0, u1, v0, u1, v1, u0, v1]);
  }

  tri(p0, p1, p2, color) {
    _c.set(color);
    const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
    const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const base = this.pos.length / 3;
    for (const p of [p0, p1, p2]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(nx, ny, nz);
      this.col.push(_c.r, _c.g, _c.b);
      this.uv.push(WALL_UV[0], WALL_UV[1]);
    }
    this.idx.push(base, base + 1, base + 2);
    return this;
  }

  /**
   * Axis-aligned box standing on y0, centred at (cx,cz).
   * opt: facade (window UVs on walls), uo (u offset), top (roof colour),
   * noTop, noBottom, noSides.
   */
  box(cx, y0, cz, w, h, d, color, opt = {}) {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, y1 = y0 + h;
    const uo = opt.uo || 0;
    const fu = (a) => (a + uo) / TILE_W;
    const fv = (y) => y / TILE_H;
    const facade = !!opt.facade;
    if (!opt.noSides) {
      // +z
      this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color,
        facade ? [fu(x0), fv(y0), fu(x1), fv(y0), fu(x1), fv(y1), fu(x0), fv(y1)] : null);
      // -z
      this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color,
        facade ? [fu(x1), fv(y0), fu(x0), fv(y0), fu(x0), fv(y1), fu(x1), fv(y1)] : null);
      // +x
      this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color,
        facade ? [fu(z1), fv(y0), fu(z0), fv(y0), fu(z0), fv(y1), fu(z1), fv(y1)] : null);
      // -x
      this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color,
        facade ? [fu(z0), fv(y0), fu(z1), fv(y0), fu(z1), fv(y1), fu(z0), fv(y1)] : null);
    }
    if (!opt.noTop) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], opt.top ?? color);
    if (opt.bottom) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color);
    return this;
  }

  /** Box rotated around Y by `yaw` about its own centre. */
  boxR(cx, y0, cz, w, h, d, yaw, color, opt = {}) {
    const start = this.pos.length / 3;
    this.box(cx, y0, cz, w, h, d, color, opt);
    const s = Math.sin(yaw), c = Math.cos(yaw);
    for (let i = start; i < this.pos.length / 3; i++) {
      const px = this.pos[i * 3] - cx, pz = this.pos[i * 3 + 2] - cz;
      this.pos[i * 3] = cx + px * c + pz * s;
      this.pos[i * 3 + 2] = cz - px * s + pz * c;
      const nx = this.nor[i * 3], nz = this.nor[i * 3 + 2];
      this.nor[i * 3] = nx * c + nz * s;
      this.nor[i * 3 + 2] = -nx * s + nz * c;
    }
    return this;
  }

  /** Horizontal ground-aligned rectangle with world-scale UVs. */
  flat(x0, z0, x1, z1, y, color, uvScale = 1 / 8) {
    this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], color,
      [x0 * uvScale, z1 * uvScale, x1 * uvScale, z1 * uvScale, x1 * uvScale, z0 * uvScale, x0 * uvScale, z0 * uvScale]);
    return this;
  }

  /** Gable roof prism over a footprint. ridge runs along X when alongX. */
  gable(cx, y0, cz, w, d, h, color, alongX = true, overhang = 0.4) {
    const x0 = cx - w / 2 - overhang, x1 = cx + w / 2 + overhang;
    const z0 = cz - d / 2 - overhang, z1 = cz + d / 2 + overhang;
    const y1 = y0 + h;
    if (alongX) {
      const zm = cz;
      this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, zm], [x0, y1, zm], color);
      this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, zm], [x1, y1, zm], color);
      this.tri([x0, y0, z0], [x0, y0, z1], [x0, y1, zm], color);
      this.tri([x1, y0, z1], [x1, y0, z0], [x1, y1, zm], color);
    } else {
      const xm = cx;
      this.quad([x1, y0, z1], [x1, y0, z0], [xm, y1, z0], [xm, y1, z1], color);
      this.quad([x0, y0, z0], [x0, y0, z1], [xm, y1, z1], [xm, y1, z0], color);
      this.tri([x0, y0, z1], [x1, y0, z1], [xm, y1, z1], color);
      this.tri([x1, y0, z0], [x0, y0, z0], [xm, y1, z0], color);
    }
    return this;
  }

  /** Vertical cylinder/cone (rTop may be 0 for a cone). */
  cyl(cx, y0, cz, rBottom, rTop, h, seg, color, cap = true) {
    const y1 = y0 + h;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const b0 = [cx + c0 * rBottom, y0, cz + s0 * rBottom];
      const b1 = [cx + c1 * rBottom, y0, cz + s1 * rBottom];
      const t0 = [cx + c0 * rTop, y1, cz + s0 * rTop];
      const t1 = [cx + c1 * rTop, y1, cz + s1 * rTop];
      if (rTop > 0.0001) this.quad(b1, b0, t0, t1, color);
      else this.tri(b1, b0, [cx, y1, cz], color);
      if (cap && rTop > 0.0001) this.tri([cx, y1, cz], t1, t0, color);
    }
    return this;
  }

  /** Axis-aligned wheel-like cylinder lying along X (for wheels). */
  cylX(cx, cy, cz, r, len, seg, color) {
    const x0 = cx - len / 2, x1 = cx + len / 2;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const y0 = cy + Math.cos(a0) * r, z0 = cz + Math.sin(a0) * r;
      const y1 = cy + Math.cos(a1) * r, z1 = cz + Math.sin(a1) * r;
      this.quad([x0, y0, z0], [x0, y1, z1], [x1, y1, z1], [x1, y0, z0], color);
      this.tri([x1, cy, cz], [x1, y0, z0], [x1, y1, z1], color);
      this.tri([x0, cy, cz], [x0, y1, z1], [x0, y0, z0], color);
    }
    return this;
  }

  /**
   * Tapered "car body" prism: bottom rect (wb x db) at y0 centred at
   * (cx, cz), top rect (wt x dt) at y0+h with a forward offset (zoff).
   */
  taper(cx, y0, cz, wb, db, wt, dt, h, color, zoff = 0, opt = {}) {
    const y1 = y0 + h;
    const b = [
      [cx - wb / 2, y0, cz - db / 2], [cx + wb / 2, y0, cz - db / 2],
      [cx + wb / 2, y0, cz + db / 2], [cx - wb / 2, y0, cz + db / 2],
    ];
    const t = [
      [cx - wt / 2, y1, cz + zoff - dt / 2], [cx + wt / 2, y1, cz + zoff - dt / 2],
      [cx + wt / 2, y1, cz + zoff + dt / 2], [cx - wt / 2, y1, cz + zoff + dt / 2],
    ];
    // sides (outward normals)
    this.quad(b[3], b[2], t[2], t[3], opt.front ?? color); // +z
    this.quad(b[1], b[0], t[0], t[1], opt.back ?? color); // -z
    this.quad(b[2], b[1], t[1], t[2], color); // +x
    this.quad(b[0], b[3], t[3], t[0], color); // -x
    this.quad(t[3], t[2], t[1], t[0], opt.top ?? color); // top
    return this;
  }

  /** Append another builder translated by (x, y, z). */
  append(other, x = 0, y = 0, z = 0) {
    const base = this.pos.length / 3;
    for (let i = 0; i < other.pos.length; i += 3) {
      this.pos.push(other.pos[i] + x, other.pos[i + 1] + y, other.pos[i + 2] + z);
    }
    for (const n of other.nor) this.nor.push(n);
    for (const c of other.col) this.col.push(c);
    for (const u of other.uv) this.uv.push(u);
    for (const i of other.idx) this.idx.push(i + base);
    return this;
  }

  build(computeBounds = true) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.vertexCount > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    if (computeBounds) {
      g.computeBoundingSphere();
      g.computeBoundingBox();
    }
    return g;
  }
}
