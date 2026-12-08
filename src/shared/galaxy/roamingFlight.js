import { surveySite } from '../exploration/generator.js';
import { createRoamingRegistry } from '../orbits/roamingRegistry.js';

const SCALE=1024;
const gate=(id,name,orbitPos_m)=>({id,name,orbitPos_m,arrival_m:150_000});
const add=(a,b)=>a.map((x,i)=>x+b[i]);
export function roamingDeparture(universe,record){
  return gate(record.id+'/out','流浪行星追踪跃迁航点',
    add(surveySite(universe).orbitPos_m,[-224_000_000,-146_000_000,158_000_000]));
}
export function roamingRegion(universe,record,sector){
  if(!Array.isArray(sector)||sector.length!==3||sector.some(s=>typeof s!=='string'||!/^(?:0|-?[1-9][0-9]{0,3})$/.test(s)))
    throw new RangeError('Unsupported roaming chart grid');
  const id=record.id+'/grid/'+sector.join('/'),departure=roamingDeparture(universe,record);
  return {id,sector:sector.slice(),name:'流浪行星观测区 '+sector.join('·'),departure,
    arrival:[0,108_000_000,0],returnGate:gate(id+'/home','返回太阳系航点',[24_000_000,123_000_000,-9_000_000]),
    homeArrival:add(departure.orbitPos_m,[1_700_000,1_000_000,0]),star:[0,0,0],
    previewKind:'roaming',derivedGalaxy:true,physicsDemo:true,chartSpan_m:455_000_000};
}

export function compileRoamingFlight(local) {
  const data=local?.roamingTrack;
  if(!data?.segments?.length||local.previewKind!=='roaming')throw new RangeError('Invalid roaming flight ephemeris');
  const registry=createRoamingRegistry(data.config),body=local.planet.id;
  for(const segment of data.segments) registry.append(body,segment);
  const start=data.segments[0].from_s,duration_s=data.segments.at(-1).until_s-start;
  const axes=([x,y,z])=>[x/SCALE,z/SCALE,y/SCALE];
  return {duration_s,sample(id,t) {
    if(!Number.isFinite(t)||t<0||t>duration_s||id!==body)throw new RangeError('Roaming outside projected interval');
    const state=registry.sample(id,t===duration_s?data.segments.at(-1).until_s:start+t);
    const offset=state.offset_m.map((x,i)=>x+(Number(state.sector[i])-Number(local.sector[i])-.5)*data.config.sectorSize_m);
    return {position:axes(offset),velocity:axes(state.velocity_m_s)};
  }};
}
