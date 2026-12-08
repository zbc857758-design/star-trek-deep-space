import { writeFileSync } from 'node:fs';
import { compileNBodyTrack, integrateNBody, NBODY_MODEL } from '../src/shared/orbits/nbody.js';
import { escapeFixture, ESCAPE_SI_SCALE, ESCAPE_END, escapeState } from './chaos-escape-fixture.mjs';

const limit={position_m:80,velocity_m_s:.9};
const sceneScale=1024, length_m=ESCAPE_SI_SCALE.length_m,time_s=ESCAPE_SI_SCALE.time_s;
const p=length_m/sceneScale,v=p/time_s;
const fixture=escapeFixture();
function reference(finest=false){
  const stride=finest?2:4, frames=finest?3072:4096;
  const blocks=ESCAPE_END/stride;
  let state=fixture, output=[];
  for(let k=0;k<blocks;k++){
    const part=integrateNBody(state,{G:1,start:k*stride,end:(k+1)*stride,intervals:frames,maxStep:finest?.013:.025,
      minStep:1e-10,minSeparation:.001,maxEvaluations:100_000,relativeTolerance:finest?4e-14:1e-13,
      positionTolerance:finest?4e-15:1e-14,velocityTolerance:finest?4e-15:1e-14});
    output.push(...part.output.slice(k?1:0));
    const last=part.output.at(-1).state;
    state=fixture.map((f,i)=>({...f,position:last.slice(i*6,i*6+3),velocity:last.slice(i*6+3,i*6+6)}));
  }
  return output;
}
function interpolate(a,b,t,i){
  const d=b.time-a.time,x=(t-a.time)/d,y=x*x,z=x*y;
  const q0=a.state[i],q1=b.state[i],u0=a.state[i+3],u1=b.state[i+3];
  return [(2*z-3*y+1)*q0+(z-2*y+x)*d*u0+(-2*z+3*y)*q1+(z-y)*d*u1,
    (6*y-6*x)*(q0-q1)/d+(3*y-4*x+1)*u0+(3*y-2*x)*u1];
}
const full=reference(), selection=[full[0]];
function adaptive(i,j) {
  const a=full[i],b=full[j];
  let worst=.50,split=-1;
  for(let k=i+1;k<j;k++){
    const row=full[k];
    for(let body=0;body<3;body++){
      const predicted=[0,1,2].map(axis=>interpolate(a,b,row.time,body*6+axis));
      const base=body*6;
      const ep=Math.hypot(...predicted.map(([q],i)=>q-row.state[base+i]))*p/limit.position_m;
      const ev=Math.hypot(...predicted.map(([,u],i)=>u-row.state[base+3+i]))*v/limit.velocity_m_s;
      if(Math.max(ep,ev)>worst){worst=Math.max(ep,ev);split=k;}
    }
  }
  if(split>=0){adaptive(i,split);adaptive(split,j);}
  else selection.push(b);
}
adaptive(0,full.length-1);
const orbit={model:NBODY_MODEL,ids:fixture.map(x=>x.id),masses:fixture.map(x=>x.mass),G:1,output:selection};
const track=compileNBodyTrack(orbit),independent=reference(true);
const cert={maxPositionScene_m:0,maxVelocityScene_m_s:0,referenceFrames:independent.length,minPairScene_m:Infinity,
  maxCenterScene_m:0,positionLimit_m:limit.position_m,velocityLimit_m_s:limit.velocity_m_s};
for(const {time,state} of independent) {
  const positions=[];
  for(let i=0;i<3;i++){
    const a=track.sample(orbit.ids[i],time),k=i*6;
    positions.push(a.position);
    cert.maxCenterScene_m=Math.max(cert.maxCenterScene_m,Math.hypot(...a.position)*p);
    cert.maxPositionScene_m=Math.max(cert.maxPositionScene_m,Math.hypot(...a.position.map((x,j)=>x-state[k+j]))*p);
    cert.maxVelocityScene_m_s=Math.max(cert.maxVelocityScene_m_s,Math.hypot(...a.velocity.map((x,j)=>x-state[k+3+j]))*v);
  }
  for(let i=0;i<3;i++)for(let j=i+1;j<3;j++)cert.minPairScene_m=Math.min(cert.minPairScene_m,
    Math.hypot(...positions[i].map((x,k)=>x-positions[j][k]))*p);
}
const start=escapeState(orbit,independent[0]),end=escapeState(orbit,independent.at(-1));
if(cert.maxPositionScene_m>limit.position_m||cert.maxVelocityScene_m_s>limit.velocity_m_s||
   !(start.escapeEnergy<0&&end.escapeEnergy>0&&end.outwardSpeed>0)||cert.minPairScene_m<3_000_000) {
  throw Error('Chaos ephemeris exceeds navigation envelope: '+JSON.stringify(cert));
}
cert.escapingBody='c';
cert.escapeDistance_AU=end.distance*length_m/149597870700;
const result={version:1,sceneScale,length_m,time_s,certificate:cert,orbit};
const out=JSON.stringify(result)+'\n';
if(process.argv.includes('--stdout'))process.stdout.write(out);
else {writeFileSync(new URL('../src/main/chaosTrack-v1.json',import.meta.url),out);console.log(JSON.stringify({...cert,frames:selection.length,bytes:Buffer.byteLength(out)}));}
