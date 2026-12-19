import * as THREE from 'three';
import { smoothstep } from '../utils/math.js';

const ROAD_HEIGHT = 0.04;
const CAPTURE_INTERVAL = 1 / 20;

/**
 * One shared planar reflection for the road network. Keep the projection
 * paired with the captured texture between updates, even if the player turns.
 * Skipping the capture leaves the ordinary roughness and sky lighting intact.
 */
export class WetReflections {
  constructor(game) {
    this.game = game;
    this.camera = new THREE.PerspectiveCamera();
    this.focus = new THREE.Vector3();
    this.target = null;
    this.last = -Infinity;
  }

  dispose() {
    const u = this.game.assets.uniforms;
    u.uMirrorMix.value = 0;
    u.uRoadReflection.value = null;
    this.target?.dispose();
    this.target = null;
    this.last = -Infinity;
  }

  update(enabled) {
    const { assets, camera, env, markers, renderer, scene, time } = this.game;
    if (!enabled || env.wetF <= 0.06) {
      if (this.target) this.dispose();
      return;
    }
    const u = assets.uniforms;
    u.uMirrorMix.value = smoothstep(0.06, 0.45, env.wetF);
    const mobile = !!this.game.input?.touch;
    const interval = mobile ? 1 / 10 : CAPTURE_INTERVAL;
    const maxEdge = mobile ? 320 : 512;
    const aspect = camera.aspect;
    const width = Math.round(maxEdge * Math.min(1, aspect));
    const height = Math.round(maxEdge / Math.max(1, aspect));
    if (!this.target) {
      this.target = new THREE.WebGLRenderTarget(width, height, {
        type: renderer.extensions.has('EXT_color_buffer_float') ? THREE.HalfFloatType : THREE.UnsignedByteType,
      });
    } else if (this.target.width !== width || this.target.height !== height) {
      this.target.setSize(width, height);
    } else if (time >= this.last && time - this.last < interval) return;

    const mirror = this.camera;
    camera.getWorldDirection(this.focus);
    mirror.position.copy(camera.position);
    mirror.position.y = 2 * ROAD_HEIGHT - mirror.position.y;
    this.focus.y *= -1;
    mirror.up.setFromMatrixColumn(camera.matrixWorld, 1);
    mirror.up.y *= -1;
    mirror.lookAt(this.focus.add(mirror.position));
    mirror.projectionMatrix.copy(camera.projectionMatrix);
    mirror.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    mirror.updateMatrixWorld();
    u.uRoadProjection.value.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse);

    const previous = renderer.getRenderTarget();
    const auto = renderer.shadowMap.autoUpdate;
    const road = assets.mat.road;
    const visible = road.visible, rain = env.rain.visible, icons = markers.group.visible;
    try {
      renderer.shadowMap.autoUpdate = false;
      road.visible = env.rain.visible = markers.group.visible = false;
      u.uRoadReflection.value = null;
      renderer.setRenderTarget(this.target);
      renderer.render(scene, mirror);
      this.last = time;
    } finally {
      renderer.setRenderTarget(previous);
      renderer.shadowMap.autoUpdate = auto;
      road.visible = visible;
      env.rain.visible = rain;
      markers.group.visible = icons;
      u.uRoadReflection.value = this.target.texture;
    }
  }
}
