import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {roamingRecord,createRoamingWorld} from '../src/main/roamingWorld.js';
const data=JSON.parse(readFileSync(new URL('../src/main/roamingPlanet-v1.json',import.meta.url),'utf8'));
const AU=data.config.sectorSize_m;
const base=roamingRecord({namespace:'4e2e6a64-f41c-47cb-a663-a3f112173193'},1_780_000_000);
test('softless gravity certificate and sparse identity verify real grid crossing without a teleport',t=>{
  assert.ok(data.proof.sevenYearDeflection_AU>35);
  assert.ok(data.proof.maxPosition_m<20_000);
  assert.ok(data.proof.maxVelocity_m_s<.3);
  assert.ok(data.proof.northClosest_AU<.9);
  const world=createRoamingWorld(), query=t=>world.locate(base,base.epoch_s+t);
  let a=0,b=365*86400;
  while(b-a>1){
    const m=Math.floor((a+b)/2);
    if(Number(query(m).position.sector[1])<0)a=m;else b=m;
  }
  const south=query(a),north=query(b);
  assert.equal(south.position.sector[1],'-1');
  assert.equal(north.position.sector[1],'0');
  assert.equal(south.id,north.id);
  const pos=r=>r.position.offset_m.map((x,i)=>x+Number(r.position.sector[i])*AU);
  const v=south.position.velocity_m_s;
  const d=pos(north).map((x,i)=>x-pos(south)[i]-v[i]);
  assert.ok(Math.hypot(...d)<2,'position step matches velocity, not a regional respawn');
  assert.ok(Math.hypot(...north.position.velocity_m_s.map((x,i)=>x-v[i]))<1);
  assert.ok(south.candidatesChecked<=5&&north.candidatesChecked<=5);
  t.diagnostic(JSON.stringify({crossingSeconds:b,continuousResidual_m:Math.hypot(...d),candidates:north.candidatesChecked}));
});
