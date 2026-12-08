import assert from 'node:assert/strict';
import test from 'node:test';
import { createRoamingRegistry, restoreRoamingRegistry } from '../src/shared/orbits/roamingRegistry.js';
import { ESCAPE_END, ESCAPING_ID, ESCAPE_SI_SCALE, verifyEscapeFixture } from '../tools/chaos-escape-fixture.mjs';

const frame=(position_m,velocity_m_s)=>({position_m,velocity_m_s});
const seg=(from_s,until_s,sector,left,right,source='outer-approximation')=>({
  from_s,until_s,sector,left,right,source,positionError_m:0,velocityError_m_s:0,
});

test('persisted scattering tail keeps the same ID while physically leaving its original sectors',t=>{
  const {result,track,certificate}=verifyEscapeFixture();
  const {length_m,time_s,speed_m_s}=ESCAPE_SI_SCALE;
  const sectorSize_m=149_597_870_700,birth=['602941073947891044','-350000000000000000','0'];
  const registry=createRoamingRegistry({sectorSize_m});
  const id='galaxy/roaming/chaos-fixture/c';
  const toSI=state=>frame(state.position.map(x=>x*length_m),state.velocity.map(x=>x*speed_m_s));
  // Use the validated outgoing tail only, not the lower precision pre-scatter interpolant.
  const tail=result.output.map(x=>x.time).filter(t=>t>=40);
  for(let i=1;i<tail.length;i++){
    const start=tail[i-1],end=tail[i];
    const item=seg(start*time_s,end*time_s,birth,toSI(track.sample(ESCAPING_ID,start)),
      toSI(track.sample(ESCAPING_ID,end)),'mutual-gravity');
    item.positionError_m=certificate.tailPositionError*length_m;
    item.velocityError_m_s=certificate.tailVelocityError*speed_m_s;
    registry.append(id,item);
  }
  const before=registry.sample(id,tail[0]*time_s), atYear7=registry.sample(id,ESCAPE_END*time_s);
  assert.equal(atYear7.id,before.id);
  assert.notDeepEqual(atYear7.sector,before.sector);
  assert.ok(BigInt(atYear7.sector[1])-BigInt(before.sector[1]) < -7n);
  const copy=restoreRoamingRegistry(JSON.parse(JSON.stringify(registry.snapshot())));
  assert.deepEqual(copy.sample(id,ESCAPE_END*time_s),atYear7);
  assert.deepEqual(copy.querySector(atYear7.sector,ESCAPE_END*time_s).objects,[atYear7]);
  assert.equal(copy.querySector(before.sector,ESCAPE_END*time_s).objects.length,0);
  assert.equal(copy.sample(id,ESCAPE_END*time_s+1),null);
  assert.deepEqual(copy.querySector(atYear7.sector,ESCAPE_END*time_s+1).objects,[]);
  t.diagnostic(JSON.stringify({id,sectorsTraversed:Number(BigInt(before.sector[1])-BigInt(atYear7.sector[1])),
    year7BucketCandidates:copy.querySector(atYear7.sector,ESCAPE_END*time_s).candidatesChecked,
    segments:tail.length-1}));
});

test('bucket query never visits unrelated track entries; boundary and overshoot use actual path',()=>{
  const registry=createRoamingRegistry({sectorSize_m:1000,bucket_s:10});
  for(let i=0;i<800;i++){
    registry.append('distant/'+i,seg(0,10,[String(i+100),'0','0'],
      frame([100,100,100],[0,0,0]),frame([100,100,100],[0,0,0])));
  }
  // Endpoints remain in the same sector, but velocity drives an interior excursion.
  registry.append('bends',seg(0,10,['0','0','0'],frame([900,0,0],[400,0,0]),frame([900,0,0],[-400,0,0])));
  assert.deepEqual(registry.querySector(['1','0','0'],5).objects.map(x=>x.id),['bends']);
  assert.deepEqual(registry.querySector(['0','0','0'],5).objects,[]);
  assert.equal(registry.querySector(['1','0','0'],5).candidatesChecked,1);
  assert.equal(registry.querySector(['1','0','0'],11).candidatesChecked,1,'stale in shared time bucket but never returned');
  assert.equal(registry.querySector(['1','0','0'],11).objects.length,0);
  assert.equal(registry.querySector(['1','0','0'],20).candidatesChecked,0);
  assert.equal(registry.querySector(['-90','5','3'],5).candidatesChecked,0);
});

test('no silent extrapolation; a verified continuation can rebase frame and switch force model without changing identity',()=>{
  const registry=createRoamingRegistry({sectorSize_m:1000,bucket_s:10});
  registry.append('traveler',seg(0,10,['0','0','0'],frame([-500,0,0],[100,0,0]),frame([500,0,0],[100,0,0])));
  const join=registry.sample('traveler',10);
  assert.equal(registry.sample('traveler',5).sector[0],'0','0 exactly belongs to sector zero');
  assert.equal(registry.sample('traveler',4.99).sector[0],'-1');
  assert.equal(registry.sample('traveler',11),null);
  assert.throws(()=>registry.append('traveler',seg(11,20,['0','0','0'],frame([500,0,0],[100,0,0]),frame([1500,0,0],[100,0,0]))),/overlaps or gaps/);
  assert.throws(()=>registry.append('traveler',seg(10,20,['1','0','0'],frame([-501,0,0],[100,0,0]),frame([500,0,0],[100,0,0]))),/preserve/);
  // The registry consumes this precomputed output; it does not choose the
  // dynamics or claim the artificial test curve is a gravity solution.
  registry.append('traveler',seg(10,20,['1','0','0'],frame([-500,0,0],[100,0,0]),frame([500,40,0],[99,8,0]),'encounter-gravity'));
  const updated=registry.sample('traveler',10);
  assert.deepEqual(updated.offset_m,join.offset_m);
  assert.deepEqual(updated.velocity_m_s,join.velocity_m_s);
  assert.equal(registry.querySector(updated.sector,10).objects.length,1,'junction indexed by both segments but returned once');
  assert.equal(registry.sample('traveler',20).source,'encounter-gravity');
  assert.equal(registry.sample('traveler',20).sector[0],'1');
  assert.equal(registry.sample('traveler',21),null);
});

test('index overflows are atomic and restore rejects alias addresses and duplicate IDs',()=>{
  const r=createRoamingRegistry({sectorSize_m:1000,bucket_s:10,maxPerBucket:1,maxIndexKeysPerSegment:4});
  const zero=frame([1,0,0],[0,0,0]);
  r.append('first',seg(0,9,['0','0','0'],zero,zero));
  assert.throws(()=>r.append('other',seg(0,9,['0','0','0'],zero,zero)),/at capacity/);
  assert.throws(()=>r.append('wide',seg(0,9,['0','0','0'],zero,frame([5000,0,0],[0,0,0]))),/split interval/);
  assert.equal(r.querySector(['1','0','0'],4).candidatesChecked,0);
  assert.equal(r.sample('wide',4),null);
  assert.throws(()=>r.querySector(['00','0','0'],1),/Invalid sector coordinate/);
  const snapshot=r.snapshot();
  snapshot.records.push(snapshot.records[0]);
  assert.throws(()=>restoreRoamingRegistry(snapshot),/Duplicate/);
});

test('controlled neighboring solar-mass star changes the path across an index boundary',t=>{
  // Independent planar RK4 test-particle reference, normalized so GM=1.
  // Incoming track, star field, and time samples belong to a trusted solver
  // outside the registry; its evidence is checked before those segments enter.
  const initial=[-3,1.25,1.2,0], length=ESCAPE_SI_SCALE.length_m,time=ESCAPE_SI_SCALE.time_s;
  const deriv=([x,y,vx,vy])=>{
    const factor=-1/Math.hypot(x,y)**3;
    return [vx,vy,factor*x,factor*y];
  };
  const step=(s,dt)=>{
    const add=(a,k)=>s.map((x,i)=>x+a[i]*dt*k);
    const a=deriv(s),b=deriv(add(a,.5)),c=deriv(add(b,.5)),d=deriv(add(c,1));
    return s.map((x,i)=>x+dt*(a[i]+2*b[i]+2*c[i]+d[i])/6);
  };
  const trajectory=n=>{
    let s=initial.slice();
    return Array.from({length:120},()=>{
      for(let j=0;j<n;j++)s=step(s,.1/n);
      return s;
    });
  };
  const normal=[initial,...trajectory(24)],fine=[initial,...trajectory(48)];
  assert.ok(normal.every((s,i)=>Math.hypot(...s.map((x,k)=>x-fine[i][k]))<1e-7));
  const energy=([x,y,vx,vy])=>.5*(vx**2+vy**2)-1/Math.hypot(x,y);
  assert.ok(fine.every(s=>Math.abs(energy(s)-energy(initial))<1e-8));
  assert.ok(energy(initial)>0);
  const registry=createRoamingRegistry({sectorSize_m:Math.round(length),bucket_s:86400});
  const anchor=['-4000000000000000000','-2','1'],id='roamer/nearby-star-check';
  const node=([x,y,vx,vy])=>frame([x*length,y*length,0],[vx*length/time,vy*length/time,0]);
  for(let k=1;k<normal.length;k++)registry.append(id,seg((k-1)*.1*time,k*.1*time,
    anchor,node(normal[k-1]),node(normal[k]),'encounter-gravity'));
  const finish=registry.sample(id,12*time), prior=registry.sample(id,0);
  assert.ok(Math.abs(normal.at(-1)[1]-initial[1])>3,'differs from a straight-line coast prediction');
  assert.notDeepEqual(finish.sector,prior.sector);
  assert.deepEqual(registry.querySector(finish.sector,12*time).objects,[finish]);
  t.diagnostic(JSON.stringify({nearbyStarMass_kg:ESCAPE_SI_SCALE.mass_kg,
    crossTrackDeflectionAu:Math.abs(normal.at(-1)[1]-initial[1])*length/149_597_870_700,source:finish.source}));
});
