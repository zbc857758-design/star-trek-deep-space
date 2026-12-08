import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../src/renderer/scene-editor/sceneEditor.js', import.meta.url), 'utf8');
const routines = source.slice(source.indexOf('// ---------------------------------------------------------------- 保存 / 删除'), source.indexOf('function refreshDeleteButton('));

function editor(persist, reload = async () => true) {
  const instances = [{ id: 'carrier' }, { id: 'child', dockedTo: { targetId: 'carrier' } }];
  const draft = { id: 'new-unit' };
  const world = { id: 'world-1', name: '测试' };
  const state = { instances, draft, world, selectedId: 'carrier', dirty: true };
  const writes = [];
  const statuses = [];
  const app = { inert: false };
  const e = vm.runInNewContext(routines + '\n({saveScene, deleteInstance, deleteCurrent})', {
    state, structuredClone, $: () => app,
    window: { shipAPI: { saveScene: (payload) => {
      writes.push(structuredClone(payload));
      return persist(payload, writes.length);
    } } },
    setStatus: (text) => statuses.push(text), setHint() {}, markDirty() { state.dirty = true; },
    wouldDockCycle: () => false, renderAll() {}, load: reload, confirm: () => true,
    ensurePlacement: (s) => Object.assign(s, { placement: 'orbit' }),
  });
  return { ...e, state, instances, draft, world, writes, statuses, app };
}

test('failed write leaves a detached draft; retry sends exactly one draft', async () => {
  const ed = editor((_payload, attempt) => (attempt === 1 ? { ok: false, error: 'disk' } : { ok: true, count: 3 }));
  await ed.saveScene();
  assert.equal(ed.state.instances, ed.instances);
  assert.equal(ed.instances.length, 2);
  assert.equal(ed.state.draft, ed.draft);
  assert.equal(ed.draft.name, undefined);
  assert.equal(ed.state.dirty, true);
  assert.match(ed.statuses.at(-1), /保存失败.*disk/);
  await ed.saveScene();
  assert.deepEqual(ed.writes.map(w => w.instances.map(s => s.id)), [
    ['carrier', 'child', 'new-unit'], ['carrier', 'child', 'new-unit'],
  ]);
  assert.equal(ed.state.draft, null);
  assert.equal(ed.state.selectedId, 'new-unit');
  assert.equal(ed.state.dirty, false);
});

test('rejected IPC leaves draft discardable and clears the input lock', async () => {
  const ed = editor(async () => { throw new Error('IPC gone'); });
  await assert.doesNotReject(ed.saveScene());
  assert.equal(ed.app.inert, false);
  assert.match(ed.statuses.at(-1), /保存失败.*IPC gone/);
  ed.deleteCurrent();
  assert.equal(ed.state.draft, null);
  assert.deepEqual(ed.state.instances.map(s => s.id), ['carrier', 'child']);
});

test('overlapping save and delete do not send a second write', async () => {
  let finish;
  const ed = editor(() => new Promise(resolve => { finish = resolve; }));
  const pending = ed.saveScene();
  assert.equal(ed.app.inert, true);
  await ed.saveScene();
  await ed.deleteInstance('carrier');
  ed.deleteCurrent();
  assert.equal(ed.writes.length, 1);
  assert.equal(ed.state.draft, ed.draft);
  finish({ ok: true, count: 3 });
  await pending;
  assert.equal(ed.app.inert, false);
});

test('failed deletion preserves the original carrier and child docking link', async () => {
  const ed = editor((_payload, attempt) => (attempt === 1 ? { ok: false } : { ok: true, count: 1 }));
  await ed.deleteInstance('carrier');
  assert.equal(ed.state.instances, ed.instances);
  assert.equal(ed.state.instances.length, 2);
  assert.equal(ed.state.instances[1].dockedTo.targetId, 'carrier');
  assert.equal(ed.state.draft, ed.draft);
  await ed.deleteInstance('carrier');
  assert.deepEqual(Array.from(ed.state.instances, s => s.id), ['child']);
  assert.equal(ed.state.instances[0].dockedTo, undefined);
  assert.equal(ed.state.draft, ed.draft);
  assert.ok(ed.writes.every(w => w.instances.every(s => s.id !== 'new-unit')));
});

test('a successful write still updates the editor if read-back fails', async () => {
  const ed = editor(() => ({ ok: true, count: 3 }), async () => { throw new Error('read offline'); });
  await assert.doesNotReject(ed.saveScene());
  assert.equal(ed.state.draft, null);
  assert.equal(ed.state.instances.length, 3);
  assert.equal(ed.app.inert, false);
  assert.match(ed.statuses.at(-1), /已保存.*刷新失败/);
});
