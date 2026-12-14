// A depth buffer in reciprocal metres. UV / depth is affine in screen space,
// so long roads and close facades do not bend as the camera turns.
export class Rasterizer {
  constructor() {
    this.clipped = Array.from({ length: 4 }, () => ({}));
  }

  resize(image) {
    this.width = image.width;
    this.height = image.height;
    this.pixels = image.data;
    this.depth = new Float32Array(this.width * this.height);
  }

  begin(camera, fog) {
    this.near = camera.near;
    this.focal = this.height * 0.5 * camera.projectionMatrix.elements[5];
    this.fog = fog;
    this.depth.fill(0);
  }

  // Sutherland–Hodgman against the near plane. Screen clipping happens in
  // the raster bounds. Most triangles use the fast, entirely visible path.
  draw(a, b, c, style) {
    if (a.z >= this.near && b.z >= this.near && c.z >= this.near) {
      this.triangle(a, b, c, style);
      return;
    }
    if (a.z < this.near && b.z < this.near && c.z < this.near) return;
    let count = 0;
    const p = this.clipped;
    let prev = c;
    for (let i = 0; i < 3; i++) {
      const v = i === 0 ? a : i === 1 ? b : c;
      if ((v.z < this.near) !== (prev.z < this.near)) {
        const t = (this.near - prev.z) / (v.z - prev.z);
        const o = p[count++];
        o.x = prev.x + t * (v.x - prev.x);
        o.y = prev.y + t * (v.y - prev.y);
        o.z = this.near;
        o.u = prev.u + t * (v.u - prev.u);
        o.v = prev.v + t * (v.v - prev.v);
      }
      if (v.z >= this.near) {
        const o = p[count++];
        o.x = v.x; o.y = v.y; o.z = v.z; o.u = v.u; o.v = v.v;
      }
      prev = v;
    }
    this.triangle(p[0], p[1], p[2], style);
    if (count === 4) this.triangle(p[0], p[2], p[3], style);
  }

  triangle(a, b, c, s) {
    const w = this.width, h = this.height, f = this.focal;
    const za = 1 / a.z, zb = 1 / b.z, zc = 1 / c.z;
    const x = w * 0.5 + f * a.x * za, y = h * 0.5 - f * a.y * za;
    const bx = w * 0.5 + f * b.x * zb, by = h * 0.5 - f * b.y * zb;
    const cx = w * 0.5 + f * c.x * zc, cy = h * 0.5 - f * c.y * zc;
    const area = (bx - x) * (cy - y) - (by - y) * (cx - x);
    if (s.double ? Math.abs(area) < 0.16 : area > -0.16) return;
    const left = Math.max(0, Math.ceil(Math.min(x, bx, cx) - 0.5));
    const right = Math.min(w - 1, Math.floor(Math.max(x, bx, cx) - 0.5));
    const top = Math.max(0, Math.ceil(Math.min(y, by, cy) - 0.5));
    const bottom = Math.min(h - 1, Math.floor(Math.max(y, by, cy) - 0.5));
    if (right < left || top > bottom) return;
    const dbx = (cy - y) / area, dby = (x - cx) / area;
    const dcx = (y - by) / area, dcy = (bx - x) / area;
    const zbuf = this.depth, out = this.pixels, fog = this.fog;
    const tex = s.tex, data = tex?.data, emit = s.emit?.data;
    const tw = tex?.width, th = tex?.height;
    const ua = a.u * za, va = a.v * za;
    const ub = b.u * zb - ua, vb = b.v * zb - va;
    const uc = c.u * zc - ua, vc = c.v * zc - va;
    // Roads clipped against the near plane can span the entire screen yet
    // cover only a handful of pixels on each row. Intersect the barycentric
    // half-planes once per scanline instead of testing a huge empty box.
    const normalizer = s.smooth && !s.coat ? 1 / a.v : 1;
    const spans = right - left > 32;
    const dax = -dbx - dcx;
    for (let j = top; j <= bottom; j++) {
      const dy = j + 0.5 - y;
      let tb = dbx * (left + 0.5 - x) + dby * dy;
      let tc = dcx * (left + 0.5 - x) + dcy * dy;
      let start = left, end = right;
      if (spans) {
        const ta = 1 - tb - tc;
        let lo = 0, hi = right - left;
        if (dax > 0) lo = Math.max(lo, (-1e-6 - ta) / dax);
        else if (dax < 0) hi = Math.min(hi, (-1e-6 - ta) / dax);
        else if (ta < -1e-6) continue;
        if (dbx > 0) lo = Math.max(lo, (-1e-6 - tb) / dbx);
        else if (dbx < 0) hi = Math.min(hi, (-1e-6 - tb) / dbx);
        else if (tb < -1e-6) continue;
        if (dcx > 0) lo = Math.max(lo, (-1e-6 - tc) / dcx);
        else if (dcx < 0) hi = Math.min(hi, (-1e-6 - tc) / dcx);
        else if (tc < -1e-6) continue;
        if (lo > hi) continue;
        start += Math.ceil(lo);
        end = left + Math.floor(hi);
        tb += dbx * (start - left);
        tc += dcx * (start - left);
      }
      for (let i = start, k = j * w + start; i <= end; i++, k++, tb += dbx, tc += dcx) {
        if (!spans && (tb < -1e-6 || tc < -1e-6 || tb + tc > 1.000001)) continue;
        const iz = za + tb * (zb - za) + tc * (zc - za);
        if (iz < zbuf[k]) continue;
        const z = 1 / iz;
        let r = s.r, g = s.g, b = s.b, opacity = s.alpha;
        if (s.smooth) {
          const light = (ua + tb * ub + tc * uc) * z * normalizer;
          r *= light; g *= light; b *= light;
          if (s.coat) {
            const shine=(va+tb*vb+tc*vc)*z;
            r+=fog.r*shine; g+=fog.g*shine; b+=fog.b*shine;
          }
        }
        if (tex) {
          let u = (ua + tb * ub + tc * uc) * z;
          let v = (va + tb * vb + tc * vc) * z;
          u -= Math.floor(u);
          v -= Math.floor(v);
          const p = 4 * ((u * tw | 0) + (th - 1 - (v * th | 0)) * tw);
          if (data[p + 3] <= s.cutout) continue;
          if (!s.cutout) opacity *= data[p + 3] / 255;
          r *= data[p] / 255;
          g *= data[p + 1] / 255;
          b *= data[p + 2] / 255;
          if (emit) {
            r += emit[p] * s.light;
            g += emit[p + 1] * s.light;
            b += emit[p + 2] * s.light;
          }
        }
        const haze = Math.min(1, Math.max(0, (z - fog.start) * fog.inverseRange));
        const t = haze * haze * (3 - 2 * haze);
        const dst = k * 4;
        if (s.add) opacity *= 1 - t;
        else {
          r += (fog.r - r) * t;
          g += (fog.g - g) * t;
          b += (fog.b - b) * t;
        }
        if (opacity === 1 && !s.add) {
          out[dst] = r; out[dst + 1] = g; out[dst + 2] = b;
        } else {
          const keep = s.add ? 1 : 1 - opacity;
          out[dst] = r * opacity + keep * out[dst];
          out[dst + 1] = g * opacity + keep * out[dst + 1];
          out[dst + 2] = b * opacity + keep * out[dst + 2];
        }
        out[dst + 3] = 255;
        if (s.write) zbuf[k] = iz;
      }
    }
  }
}
