import { buoyOrbit } from '../exploration/buoy.js';
import { planetSurveyRange } from '../exploration/generator.js';
import { canSurveyPlanet } from './planetSurvey.js';

// Detection uses a receiver footprint, not the survey range. No identity or
// biology is revealed when listening, even when the evidence is non-natural.
export const CONTACT=Object.freeze({receiverAltitude_m:14_000_000,baseline_m:25_000,minInterval_ms:3000});
const vector=v=>Array.isArray(v)&&v.length===3&&Array.from(v).every(Number.isFinite);
export function relativePosition(planet,position){
  if(!vector(planet?.orbitPos_m)||!vector(position))return null;
  return position.map((x,i)=>x-planet.orbitPos_m[i]);
}
export function inReceiverRange(planet,position){
  const offset=relativePosition(planet,position);
  if(!offset)return false;
  const altitude=Math.hypot(...offset)-planet.radius_m;
  return altitude>=80_000&&altitude<=CONTACT.receiverAltitude_m;
}
export function researchBaseline(first,current,elapsed){
  if(!vector(first)||!vector(current))return false;
  const cosine=first.reduce((v,x,i)=>v+x*current[i],0)/(Math.hypot(...first)*Math.hypot(...current));
  // A purely radial adjustment in the same sightline is not independent evidence.
  const lateral=Math.hypot(...current)*Math.sqrt(Math.max(0,1-cosine*cosine));
  return elapsed>=CONTACT.minInterval_ms&&cosine>0&&lateral>=CONTACT.baseline_m;
}

export function researchOrbitAltitude(planet){
  return Math.max(200_000,Math.round((.5*planet.radius_m+30_000)/1000)*1000);
}
export function canResearchCivilization(planet,position,velocity,sublight){
  if(canSurveyPlanet(planet,position,velocity,sublight))return true;
  if(sublight!==true||!vector(velocity)||!planetSurveyRange(planet,position))return false;
  const relative=velocity.map((x,i)=>x-(planet.orbitVelocity_m_s?.[i]??0));
  return !!buoyOrbit(planet,position,relative,{minAlt_m:80_000,maxAlt_m:.5*planet.radius_m+180_000,maxEccentricity:.08});
}
