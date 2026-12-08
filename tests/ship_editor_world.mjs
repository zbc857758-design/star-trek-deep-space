import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../src/main/main.js', import.meta.url), 'utf8');
const part = (first, next) => source.slice(source.indexOf(first), source.indexOf(next));

function fixture() {
  const handlers = new Map();
  const original = { id: 'enterprise-d', classId: 'galaxy', name: 'Original' };
  const worlds = new Map([
    ['world-1', [original]], ['world-2', [{ ...original, name: 'Other world' }]],
  ]);
  let active = 'world-1';
  const env = {
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    activeWorldInfo: () => ({ id: active }),
    readClassRaw: () => ({ name: 'Galaxy' }),
    readManifest: () => structuredClone(worlds.get(active)),
    writeManifest: (ships) => worlds.set(active, ships),
    ensureShipsDir() {},
    SAFE_ID: /^[a-z0-9][a-z0-9-_]{0,63}$/i,
    SHIPS_DIR: 'ships', path: { join: (...parts) => parts.join('/') },
    fs: { existsSync: () => true },
  };
  vm.runInNewContext(
    part("ipcMain.handle('ships:read-class'", "ipcMain.handle('ships:list-classes'") +
    part('/** 保存一艘同级舰实例', '/** 删除一艘飞船：'),
    env,
  );
  return { worlds, original, switchWorld: (world) => { active = world; },
    call: (name, ...args) => handlers.get(`ships:${name}`)(null, ...args) };
}

test('ship editor loads raw instances with their active world id', () => {
  const { call, switchWorld } = fixture();
  assert.equal(call('read-class', 'galaxy').world?.id, 'world-1');
  switchWorld('world-2');
  assert.equal(call('read-class', 'galaxy').world?.id, 'world-2');
  assert.equal(call('read-class', 'galaxy').instances[0].name, 'Other world');
});

test('a stale editor cannot edit, create or delete in a different world', () => {
  const { worlds, original, call, switchWorld } = fixture();
  switchWorld('world-2');
  for (const [channel, value] of [
    ['save-instance', { ...original, name: 'Wrong overwrite' }],
    ['save-instance', { ...original, id: 'new-instance' }],
    ['delete-instance', original.id],
  ]) {
    const r = call(channel, value, 'world-1');
    assert.equal(r.ok, false, channel);
    assert.match(r.error, /世界已切换/);
  }
  assert.deepEqual(worlds.get('world-2'), [{ ...original, name: 'Other world' }]);
  assert.deepEqual(worlds.get('world-1'), [original]);
});

test('missing world is rejected; current-world updates and deletion still work', () => {
  const { worlds, original, call } = fixture();
  assert.equal(call('save-instance', original).ok, false);
  assert.equal(call('delete-instance', original.id).ok, false);
  assert.equal(call('save-instance', { ...original, name: 'Saved' }, 'world-1').ok, true);
  assert.equal(worlds.get('world-1')[0].name, 'Saved');
  assert.equal(call('delete-instance', original.id, 'world-1').ok, true);
  assert.equal(worlds.get('world-1').length, 0);
  assert.equal(worlds.get('world-2')[0].name, 'Other world');
});
