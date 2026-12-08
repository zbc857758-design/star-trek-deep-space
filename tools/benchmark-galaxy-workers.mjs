import { createHash } from 'node:crypto';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { setTimeout } from 'node:timers/promises';
import { availableParallelism } from 'node:os';
import { createGalaxyGenerationPool } from '../src/server/galaxyGenerationPool.js';
import { galaxySystem } from '../src/shared/galaxy/generation.js';

const ns = '4e2e6a64-f41c-47cb-a663-a3f112173193';
const batchCount = 720, batchSize = 192, concurrency = 8;
const method = process.argv[2] ?? '1';
const trial = Number(process.argv[3] ?? 0);
if (!['main', '1', '2', '4'].includes(method) || !Number.isSafeInteger(trial)) throw new RangeError('method/trial');
const pool = method === 'main' ? null : createGalaxyGenerationPool({ workers: Number(method), cacheLimit: 0 });
const request = index => ({
  universe: { namespace: ns, seed: ((index*2654435761) ^ 0x39862368) >>> 0 },
  addresses: Array.from({ length: batchSize }, (_, i) => ({
    sector: [2+i, index + trial*2000, 13], slot: (i+index)%32,
  })),
  mode: 'system', encoding: 'json',
});
async function generate(work) {
  if (pool) return pool.generate(work);
  // A fair serial server: let other handlers run between requests, not within a batch.
  await new Promise(resolve => setImmediate(resolve));
  return JSON.stringify(work.addresses.map(a => galaxySystem(work.universe, a.sector, a.slot)));
}
await Promise.all(Array.from({ length: concurrency }, (_, i) => generate(request(batchCount+i))));
const loop = monitorEventLoopDelay({ resolution: 5 });
const rssBefore = process.memoryUsage.rss();
const summaries = [], latencies = [];
let next = 0;
loop.enable();
await setTimeout(25);
const start = performance.now();
await Promise.all(Array.from({ length: concurrency }, async () => {
  for (;;) {
    const index = next++;
    if (index >= batchCount) return;
    const work = request(index);
    const first = performance.now();
    const result = await generate(work);
    // Hash completed wire responses; the worker path serializes off-thread.
    summaries[index] = createHash('sha256').update(result).digest('hex');
    latencies.push(performance.now() - first);
  }
}));
const ms = performance.now() - start;
await setTimeout(8);
loop.disable();
latencies.sort((a,b) => a-b);
const measure = n => +n.toFixed(2);
console.log(JSON.stringify({
  method, trial, cpu: availableParallelism(), count: batchCount*batchSize, batchSize, concurrency,
  systemsPerSecond: Math.round(batchCount*batchSize*1000/ms),
  p95Ms: measure(latencies[Math.ceil(latencies.length*0.95)-1]),
  loopP99Ms: measure(loop.percentile(99)/1e6), loopMaxMs: measure(loop.max/1e6),
  rssStartMiB: measure(rssBefore/2**20), rssPeakMiB: measure(process.resourceUsage().maxRSS/2**10),
  digest: createHash('sha256').update(summaries.join('')).digest('hex'),
}));
await pool?.close();
