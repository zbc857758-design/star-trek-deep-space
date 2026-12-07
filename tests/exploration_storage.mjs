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
test('scan is location gated, then uploads once in Earth range, with separate save',t=>{
  const root=sample(t);
  const s=createExplorationStore(root);
  assert.equal(s.open().lifetime,0);
  assert.throws(()=>s.execute('scan',inRange('earth')),/月球/);
  assert.throws(()=>s.execute('upload',inRange('earth')),/没有/);
  assert.equal(s.execute('scan',inRange('moon')).lifetime,0);
  assert.deepEqual(createExplorationStore(root).open().checkpoint,inRange('moon'));
  assert.throws(()=>s.execute('upload',inRange('moon')),/地球/);
  for(let i=0;i<100;i++) assert.equal(s.execute('upload',inRange('earth')).lifetime,12);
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
  assert.throws(()=>reload.execute('upload-neighbor',inRange('earth')),/中继/);
  assert.deepEqual(reload.execute('jump-home',sys.returnGate.orbitPos_m).checkpoint,sys.homeArrival);
  assert.throws(()=>reload.execute('upload-neighbor',sys.homeArrival),/中继/);
  assert.deepEqual(reload.execute('upload-neighbor',inRange('earth')).fieldwork,{id:sys.planet.id,uploaded:true});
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
