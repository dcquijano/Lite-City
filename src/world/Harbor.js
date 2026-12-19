import * as THREE from 'three';
import { DistrictObjects } from './Templates.js';
import patch from './lantern.json' with {type:'json'};
import { hill, villageHeight } from './Village.js';
import { CharacterModel } from '../player/CharacterModel.js';
import { fleetModel } from './Flight.js';
import { settings } from '../core/Settings.js';
import { bindingLabel } from '../core/Input.js';

const notes={
  pending:['The night ferry is still taking passengers.','Tomas needs a box of lamp wicks.','beacon',175],
  failed:['The crew is missing. Retry Last Ferry at Bayside Dock.','The search crew needs blankets.','hall',220],
  bus:['All safe on the Coastliner. Thank you, drivers!','The bus crew left a toolkit here.','yard',300],
  boat:['All safe by sea. Thank you, skippers!','The skippers ordered a new signal lamp.','beacon',360]
};
export class HarborStory {
  constructor(data){
    this.result=Object.hasOwn(notes,data?.result)?data.result:'pending';
    this.job=Object.hasOwn(notes,data?.job)?data.job:null;
    this.done=Array.isArray(data?.done)?Object.keys(notes).filter(k=>data.done.includes(k)):[];
    if(this.done.includes(this.job))this.job=null;
  }
  resolve(result){
    if(['pending','failed'].includes(this.result)&&Object.hasOwn(notes,result))this.result=result;
  }
  get notice(){return notes[this.result][0]}
  get coffee(){return 'Tomas · '+notes[this.result][1]}
  get destination(){return notes[this.job||this.result][2]}
  collect(id){
    if(!this.job||id!==this.destination)return 0;
    const reward=notes[this.job][3];
    this.done.push(this.job);
    this.job=null;
    return reward;
  }
}

function terrain(g){
  const group=new THREE.Group();
  g.scene.add(group);
  const box=(...args)=>g.excursions.box(group,...args);
  // Continuous surface strips share the exact breakpoints of hill() and villageHeight().
  function strip(x,w,a,b,y1,y2,color,thickness=.32){
    const slope=Math.atan2(y2-y1,b-a);
    const mesh=box(x,(y1+y2)/2-thickness/2,(a+b)/2,w,thickness,Math.hypot(b-a,y2-y1),color);
    mesh.rotation.x=-slope;
  }
  const road=0x4d5962;
  for(const [a,b] of [[217,231],[231,325]]){
    strip(-280,12,a,b,villageHeight(-280,a),villageHeight(-280,b),road);
    for(const x of [-285.8,-274.2])strip(x,.27,a,b,1+villageHeight(x,a),1+villageHeight(x,b),0xeab473,.6);
  }
  for(let z=235;z<323;z+=13){
    box(-280,-1.3,z,10,3,1.3,0x49595c);
    for(const x of [-285.8,-274.2])box(x,1.23,z,.48,1.84,.48,0xffbe65);
  }
  for(const x of [-285.8,-274.2])g.physics.addStaticBox(x,.65,271,.18,.95,53.8);
  // Deform only the top face so the cliff sides stay vertical at the waterline.
  for(const [a,b] of [[325,348],[348,385],[385,417]]){
    const bank=box(-280,0,(a+b)/2,100,1,b-a,0x829f6a);
    bank.geometry=bank.geometry.clone();
    const pos=bank.geometry.attributes.position;
    for(let i=0;i<pos.count;i++)pos.setY(i,pos.getY(i)<0?-2:hill(pos.getZ(i)<0?a:b));
    bank.geometry.computeVertexNormals();
    strip(-280,10,a,b,hill(a)+.035,hill(b)+.035,road,.05);
    for(const x of [-286, -274])strip(x,2,a,b,hill(a)+.05,hill(b)+.05,0xd8c7ae,.08);
  }
  for(const z of [340,393])box(-280,hill(z)+.04,z,90,.04,8,road);
  for(let z=222;z<414;z+=7)box(-280,villageHeight(-280,z)+.085,z,.18,.025,2.6,0xffe0a5).rotation.x=z>348&&z<385?-.26:0;
  box(-224,.22,331,12,.4,8,0xb49171);
  for(let i=0;i<22;i++){
    const x=i%2?-322:-238,z=362+(i%6)*3;
    const y=hill(z);
    box(x+i%3,y+1.2,z,.48,3,.48,0x695443);
    box(x+i%3,y+3.35,z,2.8,2.8,2.8,0x316451).rotation.y=i;
  }
  const lamp=new THREE.PointLight(0xffce82,68,27);
  lamp.position.set(-257,22.6,406);
  group.add(lamp);
  return group;
}

export class Harbor {
  constructor(g){
    this.g=g;
    this.objects=new DistrictObjects(g);
    const errors=this.objects.load(patch);
    if(errors.length)throw new Error(errors.join(', '));
    this.ground=terrain(g);
    this.local=new CharacterModel(g.assets,{skin:0x985839,hair:0x231d18,shirt:0xf0a33f,pants:0x324756,shoes:0x302e23,style:'tee',hairStyle:'short'});
    g.scene.add(this.local.group);
    this.reset();
  }
  reset(data){
    this.story=new HarborStory(data);
  }
  point(id){return this.objects.instances.find(o=>o.id===id)}
  get blips(){
    return ['launch','arrival','yard','beacon','ferry',this.story.job&&this.story.destination].filter(Boolean)
      .filter((x,i,a)=>a.indexOf(x)===i&&this.point(x)).map(id=>{
        const {x,z,label}=this.point(id);
        return {x,z,label,icon:id==='yard'?'⚒':id==='launch'?'!':id==='beacon'?'★':'F',color:'#63efc3'};
      });
  }
  gps(id){
    const p=this.point(id);
    if(!p)return false;
    this.g.waypoint={x:p.x,z:p.z,label:p.label};
    if(this.g.state==='paused')this.g.resume();
  }
  nearby(){
    const p=this.g.player;
    if(p.inVehicle||!this.g.life.canTravel)return;
    const tomas=this.local.group.position;
    if(this.local.group.visible&&Math.hypot(p.x-tomas.x,p.z-tomas.z)<2.1)
      return {x:tomas.x,z:tomas.z,id:'lookout',label:'Talk to Tomas',cue:'click'};
    const item=this.objects.instances.find(o=>Math.hypot(o.x-p.x,o.z-p.z)<3.35);
    if(!item)return;
    const dest=this.story.job&&this.story.destination===item.id;
    const text={launch:'Pier notice & freight',arrival:'Ferry to Marina',ferry:'Ferry to Lantern Hill',
      yard:'Repair rental boats',lookout:'Talk to Tomas and Lia'};
    return {...item,label:dest?'Deliver freight':text[item.id]||item.label};
  }
  use(p){
    const g=this.g,s=this.story;
    g.audio[p.cue]?.();
    const reward=s.collect(p.id);
    if(reward){
      g.economy.add(reward,'freight');
      g.waypoint=null;
      g.hud.banner('Delivered',p.label+' · +$'+reward,'good',3400);
      g.saveGame(true);
    }else if(p.id==='launch'){
      if(!s.done.includes(s.result))s.job??=s.result;
      if(s.job)this.gps(s.destination);
      g.hud.subtitle('Pier notice · '+s.notice+' '+(s.job?'Deliver to '+this.point(s.destination).label+' by bridge or ferry.':'All orders delivered.'),6500);
    }else if(p.id==='ferry'||p.id==='arrival'){
      g.excursions.start('ferry',{x:0,z:0,yaw:0});
      g.excursions.returnTrip=p.id==='arrival';
    }else if(p.id==='yard'){
      for(const [id,craft] of g.excursions.mooredCraft){
        craft.hull=100;
        craft.x=-215;craft.z=id==='boat'?328:334;craft.moored=false;craft.yaw=Math.PI/2;
      }
      g.hud.subtitle('Tomas · Hulls patched and rentals moored on the east dock. Take either one home.',4600);
    }else if(p.id==='lookout')this.meeting();
    else g.hud.subtitle(p.label+' · '+s.notice,3600);
  }
  update(dt){
    const p=this.g.activeFocus;
    this.ground.visible=Math.hypot(p.x+280,p.z-365)<520;
    this.objects.update(p);
    const npc=this.local.group;
    npc.visible=Math.hypot(p.x+255,p.z-335)<105;
    if(!npc.visible)return;
    const phase=this.g.time*.085;
    const x=-257+10*Math.cos(phase);
    npc.position.set(x,.42,335);
    npc.rotation.y=Math.sin(phase)<0?Math.PI/2:-Math.PI/2;
    this.local.update(dt,{speed:Math.abs(.85*Math.sin(phase))});
  }
  meeting(){
    const t=this.g.excursions;
    if(!t.start('meeting'))return false;
    const faces=fleetModel('portrait')||new THREE.Group();
    t.faces=faces;
    t.body.add(faces);
    t.body.position.set(-268,11,412);
    if(!faces.children.length){
      for(const [x,actor] of [[-.44,t.patron],[.44,t.server]]){
        t.body.add(actor.group);actor.group.position.set(x,-.83,0);actor.group.rotation.y=-x;
      }
    }
    const light=new THREE.DirectionalLight(0xffead2,2.3);
    light.position.set(2,4,5);
    t.body.add(light,light.target);
    t.lines=['Lia · Did the night crew make it back?', 'Tomas · '+this.story.notice,
      'Lia · Can we help with the next crossing?',this.story.coffee];
    t.label.style.fontSize=settings.get('subtitleSize')+'px';
    t.label.style.top='76%';
    t.label.style.width='min(76vw,640px)';
    return true;
  }
  updateMeeting(t){
    const time=t.elapsed,index=Math.floor(time/3.6);
    if(index>=t.lines.length){t.exit();return}
    const side=index%2;
    t.label.textContent=t.lines[index]+'   ·   '+(this.g.input.touch?'USE':bindingLabel('interact'))+' skip';
    for(const [i,name] of ['Lia','Fisher'].entries()){
      const actor=t.faces.getObjectByName(name);
      if(!actor)continue;
      const direction=i?-1:1,speaking=side===i;
      actor.rotation.y=direction*(speaking?.32:.73);
      actor.traverse(o=>{
        if(o.name.startsWith('Head'))o.rotation.x=Math.sin(time*4+i)*(speaking?.055:.018);
        if(o.name.startsWith('Pupil')){
          o.userData.eye??=o.position.x;
          o.position.x=o.userData.eye+direction*(speaking?.004:.01);
        }
        if(!o.morphTargetInfluences)return;
        const pose={Blink:Math.max(0,1-Math.abs((time+i*1.6)%3-1)*11),
          Smile:index>1?.68:0,Surprise:index===0&&!speaking?.7:0,
          Speak:speaking&&time%3.6<3.15?Math.abs(Math.sin(time*13))*.9:0};
        for(const [key,n] of Object.entries(o.morphTargetDictionary))o.morphTargetInfluences[n]=pose[key]||0;
      });
    }
    const camera=this.g.camera;
    camera.position.set(-268+(side?.12:-.12),11.79,413.32);
    camera.lookAt(-268+(side?.21:-.21),11.68,412);
  }
  updateFerry(t){
    const u=Math.min(1,t.elapsed/18),phase=t.returnTrip?1-u:u;
    const p=t.body.position;
    // Start beyond the last marina berth and clear the long central pier.
    p.set(118-333*phase,.03+.085*Math.sin(t.elapsed*3),297+34*phase+5*Math.sin(Math.PI*phase));
    t.yaw=(t.returnTrip?Math.PI:0)-Math.atan2(333,34+5*Math.PI*Math.cos(Math.PI*phase));
    t.body.rotation.y=t.yaw;
    t.label.textContent=(t.returnTrip?'Marina':'Lantern Hill')+' · '+Math.ceil((1-u)*18)+' s · USE to cancel';
    this.g.camera.position.set(p.x+(t.returnTrip?-9:9),p.y+4.5,p.z-4);
    this.g.camera.lookAt(p.x,p.y+1,p.z);
    if(u===1){
      const stop=this.point(t.returnTrip?'ferry':'arrival');
      t.exit();
      this.g.player.teleport(stop.x,stop.z,0);
      if(this.story.job)this.gps(this.story.destination);
    }
  }
}
