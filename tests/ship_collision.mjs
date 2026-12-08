import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Quaternion, Vector3 } from 'three';
import { CONFIG } from '../src/shared/config.js';
import { FlightController } from '../src/shared/flightController.js';
import { PlanetFlight } from '../src/shared/planet/flightEnv.js';
import { cameraHullDistance, sweepHull } from '../src/shared/hullCollision.js';
import { dockingPose, DockingSystem } from '../src/renderer/docking.js';
import { loadGlbPoints } from '../tools/glbPoints.mjs';

const read = (id) => JSON.parse(readFileSync(new URL(`../ships/${id}/ship.json`, import.meta.url), 'utf8'));
const danube = read('danube'), spacedock = read('earth-space-dock');
const identity = new Quaternion();
const stationAt = (pos = [0, 0, 0], quat = identity) => ({
  id: spacedock.id, def: spacedock, pos, vel: [0, 0, 0], quat, short: spacedock.shortName,
});

test('Danube 与 Spacedock：小船不能高速穿过站体上下层，也不会撞上空白区', () => {
  const station = stationAt();
  const hull = danube.colliders;
  const upper = sweepHull([-3200, 1980, 0], [3200, 1980, 0], identity, hull, station);
  assert.ok(upper);
  assert.ok(upper.position[0] < -1875);
  assert.equal(upper.normal.x, -1);
  assert.ok(sweepHull([-900, -1500, 0], [900, -1500, 0], identity, hull, station));
  assert.equal(sweepHull([1500, -1500, -1000], [1500, -1500, 1000], identity, hull, station), null);
});

test('Danube 当目标：扫掠同时考虑移动与旋转，以及实际的小船尺寸', () => {
  const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
  const target = { def: danube, collisionPrev: [40, 0, 0], pos: [-40, 0, 0], quat: q };
  const hull = danube.colliders;
  const hit = sweepHull([0, 0, 0], [0, 0, 0], identity, hull, target);
  assert.ok(hit && hit.t > 0 && hit.t < 0.5);
  assert.ok(hit.normal.x < -0.99);
  assert.equal(sweepHull([0, 20, 0], [0, 20, 0], identity, hull, target), null);
});

test('Spacedock 的四个旧端口被移到外部安全泊位，滚转后同样有效', () => {
  const station = stationAt([4e10, 9e9, 3e10], new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.73));
  for (let i = 0; i < spacedock.dockingPorts.length; i++) {
    const pose = dockingPose(station, i, danube);
    const out = pose.pos.clone().addScaledVector(pose.portDir, 400);
    assert.ok(pose.pos.distanceTo(new Vector3(...station.pos)) > 2500);
    assert.equal(sweepHull(out.toArray(), pose.pos.toArray(), pose.quat, danube.colliders, station), null);
    assert.ok(sweepHull(out.toArray(), pose.pos.clone().addScaledVector(pose.portDir, -20).toArray(),
      pose.quat, danube.colliders, station)); // No broad berth exemption.
  }
});

test('Danube 与 Spacedock 的代理覆盖捆绑 GLB 模型的采样几何', () => {
  for (const d of [danube, spacedock]) {
    const file = new URL(`../ships/${d.id}/${d.model}`, import.meta.url);
    const { points, bbox } = loadGlbPoints(file, { sampleStride: 1 });
    const center = bbox.min.map((x, i) => (x + bbox.max[i]) / 2);
    const meters = d.length_m / Math.max(...bbox.min.map((x, i) => bbox.max[i] - x));
    const outside = points.filter(({ x, y, z }) => !d.colliders.some((c) =>
      [x, y, z].every((v, i) => Math.abs((v - center[i]) * meters - c.center[i]) <= c.halfExtents[i] + 1e-4)));
    assert.equal(outside.length, 0, `${d.id} points outside, e.g. ${JSON.stringify(outside.slice(0, 3))}`);
  }
});

for (const stationSpeed of [0, 7600]) {
  test(`Danube 从背侧自动绕行，到 Spacedock 外泊位（站速 ${stationSpeed} m/s）`, () => {
    const station = stationAt([1e9, 0, 0]);
    station.vel = [0, 0, stationSpeed];
    const ctrl = new FlightController(CONFIG);
    const env = new PlanetFlight(ctrl, CONFIG);
    env.applyColliders(danube.colliders);
    env.p = [station.pos[0] - 3500, 1975, 0];
    env.v = station.vel.slice();
    ctrl.setAttitude(new Vector3(0, 1, 0), new Vector3(0, 0, 1), 0);
    const docking = new DockingSystem({ env, controller: ctrl, getPlayerDef: () => danube,
      getPlayerProxies: () => env.colliders, getEntities: () => [station] });
    assert.equal(docking.start(station.id, 0), true);
    for (let i = 0; i < 2400 && docking.isApproaching; i++) {
      const start = env.p.slice();
      const dt = 0.05;
      docking.updateApproach(dt);
      if (docking.isDocked) break;
      env.step(dt);
      station.collisionPrev = station.pos;
      station.pos = station.pos.map((x, j) => x + dt * station.vel[j]);
      assert.equal(sweepHull(start, env.p, ctrl.quaternion, env.colliders, station), null, `step ${i}, leg ${docking.ap?.leg}`);
    }
    assert.equal(docking.isDocked, true, JSON.stringify(docking.last));
    assert.equal(docking.undock(), true);
    assert.equal(docking.isDocked, false);
    assert.equal(sweepHull(env.p, env.p, ctrl.quaternion, env.colliders, station), null);
  });
}

test('Danube 停靠母舰时，旧口在模型内部也不会把穿梭机摆进舰体', () => {
  // Same fallback bounds path used for imported hulls with no authored proxies.
  const target = { def: { classId: 'carrier', dockingPorts: [
    { position: [0, 20, 0], direction: [0, 1, 0] },
  ] }, metrics: { collisionProxies: [
    { type: 'obb', center: [0, 0, 0], halfExtents: [40, 75, 90] },
  ] }, pos: [0, 0, 0], quat: identity };
  const pose = dockingPose(target, 0, danube);
  assert.ok(pose.pos.y > 75 + 11.6);
  const start = pose.pos.clone().addScaledVector(pose.portDir, 100);
  assert.equal(sweepHull(start.toArray(), pose.pos.toArray(), pose.quat, danube.colliders, target), null);
});

test('追尾相机近距离缩放不会落在 Danube 或船坞的碰撞代理内', () => {
  assert.equal(cameraHullDistance([0, 0, -1], danube.colliders, 5, 1), 12.6);
  assert.equal(cameraHullDistance([0, 1, 0], spacedock.colliders, 800, 1), 2901);
  assert.equal(cameraHullDistance([0, -1, 0], spacedock.colliders, 4000, 1), 4000);
});
