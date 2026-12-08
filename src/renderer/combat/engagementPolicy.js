// Tactical role, visual faction identity and authority to initiate are separate.
const alliance = entity => entity?.def?.faction ?? entity?.faction;

export const mayInitiateHostilities = ship => ship?.def?.role === 'enemy' && ship.def.hostility === 'implacable';

export function mayInitiateEngagement(ship, other) {
  if (!other || !mayInitiateHostilities(ship)) return false;
  if ((other.def?.role ?? other.role) === 'enemy') return false;
  const ours = alliance(ship), theirs = alliance(other);
  return !(ours && ours !== 'neutral' && ours === theirs);
}

export const SELF_DEFENSE_WINDOW_S = 20;
