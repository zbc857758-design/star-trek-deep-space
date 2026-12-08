import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS, DEFAULT_BINDINGS, DEFAULT_VOLUMES, GamePreferences, STORAGE_KEY, eventKey, isBindable } from '../src/renderer/settings/preferences.js';
import { ShipAudio } from '../src/renderer/audio/shipAudio.js';

function memory() {
  const items = new Map();
  return { getItem: k => items.get(k), setItem: (k, v) => items.set(k, v) };
}

test('defaults match stock flight, camera and operations shortcuts', () => {
  const pref = new GamePreferences(memory());
  assert.equal(pref.actionFor('z'), 'warp');
  assert.equal(pref.actionFor(' '), 'phaser');
  assert.equal(pref.actionFor('['), 'rcsFwd');
  assert.equal(pref.actionFor('='), 'timeFaster');
  assert.equal(pref.actionFor('arrowup'), 'rcsUp');
  assert.equal(Object.values(DEFAULT_BINDINGS).length, new Set(Object.values(DEFAULT_BINDINGS)).size);
  assert.equal(ACTIONS.every(([, , key]) => isBindable(key)), true);
  assert.deepEqual(pref.volumes, DEFAULT_VOLUMES);
});

test('binding persists, conflicts and reserved keys never overwrite existing actions', () => {
  const storage = memory();
  const first = new GamePreferences(storage);
  assert.deepEqual(first.bind('pitchDown', 's'), { ok: false, reason: 'conflict', existing: 'pitchUp' });
  for (const key of ['escape', 'tab', 'enter', '1', '0', null, 'backspace']) {
    assert.deepEqual(first.bind('pitchDown', key), { ok: false, reason: 'reserved' });
  }
  assert.deepEqual(first.bind('pitchDown', 'f'), { ok: true, saved: true });
  assert.equal(first.actionFor('w'), undefined);
  first.setVolume('master', 0);
  first.setVolume('effects', 1.7);
  const next = new GamePreferences(storage);
  assert.equal(next.actionFor('f'), 'pitchDown');
  assert.equal(next.volumes.master, 0);
  assert.equal(next.volumes.effects, 1);
  next.reset();
  assert.equal(new GamePreferences(storage).actionFor('w'), 'pitchDown');
  assert.deepEqual(new GamePreferences(storage).volumes, DEFAULT_VOLUMES);
});

test('old physical bracket/Space aliases and modified-key release keep controls usable', () => {
  assert.equal(eventKey({ key: '{', code: 'BracketLeft' }), '[');
  assert.equal(eventKey({ key: '＋', code: 'Space' }), ' ');
  assert.equal(eventKey({ key: '+' }), '=');
  assert.equal(eventKey({ key: 'a', ctrlKey: true }), null);
  assert.equal(eventKey({ key: 'a', ctrlKey: true }, true), 'a');
});

test('malformed or unavailable storage keeps sane settings', () => {
  const storage = memory();
  storage.setItem(STORAGE_KEY, '{bad');
  assert.deepEqual(new GamePreferences(storage).bindings, DEFAULT_BINDINGS);
  storage.setItem(STORAGE_KEY, JSON.stringify({bindings:{pitchDown:'s'},volumes:{master:2,flight:'no'}}));
  const p = new GamePreferences(storage);
  assert.deepEqual(p.bindings, DEFAULT_BINDINGS);
  assert.deepEqual(p.volumes, {master:1, flight:1, effects:1});
  const disabled = new GamePreferences({ getItem() { throw Error(); }, setItem() { throw Error(); } });
  assert.deepEqual(disabled.bind('pitchDown','f'), {ok:true,saved:false});
});

test('pause suspends AudioContext and keeps gain controls independent', async () => {
  const audio = new ShipAudio();
  const calls = [];
  audio.ctx = {
    state: 'suspended',
    currentTime: 10,
    suspend: async () => { calls.push('suspend'); },
    resume: async () => { calls.push('resume'); },
  };
  const gain = name => ({ gain: { setTargetAtTime: (value, time) => calls.push([name,value,time]) } });
  audio.master = gain('master');
  audio.buses = { flight: gain('flight'), effects: gain('effects') };
  audio.setPaused(true);
  audio.resume();
  audio.setVolumes({ master: .4, flight: 0, effects: .8 });
  audio.setPaused(false);
  assert.deepEqual(calls, ['suspend', ['master',.4,10], ['flight',0,10], ['effects',.8,10], 'resume']);
});
