import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Quaternion, Vector3 } from 'three';
import { CONFIG } from '../src/shared/config.js';
import { FlightController } from '../src/shared/flightController.js';
import { PlanetFlight } from '../src/shared/planet/flightEnv.js';
import { sweepHull } from '../src/shared/hullCollision.js';
import { assetForCorridor, HANGAR } from '../src/shared/spacedockCorridor.js';
import { dockingPose, DockingSystem } from '../src/renderer/docking.js';

const load = (id) => JSON.parse(readFileSync(new URL(`../ships/${id}/ship.json`, import.meta.url), 'utf8'));
const danube = load('danube'), spacedock = load('earth-space-dock');

function setup({ moving = false, stationCertified = true, playerCertified = true, fromBack = false } = {}) {
  const station = { id: spacedock.id, def: spacedock, pos: [1e9,0,0], quat: new Quaternion(),
    vel: [0,0,moving ? 7600 : 0], metrics: { corridorCertified: stationCertified } };
  const ctrl = new FlightController(CONFIG);
  const env = new PlanetFlight(ctrl, CONFIG);
  env.applyColliders(danube.colliders);
  const docking = new DockingSystem({ env, controller: ctrl, getPlayerDef: () => danube,
    getPlayerProxies: () => env.colliders, getPlayerCertified: () => playerCertified, getEntities: () => [station] });
  const pose = dockingPose(station, HANGAR.index, danube, null, danube.colliders, playerCertified);
  if (pose) {
    env.p = (fromBack
      ? new Vector3(...station.pos).addScaledVector(pose.portDir, -3500)
      : pose.pos.clone().addScaledVector(pose.portDir, HANGAR.outer-HANGAR.centerAtBerth+650)).toArray();
    ctrl.setAttitude(pose.forward, pose.up, 0);
  }
  env.v = station.vel.slice();
  const dt = 0.05, radius = 6.8e6;
  let omega = moving ? 7600/radius : 0, time = 0;
  function tick() {
    docking.updateApproach(dt);
    const start = env.p.slice();
    station.collisionPrev = station.pos.slice();
    station.collisionPrevQuat = station.quat.clone();
    station.collisionPrevVel = station.vel.slice();
    env.step(dt);
    time += dt;
    const angle = omega*time;
    station.pos = [1e9 + radius*(Math.cos(angle)-1), 0, radius*Math.sin(angle)];
    station.vel = [-Math.sin(angle)*omega*radius,0,Math.cos(angle)*omega*radius];
    station.quat.setFromAxisAngle(new Vector3(0,1,0), -angle);
    docking.syncGuide(dt);
    docking.syncDocked();
    if (!docking.isDocked) {
      const safe = docking.insideCertifiedGuide(station, start, env.p);
      const hit = sweepHull(start,env.p,ctrl.quaternion,env.colliders,station);
      assert.ok(!hit || safe, JSON.stringify({g:docking.guide, last:docking.last, hit}));
      if (docking.guide && hit) {
        const obstruction = { id:'other', def:danube, pos:env.p.slice(), quat:new Quaternion() };
        assert.equal(docking.insideCertifiedGuide(obstruction, start, env.p),false);
        assert.equal(docking.insideCertifiedGuide(station, start, [env.p[0],env.p[1]+20,env.p[2]]),false);
      }
    }
    docking.finishGuideFrame();
  }
  return { station, ctrl, env, docking, tick };
}

test('verified hashes match the original station and shuttle GLB files', () => {
  for (const def of [danube,spacedock]) {
    const cert = assetForCorridor(def);
    assert.ok(cert);
    const digest = createHash('sha256').update(readFileSync(new URL(`../ships/${def.classId}/${def.model}`,import.meta.url))).digest('hex');
    assert.equal(digest, cert.sha);
    assert.equal(assetForCorridor({...def,length_m:def.length_m+1}),null);
    assert.equal(assetForCorridor({...def,model_rotation_deg:[0,1,0]}),null);
  }
});

test('unverified replacements only offer the original four ports', () => {
  for (const options of [{stationCertified:false}, {playerCertified:false}]) {
    const {station,docking} = setup(options);
    assert.equal(docking.portOptions(station.id).length,4);
    assert.equal(dockingPose(station,HANGAR.index,danube,null,danube.colliders),null);
    assert.equal(dockingPose(station,HANGAR.index,{classId:'galaxy'},null,[],true),null);
    assert.equal(docking.start(station.id,HANGAR.index),false);
  }
});

for (const [moving, fromBack] of [[false,false], [true,false], [true,true]]) {
  test(`Danube 进内泊位后沿原路退出 / moving=${moving} fromBack=${fromBack}`, () => {
    const {station,env,docking,tick} = setup({moving,fromBack});
    assert.equal(docking.portOptions(station.id)[4].index,HANGAR.index);
    assert.equal(docking.start(station.id,HANGAR.index),true);
    for (let i=0;i<4200 && !docking.isDocked;i++) tick();
    assert.ok(docking.isDocked,JSON.stringify({g:docking.guide, ap:docking.ap, last:docking.last}));
    const pose=dockingPose(station,HANGAR.index,danube,null,danube.colliders,true);
    assert.ok(pose.pos.distanceTo(new Vector3(...env.p))<0.01);
    assert.equal(docking.undock(),true);
    assert.ok(docking.guide && docking.guide.out);
    for (let i=0;i<3000&&docking.guide;i++) tick();
    assert.equal(docking.mode,'idle');
    assert.ok(new Vector3(...env.p).distanceTo(new Vector3(...station.pos))>2500);
  });
}

test('中途取消改为退出，不解除引导或把船丢在站体内', () => {
  const {station,docking,tick} = setup();
  docking.start(station.id,HANGAR.index);
  for (let i=0;i<3600 && (!docking.guide || docking.guide.s>1300);i++) tick();
  assert.ok(docking.guide?.s<=1300);
  assert.equal(docking.cancelApproach(),true);
  assert.equal(docking.guide.out,true);
  for (let i=0;i<3000 && docking.guide;i++) tick();
  assert.equal(docking.mode,'idle');
});

test('场景指定 5 号口时恢复到机库内，不误用 4 号外泊位', () => {
  const {station,env,docking} = setup();
  assert.equal(docking.restoreScenarioDock({targetId:station.id, port:HANGAR.index}),true);
  assert.equal(docking.docked.portIndex,HANGAR.index);
  const pose = dockingPose(station,HANGAR.index,danube,null,danube.colliders,true);
  assert.ok(pose.pos.distanceTo(new Vector3(...env.p))<0.001);
  assert.equal(docking.undock(),true);
  assert.ok(docking.guide?.out);
});

test('不支持的场景泊位、缺失母舰与未经验证的 5 号口不改动初始位置', () => {
  for (const options of [{stationCertified:false}, {playerCertified:false}]) {
    const {station,env,docking} = setup(options);
    const before = env.p.slice();
    for (const rel of [{targetId:station.id,port:HANGAR.index},
      {targetId:station.id,port:99},{targetId:'missing',port:0}]) {
      assert.equal(docking.restoreScenarioDock(rel),false);
      assert.equal(docking.isDocked,false);
      assert.deepEqual(env.p,before);
    }
    assert.equal(docking.restoreScenarioDock({targetId:station.id,port:3}),true);
    assert.equal(docking.docked.portIndex,3);
  }
});

test('共用同一 GLB 的改尺寸船体不能借用原版的机库认证', () => {
  const {station,docking} = setup();
  assert.equal(dockingPose(station,HANGAR.index,{...danube,length_m:24},null,danube.colliders,true),null);
  const altered = {...station,def:{...spacedock,model_rotation_deg:[0,1,0]}};
  assert.equal(dockingPose(altered,HANGAR.index,danube,null,danube.colliders,true),null);
  station.dead=true;
  assert.equal(docking.portOptions(station.id).length,4);
});

test('time acceleration is constrained before the guide engages and during exit', () => {
  const {station,docking,tick} = setup({moving:true,fromBack:true});
  assert.equal(docking.limitTimeScale(100000),100000);
  assert.ok(docking.start(station.id,HANGAR.index));
  assert.equal(docking.guide,null);
  assert.equal(docking.limitTimeScale(100000),1);
  assert.equal(docking.limitTimeScale(0.1),0.1);
  for (let i=0;i<4200 && !docking.guide;i++) tick();
  assert.ok(docking.guide);
  for (let i=0;i<3000 && !docking.isDocked;i++) tick();
  assert.ok(docking.isDocked);
  assert.ok(docking.undock());
  assert.equal(docking.limitTimeScale(100000),1);
});

test('hangar guide stays still on a render frame with no physics ticks', () => {
  const {station,env,docking} = setup();
  assert.ok(docking.restoreScenarioDock({targetId:station.id,port:HANGAR.index}));
  assert.ok(docking.undock());
  const start = env.p.slice();
  const s = docking.guide.s;
  docking.syncGuide(0);
  assert.deepEqual(env.p,start);
  assert.equal(docking.guide.s,s);
  docking.syncGuide(1/600);
  assert.ok(docking.guide.s > s);
  assert.ok(docking.guide.s - s <= HANGAR.speed / 600 + 1e-9);
});
