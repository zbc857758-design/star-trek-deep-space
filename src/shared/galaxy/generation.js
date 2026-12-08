import { compactSummaryForAddress,compactPhysicalProfile } from './compactProfile.js';
import { validNamespace, validSeed } from '../exploration/generator.js';

// New P1 address space. P0's generator and identifiers remain frozen.
export const GALAXY_SCHEMA=1;
export const MAX_SYSTEM_SLOT=31;
const MIN_COORD=-(1n<<63n), MAX_COORD=(1n<<63n)-1n;
const LEGACY_FIRST_SLOTS=new Set(['0/0/0','1/0/0','1/1/0']);
const STARS=Object.freeze([
  Object.freeze({kind:'M',radius_m:12_000_000,habitableInner_m:120_000_000,habitableOuter_m:390_000_000}),
  Object.freeze({kind:'K',radius_m:18_000_000,habitableInner_m:310_000_000,habitableOuter_m:720_000_000}),
  Object.freeze({kind:'G',radius_m:25_000_000,habitableInner_m:460_000_000,habitableOuter_m:1_020_000_000}),
  Object.freeze({kind:'F',radius_m:31_000_000,habitableInner_m:680_000_000,habitableOuter_m:1_350_000_000}),
]);
const PLANET_KINDS=['rock','ice','gas'];
const CLEARANCE_m=20_000_000;

function coord(value) {
  if (typeof value==='number') {
    if (!Number.isSafeInteger(value)) throw RangeError('Unsafe sector coordinate');
    value=BigInt(value);
  } else if (typeof value==='string') {
    if (!/^(?:0|-?[1-9][0-9]{0,18})$/.test(value)) throw RangeError('Non-canonical sector coordinate');
    value=BigInt(value);
  }
  if (typeof value!=='bigint' || value<MIN_COORD || value>MAX_COORD) throw RangeError('Sector coordinate outside int64');
  return value.toString();
}

export function galaxyAddress(namespace, xyz, slot) {
  if (!validNamespace(namespace)) throw TypeError('Invalid universe namespace');
  if (!Array.isArray(xyz) || xyz.length!==3 || !Number.isInteger(slot) || slot<0 || slot>MAX_SYSTEM_SLOT) {
    throw RangeError('Invalid system address');
  }
  const sector=Array.from(xyz,coord), path=sector.join('/');
  if (slot===0 && LEGACY_FIRST_SLOTS.has(path)) throw RangeError('P0 location is reserved');
  return {id:`galaxy/${namespace}/sector/${path}/system/${slot}`,sector,slot};
}

function stream(seed,input) {
  let h=(2166136261^seed)>>>0;
  for(let i=0;i<input.length;i++) h=Math.imul(h^input.charCodeAt(i),16777619)>>>0;
  h=Math.imul(h^(h>>>16),0x7feb352d);
  h=Math.imul(h^(h>>>15),0x846ca68b);
  return (h^(h>>>16))>>>0;
}

function context(universe,xyz,slot,schema) {
  if (schema!==GALAXY_SCHEMA || !validSeed(universe?.seed)) throw TypeError('Unsupported galaxy schema or seed');
  const address=galaxyAddress(universe.namespace,xyz,slot);
  const roll=label=>stream(universe.seed,`${address.id}/v${schema}/${label}`);
  return {address,roll};
}
function summarize(address,roll) {
  const type=roll('star/type')%100;
  const star=STARS[type<54?0:type<80?1:type<96?2:3];
  return {...address,name:'GX '+address.sector.join('·')+' / '+address.slot,
    starKind:star.kind,planetCount:2+roll('orbits/count')%6};
}

/** Chart-only metadata; no planets, orbital values or biological truth exposed. */
export function galaxySummary(universe,xyz,slot=0,schema=GALAXY_SCHEMA) {
  const {address,roll}=context(universe,xyz,slot,schema);
  return compactSummaryForAddress(universe,address) ?? summarize(address,roll);
}

/** Deterministic physical manifest (compressed fictional game scale).
 * Always resolve previous personal discoveries by stable ID, not by display name.
 */
export function galaxySystem(universe,xyz,slot=0,schema=GALAXY_SCHEMA) {
  const {address,roll}=context(universe,xyz,slot,schema);
  const compact=compactSummaryForAddress(universe,address);
  if(compact) {
    const optics=compactPhysicalProfile(universe,compact);
    return {...compact,schema,star:{id:optics.id,kind:'black-hole',
      radius_m:optics.horizon_rg*optics.rg_m/1024},optics,planets:[]};
  }
  const summary=summarize(address,roll);
  const template=STARS.find(star=>star.kind===summary.starKind);
  const star={...template,id:address.id+'/star/0'};
  const planets=[];
  let outer=star.radius_m;
  for(let i=0;i<summary.planetCount;i++){
    const id=address.id+'/planet/'+i;
    const choice=roll('planet/'+i+'/kind')%100;
    const kind=PLANET_KINDS[choice<48?0:choice<83?1:2];
    const radius_m=kind==='gas' ? 3_800_000+roll('planet/'+i+'/radius')%4_300_000
      : 440_000+roll('planet/'+i+'/radius')%2_500_000;
    const eccentricity_ppm=roll('planet/'+i+'/orbit/e')%45_001;
    const padding=outer+CLEARANCE_m+radius_m+60_000_000+roll('planet/'+i+'/orbit/gap')%140_000_000;
    const axis_m=Math.ceil(padding*1_000_000/(1_000_000-eccentricity_ppm));
    const deviation_m=Math.ceil(axis_m*eccentricity_ppm/1_000_000);
    const periapsis_m=axis_m-deviation_m, apoapsis_m=axis_m+deviation_m;
    planets.push({id,slot:i,name:'P'+String(i+1).padStart(2,'0'),kind,radius_m,
      orbit:{axis_m,eccentricity_ppm,periapsis_m,apoapsis_m,phase_mdeg:roll('planet/'+i+'/orbit/phase')%360_000}});
    outer=apoapsis_m+radius_m;
  }
  return {...summary,schema,star,planets};
}
