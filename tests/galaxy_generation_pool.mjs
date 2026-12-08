import test from 'node:test';
import assert from 'node:assert/strict';
import { createGalaxyGenerationPool } from '../src/server/galaxyGenerationPool.js';
import { galaxySummary, galaxySystem } from '../src/shared/galaxy/generation.js';

const universe = { namespace: '4e2e6a64-f41c-47cb-a663-a3f112173193', seed: 10901 };
const batch = (offset = 100, size = 256, mode = 'system') => ({
  universe, mode, addresses: Array.from({ length: size }, (_, i) => ({ sector: [offset+i, -42, 5], slot: i%32 })),
});

test('1 and 4 real workers return byte-identical manifests and chart-only summaries', async t => {
  const one = createGalaxyGenerationPool({ workers: 1, cacheLimit: 0 });
  const four = createGalaxyGenerationPool({ workers: 4, cacheLimit: 0 });
  t.after(async () => { await Promise.all([one.close(), four.close()]); });
  for (const [mode, direct] of [['summary', galaxySummary], ['system', galaxySystem]]) {
    const batches = Array.from({ length: 4 }, (_, i) => batch(100+i*256, 256, mode));
    const [serial, parallel] = await Promise.all([one, four].map(p => Promise.all(batches.map(b => p.generate(b)))));
    const reference = batches.map(b => b.addresses.map(({ sector, slot }) => direct(universe, sector, slot)));
    assert.equal(JSON.stringify(parallel), JSON.stringify(reference));
    assert.equal(JSON.stringify(serial), JSON.stringify(reference));
    assert.equal(await four.generate({ ...batches[0], encoding: 'json' }), JSON.stringify(reference[0]));
    if (mode === 'summary') assert.equal('planets' in parallel[0][0], false);
  }
  assert.equal(one.stats().threads, 1);
  assert.equal(four.stats().threads, 4);
});

test('normalizes int64 keys, bounds listeners, deduplicates and isolates cached results', async t => {
  const pool = createGalaxyGenerationPool({ workers: 1, cacheLimit: 1, waiterLimit: 2 });
  t.after(() => pool.close());
  const a = batch(100, 1);
  const b = structuredClone(a);
  b.addresses[0].sector = [100n, '-42', 5];
  const calls = [pool.generate(a), pool.generate(b)];
  await assert.rejects(pool.generate(a), { code: 'BUSY' });
  const [r, s] = await Promise.all(calls);
  assert.deepEqual(r, s);
  r[0].planets[0].name = 'changed';
  assert.notEqual(s[0].planets[0].name, 'changed');
  assert.deepEqual(await pool.generate(a), s);
  assert.equal(pool.stats().dispatched, 1);
  assert.equal(pool.stats().hits, 1);
  await pool.generate(batch(300, 1));
  assert.equal(pool.stats().cached, 1);
  await pool.generate(a);
  assert.equal(pool.stats().dispatched, 3);
});

test('queue backpressure and independent cancellation do not affect another waiter', async t => {
  const pool = createGalaxyGenerationPool({ workers: 1, queueLimit: 1 });
  t.after(() => pool.close());
  const abortOne = new AbortController(), abortQueued = new AbortController();
  const cancelled = pool.generate({ ...batch(), signal: abortOne.signal });
  const viable = pool.generate(batch());
  const queued = pool.generate({ ...batch(700), signal: abortQueued.signal });
  await assert.rejects(pool.generate(batch(1100)), { code: 'BUSY' });
  abortOne.abort();
  abortQueued.abort();
  await Promise.all([cancelled, queued].map(r => assert.rejects(r, { code: 'ABORTED' })));
  assert.equal(pool.stats().queued, 0);
  assert.equal((await viable).length, 256);
  assert.equal(pool.stats().dispatched, 1);
});

test('fails closed for invalid batches, deadlines or shutdown', async t => {
  const pool = createGalaxyGenerationPool({ workers: 1, timeoutMs: 1 });
  t.after(() => pool.close());
  await assert.rejects(pool.generate(batch(100, 257)), { code: 'INVALID_BATCH' });
  await assert.rejects(pool.generate({ ...batch(), mode: 'script' }), { code: 'INVALID_BATCH' });
  await assert.rejects(pool.generate({ ...batch(), addresses: [{ sector: [0,0,0] }] }), /reserved/);
  await assert.rejects(pool.generate(batch()), { code: 'TIMEOUT' });
  assert.equal(pool.stats().pending, 0);
  assert.equal(pool.stats().cached, 0);
  await pool.close();
  assert.equal(pool.stats().threads, 0);
  await assert.rejects(pool.generate(batch()), { code: 'CLOSED' });
  const q = createGalaxyGenerationPool();
  const active = q.generate(batch());
  const done = assert.rejects(active, { code: 'CLOSED' });
  await q.close();
  await done;
});
