import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {CONFIG} from '../src/shared/config.js';
import {FlightController} from '../src/shared/flightController.js';
import {PlanetFlight} from '../src/shared/planet/flightEnv.js';

const flat={terrain:{continentAmp:0,mountainAmp:0,detailAmp:0}};
const moon={key:'moon-test',R:1_737_400,center:[0,0,0],profile:flat,mu:0};
const tol=(actual,expected)=>assert.ok(Math.abs(actual-expected)<0.002,`${actual} != ${expected}`);
function launch({body=moon,position=[-4e6,0,0],forward=[1,0,0],manual=true,speed=3e8}={}) {
  const cfg=structuredClone(CONFIG);
  cfg.ship.colliders=[{type:'obb',center:[0,0,0],halfExtents:[10,20,120]}];
  const ctrl=new FlightController(cfg),env=new PlanetFlight(ctrl,cfg);
  env.bodies=[body];env.primary=body;env.p=position.slice();
  ctrl.setAttitude(new Vector3(...forward),new Vector3(0,1,0),0);
  if(manual)env.manualWarpSafety=true;
  env.warpFactor=9;env.setWarp(true);env.warpSpeedLimit=speed;
  return env;
}

test('manual warp crosses neither terrain nor the 500 km terrain clearance during a full through-sweep',()=>{
  const env=launch();
  let n=0;
  env.advance(1/60,100,{},()=>n++);
  assert.equal(n,1,'no accelerated coast after the emergency exit');
  assert.equal(env.warpActive,false);
  assert.deepEqual(env.warpSafety,{body:moon,buffer_m:500_000});
  assert.equal(env.groundContact,false);
  assert.equal(env.landed,false);
  tol(env.p[0],-(moon.R+500_000+120));
  assert.deepEqual(env.v,[0,0,0]);
  env.step(1/60);
  assert.equal(env.warpSafety,null);
});

test('manual warp clears generated terrain, not merely the base radius',()=>{
  const body={...moon,profile:{terrain:{continentAmp:1000,mountainAmp:3200,detailAmp:700}}};
  const env=launch({body});
  const terrain=env.surfaceRadiusOf(body,[-1,0,0]);
  assert.notEqual(terrain,body.R);
  env.step(1/60);
  tol(-env.p[0]-terrain-env.groundExtent([-1,0,0]),500_000);
});

test('inside the shell inward warp stops in place, outward escape and clear flyby still work',()=>{
  const position=[-(moon.R+80_000),0,0];
  const inward=launch({position});
  inward.step(1/60);
  assert.deepEqual(inward.p,position);
  assert.equal(inward.warpActive,false);
  assert.equal(inward.warpSafety.body,moon);
  const outward=launch({position,forward:[-1,0,0]});
  outward.step(1/60);
  assert.equal(outward.warpActive,true);
  assert.ok(outward.p[0]<position[0]-500_000);
  const miss=launch({position:[-4e6,0,moon.R+501_000]});
  miss.step(1/30);
  assert.equal(miss.warpActive,true);
  assert.equal(miss.warpSafety,null);
});

test('guided and sub-threshold bodies retain actual hull contact',()=>{
  for(const env of [launch({manual:false}),launch({body:{...moon,R:1000}})]) {
    assert.equal(env.warpSafety,null);
    env.step(1/30);
    assert.equal(env.warpActive,false);
    assert.equal(env.groundContact,true);
    assert.equal(env.warpSafety,null);
    tol(env.p[0],-(env.primary.R+120));
  }
});

test('moving bodies use relative sweep and retain 500 km clearance at the new center',()=>{
  const velocity=[42_000,3000,0];
  const body={...moon,center:[0,0,0],orbitVelocity_m_s:[0,0,0],
    motion:t=>({position:velocity.map(x=>x*t),velocity})};
  const env=launch({body});
  env.orbitingBodies=[body];
  env.step(1/60);
  assert.equal(env.warpSafety.body,body);
  const d=env.p.map((x,i)=>x-body.center[i]);
  tol(Math.hypot(...d)-body.R-env.groundExtent(d.map(x=>x/Math.hypot(...d))),500_000);
  assert.deepEqual(env.v,velocity);
});
