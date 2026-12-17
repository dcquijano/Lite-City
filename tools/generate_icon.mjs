import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const BUILD_DIR = path.resolve('build');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeIcoBmp(size, rgba) {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8); // color + AND mask height
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  header.writeUInt32LE(0, 16);
  header.writeUInt32LE(size * size * 4, 20);

  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    const srcY = size - 1 - y;
    for (let x = 0; x < size; x++) {
      const s = (srcY * size + x) * 4;
      const d = (y * size + x) * 4;
      pixels[d] = rgba[s + 2];     // B
      pixels[d + 1] = rgba[s + 1]; // G
      pixels[d + 2] = rgba[s];     // R
      pixels[d + 3] = rgba[s + 3]; // A
    }
  }

  const maskRowBytes = Math.ceil(size / 32) * 4;
  const mask = Buffer.alloc(maskRowBytes * size);
  for (let y = 0; y < size; y++) {
    const srcY = size - 1 - y;
    for (let x = 0; x < size; x++) {
      const a = rgba[(srcY * size + x) * 4 + 3];
      if (a < 128) {
        mask[y * maskRowBytes + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
  }
  return Buffer.concat([header, pixels, mask]);
}

function encodeIco(frames) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // ICO
  header.writeUInt16LE(frames.length, 4);

  const dir = Buffer.alloc(frames.length * 16);
  let offset = 6 + dir.length;
  for (let i = 0; i < frames.length; i++) {
    const { size, data } = frames[i];
    const base = i * 16;
    dir[base] = size >= 256 ? 0 : size;
    dir[base + 1] = size >= 256 ? 0 : size;
    dir[base + 2] = 0;
    dir[base + 3] = 0;
    dir.writeUInt16LE(1, base + 4);
    dir.writeUInt16LE(32, base + 6);
    dir.writeUInt32LE(data.length, base + 8);
    dir.writeUInt32LE(offset, base + 12);
    offset += data.length;
  }
  return Buffer.concat([header, dir, ...frames.map((f) => f.data)]);
}

function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const hit = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi);
    if (hit) inside = !inside;
  }
  return inside;
}

function roundedRectSdf(x, y, cx, cy, hw, hh, r) {
  const dx = Math.abs(x - cx) - hw + r;
  const dy = Math.abs(y - cy) - hh + r;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

// Matches Lite City's original favicon skyline silhouette in 0..64 design coordinates.
const SKYLINE = [
  [12, 48],
  [12, 20],
  [24, 28],
  [24, 20],
  [36, 28],
  [36, 20],
  [52, 30],
  [52, 48],
];

function sampleIcon(u, v, mode = 'full') {
  if (mode === 'foreground') return sampleForeground(u, v);
  const x = u * 64;
  const y = v * 64;
  const d = mode === 'round'
    ? Math.hypot(x - 32, y - 32) - 31
    : roundedRectSdf(x, y, 32, 32, 30.5, 30.5, 11.5);
  if (d > 0.6) return [0, 0, 0, 0];

  const alpha = d <= -0.6 ? 1 : Math.max(0, Math.min(1, 0.5 - d / 1.2));

  // Deep coastal night sky gradient with warm horizon glow
  const t = Math.max(0, Math.min(1, y / 64));
  let r = 13 + t * 14;
  let g = 19 + t * 16;
  let b = 32 + t * 14;

  const glow = Math.exp(-(((x - 32) / 26) ** 2 + ((y - 46) / 17) ** 2));
  r += glow * 52;
  g += glow * 28;
  b += glow * 8;

  // Subtle rim highlight
  if (d > -2.0 && d <= -0.3) {
    const rim = 1 - Math.abs(d + 1.15) / 0.85;
    r += rim * 38;
    g += rim * 32;
    b += rim * 20;
  }

  // Amber skyline emblem
  if (pointInPoly(x, y, SKYLINE)) {
    const k = Math.max(0, Math.min(1, (y - 20) / 28));
    r = 255;
    g = 220 - k * 66;
    b = 112 - k * 84;
  }

  // Harbor waterline accent beneath skyline
  if (x >= 12 && x <= 52 && y >= 50.5 && y <= 53.2) {
    r = 92;
    g = 200;
    b = 224;
  }

  return [
    Math.max(0, Math.min(255, r)),
    Math.max(0, Math.min(255, g)),
    Math.max(0, Math.min(255, b)),
    alpha * 255,
  ];
}

// Adaptive-icon foreground: just the emblem, scaled to sit inside the 66% safe zone.
function sampleForeground(u, v) {
  const k = 1.12;
  const x = 32 + (u * 64 - 32) * k;
  const y = 36 + (v * 64 - 32) * k;
  if (pointInPoly(x, y, SKYLINE)) {
    const t = Math.max(0, Math.min(1, (y - 20) / 28));
    return [255, 220 - t * 66, 112 - t * 84, 255];
  }
  if (x >= 12 && x <= 52 && y >= 50.5 && y <= 53.2) return [92, 200, 224, 255];
  return [0, 0, 0, 0];
}

function renderIcon(size, mode = 'full') {
  const rgba = Buffer.alloc(size * size * 4);
  const samples = size <= 48 ? 4 : 2;
  const inv = 1 / (samples * samples);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const [sr, sg, sb, sa] = sampleIcon(
            (x + (sx + 0.5) / samples) / size,
            (y + (sy + 0.5) / samples) / size,
            mode,
          );
          r += sr * sa;
          g += sg * sa;
          b += sb * sa;
          a += sa;
        }
      }
      const idx = (y * size + x) * 4;
      const outA = a * inv;
      if (outA > 0.5) {
        rgba[idx] = Math.round(r / a);
        rgba[idx + 1] = Math.round(g / a);
        rgba[idx + 2] = Math.round(b / a);
        rgba[idx + 3] = Math.round(outA);
      }
    }
  }
  return rgba;
}

fs.mkdirSync(BUILD_DIR, { recursive: true });

const png512 = encodePng(512, 512, renderIcon(512));
fs.writeFileSync(path.join(BUILD_DIR, 'icon.png'), png512);

const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const frames = icoSizes.map((size) => {
  const rgba = renderIcon(size);
  return {
    size,
    data: size >= 256 ? encodePng(size, size, rgba) : encodeIcoBmp(size, rgba),
  };
});
fs.writeFileSync(path.join(BUILD_DIR, 'icon.ico'), encodeIco(frames));

console.log(`Generated build/icon.png (${png512.length} bytes) and build/icon.ico (${icoSizes.join(', ')} px).`);

// `--android` also writes the launcher mipmaps into the Capacitor project.
if (process.argv.includes('--android')) {
  const res = path.resolve('android/app/src/main/res');
  const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [name, scale] of Object.entries(densities)) {
    const dir = path.join(res, `mipmap-${name}`);
    fs.mkdirSync(dir, { recursive: true });
    const launcher = Math.round(48 * scale);
    const foreground = Math.round(108 * scale);
    fs.writeFileSync(path.join(dir, 'ic_launcher.png'), encodePng(launcher, launcher, renderIcon(launcher, 'full')));
    fs.writeFileSync(path.join(dir, 'ic_launcher_round.png'), encodePng(launcher, launcher, renderIcon(launcher, 'round')));
    fs.writeFileSync(path.join(dir, 'ic_launcher_foreground.png'), encodePng(foreground, foreground, renderIcon(foreground, 'foreground')));
  }
  console.log('Generated Android launcher icons.');
}
