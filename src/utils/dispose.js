import * as THREE from 'three';

/**
 * Dispose geometries/materials/textures under `root` and detach it from its
 * parent. Anything in `keep` (shared resources) is left untouched.
 */
export function disposeObject(root, keep = null) {
  if (!root) return;
  root.traverse((o) => {
    if (o.geometry && !(keep && keep.has(o.geometry))) o.geometry.dispose();
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) {
      if (keep && keep.has(m)) continue;
      for (const k of Object.keys(m)) {
        const v = m[k];
        if (v && v.isTexture && !(keep && keep.has(v))) v.dispose();
      }
      m.dispose();
    }
    if (o.isInstancedMesh && o.dispose) o.dispose();
  });
  if (root.parent) root.parent.remove(root);
}

export const _tmpV3 = new THREE.Vector3();
