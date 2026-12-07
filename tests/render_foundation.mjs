import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Vector3 } from 'three';
import { CONFIG } from '../src/shared/config.js';
import { FxLayer } from '../src/renderer/combat/fxLayer.js';

test('camera-relative positioning keeps a small local offset at solar-system scale', () => {
  const camera = new Vector3(1.5e12, -3e11, 8e11);
  const position = camera.clone().add(new Vector3(0.125, 1, -4));
  assert.equal(Math.fround(position.x) - Math.fround(camera.x), 0);
  assert.deepEqual(position.sub(camera).toArray().map(Math.fround), [0.125, 1, -4]);
});

test('ordinary fixed-point depth aliases surfaces separated by 100 m at 100 km', () => {
  const { near, far, fovDeg } = CONFIG.camera;
  const camera = new PerspectiveCamera(fovDeg, 1, near, far);
  const max24 = 2 ** 24 - 1;
  const normal = (d) => Math.round((new Vector3(0, 0, -d).project(camera).z + 1) * 0.5 * max24);
  const log = (d) => Math.round(Math.log2(d / near) / Math.log2(far / near) * max24);
  assert.equal(normal(100_000), normal(100_100));
  assert.ok(log(100_000) < log(100_100));
});

test('equal-count ship swap does not turn depth proxies into idle bloom content', () => {
  const camera = new PerspectiveCamera();
  const layer = new FxLayer({ renderer: {}, camera });
  const geometry = new BoxGeometry();
  const material = new MeshBasicMaterial();
  const makeShip = () => new Group().add(new Mesh(geometry, material));
  layer.addHullProxy(makeShip());
  assert.equal(layer.hasActiveContent(), false);
  layer.clearHullProxies();
  layer.addHullProxy(makeShip());
  assert.equal(layer.hasActiveContent(), false);
  const effect = new Mesh(geometry, material);
  layer.scene.add(effect);
  assert.equal(layer.hasActiveContent(), true);
  effect.visible = false;
  assert.equal(layer.hasActiveContent(), false);
  assert.equal(layer._proxySet.size, 1);
  layer.clearHullProxies();
  assert.equal(layer._proxySet.size, 0);
  geometry.dispose();
  material.dispose();
});
