/**
 * Shader patch chaining for built-in three.js materials.
 *
 * CSM (three/addons) overwrites `material.onBeforeCompile` when it is set up
 * and deletes it when it is disposed, which would silently drop our custom
 * shader code (wind sway, water, window lighting ...). All custom patches are
 * therefore stored in `material.userData.patches` and re-installed by
 * `ShadowRig` after CSM touches the material.
 *
 *   patchMaterial(mat, 'wind', (shader) => { ... edit shader.vertexShader ... });
 *
 * Every patched material gets a unique `customProgramCacheKey` so that two
 * materials with different patches never share a compiled program.
 */
export function runPatches(m, shader, renderer) {
  const list = m.userData.patches;
  if (!list) return;
  for (const p of list) p.fn(shader, renderer);
}

export function installPatches(m) {
  if (!m.userData.patches) return;
  m.onBeforeCompile = (shader, renderer) => runPatches(m, shader, renderer);
  m.customProgramCacheKey = () => m.userData.patches.map((p) => p.key).join('|');
}

export function patchMaterial(m, key, fn) {
  (m.userData.patches ||= []).push({ key, fn });
  installPatches(m);
  m.needsUpdate = true;
  return m;
}

/** Called by ShadowRig right after CSM.setupMaterial(m) replaced onBeforeCompile. */
export function rewrapAfterCsm(m) {
  if (!m.userData.patches) return;
  const csmHook = m.onBeforeCompile;
  m.onBeforeCompile = function (shader, renderer) {
    csmHook.call(this, shader, renderer);
    runPatches(m, shader, renderer);
  };
  m.customProgramCacheKey = () => m.userData.patches.map((p) => p.key).join('|') + '|csm';
}
