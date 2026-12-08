import { CONFIG } from '../config.js';

const speed=CONFIG.impulse.Vmax_mps/CONFIG.impulse.levels;
export const ESCORT=Object.freeze({
  speed, length:1_600_000, minRange:35_000, maxRange:275_000, maxDeltaV:18_000,
  maxGap:1.8, arrived:'货舰已抵达安全交接区，向本舰确认交接。',
  withdrawn:'已解除护航；货舰保持民用频道，不发生交火。',
});
const isVector=v=>Array.isArray(v) && v.length===3 && v.every(Number.isFinite);
const offset=(p,x)=>[p[0]+x,p[1],p[2]];

export function escortSignal(site,distance=0) {
  return {...site,name:'民用货舰 · 护航信号',orbitPos_m:offset(site.orbitPos_m,distance)};
}
export function escortHeading(site) {
  return {id:site.id+'-course',name:'货舰航向参考点',escortRole:'heading',
    orbitPos_m:offset(site.orbitPos_m,ESCORT.length+4_000_000),arrival_m:150_000};
}
export function escortFormation(site,distance,p,v) {
  if (!isVector(p) || !isVector(v)) return null;
  const q=offset(site.orbitPos_m,distance);
  const range=Math.hypot(...q.map((n,i)=>n-p[i]));
  const deltaV=Math.hypot(v[0]-speed,v[1],v[2]);
  return {range,deltaV,ready:range>=ESCORT.minRange && range<=ESCORT.maxRange && deltaV<=ESCORT.maxDeltaV};
}

// Clock follows simulated flight, not frame count or player displacement. In the
// local store it is bounded by a second monotonic clock and continuity checks.
export function followEscort(site,track,sample,wall) {
  const held={distance:track.distance};
  if (!Number.isFinite(wall) || !Number.isFinite(sample?.time) || sample.sublight!==true) return held;
  let distance=track.distance;
  if (track.time!==undefined) {
    const elapsed=sample.time-track.time;
    const wallElapsed=(wall-track.wall)/1000;
    if (!(elapsed>=0 && elapsed<=ESCORT.maxGap
        && wallElapsed>=0 && wallElapsed<=ESCORT.maxGap && elapsed<=wallElapsed+0.10)
        || !isVector(sample.position)
        || Math.hypot(...sample.position.map((n,i)=>n-track.position[i]))
          > (speed+ESCORT.maxDeltaV)*elapsed+3500) return held;
    distance=Math.min(ESCORT.length,distance+speed*elapsed);
  }
  if (!escortFormation(site,distance,sample.position,sample.velocity)?.ready) return held;
  return {distance,time:sample.time,wall,position:sample.position.slice()};
}
