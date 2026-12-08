import test from 'node:test';
import assert from 'node:assert/strict';
import {compactSummary,compactScene,nearbyCompactLane,nearbyCompactSummary} from '../src/shared/galaxy/compactCatalog.js';
import {galaxyAddress,galaxySummary,galaxySystem} from '../src/shared/galaxy/generation.js';
const base={namespace:'4e2e6a64-f41c-47cb-a663-a3f112173193',seed:42,generation:1};
const sample=i=>({...base,seed:Math.imul(2654435761,i)>>>0});

test('new compact catalog is sparse, deterministic and leaves prior address lanes alone',()=>{
  const hits=[];
  for(let i=0;i<8192;i++){
    const xyz=[3+(i>>4),2,-4],slot=16+i%16;
    const s=compactSummary(base,xyz,slot);
    if(s){assert.equal(s.id,galaxyAddress(base.namespace,xyz,slot).id);hits.push(s);}
  }
  assert.ok(hits.length>30&&hits.length<110,'expected a rare class, not a guaranteed spawn per address');
  assert.equal(compactSummary(base,[2,0,0],0),null);
  assert.equal(compactSummary(base,[2,1,0],9),null);
  assert.equal(compactSummary(base,[2,1,0],10),null);
  assert.deepEqual(nearbyCompactSummary(base),nearbyCompactSummary({...base}));
  const s=nearbyCompactSummary(base);
  assert.ok(s&&!s.optics&&!s.planets&&!s.navigation);
  assert.throws(()=>compactScene(base,{...s,id:s.id+'bad'},123),/address/);
});

test('256 independent universe seeds keep reachable observation paths outside the no-flight zone',()=>{
  const masses=new Set(), spins=new Set(), locations=new Set();let quiet=0, active=0;
  for(let i=0;i<256;i++){
    const u=sample(i),s=nearbyCompactSummary(u);
    if(!s)continue;
    const sys=compactScene(u,s,123);
    assert.deepEqual(compactScene({...u},s,123),sys);
    assert.equal(nearbyCompactLane(u).id,sys.id);
    assert.equal(sys.epoch_s,123);
    assert.equal(sys.planet.fixedHazard,true);
    assert.ok(Math.abs(sys.planet.visualRadius_m*1024/sys.optics.rg_m-sys.optics.horizon_rg)<1e-12);
    assert.deepEqual(galaxySummary(u,s.sector,s.slot),s);
    assert.deepEqual(galaxySystem(u,s.sector,s.slot).optics,sys.optics);
    const g=sys.optics.rg_m/1024, p=sys.navigation[0];
    assert.ok(Math.abs(Math.hypot(...p.orbitPos_m)/g-63)<1e-10);
    const radial=p.orbitPos_m.map(x=>x/(63*g));
    const dot=(a,b)=>a.reduce((v,x,i)=>v+x*b[i],0);
    assert.ok(dot(radial,sys.optics.rotationAxis)>.1&&dot(radial,sys.optics.rotationAxis)<.36);
    for(const q of [sys.arrival,sys.returnGate.orbitPos_m]){
      for(let n=0;n<=20;n++){
        const d=q.map((x,j)=>x+(p.orbitPos_m[j]-x)*n/20);
        assert.ok(Math.hypot(...d)-5_000_000>Math.max(38*g,sys.planet.radius_m));
      }
    }
    assert.ok(Math.hypot(...sys.arrival.map((v,j)=>v-p.orbitPos_m[j]))>8e6);
    masses.add(sys.optics.massSolar);spins.add(sys.optics.spin);locations.add(sys.id);
    if(sys.optics.feeding===0)quiet++;else active++;
  }
  assert.ok(masses.size>248&&spins.size>248&&locations.size>140&&quiet>30&&active>160);
});
