import { planetSurveyRange } from '../exploration/generator.js';

import { PLANET_CLASS, planetSurveyEvidence } from './planetProfile.js';

export const PLANET_SURVEY=Object.freeze({version:1,maxSpeed_mps:250,source:'basic-orbital-survey'});
const isVector=v=>Array.isArray(v) && v.length===3 && v.every(Number.isFinite);

export function canSurveyPlanet(planet,position,velocity,sublight) {
  return !!planet && sublight===true && isVector(velocity)
    && Math.hypot(...velocity.map((v,i)=>v-(planet.orbitVelocity_m_s?.[i] ?? 0)))<=PLANET_SURVEY.maxSpeed_mps && planetSurveyRange(planet,position);
}

export function basicPlanetSnapshot(planet) {
  return {radius_m:planet.radius_m,gravity_mm_s2:Math.round(planet.gravity_surface*1000)};
}

export function createPlanetSurvey(planet,time_ms,profile=null) {
  return {id:planet.id,version:profile?2:PLANET_SURVEY.version,source:PLANET_SURVEY.source,
    recordedAt_ms:Math.floor(time_ms),confidence:'baseline-model',
    data:{...basicPlanetSnapshot(planet),...(profile ? {environment:profile.environment,evidence:planetSurveyEvidence(profile)} : {})}};
}

export function validPlanetSurvey(planet,record) {
  if (!planet || !record || record.id!==planet.id || ![1,2].includes(record.version)
      || record.source!==PLANET_SURVEY.source || record.confidence!=='baseline-model'
      || !Number.isSafeInteger(record.recordedAt_ms) || record.recordedAt_ms<=0
      || !record.data || Object.keys(record.data).length!==(record.version===1?2:4)
      || (record.version===2&&!validEnvironment(record.data.environment,record.data.evidence))) return false;
  // Validate the stored V1 shape and broad bounds, not against whichever newer
  // physical model is installed. Recorded measurements remain a snapshot.
  return Number.isSafeInteger(record.data.radius_m) && record.data.radius_m>0 && record.data.radius_m<=100_000_000
    && Number.isSafeInteger(record.data.gravity_mm_s2) && record.data.gravity_mm_s2>0
    && record.data.gravity_mm_s2<=100_000;
}

function validEnvironment(e,evidence) {
  const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
  return !!e&&Object.keys(e).length===7&&Object.hasOwn(PLANET_CLASS,e.classId)
    && ['nitrogen-oxygen','hydrogen-helium','carbon-dioxide','trace'].includes(e.air)
    && int(e.pressure_kPa,0,200)&&int(e.mean_K,1,3000)&&int(e.stellarFlux_milli,0,100_000)
    && (e.classId==='giant' ? e.dayNight_K===null : int(e.dayNight_K,0,200))
    && ['surface','subsurface','ice','unconfirmed'].includes(e.water)
    && ['orbital-transmissions','structured-patterns','no-confirmed-signals'].includes(evidence);
}
