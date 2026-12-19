// Physical Android Chrome only. Use a temporary localhost origin and one new tab.
// No app installs, browser data clearing or changes to system settings.
import { execFileSync } from 'node:child_process';
import { mkdirSync,writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { preview } from 'vite';
import { chromium } from 'playwright';

const out=process.env.REPORT_DIR||'release/android-'+Date.now();
mkdirSync(out,{recursive:true});
const report={status:'untested',samples:[],errors:[],resumes:0,minutes:30};
function write(){writeFileSync(out+'/report.json',JSON.stringify(report,null,2))}
const command=(...args)=>execFileSync(process.env.ADB||'adb',args,{encoding:'utf8',windowsHide:true,timeout:20000}).trim();
let serial,server,port,forward,page,reversed=false;
const adb=(...args)=>command('-s',serial,...args);
const percentile=(array,q)=>array.length?[...array].sort((a,b)=>a-b)[Math.floor((array.length-1)*q)]:null;
function summary(samples){
  return Object.fromEntries(['frameP95','frameMax','heapMB','geometries','textures','voices','inputMs'].map(key=>
    [key,percentile(samples.map(s=>s[key]).filter(Number.isFinite),.5)]));
}
try{
  const devices=command('devices').split(/\r?\n/).filter(l=>/\sdevice$/.test(l)).map(l=>l.split(/\s+/)[0]);
  serial=process.env.ANDROID_SERIAL||(devices.length===1?devices[0]:null);
  if(!serial||!devices.includes(serial))throw Error('Connect one authorized Android device or select ANDROID_SERIAL');
  if(adb('shell','getprop','ro.kernel.qemu')==='1'||serial.startsWith('emulator-'))throw Error('Physical Android device required');
  report.device=adb('shell','getprop','ro.product.model');
  report.android=adb('shell','getprop','ro.build.version.release');
  report.display=adb('shell','wm','size');
  server=await preview({preview:{host:'127.0.0.1',port:32000+Math.floor(Math.random()*18000)}});
  port='tcp:'+server.httpServer.address().port;
  adb('reverse','--no-rebind',port,port);
  reversed=true;
  adb('shell','am','start','-a','android.intent.action.MAIN','-c','android.intent.category.LAUNCHER','-p','com.android.chrome');
  await sleep(2300);
  forward='tcp:'+adb('forward','tcp:0','localabstract:chrome_devtools_remote');
  const browser=await chromium.connectOverCDP('http://127.0.0.1:'+forward.slice(4),{timeout:20000});
  report.chrome=browser.version();
  page=await browser.contexts()[0].newPage();
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text())});
  page.setDefaultTimeout(60000);
  await page.goto(server.resolvedUrls.local[0]+'?touch=1');
  await page.waitForFunction(()=>window.__game?.state==='menu');
  if(await page.evaluate(()=>!!localStorage.getItem('litecity.save.v1')))throw Error('Origin already has saves. Retry with a fresh port');
  const session=await page.context().newCDPSession(page);
  const waitDriving=()=>page.waitForFunction(()=>__game.state==='playing'&&!!__game.player.inVehicle);
  await page.locator('#btn-new').tap();await waitDriving();
  if(!await page.evaluate(()=>__game.renderer&&navigator.maxTouchPoints>0))throw Error('Requires Android WebGL and touch');
  report.status='running';report.start=new Date().toISOString();
  const start=Date.now();
  let nextResume=300000;
  for(let cycle=0;Date.now()-start<1800000;cycle++){
    await page.evaluate(cycle=>{
      const g=__game,v=g.player.inVehicle;
      g.police.reset();
      g.env.setWeather('storm',true);
      v.repair();
      v.place(cycle%2?-280:-160,cycle%2?310:206,cycle%2?0:-Math.PI/2);
      g.player.followVehicle(0);
      g.peds.populate(true);
      const data=window.sessionSamples={frames:[],inputMs:null,taps:0};
      let last=performance.now();
      const tick=t=>{if(t>last)data.frames.push(t-last);last=t;requestAnimationFrame(tick)};
      requestAnimationFrame(tick);
      document.addEventListener('pointerdown',e=>{
        data.taps++;
        requestAnimationFrame(()=>data.inputMs=performance.now()-e.timeStamp);
      },{once:true,capture:true});
    },cycle);
    const gas=page.locator('#touch-ui button:visible').filter({hasText:/^GAS/});
    const rect=await gas.boundingBox();
    await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:rect.x+rect.width/2,y:rect.y+rect.height/2}]});
    await sleep(4200);
    await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await page.evaluate(()=>{
      const g=__game,v=g.player.inVehicle;
      v.onImpact(11.5,4,10);
      g.police.reset();g.life.park();
    });
    for(const id of ['cafe','ski','boat']){
      assert.ok(await page.evaluate(id=>__game.excursions.start(id),id),'Could not enter '+id);
      await sleep(2900);
      await page.evaluate(()=>{const t=__game.excursions;if(t.isWatercraftActive())t.returnRental();else t.exit()});
    }
    const result=await page.evaluate(()=>{
      const g=__game,s=window.sessionSamples;
      if(!g.life.returnCar())throw Error('Owned car unavailable');
      const fuel=g.player.inVehicle.fuelPct;
      if(!g.saveGame(true))throw Error('Could not save');
      const info=g.renderer.info.memory;
      return {frames:s.frames,heapMB:performance.memory?.usedJSHeapSize/1048576||null,
        voices:g.audio.spatialVoices.filter(v=>v.until>g.audio.ctx?.currentTime).length,
        geometries:info.geometries,textures:info.textures,peds:g.peds.pool.filter(p=>p.active).length,
        inputMs:s.inputMs,resolution:g.dynRes,settings:JSON.parse(localStorage.getItem('litecity.settings.v1')||'{}'),
        width:innerWidth,height:innerHeight,fuel};
    });
    const {frames,...sample}=result;
    report.samples.push({...sample,cycle,elapsed:(Date.now()-start)/1000,frameP95:percentile(frames,.95),frameMax:percentile(frames,1)});
    if(Date.now()-start>=nextResume){
      nextResume+=300000;
      await page.evaluate(()=>{
        window.didBackground=false;
        document.addEventListener('visibilitychange',()=>{window.didBackground=document.hidden},{once:true});
      });
      adb('shell','input','keyevent','KEYCODE_HOME');
      await sleep(4000);
      adb('shell','am','start','-a','android.intent.action.MAIN','-c','android.intent.category.LAUNCHER','-p','com.android.chrome');
      await page.bringToFront();
      await page.waitForFunction(()=>window.didBackground&&!document.hidden&&__game.state==='paused');
      await page.locator('#btn-resume').tap();await waitDriving();
      assert.ok(await page.evaluate(()=>!__game.input.isActionDown('forward')),'Stuck throttle after resume');
      report.resumes++;
    }
    await page.reload();await page.waitForFunction(()=>window.__game?.state==='menu');
    await page.locator('#btn-continue').tap();await waitDriving();
    const loaded=await page.evaluate(()=>__game.player.inVehicle.fuelPct);
    assert.ok(Math.abs(loaded-sample.fuel)<.0002,'Fuel changed on reload');
    write();
  }
  report.early=summary(report.samples.filter(s=>s.elapsed<=300));
  report.late=summary(report.samples.filter(s=>s.elapsed>=1500));
  assert.ok(report.resumes&&report.samples.every(s=>s.inputMs!=null));
  assert.deepEqual(report.errors,[]);
  report.status='completed';
}catch(error){
  if(report.status==='running')report.status='failed';
  report.reason=error.message;
  console.error(report.status,report.reason);
  process.exitCode=report.status==='untested'?2:1;
}finally{
  write();
  await page?.close().catch(()=>{});
  if(forward)try{adb('forward','--remove',forward)}catch{}
  if(reversed)try{adb('reverse','--remove',port)}catch{}
  await server?.close();
  console.log(out+'/report.json');
  process.exit(process.exitCode||0);
}
