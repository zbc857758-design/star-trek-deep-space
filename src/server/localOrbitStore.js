import { createHash, randomUUID } from 'node:crypto';
import { link, open, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { compileBoundTwoBody } from '../shared/orbits/kepler.js';

const MAX_RECORD_BYTES = 4096;
const STORE_SCHEMA = 1;
const ORBIT_KEY = /^[a-zA-Z0-9][a-zA-Z0-9_./:-]{0,239}$/;
const MISSING = Symbol('missing');

function filename(dir, key) {
  if (typeof key !== 'string' || !ORBIT_KEY.test(key)) throw new TypeError('Invalid orbit identity');
  return join(dir, createHash('sha256').update(key).digest('hex') + '.json');
}

async function syncDirectory(path) {
  const handle = await open(path, 'r');
  try { await handle.sync(); }
  finally { await handle.close(); }
}

/**
 * Local Linux authority prototype. Use one instance per server and an existing private directory.
 * createElements is a TRUSTED internal generator, not an unverified client upload.
 * Per-process request deduplication plus atomic first-write across processes.
 */
export function createLocalOrbitStore(directory, { maxPending = 16 } = {}) {
  if (!Number.isInteger(maxPending) || maxPending < 1 || maxPending > 64) throw new RangeError('Invalid maxPending');
  const dir = resolve(directory);
  const pending = new Map();

  async function load(key, path) {
    let handle;
    try { handle = await open(path, 'r'); }
    catch (error) { if (error.code === 'ENOENT') return MISSING; throw error; }
    try {
      const stat = await handle.stat();
      const { size, mode } = stat;
      if (!stat.isFile() || !size || size > MAX_RECORD_BYTES || (mode & 0o077) !== 0) throw new Error('Invalid orbit record on disk');
      const bytes = Buffer.alloc(size + 1);
      let readBytes = 0;
      while (readBytes < bytes.length) {
        const { bytesRead } = await handle.read(bytes, readBytes, bytes.length - readBytes, readBytes);
        if (!bytesRead) break;
        readBytes += bytesRead;
      }
      if (readBytes !== size) throw new Error('Orbit record changed during read');
      const record = JSON.parse(bytes.toString('utf8', 0, readBytes));
      if (record.schema !== STORE_SCHEMA || record.key !== key) throw new Error('Orbit record identity mismatch');
      return compileBoundTwoBody(record.elements);
    } finally { await handle.close(); }
  }

  async function read(key) {
    const found = await load(key, filename(dir, key));
    return found === MISSING ? null : found;
  }

  async function writeFirst(key, path, createElements) {
    const found = await load(key, path);
    if (found !== MISSING) return found;
    const compiled = compileBoundTwoBody(await createElements(key));
    const temp = join(dir, '.pending-' + randomUUID());
    const file = await open(temp, 'wx', 0o600);
    try {
      try {
        const body = JSON.stringify({ schema: STORE_SCHEMA, key, elements: compiled.elements });
        await file.writeFile(body, 'utf8');
        await file.sync();
      } finally { await file.close(); }

      try { await link(temp, path); }
      catch (error) {
        if (error.code !== 'EEXIST') throw error;
        const first = await load(key, path);
        if (first === MISSING) throw new Error('Canonical orbit disappeared');
        return first;
      }
      await syncDirectory(dir);
      return compiled;
    } finally { await unlink(temp).catch(() => {}); }
  }

  async function ensure(key, createElements) {
    const path = filename(dir, key);
    if (typeof createElements !== 'function') throw new TypeError('Expected trusted orbital generator');
    let job = pending.get(key);
    if (!job) {
      if (pending.size >= maxPending) throw new Error('Orbit generation at capacity');
      job = writeFirst(key, path, createElements).finally(() => pending.delete(key));
      pending.set(key, job);
    }
    return job;
  }

  return Object.freeze({ read, ensure });
}
