import test from 'node:test';
import assert from 'node:assert/strict';
import { discoverEncounter, encounterDebrief, encounterSites } from '../src/shared/exploration/encounters.js';
import { frontierSystem, neighborSystem } from '../src/shared/exploration/generator.js';

const universe={namespace:'4e2e6a64-f41c-47cb-a663-a3f112173193',seed:42,generation:1};

test('encounter sites use stable local frames and never create completion or automatic combat',()=>{
  const near=neighborSystem(universe), frontier=frontierSystem(universe);
  const cases=[['sol','ruins'],[near.id,'distress'],[frontier.id,'contact']];
  for (const [system,kind] of cases) {
    const rows=encounterSites(universe,system);
    const row=rows[0];
    assert.equal(row.kind,kind);
    assert.ok(row.actions.length>=2);
    assert.equal(row.status,undefined);
    assert.equal(row.reward,undefined);
    assert.equal(row.attack,undefined);
    assert.equal(row.claimName,undefined);
    assert.deepEqual(encounterSites(structuredClone(universe),system),rows);
  }
  assert.deepEqual(encounterSites(universe,'unknown-region'),[]);
});

test('explicit discovery requires the same local frame, the correct waypoint and close range',()=>{
  const near=neighborSystem(universe), frontier=frontierSystem(universe);
  const row=encounterSites(universe,near.id)[0];
  const nearEdge=row.orbitPos_m.map((n,i)=>n+(i===0?155000:0));
  const tooFar=row.orbitPos_m.map((n,i)=>n+(i===0?155001:0));
  assert.equal(discoverEncounter(universe,frontier.id,row.id,row.orbitPos_m),null);
  assert.equal(discoverEncounter(universe,near.id,'wrong',row.orbitPos_m),null);
  assert.equal(discoverEncounter(universe,near.id,row.id,tooFar),null);
  assert.equal(discoverEncounter(universe,near.id,row.id,[Infinity,0,0]),null);
  const receipt=discoverEncounter(universe,near.id,row.id,nearEdge);
  assert.deepEqual(receipt,{id:row.id,kind:'distress',status:'discovered'});
  assert.equal(discoverEncounter(universe,near.id,row.id,nearEdge,[receipt.id]),null);
});

test('Voyager cameo is rare, solitary, persistent across reloads, and dispatchable only once',()=>{
  let picked=null, rare=0;
  for (let seed=0;seed<1024;seed++) {
    const saved={...universe,seed};
    const rows=encounterSites(saved,'sol').filter(x=>x.kind==='voyager');
    assert.ok(rows.length<=1);
    if (rows.length) {rare++;picked ??= saved;}
    assert.ok(encounterSites(saved,neighborSystem(saved).id).every(x=>x.kind!=='voyager'));
  }
  assert.ok(rare>=5 && rare<=40,`unexpected rarity: ${rare}`);
  const row=encounterSites(picked,'sol').find(x=>x.kind==='voyager');
  assert.equal(row.id,encounterSites(JSON.parse(JSON.stringify(picked)),'sol').find(x=>x.kind==='voyager').id);
  assert.doesNotMatch(row.discovery,/旅行者 1 号/,'identity requires readable telemetry');
  const receipt=discoverEncounter(picked,'sol',row.id,row.orbitPos_m);
  assert.equal(discoverEncounter(picked,'sol',row.id,row.orbitPos_m,[receipt.id]),null);
});

test('rare frontier unknown field hides the optional Q reveal until a valid local scan',()=>{
  let visited=null, shipSystem=null, marker=null, count=0;
  for (let seed=0;seed<512;seed++) {
    const saved={...universe,seed};
    const system=frontierSystem(saved).id;
    const rows=encounterSites(saved,system).filter(x=>x.kind==='anomaly');
    assert.ok(rows.length<=1);
    if (rows.length) {
      count++;
      if (!marker) {visited=saved; shipSystem=system; marker=rows[0];}
    }
  }
  assert.ok(count>=12 && count<=60,`unexpected Q rarity: ${count}`);
  assert.doesNotMatch(JSON.stringify(marker),/Q|考验|陷阱/);
  assert.equal(marker.actions,undefined);
  assert.equal(encounterDebrief({status:'visited',kind:'anomaly'}),null);
  assert.equal(discoverEncounter(visited,shipSystem,marker.id,[0,0,0]),null);
  const receipt=discoverEncounter(visited,shipSystem,marker.id,marker.orbitPos_m);
  const reveal=encounterDebrief(receipt);
  assert.match(reveal.discovery,/Q.*考验/);
  assert.ok(reveal.actions.some(action=>action.includes('离开')));
  assert.equal(discoverEncounter(visited,shipSystem,marker.id,marker.orbitPos_m,[receipt.id]),null);
});
