import { FACES,chunkKey } from '../planet/cubesphere.js';

export const TERRAIN_DETAIL=Object.freeze({
  orbit_m:220_000, enter_m:245_000, exit_m:315_000, enter_mps:5000, exit_mps:8000,
  dwell_ms:700, maxGap_ms:350, level:5, grid:24,
});

export function detailGate(prev,{id,eligible,altitude_m,speed_mps,now}) {
  const c=TERRAIN_DETAIL;
  if (!id || !eligible || ![altitude_m,speed_mps,now].every(Number.isFinite)
      || altitude_m<0 || speed_mps<0) return null;
  const continuous=prev?.id===id && now>=prev.last && now-prev.last<=c.maxGap_ms;
  if (continuous && prev.active && altitude_m<=c.exit_m && speed_mps<=c.exit_mps) {
    return {...prev,last:now};
  }
  if (altitude_m>c.enter_m || speed_mps>c.enter_mps) return null;
  const since=continuous && !prev.active ? prev.since : now;
  return {id,since,last:now,active:now-since>=c.dwell_ms};
}

export function detailTile(relative) {
  const dot=v=>v[0]*relative[0]+v[1]*relative[1]+v[2]*relative[2];
  const face=FACES.reduce((best,f,i)=>dot(f.n)>dot(FACES[best].n)?i:best,0);
  const f=FACES[face], d=dot(f.n);
  if (!(d>0)) return null;
  const {level,grid}=TERRAIN_DETAIL, n=2**level;
  const index=s=>Math.min(n-1,Math.max(0,Math.floor(n*(s+1)/2)));
  const ix=index(dot(f.r)/d),iy=index(dot(f.u)/d);
  return {key:chunkKey(face,level,ix,iy),face,level,ix,iy,grid};
}
