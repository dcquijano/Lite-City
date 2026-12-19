const panels=['front','left','rear','right'];
const lamps=['headL','headR','tailL','tailR'];
const clamp=(x,n)=>Number.isFinite(x)?Math.max(0,Math.min(n,x)):0;

export function conditionOf(v){
  const z=v.damageZones||{};
  const damageZones={};
  for(const k of panels)damageZones[k]=clamp(z[k],1);
  for(const k of lamps)damageZones[k]=z[k]===true;
  return {damageZones,flat:Math.floor(clamp(v.flat,4)),pullSide:Math.sign(Number(v.pullSide)||0)};
}

export function restoreCondition(v,data){
  if(!data)return;
  Object.assign(v,conditionOf(data));
  if(v.upgrades?.tires)v.flat=0;
  if(v.damageZones.front>.55)v.hoodAngle=.14;
  if(v.damageZones.rear>.55)v.trunkAngle=.12;
  paintScars(v);
}

export function paintScars(v){
  if(!v.bodyMat || !v.damageZones)return;
  // Scars are shared geometry and material, never a mutation of the pooled body.
  const [w,l]=v.type.size;
  for(const [i,k] of panels.entries()){
    const depth=v.damageZones[k];
    const scar=v.scars[i];
    scar.visible=depth>.02;
    if(!scar.visible)continue;
    const a=i*Math.PI/2;
    scar.rotation.set(0,a,-.09);
    scar.position.set(Math.sin(a)*(w/2+.014),Math.min(.69,v.type.half[1]),Math.cos(a)*(l/2+.014));
    scar.scale.set((i%2?l:w)*(.16+.33*depth),.025+depth*.06,.012);
  }
}

export function quotes(v){
  const z=v.damageZones;
  if(!z)return [];
  const out=[];
  for(const [k,label] of Object.entries({headL:'Left headlight',headR:'Right headlight',tailL:'Left tail lamp',tailR:'Right tail lamp'})){
    if(z[k])out.push({label,cost:24,fix:()=>{z[k]=false;}});
  }
  if(v.flat)out.push({label:'Replace flat tires',cost:35*v.flat,fix:()=>{v.flat=v.pullSide=0;}});
  for(const k of panels)if(z[k]>.02)out.push({label:'Refinish '+k+' panel',cost:Math.ceil(20+55*z[k]),fix:()=>{
    z[k]=0;
    if(k==='front')v.hoodAngle=0;
    if(k==='rear')v.trunkAngle=0;
    paintScars(v);
  }});
  return out;
}
