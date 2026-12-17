import * as THREE from 'three';
import { shoreAt } from './CoastRoad.js';

const DOWN = new THREE.Vector3(0, -1, 0);
const lights = [
  ['Port', 0xff3025], ['Starboard', 0x1affa0], ['Beacon', 0xff1c11], ['Searchlight', 0xffedc4],
];

/** Fixed airframe mounts, with a stabilized searchlight that sweeps across the water. */
export class PatrolLights {
  constructor(game, helicopter) {
    this.game = game;
    this.helicopter = helicopter;
    this.mounts = lights.map(([name]) =>
      helicopter.worldToLocal(helicopter.getObjectByName(name).getWorldPosition(new THREE.Vector3())));
    this.inverse = new THREE.Quaternion();
    this.billboard = new THREE.Quaternion();
    this.matrix = new THREE.Matrix4();
    this.scale = new THREE.Vector3();
    this.aim = new THREE.Vector3();
    this.origin = new THREE.Vector3();
    this.color = new THREE.Color();

    const { geo, mat, tex } = game.assets;
    const glow = new THREE.MeshBasicMaterial({
      map: tex.glow, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      toneMapped: false, fog: false,
    });
    // A single draw for all four halos. Mesh quads also work on Canvas 2D.
    this.halos = new THREE.InstancedMesh(geo.quad, glow, lights.length);
    this.halos.userData.softwareDistance = Infinity; // Fade these four quads with the helicopter past 100 m.
    this.halos.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.halos.frustumCulled = false;
    this.pool = new THREE.Mesh(geo.plane, glow.clone());
    this.pool.material.color.setHex(0xffedc4);
    this.pool.renderOrder = 2; // Draw after the transparent ocean.
    const cone = new THREE.CylinderGeometry(0.025, 1, 1, 32, 1, true);
    cone.translate(0, -0.5, 0);
    // Canvas skips custom shaders, so use the existing axial gradient there.
    const shaft = game.renderer ? mat.lampCone.clone() : glow.clone();
    if (shaft.isShaderMaterial) shaft.uniforms.uColor.value.copy(this.pool.material.color);
    else shaft.map = tex.lightCone;
    this.beam = new THREE.Mesh(cone, shaft);
    this.beam.position.copy(this.mounts[3]);
    this.beam.renderOrder = 3;
    helicopter.add(this.halos, this.pool, this.beam);
  }

  update(time, nightF) {
    const { camera, scene, city } = this.game;
    const { helicopter, beam, pool, halos } = this;
    const inverse = this.inverse.copy(helicopter.quaternion).invert();
    const distance = helicopter.position.distanceTo(camera.position);
    // The software rasterizer already attenuates additive fragments in fog.
    const visibility = this.game.renderer
      ? 1 - THREE.MathUtils.smoothstep(distance, scene.fog.near, scene.fog.far) : 1;
    this.billboard.multiplyQuaternions(inverse, camera.quaternion);
    const pulse = (0.5 + 0.5 * Math.cos(5 * time)) ** 5;
    const size = THREE.MathUtils.clamp(distance * 0.017, 0.55, 2.7);
    halos.material.opacity = visibility;
    halos.count = nightF > 0.01 ? 4 : 3;
    for (let i = 0; i < halos.count; i++) {
      const gain = i === 2 ? 0.2 + 2.4 * pulse : i === 3 ? 2.5 * nightF : 0.7 + nightF;
      this.scale.setScalar(size * (i === 2 ? 1 + pulse : i === 3 ? 1.65 : 1));
      halos.setMatrixAt(i, this.matrix.compose(this.mounts[i], this.billboard, this.scale));
      halos.setColorAt(i, this.color.setHex(lights[i][1]).multiplyScalar(gain));
    }
    halos.instanceMatrix.needsUpdate = halos.instanceColor.needsUpdate = true;

    beam.visible = pool.visible = nightF > 0.01 && visibility > 0;
    if (!pool.visible) return;
    // Cancel banking and keep the spot just above the highest wave crest (+0.065 m).
    const origin = this.origin.copy(beam.position).applyQuaternion(helicopter.quaternion).add(helicopter.position);
    const height = origin.y - city.water.position.y - 0.075;
    const aim = this.aim.set(0.23, 0, 0.38 * Math.sin(time * 0.69)).applyQuaternion(helicopter.quaternion);
    aim.y = -1;
    aim.multiplyScalar(height);
    const depth = origin.z + aim.z - shoreAt(origin.x + aim.x);
    const length = aim.length(), radius = length * 0.17;
    const intensity = nightF * THREE.MathUtils.smoothstep(depth, 0, radius);
    pool.material.opacity = 0.42 * intensity * visibility;
    pool.position.copy(aim).applyQuaternion(inverse).add(beam.position);
    pool.quaternion.copy(inverse);
    pool.scale.set(2 * radius, 1, 2 * radius);
    beam.quaternion.setFromUnitVectors(DOWN, aim.normalize().applyQuaternion(inverse));
    beam.scale.set(radius, length, radius);
    if (beam.material.isShaderMaterial) {
      beam.material.uniforms.uMaxDist.value = scene.fog.far;
      beam.material.uniforms.uOpacity.value = 0.42 * intensity;
    } else beam.material.opacity = 0.54 * intensity;
  }

  dispose() {
    const { helicopter, halos, pool, beam } = this;
    helicopter.remove(halos, pool, beam);
    halos.dispose();
    halos.material.dispose();
    pool.material.dispose();
    beam.geometry.dispose();
    beam.material.dispose();
  }
}
