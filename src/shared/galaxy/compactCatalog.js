import { galaxyAddress } from './generation.js';
import { validSeed, surveySite } from '../exploration/generator.js';
import { compactSummaryForAddress, compactPhysicalProfile, compactRoll } from './compactProfile.js';
const SCALE=1024; // Same game distance scale as the existing optical renderer.
const MIN_SLOT=16, COUNT=1024;
const add=(a,b)=>a.map((x,i)=>x+b[i]);
const times=(a,f)=>a.map(x=>x*f);
const unit=a=>times(a,1/Math.hypot(...a));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const gate=(id,name,orbitPos_m,arrival_m=150_000)=>({id,name,orbitPos_m,arrival_m});
export function compactSummary(universe,xyz,slot) {
  if(!validSeed(universe?.seed))throw new TypeError('Invalid universe seed');
  return compactSummaryForAddress(universe,galaxyAddress(universe.namespace,xyz,slot));
}

export function compactScene(universe,summary,epoch_s) {
  const s=compactSummary(universe,summary.sector,summary.slot);
  if(!s||s.id!==summary.id)throw new RangeError('Invalid compact system address');
  const optics=compactPhysicalProfile(universe,s), axis=optics.rotationAxis;
  const draw=tag=>compactRoll(universe.seed,optics.id,tag)/2**32;
  const g=optics.rg_m/SCALE;
  const e0=unit(cross(axis,Math.abs(axis[1])>.8?[1,0,0]:[0,1,0])), e1=cross(axis,e0);
  const phase=draw('view')*Math.PI*2, tilt=.13+.25*draw('view-tilt');
  const radial=unit(add(add(times(e0,Math.cos(phase)),times(e1,Math.sin(phase))),times(axis,tilt)));
  const side=unit(cross(axis,radial));
  const at=times(radial,63*g);
  // Routes intentionally stay in the outward half-space at every point,
  // including before warp stop and up to the waypoint's allowed tolerance.
  const arrival=add(times(radial,87*g),times(side,7*g));
  const home=add(times(radial,75*g),times(side,-12*g));
  const depart=add(surveySite(universe).orbitPos_m,[196_000_000,111_000_000,-158_000_000]);
  const blackHole={id:optics.id,name:s.opticalName+' · 禁航区',kind:'black-hole',orbitPos_m:[0,0,0],
    radius_m:25*g,visualRadius_m:optics.horizon_rg*g,gravity_surface:0,fixedHazard:true,color:0x000000};
  return {...s,previewKind:'compact',physicsDemo:true,derivedGalaxy:true,optics,epoch_s,
    star:[0,0,0],planet:blackHole,planets:[blackHole],chartSpan_m:202*g,
    departure:gate(s.id+'/out',s.name+' · 跃迁航点',depart),
    arrival,returnGate:gate(s.id+'/home','返回太阳系航点',home),homeArrival:add(depart,[1_700_000,1_000_000,0]),
    navigation:[gate(s.id+'/observe','黑洞安全观测点',at,420_000)]};
}

export function nearbyCompactSummary(universe) {
  for(let i=0;i<COUNT;i++){
    const near=compactSummary(universe,[3+(i>>4)%8,2+(i>>7),-4],MIN_SLOT+i%16);
    if(near)return near;
  }
  return null;
}

export function nearbyCompactLane(universe) {
  const s=nearbyCompactSummary(universe);
  if(!s)return null;
  const {departure,arrival,returnGate,homeArrival,chartSpan_m,star}=compactScene(universe,s,0);
  return {...s,departure,arrival,returnGate,homeArrival,chartSpan_m,star,
    derivedGalaxy:true,physicsDemo:true,previewKind:'compact'};
}
