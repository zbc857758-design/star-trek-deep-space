import { PROFILES } from '../planet/profiles.js';

export const EXPLORATION_TARGETS = Object.freeze(['earth', 'moon']);
export function inScienceRange(target, p) {
  if (!EXPLORATION_TARGETS.includes(target) || !Array.isArray(p) || p.length !== 3
      || !p.every(x => typeof x === 'number' && Number.isFinite(x))) return false;
  const body = PROFILES[target];
  const d = Math.hypot(...p.map((x, i) => x - body.orbitPos_m[i]));
  return d >= body.radius_m && d <= body.radius_m * 1.6 + 100_000;
}
