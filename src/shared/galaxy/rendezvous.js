import { relativePosition } from './civilizationSurvey.js';
export const MEET=Object.freeze({arrival_m:12_000, min_m:7_000,max_m:24_000,
  relative_mps:120, visibility_m:260_000, lifetime_ms:40*60_000});
const cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x];
const unit=v=>{const n=Math.hypot(...v);return n===0?null:v.map(x=>x/n);};
const dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0);
const vector=v=>Array.isArray(v)&&v.length===3&&Array.from(v).every(Number.isFinite);
export const canOfferRendezvous=(c,channel)=>channel==='open'&&c?.signal===true&&c.tech?.propulsion>=4&&c.tech?.comms>=2;
export function newRendezvous(planet,position,at_ms){
  const e1=unit(relativePosition(planet,position)??[0,0,0]);
  if(!e1)return null;
  const axle=Math.abs(e1[1])>.85?[1,0,0]:[0,1,0];
  return {at_ms,e1,e2:unit(cross(axle,e1))};
}
export function validRendezvous(record){
  return !!record&&Number.isSafeInteger(record.at_ms)&&record.at_ms>0&&vector(record.e1)&&vector(record.e2)
    && [record.e1,record.e2].every(v=>Math.abs(Math.hypot(...v)-1)<1e-8)&&Math.abs(dot(record.e1,record.e2))<1e-8
    && (record.outcome===undefined||(['met','withdrawn'].includes(record.outcome)&&Number.isSafeInteger(record.closedAt_ms)
      && record.closedAt_ms>=record.at_ms&&(record.outcome==='withdrawn'||record.closedAt_ms-record.at_ms<=MEET.lifetime_ms)));
}
export function rendezvousTarget(planet,record,now,visual=false){
  if(!planet||!record||(record.outcome&&!(visual&&record.outcome==='met'))||!Number.isFinite(now)||now<record.at_ms-1000||now-record.at_ms>MEET.lifetime_ms)return null;
  // One higher circular holding orbit, away from low-orbit science traffic.
  // Vehicle remains non-hostile and never pursues the player.
  const radius=planet.radius_m+Math.max(750_000,.5*planet.radius_m+350_000);
  const omega=Math.sqrt(planet.gravity_surface*planet.radius_m**2/radius**3);
  const theta=.27+Math.max(0,now-record.at_ms)*.001*omega;
  const c=Math.cos(theta),s=Math.sin(theta),{e1,e2}=record;
  const orbitPos_m=planet.orbitPos_m.map((x,i)=>x+radius*(e1[i]*c+e2[i]*s));
  const orbitVelocity_m_s=orbitPos_m.map((_,i)=>(planet.orbitVelocity_m_s?.[i]??0)+radius*omega*(-e1[i]*s+e2[i]*c));
  return {id:planet.id+'/rendezvous',name:planet.name+' · 民用联络艇',arrival_m:MEET.arrival_m,orbitPos_m,orbitVelocity_m_s};
}
export function canCompleteRendezvous(target,p,v,sublight){
  if(!target||sublight!==true||!vector(p)||!vector(v))return false;
  const range=Math.hypot(...p.map((x,i)=>x-target.orbitPos_m[i]));
  return range>=MEET.min_m&&range<=MEET.max_m
    && Math.hypot(...v.map((x,i)=>x-target.orbitVelocity_m_s[i]))<=MEET.relative_mps;
}
