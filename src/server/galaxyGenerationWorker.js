import { parentPort } from 'node:worker_threads';
import { galaxySummary, galaxySystem } from '../shared/galaxy/generation.js';

parentPort.on('message', ({ id, mode, encoding, universe, addresses }) => {
  try {
    const generate = mode === 'summary' ? galaxySummary : galaxySystem;
    const result = addresses.map(({ sector, slot }) => generate(universe, sector, slot));
    parentPort.postMessage({ id, result: encoding === 'json' ? JSON.stringify(result) : result });
  } catch (error) {
    parentPort.postMessage({ id, error: String(error?.message ?? error) });
  }
});
