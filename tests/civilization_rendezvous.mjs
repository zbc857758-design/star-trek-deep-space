import assert from 'node:assert/strict';
import {test} from 'node:test';
import {MEET,canOfferRendezvous,newRendezvous,rendezvousTarget,validRendezvous,canCompleteRendezvous} from '../src/shared/galaxy/rendezvous.js';
const at=1_780_000_000_000;
const planet={id:'world',name:'test',radius_m:950_000,gravity_surface:4.4,orbitPos_m:[10e6,9e6,6e6],orbitVelocity_m_s:[210,0,-40]};
const pos=[10e6,10e6,6e6];
test('capability and permission gate civilian launch',()=>{
  assert.ok(canOfferRendezvous({signal:true,tech:{propulsion:4,comms:2}},'open'));
  for(const [signal,propulsion,comms,channel] of [[false,5,5,'open'],[true,3,5,'open'],[true,5,1,'open'],[true,5,5,'restricted']])
    assert.equal(canOfferRendezvous({signal,tech:{propulsion,comms}},channel),false);
});
test('rendezvous follows a clear analytic orbit and only accepts local slow-speed consent',()=>{
  const log=newRendezvous(planet,pos,at);
  assert.ok(validRendezvous(log));
  const t=rendezvousTarget(planet,log,at+127000);
  const d=Math.hypot(...t.orbitPos_m.map((x,i)=>x-planet.orbitPos_m[i]));
  assert.ok(d-planet.radius_m>=750_000);
  const v=t.orbitVelocity_m_s.map((x,i)=>x-planet.orbitVelocity_m_s[i]);
  assert.ok(Math.abs(Math.hypot(...v)-Math.sqrt(planet.gravity_surface*planet.radius_m**2/d))<1e-8);
  const p=t.orbitPos_m.map((x,i)=>x+(i===0?12_000:0));
  assert.ok(canCompleteRendezvous(t,p,t.orbitVelocity_m_s,true));
  assert.ok(!canCompleteRendezvous(t,p,t.orbitVelocity_m_s,false));
  assert.ok(!canCompleteRendezvous(t,p,t.orbitVelocity_m_s.map(x=>x+300),true));
  assert.ok(!canCompleteRendezvous(t,t.orbitPos_m,t.orbitVelocity_m_s,true));
  assert.equal(rendezvousTarget(planet,log,at+MEET.lifetime_ms+1),null);
  const met={...log,outcome:'met',closedAt_ms:at+127000};
  assert.ok(validRendezvous(met));assert.equal(rendezvousTarget(planet,met,at+127000),null);
  assert.ok(rendezvousTarget(planet,met,at+127000,true),'show ship after exchange, do not vanish on confirmation');
  assert.equal(rendezvousTarget(planet,{...met,outcome:'withdrawn'},at+127000,true),null);
});
