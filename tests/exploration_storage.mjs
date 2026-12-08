import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { PROFILES } from '../src/shared/planet/profiles.js';
import { createExplorationStore } from '../src/main/explorationStorage.js';
import { replaceJson } from '../src/main/worldStorage.js';

const inRange = key => {
  const { orbitPos_m:p, radius_m:r } = PROFILES[key];
  return [p[0] + 1.5*r + 80000,p[1],p[2]];
};
function sample(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'exp-save-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const ships = path.join(root,'ships');
  fs.mkdirSync(ships);
  fs.writeFileSync(path.join(ships,'index.json'),'free-mode-bytes');
  return root;
}
test('scan is location gated, then uploads once aboard without moving the checkpoint',t=>{
  const root=sample(t);
  const s=createExplorationStore(root);
  assert.equal(s.open().lifetime,0);
  assert.throws(()=>s.execute('scan',inRange('earth')),/月球/);
  assert.throws(()=>s.execute('upload',inRange('earth')),/没有/);
  assert.equal(s.execute('scan',inRange('moon')).lifetime,0);
  assert.deepEqual(createExplorationStore(root).open().checkpoint,inRange('moon'));
  assert.throws(()=>s.execute('upload',[NaN,0,0]),/状态/);
  for(let i=0;i<100;i++) assert.equal(s.execute('upload',inRange('moon')).lifetime,12);
  assert.deepEqual(s.open().checkpoint,inRange('moon'));
  assert.equal(createExplorationStore(root).open().uploaded,true);
  assert.equal(fs.readFileSync(path.join(root,'ships','index.json'),'utf8'),'free-mode-bytes');
});
test('failed write preserves pending research and does not partially reward',t=>{
  const root=sample(t);
  let fail=false;
  const s=createExplorationStore(root,{write:(f,d)=>{
    if(fail) throw new Error('injected write');
    replaceJson(f,d);
  }});
  s.open(); s.execute('scan',inRange('moon'));
  fail=true;
  assert.throws(()=>s.execute('upload',inRange('earth')),/injected/);
  const recovered=createExplorationStore(root);
  assert.equal(recovered.open().surveyed,true);
  assert.equal(recovered.open().lifetime,0);
  assert.equal(recovered.execute('upload',inRange('earth')).lifetime,12);
});
test('invalid/corrupt saves are not silently overwritten',t=>{
  const root=sample(t);
  const s=createExplorationStore(root);
  s.open();
  const file=path.join(root,'exploration','campaign-v1.json');
  fs.writeFileSync(file,'{broken');
  assert.throws(()=>s.open());
  assert.equal(fs.readFileSync(file,'utf8'),'{broken');
});

test('v1 migration keeps its balance and writes a stable deterministic discovery', async t=>{
  const { surveySite } = await import('../src/shared/exploration/generator.js');
  const root=sample(t);
  const file=path.join(root,'exploration','campaign-v1.json');
  const v1={version:1,campaignId:'12345678-0000-4000-8000-0000000000ab',surveyed:true,
    ledger:[{id:'moon-orbital-survey',amount:12}],checkpoint:inRange('earth')};
  replaceJson(file,v1);
  const s=createExplorationStore(root);
  const next=s.open();
  assert.equal(next.lifetime,12);
  assert.equal(next.universe.seed,0x12345678);
  assert.equal(next.universe.generation,1);
  assert.equal(next.site.signature,null);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root,'exploration','campaign-pre-v2.json'))),v1);
  assert.deepEqual(createExplorationStore(root).open(),next);
  assert.deepEqual(surveySite(next.universe).orbitPos_m,next.site.orbitPos_m);
  assert.notDeepEqual(surveySite({...next.universe,seed:5}).orbitPos_m,next.site.orbitPos_m);
  assert.throws(()=>s.execute('scan-site',inRange('earth')),/深空/);
  assert.throws(()=>s.execute('scan-site',[NaN,0,0]),/深空/);
  const surveyed=s.execute('scan-site',next.site.orbitPos_m);
  assert.equal(surveyed.siteSurveyed,true);
  assert.match(surveyed.site.signature,/频|极化/);
  assert.equal(surveyed.lifetime,12);
  assert.deepEqual(createExplorationStore(root).open(),surveyed);
  assert.deepEqual(s.execute('scan-site',next.site.orbitPos_m),surveyed);
});
test('failed migration retains original bytes and can retry',t=>{
  const root=sample(t);
  const f=path.join(root,'exploration','campaign-v1.json');
  const v1={version:1,campaignId:'fedcba98-0000-4000-8000-0000000000ab',surveyed:false,ledger:[],checkpoint:null};
  replaceJson(f,v1);
  const before=fs.readFileSync(f,'utf8');
  const fail=createExplorationStore(root,{write:(name,state)=>{
    if (name===f) throw new Error('injected migration');
    replaceJson(name,state);
  }});
  assert.throws(()=>fail.open(),/injected migration/);
  assert.equal(fs.readFileSync(f,'utf8'),before);
  assert.equal(createExplorationStore(root).open().universe.seed,0xfedcba98);
});

test('20 fixed seeds preserve the current generator fingerprint over 100 repetitions',async()=>{
  const { createHash }=await import('node:crypto');
  const { surveySite }=await import('../src/shared/exploration/generator.js');
  const namespace='12345678-0000-4000-8000-0000000000ab';
  const digest=()=>{
    const sites=Array.from({length:20},(_,i)=>surveySite({namespace,seed:(i*2654435761)>>>0,generation:1}));
    assert.equal(new Set(sites.map(x=>x.id)).size,1,'ID belongs to the namespace and slot, never to generation randomness');
    assert.equal(new Set(sites.map(x=>x.orbitPos_m.join(','))).size,20);
    return createHash('sha256').update(JSON.stringify(sites)).digest('hex');
  };
  for(let i=0;i<100;i++) assert.equal(digest(),'10db6c28337c172d6902d656c002812c45d51c41196203a6ab550575847b219e');
});

function prepared(root, options) {
  const store=createExplorationStore(root,options);
  store.open();
  store.execute('scan',inRange('moon'));
  const atEarth=store.execute('upload',inRange('earth'));
  return {store,state:store.execute('scan-site',atEarth.site.orbitPos_m)};
}
const sampleOrbit=planet=>planet.orbitPos_m.map((x,i)=>x+(i===0 ? 1.5*planet.radius_m+80_000 : 0));

test('neighbor frame gates, local scan, restart and one upload keyed to stable planet',t=>{
  const root=sample(t);
  const {store:s,state}=prepared(root);
  const sys=state.neighbor, p=sampleOrbit(sys.planet);
  assert.throws(()=>s.execute('scan-neighbor',p),/邻星系/);
  assert.throws(()=>s.execute('jump-out',state.site.orbitPos_m),/航点/);
  assert.deepEqual(s.execute('jump-out',sys.departure.orbitPos_m).checkpoint,sys.arrival);
  assert.throws(()=>s.execute('scan-neighbor',sys.arrival),/安全测绘/);
  assert.throws(()=>s.execute('scan-neighbor',sys.planet.orbitPos_m),/安全测绘/);
  assert.deepEqual(s.execute('scan-neighbor',p).fieldwork,{id:sys.planet.id,uploaded:false});
  assert.equal(s.execute('scan-neighbor',p).lifetime,12);
  const reload=createExplorationStore(root);
  assert.deepEqual(reload.open().checkpoint,sys.arrival);
  assert.throws(()=>reload.execute('upload-neighbor',[NaN,0,0]),/状态/);
  assert.deepEqual(reload.execute('upload-neighbor',p).fieldwork,{id:sys.planet.id,uploaded:true});
  assert.equal(reload.open().region,sys.id);
  assert.deepEqual(reload.open().checkpoint,sys.arrival);
  assert.deepEqual(reload.execute('jump-home',sys.returnGate.orbitPos_m).checkpoint,sys.homeArrival);
  for(let i=0;i<100;i++) assert.equal(createExplorationStore(root).execute('upload-neighbor',inRange('earth')).lifetime,36);
  assert.equal(fs.readFileSync(path.join(root,'ships','index.json'),'utf8'),'free-mode-bytes');
});

test('failed neighbor upload leaves pending data and no credit; foreign receipt fails closed',t=>{
  const root=sample(t);
  let fail=false;
  const {store:s,state}=prepared(root,{write:(f,d)=>{
    if(fail)throw new Error('injected neighbor save');
    replaceJson(f,d);
  }});
  const sys=state.neighbor;
  s.execute('jump-out',sys.departure.orbitPos_m);
  s.execute('scan-neighbor',sampleOrbit(sys.planet));
  s.execute('jump-home',sys.returnGate.orbitPos_m);
  fail=true;
  assert.throws(()=>s.execute('upload-neighbor',inRange('earth')),/injected/);
  const recovered=createExplorationStore(root);
  assert.equal(recovered.open().fieldwork.uploaded,false);
  assert.equal(recovered.open().lifetime,12);
  assert.equal(recovered.execute('upload-neighbor',inRange('earth')).lifetime,36);
  const file=path.join(root,'exploration','campaign-v1.json');
  const forged=JSON.parse(fs.readFileSync(file,'utf8'));
  forged.fieldwork.receipt.id='another-world';
  replaceJson(file,forged);
  const raw=fs.readFileSync(file,'utf8');
  assert.throws(()=>recovered.open(),/科研档案无效/);
  assert.equal(fs.readFileSync(file,'utf8'),raw);
});

test('first shield engineering purchase spends balance once but preserves lifetime recognition',t=>{
  const root=sample(t);
  const earth=PROFILES.earth;
  const orbit=earth.orbitPos_m.map((x,i)=>x+(i===0 ? earth.radius_m+400_000 : 0));
  const action='install-shield-upgrade';
  const {store:s,state}=prepared(root);
  assert.throws(()=>s.execute(action,orbit),/解锁/);
  s.execute('jump-out',state.neighbor.departure.orbitPos_m);
  s.execute('scan-neighbor',sampleOrbit(state.neighbor.planet));
  s.execute('jump-home',state.neighbor.returnGate.orbitPos_m);
  const earned=s.execute('upload-neighbor',inRange('earth'));
  assert.equal(earned.lifetime,36); assert.equal(earned.balance,36);
  assert.throws(()=>s.execute(action,inRange('earth')),/轨道船坞/);
  assert.equal(s.open().shieldUpgrade,false);
  const upgraded=s.execute(action,orbit);
  assert.equal(upgraded.lifetime,36);
  assert.equal(upgraded.balance,12);
  assert.equal(upgraded.shieldUpgrade,true);
  const file=path.join(root,'exploration','campaign-v1.json');
  const raw=fs.readFileSync(file,'utf8');
  for(let i=0;i<100;i++) assert.deepEqual(createExplorationStore(root).execute(action,orbit),upgraded);
  assert.equal(fs.readFileSync(file,'utf8'),raw);
  const tampered=JSON.parse(raw);
  tampered.engineering.cost=0;
  replaceJson(file,tampered);
  assert.throws(()=>s.open(),/船坞升级档案无效/);
  assert.equal(fs.readFileSync(path.join(root,'ships','index.json'),'utf8'),'free-mode-bytes');
});

test('an interrupted engineering save neither installs nor spends',t=>{
  const root=sample(t);
  let fail=false;
  const {store:s,state}=prepared(root,{write:(f,d)=>{
    if(fail)throw new Error('simulated power loss');
    replaceJson(f,d);
  }});
  s.execute('jump-out',state.neighbor.departure.orbitPos_m);
  s.execute('scan-neighbor',sampleOrbit(state.neighbor.planet));
  s.execute('jump-home',state.neighbor.returnGate.orbitPos_m);
  s.execute('upload-neighbor',inRange('earth'));
  const earth=PROFILES.earth, orbit=earth.orbitPos_m.map((x,i)=>x+(i===0 ? earth.radius_m+400_000 : 0));
  fail=true;
  assert.throws(()=>s.execute('install-shield-upgrade',orbit),/power loss/);
  assert.equal(s.open().balance,36);
  assert.equal(s.open().shieldUpgrade,false);
});

test('third deterministic system unlocks after the first survey; its gates, checkpoint and return stay independent',async t=>{
  const {frontierSystem}=await import('../src/shared/exploration/generator.js');
  const root=sample(t);
  const {store:s,state}=prepared(root);
  const arc=frontierSystem(state.universe), near=state.neighbor;
  assert.notEqual(arc.id,near.id);
  assert.notDeepEqual(arc.arrival,near.arrival);
  assert.equal(s.open().frontier,null);
  assert.throws(()=>s.execute('jump-frontier',arc.departure.orbitPos_m),/解锁/);
  s.execute('jump-out',near.departure.orbitPos_m);
  s.execute('scan-neighbor',sampleOrbit(near.planet));
  s.execute('jump-home',near.returnGate.orbitPos_m);
  const visible=s.execute('upload-neighbor',inRange('earth'));
  assert.deepEqual(visible.frontier,arc);
  assert.throws(()=>s.execute('jump-frontier',near.departure.orbitPos_m),/跃迁航点/);
  const away=s.execute('jump-frontier',arc.departure.orbitPos_m);
  assert.equal(away.region,arc.id);
  assert.equal(away.frontierVisited,true);
  assert.match(arc.name,/^SR-02-[0-9]{4}$/);
  assert.deepEqual(away.checkpoint,arc.arrival);
  assert.throws(()=>s.execute('scan-neighbor',sampleOrbit(arc.planet)),/邻星系/);
  assert.throws(()=>s.execute('jump-home',near.returnGate.orbitPos_m),/跃迁航点/);
  const reboot=createExplorationStore(root);
  assert.deepEqual(reboot.open(),away);
  const home=reboot.execute('jump-home',arc.returnGate.orbitPos_m);
  assert.equal(home.region,'sol');
  assert.equal(home.frontierVisited,true);
  assert.equal(home.lifetime,36);
  assert.deepEqual(home.checkpoint,arc.homeArrival);
  assert.deepEqual(s.open(),home);
  assert.equal(fs.readFileSync(path.join(root,'ships','index.json'),'utf8'),'free-mode-bytes');
});

test('only a local in-range patrol scan adds a durable encounter note, not contribution or naming',async t=>{
  const {encounterSites}=await import('../src/shared/exploration/encounters.js');
  const root=sample(t);
  const s=createExplorationStore(root), idle=s.open();
  const ruins=encounterSites(idle.universe,'sol').find(p=>p.kind==='ruins');
  const action='discover-encounter';
  assert.deepEqual(idle.encounters,[]);
  assert.throws(()=>s.execute(action,{id:ruins.id,position:[0,0,0]}),/信号范围/);
  const visit=s.execute(action,{id:ruins.id,position:ruins.orbitPos_m});
  assert.deepEqual(visit.encounters,[{id:ruins.id,kind:'ruins',status:'discovered'}]);
  assert.equal(visit.lifetime,0); assert.equal(visit.frontierVisited,false);
  const file=path.join(root,'exploration','campaign-v1.json');
  const bytes=fs.readFileSync(file,'utf8');
  const reload=createExplorationStore(root);
  assert.deepEqual(reload.open(),visit);
  assert.deepEqual(reload.execute(action,{id:ruins.id,position:ruins.orbitPos_m}),visit);
  assert.equal(fs.readFileSync(file,'utf8'),bytes);
});

test('Q tests the scan-gated answer and withdrawal separately; repeat and failed answers do not change the ledger', async t=>{
  const {frontierSystem}=await import('../src/shared/exploration/generator.js');
  const {encounterSites}=await import('../src/shared/exploration/encounters.js');
  const root=sample(t), store=createExplorationStore(root);
  const initial=store.open();
  let seed=0, q;
  for (; seed<4096; seed++) {
    const universe={...initial.universe,seed};
    q=encounterSites(universe,frontierSystem(universe).id).find(e=>e.kind==='anomaly');
    if (q) break;
  }
  assert.ok(q);
  const file=path.join(root,'exploration','campaign-v1.json');
  const saved=JSON.parse(fs.readFileSync(file,'utf8'));
  saved.universe.seed=seed;
  replaceJson(file,saved);
  store.execute('scan',inRange('moon'));
  const start=store.execute('upload',inRange('earth'));
  const {neighbor}=store.execute('scan-site',start.site.orbitPos_m);
  store.execute('jump-out',neighbor.departure.orbitPos_m);
  store.execute('scan-neighbor',sampleOrbit(neighbor.planet));
  store.execute('jump-home',neighbor.returnGate.orbitPos_m);
  const {frontier}=store.execute('upload-neighbor',inRange('earth'));
  store.execute('jump-frontier',frontier.departure.orbitPos_m);
  const decide=(choice,p=q.orbitPos_m)=>store.execute('resolve-q',{id:q.id,choice,position:p});
  assert.throws(()=>decide('repeat-a'),/先在当地扫描/);
  const open=store.execute('discover-encounter',{id:q.id,position:q.orbitPos_m});
  assert.equal(open.encounters[0].outcome,undefined);
  const snapshot=fs.readFileSync(file,'utf8');
  assert.throws(()=>decide('repeat-b'),/第二轮/);
  assert.throws(()=>decide('repeat-a',frontier.arrival),/信号范围/);
  assert.equal(fs.readFileSync(file,'utf8'),snapshot);
  const solution=decide('repeat-a');
  assert.equal(solution.encounters[0].outcome,'decoded');
  const solvedBytes=fs.readFileSync(file,'utf8');
  assert.deepEqual(decide('withdraw'),solution);
  assert.equal(fs.readFileSync(file,'utf8'),solvedBytes);
  assert.deepEqual(createExplorationStore(root).open(),solution);
  fs.writeFileSync(file,snapshot);
  const withdrew=decide('withdraw',frontier.arrival);
  assert.equal(withdrew.encounters[0].outcome,'withdrawn');
  assert.equal(withdrew.balance,open.balance);
  assert.equal(withdrew.lifetime,open.lifetime);
  assert.equal(withdrew.frontierVisited,true);
  assert.deepEqual(createExplorationStore(root).open(),withdrew);
  const invalid=JSON.parse(fs.readFileSync(file,'utf8'));
  invalid.encounters[0].outcome='winner-credits';
  replaceJson(file,invalid);
  assert.throws(()=>store.open(),/巡航发现档案无效/);
});

test('distress relay requires first scan then a distinct local site; recovery and retreat are durable, exclusive, unrewarded',async t=>{
  const {distressRelay,encounterSites}=await import('../src/shared/exploration/encounters.js');
  const root=sample(t);
  let fail=false;
  const {store:s,state}=prepared(root,{write:(f,d)=>{
    if (fail) throw new Error('injected write');
    replaceJson(f,d);
  }});
  const near=state.neighbor;
  const signal=encounterSites(state.universe,near.id)[0];
  const recover=(position,choice='recover')=>s.execute('resolve-distress',{id:signal.id,choice,position});
  assert.throws(()=>recover(signal.orbitPos_m),/先在当地扫描/);
  assert.equal(distressRelay(state.universe,near.id,undefined),null);
  s.execute('jump-out',near.departure.orbitPos_m);
  assert.throws(()=>recover(near.arrival),/先在当地扫描/);
  const first=s.execute('discover-encounter',{id:signal.id,position:signal.orbitPos_m});
  const receipt=first.encounters[0], relay=distressRelay(first.universe,near.id,receipt);
  assert.equal(distressRelay(first.universe,'sol',receipt),null);
  assert.notEqual(signal.id,relay.id);
  assert.ok(Math.hypot(...relay.orbitPos_m.map((n,i)=>n-signal.orbitPos_m[i]))>10_000_000);
  assert.deepEqual(distressRelay(structuredClone(first.universe),near.id,structuredClone(receipt)),relay);
  assert.throws(()=>s.execute('discover-encounter',{id:relay.id,position:relay.orbitPos_m}),/信号范围/);
  const file=path.join(root,'exploration','campaign-v1.json');
  const unfinished=fs.readFileSync(file,'utf8');
  assert.throws(()=>recover(signal.orbitPos_m),/中继现场/);
  assert.throws(()=>recover([Infinity,0,0]),/中继现场/);
  assert.throws(()=>recover(relay.orbitPos_m,'invalid'),/不是有效/);
  assert.equal(fs.readFileSync(file,'utf8'),unfinished);
  fail=true;
  assert.throws(()=>recover(relay.orbitPos_m),/injected/);
  assert.deepEqual(createExplorationStore(root).open().encounters,[receipt]);
  fail=false;
  s.execute('jump-home',near.returnGate.orbitPos_m);
  assert.throws(()=>recover(relay.orbitPos_m),/先在当地扫描/);
  s.execute('jump-out',near.departure.orbitPos_m);
  const recovered=recover(relay.orbitPos_m);
  assert.deepEqual(recovered.encounters,[{...receipt,outcome:'recovered'}]);
  assert.deepEqual(recovered,createExplorationStore(root).open());
  assert.deepEqual(recover(near.arrival,'withdraw'),recovered);
  fs.writeFileSync(file,unfinished);
  const withdrew=recover(near.arrival,'withdraw');
  assert.deepEqual(withdrew.encounters,[{...receipt,outcome:'withdrawn'}]);
  assert.deepEqual(recover(relay.orbitPos_m),withdrew);
  assert.deepEqual(withdrew,createExplorationStore(root).open());
  for(const outcome of [recovered,withdrew]){
    assert.equal(outcome.lifetime,first.lifetime);
    assert.equal(outcome.fieldwork,first.fieldwork);
    assert.equal(outcome.frontier,first.frontier);
  }
  const invalid=JSON.parse(unfinished);
  invalid.encounters[0].outcome='decoded';
  fs.writeFileSync(file,JSON.stringify(invalid));
  assert.throws(()=>createExplorationStore(root).open(),/巡航发现档案无效/);
});

test('ruins require three distinct in-range bearings in any order; partial, complete and withdrawn saves stay distinct',async t=>{
  const {encounterSites,ruinsObservations}=await import('../src/shared/exploration/encounters.js');
  const root=sample(t);
  let fail=false;
  const s=createExplorationStore(root,{write:(file,data)=>{
    if (fail) throw Error('injected write');
    replaceJson(file,data);
  }});
  const initial=s.open();
  const ruin=encounterSites(initial.universe,'sol').find(p=>p.kind==='ruins');
  const command=(choice,view,p=view?.orbitPos_m)=>s.execute('survey-ruins',
    {id:ruin.id,choice,waypoint:view?.id,position:p});
  assert.deepEqual(ruinsObservations(initial.universe,'sol',undefined),[]);
  assert.throws(()=>command('withdraw'),/先在太阳系扫描/);
  const found=s.execute('discover-encounter',{id:ruin.id,position:ruin.orbitPos_m});
  const receipt=found.encounters[0];
  const [a,b,c]=ruinsObservations(initial.universe,'sol',receipt);
  const dist=(u,v)=>Math.hypot(...u.orbitPos_m.map((n,i)=>n-v.orbitPos_m[i]));
  assert.ok(dist(a,b)>25_000_000 && dist(a,c)>25_000_000 && dist(b,c)>25_000_000);
  assert.deepEqual(ruinsObservations(initial.universe,'wrong-system',receipt),[]);
  assert.throws(()=>command('sample',a,b.orbitPos_m),/观测位范围/);
  assert.throws(()=>command('sample',a,[null,0,0]),/观测位范围/);
  const first=command('sample',b);
  assert.deepEqual(first.encounters,[{...receipt,surveyMask:2}]);
  const file=path.join(root,'exploration','campaign-v1.json');
  const bytes=fs.readFileSync(file,'utf8');
  assert.deepEqual(command('sample',b),first);
  assert.equal(fs.readFileSync(file,'utf8'),bytes);
  assert.deepEqual(createExplorationStore(root).open(),first);
  fail=true;
  assert.throws(()=>command('sample',c),/injected/);
  assert.equal(fs.readFileSync(file,'utf8'),bytes);
  fail=false;
  assert.deepEqual(command('sample',c).encounters,[{...receipt,surveyMask:6}]);
  const complete=command('sample',a);
  assert.deepEqual(complete.encounters,[{...receipt,surveyMask:7,outcome:'charted'}]);
  assert.deepEqual(command('withdraw'),complete);
  assert.deepEqual(createExplorationStore(root).open(),complete);
  fs.writeFileSync(file,bytes);
  const withdrawn=command('withdraw',b,[0,0,0]);
  assert.deepEqual(withdrawn.encounters,[{...receipt,surveyMask:2,outcome:'withdrawn'}]);
  assert.deepEqual(command('sample',c),withdrawn);
  assert.equal(complete.lifetime,found.lifetime);
  assert.equal(withdrawn.lifetime,found.lifetime);
  assert.equal(fs.readFileSync(path.join(root,'ships','index.json'),'utf8'),'free-mode-bytes');
  for (const invalid of [{surveyMask:7},{surveyMask:2,outcome:'charted'},{surveyMask:8},{surveyMask:null},{outcome:'decoded'}]) {
    const tampered=JSON.parse(bytes);
    tampered.encounters=[{...receipt,...invalid}];
    fs.writeFileSync(file,JSON.stringify(tampered));
    assert.throws(()=>createExplorationStore(root).open(),/巡航发现档案无效/);
  }
});

test('unknown contact requires uninterrupted passive listening in the boundary band and a separate greeting',async t=>{
  const {CONTACT_PROTOCOL,encounterSites,inContactBand}=await import('../src/shared/exploration/encounters.js');
  const root=sample(t);
  let clock=1000, fail=false;
  const {store,state}=prepared(root,{now:()=>clock,write:(file,data)=>{
    if (fail) throw Error('injected write');
    replaceJson(file,data);
  }});
  const near=state.neighbor;
  store.execute('jump-out',near.departure.orbitPos_m);
  store.execute('scan-neighbor',sampleOrbit(near.planet));
  store.execute('jump-home',near.returnGate.orbitPos_m);
  const unlocked=store.execute('upload-neighbor',inRange('earth'));
  const arc=unlocked.frontier;
  const contact=encounterSites(unlocked.universe,arc.id).find(p=>p.kind==='contact');
  const at=m=>contact.orbitPos_m.map((n,i)=>n+(i===0?m:0));
  const band=at(150000);
  const cmd=(choice,position=band)=>store.execute('resolve-contact',{id:contact.id,choice,position});
  assert.equal(inContactBand(contact,at(90000)),true);
  assert.equal(inContactBand(contact,at(89999)),false);
  assert.equal(inContactBand(contact,at(155000)),true);
  assert.equal(inContactBand(contact,at(155001)),false);
  assert.equal(inContactBand(contact,[null,0,0]),false);
  assert.throws(()=>cmd('start'),/先在当地扫描/);
  store.execute('jump-frontier',arc.departure.orbitPos_m);
  const initial=store.execute('discover-encounter',{id:contact.id,position:band});
  const receipt=initial.encounters[0];
  const file=path.join(root,'exploration','campaign-v1.json'), baseline=fs.readFileSync(file,'utf8');
  assert.throws(()=>cmd('greet'),/尚未收到/);
  assert.throws(()=>cmd('start',at(0)),/90 至 155/);
  assert.equal(cmd('start').contactWait_ms,CONTACT_PROTOCOL.hold_ms);
  assert.equal(cmd('listen').contactWait_ms,CONTACT_PROTOCOL.hold_ms,'repeated clicks cannot shorten the hold');
  clock+=750;
  assert.equal(cmd('listen').contactWait_ms,5250);
  assert.throws(()=>cmd('listen',at(0)),/90 至 155/);
  assert.throws(()=>cmd('listen'),/监听中断/);
  cmd('start'); cmd('cancel');
  assert.throws(()=>cmd('listen'),/监听中断/);
  cmd('start'); clock+=1801;
  assert.throws(()=>cmd('listen'),/监听中断/);
  assert.equal(fs.readFileSync(file,'utf8'),baseline);
  cmd('start');
  for (let i=0;i<5;i++) { clock+=1000; assert.ok(cmd('listen').contactWait_ms>0); }
  assert.throws(()=>createExplorationStore(root).execute('resolve-contact',{id:contact.id,choice:'listen',position:band}),/监听中断/);
  clock+=1000;
  fail=true;
  assert.throws(()=>cmd('listen'),/injected/);
  assert.equal(fs.readFileSync(file,'utf8'),baseline);
  fail=false;
  cmd('start');
  let accepted;
  for (let i=0;i<6;i++) { clock+=1000; accepted=cmd('listen'); }
  assert.deepEqual(accepted.encounters,[{...receipt,invited:true}]);
  assert.deepEqual(createExplorationStore(root).open(),accepted);
  assert.throws(()=>cmd('greet',at(156000)),/只能在边界外/);
  const greeted=cmd('greet');
  assert.deepEqual(greeted.encounters,[{...receipt,invited:true,outcome:'greeted'}]);
  assert.deepEqual(cmd('withdraw'),greeted);
  assert.deepEqual(createExplorationStore(root).open(),greeted);
  fs.writeFileSync(file,baseline);
  const withdrew=cmd('withdraw',arc.arrival);
  assert.deepEqual(withdrew.encounters,[{...receipt,outcome:'withdrawn'}]);
  assert.deepEqual(cmd('greet'),withdrew);
  assert.equal(greeted.lifetime,initial.lifetime);
  assert.equal(withdrew.lifetime,initial.lifetime);
  assert.equal(fs.readFileSync(path.join(root,'ships','index.json'),'utf8'),'free-mode-bytes');
  const forged=JSON.parse(baseline);
  forged.encounters[0].outcome='greeted';
  fs.writeFileSync(file,JSON.stringify(forged));
  assert.throws(()=>createExplorationStore(root).open(),/发现档案无效/);
});

test('rare Voyager identification requires corroborated pointing, range and relative velocity before recording',async t=>{
  const {encounterSites,voyagerSignal,voyagerObservation}=await import('../src/shared/exploration/encounters.js');
  const root=sample(t), stamp=1573100000000;
  let fail=false;
  const s=createExplorationStore(root,{wallTime:()=>stamp,write:(file,data)=>{
    if (fail) throw Error('injected write');
    replaceJson(file,data);
  }});
  const initial=s.open();
  const file=path.join(root,'exploration','campaign-v1.json'), original=JSON.parse(fs.readFileSync(file,'utf8'));
  let anchor;
  for (let seed=0;seed<4096;seed++){
    const universe={...initial.universe,seed};
    anchor=encounterSites(universe,'sol').find(site=>site.kind==='voyager');
    if(anchor) {original.universe=universe;break;}
  }
  assert.ok(anchor);
  replaceJson(file,original);
  const signal=voyagerSignal(anchor,stamp);
  assert.notDeepEqual(voyagerSignal(anchor,stamp+20000).orbitPos_m,signal.orbitPos_m);
  assert.deepEqual(voyagerSignal(anchor,stamp+1000000),signal);
  const at=d=>signal.orbitPos_m.map((n,i)=>n-(i===0?d:0));
  const p=at(150000), v=signal.velocity_m_s, f=[1,0,0];
  const cmd=(choice,position=p,velocity=v,forward=f)=>s.execute('resolve-voyager',
    {id:anchor.id,choice,position,velocity,forward});
  assert.throws(()=>cmd('record'),/先在当地扫描/);
  const observed=s.execute('discover-encounter',{id:anchor.id,position:anchor.orbitPos_m});
  const pending=fs.readFileSync(file,'utf8');
  const receipt=observed.encounters[0];
  assert.equal(voyagerObservation(signal,p,v,f).ready,true);
  for(const [pos,vel,forward] of [
    [at(98000),v,f],[at(211000),v,f],[p,v.map((n,i)=>n+(i===0?111:0)),f],
    [p,v,[-1,0,0]],[p,v,[0,0,0]],[p,[0,NaN,0],f],
  ]) assert.throws(()=>cmd('record',pos,vel,forward),/遥测暂不可分辨/);
  assert.equal(fs.readFileSync(file,'utf8'),pending);
  fail=true;
  assert.throws(()=>cmd('record'),/injected/);
  assert.equal(fs.readFileSync(file,'utf8'),pending);
  fail=false;
  const documented=cmd('record');
  assert.deepEqual(documented.encounters,[{...receipt,outcome:'documented',
    telemetry:{range_m:150000,relative_mm_s:0,angle_mdeg:0}}]);
  assert.deepEqual(createExplorationStore(root).open(),documented);
  assert.deepEqual(cmd('withdraw'),documented);
  fs.writeFileSync(file,pending);
  const withdrew=cmd('withdraw',[0,0,0]);
  assert.deepEqual(withdrew.encounters,[{...receipt,outcome:'withdrawn'}]);
  assert.deepEqual(cmd('record'),withdrew);
  assert.equal(documented.lifetime,observed.lifetime);
  assert.equal(withdrew.lifetime,observed.lifetime);
  assert.equal(fs.readFileSync(path.join(root,'ships','index.json'),'utf8'),'free-mode-bytes');
  for(const telemetry of [undefined,{range_m:150000,relative_mm_s:110001,angle_mdeg:0}]) {
    const fake=JSON.parse(pending);
    fake.encounters[0]={...receipt,outcome:'documented',telemetry};
    fs.writeFileSync(file,JSON.stringify(fake));
    assert.throws(()=>createExplorationStore(root).open(),/发现档案无效/);
  }
});

test('last facility power is committed once and unlocks only the chosen follow-up',async t=>{
  const {encounterSites,facilityGuidance}=await import('../src/shared/exploration/encounters.js');
  const root=sample(t);
  let fail=false;
  const {store,state}=prepared(root,{write:(file,data)=>{
    if (fail) throw Error('injected write');
    replaceJson(file,data);
  }});
  const file=path.join(root,'exploration','campaign-v1.json'), original=JSON.parse(fs.readFileSync(file,'utf8'));
  const near=state.neighbor;
  let facility;
  for (let seed=0;seed<4096;seed++){
    const universe={...state.universe,seed};
    facility=encounterSites(universe,near.id).find(site=>site.kind==='facility');
    if(facility) {original.universe=universe;break;}
  }
  assert.ok(facility);
  // Keep the original neighbor slot coordinates consistent with the generated universe.
  const {surveySite,neighborSystem}=await import('../src/shared/exploration/generator.js');
  original.trail.checkpoint=surveySite(original.universe).orbitPos_m;
  replaceJson(file,original);
  const neighbor=neighborSystem(original.universe);
  const choose=(choice,position=facility.orbitPos_m)=>store.execute('resolve-facility',{id:facility.id,choice,position});
  assert.throws(()=>choose('guidance'),/先在当地扫描/);
  store.execute('jump-out',neighbor.departure.orbitPos_m);
  const scanned=store.execute('discover-encounter',{id:facility.id,position:facility.orbitPos_m});
  const receipt=scanned.encounters[0], pending=fs.readFileSync(file,'utf8');
  assert.equal(facilityGuidance(original.universe,near.id,receipt),null);
  assert.throws(()=>choose('archive',neighbor.arrival),/附近/);
  assert.throws(()=>choose('read-archive'),/给档案台供电/);
  assert.throws(()=>choose('validate-guidance'),/给引导天线供电/);
  fail=true;
  assert.throws(()=>choose('guidance'),/injected/);
  assert.equal(fs.readFileSync(file,'utf8'),pending);
  fail=false;
  const routed=choose('guidance');
  assert.deepEqual(routed.encounters,[{...receipt,facilityPower:'guidance'}]);
  assert.deepEqual(createExplorationStore(root).open(),routed);
  const signal=facilityGuidance(original.universe,near.id,routed.encounters[0]);
  assert.ok(signal && signal.id!==facility.id);
  assert.equal(facilityGuidance(original.universe,'sol',routed.encounters[0]),null);
  assert.throws(()=>choose('archive'),/不能切换/);
  assert.throws(()=>choose('read-archive'),/给档案台供电/);
  assert.throws(()=>choose('validate-guidance'),/信标现场/);
  const verified=choose('validate-guidance',signal.orbitPos_m);
  assert.deepEqual(verified.encounters,[{...receipt,facilityPower:'guidance',outcome:'guidance-verified'}]);
  assert.ok(facilityGuidance(original.universe,near.id,verified.encounters[0]));
  assert.deepEqual(choose('withdraw'),verified);
  fs.writeFileSync(file,pending);
  const archived=choose('archive');
  assert.equal(facilityGuidance(original.universe,near.id,archived.encounters[0]),null);
  assert.throws(()=>choose('validate-guidance',signal.orbitPos_m),/给引导天线供电/);
  assert.throws(()=>choose('guidance'),/不能切换/);
  const read=choose('read-archive');
  assert.deepEqual(read.encounters,[{...receipt,facilityPower:'archive',outcome:'archive-saved'}]);
  assert.deepEqual(createExplorationStore(root).open(),read);
  fs.writeFileSync(file,pending);
  choose('guidance');
  const withdrew=choose('withdraw',neighbor.arrival);
  assert.deepEqual(withdrew.encounters,[{...receipt,facilityPower:'guidance',outcome:'withdrawn'}]);
  assert.ok(facilityGuidance(original.universe,near.id,withdrew.encounters[0]),'powered beacon remains on the map');
  assert.equal(verified.lifetime,scanned.lifetime);
  assert.equal(read.lifetime,scanned.lifetime);
  assert.equal(fs.readFileSync(path.join(root,'ships','index.json'),'utf8'),'free-mode-bytes');
  const forged=JSON.parse(pending);
  forged.encounters[0]={...receipt,facilityPower:'archive',outcome:'guidance-verified'};
  fs.writeFileSync(file,JSON.stringify(forged));
  assert.throws(()=>createExplorationStore(root).open(),/发现档案无效/);
});

test('mirror decoy exposes a sublight corridor which must be traversed continuously from its real entrance',async t=>{
  const {encounterSites,mirrorCorridor,MIRROR_PROTOCOL}=await import('../src/shared/exploration/encounters.js');
  const {frontierSystem}=await import('../src/shared/exploration/generator.js');
  const root=sample(t);
  let clock=1000, fail=false;
  const store=createExplorationStore(root,{now:()=>clock,write:(file,data)=>{
    if (fail) throw Error('injected write');
    replaceJson(file,data);
  }});
  const initial=store.open();
  const file=path.join(root,'exploration','campaign-v1.json'), original=JSON.parse(fs.readFileSync(file,'utf8'));
  let decoy, arc;
  for(let seed=0;seed<4096;seed++){
    const universe={...initial.universe,seed}; arc=frontierSystem(universe);
    decoy=encounterSites(universe,arc.id).find(site=>site.kind==='mirror');
    if(decoy) {original.universe=universe;break;}
  }
  assert.ok(decoy);
  replaceJson(file,original);
  store.execute('scan',inRange('moon'));
  const atEarth=store.execute('upload',inRange('earth'));
  const {neighbor}=store.execute('scan-site',atEarth.site.orbitPos_m);
  store.execute('jump-out',neighbor.departure.orbitPos_m);
  store.execute('scan-neighbor',sampleOrbit(neighbor.planet));
  store.execute('jump-home',neighbor.returnGate.orbitPos_m);
  store.execute('upload-neighbor',inRange('earth'));
  store.execute('jump-frontier',arc.departure.orbitPos_m);
  const cmd=(choice,position,sublight=true)=>store.execute('resolve-mirror',{id:decoy.id,choice,position,sublight});
  assert.throws(()=>cmd('begin',decoy.orbitPos_m),/先在当地扫描/);
  const scanned=store.execute('discover-encounter',{id:decoy.id,position:decoy.orbitPos_m});
  const receipt=scanned.encounters[0], pending=fs.readFileSync(file,'utf8');
  const lane=mirrorCorridor(original.universe,arc.id,receipt), a=lane.entry.orbitPos_m;
  const at=(x,y=0)=>[a[0]+x,a[1]+y,a[2]];
  assert.equal(mirrorCorridor(original.universe,'sol',receipt),null);
  assert.throws(()=>cmd('begin',at(800000)),/入口后/);
  assert.throws(()=>cmd('follow',a),/轨迹不连续/);
  assert.equal(cmd('begin',a).corridorPercent,0);
  assert.throws(()=>cmd('follow',lane.exit.orbitPos_m),/轨迹不连续/);
  cmd('begin',a);
  assert.throws(()=>cmd('follow',at(100000,200000)),/已中断/);
  cmd('begin',a);
  assert.throws(()=>cmd('follow',at(100000),false),/亚光速/);
  cmd('begin',a); clock+=MIRROR_PROTOCOL.maxGap_ms+1;
  assert.throws(()=>cmd('follow',at(100000)),/轨迹不连续/);
  assert.equal(fs.readFileSync(file,'utf8'),pending);
  function cross(){
    cmd('begin',a);
    for(let x=100000;x<=1100000;x+=100000) {
      clock+=500;
      assert.ok(cmd('follow',at(x)).corridorPercent<100);
    }
    clock+=500;
    return cmd('follow',at(1150000));
  }
  fail=true;
  assert.throws(cross,/injected/);
  assert.equal(fs.readFileSync(file,'utf8'),pending);
  fail=false;
  const result=cross();
  assert.deepEqual(result.encounters,[{...receipt,outcome:'verified'}]);
  assert.deepEqual(createExplorationStore(root).open(),result);
  assert.deepEqual(cmd('withdraw'),result);
  assert.equal(store.execute('jump-home',arc.returnGate.orbitPos_m).region,'sol');
  fs.writeFileSync(file,pending);
  const withdrawn=cmd('withdraw');
  assert.deepEqual(withdrawn.encounters,[{...receipt,outcome:'withdrawn'}]);
  assert.equal(store.execute('jump-home',arc.returnGate.orbitPos_m).region,'sol');
  assert.equal(result.lifetime,scanned.lifetime);
  assert.equal(withdrawn.lifetime,scanned.lifetime);
  assert.equal(fs.readFileSync(path.join(root,'ships','index.json'),'utf8'),'free-mode-bytes');
});

test('rescue passengers board once, survive a region transition and transfer only at the Earth relay',async t=>{
  const {encounterSites,rescueSignal}=await import('../src/shared/exploration/encounters.js');
  const {neighborSystem}=await import('../src/shared/exploration/generator.js');
  const root=sample(t), stamp=1672000000000;
  let fail=false;
  const s=createExplorationStore(root,{wallTime:()=>stamp,write:(file,data)=>{
    if(fail) throw Error('injected write');
    replaceJson(file,data);
  }});
  const initial=s.open(), file=path.join(root,'exploration','campaign-v1.json');
  const original=JSON.parse(fs.readFileSync(file,'utf8'));
  let pod;
  for(let seed=0;seed<4096;seed++){
    const universe={...initial.universe,seed};
    const neighbor=neighborSystem(universe);
    pod=encounterSites(universe,neighbor.id).find(site=>site.kind==='rescue');
    if(pod) {original.universe=universe;break;}
  }
  assert.ok(pod);
  replaceJson(file,original);
  s.execute('scan',inRange('moon'));
  const atEarth=s.execute('upload',inRange('earth'));
  const {neighbor}=s.execute('scan-site',atEarth.site.orbitPos_m);
  s.execute('jump-out',neighbor.departure.orbitPos_m);
  const signal=rescueSignal(pod,stamp);
  assert.notDeepEqual(signal.orbitPos_m,rescueSignal(pod,stamp+15000).orbitPos_m);
  const cmd=(choice,position=signal.orbitPos_m,velocity=[0,0,0],sublight=true)=>s.execute('resolve-rescue',
    {id:pod.id,choice,position,velocity,sublight});
  assert.throws(()=>cmd('board'),/先在当地扫描/);
  const found=s.execute('discover-encounter',{id:pod.id,position:pod.orbitPos_m});
  const receipt=found.encounters[0], pending=fs.readFileSync(file,'utf8');
  assert.throws(()=>cmd('deliver',inRange('earth')),/尚未接回/);
  assert.throws(()=>cmd('board',neighbor.arrival),/靠近救生舱/);
  assert.throws(()=>cmd('board',signal.orbitPos_m,[1000,0,0]),/低相对速度/);
  assert.throws(()=>cmd('board',signal.orbitPos_m,[0,0,0],false),/低相对速度/);
  fail=true;
  assert.throws(()=>cmd('board'),/injected/);
  assert.equal(fs.readFileSync(file,'utf8'),pending);
  fail=false;
  const boarded=cmd('board');
  assert.deepEqual(boarded.encounters,[{...receipt,rescueAboard:true}]);
  assert.deepEqual(cmd('board'),boarded);
  assert.deepEqual(createExplorationStore(root).open(),boarded);
  assert.throws(()=>cmd('withdraw'),/乘员已在本舰/);
  assert.throws(()=>cmd('deliver',inRange('earth')),/地球医疗中继/);
  const home=s.execute('jump-home',neighbor.returnGate.orbitPos_m);
  assert.deepEqual(home.encounters,boarded.encounters);
  assert.deepEqual(createExplorationStore(root).open(),home);
  assert.throws(()=>cmd('deliver',neighbor.arrival),/地球医疗中继/);
  assert.throws(()=>cmd('deliver',inRange('earth'),[181,0,0]),/低速/);
  const before=fs.readFileSync(file,'utf8');
  fail=true;
  assert.throws(()=>cmd('deliver',inRange('earth')),/injected/);
  assert.equal(fs.readFileSync(file,'utf8'),before);
  fail=false;
  const delivered=cmd('deliver',inRange('earth'));
  assert.deepEqual(delivered.encounters,[{...receipt,rescueAboard:true,outcome:'delivered'}]);
  assert.deepEqual(cmd('deliver',inRange('earth')),delivered);
  assert.deepEqual(createExplorationStore(root).open(),delivered);
  assert.equal(delivered.lifetime,found.lifetime);
  fs.writeFileSync(file,pending);
  assert.deepEqual(cmd('withdraw').encounters,[{...receipt,outcome:'withdrawn'}]);
  assert.equal(fs.readFileSync(path.join(root,'ships','index.json'),'utf8'),'free-mode-bytes');
  const forged=JSON.parse(pending);
  forged.encounters[0]={...receipt,outcome:'delivered'};
  fs.writeFileSync(file,JSON.stringify(forged));
  assert.throws(()=>createExplorationStore(root).open(),/发现档案无效/);
});

test('shadow mission requires full occultation at safe altitude and keeps the ordinary flight path',async t=>{
  const {encounterSites,shadowSurvey}=await import('../src/shared/exploration/encounters.js');
  const {frontierSystem}=await import('../src/shared/exploration/generator.js');
  const {shadowPlan,shadowReading,shadowRouteClear}=await import('../src/shared/exploration/shadow.js');
  const root=sample(t);
  let fail=false;
  const s=createExplorationStore(root,{write:(file,data)=>{
    if(fail) throw Error('injected write');
    replaceJson(file,data);
  }});
  const initial=s.open(), file=path.join(root,'exploration','campaign-v1.json');
  const original=JSON.parse(fs.readFileSync(file,'utf8'));
  let day,arc;
  for(let seed=0;seed<4096;seed++){
    const universe={...initial.universe,seed};
    arc=frontierSystem(universe);
    day=encounterSites(universe,arc.id).find(row=>row.kind==='shadow');
    if(day) {original.universe=universe;break;}
  }
  assert.ok(day);
  for (let i=0;i<128;i++){
    const sys=frontierSystem({...original.universe,seed:(i*2654435761)>>>0});
    const plan=shadowPlan(sys);
    const back=plan.daylight.map((n,j)=>n-plan.shade[j]), norm=Math.hypot(...back);
    const actualStandoff=plan.shade.map((n,j)=>n+150000*back[j]/norm);
    assert.equal(shadowRouteClear(plan,sys.arrival,plan.daylight),true);
    assert.equal(shadowRouteClear(plan,plan.daylight,plan.shade),true);
    assert.equal(shadowReading(plan,plan.daylight).altitudeOK,true);
    assert.equal(shadowReading(plan,plan.daylight).shadowed,false);
    assert.equal(shadowReading(plan,actualStandoff).ready,true);
    assert.equal(shadowRouteClear(plan,sys.star,plan.shade),false,'diameter shortcut hits planet');
  }
  const wideStar={center:[0,0,0],radius_m:1000000,star:[20000000,0,0],minAlt_m:250000,maxAlt_m:1200000};
  assert.equal(shadowReading(wideStar,[-2000000,800000,0]).shadowed,false,'stellar center hidden but part of disk still visible');
  assert.equal(shadowReading(wideStar,[-1900000,0,0]).ready,true);
  replaceJson(file,original);
  s.execute('scan',inRange('moon'));
  const atEarth=s.execute('upload',inRange('earth'));
  const {neighbor}=s.execute('scan-site',atEarth.site.orbitPos_m);
  s.execute('jump-out',neighbor.departure.orbitPos_m);
  s.execute('scan-neighbor',sampleOrbit(neighbor.planet));
  s.execute('jump-home',neighbor.returnGate.orbitPos_m);
  s.execute('upload-neighbor',inRange('earth'));
  s.execute('jump-frontier',arc.departure.orbitPos_m);
  const cmd=(choice,position,sublight=true)=>s.execute('resolve-shadow',{id:day.id,choice,position,sublight});
  assert.throws(()=>cmd('observe',day.orbitPos_m),/先在当地扫描/);
  const scanned=s.execute('discover-encounter',{id:day.id,position:day.orbitPos_m});
  const receipt=scanned.encounters[0], pending=fs.readFileSync(file,'utf8');
  const survey=shadowSurvey(original.universe,arc.id,receipt);
  assert.equal(shadowSurvey(original.universe,'sol',receipt),null);
  assert.throws(()=>cmd('observe',survey.day.orbitPos_m),/直射星光/);
  assert.throws(()=>cmd('observe',survey.plan.center),/安全观测高度/);
  assert.throws(()=>cmd('observe',survey.night.orbitPos_m,false),/退出曲速/);
  assert.equal(fs.readFileSync(file,'utf8'),pending);
  fail=true;
  assert.throws(()=>cmd('observe',survey.night.orbitPos_m),/injected/);
  assert.equal(fs.readFileSync(file,'utf8'),pending);
  fail=false;
  const observed=cmd('observe',survey.night.orbitPos_m);
  assert.deepEqual(observed.encounters,[{...receipt,outcome:'observed'}]);
  assert.deepEqual(createExplorationStore(root).open(),observed);
  assert.equal(observed.lifetime,scanned.lifetime);
  assert.deepEqual(cmd('withdraw'),observed);
  fs.writeFileSync(file,pending);
  assert.deepEqual(cmd('withdraw').encounters,[{...receipt,outcome:'withdrawn'}]);
  assert.equal(s.execute('jump-home',arc.returnGate.orbitPos_m).region,'sol');
  assert.equal(fs.readFileSync(path.join(root,'ships','index.json'),'utf8'),'free-mode-bytes');
});

test('neutral escort advances independently, holds out of formation and only persists real arrival or retreat',async t=>{
  const {encounterSites}=await import('../src/shared/exploration/encounters.js');
  const {ESCORT,escortSignal}=await import('../src/shared/exploration/escort.js');
  const {neighborSystem}=await import('../src/shared/exploration/generator.js');
  const root=sample(t), file=path.join(root,'exploration','campaign-v1.json');
  let clock=0,time=0,fail=false;
  const s=createExplorationStore(root,{now:()=>clock,write:(file,data)=>{
    if (fail) throw Error('injected write');
    replaceJson(file,data);
  }});
  s.open();
  const saved=JSON.parse(fs.readFileSync(file,'utf8'));
  let cargo;
  for (let seed=0;!cargo;seed++) {
    saved.universe.seed=seed;
    cargo=encounterSites(saved.universe,neighborSystem(saved.universe).id).find(row=>row.kind==='escort');
  }
  replaceJson(file,saved);
  s.execute('scan',inRange('moon'));
  const atHome=s.execute('upload',inRange('earth'));
  const {neighbor}=s.execute('scan-site',atHome.site.orbitPos_m);
  s.execute('jump-out',neighbor.departure.orbitPos_m);
  const position=(d=0)=>escortSignal(cargo,d).orbitPos_m.map((x,i)=>i===1?x+125_000:x);
  const cmd=(choice,loc=position(),velocity=[ESCORT.speed,0,0],sublight=true)=>
    s.execute('resolve-escort',{id:cargo.id,choice,position:loc,velocity,sublight,time});
  assert.throws(()=>cmd('depart'),/扫描/);
  const found=s.execute('discover-encounter',{id:cargo.id,position:cargo.orbitPos_m});
  const receipt=found.encounters[0], start=fs.readFileSync(file,'utf8');
  assert.equal(cmd('depart',position(),[0,0,0]).escort.moving,false);
  assert.equal(cmd('depart',cargo.orbitPos_m).escort.moving,false,'no overlap');
  assert.equal(cmd('depart',position(),[-ESCORT.speed,0,0]).escort.moving,false,'opposite direction');
  assert.deepEqual(cmd('depart').escort,{distance:0,moving:true});
  time=0.5; clock=500;
  let moving=cmd('follow',position(ESCORT.speed/2));
  assert.ok(moving.escort.moving && moving.escort.distance>30_000);
  const last=moving.escort.distance;
  time=1;clock=1000;
  assert.deepEqual(cmd('follow',position(500_000)).escort,{distance:last,moving:false},'position skip holds');
  assert.deepEqual(cmd('depart',position(last)).escort,{distance:last,moving:true});
  time=3;clock=1050;
  assert.deepEqual(cmd('follow',position(last)).escort,{distance:last,moving:false},'clock jump holds');
  assert.deepEqual(cmd('depart',position(last)).escort,{distance:last,moving:true});
  time=3.25;clock=1300;
  assert.deepEqual(cmd('follow',position(last),[ESCORT.speed,0,0],false).escort,{distance:last,moving:false},'warp holds');
  assert.equal(fs.readFileSync(file,'utf8'),start);
  assert.equal(createExplorationStore(root).open().encounters[0].outcome,undefined);
  moving=cmd('depart',position(last));
  while(moving.escort.distance<ESCORT.length-ESCORT.speed*0.5) {
    time+=0.5; clock+=500;
    moving=cmd('follow',position(moving.escort.distance+ESCORT.speed*0.5));
    assert.ok(moving.escort.moving);
  }
  time+=0.5;clock+=500;
  fail=true;
  assert.throws(()=>cmd('follow',position(ESCORT.length)),/injected write/);
  assert.equal(fs.readFileSync(file,'utf8'),start);
  fail=false;
  const arrived=cmd('follow',position(ESCORT.length));
  assert.deepEqual(arrived.encounters,[{...receipt,outcome:'arrived'}]);
  assert.deepEqual(createExplorationStore(root).open(),arrived);
  assert.equal(arrived.lifetime,found.lifetime);
  assert.deepEqual(cmd('withdraw'),arrived);
  fs.writeFileSync(file,start);
  assert.deepEqual(cmd('withdraw').encounters,[{...receipt,outcome:'withdrawn'}]);
  s.execute('jump-home',neighbor.returnGate.orbitPos_m);
  assert.throws(()=>cmd('depart'),/扫描/);
  assert.equal(fs.readFileSync(path.join(root,'ships','index.json'),'utf8'),'free-mode-bytes');
});

test('civil mediation records each operator locally and activates only mutually accepted distinct routes',async t=>{
  const {encounterSites}=await import('../src/shared/exploration/encounters.js');
  const {frontierSystem}=await import('../src/shared/exploration/generator.js');
  const {DIPLOMACY,diplomaticTerms,diplomacyContacts,diplomacyRoutes,validAllocation}=await import('../src/shared/exploration/diplomacy.js');
  const root=sample(t), file=path.join(root,'exploration','campaign-v1.json');
  let fail=false;
  const s=createExplorationStore(root,{write:(file,data)=>{
    if(fail) throw Error('injected write');
    replaceJson(file,data);
  }});
  s.open();
  const initial=JSON.parse(fs.readFileSync(file,'utf8'));
  let target,sector,terms;
  for (let seed=0;!target;seed++){
    initial.universe.seed=seed;
    sector=frontierSystem(initial.universe);
    terms=diplomaticTerms(seed);
    if(!terms[0].includes(terms[1][0])) continue;
    target=encounterSites(initial.universe,sector.id).find(r=>r.kind==='mediation');
  }
  replaceJson(file,initial);
  s.execute('scan',inRange('moon'));
  const atHome=s.execute('upload',inRange('earth'));
  const {neighbor}=s.execute('scan-site',atHome.site.orbitPos_m);
  s.execute('jump-out',neighbor.departure.orbitPos_m);
  s.execute('scan-neighbor',sampleOrbit(neighbor.planet));
  s.execute('jump-home',neighbor.returnGate.orbitPos_m);
  s.execute('upload-neighbor',inRange('earth'));
  s.execute('jump-frontier',sector.departure.orbitPos_m);
  const [a,b]=diplomacyContacts(target);
  const overlap=[terms[1][0],terms[1][0]], agreed=[terms[0].find(x=>x!==terms[1][0]),terms[1][0]];
  const cmd=(choice,operator=0,position=a.orbitPos_m,plan=agreed,sublight=true)=>
    s.execute('resolve-mediation',{id:target.id,choice,operator,position,plan,sublight});
  assert.throws(()=>cmd('consult'),/先在当地扫描/);
  const scanned=s.execute('discover-encounter',{id:target.id,position:target.orbitPos_m});
  assert.deepEqual(diplomacyRoutes(target,initial.universe.seed,scanned.encounters[0]),[]);
  assert.throws(()=>cmd('consult',0,b.orbitPos_m),/对应一方/);
  assert.throws(()=>cmd('consult',0,a.orbitPos_m,agreed,false),/退出曲速/);
  assert.throws(()=>cmd('consult',2),/对应一方/);
  const first=cmd('consult',1,b.orbitPos_m);
  assert.equal(first.encounters[0].negotiationMask,2);
  assert.deepEqual(cmd('consult',1,b.orbitPos_m),first);
  assert.deepEqual(createExplorationStore(root).open(),first);
  assert.throws(()=>cmd('propose'),/尚未收齐/);
  const both=cmd('consult');
  assert.equal(both.encounters[0].negotiationMask,DIPLOMACY.both);
  assert.deepEqual(diplomacyRoutes(target,initial.universe.seed,both.encounters[0]),[]);
  const pending=fs.readFileSync(file,'utf8');
  assert.throws(()=>cmd('propose',0,a.orbitPos_m,overlap),/互不相同/);
  assert.throws(()=>cmd('propose',0,target.orbitPos_m),/覆盖范围/);
  fail=true;
  assert.throws(()=>cmd('propose'),/injected write/);
  assert.equal(fs.readFileSync(file,'utf8'),pending);
  fail=false;
  const finished=cmd('propose');
  const complete=finished.encounters[0];
  assert.deepEqual(complete.channelPlan,agreed);
  assert.equal(complete.outcome,'settled');
  assert.equal(finished.balance,scanned.balance);
  const routes=diplomacyRoutes(target,initial.universe.seed,complete);
  assert.equal(new Set([...routes,a,b].map(x=>x.id)).size,4);
  assert.equal(new Set([...routes,a,b].map(x=>x.orbitPos_m.join(','))).size,4);
  assert.deepEqual(cmd('withdraw'),finished);
  assert.deepEqual(createExplorationStore(root).open(),finished);
  const corrupted=JSON.parse(fs.readFileSync(file,'utf8'));
  corrupted.encounters[0].channelPlan=overlap;
  replaceJson(file,corrupted);
  assert.throws(()=>createExplorationStore(root).open(),/档案无效/);
  fs.writeFileSync(file,pending);
  const left=cmd('withdraw',0,[0,0,0]);
  assert.equal(left.encounters[0].outcome,'withdrawn');
  assert.equal(left.encounters[0].negotiationMask,3);
  assert.deepEqual(diplomacyRoutes(target,initial.universe.seed,left.encounters[0]),[]);
  assert.throws(()=>{s.execute('jump-home',sector.returnGate.orbitPos_m);cmd('propose');},/先在当地扫描/);
  assert.equal(fs.readFileSync(path.join(root,'ships','index.json'),'utf8'),'free-mode-bytes');
  // All variants have at least one compatible solution; the authorized markers are clear of the planet.
  for(let i=0;i<128;i++){
    const seed=(i*2654435761)>>>0, saved={...initial.universe,seed}, system=frontierSystem(saved);
    const site=encounterSites(saved,system.id).find(row=>row.kind==='mediation');
    if(!site) continue;
    const [a,b]=diplomaticTerms(seed), plan=[a.find(x=>x!==b[0]),b[0]];
    assert.ok(validAllocation(seed,plan));
    assert.equal(validAllocation(seed,[plan[0],String(plan[1])]),false);
    const zone=system.planet;
    for(const mark of [site,...diplomacyContacts(site),...diplomacyRoutes(site,seed,{outcome:'settled',channelPlan:plan})]){
      assert.ok(Math.hypot(...mark.orbitPos_m.map((n,i)=>n-zone.orbitPos_m[i]))>zone.radius_m+5_000_000);
    }
  }
});

test('science buoy inherits a safe orbit and continues independently after reopening the campaign',async t=>{
  const {encounterSites}=await import('../src/shared/exploration/encounters.js');
  const {neighborSystem}=await import('../src/shared/exploration/generator.js');
  const {BUOY,buoyOrbit,buoySignal}=await import('../src/shared/exploration/buoy.js');
  const root=sample(t),file=path.join(root,'exploration','campaign-v1.json');
  let fail=false;
  const epoch=1_798_000_000_000;
  const s=createExplorationStore(root,{wallTime:()=>epoch,write:(f,d)=>{
    if(fail) throw Error('injected write');
    replaceJson(f,d);
  }});
  s.open();
  const saved=JSON.parse(fs.readFileSync(file,'utf8'));
  let site,neighbor;
  for(let seed=0;!site;seed++){
    saved.universe.seed=seed; neighbor=neighborSystem(saved.universe);
    site=encounterSites(saved.universe,neighbor.id).find(x=>x.kind==='buoy');
  }
  replaceJson(file,saved);
  s.execute('scan',inRange('moon'));
  const home=s.execute('upload',inRange('earth'));
  s.execute('scan-site',home.site.orbitPos_m);
  s.execute('jump-out',neighbor.departure.orbitPos_m);
  const planet=neighbor.planet, center=planet.orbitPos_m;
  const radius=planet.radius_m+BUOY.suggestedAlt_m, mu=planet.gravity_surface*planet.radius_m**2;
  const position=[center[0]+radius,center[1],center[2]], speed=Math.sqrt(mu/radius);
  const velocity=[0,0,speed];
  const range=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
  const cmd=(choice,p=position,v=velocity,sublight=true)=>s.execute('resolve-buoy',{id:site.id,choice,position:p,velocity:v,sublight});
  assert.throws(()=>cmd('deploy'),/先在当地扫描/);
  const scanned=s.execute('discover-encounter',{id:site.id,position:site.orbitPos_m});
  const pending=fs.readFileSync(file,'utf8');
  for(const v of [[0,0,0],[-speed,0,0],[0,0,2*speed],[0,NaN,speed]]) {
    assert.throws(()=>cmd('deploy',position,v),/近圆轨道/);
  }
  assert.throws(()=>cmd('deploy',position,velocity,false),/近圆轨道/);
  assert.throws(()=>cmd('deploy',[center[0]+planet.radius_m+100_000,center[1],center[2]],velocity),/近圆轨道/);
  assert.equal(fs.readFileSync(file,'utf8'),pending);
  fail=true;
  assert.throws(()=>cmd('deploy'),/injected write/);
  assert.equal(fs.readFileSync(file,'utf8'),pending);
  fail=false;
  const released=cmd('deploy'), receipt=released.encounters[0];
  assert.deepEqual(receipt.buoy,{epoch_ms:epoch,position,velocity});
  assert.equal(receipt.outcome,'deployed');
  assert.equal(released.lifetime,scanned.lifetime);
  const reopened=createExplorationStore(root).open();
  assert.deepEqual(reopened,released);
  const orbit=buoyOrbit(planet,position,velocity);
  const start=buoySignal(site,planet,receipt.buoy,epoch), quarter=buoySignal(site,planet,receipt.buoy,epoch+500*Math.PI/orbit.omega);
  assert.ok(range(start.orbitPos_m,position)<0.001);
  assert.ok(range(quarter.orbitPos_m,[center[0],center[1],center[2]+radius])<0.001);
  const lightRadial=[0.02*speed,0,speed];
  const ellipse=buoyOrbit(planet,position,lightRadial);
  assert.ok(ellipse && ellipse.e>0);
  const arc={...receipt.buoy,velocity:lightRadial};
  const t0=buoySignal(site,planet,arc,epoch).orbitPos_m;
  const t1=buoySignal(site,planet,arc,epoch+1).orbitPos_m;
  assert.ok(range(t0,position)<0.001);
  assert.ok(range(t1.map((x,i)=>(x-t0[i])*1000),lightRadial)<0.01);
  assert.ok(range(buoySignal(site,planet,arc,epoch+2000*Math.PI/ellipse.omega).orbitPos_m,position)<0.001);
  assert.deepEqual(cmd('withdraw'),released);
  const corrupted=JSON.parse(fs.readFileSync(file,'utf8'));
  corrupted.encounters[0].buoy.velocity=[0,0,0];
  replaceJson(file,corrupted);
  assert.throws(()=>createExplorationStore(root).open(),/档案无效/);
  fs.writeFileSync(file,pending);
  const left=cmd('withdraw');
  assert.equal(left.encounters[0].outcome,'withdrawn');
  assert.equal(left.encounters[0].buoy,undefined);
  s.execute('jump-home',neighbor.returnGate.orbitPos_m);
  assert.throws(()=>cmd('deploy'),/当地扫描/);
  assert.equal(fs.readFileSync(path.join(root,'ships','index.json'),'utf8'),'free-mode-bytes');
});

test('old v2 remains untouched until actual galaxy arrival, then keeps a rollback and all earned progress',async t=>{
  const {firstGalaxyLane}=await import('../src/shared/galaxy/firstLane.js');
  const {encounterSites}=await import('../src/shared/exploration/encounters.js');
  const root=sample(t), file=path.join(root,'exploration','campaign-v1.json');
  const backup=path.join(path.dirname(file),'campaign-pre-p1.json');
  let failBackup=false,failSave=false;
  const {store:s,state}=prepared(root,{write:(f,d)=>{
    if (failBackup && f===backup) throw Error('backup refused');
    if (failSave && f===file) throw Error('commit refused');
    replaceJson(f,d);
  }});
  const {neighbor,universe}=state, lane=firstGalaxyLane(universe);
  assert.throws(()=>s.execute('jump-galaxy',lane.departure.orbitPos_m),/先上传/);
  s.execute('jump-out',neighbor.departure.orbitPos_m);
  const signal=encounterSites(universe,neighbor.id)[0];
  s.execute('discover-encounter',{id:signal.id,position:signal.orbitPos_m});
  s.execute('scan-neighbor',sampleOrbit(neighbor.planet));
  s.execute('jump-home',neighbor.returnGate.orbitPos_m);
  const old=s.execute('upload-neighbor',inRange('earth'));
  const bytes=fs.readFileSync(file,'utf8');
  assert.equal(s.open().galaxyLocal,null);
  assert.equal(s.open().galaxy.planetCount,lane.planets.length);
  assert.deepEqual(Object.keys(s.open().galaxy).sort(),['departure','id','name','planetCount','sector','slot','starKind']);
  assert.equal(s.open().galaxyVisited,false);
  assert.equal(fs.readFileSync(file,'utf8'),bytes);
  assert.equal(fs.existsSync(backup),false);
  assert.throws(()=>s.execute('jump-galaxy',[0,0,0]),/航点/);
  failBackup=true;
  assert.throws(()=>s.execute('jump-galaxy',lane.departure.orbitPos_m),/backup refused/);
  assert.equal(fs.readFileSync(file,'utf8'),bytes);
  assert.equal(fs.existsSync(backup),false);
  failBackup=false; failSave=true;
  assert.throws(()=>s.execute('jump-galaxy',lane.departure.orbitPos_m),/commit refused/);
  assert.equal(fs.readFileSync(file,'utf8'),bytes);
  assert.equal(fs.readFileSync(backup,'utf8'),bytes);
  failSave=false;
  const arrived=s.execute('jump-galaxy',lane.departure.orbitPos_m);
  assert.equal(arrived.galaxyVisited,true);
  assert.equal(arrived.galaxyLocal.weatherEpoch_s,arrived.galaxyLocal.planets[1].liveOrbit.epoch_s);
  assert.deepEqual({...arrived.galaxyLocal,weatherEpoch_s:null,planets:arrived.galaxyLocal.planets.map(({liveOrbit,...p})=>p)},lane);
  assert.ok(arrived.galaxyLocal.planets[1].liveOrbit);
  assert.equal(arrived.region,lane.id);
  assert.deepEqual(arrived.checkpoint,lane.arrival);
  assert.deepEqual(arrived.encounters,old.encounters);
  assert.equal(arrived.lifetime,old.lifetime);
  assert.equal(arrived.balance,old.balance);
  assert.equal(arrived.galaxyLocal.planets.some(p=>p.surveyed || p.nameClaim),false);
  assert.deepEqual(createExplorationStore(root).open(),arrived);
  assert.throws(()=>s.execute('jump-home',neighbor.returnGate.orbitPos_m),/航点/);
  assert.throws(()=>s.execute('scan-neighbor',lane.planet.orbitPos_m),/邻星系/);
  const data=JSON.parse(fs.readFileSync(file,'utf8')), bad=structuredClone(data);
  const legacy=structuredClone(data);
  delete legacy.galaxyVisit.liveOrbit;
  replaceJson(file,legacy);
  const previousBytes=fs.readFileSync(file,'utf8');
  assert.deepEqual(createExplorationStore(root).open().galaxyLocal,lane);
  assert.equal(fs.readFileSync(file,'utf8'),previousBytes);
  const forged=structuredClone(data);
  forged.galaxyVisit.liveOrbit.elements.centralMass_kg*=2;
  replaceJson(file,forged);
  assert.throws(()=>createExplorationStore(root).open(),/星历档案无效/);
  bad.galaxyVisit.schema++;
  replaceJson(file,bad);
  assert.throws(()=>createExplorationStore(root).open(),/银河到访档案无效/);
  replaceJson(file,data);
  const home=s.execute('jump-home',lane.returnGate.orbitPos_m);
  assert.equal(home.region,'sol');
  assert.equal(home.galaxyVisited,true);
  assert.equal(home.galaxyLocal,null);
  assert.deepEqual(home.checkpoint,lane.homeArrival);
  assert.equal(home.lifetime,old.lifetime);
  assert.equal(fs.readFileSync(backup,'utf8'),bytes);
  assert.deepEqual(s.execute('jump-galaxy',lane.departure.orbitPos_m),arrived);
  assert.equal(fs.readFileSync(path.join(root,'ships','index.json'),'utf8'),'free-mode-bytes');
});

test('P1 independently archives surveyed planets without exposing unmeasured fields or changing rewards',async t=>{
  const {firstGalaxyLane}=await import('../src/shared/galaxy/firstLane.js');
  const {PLANET_SURVEY}=await import('../src/shared/galaxy/planetSurvey.js');
  const {compileGalaxySceneOrbit}=await import('../src/shared/galaxy/liveOrbit.js');
  const root=sample(t), file=path.join(root,'exploration','campaign-v1.json');
  let clock=1_780_000_000_000,fail=false;
  const {store:s,state}=prepared(root,{wallTime:()=>clock,write:(f,d)=>{
    if(fail) throw Error('survey write refused');
    replaceJson(f,d);
  }});
  const {neighbor,universe}=state, lane=firstGalaxyLane(universe);
  const [one,two]=lane.planets;
  const samplePoint=(planet,offset=80_000)=>planet.orbitPos_m.map((x,i)=>i===1?x+1.5*planet.radius_m+offset:x);
  const scan=(id=one.id,position=samplePoint(one),velocity=[0,0,0],sublight=true)=>
    s.execute('scan-galaxy-planet',{id,position,velocity,sublight,orbitTime_s:clock/1000});
  assert.throws(()=>scan(),/当前星系/);
  s.execute('jump-out',neighbor.departure.orbitPos_m);
  s.execute('scan-neighbor',sampleOrbit(neighbor.planet));
  s.execute('jump-home',neighbor.returnGate.orbitPos_m);
  const old=s.execute('upload-neighbor',inRange('earth'));
  const enter=s.execute('jump-galaxy',lane.departure.orbitPos_m);
  const original=fs.readFileSync(file,'utf8');
  assert.deepEqual(enter.galaxySurveys,[]);
  assert.equal(Object.hasOwn(enter.galaxy,'planets'),false);
  assert.throws(()=>scan(two.id),/安全测绘/);
  assert.throws(()=>scan(lane.returnGate.id),/当前星系/);
  assert.throws(()=>scan(one.id,one.orbitPos_m),/安全测绘/);
  assert.throws(()=>scan(one.id,samplePoint(one,300_000)),/安全测绘/);
  assert.throws(()=>scan(one.id,samplePoint(one),[0,PLANET_SURVEY.maxSpeed_mps+1,0]),/安全测绘/);
  assert.throws(()=>scan(one.id,samplePoint(one),[Infinity,0,0]),/安全测绘/);
  assert.throws(()=>scan(one.id,samplePoint(one),[0,0,0],false),/安全测绘/);
  assert.equal(fs.readFileSync(file,'utf8'),original);
  fail=true;
  assert.throws(()=>scan(),/survey write refused/);
  assert.equal(fs.readFileSync(file,'utf8'),original);
  fail=false;
  const mapped=scan(), committed=fs.readFileSync(file,'utf8'), record=mapped.galaxySurveys[0];
  assert.equal(mapped.galaxySurveys.length,1);
  assert.equal(record.id,one.id);
  assert.equal(record.recordedAt_ms,clock);
  assert.equal(record.source,'basic-orbital-survey');
  assert.equal(record.confidence,'baseline-model');
  assert.equal(record.version,2);
  assert.equal(record.data.radius_m,one.radius_m);
  assert.equal(record.data.gravity_mm_s2,Math.round(one.gravity_surface*1000));
  assert.ok(record.data.environment.classId);
  assert.ok(record.data.evidence);
  assert.ok(!JSON.stringify(record).match(/seed|civilization|tech/));
  assert.equal(mapped.lifetime,old.lifetime);
  assert.equal(mapped.balance,old.balance);
  assert.equal(mapped.galaxyVisited,true);
  clock+=90_000;
  assert.deepEqual(scan(),mapped);
  assert.equal(fs.readFileSync(file,'utf8'),committed);
  assert.deepEqual(createExplorationStore(root).open(),mapped);
  const legacy=JSON.parse(committed);
  legacy.galaxyVisit.surveys=[{...record,version:1,data:{radius_m:record.data.radius_m,gravity_mm_s2:record.data.gravity_mm_s2}}];
  replaceJson(file,legacy);
  assert.equal(createExplorationStore(root).open().galaxySurveys[0].version,1);
  assert.throws(()=>scan(one.id,one.orbitPos_m),/安全测绘/);
  assert.equal(scan().galaxySurveys[0].version,2);
  let corrupted=JSON.parse(committed);
  corrupted.galaxyVisit.surveys.push({...record});
  replaceJson(file,corrupted);
  assert.throws(()=>createExplorationStore(root).open(),/测绘档案无效/);
  corrupted=JSON.parse(committed);
  corrupted.galaxyVisit.surveys[0].data.gravity_mm_s2=-1;
  replaceJson(file,corrupted);
  assert.throws(()=>createExplorationStore(root).open(),/测绘档案无效/);
  replaceJson(file,JSON.parse(committed));
  const motion=compileGalaxySceneOrbit(enter.galaxyLocal.planets[1].liveOrbit)(clock/1000);
  assert.throws(()=>scan(two.id,samplePoint({...two,orbitPos_m:motion.position}),[motion.velocity[0],251,motion.velocity[2]]),/安全测绘/);
  const after=scan(two.id,samplePoint({...two,orbitPos_m:motion.position}),motion.velocity);
  assert.deepEqual(after.galaxySurveys.map(r=>r.id),[one.id,two.id]);
  assert.equal(after.lifetime,old.lifetime);
  const home=s.execute('jump-home',lane.returnGate.orbitPos_m);
  assert.deepEqual(home.galaxySurveys,after.galaxySurveys);
  assert.equal(home.galaxyLocal,null);
  assert.throws(()=>scan(),/当前星系/);
  assert.equal(fs.readFileSync(path.join(root,'ships','index.json'),'utf8'),'free-mode-bytes');
});

test('seven-body preview is a separate progress-gated local route with a fixed lifetime',async t=>{
  const {sevenLaneWaypoints,compileSevenTrack}=await import('../src/shared/galaxy/sevenLane.js');
  const root=sample(t), file=path.join(root,'exploration','campaign-v1.json');
  let now=1_780_000_000_000;
  const {store:s,state}=prepared(root,{wallTime:()=>now});
  const {neighbor,universe}=state;
  const lane=sevenLaneWaypoints(universe);
  assert.throws(()=>s.execute('jump-seven',lane.departure.orbitPos_m),/上传/);
  s.execute('jump-out',neighbor.departure.orbitPos_m);
  s.execute('scan-neighbor',sampleOrbit(neighbor.planet));
  s.execute('jump-home',neighbor.returnGate.orbitPos_m);
  const old=s.execute('upload-neighbor',inRange('earth'));
  assert.equal(old.seven.id,lane.id);
  assert.equal(old.sevenLocal,null);
  assert.throws(()=>s.execute('jump-seven',inRange('earth')),/航点/);
  const entered=s.execute('jump-seven',lane.departure.orbitPos_m);
  assert.equal(entered.region,lane.id);
  assert.deepEqual(entered.checkpoint,lane.arrival);
  assert.equal(entered.galaxyVisited,false);
  assert.equal(entered.lifetime,old.lifetime);
  assert.equal(entered.sevenLocal.planets.length,7);
  assert.equal(entered.sevenLocal.epoch_s,now/1000);
  const track=compileSevenTrack(entered.sevenLocal.sevenTrack);
  assert.ok(track.duration_s>600*86400 && track.duration_s<630*86400);
  assert.throws(()=>track.sample('s0',track.duration_s+1),/outside/);
  assert.throws(()=>s.execute('scan-galaxy-planet',{id:entered.sevenLocal.planets[0].id}),/当前星系/);
  const bytes=fs.readFileSync(file,'utf8');
  assert.deepEqual(createExplorationStore(root).open(),entered);
  assert.equal(fs.readFileSync(file,'utf8'),bytes);
  assert.equal(s.execute('jump-home',lane.returnGate.orbitPos_m).sevenLocal,null);
  now+=100_000;
  assert.deepEqual(s.execute('jump-seven',lane.departure.orbitPos_m),entered,'re-entering does not change the epoch');
  now+=Math.ceil(track.duration_s*1000);
  assert.equal(s.execute('jump-home',lane.returnGate.orbitPos_m).region,'sol','can still leave a stale scene');
  const after=fs.readFileSync(file,'utf8');
  assert.throws(()=>s.execute('jump-seven',lane.departure.orbitPos_m),/星历已过期/);
  assert.equal(fs.readFileSync(file,'utf8'),after);
});

test('relativity and Lagrange observation routes persist independent epochs and keep navigation gates',async t=>{
  const {orbitPreviewLane,compileOrbitPreview}=await import('../src/shared/galaxy/orbitPreviewLane.js');
  const root=sample(t),file=path.join(root,'exploration','campaign-v1.json');
  let now=1_780_000_000_000;
  const {store:s,state}=prepared(root,{wallTime:()=>now});
  const {neighbor,universe}=state;
  const relative=orbitPreviewLane(universe,'relativity'),three=orbitPreviewLane(universe,'lagrange');
  assert.throws(()=>s.execute('jump-relativity',relative.departure.orbitPos_m),/上传/);
  s.execute('jump-out',neighbor.departure.orbitPos_m);
  s.execute('scan-neighbor',sampleOrbit(neighbor.planet));
  s.execute('jump-home',neighbor.returnGate.orbitPos_m);
  const initial=s.execute('upload-neighbor',inRange('earth'));
  assert.deepEqual(initial.orbitPreviews.filter(x=>!['compact','chaos'].includes(x.previewKind)).map(x=>x.id),[three.id,relative.id,orbitPreviewLane(universe,'kerr').id]);
  const state1=s.execute('jump-relativity',relative.departure.orbitPos_m);
  assert.equal(state1.region,relative.id);
  assert.ok(state1.orbitPreviewLocal.navigation[0].name.includes('安全'));
  assert.equal(state1.orbitPreviewLocal.planets.filter(x=>x.markerOnly).length,1);
  assert.equal(s.execute('jump-home',relative.returnGate.orbitPos_m).orbitPreviewLocal,null);
  now+=2000;
  const state2=s.execute('jump-lagrange',three.departure.orbitPos_m);
  assert.equal(state2.region,three.id);
  assert.equal(state2.orbitPreviewLocal.epoch_s,state1.orbitPreviewLocal.epoch_s+2);
  assert.equal(state2.orbitPreviewLocal.planets.length,3);
  const motion=compileOrbitPreview(state2.orbitPreviewLocal);
  assert.ok(motion.duration_s>600*86400);
  assert.notDeepEqual(motion.sample('l0',100000).position,motion.sample('l0',0).position);
  const saved=fs.readFileSync(file,'utf8');
  assert.deepEqual(createExplorationStore(root).open(),state2);
  assert.equal(fs.readFileSync(file,'utf8'),saved);
  const data=JSON.parse(saved);
  data.orbitPreviews.lagrange.epoch_s=0.5;
  replaceJson(file,data);
  assert.throws(()=>createExplorationStore(root).open(),/档案无效/);
  assert.deepEqual(state2.encounters,initial.encounters);
});

test('weakly fed Kerr observatory is reachable without adding a fake massive-particle orbit',async t=>{
  const {orbitPreviewLane,compileOrbitPreview}=await import('../src/shared/galaxy/orbitPreviewLane.js');
  const root=sample(t),file=path.join(root,'exploration','campaign-v1.json');
  let now=1_780_000_000_000;
  const {store:s,state}=prepared(root,{wallTime:()=>now});
  const {neighbor,universe}=state;
  const kerr=orbitPreviewLane(universe,'kerr'), relative=orbitPreviewLane(universe,'relativity');
  assert.notEqual(kerr.id,relative.id);
  assert.throws(()=>s.execute('jump-kerr',kerr.departure.orbitPos_m),/上传/);
  s.execute('jump-out',neighbor.departure.orbitPos_m);
  s.execute('scan-neighbor',sampleOrbit(neighbor.planet));
  s.execute('jump-home',neighbor.returnGate.orbitPos_m);
  const initial=s.execute('upload-neighbor',inRange('earth'));
  assert.throws(()=>s.execute('jump-kerr',relative.departure.orbitPos_m),/航点/);
  const returned=s.execute('jump-relativity',relative.departure.orbitPos_m);
  const original=s.execute('jump-home',relative.returnGate.orbitPos_m);
  now+=3_000;
  const entered=s.execute('jump-kerr',kerr.departure.orbitPos_m), scene=entered.orbitPreviewLocal;
  assert.equal(entered.region,kerr.id);
  assert.equal(entered.lifetime,initial.lifetime);
  assert.deepEqual(entered.encounters,initial.encounters);
  assert.equal(scene.opticalName,'隐潮');
  assert.equal(returned.orbitPreviewLocal.opticalName,'弦渊');
  assert.equal(scene.optics.spin,.89);
  assert.notEqual(scene.optics.rg_m,returned.orbitPreviewLocal.optics.rg_m);
  assert.notDeepEqual(scene.optics.rotationAxis,returned.orbitPreviewLocal.optics.rotationAxis);
  assert.ok(scene.optics.feeding<returned.orbitPreviewLocal.optics.feeding*.1);
  assert.ok(scene.optics.diskInner_rg<returned.orbitPreviewLocal.optics.diskInner_rg);
  assert.equal(scene.planets.length,1);
  assert.equal(scene.planet.fixedHazard,true);
  assert.equal(scene.orbitalParameters,undefined);
  assert.equal(compileOrbitPreview(scene),null);
  const points=[scene.arrival,scene.navigation[0].orbitPos_m,scene.returnGate.orbitPos_m];
  for (let i=0;i<2;i++) for(let k=0;k<=10;k++) {
    const a=k/10, dist=Math.hypot(...points[i].map((x,j)=>x*(1-a)+points[i+1][j]*a));
    assert.ok(dist>2*scene.planet.radius_m);
    assert.ok(dist*1024/scene.optics.rg_m>38 && dist*1024/scene.optics.rg_m<400);
  }
  const saved=fs.readFileSync(file,'utf8');
  now+=10_000;
  assert.deepEqual(createExplorationStore(root).open(),entered);
  assert.equal(fs.readFileSync(file,'utf8'),saved);
  assert.equal(s.execute('jump-home',kerr.returnGate.orbitPos_m).region,'sol');
  now+=10_000;
  assert.deepEqual(s.execute('jump-kerr',kerr.departure.orbitPos_m),entered);
  assert.equal(JSON.parse(fs.readFileSync(file)).orbitPreviews.relativity.epoch_s,returned.orbitPreviewLocal.epoch_s);
  assert.equal(original.lifetime,entered.lifetime);
});

test('procedural compact route rejects early or off-gate jumps, then preserves its physical identity on restart and return',async t=>{
  const {nearbyCompactLane}=await import('../src/shared/galaxy/compactCatalog.js');
  const root=sample(t), file=path.join(root,'exploration','campaign-v1.json');
  const {store:s,state}=prepared(root,{wallTime:()=>1_780_000_000_000});
  const lane=nearbyCompactLane(state.universe),neighbor=state.neighbor;
  assert.ok(lane);
  assert.throws(()=>s.execute('jump-compact',lane.departure.orbitPos_m),/上传/);
  s.execute('jump-out',neighbor.departure.orbitPos_m);
  s.execute('scan-neighbor',sampleOrbit(neighbor.planet));
  s.execute('jump-home',neighbor.returnGate.orbitPos_m);
  const unlocked=s.execute('upload-neighbor',inRange('earth'));
  assert.ok(unlocked.orbitPreviews.some(x=>x.id===lane.id&&!x.optics));
  assert.throws(()=>s.execute('jump-compact',[0,0,0]),/航点/);
  const visit=s.execute('jump-compact',lane.departure.orbitPos_m);
  assert.equal(visit.region,lane.id);
  assert.equal(visit.orbitPreviewLocal.optics.id,lane.id+'/black-hole');
  assert.equal(visit.orbitPreviewLocal.planet.fixedHazard,true);
  const bytes=fs.readFileSync(file,'utf8'), reopened=createExplorationStore(root);
  assert.deepEqual(reopened.open(),visit);
  assert.equal(fs.readFileSync(file,'utf8'),bytes);
  assert.equal(reopened.execute('jump-home',lane.returnGate.orbitPos_m).region,'sol');
  assert.deepEqual(reopened.execute('jump-compact',lane.departure.orbitPos_m).orbitPreviewLocal,visit.orbitPreviewLocal);
});

test('historical Moon and neighboring relay receipts reopen unchanged after direct-upload support',t=>{
  const root=sample(t),file=path.join(root,'exploration','campaign-v1.json');
  const {store:s,state}=prepared(root),sys=state.neighbor;
  s.execute('jump-out',sys.departure.orbitPos_m);
  s.execute('scan-neighbor',sampleOrbit(sys.planet));
  s.execute('jump-home',sys.returnGate.orbitPos_m);
  s.execute('upload-neighbor',inRange('earth'));
  const raw=JSON.parse(fs.readFileSync(file,'utf8'));
  delete raw.ledger[0].method;raw.checkpoint=inRange('earth');
  delete raw.fieldwork.receipt.method;raw.fieldwork.receipt.location=inRange('earth');
  replaceJson(file,raw);
  const bytes=fs.readFileSync(file,'utf8');
  assert.equal(createExplorationStore(root).open().lifetime,36);
  assert.equal(fs.readFileSync(file,'utf8'),bytes);
});

test('black hole evidence stays pending after sampling, rejects flybys, and settles on the ship exactly once',async t=>{
  const {nearbyCompactLane}=await import('../src/shared/galaxy/compactCatalog.js');
  const root=sample(t),file=path.join(root,'exploration','campaign-v1.json');
  let fail=false,stamp=1_780_000_000_000;
  const {store:s,state}=prepared(root,{wallTime:()=>stamp,write:(f,d)=>{
    if(fail)throw Error('injected research write');
    replaceJson(f,d);
  }});
  const sys=state.neighbor,lane=nearbyCompactLane(state.universe);
  assert.ok(lane);
  s.execute('jump-out',sys.departure.orbitPos_m);
  const p=sampleOrbit(sys.planet);
  s.execute('scan-neighbor',p);
  assert.equal(s.execute('upload-neighbor',p).lifetime,36);
  s.execute('jump-home',sys.returnGate.orbitPos_m);
  const id=lane.id+'/black-hole';
  assert.throws(()=>s.execute('upload-compact',{id}),/没有/);
  assert.throws(()=>s.execute('observe-compact',{id,position:[0,0,0],velocity:[0,0,0],sublight:true}),/安全观测点/);
  const local=s.execute('jump-compact',lane.departure.orbitPos_m).orbitPreviewLocal;
  const position=local.navigation[0].orbitPos_m;
  for(const payload of [{id:'wrong'},{position:local.arrival},{velocity:[1200,0,0]},{sublight:false}]){
    assert.throws(()=>s.execute('observe-compact',{id,position,velocity:[0,0,0],sublight:true,...payload}),/安全观测点/);
  }
  assert.equal(s.open().compactResearch,null);
  stamp+=1000;
  const collected=s.execute('observe-compact',{id,position,velocity:[0,0,0],sublight:true});
  assert.equal(collected.lifetime,36);
  assert.equal(collected.compactResearch.uploaded,false);
  assert.equal(collected.compactResearch.reading.range_milliRg,63000);
  const bytes=fs.readFileSync(file,'utf8');
  assert.deepEqual(createExplorationStore(root).open(),collected);
  fail=true;
  assert.throws(()=>s.execute('upload-compact',{id}),/injected/);
  assert.equal(fs.readFileSync(file,'utf8'),bytes);
  fail=false;stamp+=1000;
  const paid=s.execute('upload-compact',{id});
  assert.equal(paid.region,lane.id);
  assert.equal(paid.lifetime,54);
  assert.equal(paid.compactResearch.uploaded,true);
  assert.deepEqual(s.execute('upload-compact',{id}),paid);
  assert.deepEqual(createExplorationStore(root).open(),paid);
});

test('chaotic survey system preserves certified tracks and permits return after the finite window',async t=>{
  const {orbitPreviewLane,compileOrbitPreview}=await import('../src/shared/galaxy/orbitPreviewLane.js');
  const root=sample(t),file=path.join(root,'exploration','campaign-v1.json');
  let now=1_780_000_000_000;
  const {store:s,state}=prepared(root,{wallTime:()=>now});
  const lane=orbitPreviewLane(state.universe,'chaos'),sys=state.neighbor;
  assert.throws(()=>s.execute('jump-chaos',lane.departure.orbitPos_m),/上传/);
  s.execute('jump-out',sys.departure.orbitPos_m);
  const pos=sampleOrbit(sys.planet);
  s.execute('scan-neighbor',pos);s.execute('upload-neighbor',pos);
  s.execute('jump-home',sys.returnGate.orbitPos_m);
  const entered=s.execute('jump-chaos',lane.departure.orbitPos_m),local=entered.orbitPreviewLocal;
  assert.equal(entered.region,lane.id);
  assert.equal(local.planets.length,3);
  assert.ok(local.navigation[0].orbitPos_m[1]>160e6);
  assert.ok(local.planets.every(b=>b.gravity_surface>0&&b.gravity_surface<1));
  const orbit=compileOrbitPreview(local);
  const start=orbit.sample('c',0),end=orbit.sample('c',orbit.duration_s);
  assert.notDeepEqual(orbit.sample('a',0).position,orbit.sample('a',5000).position);
  assert.ok(Math.hypot(...end.position)>10*Math.hypot(...start.position));
  assert.equal(orbit.duration_s,7*365.25*86400);
  const raw=fs.readFileSync(file,'utf8');
  now+=orbit.duration_s*1000;
  const reload=createExplorationStore(root,{wallTime:()=>now});
  assert.deepEqual(reload.open(),entered);
  assert.equal(fs.readFileSync(file,'utf8'),raw);
  assert.equal(reload.execute('jump-home',lane.returnGate.orbitPos_m).region,'sol');
  assert.throws(()=>reload.execute('jump-chaos',lane.departure.orbitPos_m),/过期/);
});

test('roaming planet identity and unbiased sky position advance through empty time without writing on lookup',async t=>{
  const root=sample(t),file=path.join(root,'exploration','campaign-v1.json');
  let now=1_780_000_000_000,fail=false;
  const {store:s,state}=prepared(root,{wallTime:()=>now,write:(f,d)=>{
    if(fail)throw Error('roaming write rejected');replaceJson(f,d);
  }});
  assert.throws(()=>s.execute('trace-roaming'),/测绘/);
  const neighbor=state.neighbor;
  s.execute('jump-out',neighbor.departure.orbitPos_m);
  const p=sampleOrbit(neighbor.planet);
  s.execute('scan-neighbor',p);s.execute('upload-neighbor',p);
  s.execute('jump-home',neighbor.returnGate.orbitPos_m);
  const raw=fs.readFileSync(file,'utf8');
  fail=true;
  assert.throws(()=>s.execute('trace-roaming'),/roaming write rejected/);
  assert.equal(fs.readFileSync(file,'utf8'),raw);
  fail=false;
  const one=s.execute('trace-roaming').roamingReading;
  assert.equal(one.status,'tracked');
  assert.equal(one.elapsed_s,0);
  assert.equal(one.position.sector[1],'-6');
  const stable=fs.readFileSync(file,'utf8'), year=365.25*86400*1000;
  now+=7*year;
  const reopened=createExplorationStore(root,{wallTime:()=>now});
  const seven=reopened.execute('trace-roaming').roamingReading;
  assert.equal(seven.id,one.id);
  assert.ok(Number(seven.position.sector[1])>30);
  assert.equal(seven.years,7);
  assert.equal(fs.readFileSync(file,'utf8'),stable);
  assert.equal(reopened.open().region,'sol');
  now+=20*year;
  const late=createExplorationStore(root,{wallTime:()=>now}).execute('trace-roaming').roamingReading;
  assert.equal(late.id,seven.id);
  assert.ok(Number(late.position.sector[1])>100);
  now+=4*year;
  const expired=createExplorationStore(root,{wallTime:()=>now}).execute('trace-roaming').roamingReading;
  assert.equal(expired.id,seven.id);
  assert.equal(expired.status,'needs-ephemeris');
  assert.equal(expired.position,null);
  assert.equal(expired.lastConfirmed.id,seven.id);
  assert.equal(fs.readFileSync(file,'utf8'),stable);
});

test('roaming jumps sample the current grid, keeping the same physical target and separate arrival frames',async t=>{
  const {compileRoamingFlight}=await import('../src/shared/galaxy/roamingFlight.js');
  const root=sample(t),file=path.join(root,'exploration','campaign-v1.json'),year=365.25*86400*1000;
  let now=1_780_000_000_000;
  const {store:s,state}=prepared(root,{wallTime:()=>now}),neighbor=state.neighbor;
  const p=sampleOrbit(neighbor.planet);
  s.execute('jump-out',neighbor.departure.orbitPos_m);s.execute('scan-neighbor',p);
  s.execute('upload-neighbor',p);s.execute('jump-home',neighbor.returnGate.orbitPos_m);
  const got=s.execute('trace-roaming'),gate=got.roamingDeparture;
  assert.ok(gate);assert.throws(()=>s.execute('jump-roaming',[0,0,0]),/航点/);
  const r1=s.execute('jump-roaming',gate.orbitPos_m),a=r1.roamingLocal;
  assert.equal(r1.region,a.id);
  assert.equal(a.planet.id,got.roamingReading.id);
  assert.equal(a.sector[1],'-6');
  const f=compileRoamingFlight(a),start=f.sample(a.planet.id,0);
  assert.equal(start.position[1],0,'route arrives above the simulation plane');
  assert.notDeepEqual(f.sample(a.planet.id,2).position,start.position);
  assert.ok(a.roamingTrack.segments.length<100,'only the local time window enters the renderer');
  const bytes=fs.readFileSync(file,'utf8');
  const cold=createExplorationStore(root,{wallTime:()=>now});
  assert.deepEqual(cold.open(),r1);
  assert.equal(fs.readFileSync(file,'utf8'),bytes);
  s.execute('jump-home',a.returnGate.orbitPos_m);
  now+=7*year;
  const r2=cold.execute('jump-roaming',gate.orbitPos_m),b=r2.roamingLocal;
  assert.notEqual(b.id,a.id);
  assert.deepEqual(b.sector,['14','37','0']);
  assert.equal(b.planet.id,a.planet.id);
  now+=24*year;
  const old=cold.open().roamingLocal;
  assert.equal(old.planet.id,a.planet.id);
  assert.equal(cold.execute('jump-home',b.returnGate.orbitPos_m).region,'sol');
  assert.throws(()=>cold.execute('jump-roaming',gate.orbitPos_m),/续算/);
});

test('civilization flyby detects radio but cannot claim confirmation; separated observations survive restart',async t=>{
  const {firstGalaxyLane,firstGalaxyPlanetProfile}=await import('../src/shared/galaxy/firstLane.js');
  const root=sample(t),file=path.join(root,'exploration','campaign-v1.json');
  let clock=1_780_000_000_000,fail=false;
  const opt={wallTime:()=>clock,write:(f,d)=>{if(fail)throw Error('disk interrupted');replaceJson(f,d);}};
  let s=createExplorationStore(root,opt);
  s.open();
  const seedSave=JSON.parse(fs.readFileSync(file,'utf8'));
  let planet, silent;
  for(let seed=1;seed<4000;seed++){
    seedSave.universe.seed=seed;
    const lane=firstGalaxyLane(seedSave.universe);
    const [p,,q]=lane.planets;
    if(q&&firstGalaxyPlanetProfile(seedSave.universe,p.id).civilization?.signal&&!firstGalaxyPlanetProfile(seedSave.universe,q.id).civilization?.signal){planet=p;silent=q;break;}
  }
  assert.ok(planet&&silent,'random campaign still has a deterministic fixture search');
  replaceJson(file,seedSave);
  const {store,state}=prepared(root,opt);s=store;
  s.execute('jump-out',state.neighbor.departure.orbitPos_m);
  s.execute('scan-neighbor',sampleOrbit(state.neighbor.planet));
  s.execute('upload-neighbor',sampleOrbit(state.neighbor.planet));
  s.execute('jump-home',state.neighbor.returnGate.orbitPos_m);
  const lane=firstGalaxyLane(state.universe);
  s.execute('jump-galaxy',lane.departure.orbitPos_m);
  const offset=(p,x,y=0)=>p.orbitPos_m.map((n,i)=>n+[x,y,0][i]);
  const args=(position,sublight=true)=>({id:planet.id,position,sublight,velocity:[0,0,0]});
  const near=offset(planet,planet.radius_m+105_000);
  assert.deepEqual(s.execute('listen-civilization',args(offset(planet,planet.radius_m+50_000_000),false)),{radio:null});
  assert.deepEqual(s.execute('listen-civilization',{...args(offset(silent,silent.radius_m+400_000)),id:silent.id}),{radio:null});
  const flyby=args(offset(planet,planet.radius_m+6_000_000),false);
  assert.deepEqual(s.execute('listen-civilization',flyby),{radio:{id:planet.id,signal:true}});
  const before=s.open(), afterRadio=fs.readFileSync(file,'utf8');
  assert.deepEqual(before.civilizationRecords,[{id:planet.id,signal:true,hasSample:false}]);
  assert.equal(before.galaxySurveys.length,0);
  assert.throws(()=>s.execute('research-civilization',flyby),/安全测绘/);
  assert.throws(()=>s.execute('research-civilization',args(near)),/先完成/);
  s.execute('listen-civilization',flyby);
  assert.equal(fs.readFileSync(file,'utf8'),afterRadio);
  s.execute('scan-galaxy-planet',args(near));
  const out=s.execute('research-civilization',args(near));
  assert.equal(out.civilizationRecords[0].hasSample,true);
  assert.equal(out.civilizationRecords[0].study,undefined);
  s=createExplorationStore(root,opt);
  assert.ok(s.open().civilizationRecords[0].hasSample);
  const next=args(offset(planet,planet.radius_m+104_000,42_000));
  assert.throws(()=>s.execute('research-civilization',next),/复测/);
  clock+=3800;
  assert.throws(()=>s.execute('research-civilization',args(offset(planet,planet.radius_m+145_000))),/复测/);
  const beforeStudy=fs.readFileSync(file,'utf8');
  fail=true;
  assert.throws(()=>s.execute('research-civilization',next),/disk interrupted/);
  assert.equal(fs.readFileSync(file,'utf8'),beforeStudy);
  fail=false;
  const done=s.execute('research-civilization',next);
  const study=done.civilizationRecords[0].study;
  assert.equal(study.observer,state.universe.namespace);
  assert.equal(study.method,'remote-research');
  assert.equal(study.at_ms,clock);
  assert.equal(done.lifetime,before.lifetime);
  assert.equal(done.galaxyVisited,true);
  const archived=fs.readFileSync(file,'utf8');
  clock+=10000;
  assert.deepEqual(s.execute('research-civilization',next),done);
  assert.equal(fs.readFileSync(file,'utf8'),archived);
  assert.deepEqual(createExplorationStore(root,opt).open(),done);
  const invalid=JSON.parse(archived), logged=invalid.galaxyVisit.civilizations[0];
  logged.study.offset_m=logged.sample.offset_m.slice();
  replaceJson(file,invalid);
  assert.throws(()=>s.open(),/文明档案无效/);
  assert.equal(fs.readFileSync(path.join(root,'ships','index.json'),'utf8'),'free-mode-bytes');
});

test('P1 diplomacy archives only consented identity exchanges and keeps refusal, withdrawal and discovery distinct', async t=>{
  const {firstGalaxyLane,firstGalaxyPlanetProfile}=await import('../src/shared/galaxy/firstLane.js');
  const {replyForCivilization,DIPLOMACY_DELAY_ms}=await import('../src/shared/galaxy/civilizationDiplomacy.js');
  const {rendezvousTarget}=await import('../src/shared/galaxy/rendezvous.js');
  for(const mode of ['confirmed','restricted','withdrawn','declined','silent']) await t.test(mode,sub=>{
    const root=sample(sub),file=path.join(root,'exploration','campaign-v1.json');
    let clock=1_780_000_000_000,fail=false;
    const opts={wallTime:()=>clock,write:(f,d)=>{if(fail)throw Error('diplomacy write interrupted');replaceJson(f,d);}};
    let s=createExplorationStore(root,opts);s.open();
    const raw=JSON.parse(fs.readFileSync(file,'utf8'));
    let planet;
    const expected={confirmed:'invitation',restricted:'restricted',withdrawn:'invitation',declined:'declines',silent:null}[mode];
    for(let seed=1;seed<8000;seed++){
      raw.universe.seed=seed;
      const p=firstGalaxyLane(raw.universe).planets[0];
      const civ=firstGalaxyPlanetProfile(raw.universe,p.id).civilization;
      if(civ&&replyForCivilization(civ)===expected&&
        (mode!=='confirmed'||(civ.signal&&civ.tech.propulsion>=4))){planet=p;break;}
    }
    assert.ok(planet);replaceJson(file,raw);
    const packed=prepared(root,opts);s=packed.store;
    const sys=packed.state.neighbor,lane=firstGalaxyLane(raw.universe);
    s.execute('jump-out',sys.departure.orbitPos_m);
    s.execute('scan-neighbor',sampleOrbit(sys.planet));
    s.execute('upload-neighbor',sampleOrbit(sys.planet));
    s.execute('jump-home',sys.returnGate.orbitPos_m);
    const args={id:planet.id,position:[planet.orbitPos_m[0]+planet.radius_m+110_000,...planet.orbitPos_m.slice(1)],velocity:[0,0,0],sublight:true};
    const channel=(choice,params=args)=>s.execute('civilization-channel',{...params,choice});
    assert.throws(()=>channel('hail'),/当前星系/);
    s.execute('jump-galaxy',lane.departure.orbitPos_m);
    assert.throws(()=>channel('hail'),/尚未确认/);
    s.execute('scan-galaxy-planet',args);
    s.execute('research-civilization',args);
    clock+=4000;args.position[1]+=50000;
    s.execute('research-civilization',args);
    const start=s.open(),prior=start.civilizationRecords[0];
    assert.equal(prior.diplomacy,undefined);
    if(mode==='silent'){
      assert.equal(prior.study.canHail,false);
      assert.throws(()=>channel('hail'),/没有可建立/);
      return;
    }
    assert.equal(prior.study.canHail,true);
    assert.throws(()=>channel('hail',{...args,sublight:false}),/曲速/);
    assert.throws(()=>channel('exchange'),/没有双方/);
    assert.equal(channel('hail').civilizationRecords[0].diplomacy.stage,'waiting');
    const waiting=fs.readFileSync(file,'utf8');
    assert.throws(()=>channel('receive'),/正在等待/);
    assert.equal(fs.readFileSync(file,'utf8'),waiting);
    s=createExplorationStore(root,opts);clock+=DIPLOMACY_DELAY_ms;
    fail=true;assert.throws(()=>channel('receive'),/write interrupted/);
    assert.equal(fs.readFileSync(file,'utf8'),waiting);fail=false;
    const reply=channel('receive').civilizationRecords[0].diplomacy;
    if(mode==='declined'){
      assert.deepEqual(reply,{stage:'declined'});
      assert.throws(()=>channel('exchange'),/没有双方/);
      assert.deepEqual(channel('hail').civilizationRecords[0].diplomacy,reply);
      return;
    }
    assert.equal(reply.stage,'offered');assert.equal(reply.observer,undefined);
    if(mode==='restricted')assert.equal(reply.canDiscussRendezvous,false);
    const out=channel(mode==='withdrawn'?'withdraw':'exchange');
    const result=out.civilizationRecords[0].diplomacy;
    assert.equal(result.stage,mode==='withdrawn'?'withdrawn':'confirmed');
    if(result.stage==='confirmed'){
      assert.equal(result.observer,raw.campaignId);
      assert.equal(result.channel,mode==='restricted'?'restricted':'open');
    }else assert.equal(result.observer,undefined);
    assert.deepEqual(out.civilizationRecords[0].study,prior.study);
    assert.equal(out.lifetime,start.lifetime);
    const done=fs.readFileSync(file,'utf8');
    assert.deepEqual(channel('exchange'),out);
    assert.equal(fs.readFileSync(file,'utf8'),done);
    assert.deepEqual(createExplorationStore(root,opts).open(),out);
    const meet=(choice,params=args)=>s.execute('civilization-rendezvous',{...params,choice});
    if(mode==='confirmed'){
      const arranged=meet('arrange');
      const m=arranged.civilizationRecords[0].rendezvous;
      assert.ok(m&&m.outcome===undefined);
      assert.deepEqual(meet('arrange'),arranged);
      assert.throws(()=>meet('meet'),/保持/);
      clock+=12000;
      const target=rendezvousTarget(planet,m,clock);
      const physical={id:planet.id,position:target.orbitPos_m.map((x,i)=>x+(i===0?12000:0)),
        velocity:target.orbitVelocity_m_s,sublight:true};
      assert.throws(()=>meet('meet',{...physical,sublight:false}),/保持/);
      s=createExplorationStore(root,opts);
      const met=meet('meet',physical);
      assert.equal(met.civilizationRecords[0].rendezvous.outcome,'met');
      assert.equal(met.lifetime,start.lifetime);
      assert.deepEqual(createExplorationStore(root,opts).open(),met);
    }else assert.throws(()=>meet('arrange'),/尚未同意/);
    assert.equal(fs.readFileSync(path.join(root,'ships','index.json'),'utf8'),'free-mode-bytes');
  });
});

test('P1 free exploration reaches unvisited areas without a mission and accepts optional jobs separately', async t=>{
  const {firstGalaxyLane}=await import('../src/shared/galaxy/firstLane.js');
  const root=sample(t);
  const training=createExplorationStore(root);
  const mission=training.open();
  const pathA=path.join(root,'exploration','campaign-v1.json');
  const trainingBytes=fs.readFileSync(pathA,'utf8');
  const free=createExplorationStore(root,{freeRoam:true,wallTime:()=>1_780_000_000_000});
  const begin=free.open();
  assert.equal(begin.freeRoam,true);
  assert.notEqual(begin.universe.namespace,mission.universe.namespace);
  assert.deepEqual(begin.visitedRegions,[]);
  assert.equal(begin.lifetime,0);
  assert.ok(begin.galaxy&&begin.neighbor&&begin.frontier&&begin.seven);
  const offer=begin.crewMissions.find(m=>m.status==='available');
  assert.ok(offer);
  assert.throws(()=>training.execute('accept-free-mission',{id:offer.id}),/单人自由/);
  assert.throws(()=>free.execute('jump-galaxy',[0,0,0]),/跃迁航点/);
  const galaxy=firstGalaxyLane(begin.universe);
  const visited=free.execute('jump-galaxy',galaxy.departure.orbitPos_m);
  assert.deepEqual(visited.visitedRegions,[galaxy.id]);
  assert.equal(visited.region,galaxy.id);
  assert.ok(visited.galaxyLocal);
  assert.deepEqual(visited.galaxySurveys,[]);
  assert.equal(visited.lifetime,0);
  assert.ok(visited.crewMissions.length>=2&&visited.crewMissions.every(row=>row.status==='available'));
  assert.throws(()=>free.execute('accept-free-mission',{id:offer.id}),/当前区域/);
  const returned=free.execute('jump-home',galaxy.returnGate.orbitPos_m);
  assert.deepEqual(returned.visitedRegions,[galaxy.id]);
  assert.equal(returned.crewMissions[0].status,'available');
  const accepted=free.execute('accept-free-mission',{id:offer.id});
  assert.equal(accepted.crewMissions.find(row=>row.id===offer.id).status,'accepted');
  assert.equal(accepted.lifetime,0);
  assert.deepEqual(accepted.checkpoint,returned.checkpoint);
  assert.deepEqual(free.execute('accept-free-mission',{id:offer.id}),accepted);
  const other=free.execute('jump-out',begin.neighbor.departure.orbitPos_m);
  assert.ok(other.visitedRegions.includes(begin.neighbor.id));
  assert.ok(other.crewMissions.some(row=>row.id===offer.id&&row.status==='accepted'));
  assert.deepEqual(createExplorationStore(root,{freeRoam:true,wallTime:()=>1_780_000_000_000}).open(),other);
  assert.equal(fs.readFileSync(pathA,'utf8'),trainingBytes);
  assert.equal(fs.readFileSync(path.join(root,'ships','index.json'),'utf8'),'free-mode-bytes');
});
