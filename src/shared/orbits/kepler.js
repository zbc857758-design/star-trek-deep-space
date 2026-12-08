// Host-relative Newtonian ellipse. SI units; inertial, right-handed frame (z normal).
// See https://ssd.jpl.nasa.gov/planets/approx_pos.html for angle/frame conventions.
export const NEWTON_G_SI = 6.67430e-11;
export const TWO_BODY_MODEL = 'kepler-ellipse-si-v1';
const TAU = 2 * Math.PI;
const C_SQUARED = 299_792_458 ** 2;
const safeSeconds = value => Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER;
const wrap = angle => {
  const a = angle % TAU;
  return a > Math.PI ? a - TAU : a < -Math.PI ? a + TAU : a;
};

function minusSin(x) {
  if (Math.abs(x) >= 0.125) return x - Math.sin(x);
  const x2 = x * x;
  return x * x2 * (1/6 + x2 * (-1/120 + x2 * (1/5040 + x2 * (-1/362880 + x2/39_916_800))));
}

function eccentricAnomaly(mean, e) {
  if (e === 0 || mean === 0) return mean;
  // The derivative is positive; clamp Newton steps to the ellipse's root bracket.
  // Near the nearly parabolic limit, form E-e*sin(E) without cancellation.
  const m = Math.abs(mean);
  let low = m, high = Math.min(Math.PI, m + e);
  let x = e < 0.8 ? m : (low + high) / 2;
  for (let i = 0; i < 80; i++) {
    const f = (1 - e) * x + e * minusSin(x) - m;
    if (f === 0) break;
    if (f > 0) high = x;
    else low = x;
    if (high - low <= 8 * Number.EPSILON * Math.max(Math.abs(x), 1e-20)) {
      x = (low + high) / 2;
      break;
    }
    const sinHalf = Math.sin(x/2);
    const y = x - f / ((1 - e) + 2 * e * sinHalf * sinHalf);
    x = y > low && y < high ? y : (low + high) / 2;
  }
  return mean < 0 ? -x : x;
}

/**
 * Compile fixed, versioned orbital elements. epoch_s and sample(time_s) use
 * one common simulation clock, not time since a player arrived.
 * mass values describe physical objects, NOT scaled renderer units.
 */
export function compileBoundTwoBody(record) {
  const { model, centralMass_kg, secondaryMass_kg, semiMajorAxis_m, eccentricity: e,
    inclination_rad, node_rad, periapsisArgument_rad, meanAtEpoch_rad, epoch_s,
    minSeparation_m } = record ?? {};
  if (model !== TWO_BODY_MODEL) throw new TypeError('Unsupported two-body model');
  if (!Number.isFinite(centralMass_kg) || centralMass_kg < 1 || centralMass_kg > 1e45 ||
      !Number.isFinite(secondaryMass_kg) || secondaryMass_kg < 0 || secondaryMass_kg > 1e45 ||
      !Number.isFinite(semiMajorAxis_m) || semiMajorAxis_m < 1 || semiMajorAxis_m > 1e17 ||
      !Number.isFinite(e) || e < 0 || e >= 1 ||
      !Number.isFinite(inclination_rad) || inclination_rad < 0 || inclination_rad > Math.PI ||
      ![node_rad, periapsisArgument_rad, meanAtEpoch_rad].every(angle => Number.isFinite(angle) && Math.abs(angle) <= TAU) ||
      !safeSeconds(epoch_s) || !Number.isFinite(minSeparation_m) || minSeparation_m < 0) {
    throw new RangeError('Invalid two-body orbital elements');
  }

  const a = semiMajorAxis_m;
  const periapsis_m = a * (1-e), apoapsis_m = a * (1+e);
  if (!(periapsis_m > minSeparation_m)) throw new RangeError('Orbit intersects clearance envelope');
  const totalMass = centralMass_kg + secondaryMass_kg;
  const mu_m3_s2 = NEWTON_G_SI * totalMass;
  // Strong-field systems belong to a relativistic model, not this ellipse.
  if (mu_m3_s2 / periapsis_m > 1e-3 * C_SQUARED) throw new RangeError('Outside weak-field model');
  const n = Math.sqrt(mu_m3_s2/a)/a, period_s = TAU/n;
  const bOverA = Math.sqrt((1-e)*(1+e));
  const ci = Math.cos(inclination_rad), si = Math.sin(inclination_rad);
  const co = Math.cos(node_rad), so = Math.sin(node_rad);
  const cw = Math.cos(periapsisArgument_rad), sw = Math.sin(periapsisArgument_rad);
  const xBasis = [cw*co - sw*so*ci, cw*so + sw*co*ci, sw*si];
  const yBasis = [-sw*co - cw*so*ci, -sw*so + cw*co*ci, cw*si];
  const toInertial = (x,y) => xBasis.map((u,i) => u*x + yBasis[i]*y);
  const shift = (values, factor) => values.map(value => value*factor);
  const centerWeight = -secondaryMass_kg / totalMass;
  const secondaryWeight = centralMass_kg / totalMass;

  function sample(time_s) {
    if (!safeSeconds(time_s)) throw new RangeError('Invalid two-body time');
    const secondsSinceEpoch = time_s - epoch_s;
    if (Math.abs(secondsSinceEpoch) > period_s * 1e11) throw new RangeError('Time exceeds orbital precision budget');
    // Never add cycles to a running position; any timestamp can be read directly.
    const mean = wrap(meanAtEpoch_rad + (secondsSinceEpoch % period_s) * n);
    const E = eccentricAnomaly(mean, e);
    const sinHalf = Math.sin(E/2), oneMinusCos = 2*sinHalf*sinHalf;
    const cosE = Math.cos(E), sinE = Math.sin(E);
    const ERate = n / ((1-e) + e*oneMinusCos);
    const position_m = toInertial(a*((1-e)-oneMinusCos), a*bOverA*sinE);
    const velocity_m_s = toInertial(-a*sinE*ERate, a*bOverA*cosE*ERate);
    return { position_m, velocity_m_s };
  }

  function barycentric(time_s) {
    const { position_m, velocity_m_s } = sample(time_s);
    return {
      central: { position_m: shift(position_m, centerWeight), velocity_m_s: shift(velocity_m_s, centerWeight) },
      secondary: { position_m: shift(position_m, secondaryWeight), velocity_m_s: shift(velocity_m_s, secondaryWeight) },
    };
  }

  const elements = Object.freeze({ model, centralMass_kg, secondaryMass_kg, semiMajorAxis_m,
    eccentricity: e, inclination_rad, node_rad, periapsisArgument_rad,
    meanAtEpoch_rad, epoch_s, minSeparation_m });
  return Object.freeze({ elements, mu_m3_s2, periapsis_m, apoapsis_m, period_s, sample, barycentric });
}
