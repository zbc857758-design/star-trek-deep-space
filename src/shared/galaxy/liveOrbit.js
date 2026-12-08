import { compileBoundTwoBody, TWO_BODY_MODEL } from '../orbits/kepler.js';

// The existing catalogue stores compressed scene distances. This opt-in flight
// fixture uses one explicit length projection for BOTH position and velocity.
const LENGTH_SCALE = 1024;
const MASS = { M: 7e29, K: 1.5e30, G: 1.99e30, F: 2.6e30 };
const ANGLE = Math.PI/180;

export function createLiveGalaxyOrbit(system, epoch_s) {
  const body = system.planets[1];
  const centralMass_kg = MASS[system.starKind];
  const elements = compileBoundTwoBody({
    model: TWO_BODY_MODEL, centralMass_kg, secondaryMass_kg: 0,
    semiMajorAxis_m: body.orbit.axis_m * LENGTH_SCALE,
    eccentricity: body.orbit.eccentricity_ppm/1e6, inclination_rad: 0.0,
    node_rad: 0, periapsisArgument_rad: 0,
    meanAtEpoch_rad: body.orbit.phase_mdeg/1000*ANGLE, epoch_s,
    minSeparation_m: (system.star.radius_m + body.radius_m) * LENGTH_SCALE,
  }).elements;
  return { version:1, bodyId:body.id, elements };
}

export function validLiveGalaxyOrbit(system, record) {
  if (record?.version !== 1 || record.bodyId !== system.planets[1]?.id) return false;
  const epoch = record.elements?.epoch_s;
  if (!Number.isSafeInteger(epoch) || epoch < 0) return false;
  try {
    const canonical = createLiveGalaxyOrbit(system, epoch).elements;
    for (const key of Object.keys(canonical)) if (canonical[key] !== record.elements[key]) return false;
    return Object.keys(canonical).length === Object.keys(record.elements).length;
  } catch { return false; }
}

export function compileGalaxySceneOrbit(elements) {
  const ellipse = compileBoundTwoBody(elements);
  const asScene = ([x,y,z]) => [x/LENGTH_SCALE, z/LENGTH_SCALE, -y/LENGTH_SCALE];
  return time_s => {
    const {position_m,velocity_m_s} = ellipse.sample(time_s);
    return {position:asScene(position_m),velocity:asScene(velocity_m_s)};
  };
}
