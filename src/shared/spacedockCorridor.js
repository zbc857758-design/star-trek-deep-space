// Asset-specific, measured route. Do not reuse for a replacement GLB.
// Certification tool clips every opaque triangle against this 16 × 8 m tube.
export const HANGAR = Object.freeze({
  index: 4, // append to the original four external ports
  origin: [364.5, 1974.9, 6.3],
  direction: [0.46941444188062464, -0.0234375, -0.8826668484471656],
  tubeMin: 25,
  tubeMax: 8000,
  outer: 3000,
  centerAtBerth: 37.6,
  halfWidth: 8,
  halfHeight: 4,
  speed: 130,
});

const ASSETS = {
  'earth-space-dock': {
    model: 'Federation_Spacedock_54.glb', length: 5795,
    sha: 'f3ba2d853844cd18783fc29eee1a41d0d4cab14130594b4ef03dcec5e6f56aaf',
  },
  danube: {
    model: 'star_trek_-_danube_class.glb', length: 23,
    sha: '291601c01c48ebe56b7b80292c60aa2794c6497d9e55e5e9e111d7884d8d36ca',
  },
};
export const classOf = (def) => def?.classId ?? def?.id;

export function assetForCorridor(def) {
  const a = ASSETS[classOf(def)];
  if (!Object.hasOwn(ASSETS, classOf(def)) || !a || def.model !== a.model
      || def.length_m !== a.length || def.orientation?.nose !== '+Z'
      || def.orientation?.up !== '+Y' || (def.model_rotation_deg ?? []).some((x) => x !== 0)) return null;
  return a;
}

export function hangarStationAvailable(target) {
  return !target?.dead && classOf(target?.def) === 'earth-space-dock'
    && target.def.dockingPorts?.length === HANGAR.index
    && target.metrics?.corridorCertified === true && !!assetForCorridor(target.def);
}

export function hangarAvailable(target, shipDef, playerCertified) {
  return hangarStationAvailable(target) && classOf(shipDef) === 'danube'
    && playerCertified === true && !!assetForCorridor(shipDef);
}

export const berthCenter = () => HANGAR.origin.map((x, i) => x + HANGAR.direction[i] * HANGAR.centerAtBerth);
