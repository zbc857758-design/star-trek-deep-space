import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';

// Use the same browser entry point as the game's import map.
const hook = registerHooks({ resolve(specifier, context, next) {
  return next(specifier === 'three' ? 'three/webgpu' : specifier, context);
} });
const { Scene, Vector3 } = await import('three');
const { PlanetSystem } = await import('../src/renderer/planet/planetSystem.js');
hook.deregister();

function harness() {
  const system = new PlanetSystem({
    scene: new Scene(), profile: { radius_m: 1e6, atmo: { top_m: 0 } }, key: 'moon',
  });
  const posted = [];
  const built = [];
  system.started = true;
  system.lodCfg.chunkBuildMsPerFrame = 100;
  system.workers = Array.from({ length: 2 }, () => ({ postMessage: (job) => posted.push(job) }));
  system._buildChunk = function (data) {
    this.pending.delete(data.key);
    built.push(data.key);
    this.cache.set(data.key, { position: new Vector3(), userData: { origin: [0, 0, 0] }, visible: false });
  };
  const frame = (chunks = []) => {
    system._sel = { chunks, maxLevel: 8 };
    system._selT = performance.now();
    system.selection = new Set(chunks.map((c) => c.key));
    system.update(new Vector3(1.01e6, 0, 0), null);
  };
  return { system, posted, built, frame };
}

const chunk = (key, dist = 0) => ({ key, dist, face: 0, level: 8, ix: 0, iy: 0 });

test('terrain requests stay bounded across rapid view changes with stalled workers', () => {
  const { system, posted, frame } = harness();
  const cap = 12; // default six outstanding per worker
  let peak = 0;
  for (let f = 0; f < 30; f++) {
    frame(Array.from({ length: 200 }, (_, i) => chunk(`${f}-${i}`, i)));
    peak = Math.max(peak, system.pending.size);
  }
  assert.ok(peak > 0 && peak <= cap, `peak outstanding: ${peak}; cap: ${cap}`);
  assert.equal(posted.length, peak);
});

test('discard obsolete geometry before upload, but keep base coverage', () => {
  const { system, posted, built, frame } = harness();
  const base = chunk('base');
  system.baseKeys.add(base.key);
  frame([base, chunk('queued'), chunk('running')]);
  system._onChunk(posted.find(j => j.key === 'base'));
  system._onChunk(posted.find(j => j.key === 'queued'));
  frame([chunk('near-view')]); // queued detail was valid on receipt, stale when drained
  system._onChunk(posted.find(j => j.key === 'running'));
  frame([chunk('near-view')]); // stale result arrived after the view change
  assert.deepEqual(built, ['base']);
  assert.deepEqual([...system.pending.keys()], ['near-view']);
  system._onChunk(posted.find(j => j.key === 'near-view'));
  frame([chunk('near-view')]);
  assert.deepEqual(built, ['base', 'near-view']);
});

test('a base tile not selected by the camera is still requested', () => {
  const { system, posted, built, frame } = harness();
  const base = chunk('base');
  system.baseKeys.add(base.key);
  system.baseChunks = [base];
  frame([chunk('near-view')]);
  assert.equal(posted[0]?.key, 'base');
  system._onChunk(posted[0]);
  frame([]);
  assert.deepEqual(built, ['base']);
});

test('late result from an older request cannot consume a reissued tile', () => {
  const { system, posted, built, frame } = harness();
  frame([chunk('tile')]);
  const first = posted[0];
  frame([]);
  system._onChunk(first);
  frame([chunk('tile')]);
  const second = posted[1];
  assert.ok(second && first.id !== second.id);
  system._onChunk(first);
  frame([chunk('tile')]);
  assert.deepEqual(built, []);
  system._onChunk(second);
  frame([chunk('tile')]);
  assert.deepEqual(built, ['tile']);
});

test('bounded streaming fills all 96 fallback tiles and then nearest detail', () => {
  const { system, posted, built, frame } = harness();
  system.baseChunks = Array.from({ length: 96 }, (_, i) => chunk(`base-${i}`));
  system.baseKeys = new Set(system.baseChunks.map((c) => c.key));
  const view = [chunk('far', 400), chunk('near', 10)];
  let consumed = 0;
  for (let f = 0; f < 24; f++) {
    frame(view);
    while (consumed < posted.length) system._onChunk(posted[consumed++]);
    assert.ok(system.pending.size <= 12);
  }
  assert.equal(system.pending.size, 0);
  assert.equal(built.length, 98);
  assert.ok([...system.baseKeys].every((key) => system.cache.get(key)?.visible));
  assert.deepEqual(posted.slice(-2).map((j) => j.key), ['near', 'far']);
});
