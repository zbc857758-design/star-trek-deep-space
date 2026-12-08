import {writeFileSync} from 'node:fs';
import {integrateNBody} from '../src/shared/orbits/nbody.js';
import {NEWTON_G_SI} from '../src/shared/orbits/kepler.js';
import {createRoamingRegistry} from '../src/shared/orbits/roamingRegistry.js';

const AU=149_597_870_700, YEAR=365.25*86400, MASS=1.98847e30;
const TIME=Math.sqrt(AU**3/(NEWTON_G_SI*MASS)), V=AU/TIME;
const END=30*YEAR/TIME, early=7*YEAR/TIME, m=5.9722e24/MASS;
const R=4, u=Math.sqrt(1/(8*R));
const initial=[
  {id:'south',mass:1,position:[0,-R,0],velocity:[u,0,0]},
  {id:'north',mass:1,position:[0,R,0],velocity:[-u,0,0]},
  {id:'wanderer',mass:m,position:[1.8,-6,0],velocity:[0,1.5,0]},
];
function solve(fine=false,bodies=initial){
  const tol=fine?4e-14:2e-12;
  let current=bodies, path=[];
  for(const [start,end,intervals] of [[0,early,fine?4096:2048],[early,END,fine?3072:1536]]){
    const r=integrateNBody(current,{G:1,start,end,intervals,minSeparation:.06,maxStep:fine?.024:.06,minStep:1e-9,
      relativeTolerance:tol,positionTolerance:tol/10,velocityTolerance:tol/10,maxEvaluations:300_000});
    path.push(...r.output.slice(start===0?0:1));
    const state=r.output.at(-1).state;
    current=current.map((b,i)=>({...b,position:state.slice(6*i,6*i+3),velocity:state.slice(6*i+3,6*i+6)}));
  }
  return path;
}
const frames=solve(), reference=solve(true);
const planet=(row,i=2)=>({position_m:row.state.slice(i*6,i*6+3).map(x=>x*AU+AU/2),
  velocity_m_s:row.state.slice(i*6+3,i*6+6).map(x=>x*V)});
const n=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
const proof={referenceSteps:reference.length,maxPosition_m:0,maxVelocity_m_s:0,northClosest_AU:Infinity,
  southClosest_AU:Infinity,maxBucketCandidates:0};
const opts={sectorSize_m:AU,bucket_s:8*86400,maxIndexKeysPerSegment:256,maxSegments:4096};
const make=(i,j)=>{
  const left=planet(frames[i]),right=planet(frames[j]);
  const anchor=left.position_m.map(x=>Math.floor(x/AU));
  // Use identical one-metre quantization for shared endpoints before local
  // rebasing; avoid subtracting large almost equal real-valued positions.
  for(const q of [left,right])q.position_m=q.position_m.map((x,k)=>Math.round(x)-anchor[k]*AU);
  return {from_s:frames[i].time*TIME,until_s:frames[j].time*TIME,sector:anchor.map(String),
    source:'mutual-gravity',positionError_m:45_000,velocityError_m_s:1,left,right};
};
const registry=createRoamingRegistry(opts), key='reference/wanderer';
let i=0;
while(i<frames.length-1){
  // Dense timeline around the paired encounters, sparse tail in open space.
  const j=Math.min(frames.length-1,i+(i<2048?2:8));
  registry.append(key,make(i,j));i=j;
}
const yr7=reference[4096];
for(const row of reference) {
  const time=row.time*TIME;
  const expected=planet(row), actual=registry.sample(key,time);
  if(!actual)throw Error('Missing verified path at '+time);
  const xyz=actual.offset_m.map((x,i)=>Number(actual.sector[i])*AU+x);
  proof.maxPosition_m=Math.max(proof.maxPosition_m,n(expected.position_m,xyz));
  proof.maxVelocity_m_s=Math.max(proof.maxVelocity_m_s,n(expected.velocity_m_s,actual.velocity_m_s));
  proof.southClosest_AU=Math.min(proof.southClosest_AU,n(expected.position_m,planet(row,0).position_m)/AU);
  proof.northClosest_AU=Math.min(proof.northClosest_AU,n(expected.position_m,planet(row,1).position_m)/AU);
  const sameCell=registry.querySector(actual.sector,time);
  if(sameCell.objects.length!==1)throw Error('Missing or duplicate object at boundary');
  proof.maxBucketCandidates=Math.max(proof.maxBucketCandidates,sameCell.candidatesChecked);
}
const withoutNeighbor=solve(true,[initial[0],{...initial[1],mass:1e-12},initial[2]]);
proof.sevenYearDeflection_AU=n(planet(yr7).position_m,planet(withoutNeighbor[4096]).position_m)/AU;
proof.northAfterSeven_AU=yr7.state[13];
proof.northAfterThirty_AU=reference.at(-1).state[13];
proof.segments=registry.snapshot().records[0].segments.length;
if(proof.maxPosition_m>45_000||proof.maxVelocity_m_s>1||proof.northClosest_AU>1||
  proof.northAfterSeven_AU<35||proof.northAfterThirty_AU<proof.northAfterSeven_AU||
  proof.sevenYearDeflection_AU<4||proof.maxBucketCandidates>32)
  throw Error('Track outside accuracy/force budget: '+JSON.stringify(proof));
const snapshot=registry.snapshot();
const data={version:1,mass_kg:5.9722e24,radius_m:6_371_000,proof,config:opts,
  segments:snapshot.records[0].segments};
const bytes=JSON.stringify(data)+'\n';
if(process.argv.includes('--stdout'))process.stdout.write(bytes);
else{
  writeFileSync(new URL('../src/main/roamingPlanet-v1.json',import.meta.url),bytes);
  console.log(JSON.stringify({...proof,bytes:Buffer.byteLength(bytes)}));
}
