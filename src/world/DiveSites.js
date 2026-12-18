import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GeoBuilder } from '../utils/GeoBuilder.js';
import { makeRng } from '../utils/math.js';
import { disposeObject } from '../utils/dispose.js';
import { DIVE_SITES, bedDepth } from './Waterways.js';

// Both sites lie on the level part of the shelf. Geometry uses local seabed coordinates.
function buildSite(city, site) {
  const rng = makeRng(site.z), deep = bedDepth(site.x,site.z);
  const group = new THREE.Group(), reef = site.id === 'reef';
  group.name = site.name;
  group.position.set(site.x,-deep,site.z);
  const rock = new GeoBuilder(), glow = new GeoBuilder();
  const solid = (x,y,z,w,h,d) => city.physics.addStaticBox(
    site.x+x, y-deep+h/2, site.z+z, w/2,h/2,d/2);

  // White and vermilion dive buoy with a mooring line and depth bands.
  rock.cyl(3,0,1,.025,.025,deep,5,0xaebdcc);
  rock.cyl(3,deep-.35,1,.85,.54,1,12,0xff582d);
  rock.cyl(3,deep+.65,1,.54,.16,1,12,0xfff6da);
  glow.cyl(3,deep+1.65,1,.16,.16,.27,8,0xff6634);
  for(let h=4;h<deep;h+=5) glow.cyl(3,h,1,.07,.07,.3,6,0x72ffe8);
  if (!reef) {
    // Two colonnades flank the central pool, with gaps where lintels collapsed.
    for (const x of [-7,7]) for (let i=-2;i<=2;i++) {
      const z=i*7, h=i===-1 && x<0 ? 2 : 8;
      rock.box(x,0,z,3,1,3,0x558487);
      rock.cyl(x,1,z,1,.78,h-1,10,0xb4c6b4);
      rock.box(x,h,z,2.5,.6,2.5,0x74a8a3);
      glow.box(x,h-.3,z,1.66,.16,1.66,0x50efe6);
      solid(x,0,z,2,h+.6,2);
      if (x>0 && h===8 && i!==-1 && i!==0) {
        rock.box(0,h+.6,z,16,1.3,2,0x739795);
        solid(0,h+.6,z,16,1.3,2);
        for(let k=-4;k<=4;k++) glow.box(k*1.5,h+1,z, .32,.48,2.05,0xffd69b);
      }
    }
    for(let j=0;j<52;j++) rock.boxR(rng.range(-4,4),0,rng.range(-18,18),1.9,.2,1.5,rng.range(-.2,.2),0x517b80);
  }
  for(let i=0;i<(reef?135:65);i++) {
    const a = rng()*Math.PI*2, r = rng.range(5,35);
    const x = Math.sin(a)*r, z = Math.cos(a)*r;
    if(!reef && Math.abs(x)<9) continue;
    const h = rng.range(.6,reef?4:2);
    rock.cyl(x,0,z,h*.8,h*.48,h,7,rng.pick([0x376877,0x26606e,0x477f87]));
    if(h>1.4) solid(x,0,z,h,h,h);
    const col = rng.pick([0xfc7661,0xeba448,0xa56aff,0x37c9b9,0xf76599]);
    for(let j=0;j<6;j++) {
      const u=x+rng.range(-.45,.45), v=z+rng.range(-.45,.45), top=h+rng.range(.2,1.4);
      rock.cyl(u,h-.19,v,.16,.09,top-h+.19,6,col);
      glow.cyl(u,top,v,.12,.06,.15,6,col);
    }
  }
  // Fans of sea grass break up the sand without adding individual draw calls.
  for (let i=0; i<160; i++) {
    const x=rng.range(-19,19), z=rng.range(-19,19);
    if (Math.abs(x)<(reef ? 2 : 4)) continue;
    for (let j=0; j<7; j++) {
      const u=x+rng.range(-.3,.3), v=z+rng.range(-.32,.32);
      const tip=[u+rng.range(-.48,.48),rng.range(.42,1.55),v+rng.range(-.45,.45)];
      const color=rng.pick([0x218475,0x35bf93,0x95d65a]);
      rock.tri([u-.08,0,v],[u+.08,0,v],tip,color);
      rock.tri([u+.08,0,v],[u-.08,0,v],tip,color);
    }
  }
  const stone = new THREE.Mesh(rock.build(),city.assets.mat.vertexFlat);
  const lights = new THREE.Mesh(glow.build(),new THREE.MeshBasicMaterial({vertexColors:true}));
  const pearl = new THREE.Mesh(new THREE.OctahedronGeometry(.55), new THREE.MeshBasicMaterial({color:0xffde75}));
  const halo = new THREE.Mesh(new THREE.TorusGeometry(1.38,.032,6,48),
    new THREE.MeshBasicMaterial({color:0xffe176,transparent:true,opacity:.86}));
  halo.rotation.x = Math.PI/2;
  pearl.add(halo);
  group.add(stone,lights,pearl);
  city.root.add(group);
  return {site,group,pearl,halo};
}

export class DiveSites {
  constructor(city, loader = new GLTFLoader()) {
    this.places = DIVE_SITES.map(site=>buildSite(city,site));
    this.found = new Set();
    this.ready = this.loadRay(loader);
  }

  async loadRay(loader) {
    try {
      const {scene,animations} = await loader.loadAsync('./assets/models/reef-manta.glb');
      if (this.disposed) return disposeObject(scene);
      this.ray = scene;
      this.mixer = new THREE.AnimationMixer(scene);
      this.mixer.clipAction(animations[0]).play();
      this.places[0].group.add(scene);
    } catch(error) {
      console.warn('Manta unavailable', error);
    }
  }

  update(g,dt,cam,t) {
    for (const {site,group,pearl,halo} of this.places) {
      const distance = Math.hypot(cam.x-site.x,cam.z-site.z);
      group.visible = distance < 155;
      if (!group.visible) continue;
      pearl.visible = !this.found.has(site.id);
      pearl.position.y = 2 + Math.sin(t*2)*.25;
      pearl.rotation.y = t*1.8;
      halo.scale.setScalar(1 + .15*Math.sin(t*3));
      const p = g.player;
      if (pearl.visible && g.state==='playing' && p.alive && p.swimming &&
          Math.hypot(p.x-site.x,p.z-site.z,p.y+1-group.position.y-pearl.position.y)<2.4) {
        this.found.add(site.id);
        pearl.visible = false;
        g.economy.add(3500,'treasure');
        g.hud.banner(site.name,'Relic recovered · $3,500','good',3200);
        g.audio.pickup();
        g.fx.sparks(site.x,group.position.y+2,site.z,22,0xffda67);
        g.saveGame(true);
      }
      if (site.id==='reef' && this.ray && distance<70) {
        this.mixer.update(dt);
        const angle = t*.27;
        this.ray.position.set(8*Math.sin(angle),10+2*Math.sin(t*.38),8*Math.cos(angle));
        this.ray.rotation.set(.12*Math.cos(t*.38),angle+Math.PI/2,.15);
      }
    }
  }
}
