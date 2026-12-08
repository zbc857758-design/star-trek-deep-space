import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { federationApproachStage, federationMapGuide, federationServiceStatus, mountFederationService, requestFederationService } from '../src/renderer/federationService.js';

const source=readFileSync(new URL('../src/renderer/combat/CombatSystem.js',import.meta.url),'utf8');
const impl=vm.runInNewContext('({'+source.slice(source.indexOf('  restoreAtSpacedock()'),source.indexOf('  /** 先扣护盾，护盾破后扣舰体'))+'}).restoreAtSpacedock');

const STOCK='earth-space-dock';
function setup() {
  const target={id:STOCK,bodyKey:'earth',def:{kind:'station',role:'friendly',classId:STOCK,dockingPorts:[{}]}};
  const exploration={region:'sol',lifetime:36,fieldwork:{id:'neighbor-1',uploaded:true}};
  const combat={playerHealth:{hull:50,shield:0},playerMaxHealth:{hull:100,shield:60},
    playerShield:{shell:{visible:false}}, _refreshHud(){this.refreshes=(this.refreshes??0)+1;},
    restoreAtSpacedock:impl};
  const docking={docked:{targetId:STOCK,portIndex:0},isDocked:true,entityById:id=>id===target.id?target:null};
  return {exploration,combat,docking,target};
}
test('explicit Earth Spacedock request applies real hull/shield change and refresh; repeat leaves state alone',()=>{
  const c=setup(), save=structuredClone(c.exploration);
  assert.equal(federationServiceStatus(c),'ready');
  assert.deepEqual(c.combat.playerHealth,{hull:50,shield:0}); // rendering status never heals
  assert.equal(requestFederationService(c),'repaired');
  assert.deepEqual(c.combat.playerHealth,{hull:100,shield:60});
  assert.equal(c.combat.playerShield.shell.visible,true);
  assert.equal(requestFederationService(c),'full');
  assert.equal(c.combat.refreshes,1);
  assert.deepEqual(c.exploration,save);
});
test('wrong mode, region, station, undeclared port, fly-by, warp, or an active docking guide cannot repair',()=>{
  for(const change of [
    c=>{c.online=true;}, c=>{c.exploration=null;},
    c=>{c.exploration.region='neighbor';},
    c=>{c.docking.docked.targetId='earth-space-dock-2';}, c=>{c.target.dead=true;},
    c=>{c.target.def.kind='ship';}, c=>{c.target.def.role='enemy';}, c=>{c.target.bodyKey='moon';}, c=>{c.docking.docked.portIndex=6;},
    c=>{c.docking.isDocked=false;},
    c=>{c.blocked=true;}, c=>{c.docking.guide={};},
  ]) {
    const c=setup();
    change(c);
    assert.notEqual(requestFederationService(c),'repaired');
    assert.deepEqual(c.combat.playerHealth,{hull:50,shield:0});
    assert.equal(c.combat.refreshes,undefined);
  }
});
test('button polls current flight status, event rechecks stale state, receipt text stays after refresh',()=>{
  const c=setup(), feedback={};
  const button={addEventListener(_evt,fn){this.click=fn;}};
  const render=mountFederationService({button,feedback,context:()=>c});
  render();
  assert.equal(button.disabled,false);
  c.docking.isDocked=false;
  button.click();
  assert.equal(button.disabled,true);
  assert.equal(c.combat.playerHealth.hull,50);
  c.docking.isDocked=true;
  render();
  button.click();
  render();
  assert.equal(button.disabled,true);
  assert.match(feedback.textContent,/已维修舰体/);
  assert.equal(c.combat.refreshes,1);
});

test('engineering capacity changes max only and stays idempotent',async()=>{
  const {CombatSystem}=await import('../src/renderer/combat/CombatSystem.js');
  const combat={standardPlayerShield:10_000,playerMaxHealth:{shield:10_000,hull:10_000},
    playerHealth:{shield:2540,hull:8750},_refreshHud(){}};
  const tune=CombatSystem.prototype.setExplorationShieldFactor.bind(combat);
  for(let i=0;i<100;i++)tune(1.10);
  assert.deepEqual(combat.playerMaxHealth,{shield:11_000,hull:10_000});
  assert.deepEqual(combat.playerHealth,{shield:2540,hull:8750});
  tune(1.5);
  assert.equal(combat.playerMaxHealth.shield,11_000);
});

test('map guide selects only the live original friendly Earth dock; no navigation writes',()=>{
  const c=setup();
  c.docking.isDocked=false;
  const original=c.target;
  const ships=[{...original,id:'earth-space-dock-2'},{...original,dead:true},original];
  const snapshot=structuredClone(ships);
  assert.deepEqual(federationMapGuide(c,ships),{state:'ready',index:2});
  assert.deepEqual(ships,snapshot);
  assert.deepEqual(federationMapGuide(c,ships.slice(0,2)),{state:'unavailable',index:-1});
  const wrongEarth={...original,bodyKey:'moon'};
  const hostile={...original,def:{...original.def,role:'enemy'}};
  for (const bad of [wrongEarth,hostile]) {
    assert.deepEqual(federationMapGuide(c,[bad]),{state:'unavailable',index:-1});
  }
  assert.equal(federationMapGuide({...c,exploration:null},ships).state,'unavailable');
  assert.equal(federationMapGuide({...c,online:true},ships).state,'unavailable');
  assert.equal(federationMapGuide({...c,exploration:{region:'neighbor'}},ships).state,'return');
  assert.equal(federationMapGuide({...c,blocked:true},ships).state,'busy');
});

test('arrival hints distinguish the outer stand-off from the actual docking range',()=>{
  const c=setup();
  c.target.pos=[0,0,0]; c.target.def.length_m=5795;
  assert.equal(federationApproachStage(c,c.target,[0,0,3000],5000),'berthed');
  c.docking.isDocked=false;
  assert.equal(federationApproachStage(c,c.target,[0,0,5000],5000),'in-range');
  assert.equal(federationApproachStage(c,c.target,[0,0,5000.01],5000),'rendezvous');
  assert.equal(federationApproachStage(c,c.target,[0,0,47340],5000),'rendezvous');
  assert.equal(federationApproachStage(c,c.target,[0,0,802390],5000),'far');
  c.docking.isApproaching=true;
  assert.equal(federationMapGuide(c,[c.target]).state,'busy');
});
