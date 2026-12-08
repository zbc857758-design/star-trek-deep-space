import { NEWTON_G_SI } from './kepler.js';
import { LIGHT_SPEED_m_s } from './schwarzschild.js';

export const BLACK_HOLE_ART_VERSION=1;
export const SOLAR_MASS_kg=1.98847e30;
function hash32(s) {
  let h=2166136261;
  for(const c of s) h=Math.imul(h^c.codePointAt(0),16777619);
  return h>>>0;
}
function roll(id, tag) { return hash32(id+'/'+tag)/2**32; }
export function blackHoleArtProfile(id,{massSolar,spin,feeding,axis}={}) {
  if(typeof id!=='string'||!id||id.length>240)throw new TypeError('Invalid optical object ID');
  // Gameplay diversity weights, not an inferred astrophysical population.
  const massRoll=roll(id,'mass'), group=roll(id,'mass-class');
  const m=massSolar ?? (group<.72 ? 10**(.55+1.25*massRoll)
    : group<.78 ? 10**(2.35+2.1*massRoll) : 10**(5.5+3.7*massRoll));

  const a=spin ?? .9*roll(id,'spin');
  const f=feeding ?? (roll(id,'luminous')<.24 ? 0 : 10**(-1.25+1.5*roll(id,'inflow')));
  const cosine=2*roll(id,'axis-tilt')-1, azimuth=2*Math.PI*roll(id,'axis-direction');
  const latitude=Math.sqrt(Math.max(0,1-cosine*cosine));
  const n=axis ?? [latitude*Math.cos(azimuth),cosine,latitude*Math.sin(azimuth)];
  if(!Number.isFinite(m)||m<3||m>1e11 || !Number.isFinite(a)||a<0||a>.93 ||
    !Number.isFinite(f)||f<0||f>10 || !Array.isArray(n)||n.length!==3||
    Array.from(n).some(x=>!Number.isFinite(x))||Math.hypot(...n)<1e-8) {
    throw new RangeError('Optical parameters outside supported range');
  }
  const norm=Math.hypot(...n), rotationAxis=Object.freeze(n.map(x=>x/norm));
  const rg_m=NEWTON_G_SI*m*SOLAR_MASS_kg/LIGHT_SPEED_m_s**2;
  const z1=1+Math.cbrt(1-a*a)*(Math.cbrt(1+a)+Math.cbrt(1-a));
  const z2=Math.sqrt(3*a*a+z1*z1);
  const diskInner_rg=3+z2-Math.sqrt((3-z1)*(3+z1+2*z2));
  const horizon_rg=1+Math.sqrt(1-a*a);
  return Object.freeze({version:BLACK_HOLE_ART_VERSION,id,seed:hash32(id),massSolar:m,spin:a,feeding:f,
    rg_m,horizon_rg,diskInner_rg,diskOuter_rg:21+8*roll(id,'disk-outside'),rotationAxis});
}
