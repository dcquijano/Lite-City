// The release build is driven externally. No gameplay state is injected.
import { chromium } from 'playwright';
import { preview } from 'vite';
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const out = process.env.REPORT_DIR || 'release/check-' + Date.now();
mkdirSync(out,{recursive:true});
const server=await preview({preview:{host:'127.0.0.1',port:4189}});
const profiles=['keyboard-webgl','touch-webgl','keyboard-software','touch-software'];
const results=[];
try{
  for(const name of profiles.filter(n=>n.includes(process.argv[2]||''))){
    const touch=name.startsWith('touch'), software=name.endsWith('software');
    const viewport=touch?{width:844,height:390}:{width:1024,height:600};
    const report={name,viewport,device:process.platform+' Chromium'+(touch?' touch emulation':''),actions:[],errors:[],status:'untested'};
    results.push(report);
    let browser,page;
    const log=(s)=>{report.actions.push(s);console.log(name,s)};
    const snap=async s=>{const file=name+'-'+s+'.png';await page.screenshot({path:out+'/'+file,timeout:25000});(report.screenshots??=[]).push(file);log(s)};
    try{
      browser=await chromium.launch({args:software?['--disable-webgl']:['--enable-unsafe-swiftshader']});
      report.browser=browser.version();
      page=await browser.newPage({viewport,hasTouch:touch,reducedMotion:'reduce'});
      page.setDefaultTimeout(30000);
      page.on('pageerror',e=>report.errors.push(e.stack));
      page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text())});
      page.on('response',r=>{if(r.status()>=400)report.errors.push(r.status()+' '+r.url())});
      page.on('requestfailed',r=>{if(!r.failure()?.errorText.includes('ABORTED'))report.errors.push(r.url())});
      const wait=fn=>page.waitForFunction(fn,null,{timeout:45000});
      const click=async sel=>{const btn=page.locator(sel);if(touch)await btn.tap();else await btn.click()};
      const pad=label=>page.locator('#touch-ui button:visible').filter({hasText:new RegExp('^'+label)});
      const action=async(key,label)=>touch?pad(label).tap():page.keyboard.press(key);
      await page.goto(server.resolvedUrls.local[0]+'?touch='+Number(touch));
      await wait(()=>window.__game?.state==='menu');
      report.renderer=await page.evaluate(()=>window.__game.renderer?'webgl':'software');
      if(!software&&report.renderer!=='webgl'){report.reason='WebGL unavailable';continue}
      assert.equal(report.renderer,software?'software':'webgl');
      report.status='running';
      report.gpu=await page.evaluate(()=>{
        const gl=__game.renderer?.getContext(),ext=gl?.getExtension('WEBGL_debug_renderer_info');
        return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):null;
      });
      await snap('menu');
      for(let i=0;i<5&&await page.evaluate(()=>__game.opening.car.typeId!=='sedan');i++)await click('#starter-prev');
      await click('#btn-new');
      const inCar=()=>__game.state==='playing'&&__game.player.inVehicle?.typeId==='sedan'&&!__game.vehicles.transition;
      await wait(inCar);
      await snap('start');
      await action('f','EXIT');
      await wait(()=>!__game.player.inVehicle&&!__game.vehicles.transition);
      log('exit');
      const session=await page.context().newCDPSession(page);
      const finger=(type,x,y)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]});
      const hold=async (walk)=>{
        const initial=await page.evaluate(()=>[__game.player.x,__game.player.z]);
        if(touch){
          const rect=await (walk?page.locator('#touch-move'):pad('GAS')).boundingBox();
          const x=rect.x+rect.width*.4,y=rect.y+rect.height*.5;
          await finger('touchStart',x,y);
          if(walk)await finger('touchMove',x,y-35);
        }else await page.keyboard.down('w');
        try{
          await page.waitForFunction(([x,z,d])=>Math.hypot(__game.player.x-x,__game.player.z-z)>d,[...initial,walk ? .12 : 2]);
        }finally{if(touch)await finger('touchEnd');else await page.keyboard.up('w')}
      };
      await hold(true);log('walk');
      await action('f','CAR');await wait(inCar);log('enter sedan');
      await action('v','CAM');await wait(()=>__game.cam.mode==='cockpit');
      log('cockpit');await hold(false);await snap('driving');
      await action('l','LIFE');await click('[data-life="cafe-0"]');
      await wait(()=>__game.excursions.active==='cafe');await snap('cafe');
      await action('e','USE');await wait(()=>!__game.excursions.active);
      await action('l','LIFE');await click('[data-life="garage-0"]');await wait(inCar);log('return to car');
      await action('Escape','PAUSE');await wait(()=>__game.state==='paused');
      const fuel=()=>page.evaluate(()=>__game.player.inVehicle.fuelPct);
      report.fuel=await fuel();
      assert.ok(report.fuel>0&&report.fuel<1,'Fuel must have changed');
      await click('#btn-save');await wait(()=>document.querySelector('#pause-save-status').innerText.includes('Saved'));
      report.storedFuel=await page.evaluate(()=>{
        const save=JSON.parse(localStorage.getItem('litecity.save.v1'));
        return save.economy.vehicles.find(v=>v.uid===save.drivingUid)?.fuel;
      });
      assert.equal(report.storedFuel,report.fuel,'Fuel changed while saving');
      log('saved');
      await page.reload();await wait(()=>window.__game?.state==='menu');
      await click('#btn-continue');await wait(inCar);
      report.loadedFuel=await fuel();
      assert.ok(report.loadedFuel<=report.storedFuel+1e-9 && report.storedFuel-report.loadedFuel<.0001,'Fuel changed after reload');
      await snap('continued');
      assert.deepEqual(report.errors,[]);
      report.status='passed';
    }catch(e){
      if(report.status==='running'||page)report.status='failed';
      report.failure=e.stack;
      console.error(name,e.message.slice(0,320),report.errors.slice(0,2));
      if(page)await snap('failure').catch(()=>{});
    }finally{
      await browser?.close();
      writeFileSync(out+'/report.json',JSON.stringify(results,null,2));
    }
  }
}finally{await server.close()}
console.log(out);
if(!results.length||results.some(r=>r.status!=='passed'))process.exitCode=1;
