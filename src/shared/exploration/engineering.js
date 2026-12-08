import { PROFILES } from '../planet/profiles.js';

// First playable P0 prices only: two verified surveys reach the threshold.
// Lifetime recognition is never spent; purchases reduce the available balance.
export const SHIELD_UPGRADE = Object.freeze({
  id:'shield-capacity-mk1', cost:24, lifetimeRequired:36, capacityFactor:1.10,
});
export const EARTH_DOCK_ID = 'earth-space-dock';

export function nearEarthDockOrbit(p) {
  if (!Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite)) return false;
  const earth=PROFILES.earth;
  const altitude=Math.hypot(...p.map((m,i)=>m-earth.orbitPos_m[i]))-earth.radius_m;
  // Main-process guard: only the right region/altitude, not a claim of verified
  // physical docking. The actual local docking state is checked by the UI.
  return Math.abs(altitude-400_000)<=50_000;
}
