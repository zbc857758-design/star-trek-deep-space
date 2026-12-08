import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import test from 'node:test';
import { galaxyAddress, galaxySummary, galaxySystem } from '../src/shared/galaxy/generation.js';
import { surveySite,neighborSystem,frontierSystem } from '../src/shared/exploration/generator.js';
const namespace='4e2e6a64-f41c-47cb-a663-a3f112173193';
const universe={namespace,seed:42,generation:1};
const fixture=(i)=>galaxySystem({...universe,seed:Math.imul(i,2654435761)>>>0},[i*3-11,i-2,20-i],(i+1)%32);
test('P0 slots stay free and canonical int64 addressing does not round or accept aliases',()=>{
  for(const xyz of [[0,0,0],[1,0,0],[1,1,0]]) {
    assert.throws(()=>galaxySystem(universe,xyz),/reserved/);
    assert.ok(galaxySystem(universe,xyz,1));
  }
  const a=galaxyAddress(namespace,[-9223372036854775808n,'9223372036854775807',42],31);
  assert.deepEqual(a.sector,['-9223372036854775808','9223372036854775807','42']);
  assert.equal(a.id,galaxyAddress(namespace,a.sector,31).id);
  const unique=new Set(['9007199254740992','9007199254740993'].map(x=>galaxyAddress(namespace,[x,0,0],0).id));
  assert.equal(unique.size,2);
  for(const bad of [9223372036854775808n,Number.MAX_SAFE_INTEGER+1,'-0','01','1.0','+1','3e5',NaN]) {
    assert.throws(()=>galaxyAddress(namespace,[bad,1,2],0));
  }
  assert.throws(()=>galaxyAddress(namespace,Array(3),1));
  assert.throws(()=>galaxySystem(universe,[2,0,0],0,2),/schema/);
  assert.throws(()=>galaxySystem({...universe,seed:-1},[2,0,0],0),/seed/);
  assert.equal(galaxySystem(universe,[2,0,0]).id,galaxySystem({...universe,seed:43},[2,0,0]).id);
  assert.notEqual(galaxySystem(universe,[2,0,0]).id,galaxySystem({...universe,namespace:'00000000-0000-4000-8000-000000000001'},[2,0,0]).id);
  const ids=[surveySite(universe).id,neighborSystem(universe).id,frontierSystem(universe).id];
  assert.deepEqual(ids,['sol-signal-4e2e6a64f41c47cba663a3f112173193-0','sector-1-0-0-system-0-4e2e6a64f41c47cba663a3f112173193','sector-1-1-0-system-0-4e2e6a64f41c47cba663a3f112173193']);
});
test('20 pinned fixtures stay byte-identical across 100 reordered passes; chart does not reveal manifests',()=>{
  const frames=Array.from({length:20},(_,i)=>JSON.stringify(fixture(i)));
  const digest=createHash('sha256').update(frames.join('\n')).digest('hex');
  assert.equal(digest,'f6dc21173851323cf1951dc77a0d14bfa11cdd276cb2f911b04d017307e34eb5');
  for(let pass=0;pass<100;pass++){
    for(let j=0;j<20;j++){
      const i=(19-j+pass)%20, full=fixture(i);
      assert.equal(JSON.stringify(full),frames[i]);
      const summary=galaxySummary({...universe,seed:Math.imul(i,2654435761)>>>0},full.sector,full.slot);
      const {schema,star,planets,...expected}=full;
      assert.deepEqual(summary,expected);
      assert.equal(Object.hasOwn(summary,'planets'),false);
    }
  }
});
test('100,000 distinct systems satisfy all current hard world invariants',t=>{
  const start=performance.now(),seen=new Set();
  let planets=0,compact=0;
  for(let i=0;i<100_000;i++){
    const s=galaxySystem(universe,[2+i%250,Math.floor(i/250),i%17-8],i%32);
    assert.ok(!seen.has(s.id)); seen.add(s.id);
    if(s.starKind==='black-hole'){
      assert.equal(s.planets.length,0);
      assert.equal(s.star.id,s.optics.id);
      assert.ok(s.star.radius_m>0);
      assert.ok(!Object.hasOwn(galaxySummary(universe,s.sector,s.slot),'optics'));
      compact++;continue;
    }
    assert.ok(s.planets.length>=2 && s.planets.length<=7);
    let outer=s.star.radius_m;
    for(const [index,p] of s.planets.entries()){
      assert.equal(p.id,`${s.id}/planet/${index}`);
      const {axis_m,eccentricity_ppm,periapsis_m,apoapsis_m,phase_mdeg}=p.orbit;
      assert.ok([p.radius_m,axis_m,eccentricity_ppm,periapsis_m,apoapsis_m,phase_mdeg].every(Number.isSafeInteger));
      assert.ok(p.radius_m>0 && eccentricity_ppm>=0 && eccentricity_ppm<=45_000);
      assert.ok(periapsis_m<=axis_m && axis_m<=apoapsis_m && phase_mdeg>=0 && phase_mdeg<360_000);
      assert.ok(periapsis_m-p.radius_m>=outer+20_000_000);
      outer=apoapsis_m+p.radius_m;
      planets++;
    }
  }
  assert.equal(seen.size,100_000);
  t.diagnostic(`100000 systems, ${planets} planetary orbits; ${compact} compact systems; ${(performance.now()-start).toFixed(0)} ms, local Node only`);
});

test('first local flight frame stays distinct and reachable around all current planet and star surfaces',async ()=>{
  const {firstGalaxyLane,firstGalaxySummary}=await import('../src/shared/galaxy/firstLane.js');
  const dist=(a,b)=>Math.hypot(...a.map((n,i)=>n-b[i]));
  for(let i=0;i<256;i++){
    const u={...universe,seed:Math.imul(i+99,2654435761)>>>0};
    const s=firstGalaxyLane(u);
    const summary=firstGalaxySummary(u);
    assert.equal(s.id,summary.id);
    assert.equal(s.planets.length,summary.planetCount);
    assert.equal(Object.hasOwn(summary,'planets'),false);
    const first=s.planets[0];
    assert.equal(s.planet,first);
    const bodies=[...s.planets,{orbitPos_m:s.star,radius_m:s.starRadius_m}];
    const flightTo=[first.orbitPos_m[0],1.5*first.radius_m+80000,first.orbitPos_m[2]];
    for(const p of bodies){
      for(const q of [s.arrival,s.returnGate.orbitPos_m]) assert.ok(dist(p.orbitPos_m,q)>p.radius_m+4_000_000);
      for(let i=0;i<=16;i++){
        const q=s.arrival.map((x,j)=>x+(flightTo[j]-x)*i/16);
        assert.ok(dist(p.orbitPos_m,q)>p.radius_m);
      }
    }
  }
});
