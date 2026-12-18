import * as THREE from 'three';
import { lerp, smoothstep } from '../../utils/math.js';

function rgb(c) {
  const s = c.clone().convertLinearToSRGB().multiplyScalar(255);
  return [s.r, s.g, s.b];
}

// Render only sky pixels left empty by the depth pass. Camera basis vectors
// keep the horizon stable even during pitch, reverse view and body roll.
export function fillSky(raster, camera, env) {
  const { pixels, width, height, focal } = raster;
  const m = camera.matrixWorld.elements;
  const u = env.skyMat.uniforms, drift = u.uDrift.value;
  const [r, g, b] = rgb(u.uHor.value);
  const [mr, mg, mb] = rgb(u.uMid.value);
  const [zr, zg, zb] = rgb(u.uZen.value);
  const field = env.cloudField.image, mask = field.width - 1;
  const sun = env.sunDir, gold = env.goldF;
  const cloudEdge = 0.51 - env.overcastF * 0.24;
  const flash = env.lightningF * 145;
  const sunGain = u.uGlow.value;
  const night = env.nightF * (1 - env.overcastF);
  for (let j = 0; j < height; j++) {
    const v = (height * 0.5 - j) / focal;
    for (let i = 0, p = j * width * 4; i < width; i++, p += 4) {
      if (pixels[p + 3]) continue;
      const x = (i - width * 0.5) / focal;
      const norm = 1 / Math.sqrt(1 + x * x + v * v);
      const dx = (m[0] * x + m[4] * v - m[8]) * norm;
      const h = (m[1] * x + m[5] * v - m[9]) * norm;
      const dz = (m[2] * x + m[6] * v - m[10]) * norm;
      const s = dx * sun.x + h * sun.y + dz * sun.z;
      const t = smoothstep(0, 0.34, h), top = smoothstep(0.20, 0.74, h);
      let red = lerp(lerp(r, mr, t), zr, top);
      let green = lerp(lerp(g, mg, t), zg, top);
      let blue = lerp(lerp(b, mb, t), zb, top);
      if (h > 0) {
        const scale = 0.19 / (h + 0.09);
        const a = (dx * scale + drift) * field.width;
        const c = (dz * scale + drift * 0.28) * field.height;
        const d = field.data[(Math.floor(a) & mask) + (Math.floor(c) & mask) * field.width] / 255;
        const cloud = smoothstep(cloudEdge, cloudEdge + 0.17, d) * smoothstep(0, 0.15, h);
        const amount = (1 - night * 0.92) * cloud;
        const light = 1.3 - d * 0.48;
        red += ((r * 0.65 + mr * 0.35) * light + 32 - red) * amount;
        green += ((g * 0.65 + mg * 0.35) * light + 17 - green) * amount;
        blue += ((b * 0.65 + mb * 0.35) * light + 9 - blue) * amount;
        if (s > 0.42 && sunGain > 0) {
          const disk = smoothstep(0.99945, 0.9996, s);
          const halo = sunGain * (1 - cloud * 0.8) * (s ** 8 * 65 + s ** 95 * 82 + s ** 1100 * 90);
          red += halo + 230 * disk;
          green += halo * (0.85 - gold * 0.32) + 194 * disk;
          blue += halo * (0.7 - gold * 0.58) + 148 * disk;
        }
        const moonlight = night * ((s < -0.9997 ? 210 : 0) + Math.max(0, -s) ** 120 * 42);
        red += moonlight * 0.82;
        green += moonlight * 0.92;
        blue += moonlight;
      }
      pixels[p] = red + flash;
      pixels[p + 1] = green + flash;
      pixels[p + 2] = blue + flash;
      pixels[p + 3] = 255;
    }
  }
}

const point = new THREE.Vector3();

export function drawWeather(ctx, raster, game) {
  const { width, height, depth } = raster;
  const { camera, fx, env, time } = game;
  if (env.stars.visible && env.starMat.opacity > 0.02) {
    const stars = env.stars.geometry.attributes.position;
    ctx.fillStyle = 'rgba(222,235,255,' + env.starMat.opacity * 0.78 + ')';
    for (let i = 0; i < stars.count; i++) {
      point.fromBufferAttribute(stars, i).add(env.stars.position).project(camera);
      if (Math.abs(point.x) >= 1 || Math.abs(point.y) >= 1 || Math.abs(point.z) >= 1) continue;
      const x = (1 + point.x) * width / 2 | 0, y = (1 - point.y) * height / 2 | 0;
      if (!depth[y * width + x]) ctx.fillRect(x, y, 1, 1);
    }
  }
  if (env.rain.visible) {
    ctx.strokeStyle = 'rgba(207,227,250,' + (env.rainF * 0.42) + ')';
    ctx.beginPath();
    for (let i = 0; i < 280 * env.rainF; i++) {
      const x = (i * 149.71 + time * 164) % width;
      const y = (i * 97.132 + time * (600 + i)) % height;
      ctx.moveTo(x, y);
      ctx.lineTo(x + 2, y + 8 + i % 7);
    }
    ctx.stroke();
  }
  for (let i = 0; i < fx.max; i++) {
    if (fx.life[i] <= 0) continue;
    point.fromArray(fx.pos, i * 3).project(camera);
    if (Math.abs(point.x) >= 1 || Math.abs(point.y) >= 1 || Math.abs(point.z) >= 1) continue;
    const x = (1 + point.x) * width / 2 | 0, y = (1 - point.y) * height / 2 | 0;
    const iz = (camera.projectionMatrix.elements[10] + point.z) / camera.projectionMatrix.elements[14];
    if (iz < depth[y * width + x]) continue;
    const k = i * 4;
    ctx.fillStyle = 'rgba(' + Math.round(Math.sqrt(fx.col[k]) * 255) + ',' +
      Math.round(Math.sqrt(fx.col[k + 1]) * 255) + ',' + Math.round(Math.sqrt(fx.col[k + 2]) * 255) +
      ',' + fx.col[k + 3] * 0.58 + ')';
    ctx.beginPath();
    ctx.arc(x, y, Math.max(1, fx.size[i] * height * iz * 0.3), 0, Math.PI * 2);
    ctx.fill();
  }
}
