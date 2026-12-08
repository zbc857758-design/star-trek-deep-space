import { galaxyAddress } from './generation.js';
import { surveySite } from '../exploration/generator.js';
import { compileNBodyTrack } from '../orbits/nbody.js';

const NAME='七曜 · 七体试飞区';
export const SEVEN_TRACK_VERSION=1;
const gate=(id,name,orbitPos_m)=>({id,name,orbitPos_m,arrival_m:150_000});
const shift=(p,d)=>p.map((x,i)=>x+d[i]);

export function sevenLaneSummary(universe) {
  const {id}=galaxyAddress(universe.namespace,[2,1,0],7);
  const departure=gate(id+'/out','七曜 · 七体跃迁航点',
    shift(surveySite(universe).orbitPos_m,[110_000_000,92_000_000,-116_000_000]));
  return {id,name:NAME,departure,sevenDemo:true};
}

export function sevenLaneWaypoints(universe) {
  const summary=sevenLaneSummary(universe);
  const arrival=[292_183_341,18_000_000,0];
  return {...summary,arrival,star:[0,0,0],chartSpan_m:820_000_000,starRadius_m:0,
    derivedGalaxy:true,returnGate:gate(summary.id+'/home','返回太阳系航点',shift(arrival,[1_400_000,4_000_000,7_000_000])),
    homeArrival:shift(summary.departure.orbitPos_m,[1_700_000,1_000_000,0])};
}

export function compileSevenTrack(data,bodyCount=7) {
  if (data?.version!==SEVEN_TRACK_VERSION || data?.orbit?.ids?.length!==bodyCount ||
      ![data.length_m,data.sceneScale,data.time_s].every(v=>Number.isFinite(v)&&v>0)) {
    throw new RangeError('Unsupported seven-body ephemeris');
  }
  const track=compileNBodyTrack(data.orbit);
  const project=([x,y,z],scale)=>[x*scale,z*scale,-y*scale];
  const posScale=data.length_m/data.sceneScale;
  const velScale=posScale/data.time_s;
  const duration_s=(track.end-track.start)*data.time_s;
  return {
    duration_s,
    sample(id,elapsed_s) {
      if (elapsed_s<0 || elapsed_s>duration_s || !Number.isFinite(elapsed_s)) throw new RangeError('Seven-body ephemeris outside interval');
      const t=elapsed_s===duration_s ? track.end : track.start+elapsed_s/data.time_s;
      const sample=track.sample(id,t);
      return {position:project(sample.position,posScale),velocity:project(sample.velocity,velScale)};
    },
  };
}

export function sevenLaneScene(universe,visit,track) {
  const way=sevenLaneWaypoints(universe);
  const planets=track.orbit.ids.map((key,i)=>({
    kind:'luminous',trackKey:key,id:way.id+'/body/'+key,name:'七曜 '+String(i+1).padStart(2,'0'),
    radius_m:1_500_000,gravity_surface:10,color:0xffead4,orbitPos_m:[0,0,0],
  }));
  return {...way,planets,planet:planets[0],sevenTrack:track,epoch_s:visit.epoch_s};
}
