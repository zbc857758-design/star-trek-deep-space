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

function setup({ moving = false, stationCertified = true, playerCertified = true, fromBack = false, jitter = false, others = [] } = {}) {
  const station = { id: spacedock.id, def: spacedock, pos: [1e9,0,0], quat: new Quaternion(),
    vel: [0,0,moving ? 7600 : 0], metrics: { corridorCertified: stationCertified } };
  const ctrl = new FlightController(CONFIG);
  const env = new PlanetFlight(ctrl, CONFIG);
  env.applyColliders(danube.colliders);
  const docking = new DockingSystem({ env, controller: ctrl, getPlayerDef: () => danube,
    getPlayerProxies: () => env.colliders, getPlayerCertified: () => playerCertified, getEntities: () => [station, ...others] });
  const pose = dockingPose(station, HANGAR.index, danube, null, danube.colliders, playerCertified);
  if (pose) {
    env.p = (fromBack
      ? new Vector3(...station.pos).addScaledVector(pose.portDir, -3500)
      : pose.pos.clone().addScaledVector(pose.portDir, HANGAR.outer-HANGAR.centerAtBerth+650)).toArray();
    ctrl.setAttitude(pose.forward, pose.up, 0);
  }
  env.v = station.vel.slice();
  const dt = 0.05, radius = 6.8e6;
  let omega = moving ? 7600/radius : 0, time = 0, acc = 0, frame = 0;
  function tick() {
    const raw = jitter ? [0.005,0.1,0.004,0.035,0.015][frame++%5] : dt;
    docking.updateApproach(raw);
    const start = env.p.slice();
    station.collisionPrev = station.pos.slice();
    station.collisionPrevQuat = station.quat.clone();
    const before = env.time;
    if (jitter) {
      const fixed = CONFIG.sim.fixedStep_s;
      acc += raw;
      for (let i=0;acc>=fixed && i<8;i++,acc-=fixed) env.advance(fixed,1);
    } else env.step(dt);
    const elapsed = env.time-before;
    if (elapsed>0) station.guidanceSample = {quat:station.collisionPrevQuat.clone(),vel:station.vel.slice(),dt:elapsed};
    time += elapsed;
    const angle = omega*time;
    station.pos = [1e9 + radius*(Math.cos(angle)-1), 0, radius*Math.sin(angle)];
    station.vel = [-Math.sin(angle)*omega*radius,0,Math.cos(angle)*omega*radius];
    station.quat.setFromAxisAngle(new Vector3(0,1,0), -angle);
    docking.syncGuide(elapsed);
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

test('orbital guidance uses the station sample interval, not the next render interval',()=>{
  function command(nextFrameDt) {
    const {station,env,docking} = setup({moving:true});
    // Last physics frame advanced by 100 ms; upcoming render could take 5 ms.
    station.collisionPrevQuat = station.quat.clone().setFromAxisAngle(new Vector3(0,1,0),0.00012);
    station.collisionPrevVel = [-0.88,0,7600];
    station.guidanceSample = {quat:station.collisionPrevQuat,vel:station.collisionPrevVel,dt:0.1};
    assert.ok(docking.start(station.id,HANGAR.index));
    docking.updateApproach(nextFrameDt);
    return new Vector3(...env.autoVel);
  }
  const commandDifference = command(0.1).distanceTo(command(0.005));
  assert.ok(commandDifference < 1e-6, `Frame cadence changed guidance by ${commandDifference.toFixed(2)} m/s`);
});

test('irregular render frames and zero-step frames still permit a moving-station round trip',()=>{
  const {station,docking,tick} = setup({moving:true,fromBack:true,jitter:true});
  assert.ok(docking.start(station.id,HANGAR.index));
  for (let i=0;i<7600 && !docking.isDocked;i++) tick();
  assert.ok(docking.isDocked,JSON.stringify({guide:docking.guide,ap:docking.ap,last:docking.last}));
  assert.ok(docking.undock());
  for (let i=0;i<7600 && docking.guide;i++) tick();
  assert.equal(docking.mode,'idle');
});

test('外泊位最后吸合不会穿过挡在泊位前的第三方舰体', () => {
  const others = [];
  const {station,env,ctrl,docking} = setup({others});
  const banners = [];
  docking.onBanner = (message) => banners.push(message);
  assert.equal(docking.start(station.id,0),true);
  const pose = dockingPose(station,0,danube,null,env.colliders,true);
  const start = pose.pos.clone().addScaledVector(pose.portDir,4).toArray();
  env.p = start.slice();
  ctrl.position.set(...start);
  ctrl.setAttitude(pose.forward,pose.up,0);
  docking.ap.leg = 100; // already aligned after completing the staging path
  const blocker = {id:'passing-shuttle', pos:pose.pos.clone().addScaledVector(pose.forward,10).toArray(),
    quat:pose.quat.clone(), def:{colliders:[{type:'obb',center:[0,0,0],halfExtents:[1,1,0.25]}]}};
  others.push(blocker);
  assert.equal(sweepHull(start,start,pose.quat,env.colliders,blocker),null);
  assert.ok(sweepHull(start,pose.pos.toArray(),pose.quat,env.colliders,blocker));
  docking.updateApproach(0.05);
  assert.equal(docking.isDocked,false);
  assert.equal(docking.isApproaching,false);
  assert.deepEqual(env.p,start);
  assert.equal(env.autoVel,null);
  assert.match(banners.at(-1), /泊位被阻挡.*passing-shuttle/);
  others.length = 0;
  assert.ok(docking.start(station.id,0));
  docking.ap.leg = 100;
  docking.updateApproach(0.05);
  assert.equal(docking.isDocked,true);
  assert.ok(pose.pos.distanceTo(new Vector3(...env.p)) < 0.001);
});

test('即使不平移，外泊位已有舰体重叠也不吸合', () => {
  const others = [];
  const {station,env,ctrl,docking} = setup({others});
  assert.ok(docking.start(station.id,0));
  const pose = dockingPose(station,0,danube,null,env.colliders,true);
  env.p = pose.pos.toArray();
  ctrl.position.copy(pose.pos);
  ctrl.setAttitude(pose.forward,pose.up,0);
  docking.ap.leg = 100;
  others.push({id:'blocked-berth',pos:env.p.slice(),quat:pose.quat.clone(),
    def:{colliders:[{type:'obb',center:[0,0,0],halfExtents:[1,1,1]}]}});
  docking.updateApproach(0.05);
  assert.equal(docking.isDocked,false);
  assert.equal(docking.isApproaching,false);
  assert.deepEqual(env.p,pose.pos.toArray());
});

test('外泊位解除对接时，前方有舰体就保持停靠', () => {
  const others = [];
  const {station,env,docking} = setup({others});
  const banners = [];
  docking.onBanner = (message) => banners.push(message);
  assert.ok(docking.restoreScenarioDock({targetId:station.id,port:0}));
  const pose = dockingPose(station,0,danube,null,env.colliders,true);
  const start = env.p.slice();
  const end = pose.pos.clone().addScaledVector(pose.portDir,60).toArray();
  const blocker = {id:'shuttle-on-exit',pos:pose.pos.clone().addScaledVector(pose.portDir,30).toArray(),
    quat:pose.quat.clone(),def:{colliders:[{type:'obb',center:[0,0,0],halfExtents:[1,2,1]}]}};
  others.push(blocker);
  assert.ok(sweepHull(start,end,pose.quat,env.colliders,blocker));
  assert.equal(docking.undock(), false);
  assert.equal(docking.isDocked,true);
  assert.deepEqual(env.p,start);
  assert.match(banners.at(-1), /shuttle-on-exit/);
  others.length = 0;
  assert.ok(docking.undock());
  assert.equal(docking.isDocked,false);
  assert.deepEqual(env.p,end);
});

test('母舰放出子舰前检查整个离泊路径，堵住时保留原位和对接关系', () => {
  const def = { id: 'carrier-audit', length_m: 100, dockingPorts: [
    { position: [0, 0, 0], direction: [0, 0, 1], radius_m: 20 },
  ] };
  const controller = new FlightController(CONFIG);
  const env = new PlanetFlight(controller, CONFIG);
  env.p = [1e9, 0, 0];
  env.v = [0, 0, 7];
  const parent = { id: def.id, def, pos: env.p, vel: env.v, quat: controller.quaternion };
  const pose = dockingPose(parent, 0, danube);
  assert.ok(pose);
  const start = pose.pos.toArray(), end = pose.pos.clone().addScaledVector(pose.portDir, 60).toArray();
  const child = { id: 'child-audit', def: danube, pos: start.slice(), vel: env.v.slice(), quat: pose.quat.clone(),
    dockedTo: { targetId: def.id, port: 0 } };
  const blocker = { id: 'traffic-audit', pos: pose.pos.clone().addScaledVector(pose.portDir, 30).toArray(),
    quat: pose.quat.clone(), def: { colliders: [{ type: 'obb', center: [0, 0, 0], halfExtents: [1, 1, 1] }] } };
  const ships = [child,blocker], messages = [];
  const docking = new DockingSystem({ env, controller, getPlayerDef: () => def, getEntities: () => ships,
    onBanner: (msg) => messages.push(msg) });
  const hit = sweepHull(start, end, pose.quat, danube.colliders, blocker);
  assert.ok(hit && hit.t > 0 && hit.t < 1);
  assert.equal(docking.undockChild(child.id), false);
  assert.deepEqual(child.dockedTo, { targetId: def.id, port: 0 });
  assert.deepEqual(child.pos, start);
  assert.match(messages.at(-1), /traffic-audit/);
  ships.pop();
  assert.equal(docking.undockChild(child.id), true);
  assert.equal(child.dockedTo, null);
  assert.deepEqual(child.pos, end);
  assert.deepEqual(child.vel, env.v);
});
