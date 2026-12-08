import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../src/renderer/main.js', import.meta.url), 'utf8');
const find = (from, to) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from)));
const warpActions = find('    warpIntercept: () => {', '    matchVel:');
const routines = find('function toggleWarp(', '// ---------------- 高速脉冲 / 地球轨道 / 拦截')
  + find('warpFx.onEngaged = ', '// ---------------- AI 舰船');

function setup({ busy, docked = false, pending = false, active = false } = {}) {
  const effects = [];
  const autoVel = [0, 0, 100];
  const env = { warpActive: active, altitude: 500e3, autoVel,
    setWarp(v) { this.warpActive = v; effects.push('warp:' + v); } };
  const warpFx = {
    engage: () => effects.push('engage'), beginExit: () => effects.push('exit'),
    abortEngage: () => effects.push('abort'),
  };
  const ctx = { env, warpFx, explorationBusy: false, warpPending: pending, docking: { busy, isDocked: docked },
    explorationSite:()=>null, setTimeScale(){},
    planSelectedWarp() { ctx.nav.course = { result:{ alreadyThere:false } }; return true; },
    nav: { state: 'idle', target: 'moon' }, CONFIG: { warp: {} }, combat: { lock: { name: 'target' }, flashNacelles() {}, cancelNacelles() {} },
    autopilot: { startWarpIntercept: () => { effects.push('intercept'); return true; } },
    opsMenu: { render() {} }, refreshWarpUi() {}, updateStarStatus() {}, buildStarMap() {},
    flashBanner: (msg) => effects.push(msg), shipAudio: { play: (name) => effects.push(name) },
  };
  const { toggleWarp, warpIntercept } = vm.runInNewContext(routines + '\n({toggleWarp,' + warpActions + '})', ctx);
  return { toggleWarp, warpIntercept, env, warpFx, effects, ctx, autoVel };
}

for (const docked of [false, true]) {
  test(`new warp is refused during docking (moored=${docked}) before starting effects`, () => {
    const p = setup({ busy: true, docked });
    p.toggleWarp();
    assert.equal(p.ctx.warpPending, false);
    assert.equal(p.env.autoVel, p.autoVel);
    assert.ok(!p.effects.includes('engage'));
    assert.match(p.effects[0], /离泊|对接/);
    p.ctx.docking.busy = false;
    p.toggleWarp();
    assert.equal(p.ctx.warpPending, true);
    p.warpFx.onEngaged();
    assert.equal(p.env.warpActive, true);
  });
}

test('a stale warp completion cannot take over after docking starts', () => {
  const p = setup({ busy: true, pending: true });
  p.warpFx.onEngaged();
  assert.equal(p.ctx.warpPending, false);
  assert.equal(p.env.warpActive, false);
  assert.ok(p.effects.includes('exit'));
});

test('cancel and exit remain available even while docking is busy', () => {
  const p = setup({ busy: true, pending: true });
  p.toggleWarp();
  assert.equal(p.ctx.warpPending, false);
  assert.ok(p.effects.includes('abort'));
  const q = setup({ busy: true, active: true });
  q.toggleWarp();
  assert.equal(q.env.warpActive, false);
  assert.ok(q.effects.includes('exit'));
});

test('warp intercept cannot clear navigation or change autopilot until docking is clear', () => {
  const p = setup({ busy: true });
  p.warpIntercept();
  assert.equal(p.ctx.nav.target, 'moon');
  assert.ok(!p.effects.includes('intercept'));
  p.ctx.docking.busy = false;
  p.warpIntercept();
  assert.equal(p.ctx.nav.target, null);
  assert.ok(p.effects.includes('intercept'));
});

test('star map warp intercept cannot clear navigation or replace hangar guidance', () => {
  const handlers = new Map();
  const target = { name: 'Enterprise-D', pos: [1, 2, 3] };
  const nav = { target: 'moon', minDist: 123, state: 'idle' };
  let blocked = true;
  const effects = [];
  const ctx = {
    aiShips: [target], smShipSel: 0, nav, canStartWarp: () => !blocked,
    document: { getElementById: () => ({ addEventListener: (name, fn) => handlers.set(name, fn) }) },
    autopilot: { startWarpIntercept: (t) => { assert.equal(t, target); effects.push('intercept'); return true; } },
    smPanel: { classList: { add: (name) => effects.push(name) } },
    updateStarStatus() {}, buildStarMap() {}, flashBanner() {}, refreshSmFocusUi() {},
  };
  vm.runInNewContext(find("function startWarpIntercept(", "// ---------------- 高速脉冲 / 地球轨道 / 拦截") + find("document.getElementById('sm-focus-warp-intercept').addEventListener",
    "document.getElementById('sm-ships-toggle').addEventListener"), ctx);
  const click = handlers.get('click');
  click();
  assert.deepEqual(nav, { target: 'moon', minDist: 123, state: 'idle' });
  assert.deepEqual(effects, []);
  blocked = false;
  click();
  assert.equal(nav.target, null);
  assert.deepEqual(effects, ['intercept', 'hidden']);
});
