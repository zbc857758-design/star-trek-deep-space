import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { Group, Quaternion, Scene, Vector3 } from 'three';
import { DockingSystem, dockingPose } from '../src/renderer/docking.js';
import { CONFIG } from '../src/shared/config.js';
import { FlightController } from '../src/shared/flightController.js';
import { PlanetFlight } from '../src/shared/planet/flightEnv.js';

const source = readFileSync(new URL('../src/renderer/main.js', import.meta.url), 'utf8');
const part = (first, next) => source.slice(source.indexOf(first), source.indexOf(next));
const load = (id) => JSON.parse(readFileSync(new URL(`../ships/${id}/ship.json`, import.meta.url), 'utf8'));
const galaxy = { ...load('galaxy'), id: 'enterprise-d' };
const spacedock = load('earth-space-dock');
const danube = load('danube');
const excelsior = { ...load('excelsior-1'), id: 'test-excelsior' };

function play({ nested = false, ship = galaxy } = {}) {
  const scene = new Scene();
  const shipRoot = new Group();
  scene.add(shipRoot);
  const group = new Group();
  shipRoot.add(group);
  const controller = new FlightController(CONFIG);
  const env = new PlanetFlight(controller, CONFIG);
  // Loaded assets without authored proxies have model-derived proxies in the game.
  const proxies = ship.colliders?.length ? ship.colliders : [{
    type: 'obb', center: [0, 0, 0], halfExtents: [60, 45, ship.length_m / 2],
  }];
  env.applyColliders(proxies);
  const dock = { id: spacedock.id, def: spacedock, group: new Group(), pos: [1e9, 0, 0],
    quat: new Quaternion(), vel: [0, 0, 7600] };
  scene.add(dock.group);
  const craft = { id: danube.id, def: danube, group: new Group(), quat: new Quaternion(),
    dockedTo: { targetId: ship.id, port: 0 }, vel: [0, 0, 0], pos: [0, 0, 0] };
  const aiShips = [dock];
  if (nested) {
    aiShips.push(craft);
    scene.add(craft.group);
  }
  const none = () => {};
  const world = {
    playerDef: ship, playerGroup: group, shipMetrics: { collisionProxies: proxies },
    scene, shipRoot, aiShips, controller, env, Vector3, dockingPose, keys: {}, warpPending: false,
    autopilot: { cancel: none, stopOrbit: none }, releaseVelHold: none, releaseVelSync: none,
    setRcsGear: none, axisLine: null, colliderGroup: null, rebuildCombat: none,
    window: {}, opsMenu: { render: none }, flashBanner: none,
  };
  const docking = world.docking = new DockingSystem({ env, controller,
    getPlayerDef: () => world.playerDef, getPlayerProxies: () => env.colliders, getEntities: () => aiShips,
  });
  const runtime = vm.runInNewContext(
    part('const _dockOrder =', '/** 相机相对渲染：AI 舰组位置') +
    part('function parkedEntity(', 'function rebuildCombat(') +
    part('function switchPlayerTo(', 'window.__switchShip =') +
    '\n({ switchPlayerTo, resolveDockedPoses })',
    world,
  );
  // Start with a ship using its second own port, not automatic nose port.
  const contact = dockingPose(dock, 0, ship, 1, env.colliders);
  docking.setPlayerDocked({ targetId: dock.id, portIndex: 0 });
  docking.dockMyPortIndex = 1;
  docking.syncDocked();
  assert.ok(new Vector3(...env.p).distanceTo(contact.pos) < 0.001);
  runtime.resolveDockedPoses();
  return { ...runtime, docking, env, world, dock, contact };
}

for (const nested of [false, true]) {
  test(`hand-off keeps exact berth and selected own port (nested=${nested})`, () => {
    const p = play({ nested });
    assert.equal(p.switchPlayerTo(nested ? danube.id : p.dock.id), true);
    p.resolveDockedPoses();
    const parked = p.world.aiShips.find((s) => s.id === galaxy.id);
    const drift = new Vector3(...parked.pos).distanceTo(p.contact.pos);
    assert.ok(drift < 0.001, `Galaxy moved ${drift.toFixed(2)} m while still attached`);
    assert.ok(parked.quat.angleTo(p.contact.quat) < 1e-6);
    assert.equal(parked.dockedTo.myPort, 1);
    assert.equal(p.switchPlayerTo(galaxy.id), true);
    p.docking.syncDocked();
    assert.equal(p.docking.dockMyPortIndex, 1);
    assert.ok(new Vector3(...p.env.p).distanceTo(p.contact.pos) < 0.001);
  });
}

test('mother-side release uses the same own port as the parked child', () => {
  const p = play();
  assert.equal(p.switchPlayerTo(p.dock.id), true);
  p.resolveDockedPoses();
  assert.equal(p.docking.undockChild(galaxy.id), true);
  const released = p.world.aiShips.find((s) => s.id === galaxy.id);
  const wanted = p.contact.pos.clone().addScaledVector(p.contact.portDir, 60);
  assert.ok(new Vector3(...released.pos).distanceTo(wanted) < 0.001);
});

test('explicit aft port remains aft when an Excelsior is switched to AI', () => {
  const p = play({ ship: excelsior });
  assert.equal(p.switchPlayerTo(p.dock.id), true);
  p.resolveDockedPoses();
  const ship = p.world.aiShips.find((s) => s.id === excelsior.id);
  const angle = ship.quat.angleTo(p.contact.quat);
  assert.ok(angle < 1e-6, `docked ship rotated ${(angle * 180 / Math.PI).toFixed(2)} degrees`);
  assert.ok(new Vector3(...ship.pos).distanceTo(p.contact.pos) < 0.001);
});
