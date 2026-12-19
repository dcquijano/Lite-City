import { drawAtlas, HALF_H, HALF_W } from '../ui/CityAtlas.js';
import { bounds, templates, validatePatch } from '../world/Templates.js';
import { roadRoute } from '../world/Navigation.js';
import { SaveSystem } from '../economy/SaveSystem.js';
import lantern from '../world/lantern.json' with {type:'json'};

function panel(){
  const root=document.createElement('section');
  root.style.cssText='position:fixed;inset:10px auto auto 10px;z-index:99999;background:#102233f5;color:white;border:1px solid #6c8694;padding:12px;font:14px system-ui;width:min(480px,95vw);max-height:95vh;overflow:auto;pointer-events:auto;user-select:text';
  document.body.append(root);
  root.innerHTML='<style>.studio button,.studio input,.studio select{padding:5px;margin:3px;color:#102233;background:#d7edf2;border-radius:4px;cursor:pointer}.studio canvas{width:100%;touch-action:none}.studio a{color:#63ddcd;padding:8px}.studio output{display:block;padding:6px;white-space:pre-line}</style>';
  root.className='studio';
  return root;
}

export function launchStudio(g){
  // Each preview runs in a separate document. Even an unload autosave or
  // a trip to the main menu must stay inside that temporary document.
  const params=new URLSearchParams(location.search);
  let memory=null;
  Object.assign(SaveSystem,{save:data=>{memory=structuredClone(data);return true},
    load:()=>structuredClone(memory),has:()=>!!memory,clear:()=>{memory=null},
    setActiveSlot:()=>{},importSlot:()=>({ok:false,error:'Preview only'}),exportSlot:()=>null});
  const root=panel();
  if(params.has('preview'))return preview(g,root,params);
  root.innerHTML+=`<strong>District workshop</strong> · drag to move, click empty space to place
    <div><select id="template"></select><input maxlength="60" placeholder="Sign text" size="15"><button>Rename</button></div>
    <canvas width="640" height="440"></canvas>
    <div><button>Rotate</button><button>Duplicate</button><button>Remove</button><button>Undo</button>
    <label><input type="checkbox" checked>1 m snap</label><label><input type="checkbox" checked>Roads & sidewalks</label></div>
    <div><button>West</button><button>East</button><button>North</button><button>South</button><button>+</button><button>−</button><button>Focus</button></div>
    <output></output><button>Review & export</button><button>Clear patch</button><button>Lantern Hill</button>
    <input type="file" accept="application/json"><hr><b>Preview in temporary session</b>
    <div><select id="route"><option>bus</option><option>boat</option><option>package</option></select>
    <select id="stage"><option value="0">Pickup</option><option value="1">Drop-off</option><option value="2">Confirm</option></select>
    <a target="_blank" rel="noopener">Play stage</a><a href="./">Leave</a></div>`;
  const find=s=>root.querySelector(s);
  const btn=(text,fn)=>[...root.querySelectorAll('button')].find(b=>b.textContent===text).onclick=fn;
  const template=find('#template'),name=find('input'),canvas=find('canvas'),ctx=canvas.getContext('2d');
  const [snap,overlay]=root.querySelectorAll('[type=checkbox]'),out=find('output');
  for(const key of Object.keys(templates))template.add(new Option(key,key));
  const atlas=document.createElement('canvas');
  drawAtlas(atlas,g.layout);
  let patch=structuredClone(lantern),history=[],selected=-1,drag=false,x=-280,z=365,scale=4;
  // Render the selected template in the live scene beside the plan view.
  g.ui.hide('main');
  g.opening.hide();
  g.markers.group.visible=false;
  g.opening.frame=()=>{
    const p=patch[selected]||{x,z};
    const y=g.layout.groundY(p.x,p.z),d=selected<0?52:17;
    g._menuFocus=p;
    g.harbor.ground.visible=Math.hypot(p.x+280,p.z-365)<520;
    g.harbor.objects.update(p);
    g.camera.position.set(p.x+d*.45,y+d*.7,p.z+d);
    g.camera.lookAt(p.x-d*.34,y+2,p.z);
  };
  const save=()=>{history.push(structuredClone(patch));if(history.length>80)history.shift()};
  const tx=v=>320+(v-x)*scale,tz=v=>220+(v-z)*scale;
  const coord=e=>{
    const r=canvas.getBoundingClientRect(),step=snap.checked?1:.1;
    return [x+((e.clientX-r.left)*640/r.width-320)/scale,z+((e.clientY-r.top)*440/r.height-220)/scale]
      .map(n=>Math.round(n/step)*step);
  };
  const repaint=()=>{
    ctx.fillStyle='#233442';ctx.fillRect(0,0,640,440);
    ctx.drawImage(atlas,tx(-HALF_W),tz(-HALF_H),2*HALF_W*scale,2*HALF_H*scale);
    if(overlay.checked){
      for(const block of g.layout.blocks){
        if(!block)continue;
        ctx.strokeStyle='#f9d48590';ctx.lineWidth=3*scale;
        ctx.strokeRect(tx(block.x0+2),tz(block.z0+2),(block.w-4)*scale,(block.d-4)*scale);
      }
    }
    const errors=validatePatch(patch,g.layout);
    for(const [i,p] of patch.entries()){
      const b=bounds(p),a=p.turn*Math.PI/2;
      ctx.fillStyle=errors.some(e=>e.startsWith(p.id+' '))?'#ff604e':i===selected?'#ffe15c':'#36e7cf';
      ctx.fillRect(tx(p.x-b.w/2),tz(p.z-b.d/2),Math.max(4,b.w*scale),Math.max(4,b.d*scale));
      ctx.fillStyle='#fff';
      ctx.fillRect(tx(p.x+Math.sin(a)*(b.w/2+1))-2,tz(p.z+Math.cos(a)*(b.d/2+1))-2,4,4);
    }
    const p=patch[selected];
    out.textContent=(p?p.id+' · '+p.label+' · '+p.x.toFixed(1)+', '+p.z.toFixed(1)+' · '+p.turn*90+'°':patch.length+' objects')+
      '\n'+(errors.join('\n')||'Clear · teal objects, gold sidewalks, white entrances');
    if(!errors.length&&!drag)g.harbor.objects.load(patch);
  };
  const edit=fn=>()=>{if(patch[selected]){save();fn(patch[selected]);repaint()}};
  canvas.onpointerdown=e=>{
    canvas.setPointerCapture(e.pointerId);
    const [x,z]=coord(e);
    selected=patch.findLastIndex(p=>{
      const b=bounds(p);
      return Math.abs(x-p.x)<b.w/2+4/scale&&Math.abs(z-p.z)<b.d/2+4/scale;
    });
    save();
    if(selected<0)selected=patch.push({id:'obj-'+Date.now(),x,z,turn:0,type:template.value,label:name.value||template.value})-1;
    name.value=patch[selected].label;
    drag=true;repaint();
  };
  canvas.onpointermove=e=>{if(drag){[patch[selected].x,patch[selected].z]=coord(e);repaint()}};
  canvas.onpointercancel=canvas.onpointerup=()=>{drag=false;repaint()};
  overlay.onchange=repaint;
  btn('Rename',edit(p=>p.label=name.value));
  btn('Rotate',edit(p=>p.turn=(p.turn+1)%4));
  btn('Duplicate',edit(p=>selected=patch.push({...p,id:'obj-'+Date.now(),x:p.x+bounds(p).w+1})-1));
  btn('Remove',edit(()=>{patch.splice(selected,1);selected=-1}));
  btn('Undo',()=>{patch=history.pop()||patch;selected=-1;repaint()});
  for(const [key,dx,dz,zoom] of [['West',-1,0],['East',1,0],['North',0,-1],['South',0,1],['+',0,0,2],['−',0,0,.5]]){
    btn(key,()=>{x+=dx*260/scale;z+=dz*180/scale;scale=Math.min(16,Math.max(.5,scale*(zoom||1)));repaint()});
  }
  btn('Focus',()=>{const p=patch[selected]||{x,z};x=p.x;z=p.z;scale=8;repaint()});
  btn('Review & export',()=>{
    const errors=validatePatch(patch,g.layout);
    if(errors.length||!confirm('Export '+patch.length+' checked objects as a separate JSON file?'))return;
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([JSON.stringify(patch,null,2)],{type:'application/json'}));
    a.download='district.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  });
  const replace=items=>{save();patch=structuredClone(items);selected=-1;repaint()};
  btn('Clear patch',()=>replace([]));btn('Lantern Hill',()=>replace(lantern));
  find('[type=file]').onchange=async e=>{
    try{
      const items=JSON.parse(await e.target.files[0].text()),errors=validatePatch(items,g.layout);
      if(errors.length)throw Error(errors.join('\n'));
      replace(items);
    }catch(error){out.textContent=error.message}
  };
  const route=find('#route'),stage=find('#stage');
  route.onchange=stage.onchange=()=>{
    stage.options[2].disabled=route.value==='package';
    if(route.value==='package'&&stage.value==='2')stage.value='1';
    find('a').href='?preview='+route.value+'&stage='+stage.value;
  };
  route.onchange();repaint();
}

function preview(g,root,params){
  const route=params.get('preview'),stage=Number(params.get('stage')),delivery=route==='package';
  root.innerHTML+='<b>Temporary mission preview</b> <a href="?studio">End preview</a><output></output><button>Play</button>';
  const out=root.querySelector('output');
  const sys=g.mission,id=delivery?'package':'lastferry',def=sys.def(id);
  if(!def?.start||!['boat','bus','package'].includes(route)||![0,1,2].includes(stage)||delivery&&stage>1){
    out.textContent='Unlinked start or missing route/stage';return;
  }
  const cfg=def.routes?.[route];
  const zones=delivery?[stage?def.drop:def.pickup]:stage===0?cfg.pickups:[stage===1?cfg.dropoff:cfg.confirm];
  const start=delivery?(stage?def.pickup:def.start):stage===2?cfg.dropoff:cfg.board||def.start;
  const info=zones.map(p=>{
    const path=roadRoute(start.x,start.z,p);
    const linked=route==='boat'&&stage<2?g.layout.waterDepthAt(p.x,p.z)>0:
      path.length>=3&&Math.hypot(p.x-path.at(-2).x,p.z-path.at(-2).z)<38&&!g.layout.insideBuilding(p.x,p.z,0);
    return (p.label||def.name)+' · '+p.x+', '+p.z+' · radius '+(p.radius||(stage?4.5:3.6))+' m · '+(linked?'GPS linked':'Check GPS access');
  });
  out.textContent=info.join('\n')+'\n0–2.4 s · opening orbit when enabled; checkpoints use chase camera.\n0–4.8 s · '+def.brief+(delivery?'\nPickup · Lia, 5 s · clinic diversion, 3.2 s':'');
  root.querySelector('button').onclick=()=>{
    g.startSession(null);
    g.life.park();
    for(const d of sys.defs){if(d.id===id)break;sys.progress[d.id]={completed:true,count:1}}
    if(route==='bus'&&stage<2){
      if(!g.life.driveBus()){out.textContent+='\nVehicle unavailable at depot';return}
      g.player.inVehicle.place(start.x+9,start.z,-Math.PI/2);
      g.player.followVehicle(0);
    }else g.player.teleport(start.x,start.z,0);
    if(!delivery)sys.checkpoint={id,route,stage,left:def.limit,rescuedPassengers:stage?def.totalPassengers:0,
      completedStopIds:stage?cfg.pickups.map(p=>p.id):[]};
    if(!sys.start(id)){out.textContent+='\nCould not link mission';return}
    if(delivery&&stage){sys.intro=0;sys.active.update(0)}
    if(!delivery&&stage===2)g.player.teleport(cfg.confirm.x+6,cfg.confirm.z,0);
    root.querySelector('button').textContent='Restart';
  };
}
