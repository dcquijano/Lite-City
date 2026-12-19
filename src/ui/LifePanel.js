import { ramps } from '../world/Underground.js';
import { venues, rentals } from '../world/Excursions.js';
import { CALL_FEE, CARE_HP } from '../ai/EmergencyManager.js';
import { bindingLabel } from '../core/Input.js';
import { DIVE_SITES } from '../world/Waterways.js';
import { BAR, CLUB, PIER } from '../world/BeachClub.js';
import { uiIcon } from './icons.js';

export function renderCityLife(game,pane) {
  const {life,player}=game, s=life.state;
  const mood=Math.round(s.happiness), bond=Math.round(s.bond);
  const pair=s.together;
  const e=bindingLabel('interact'),dance=bindingLabel('dance');
  const locked=!life.canTravel;
  pane.innerHTML=`
    <section class="life-head">
      <div><div class="mission-place">Your wife &nbsp; / &nbsp; ${pair?'With you':'At home'}</div>
        <h2>Lia</h2><p>${s.dates} dates together</p></div>
      <div class="life-meters">
        <label>Happiness <b>${mood}%</b><progress max="100" value="${mood}"></progress></label>
        <label>Relationship <b>${bond}%</b><progress max="100" value="${bond}"></progress></label>
      </div>
      <button class="btn inline primary" type="button" data-life="invite">${uiIcon('heart')}${pair?'Say goodbye':'Invite Lia'}</button>
    </section>
    <div class="life-guide">${locked?'Finish your mission and lose any wanted level to travel.':('On foot, press '+dance+' to dance or '+e+' to interact. '+(pair?'Lia will follow you and ride along.':'Invite Lia to go on a date.'))}</div>
    <div class="life-grid"></div>`;
  pane.querySelector('[data-life="invite"]').onclick=()=>{game.resume();life.invite();};
  const [destinations]=pane.querySelectorAll('.life-grid');
  function tile(parent,key,title,desc,buttons) {
    const item=document.createElement('article');
    item.className='life-card';
    item.innerHTML='<h3>'+title+'</h3><p>'+desc+'</p><div></div>';
    const actions=item.querySelector('div');
    for(const [label,fn,disabled] of buttons) {
      const button=document.createElement('button');
      button.className='btn inline';
      button.type='button';
      button.dataset.life=key+'-'+actions.childElementCount;
      button.textContent=label;
      button.disabled=!!disabled;
      button.onclick=()=>{
        game.audio.click();
        if(fn()===false)button.textContent='Road busy · Retry';
      };
      actions.appendChild(button);
    }
    parent.appendChild(item);
  }
  if(game.excursions){
    const trips=game.excursions;
    if(game.director&&game.renderer)tile(destinations,'director','Director replay','Replay the last moments · Orbit, slow down or take a photo',[
      ['Watch',()=>game.director.start(),game.director.frames.length<2||trips.active&&trips.indoor]]);
    tile(destinations,'ramps','Underground parking',game.economy?.vehicles?.some(v=>v.underground)?'Your vehicle is in B1 · Enter on foot':'Stop in your car at a ramp and use '+e+' · Park in the teal bay with '+bindingLabel('vehicle'),ramps.map(r=>[r.label,()=>{
      game.waypoint={...r};game.resume();
    },locked]));
    tile(destinations,'course','Sedan test course','Curb, grade, jump and bridge · '+bindingLabel('vehicle')+' resets the sedan',[
      ['Suspension',()=>trips.start('course',{vertical:true}),locked],
      ['Level chassis',()=>trips.start('course',{vertical:false}),locked]]);
    if(game.harbor){
      const h=game.harbor;
      tile(destinations,'lantern','Lantern Hill · Freight',h.story.notice+' Pick up a job at the Marina noticeboard. Use the bridge at the west waterfront or take the ferry.',[
        ['Notice GPS',()=>h.gps('launch'),locked],['Ferry GPS',()=>h.gps('ferry'),locked],
        ['Village GPS',()=>h.gps(h.story.destination),locked],['Meet Tomas & Lia',()=>h.meeting(),locked]]);
    }
    for(const [id,title] of Object.entries(rentals))
      tile(destinations,'rental-'+id,title,'Free rental · Return with USE',[
        ['Start',()=>trips.start(id),locked]
      ]);
    for(const [id,[title,price]] of Object.entries(venues)){
      const owned=trips.owned.has(id);
      tile(destinations,id,title,'Earn $'+Math.round(price*.05)+' per completed mission',[
        ['Visit',()=>trips.start(id),locked],
        ['GPS',()=>{game.waypoint={...trips.entrances[id]};game.resume();},locked||!trips.entrances[id]],
        [owned?'Owned':'Buy $'+price,()=>{trips.buy(id);renderCityLife(game,pane);},locked||owned||game.economy.cash<price]
      ]);
    }
  }
  if(game.services)tile(destinations,'dispatch','Emergency shifts','Stop near the GPS marker for four seconds within 150 seconds · $350',[
    ['Firefighter',()=>game.services.start('firetruck'),locked],
    ['Paramedic',()=>game.services.start('ambulance'),locked]
  ]);
  const ferry = game.mission?.def('lastferry');
  if (ferry && game.mission.isBonusUnlocked(ferry)) {
    const ferryDone = !!game.mission.prog('lastferry').completed;
    tile(destinations, 'lastferry', 'Bayside Dock · Last Ferry',
      ferryDone ? 'Bonus rescue complete · Replay from Marina Pier' : 'Dock contact waiting at Marina Pier · $' + ferry.reward, [
        ['GPS', () => { game.waypoint = { ...ferry.start }; game.resume(); game.hud.toast('Route to Marina Dock', 'good', 1400); }],
        [ferryDone ? 'Replay' : 'Mark Dock', () => { if (game.mission.selectReplay('lastferry')) { game.resume(); game.hud.toast('Last Ferry marked at Marina Pier', 'good', 1500); } }, locked],
      ]);
  }
  const problem = game.emergency.callProblem;
  tile(destinations,'ambulance','Ambulance',
    `Wait by a city street for up to +${CARE_HP} HP. $${game.mission?.freeCare ? 0 : CALL_FEE} after treatment.`,[
      [problem || 'Call ambulance',()=>{game.resume();game.emergency.call();},!!problem],
    ]);
  for(const [id,title,desc,place] of [
    ...DIVE_SITES.map(site=>[site.id,site.name,game.city.dives.found.has(site.id) ?
      'Relic recovered · Dive again' : 'Dive to 30 m · Find the golden relic',site]),
    ['club','Happiness','Beach dance floor · Live DJ',CLUB],
    ['bar','Juice bar',pair?'Two mango coolers · $20':'Mango cooler · $10',{x:BAR.x,z:BAR.z-1.6}],
    ['pier','Marina pier',pair?'Watch the sunset together':'Take in the sunset',PIER],
  ]) {
    tile(destinations,id,title,desc,[
      ['Visit',()=>life.arrive(place),locked],
      ['GPS',()=>{game.waypoint={...place};game.resume();game.hud.toast('Route to '+title,'good',1400);}],
    ]);
  }
  tile(destinations,'bus','Bus depot','Pick up a city bus',[
    ['Drive bus',()=>life.driveBus(),locked],
  ]);
  tile(destinations,'garage','Your car',life.ownCar?.type.name || player.inVehicle?.type.name || 'Visit the garage for repairs',[
    ['Return to car',()=>life.returnCar(),locked || !life.ownCar],
  ]);
}
