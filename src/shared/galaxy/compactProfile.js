import { blackHoleArtProfile } from '../orbits/blackHoleArt.js';

export const COMPACT_CATALOG_VERSION=1;
export function compactRoll(seed,id,tag) {
  let h=(seed^2166136261)>>>0;
  for(const c of id+'/compact-v1/'+tag) h=Math.imul(h^c.charCodeAt(0),16777619);
  h=Math.imul(h^(h>>>16),0x7feb352d);h=Math.imul(h^(h>>>15),0x846ca68b);
  return (h^(h>>>16))>>>0;
}

export function compactSummaryForAddress(universe,address) {
  if(address.sector[2]!=='-4'||address.slot<16||compactRoll(universe.seed,address.id,'class')%128!==0)return null;
  const opticalName='GX '+address.sector.join('·')+' / '+address.slot;
  return {...address,catalog:COMPACT_CATALOG_VERSION,starKind:'black-hole',planetCount:0,opticalName,name:opticalName+' · 黑洞星系'};
}

export function compactPhysicalProfile(universe,summary) {
  const keyedId=summary.id+'/black-hole', draw=tag=>compactRoll(universe.seed,keyedId,tag)/2**32;
  // Gameplay discovery bounds for supermassive objects. Not a population census.
  const angle=draw('azimuth')*Math.PI*2, z=2*draw('tilt')-1, r=Math.sqrt(1-z*z);
  const axis=[Math.cos(angle)*r,z,Math.sin(angle)*r];
  return blackHoleArtProfile(keyedId,{massSolar:1.6e6+3.2e6*draw('mass'),
    spin:.92*draw('spin'), feeding:draw('active')<.22 ? 0 : .025+.85*draw('feeding')**2,axis});
}
