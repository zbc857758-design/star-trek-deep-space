import { NEWTON_G_SI } from '../orbits/kepler.js';
import { fbm } from '../planet/noise.js';
import { buoyOrbit } from '../exploration/buoy.js';

export const WEATHER=Object.freeze({width:128,height:64,step_ms:650,
  secondsPerStep:480,cloudAltitude_m:11_000});
const TAU=2*Math.PI, clamp=(v,min,max)=>Math.max(min,Math.min(max,v));

// Only a declared volatile temperate scenario qualifies. The inner/outer limits
// come from the game's compressed star scale, not a real AU calculation.
const STAR_MASS_kg={M:7e29,K:1.5e30,G:1.99e30,F:2.6e30};
export function orbitalWeatherProfile(planet,star,axis_m,seed,orbit={}) {
  if(planet.kind!=='rock' || !star || axis_m<star.habitableInner_m || axis_m>star.habitableOuter_m) return null;
  const q=(axis_m-star.habitableInner_m)/(star.habitableOuter_m-star.habitableInner_m);
  const weatherSeed=(planet.terrain.seed^seed)>>>0;
  const orbitPeriod_s=TAU*Math.sqrt((axis_m*1024)**3/(NEWTON_G_SI*(STAR_MASS_kg[star.kind]??STAR_MASS_kg.K)));
  return {version:1,seed:weatherSeed,day_s:80_000+seed%20001,base_K:286-19*q,
    moisture:.49+((seed>>>9)%20)/100,pressure_kPa:58+(weatherSeed>>>8)%64,
    tilt_rad:(weatherSeed%3501)*Math.PI/18_000,eccentricity:(orbit.eccentricity_ppm??0)/1e6,
    seasonPhase_rad:(orbit.phase_mdeg??0)*Math.PI/180_000,orbitPeriod_s};
}

const ORBITAL_BAND={minAlt_m:160_000,maxAlt_m:1_100_000,maxEccentricity:.08};
export function maySimulateWeather(planet,position,velocity,normalFlight) {
  return normalFlight===true && planet?.orbitalWeather?.version===1
    && !!buoyOrbit(planet,position,velocity,ORBITAL_BAND);
}

function orbitalSeason(profile,lat,seconds) {
  const M=(profile.seasonPhase_rad??0)+TAU*seconds/(profile.orbitPeriod_s??Infinity);
  const e=profile.eccentricity??0, tilt=profile.tilt_rad??0;
  // Only the game's low-eccentricity catalog is supported. First-order orbital
  // phase offsets, used here for insolation, not spacecraft navigation.
  const longitude=M+2*e*Math.sin(M), declination=Math.asin(Math.sin(tilt)*Math.sin(longitude));
  const flux=1/(1-e*Math.cos(M))**2;
  let season='muted';
  if(tilt>=.035&&Math.abs(lat)>=.17){
    const phase=(longitude+(lat<0?Math.PI:0)+Math.PI/4)/TAU;
    season=['spring','summer','autumn','winter'][Math.floor(((phase%1+1)%1)*4)];
  } else if(e>=.025) season=flux>=1?'warm-orbit':'cool-orbit';
  return {declination,flux,season};
}

export function weatherCell(profile,lat,lon,seconds,seasonTime_s=seconds) {
  const ce=Math.cos(lat),sy=Math.sin(lat);
  const day=((seconds%profile.day_s)/profile.day_s)*TAU;
  // Delayed response across the day/night boundary and lower latitudinal heating.
  const {declination,flux,season}=orbitalSeason(profile,lat,seasonTime_s);
  const irradiance=clamp(ce*Math.cos(declination)*Math.cos(lon-day+0.40)+sy*Math.sin(declination),-1,1);
  const K=profile.base_K+13*irradiance-27*sy*sy+16*sy*Math.sin(declination)+36*(Math.pow(flux,.25)-1);
  // Opposite-sign regional jets move moisture patterns, not the entire cloud shell.
  const wind=(.6-1.15*sy*sy)*.000060;
  const drift=lon-seconds*wind;
  const x=ce*Math.cos(drift),z=ce*Math.sin(drift),s=profile.seed%4096;
  const moisture=clamp(profile.moisture+fbm(x*6.4+s,sy*8.3-s,z*6.4+s,4)*.74
    +.075*Math.cos(lat*6)-.025*Math.sin(day+lat*2),0,1);
  const condensation=clamp((moisture-(.55+(K-273)*.004))*3.2,0,.84);
  // Estimate surface precipitation from condensate and moisture supply.
  // The boundary is a simple phase change, not a full vertical cloud model.
  const pressure=profile.pressure_kPa??0;
  const hydrology=pressure>8&&K>=225 ? Math.max(0,condensation-.32)*Math.max(0,moisture-.50) : 0;
  const rainRate_mm_h=55*hydrology;
  const precipitation=rainRate_mm_h<.12 ? 'none' : K<273.15 ? 'snow' : 'rain';
  const pressureGrad=rainRate_mm_h>4 ? fbm(x*9.2-s,sy*7.1+s,z*9.2,3) : -.25;
  const wind_m_s=7+Math.abs(wind)*195000+25*clamp(pressureGrad+.25,0,1);
  const hazard=rainRate_mm_h>4&&wind_m_s>=27 ? (precipitation==='snow'?'snowstorm':'rainstorm') : null;
  return {K,moisture,condensation,season,precipitation,precipitation_mm_h:precipitation==='none'?0:rainRate_mm_h,wind_m_s,hazard};
}

export function weatherFrame(profile,step,seasonTime_s=step*WEATHER.secondsPerStep) {
  const {width,height,secondsPerStep}=WEATHER,rgba=new Uint8Array(width*height*4);
  let min=Infinity,max=-Infinity,mean=0,cloud=0,area=0,rain=0,snow=0,storm=0;
  for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    // DataTexture row zero is the bottom of the generated sphere UV.
    const lat=((j+.5)/height-.5)*Math.PI,lon=((i+.5)/width-.5)*TAU;
    const {K,condensation,precipitation,hazard}=weatherCell(profile,lat,lon,step*secondsPerStep,seasonTime_s);
    const index=(j*width+i)*4;
    rgba[index]=rgba[index+1]=rgba[index+2]=255;
    rgba[index+3]=Math.round(condensation*255);
    const weight=Math.cos(lat);
    min=Math.min(min,K);max=Math.max(max,K);mean+=K*weight;cloud+=condensation*weight;area+=weight;
    if(precipitation==='rain')rain+=weight;
    if(precipitation==='snow')snow+=weight;
    if(hazard)storm+=weight;
  }
  return {rgba,climate:{min_K:min,max_K:max,mean_K:mean/area,meanAlpha:cloud/area,rainFraction:rain/area,snowFraction:snow/area,stormFraction:storm/area}};
}

export function overflightObservation(planet,position,step,seasonTime_s=step*WEATHER.secondsPerStep) {
  if (!planet?.orbitalWeather || !Number.isSafeInteger(step) || step<0) return null;
  const [x,y,z]=position.map((n,i)=>n-planet.orbitPos_m[i]), radius=Math.hypot(x,y,z);
  if (!(radius>0)) return null;
  const lat=Math.asin(clamp(y/radius,-1,1)),lon=Math.atan2(z,x), seconds=step*WEATHER.secondsPerStep;
  const p=planet.orbitalWeather, day=(seconds%p.day_s)/p.day_s;
  const minute=Math.floor((((.5+day-lon/TAU)%1+1)%1)*1440);
  return {...weatherCell(p,lat,lon,seconds,seasonTime_s),latitude_deg:lat*180/Math.PI,minute};
}

/** Only report a new local event after two distinct nearby orbital readings.
 * Repeated HUD renders of the same worker frame are not additional evidence. */
export function createWeatherAdvisories() {
  let planet=null, frame=-1, typed=null, consecutive=0,lastReport=-Infinity,reported=null;
  return ({planetId,step,hazard,now})=>{
    if(!planetId){planet=null;frame=-1;typed=null;consecutive=0;return null;}
    if(planet!==planetId){planet=planetId;frame=-1;typed=null;consecutive=0;reported=null;}
    if(!Number.isSafeInteger(step)||step<=frame)return null;
    frame=step;
    if(typed!==hazard){typed=hazard;consecutive=1;}else consecutive++;
    if(hazard===null&&consecutive>=3)reported=null;
    if(!hazard||consecutive<2||reported===hazard||now-lastReport<30_000)return null;
    reported=hazard;lastReport=now;
    return hazard;
  };
}
