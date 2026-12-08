import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createWorldStore, replaceJson } from '../src/main/worldStorage.js';

const a = [{ id: 'world-one-ship' }];
const b = [{ id: 'world-two-ship' }];
const id2 = { id: 'world-2', name: '另一个世界' };
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trek-worlds-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const store = createWorldStore(root, { initialShips: () => a });
  assert.deepEqual(store.readLiveShips(), a);
  store.createAndActivate(id2);
  store.saveActive(b);
  return { root, store };
}

test('corrupt live scene stops both save and switch without changing any snapshot', (t) => {
  const {store} = fixture(t);
  const broken = '{"ships":[';
  fs.writeFileSync(store.manifest, broken);
  assert.throws(() => store.activateWorld('world-1'), /损坏/);
  assert.throws(() => store.saveActive([]), /损坏/);
  assert.deepEqual(store.readWorldShips('world-2'), b);
  assert.equal(fs.readFileSync(store.manifest, 'utf8'), broken);
  assert.equal(store.readWorldRegistry().activeWorldId, 'world-2');
});

test('a corrupted or missing existing registry never resets the world list', (t) => {
  const {store} = fixture(t);
  const registry = path.join(store.worldsDir,'registry.json');
  fs.writeFileSync(registry,'{"worlds":[');
  assert.throws(() => store.readWorldRegistry(), /损坏/);
  assert.equal(fs.readFileSync(registry,'utf8'),'{"worlds":[');
  fs.unlinkSync(registry);
  assert.throws(() => store.readWorldRegistry(), /缺失/);
  assert.equal(fs.existsSync(registry),false);
  assert.deepEqual(store.readWorldShips('world-2'), b);
});

for (const failAt of [1, 2, 3, 4, 5]) {
  test(`interrupted switch after replace #${failAt} can restart without mixing worlds`, (t) => {
    const {root,store} = fixture(t);
    let count = 0;
    const crashed = createWorldStore(root, {write(file,value) {
      replaceJson(file,value);
      if (++count === failAt) throw Error('interrupted switch');
    }});
    assert.throws(() => crashed.activateWorld('world-1'), /interrupted switch/);
    const reopened = createWorldStore(root);
    const active = reopened.readWorldRegistry().activeWorldId;
    assert.equal(active, failAt === 1 ? 'world-2':'world-1');
    assert.deepEqual(reopened.readLiveShips(), failAt === 1 ? b:a);
    assert.deepEqual(reopened.readWorldShips('world-1'), a);
    assert.deepEqual(reopened.readWorldShips('world-2'), b);
    reopened.activateWorld('world-2');
    assert.deepEqual(reopened.readLiveShips(), b);
    assert.equal(fs.existsSync(path.join(store.worldsDir,'pending-save.json')),false);
  });
}

test('interrupted creation copies the selected scene and preserves existing worlds', (t) => {
  const {root,store} = fixture(t);
  let count = 0;
  assert.throws(() => createWorldStore(root,{write(file,value) {
    replaceJson(file,value);
    if (++count === 4) throw Error('interrupted new world');
  }}).createAndActivate({id:'world-3', name:'copy'}, 'world-2'), /interrupted new world/);
  assert.deepEqual(store.readWorldRegistry().worlds.map(x=>x.id), ['world-1','world-2','world-3']);
  assert.deepEqual(store.readLiveShips(), b);
  assert.deepEqual(store.readWorldShips('world-2'), b);
});

test('interrupted edit recovers its scene and registry using the journal', (t) => {
  const {root,store} = fixture(t);
  const edited=[{id:'edited-world-two-ship'}];
  let count=0;
  assert.throws(()=>createWorldStore(root,{ write(file,value){
    replaceJson(file,value);
    if (++count===2) throw Error('interrupted edit');
  }}).saveActive(edited),/interrupted edit/);
  assert.deepEqual(read(store.manifest).ships,b);
  assert.deepEqual(store.readLiveShips(),edited);
  assert.equal(store.readWorldRegistry().activeWorldId,'world-2');
  assert.deepEqual(store.readWorldShips('world-1'),a);
});

test('legacy installs without a world registry retain the live scene on first launch', (t) => {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'trek-legacy-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.writeFileSync(path.join(root,'index.json'),JSON.stringify({schemaVersion:1, ships:b}));
  const store=createWorldStore(root,{initialShips:()=>a});
  assert.deepEqual(store.readLiveShips(),b);
  assert.deepEqual(store.readWorldShips('world-1'),b);
});
