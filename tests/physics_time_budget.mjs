import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { CONFIG } from '../src/shared/config.js';
import { FlightController } from '../src/shared/flightController.js';
import { PlanetFlight } from '../src/shared/planet/flightEnv.js';

const dt = 1 / 60;
const newEnv = () => {
  const config=structuredClone(CONFIG);
  const controller=new FlightController(config);
  return new PlanetFlight(controller,config);
};
const snapshot = env => [env.p,env.v,env.time,env.controller.quaternion.toArray()];
const trace = env => {
  const steps=[];
  const step=env.step.bind(env);
  env.step=(time,input)=>{
    steps.push(time);
    return step(time,input);
  };
  return steps;
};

test('a generous frame budget leaves 1× steps and flight state exactly unchanged',()=>{
  const reference=newEnv(),budgeted=newEnv();
  const first=trace(reference),second=trace(budgeted);
  for(let i=0;i<45;i++){
    const input={pitchDir:i<12?1:0,rcs:[0,0,0]};
    reference.advance(dt,1,input);
    const actual=budgeted.advance(dt,1,input,undefined,{maxSubsteps:64});
    assert.equal(actual.steps,1);
    assert.equal(actual.truncated,false);
  }
  assert.deepEqual(first,second);
  assert.deepEqual(snapshot(reference),snapshot(budgeted));
});

test('1000× cap keeps the same collision substeps; 1× does not replay discarded work',()=>{
  const reference=newEnv(),budgeted=newEnv();
  for(const env of [reference,budgeted]){
    env.setImpulseMode('high');
    env.setImpulse(true,6);
  }
  const first=trace(reference),second=trace(budgeted);
  const input={rcs:[0,0,0]};
  const full=reference.advance(dt,1000,input);
  const bounded=budgeted.advance(dt,1000,input,undefined,{maxSubsteps:64});
  assert.ok(full.steps>bounded.steps);
  assert.equal(bounded.steps,64);
  assert.equal(bounded.truncated,true);
  assert.ok(bounded.simulated_s<full.simulated_s);
  assert.deepEqual(first.slice(0,64),second);
  assert.ok(second.every(time=>time<=0.028));
  const time=budgeted.time;
  const slow=budgeted.advance(dt,1,input,undefined,{maxSubsteps:64});
  assert.equal(slow.truncated,false);
  assert.ok(Math.abs((budgeted.time-time)-dt)<1e-9);
});

test('an expired frame deadline returns without work; deadline is checked again after each completed step',t=>{
  const env=newEnv();
  let now=10;
  t.mock.method(globalThis.performance,'now',()=>now);
  const exhausted=env.advance(dt,1000,{},undefined,{maxSubsteps:64,deadline_ms:10});
  assert.deepEqual(exhausted,{steps:0,simulated_s:0,truncated:true});
  const actual=env.advance(dt,1000,{},()=>{now+=2;},{maxSubsteps:64,deadline_ms:15});
  assert.equal(actual.steps,3);
  assert.equal(actual.truncated,true);
  assert.equal(env.time,actual.simulated_s);
  // A second fixed outer tick in the same render frame shares the deadline.
  assert.deepEqual(env.advance(dt,1000,{},undefined,{maxSubsteps:61,deadline_ms:15}),exhausted);
});

test('a remaining budget cannot resume processing after an emergency Moon warp dropout',()=>{
  const env=newEnv(),moon=env.bodies.find(body=>body.key==='moon');
  env.p=moon.center.map((x,i)=>x+(i===0?moon.R+930_000:0));
  env.controller.setAttitude(new Vector3(-1,0,0),new Vector3(0,1,0),0);
  env.manualWarpSafety=true;
  env.setWarp(true);
  env.warpFactor=5.5;
  const actual=env.advance(dt,1000,{},undefined,{maxSubsteps:64});
  assert.equal(actual.steps,1);
  assert.equal(actual.truncated,false);
  assert.ok(env.warpSafety);
  assert.equal(env.landed,false);
  assert.equal(env.warpSafety.buffer_m,500_000);
  assert.ok(env.altitude>=500_000);
});
