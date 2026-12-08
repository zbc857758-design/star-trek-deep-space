import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { CONFIG } from '../src/shared/config.js';
import { FlightController } from '../src/shared/flightController.js';
import { PlanetFlight } from '../src/shared/planet/flightEnv.js';
import { sweepSurface, cruiseSurfaceBlocker } from '../src/shared/planet/surfaceSweep.js';

const near = (a, b, tol = 0.002) => assert.ok(Math.abs(a - b) < tol, `${a} != ${b}`);
const norm = ([x, y, z]) => Math.hypot(x, y, z);
const flat = { terrain: { continentAmp: 0, mountainAmp: 0, detailAmp: 0 } };
const body = { key: 'test', R: 2000, center: [0, 0, 0], profile: flat, mu: 0 };
const hull = [{ type: 'obb', center: [0, 0, 0], halfExtents: [10, 20, 120] }];
function setup(bodies = [body]) {
  const config = structuredClone(CONFIG);
  config.ship.colliders = structuredClone(hull);
  const ctrl = new FlightController(config);
  const env = new PlanetFlight(ctrl, config);
  env.bodies = bodies;
  env.primary = bodies[0];
  return { ctrl, env, config };
}

test('跨完整个天体也会在入射侧停止并退出曲速', () => {
  const { ctrl, env } = setup();
  env.p = [-15000, 0, 0];
  ctrl.setAttitude(new Vector3(1, 0, 0), new Vector3(0, 1, 0), 0);
  env.setWarp(true);
  env.warpSpeedLimit = 3e7;
  env.step(1 / 60);
  assert.equal(env.warpActive, false);
  assert.equal(env.groundContact, true);
  near(env.p[0], -2120);
  assert.deepEqual(env.v, [0, 0, 0]);
});

test('大坐标与多个天体：命中最近的一次实际接触，不取最近终点', () => {
  const x = 4e12;
  const nearBody = { ...body, center: [x, 123, -456] };
  const farBody = { ...body, center: [x + 35000, 123, -456] };
  const hit = sweepSurface([x - 2e8, 123, -456], [x + 2e8, 123, -456], [farBody, nearBody]);
  assert.equal(hit.body, nearBody);
  near(hit.position[0], x - body.R);
  near(hit.position[1], 123);
  assert.equal(sweepSurface([x - 1e7, 1e4, -456], [x + 1e7, 1e4, -456], [nearBody]), null);
});

test('离地向外飞和掠过地表不应误判', () => {
  const { ctrl, env } = setup();
  env.p = [0, 0, 2120];
  ctrl.setAttitude(new Vector3(0, 0, 1), new Vector3(0, 1, 0), 0);
  env.setWarp(true);
  env.warpSpeedLimit = 1e5;
  env.step(1 / 60);
  assert.equal(env.warpActive, true);
  assert.ok(env.p[2] > 3500);
  assert.equal(sweepSurface([-3000, 2000, 0], [3000, 2000, 0], [body]), null);
});

test('相机终点在地面上方时，视线仍不能穿过地表', () => {
  const hit = sweepSurface([2060, 0, 0], [0, 2080, 0], [body], 5);
  assert.ok(hit.t > 0 && hit.t < 0.1);
  near(norm(hit.position), 2005);
  assert.equal(sweepSurface([2060, 0, 0], [2200, 190, 0], [body], 5), null);
});

test('舰首朝下和侧翻时，触地高度使用实际姿态而非固定腹部高度', () => {
  for (const [forward, up, expected] of [
    [new Vector3(0, -1, 0), new Vector3(0, 0, 1), 120],
    [new Vector3(0, 0, 1), new Vector3(1, 0, 0), 10],
  ]) {
    const { ctrl, env } = setup();
    ctrl.setAttitude(forward, up, 0);
    env.p = [0, body.R + expected - 2, 0];
    env.step(1 / 60);
    assert.equal(env.groundContact, true);
    near(env.p[1], body.R + expected);
  }
});

test('胶囊代理的端点与半径一起参与触地检测', () => {
  const { env } = setup();
  env.applyColliders([{ type: 'capsule', a: [0, -90, 0], b: [0, 30, 0], radius: 13 }]);
  env.p = [0, body.R + 102, 0];
  env.step(1 / 60);
  assert.equal(env.groundContact, true);
  near(env.p[1], body.R + 103);
});

test('无自定义代理的船不会继承上艘船的代理，也不修改全局配置', () => {
  const { env, config } = setup();
  env.applyColliders([{ type: 'obb', center: [0, 0, 0], halfExtents: [70, 40, 80] }]);
  near(env.restHeight, 40);
  env.applyColliders([]);
  near(env.restHeight, 20);
  assert.deepEqual(config.ship.colliders, hull);
});

test('真实地球地形：大步长曲速仍停在入射半球并尊重当地高度', () => {
  const config = structuredClone(CONFIG);
  const ctrl = new FlightController(config);
  const env = new PlanetFlight(ctrl, config);
  const earth = env.bodies.find((b) => b.key === 'earth');
  assert.ok(earth);
  ctrl.setAttitude(new Vector3(-1, 0, 0), new Vector3(0, 1, 0), 0);
  env.p = [25000000, 0, 0];
  env.setWarp(true);
  env.warpFactor = 1;
  env.warpSpeedLimit = 2.9e8;
  env.step(0.2);
  assert.equal(env.warpActive, false);
  assert.ok(env.p[0] > 0);
  const clearance = env.surfaceRadiusOf(earth, [1, 0, 0]) + env.groundExtent([1, 0, 0]);
  near(env.p[0], clearance);
});

test('moving planetary surface uses the same physics snapshot and consumes a crossing at warp', () => {
  const moving = { ...body, center:[0,3000,0], orbitVelocity_m_s:[0,-6000,0],
    motion: t=>({position:[0,3000-6000*t,0],velocity:[0,-6000,0]}) };
  const { ctrl, env } = setup([moving]);
  env.orbitingBodies=[moving];
  env.p=[-15_000,0,0];
  ctrl.setAttitude(new Vector3(1,0,0),new Vector3(0,1,0),0);
  env.setWarp(true);
  env.warpSpeedLimit=30_000;
  env.step(1);
  assert.equal(env.warpActive,false);
  assert.ok(env.p[0]<-1900);
  assert.deepEqual(moving.center,[0,-3000,0]);
  near(norm(env.p.map((x,i)=>x-moving.center[i])),2000+env.groundExtent(
    env.p.map((x,i)=>x-moving.center[i]).map((x,_,v)=>x/norm(v))),0.005);
  assert.ok(norm(env.v.map((v,i)=>v-moving.orbitVelocity_m_s[i]))<1e-5);
});

test('direct cruise warns before engaging when another body blocks the arrival shell', () => {
  const target={...body,key:'target',center:[12000,0,0]};
  assert.equal(cruiseSurfaceBlocker([-12000,0,0],target.center,3000,[target,body],'target',120)?.body,body);
  assert.equal(cruiseSurfaceBlocker([-12000,8000,0],target.center,3000,[target,body],'target',120),null);
});
