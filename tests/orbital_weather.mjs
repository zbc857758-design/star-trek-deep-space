import assert from 'node:assert/strict';
import test from 'node:test';
import {Scene,Vector3} from 'three';
import {WEATHER,weatherCell,weatherFrame,orbitalWeatherProfile,maySimulateWeather,overflightObservation} from '../src/shared/galaxy/orbitalWeather.js';
import {createOrbitalWeatherLayer} from '../src/renderer/planet/orbitalWeatherLayer.js';
import {rockyTerrain} from '../src/shared/galaxy/rockTerrain.js';

const seed=108, p={id:'sample/rock',kind:'rock',radius_m:1_800_000,gravity_surface:4.4,orbitPos_m:[420e6,0,0]};
p.terrain=rockyTerrain(p,seed);
const star={habitableInner_m:310e6,habitableOuter_m:720e6};
p.orbitalWeather=orbitalWeatherProfile(p,star,420e6,seed);
const {radius_m:R}=p, r=R+220_000, position=[420e6+r,0,0],speed=Math.sqrt(p.gravity_surface*R*R/r),velocity=[0,0,speed];
test('only a supported planet and a real bound near orbit enable the simulation',()=>{
  assert.equal(maySimulateWeather(p,position,velocity,true),true);
  assert.equal(maySimulateWeather(p,position,velocity,false),false);
  assert.equal(maySimulateWeather(p,position,[0,0,0],true),false);
  assert.equal(maySimulateWeather(p,position,[speed,0,0],true),false);
  assert.equal(maySimulateWeather(p,position,[0,0,2*speed],true),false);
  assert.equal(maySimulateWeather(p,[420e6+R+5e6,0,0],velocity,true),false);
  assert.equal(orbitalWeatherProfile({...p,kind:'gas'},star,420e6,seed),null);
  assert.equal(orbitalWeatherProfile(p,star,star.habitableOuter_m+1,seed),null);
});

test('changes over model time rather than swapping pictures, and longitude seam is periodic',()=>{
  const profile=p.orbitalWeather, zero=weatherFrame(profile,0), later=weatherFrame(profile,3);
  assert.deepEqual(zero,weatherFrame(structuredClone(profile),0));
  assert.notDeepEqual(zero.rgba,later.rgba);
  assert.equal(zero.rgba.byteLength,WEATHER.width*WEATHER.height*4);
  assert.ok(zero.climate.min_K<zero.climate.mean_K && zero.climate.mean_K<zero.climate.max_K);
  assert.ok(zero.climate.meanAlpha>0 && zero.climate.meanAlpha<.84);
  for(let key of ['K','moisture','condensation']){
    assert.ok(Math.abs(weatherCell(profile,.3,-Math.PI,14000)[key]-weatherCell(profile,.3,Math.PI,14000)[key])<1e-8);
  }
  assert.ok(weatherCell(profile,.5,0,profile.day_s/4).K>weatherCell(profile,.5,0,profile.day_s*3/4).K);
});

test('leaving orbit terminates work, ignores late responses, and re-entry resumes the session clock',()=>{
  const workers=[],scene=new Scene(),layer=createOrbitalWeatherLayer(scene,{spawn(){
    const w={messages:[],postMessage(m){this.messages.push(m);},terminate(){this.dead=true;}};
    workers.push(w);return w;
  }});
  const camera=new Vector3(),run=(now,v=velocity,flight=true)=>layer.update({planet:p,position,velocity:v,flight,now,camera});
  run(0,[0,0,0]);run(700,[0,0,400_000]);assert.equal(workers.length,0);
  run(800);assert.equal(workers.length,1);
  const w=workers[0],send=(w,step)=>w.onmessage({data:{step,...weatherFrame(p.orbitalWeather,step)}});
  send(w,0);run(900);assert.equal(layer.stats().resident,1);
  run(1500);assert.equal(w.messages.length,2);send(w,1);run(1520);
  assert.equal(layer.stats().changed,1);
  run(2200);const late=w.onmessage;
  run(2220,[0,0,50_000]);assert.ok(w.dead);assert.equal(scene.children.length,0);
  late({data:{step:2,...weatherFrame(p.orbitalWeather,2)}});run(3250,[0,0,50_000]);assert.equal(layer.stats().frames,2);
  run(4300);assert.equal(workers[1].messages[0].step,2);
});

test('orbital brief gives local time and estimates from the same data rather than leaking seeds',()=>{
  const a=overflightObservation(p,position,0),b=overflightObservation(p,position,5);
  assert.equal(a.minute,720);
  assert.ok(b.minute>a.minute);
  assert.equal(a.latitude_deg,0);
  assert.equal(a.K,weatherCell(p.orbitalWeather,0,0,0).K);
  assert.equal(Object.hasOwn(a,'seed'),false);
});

test('season follows orbital phase and reverses across hemispheres, not a whole-globe label',()=>{
  const model={...p.orbitalWeather,tilt_rad:.42,seasonPhase_rad:0,orbitPeriod_s:p.orbitalWeather.day_s*120,
    eccentricity:.02};
  const middayQuarter=model.orbitPeriod_s/4;
  const warm=weatherCell(model,.60,0,middayQuarter);
  const cold=weatherCell(model,.60,0,middayQuarter*3);
  assert.equal(warm.season,'summer');assert.equal(cold.season,'winter');
  assert.ok(warm.K>cold.K+10);
  assert.equal(weatherCell(model,-.60,0,middayQuarter).season,'winter');
  assert.equal(weatherCell({...model,tilt_rad:0},.6,0,middayQuarter).season,'muted');
});

test('humid air can rain or snow with correct phase; a thin atmosphere produces no modeled precipitation',()=>{
  const wet={...p.orbitalWeather,moisture:.92,pressure_kPa:100,tilt_rad:0,eccentricity:0};
  const run=(K,pressure_kPa=100)=>weatherFrame({...wet,base_K:K,pressure_kPa},3).climate;
  const warm=run(304),cold=run(248),thin=run(304,1);
  assert.ok(warm.rainFraction>0);assert.ok(cold.snowFraction>0);assert.equal(cold.rainFraction,0);
  assert.equal(thin.rainFraction,0);assert.equal(thin.snowFraction,0);assert.equal(thin.stormFraction,0);
  assert.ok(warm.stormFraction+cold.stormFraction>0);
  for(const c of [warm,cold])assert.ok(c.stormFraction<=c.rainFraction+c.snowFraction);
});

test('advisories need consecutive weather frames, suppress repeat events and leave orbit quietly',async()=>{
  const {createWeatherAdvisories}=await import('../src/shared/galaxy/orbitalWeather.js');
  const check=createWeatherAdvisories();
  const report=(step,hazard,now)=>check({planetId:p.id,step,hazard,now});
  assert.equal(report(1,'rainstorm',0),null);
  assert.equal(report(1,'rainstorm',100),null);
  assert.equal(report(2,'rainstorm',700),'rainstorm');
  assert.equal(report(3,'rainstorm',31_000),null);
  assert.equal(report(4,null,31_600),null);
  assert.equal(report(5,null,32_300),null);
  assert.equal(report(6,null,33_000),null);
  assert.equal(report(7,'snowstorm',40_000),null);
  assert.equal(report(8,'snowstorm',41_000),'snowstorm');
  assert.equal(check({}),null);
});
