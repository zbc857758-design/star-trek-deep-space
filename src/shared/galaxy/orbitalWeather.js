import { fbm } from '../planet/noise.js';
import { buoyOrbit } from '../exploration/buoy.js';

export const WEATHER=Object.freeze({width:128,height:64,step_ms:650,
  secondsPerStep:480,cloudAltitude_m:11_000});
const TAU=2*Math.PI, clamp=(v,min,max)=>Math.max(min,Math.min(max,v));

// Only a declared volatile temperate scenario qualifies. The inner/outer limits
// come from the game's compressed star scale, not a real AU calculation.
export function orbitalWeatherProfile(planet,star,axis_m,seed) {
  if(planet.kind!=='rock' || !star || axis_m<star.habitableInner_m || axis_m>star.habitableOuter_m) return null;
  const q=(axis_m-star.habitableInner_m)/(star.habitableOuter_m-star.habitableInner_m);
  return {version:1,seed:(planet.terrain.seed^seed)>>>0,
    day_s:80_000+(seed%20001),base_K:286-19*q,moisture:.49+((seed>>>9)%20)/100};
}

const ORBITAL_BAND={minAlt_m:160_000,maxAlt_m:1_100_000,maxEccentricity:.08};
export function maySimulateWeather(planet,position,velocity,normalFlight) {
  return normalFlight===true && planet?.orbitalWeather?.version===1
    && !!buoyOrbit(planet,position,velocity,ORBITAL_BAND);
}

export function weatherCell(profile,lat,lon,seconds) {
  const ce=Math.cos(lat),sy=Math.sin(lat);
  const day=((seconds%profile.day_s)/profile.day_s)*TAU;
  // Delayed response across the day/night boundary and lower latitudinal heating.
  const irradiance=clamp(ce*Math.cos(lon-day+0.40),-1,1);
  const K=profile.base_K+13*irradiance-27*sy*sy;
  // Opposite-sign regional jets move moisture patterns, not the entire cloud shell.
  const wind=(.6-1.15*sy*sy)*.000060;
  const drift=lon-seconds*wind;
  const x=ce*Math.cos(drift),z=ce*Math.sin(drift),s=profile.seed%4096;
  const moisture=clamp(profile.moisture+fbm(x*6.4+s,sy*8.3-s,z*6.4+s,4)*.74
    +.075*Math.cos(lat*6)-.025*Math.sin(day+lat*2),0,1);
  const condensation=clamp((moisture-(.55+(K-273)*.004))*3.2,0,.84);
  return {K,moisture,condensation};
}

export function weatherFrame(profile,step) {
  const {width,height,secondsPerStep}=WEATHER,rgba=new Uint8Array(width*height*4);
  let min=Infinity,max=-Infinity,mean=0,cloud=0,area=0;
  for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    // DataTexture row zero is the bottom of the generated sphere UV.
    const lat=((j+.5)/height-.5)*Math.PI,lon=((i+.5)/width-.5)*TAU;
    const {K,condensation}=weatherCell(profile,lat,lon,step*secondsPerStep);
    const index=(j*width+i)*4;
    rgba[index]=rgba[index+1]=rgba[index+2]=255;
    rgba[index+3]=Math.round(condensation*255);
    const weight=Math.cos(lat);
    min=Math.min(min,K);max=Math.max(max,K);mean+=K*weight;cloud+=condensation*weight;area+=weight;
  }
  return {rgba,climate:{min_K:min,max_K:max,mean_K:mean/area,meanAlpha:cloud/area}};
}

export function overflightObservation(planet,position,step) {
  if (!planet?.orbitalWeather || !Number.isSafeInteger(step) || step<0) return null;
  const [x,y,z]=position.map((n,i)=>n-planet.orbitPos_m[i]), radius=Math.hypot(x,y,z);
  if (!(radius>0)) return null;
  const lat=Math.asin(clamp(y/radius,-1,1)),lon=Math.atan2(z,x), seconds=step*WEATHER.secondsPerStep;
  const p=planet.orbitalWeather, day=(seconds%p.day_s)/p.day_s;
  const minute=Math.floor((((.5+day-lon/TAU)%1+1)%1)*1440);
  return {...weatherCell(p,lat,lon,seconds),latitude_deg:lat*180/Math.PI,minute};
}
