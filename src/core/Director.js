import * as THREE from 'three';
import { clamp } from '../utils/math.js';

// The replay owns visual samples only. No input commands, physics bodies, timers,
// mission objects or save records are advanced or restored by the player.
const weatherKeys=['time','rainF','stormF','fogF','wetF','nightF','lightningF','overcastF'];
const skyKeys=['uZen','uMid','uHor','uGround','uSunDir','uSunCol'];
const stride=11;
function frame(g,mobile){
  const trip=g.excursions;
  const hero=trip.road?.driving?trip.road.car.group:trip.active?trip.body:
    g.player.inVehicle?.group||g.player.model.group;
  const position=hero.getWorldPosition(new THREE.Vector3());
  const roots=new Set(),nodes=new Set();
  const add=(o,parts=[])=>{
    if(!o)return;
    roots.add(o);nodes.add(o);
    for(const part of parts)nodes.add(part);
  };
  const person=m=>add(m?.group,m?.bones);
  const car=v=>add(v.group,[v.tilt,...v.wheels.flatMap(w=>[w.pivot,w.mesh])].filter(Boolean));
  if(g.player.inVehicle)car(g.player.inVehicle);
  person(g.player.model);
  if(trip.road?.driving)car(trip.road.car);
  if(trip.active){
    add(trip.body,[trip.rotor].filter(Boolean));
    if(trip.avatar.group.parent)person(trip.avatar);
  }
  const m=g.mission.active;
  if(m?.boatGroup)add(m.boatGroup);
  const near=(items,group,max)=>items.filter(a=>a.active&&group(a).visible&&group(a).position.distanceToSquared(position)<70**2)
    .sort((a,b)=>group(a).position.distanceToSquared(position)-group(b).position.distanceToSquared(position)).slice(0,max);
  for(const p of near(g.peds.pool,p=>p.model.group,mobile?3:9))person(p.model);
  for(const v of near(g.vehicles.list,v=>v.group,mobile?5:14))car(v);
  const poses=new Float32Array(nodes.size*stride);
  let n=0;
  for(const o of nodes){
    o.position.toArray(poses,n);o.quaternion.toArray(poses,n+3);
    o.scale.toArray(poses,n+7);poses[n+10]=Number(o.visible);
    n+=stride;
  }
  const fx=g.fx;
  const particles=[];
  for(let i=0;i<fx.max&&particles.length<(mobile?48:160)*9;i++)if(fx.size[i]>0){
    particles.push(i,fx.size[i],fx.pos[3*i],fx.pos[3*i+1],fx.pos[3*i+2],fx.col[4*i],fx.col[4*i+1],fx.col[4*i+2],fx.col[4*i+3]);
  }
  const env=g.env;
  return {position,roots,nodes,poses,time:g.time,particles:new Float32Array(particles),
    weather:weatherKeys.map(k=>env[k]),sky:skyKeys.map(k=>env.skyMat.uniforms[k].value.clone()),
    fog:g.scene.fog.color.clone(),rain:env.rain.visible,
    detached:trip.active&&!trip.indoor?trip.body:m?.boatGroup,
    bytes:poses.byteLength+nodes.size*64+4*particles.length+1024};
}

function apply(g,s){
  let i=0;
  for(const node of s.nodes){
    node.position.fromArray(s.poses,i);
    node.quaternion.fromArray(s.poses,i+3);
    node.scale.fromArray(s.poses,i+7);
    node.visible=!!s.poses[i+10];i+=stride;
  }
  const fx=g.fx,particles=s.particles;
  fx.size.fill(0);
  for(i=0;i<particles.length;i+=9){
    const j=particles[i];
    fx.size[j]=particles[i+1];
    fx.pos.set(particles.subarray(i+2,i+5),3*j);
    fx.col.set(particles.subarray(i+5,i+9),4*j);
  }
  for(const attr of Object.values(fx.geo.attributes))attr.needsUpdate=true;
  weatherKeys.forEach((k,i)=>g.env[k]=s.weather[i]);
  skyKeys.forEach((k,i)=>g.env.skyMat.uniforms[k].value.copy(s.sky[i]));
  g.env.rain.visible=s.rain;
  g.scene.fog.color.copy(s.fog);
}

export class Director {
  constructor(g){
    this.g=g;
    this.mobile=g.input.touch;
    this.reset();
  }
  reset(){
    this.frames=[];this.bytes=0;this.next=0;this.active=false;
  }
  record(){
    const g=this.g;
    if(g.state!=='playing'||g.time<this.next||!g.renderer||g.excursions.active&&(g.excursions.indoor||g.excursions.active==='meeting'))return;
    this.next=g.time+(this.mobile?.125:.075);
    const sample=frame(g,this.mobile);
    this.frames.push(sample);this.bytes+=sample.bytes;
    while(this.frames.length>1&&(this.bytes>(this.mobile?1.5:9)*1048576||
      g.time-this.frames[0].time>(this.mobile?6:15)))this.bytes-=this.frames.shift().bytes;
  }
  start(){
    const g=this.g;
    if(this.active||g.state!=='paused'||this.frames.length<2)return false;
    this.active=true;
    this.live=frame(g,false);
    this.liveFx=['size','pos','col'].map(k=>g.fx[k].slice());
    this.saved=new Map();
    this.roots=new Set();
    this.added=[];
    // Include past actors that have since been culled, parked or recycled.
    for(const s of this.frames){
      if(s.detached&&!s.detached.parent){g.scene.add(s.detached);this.added.push(s.detached)}
      for(const o of s.roots)this.roots.add(o);
      for(const o of s.nodes)if(!this.saved.has(o))this.saved.set(o,[o.position.clone(),o.quaternion.clone(),o.scale.clone(),o.visible]);
    }
    this.savedCamera=g.camera.clone(false);
    this.apron=new Map();
    for(const parked of g.excursions.apron?.values()||[]){
      this.apron.set(parked,parked.visible);
      parked.visible=false;
    }
    g.touch?.sync(false,false);
    g.ui.hide('pause');g.hud.hide();g.excursions.label.hidden=true;
    this.cursor=this.frames[0].time;
    this.rate=1;this.yaw=1;this.pitch=.28;this.range=9;
    this.offset=new THREE.Vector3();
    const bar=document.createElement('div');
    this.bar=bar;
    bar.style.cssText='position:fixed;bottom:5%;left:5%;width:90%;text-align:center;padding:10px;background:#101e2bec;color:white;border-radius:12px;pointer-events:auto;z-index:500';
    bar.innerHTML='<b>Director</b> · Drag to orbit · Arrows to pan <input type="range" min="0" step=".01" aria-label="Replay time">';
    const slider=bar.querySelector('input');
    slider.max=this.frames.at(-1).time-this.frames[0].time;
    slider.oninput=()=>{this.rate=0;this.cursor=this.frames[0].time+Number(slider.value)};
    this.slider=slider;
    const buttons={'Play':()=>this.rate=1,'Slow':()=>this.rate=.25,'Pause':()=>this.rate=0,
      '−':()=>this.range=Math.min(60,this.range+2),'+':()=>this.range=Math.max(1,this.range-2),
      '↑':()=>this.offset.y++,'↓':()=>this.offset.y--,'←':()=>this.offset.x--,'→':()=>this.offset.x++,
      'Photo':()=>this.photo=true,'Return':()=>this.exit()};
    for(const [text,fn] of Object.entries(buttons)){
      const b=document.createElement('button');b.textContent=text;b.className='btn inline';b.onclick=fn;bar.append(b);
    }
    const surface=document.createElement('div');
    surface.style.cssText='position:fixed;inset:0;pointer-events:auto;touch-action:none;z-index:499;cursor:grab';
    surface.onpointerdown=e=>surface.setPointerCapture(e.pointerId);
    surface.onpointermove=e=>{
      if(!surface.hasPointerCapture(e.pointerId))return;
      this.yaw-=e.movementX*.009;this.pitch=clamp(this.pitch+e.movementY*.007,-.15,1.45);
    };
    this.surface=surface;
    document.body.append(surface,bar);
  }
  key(code){
    if(code==='Escape')return this.exit();
    if(code==='Space')this.rate=this.rate?0:1;
    if(code==='ArrowUp')this.offset.z--;
    if(code==='ArrowDown')this.offset.z++;
    if(code==='ArrowLeft')this.offset.x--;
    if(code==='ArrowRight')this.offset.x++;
  }
  update(dt){
    this.cursor+=dt*this.rate;
    if(this.cursor>this.frames.at(-1).time)this.cursor=this.frames[0].time;
    this.slider.value=this.cursor-this.frames[0].time;
    const s=this.frames.findLast(f=>f.time<=this.cursor)||this.frames[0];
    for(const o of this.roots)o.visible=false;
    apply(this.g,s);
    const cam=this.g.camera,focus=s.position.clone().add(this.offset);
    focus.y+=1;
    cam.position.setFromSphericalCoords(this.range,Math.PI/2-this.pitch,this.yaw).add(focus);
    cam.lookAt(focus);cam.updateMatrixWorld();
    this.g.harbor.ground.visible=Math.hypot(focus.x+280,focus.z-365)<520;
    this.g.harbor.objects.update(focus);
    this.g.city._updateChunks(cam.position,320,100);
  }
  exportPhoto(){
    this.photo=false;
    const a=document.createElement('a');
    a.download='lite-city-'+Date.now()+'.png';
    a.href=this.g.canvas.toDataURL('image/png');a.click();
  }
  exit(){
    const g=this.g;
    apply(g,this.live);
    for(const [node,[p,q,s,v]] of this.saved){
      node.position.copy(p);node.quaternion.copy(q);node.scale.copy(s);node.visible=v;
    }
    for(const obj of this.added)obj.removeFromParent();
    for(const [parked,visible] of this.apron)parked.visible=visible;
    this.apron.clear();
    ['size','pos','col'].forEach((k,i)=>g.fx[k].set(this.liveFx[i]));
    g.camera.copy(this.savedCamera,false);
    g.camera.aspect=innerWidth/innerHeight;g.camera.updateProjectionMatrix();
    this.bar.remove();this.surface.remove();
    this.live=this.liveFx=this.saved=this.roots=this.added=null;
    g.harbor.update(0);
    this.active=false;
    g.excursions.label.hidden=false;
    if(!g.excursions.active)g.hud.show();
    g.input.reset();g.cam.snap=true;
    g.resume();
  }
}
