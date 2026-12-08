import fs from 'node:fs';
import { createRoamingRegistry } from '../shared/orbits/roamingRegistry.js';
import { roamingRegion } from '../shared/galaxy/roamingFlight.js';
import { NEWTON_G_SI } from '../shared/orbits/kepler.js';
import { validNamespace } from '../shared/exploration/generator.js';

const TRACK='wandering-planet-v1', YEAR_s=365.25*86400;
const clock=v=>Number.isSafeInteger(v)&&v>=0;
let source;
function sourceTrack(){
  if(!source)source=JSON.parse(fs.readFileSync(new URL('./roamingPlanet-v1.json',import.meta.url),'utf8'));
  return source;
}

export function roamingRecord(universe,epoch_s){
  if(!validNamespace(universe?.namespace)||!clock(epoch_s))throw new RangeError('Invalid roaming epoch');
  return {version:1,track:TRACK,id:'galaxy/'+universe.namespace+'/roaming/1',epoch_s};
}
export function validRoamingRecord(universe,record){
  try{
    const expected=roamingRecord(universe,record?.epoch_s);
    return Object.keys(expected).length===Object.keys(record).length&&Object.keys(expected).every(k=>record[k]===expected[k]);
  }catch{return false;}
}

/** The exploration session holds only this sparse projection. No timers run
 * with the game closed or when the user is not looking up the planet. */
export function createRoamingWorld({load=sourceTrack}={}){
  let activeId=null,registry=null,validUntil=0,activeTrack=null;
  const prepare=id=>{
    if(id===activeId&&registry)return;
    const data=load();
    if(data.version!==1||!data.segments?.length||data.segments[0].from_s!==0)throw Error('Unknown roaming ephemeris');
    const fresh=createRoamingRegistry(data.config);
    for(const segment of data.segments)fresh.append(id,segment);
    validUntil=data.segments.at(-1).until_s;
    registry=fresh;activeId=id;activeTrack=data;
  };
  function locate(record,now_s){
    if(!clock(now_s)||!clock(record?.epoch_s)||record.track!==TRACK)throw new RangeError('Invalid roaming query');
    prepare(record.id);
    const elapsed=Math.max(0,now_s-record.epoch_s);
    const result=registry.sample(record.id,elapsed);
    if(!result) {
      return {id:record.id,status:'needs-ephemeris',elapsed_s:elapsed,
        lastConfirmed:registry.sample(record.id,validUntil),position:null};
    }
    const bucket=registry.querySector(result.sector,elapsed);
    if(bucket.objects.length!==1||bucket.objects[0].id!==record.id)throw Error('Roaming ownership mismatch');
    return {id:record.id,status:'tracked',elapsed_s:elapsed,years:elapsed/YEAR_s,
      position:result,candidatesChecked:bucket.candidatesChecked};
  }
  function flight(universe,record,sector,now_s) {
    const reading=locate(record,now_s);
    const elapsed=Math.min(reading.elapsed_s,validUntil);
    const from=Math.max(0,elapsed-120),until=Math.min(validUntil,elapsed+75*86400);
    const segments=activeTrack.segments.filter(x=>x.until_s>=from&&x.from_s<=until);
    const lane=roamingRegion(universe,record,sector);
    const radius_m=activeTrack.radius_m/1024;
    const planet={id:record.id,trackKey:record.id,name:'流浪行星',kind:'ice',
      radius_m,gravity_surface:NEWTON_G_SI*activeTrack.mass_kg/(1024**3*radius_m**2),
      color:0x7392ad,orbitPos_m:[0,0,0],arrival_m:260_000};
    return {...lane,planets:[planet],planet,epoch_s:record.epoch_s+segments[0].from_s,
      roamingTrack:{config:activeTrack.config,segments}};
  }
  return {locate,flight};
}
