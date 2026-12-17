import fs from 'node:fs/promises';
import path from 'node:path';

export const APP_SCHEME = 'app';
export const APP_HOST = 'lite-city';
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.txt': 'text/plain; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

export function mimeTypeFor(filePath) {
  return MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

/**
 * Resolve an `app://lite-city/...` URL strictly inside `distDir`.
 * Returns `null` when the URL is malformed, cross-origin, or attempts path traversal.
 */
export function resolveAssetPath(distDir, requestUrl) {
  if (typeof requestUrl !== 'string') return null;
  let parsed;
  try {
    parsed = new URL(requestUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== `${APP_SCHEME}:` || parsed.hostname !== APP_HOST) {
    return null;
  }

  // Reject raw or percent-encoded dot-segment traversal before URL normalization clamps `..` at root.
  const rawAfterOrigin = requestUrl.slice(`${APP_ORIGIN}`.length).split(/[?#]/)[0];
  let decodedRaw;
  try {
    decodedRaw = decodeURIComponent(rawAfterOrigin);
  } catch {
    return null;
  }
  if (decodedRaw.includes('\0') || decodedRaw.includes('\\')) return null;
  if (/(^|[\\/])\.\.([\\/]|$)/.test(rawAfterOrigin) || /(^|[\\/])\.\.([\\/]|$)/.test(decodedRaw)) {
    return null;
  }

  let decodedPathname;
  try {
    decodedPathname = decodeURIComponent(parsed.pathname);
  } catch {
    return null;
  }
  if (decodedPathname.includes('\0') || decodedPathname.includes('\\')) return null;
  if (/(^|\/)\.\.(\/|$)/.test(decodedPathname)) return null;

  const trimmed = decodedPathname.replace(/^\/+/, '');
  const relativeTarget = trimmed || 'index.html';
  const root = path.resolve(distDir);
  const candidate = path.resolve(root, relativeTarget);
  const rel = path.relative(root, candidate);

  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }

  return {
    filePath: candidate,
    mimeType: mimeTypeFor(candidate),
  };
}

/** Create an Electron `protocol.handle` callback serving static Vite build files. */
export function createAssetHandler(distDir) {
  const root = path.resolve(distDir);
  return async (request) => {
    const method = (request.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405 });
    }

    const resolved = resolveAssetPath(root, request.url);
    if (!resolved) {
      return new Response('Forbidden', { status: 403 });
    }

    let { filePath, mimeType } = resolved;
    try {
      const stat = await fs.stat(filePath);
      if (stat.isDirectory()) {
        filePath = path.join(filePath, 'index.html');
        mimeType = mimeTypeFor(filePath);
      }
      const data = await fs.readFile(filePath);
      return new Response(method === 'HEAD' ? null : data, {
        status: 200,
        headers: {
          'Content-Type': mimeType,
          'Content-Length': String(data.byteLength),
          'Cache-Control': 'no-cache',
        },
      });
    } catch (error) {
      if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) {
        return new Response('Not Found', { status: 404 });
      }
      return new Response('Internal Server Error', { status: 500 });
    }
  };
}
