// Deterministic, checked-in local preview. No integration in the game loop.
import { writeFileSync } from 'node:fs';
import { NEWTON_G_SI } from '../src/shared/orbits/kepler.js';
import { integrateNBody, compileNBodyTrack } from '../src/shared/orbits/nbody.js';
import { sevenRing, settings, difference } from './nbody-fixtures.mjs';

const {bodies,omega}=sevenRing();
const intervals=192, end=Math.PI/omega;
const wave=integrateNBody(bodies,settings(end,{intervals}));
const fine=integrateNBody(bodies,settings(end,{
  intervals:intervals*4,maxStep:.04,relativeTolerance:1e-13,positionTolerance:1e-14,velocityTolerance:1e-14,
}));
const read=compileNBodyTrack(wave);
const length_m=149_597_870_700, unitMass_kg=1.99e30;
const time_s=Math.sqrt(length_m**3/(NEWTON_G_SI*unitMass_kg));
const sceneScale=1024;
let maxPositionScene_m=0,maxVelocityScene_m_s=0,maxIdealScene_m=0;
for (const {time,state} of fine.output) for(let i=0;i<bodies.length;i++) {
  const {position,velocity}=read.sample(bodies[i].id,time);
  maxPositionScene_m=Math.max(maxPositionScene_m,difference(position,state.slice(6*i,6*i+3))*length_m/sceneScale);
  maxVelocityScene_m_s=Math.max(maxVelocityScene_m_s,difference(velocity,state.slice(6*i+3,6*i+6))*length_m/time_s/sceneScale);
  const a=time*omega+2*Math.PI*i/bodies.length;
  maxIdealScene_m=Math.max(maxIdealScene_m,difference(position,[2*Math.cos(a),2*Math.sin(a),0])*length_m/sceneScale);
}
if (Math.max(maxPositionScene_m,maxIdealScene_m)>0.1 || maxVelocityScene_m_s>1e-5) {
  throw new Error('Seven-body scene ephemeris outside navigation error budget');
}
const certificate={maxPositionScene_m,maxVelocityScene_m_s,maxIdealScene_m,referenceFrames:fine.output.length};
const file={version:1,length_m,unitMass_kg,time_s,sceneScale,certificate,orbit:wave};
const target=new URL('../src/main/sevenTrack-v1.json',import.meta.url);
writeFileSync(target,JSON.stringify(file)+'\n');
console.log(JSON.stringify({...certificate, durationDays:end*time_s/86400, bodyCount:wave.ids.length,
  diskBytes:Buffer.byteLength(JSON.stringify(file)+'\n') },null,2));
