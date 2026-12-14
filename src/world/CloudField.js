import * as THREE from 'three';
import { makeRng, lerp, smoothstep } from '../utils/math.js';

/** Tileable, seeded fractal density. One byte per texel, shared with the CPU sky. */
export function cloudField(size = 512) {
  const rng = makeRng(81729);
  const values = new Float32Array(size * size);
  let sum = 0;
  for (let n = 4, weight = 1; n <= size; n *= 2, weight *= 0.6) {
    const grid = Float32Array.from({ length: n * n }, () => rng());
    sum += weight;
    for (let y = 0; y < size; y++) {
      const v = y * n / size, j = Math.floor(v);
      const sy = smoothstep(0, 1, v - j);
      const row = j * n, next = ((j + 1) % n) * n;
      for (let x = 0; x < size; x++) {
        const u = x * n / size, i = Math.floor(u), k = (i + 1) % n;
        const sx = smoothstep(0, 1, u - i);
        const a = lerp(grid[row + i], grid[row + k], sx);
        const b = lerp(grid[next + i], grid[next + k], sx);
        values[y * size + x] += weight * lerp(a, b, sy);
      }
    }
  }
  const data = Uint8Array.from(values, v => Math.round(v * 255 / sum));
  const texture = new THREE.DataTexture(data, size, size, THREE.RedFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
