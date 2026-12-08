import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { galaxyAddress } from '../shared/galaxy/generation.js';
import { validSeed } from '../shared/exploration/generator.js';

export const MAX_GALAXY_BATCH = 256;
const WORKER_URL = new URL('./galaxyGenerationWorker.js', import.meta.url);
const fault = (code, message) => Object.assign(new Error(message), { code });
function bounded(value, min, max, name) {
  if (!Number.isInteger(value) || value < min || value > max) throw new RangeError(name);
  return value;
}

/** Local server-side generation adapter, not an HTTP handler. No access to game saves. */
export function createGalaxyGenerationPool({
  workers = Math.min(4, Math.max(1, availableParallelism() - 1)),
  queueLimit = 12, cacheLimit = 12, timeoutMs = 5_000, waiterLimit = 16,
} = {}) {
  bounded(workers, 1, 8, 'workers');
  bounded(queueLimit, 0, 64, 'queueLimit');
  bounded(cacheLimit, 0, 32, 'cacheLimit');
  bounded(timeoutMs, 1, 30_000, 'timeoutMs');
  bounded(waiterLimit, 1, 64, 'waiterLimit');
  const slots = new Set(), pending = new Map(), cache = new Map(), queue = new Set();
  const counters = { dispatched: 0, shared: 0, hits: 0, timedOut: 0, rejected: 0 };
  let closed = false, serial = 0, closing;

  function finish(job, error, result) {
    if (!pending.delete(job.key)) return;
    queue.delete(job);
    clearTimeout(job.timer);
    if (!error && job.waiters.size && cacheLimit) {
      if (cache.size >= cacheLimit) cache.delete(cache.keys().next().value);
      cache.set(job.key, result);
    }
    for (const waiter of job.waiters) {
      waiter.cleanup();
      if (error) waiter.reject(error);
      else waiter.resolve((job.encoding === 'object' && (cacheLimit || job.waiters.size > 1)) ? structuredClone(result) : result);
    }
    job.waiters.clear();
  }

  function retire(slot, error) {
    if (slot.retiring) return;
    slot.retiring = true;
    if (slot.job) finish(slot.job, error);
    slot.job = null;
    // Keep retiring workers counted against capacity until their thread exits.
    slot.termination = slot.worker.terminate().catch(() => {}).finally(() => {
      slots.delete(slot);
      dispatch();
    });
  }

  function spawn() {
    const worker = new Worker(WORKER_URL, {
      execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 48, maxYoungGenerationSizeMb: 12, stackSizeMb: 4 },
    });
    const slot = { worker, job: null, retiring: false };
    slots.add(slot);
    worker.on('message', ({ id, result, error }) => {
      const job = slot.job;
      if (slot.retiring || !job || id !== job.id) return;
      slot.job = null;
      finish(job, error ? fault('GENERATION_FAILED', error) : null, result);
      dispatch();
    });
    worker.on('error', () => retire(slot, fault('WORKER_FAILED', 'Galaxy worker failed')));
    worker.on('exit', () => retire(slot, fault('WORKER_FAILED', 'Galaxy worker exited')));
    return slot;
  }

  function dispatch() {
    while (!closed && queue.size) {
      let slot = [...slots].find(candidate => !candidate.retiring && !candidate.job);
      if (!slot && slots.size < workers) {
        try {
          slot = spawn();
        } catch {
          finish(queue.values().next().value, fault('WORKER_FAILED', 'Cannot start galaxy worker'));
          continue;
        }
      }
      if (!slot) break;
      const job = queue.values().next().value;
      queue.delete(job);
      if (!job.waiters.size) {
        finish(job, fault('ABORTED', 'Generation cancelled'));
        continue;
      }
      slot.job = job;
      job.slot = slot;
      counters.dispatched++;
      const { id, mode, encoding, universe, addresses } = job;
      try {
        slot.worker.postMessage({ id, mode, encoding, universe, addresses });
      } catch {
        retire(slot, fault('WORKER_FAILED', 'Cannot send galaxy generation job'));
      }
    }
  }

  async function generate({ universe, addresses, mode = 'summary', encoding = 'object', signal }) {
    if (closed) throw fault('CLOSED', 'Galaxy generation pool is closed');
    if (signal?.aborted) throw fault('ABORTED', 'Generation cancelled');
    if (!['summary', 'system'].includes(mode) || !['object', 'json'].includes(encoding) || !validSeed(universe?.seed) ||
        !Array.isArray(addresses) || !addresses.length || addresses.length > MAX_GALAXY_BATCH) {
      throw fault('INVALID_BATCH', 'Invalid galaxy generation batch');
    }
    const normalized = Array.from(addresses, address => {
      const { sector, slot } = galaxyAddress(universe.namespace, address?.sector, address?.slot ?? 0);
      return { sector, slot };
    });
    const cleaned = { namespace: universe.namespace, seed: universe.seed };
    const key = JSON.stringify([mode, encoding, cleaned, normalized]);
    if (cache.has(key)) {
      const result = cache.get(key);
      cache.delete(key);
      cache.set(key, result);
      counters.hits++;
      return encoding === 'object' ? structuredClone(result) : result;
    }
    let job = pending.get(key);
    if (!job) {
      const canStart = slots.size < workers || [...slots].some(s => !s.job && !s.retiring);
      if (!canStart && queue.size >= queueLimit) {
        counters.rejected++;
        throw fault('BUSY', 'Galaxy generation queue is at capacity');
      }
      job = { key, id: ++serial, mode, encoding, universe: cleaned, addresses: normalized, waiters: new Set() };
      pending.set(key, job);
      queue.add(job);
      job.timer = setTimeout(() => {
        counters.timedOut++;
        const error = fault('TIMEOUT', 'Galaxy generation exceeded its deadline');
        if (job.slot) retire(job.slot, error);
        else finish(job, error);
      }, timeoutMs);
    } else {
      if (job.waiters.size >= waiterLimit) {
        counters.rejected++;
        throw fault('BUSY', 'Galaxy generation request has too many listeners');
      }
      counters.shared++;
    }
    return new Promise((resolve, reject) => {
      const abort = () => {
        job.waiters.delete(waiter);
        waiter.cleanup();
        reject(fault('ABORTED', 'Generation cancelled'));
        if (!job.waiters.size && !job.slot) finish(job, fault('ABORTED', 'Generation cancelled'));
      };
      const waiter = { resolve, reject, cleanup: () => signal?.removeEventListener('abort', abort) };
      job.waiters.add(waiter);
      signal?.addEventListener('abort', abort, { once: true });
      dispatch();
    });
  }

  function close() {
    if (closing) return closing;
    closed = true;
    const error = fault('CLOSED', 'Galaxy generation pool is closed');
    for (const job of pending.values()) finish(job, error);
    cache.clear();
    closing = Promise.all([...slots].map(slot => {
      retire(slot, error);
      return slot.termination;
    })).then(() => undefined);
    return closing;
  }

  return Object.freeze({ generate, close, stats: () => ({
    ...counters, pending: pending.size, queued: queue.size,
    threads: slots.size, cached: cache.size,
  }) });
}
