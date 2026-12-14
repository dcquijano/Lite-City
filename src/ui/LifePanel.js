import { bindingLabel } from '../core/Input.js';
import { BAR, CLUB, PIER } from '../world/BeachClub.js';
import { fmtMoney } from '../utils/math.js';
import { uiIcon } from './icons.js';

export function renderCityLife(game,pane) {
  const {life,mission,player}=game, s=life.state;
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
    <div class="life-grid"></div>
    <div class="mission-place life-title">Rival races &nbsp; / &nbsp; ${player.inVehicle?'Two opponents · $1,500 win bonus':'Enter a vehicle to race'}</div>
    <div class="life-grid"></div>`;
  pane.querySelector('[data-life="invite"]').onclick=()=>{game.resume();life.invite();};
  const [destinations,races]=pane.querySelectorAll('.life-grid');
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
  for(const [id,title,desc,place] of [
    ['club','Happiness','Beach dance floor · Live DJ',CLUB],
    ['bar','Juice bar',pair?'Two mango coolers · $20':'Mango cooler · $10',{x:BAR.x,z:BAR.z-1.6}],
    ['pier','Marina pier',pair?'Watch the sunset together':'Take in the sunset',PIER],
  ]) {
    tile(destinations,id,title,desc,[
      ['Visit',()=>life.arrive(place),locked],
      ['GPS',()=>{game.waypoint={...place};game.resume();game.hud.toast('Route to '+title,'good',1400);}],
    ]);
  }
  tile(destinations,'bus','Coastliner 02','Waterfront · Six stops · $1,800',[
    ['Drive bus',()=>life.driveBus(),locked],['Start route',()=>life.driveBus(true),locked],
  ]);
  tile(destinations,'garage','Your car',life.ownCar?.type.name || player.inVehicle?.type.name || 'Visit the garage for repairs',[
    ['Return to car',()=>life.returnCar(),locked || !life.ownCar],
  ]);
  for(const d of mission.defs.filter(d=>d.rivals)) {
    const pr=mission.prog(d.id);
    tile(races,d.id,d.name,fmtMoney(d.reward)+' · '+(pr.wins||0)+' wins'+(pr.best?' · Best '+pr.best+'s':''),[
      ['Race',()=>mission.travelTo(d),locked || !player.inVehicle?.isDrivable],
    ]);
  }
}
