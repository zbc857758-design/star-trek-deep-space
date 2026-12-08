import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { DEFAULT_BINDINGS } from '../src/renderer/settings/preferences.js';

const src = readFileSync(new URL('../src/renderer/main.js', import.meta.url), 'utf8');
const range = (a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));
const keyboard = range("window.addEventListener('keydown'", "window.addEventListener('keyup'");
const impulse = range('function setImpulseLevel(', '/** 高速脉冲档位阶梯');

function setup({ guide = null, isApproaching = false, isDocked = false } = {}) {
  let onKey;
  const effects = [];
  const keys = {};
  const env = {
    impulseMode: 'normal', impulseActive: false, impulseBraking: false, impulseLevel: 0,
    setImpulseMode(mode) { this.impulseMode = mode; },
    setImpulse(active, level) { this.impulseActive = active; this.impulseLevel = level; },
  };
  const docking = { guide, isApproaching, isDocked,
    get busy() { return this.isApproaching || this.isDocked; },
    cancelApproach() {
      effects.push('cancel');
      if (this.guide) this.guide.out = true;
      else this.isApproaching = false;
    },
  };
  const bindings = new Map(Object.entries(DEFAULT_BINDINGS).map(([action, key]) => [key, action]));
  const context = {
    window: { addEventListener: (_, fn) => { onKey = fn; } },
    NO_INPUT: false, blackHoleFilmStart: null, stopBlackHoleFilm: () => { context.blackHoleFilmStart=null; }, pauseMenu: { handleKey: () => false }, paused: false, eventKey: (e) => e.key,
    planetReady: true, shipAudio: { resume() {} }, opsMenu: { handleKey: () => false, render() {} },
    preferences: { actionFor: (key) => bindings.get(key) }, DEFAULT_BINDINGS, docking,
    CONFIG: { impulse: { levels: 6 } }, autopilot: { mode: 'none', abort() {} }, warpPending: false,
    env, keys, flashBanner: (msg) => effects.push(msg), setRcsGear: (g) => { context.rcsGear = g; }, rcsGear: 0,
  };
  const setImpulse = vm.runInNewContext(impulse + keyboard + '\nsetImpulseLevel', context);
  return { press: (key) => onKey({ key, preventDefault() {} }), context, docking, keys, effects, env, setImpulse };
}

test('manual flight keys request a safe exit but do not queue throttle or rotation in the hangar', () => {
  const p = setup({ isApproaching: true, guide: { out: false } });
  p.press('o');
  p.press('w');
  assert.equal(p.docking.guide.out, true);
  assert.equal(p.context.rcsGear, 0);
  assert.equal(p.keys.pitchDown, undefined);
  p.docking.guide = null;
  p.docking.isApproaching = false;
  p.press('o');
  assert.equal(p.context.rcsGear, 1);
});

test('external approach still hands control back immediately on manual input', () => {
  const p = setup({ isApproaching: true });
  p.press('o');
  assert.deepEqual(p.effects, ['cancel']);
  assert.equal(p.context.rcsGear, 1);
});

test('high impulse from keyboard or menu cannot activate during docking', () => {
  for (const options of [{ isApproaching: true, guide: { out: true } }, { isDocked: true }]) {
    const p = setup(options);
    p.press('v');
    p.setImpulse(3);
    assert.equal(p.env.impulseActive, false);
    assert.equal(p.env.impulseLevel, 0);
    p.docking.isApproaching = false;
    p.docking.isDocked = false;
    p.docking.guide = null;
    p.press('v');
    assert.equal(p.env.impulseActive, true);
  }
});

test('film view consumes flight controls until Escape returns the bridge',()=>{
  const p=setup();
  p.context.blackHoleFilmStart=123;
  p.press('o');
  assert.equal(p.context.rcsGear,0);
  p.press('Escape');
  assert.equal(p.context.blackHoleFilmStart,null);
  p.press('o');
  assert.equal(p.context.rcsGear,1);
});
