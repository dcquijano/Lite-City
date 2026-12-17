import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { disposeObject } from '../utils/dispose.js';
import { PatrolLights } from './PatrolLights.js';
import { posePatrol } from './PatrolRoute.js';

export class HarborPatrol {
  constructor(game) {
    this.game = game;
  }

  async load(parent, loader = new GLTFLoader()) {
    // The flight is optional. Never hold up the initial city build on a model request.
    try {
      const { scene, animations } = await loader.loadAsync('./assets/models/coast-patrol.glb');
      if (this.disposed) return disposeObject(scene);
      this.model = scene;
      this.model.visible = false;
      this.mixer = new THREE.AnimationMixer(this.model);
      this.duration = animations[0].duration;
      this.mixer.clipAction(animations[0]).play();
      this.lights = new PatrolLights(this.game, this.model);
      // Blender exports the airframe and both rotors with one shared finish.
      this.material = this.model.getObjectByName('Airframe').material;
      this.game.shadowRig.registerMaterial(this.material);
      parent.add(this.model);
      this.replay();
    } catch (error) {
      this.dispose();
      console.warn('Coastal patrol unavailable', error);
    }
  }

  replay() {
    this.startTime = this.game.time;
  }

  update(worldTime) {
    if (!this.model) return;
    const { camera, opening, scene, env } = this.game;
    if (opening.reducedMotion.matches) {
      this.model.visible = false;
      return;
    }
    const time = worldTime - this.startTime;
    posePatrol(this.model, time);
    this.model.visible = this.model.position.distanceToSquared(camera.position) < scene.fog.far ** 2;
    if (!this.model.visible) return;
    // Sample the simulation clock so pausing or leaving the coast can't desync the rotors.
    this.mixer.setTime(time % this.duration);
    this.lights.update(time, env.nightF);
  }

  dispose() {
    this.disposed = true;
    if (!this.model) return;
    this.lights?.dispose();
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    if (this.material) this.game.shadowRig.unregisterMaterial(this.material);
    disposeObject(this.model);
    this.model = null;
  }
}
