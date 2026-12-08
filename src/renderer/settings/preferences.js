export const STORAGE_KEY = 'st-deep-space.controls.v1';

// [action, label, default shortcut]. Numeric operations-menu keys stay reserved.
export const ACTIONS = Object.freeze([
  ['pitchDown', '机首下俯', 'w'], ['pitchUp', '机首上仰', 's'],
  ['rollLeft', '左滚转', 'a'], ['rollRight', '右滚转', 'd'],
  ['yawLeft', '左偏航', 'k'], ['yawRight', '右偏航', 'p'],
  ['rcsUp', '向上平移', 'arrowup'], ['rcsDown', '向下平移', 'arrowdown'],
  ['rcsLeft', '向左平移', 'arrowleft'], ['rcsRight', '向右平移', 'arrowright'],
  ['rcsFwd', '向前平移', '['], ['rcsBack', '向后平移', ']'],
  ['throttleUp', '提高推进档位', 'o'], ['throttleDown', '降低推进档位', 'l'],
  ['impulseMode', '切换推进模式', 'b'], ['impulseToggle', '启停高速脉冲', 'v'],
  ['warp', '启停曲速', 'z'], ['matchVelocity', '同步目标速度', 'm'],
  ['phaser', '发射相位炮', ' '], ['torpedo', '发射鱼雷', 'e'], ['pulse', '发射脉冲炮', 'q'],
  ['clearTarget', '解除目标锁定', '`'], ['targeting', '切换瞄准标识', 'n'],
  ['resetCamera', '复位镜头', '/'], ['axis', '切换船首轴显示', 'g'],
  ['stopWarpOrColliders', '停止曲速 / 显示碰撞体', 'c'],
  ['timeFaster', '加快时间倍率', '='], ['timeSlower', '降低时间倍率', '-'],
]);
export const DEFAULT_BINDINGS = Object.freeze(Object.fromEntries(ACTIONS.map(([id,,key]) => [id,key])));
export const DEFAULT_VOLUMES = Object.freeze({ master: 0.9, flight: 1, effects: 1 });

const aliases = new Map([['+', '='], ['_', '-'], ['·', '`']]);
export function eventKey(e, release = false) {
  if (!release && (e.ctrlKey || e.altKey || e.metaKey || e.isComposing)) return null;
  const raw = e.key?.toLowerCase();
  // Preserve the original physical aliases for commonly layout-dependent keys.
  const codeAlias = { Space: ' ', BracketLeft: '[', BracketRight: ']', Slash: '/' }[e.code];
  return codeAlias ?? aliases.get(raw) ?? raw ?? null;
}

export function isBindable(key) {
  return typeof key === 'string' && (/^[a-z .,;\[\]'/\x60=\\-]$/.test(key)
    || /^arrow(?:up|down|left|right)$/.test(key));
}

export function keyLabel(key) {
  return ({ ' ': 'Space', arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→' })[key] ?? key?.toUpperCase() ?? '—';
}

export function sanitizePreferences(value) {
  const requested = value?.bindings;
  const candidate = Object.fromEntries(ACTIONS.map(([id,,fallback]) => [
    id, isBindable(requested?.[id]) ? requested[id] : fallback,
  ]));
  // Invalid external edits cannot shadow any stock action.
  const bindings = new Set(Object.values(candidate)).size === ACTIONS.length ? candidate : { ...DEFAULT_BINDINGS };
  const volumes = Object.fromEntries(Object.entries(DEFAULT_VOLUMES).map(([key, fallback]) => {
    const input = value?.volumes?.[key];
    return [key, Number.isFinite(input) ? Math.max(0, Math.min(1, input)) : fallback];
  }));
  return { bindings, volumes };
}

export class GamePreferences {
  constructor(storage) {
    this.storage = storage;
    let saved;
    try { saved = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null'); } catch { /* corrupt/unavailable profile */ }
    Object.assign(this, sanitizePreferences(saved));
  }
  save() {
    try {
      if (!this.storage) return false;
      this.storage.setItem(STORAGE_KEY, JSON.stringify({ bindings: this.bindings, volumes: this.volumes }));
      return true;
    } catch { return false; }
  }
  actionFor(key) { return ACTIONS.find(([id]) => this.bindings[id] === key)?.[0]; }
  bind(id, key) {
    if (!Object.hasOwn(DEFAULT_BINDINGS, id) || !isBindable(key)) return { ok: false, reason: 'reserved' };
    const existing = this.actionFor(key);
    if (existing && existing !== id) return { ok: false, reason: 'conflict', existing };
    this.bindings[id] = key;
    return { ok: true, saved: this.save() };
  }
  setVolume(channel, value) {
    if (!Object.hasOwn(DEFAULT_VOLUMES, channel) || !Number.isFinite(value)) return false;
    this.volumes[channel] = Math.max(0, Math.min(1, value));
    return this.save();
  }
  reset() {
    this.bindings = { ...DEFAULT_BINDINGS };
    this.volumes = { ...DEFAULT_VOLUMES };
    return this.save();
  }
}
