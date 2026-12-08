import { writeFileSync } from 'node:fs';
import { NEWTON_G_SI } from '../src/shared/orbits/kepler.js';
import { integrateNBody, compileNBodyTrack } from '../src/shared/orbits/nbody.js';
import { settings, difference } from './nbody-fixtures.mjs';

function lagrangeTrack() {
  const masses=[1,0.02,0.001], mu=masses.reduce((x,y)=>x+y), sideAxis=1.5, eccentricity=.25;
  const points=[[0,0,0],[1,0,0],[.5,Math.sqrt(3)/2,0]];
  const center=points[0].map((_,i)=>points.reduce((m,p,k)=>m+p[i]*masses[k]/mu,0));
  const shape=points.map(p=>p.map((x,i)=>x-center[i]));
  const meanMotion=Math.sqrt(mu/sideAxis**3), end=2*Math.PI/meanMotion;
  const sidePeri=sideAxis*(1-eccentricity), sideApo=sideAxis*(1+eccentricity);
  const periSpeed=Math.sqrt(mu*(1+eccentricity)/sidePeri);
  const ids=['l0','l1','l2'];
  const bodies=shape.map(([x,y],i)=>({id:ids[i],mass:masses[i],position:[sidePeri*x,sidePeri*y,0],velocity:[-periSpeed*y,periSpeed*x,0]}));
  const intervals=768;
  const orbit=integrateNBody(bodies,settings(end,{intervals}));
  const fine=integrateNBody(bodies,settings(end,{intervals:intervals*4,maxStep:.04,
    relativeTolerance:1e-13,positionTolerance:1e-14,velocityTolerance:1e-14}));
  const read=compileNBodyTrack(orbit);
  const length_m=149_597_870_700, unitMass_kg=1.99e30, sceneScale=1024;
  const time_s=Math.sqrt(length_m**3/(NEWTON_G_SI*unitMass_kg));
  const lengthFactor=length_m/sceneScale, velocityFactor=lengthFactor/time_s;
  const certificate={maxPositionScene_m:0,maxVelocityScene_m_s:0,maxIdealScene_m:0,maxIdealVelocityScene_m_s:0,referenceFrames:fine.output.length,
    minSideScene_m:sidePeri*lengthFactor,maxSideScene_m:sideApo*lengthFactor};
  for (const {time,state} of fine.output) {
    // Independent exact central configuration: the complex scale-rotation
    // of the mass-centred unit triangle follows the two-body solution.
    const mean=time*meanMotion;
    let E=mean;
    for (let iter=0;iter<10;iter++) E-=(E-eccentricity*Math.sin(E)-mean)/(1-eccentricity*Math.cos(E));
    const eRate=meanMotion/(1-eccentricity*Math.cos(E));
    const x=sideAxis*(Math.cos(E)-eccentricity), y=sideAxis*Math.sqrt(1-eccentricity**2)*Math.sin(E);
    const vx=-sideAxis*Math.sin(E)*eRate,vy=sideAxis*Math.sqrt(1-eccentricity**2)*Math.cos(E)*eRate;
    for(let i=0;i<bodies.length;i++) {
      const {position,velocity}=read.sample(bodies[i].id,time), [qx,qy]=shape[i];
      certificate.maxPositionScene_m=Math.max(certificate.maxPositionScene_m,
        difference(position,state.slice(6*i,6*i+3))*lengthFactor);
      certificate.maxVelocityScene_m_s=Math.max(certificate.maxVelocityScene_m_s,
        difference(velocity,state.slice(6*i+3,6*i+6))*velocityFactor);
      certificate.maxIdealScene_m=Math.max(certificate.maxIdealScene_m,
        difference(position,[qx*x-qy*y,qx*y+qy*x,0])*lengthFactor);
      certificate.maxIdealVelocityScene_m_s=Math.max(certificate.maxIdealVelocityScene_m_s,
        difference(velocity,[qx*vx-qy*vy,qx*vy+qy*vx,0])*velocityFactor);
    }
  }
  if (Math.max(certificate.maxPositionScene_m,certificate.maxIdealScene_m)>0.10 ||
      Math.max(certificate.maxVelocityScene_m_s,certificate.maxIdealVelocityScene_m_s)>1e-5) {
    throw new Error('Lagrange scene ephemeris outside navigation error budget');
  }
  return {version:1,length_m,unitMass_kg,time_s,sceneScale,certificate,orbit};
}

const track=lagrangeTrack(), bytes=JSON.stringify(track)+'\n';
const target=new URL('../src/main/lagrangeTrack-v1.json',import.meta.url);
if(process.argv.includes('--stdout')) process.stdout.write(bytes);
else {
  writeFileSync(target,bytes);
  console.log(JSON.stringify({...track.certificate,durationDays:track.orbit.output.at(-1).time*track.time_s/86400,
    bodyCount:track.orbit.ids.length,diskBytes:Buffer.byteLength(bytes)},null,2));
}
