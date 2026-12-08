import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const idPattern = /^(?!(?:registry|pending-save)$)[a-z0-9][a-z0-9-_]{0,63}$/i;
const sceneOf = (ships) => ({ schemaVersion: 1, ships });

function readJson(file, optional = false) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (optional && err.code === 'ENOENT') return undefined;
    throw err;
  }
  try { return JSON.parse(raw); } catch {
    throw new Error(`存档 JSON 损坏，未覆盖原文件：${path.basename(file)}`);
  }
}

function requireScene(value) {
  if (!Array.isArray(value?.ships)) throw new Error('场景存档格式错误，已保留原文件');
  return value;
}

function requireRegistry(value) {
  if (!Array.isArray(value?.worlds) || !value.worlds.length
      || value.worlds.some((world) => typeof world?.id !== 'string' || !idPattern.test(world.id))
      || new Set(value.worlds.map((world) => world.id)).size !== value.worlds.length
      || !value.worlds.some((world) => world.id === value.activeWorldId)) {
    throw new Error('世界清单格式错误，已保留原文件');
  }
  return value;
}

function syncDirectory(dir) {
  // Windows does not expose directory fsync through Node. Atomic rename and
  // file flush still protect against a terminated process there.
  if (process.platform === 'win32') return;
  const fd = fs.openSync(dir, 'r');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}

export function replaceJson(file, value) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const temp = path.join(dir, `.${path.basename(file)}.${randomUUID()}.tmp`);
  try {
    const fd = fs.openSync(temp, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify(value, null, 2), 'utf8');
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    fs.renameSync(temp, file);
    syncDirectory(dir);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

/** Single-writer world store, with idempotent recovery of interrupted operations. */
export function createWorldStore(shipsDir, { initialShips = () => [], write = replaceJson } = {}) {
  const manifest = path.join(shipsDir, 'index.json');
  const worldsDir = path.join(shipsDir, 'worlds');
  const registry = path.join(worldsDir, 'registry.json');
  const pending = path.join(worldsDir, 'pending-save.json');
  const worldFile = (id) => {
    if (typeof id !== 'string' || !idPattern.test(id)) throw new Error('非法世界标识');
    return path.join(worldsDir, `${id}.json`);
  };

  function finish(ticket) {
    const reg = requireRegistry(ticket?.reg);
    const scene = requireScene(ticket?.scene);
    if (ticket?.version !== 1) throw new Error('未完成存档的格式不受支持，已保留原文件');
    write(worldFile(reg.activeWorldId), scene);
    write(manifest, scene);
    write(registry, reg);
    fs.unlinkSync(pending);
    syncDirectory(worldsDir);
  }

  function recover() {
    const ticket = readJson(pending, true);
    if (ticket !== undefined) finish(ticket);
  }

  function commitScene(reg, ships) {
    const ticket = { version: 1, reg: requireRegistry(reg), scene: requireScene(sceneOf(ships)) };
    write(pending, ticket);
    finish(ticket);
  }

  function readWorldRegistry() {
    recover();
    const existing = readJson(registry, true);
    if (existing !== undefined) return requireRegistry(existing);
    // Legacy or first launch only. Do not create a replacement registry over
    // multiple existing snapshots when the original registry has disappeared.
    fs.mkdirSync(worldsDir, { recursive: true });
    if (fs.readdirSync(worldsDir).some((name) => /^world-.*\.json$/i.test(name) && name !== 'world-1.json')) {
      throw new Error('世界清单缺失，检测到已有世界文件，已暂停写入');
    }
    const live = readJson(manifest, true);
    const first = readJson(worldFile('world-1'), true);
    if (live !== undefined) requireScene(live);
    if (first !== undefined) requireScene(first);
    const ships = live?.ships ?? first?.ships ?? initialShips();
    const now = new Date().toISOString();
    const reg = { schemaVersion: 1, activeWorldId: 'world-1',
      worlds: [{ id: 'world-1', name: '世界一', createdAt: now, updatedAt: now }] };
    commitScene(reg, ships);
    return reg;
  }

  function readLiveShips() {
    readWorldRegistry();
    return requireScene(readJson(manifest)).ships;
  }
  function readWorldShips(id) { return requireScene(readJson(worldFile(id))).ships; }
  function writeWorldShips(id, ships) { write(worldFile(id), requireScene(sceneOf(ships))); }
  function saveWorldRegistry(reg) {
    recover();
    write(registry, requireRegistry(reg));
  }
  function saveActive(ships) {
    const reg = readWorldRegistry();
    // A new save must not overwrite corrupted bytes and hide the failure.
    requireScene(readJson(manifest));
    commitScene(reg, ships);
  }
  function activateWorld(id, reg = readWorldRegistry()) {
    const current = readWorldRegistry();
    if (current.activeWorldId === id) return;
    const destination = reg.worlds.find((world) => world.id === id);
    if (!destination) throw new Error('世界不存在');
    const live = requireScene(readJson(manifest)).ships;
    const target = readWorldShips(id);
    writeWorldShips(current.activeWorldId, live);
    reg.activeWorldId = id;
    destination.updatedAt = new Date().toISOString();
    commitScene(reg, target);
  }
  function createAndActivate(world, copyFrom = '') {
    const reg = readWorldRegistry();
    const oldId = reg.activeWorldId;
    const live = requireScene(readJson(manifest)).ships;
    if (reg.worlds.some((w) => w.id === world.id) || fs.existsSync(worldFile(world.id))) {
      throw new Error('世界标识已存在');
    }
    if (copyFrom && !reg.worlds.some((w) => w.id === copyFrom)) throw new Error('要复制的世界不存在');
    const next = !copyFrom ? [] : copyFrom === oldId ? live : readWorldShips(copyFrom);
    writeWorldShips(oldId, live);
    reg.worlds.push(world);
    reg.activeWorldId = world.id;
    commitScene(reg, next);
    return next.length;
  }

  return { manifest, worldsDir, worldFile, readLiveShips, readWorldRegistry, readWorldShips,
    writeWorldShips, saveWorldRegistry, saveActive, createAndActivate, activateWorld };
}
