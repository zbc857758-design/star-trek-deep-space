// Reproducible normalized three-body scattering fixture. Newtonian, no prescribed tracks.
import { compileNBodyTrack, integrateNBody, nBodyInvariants } from '../src/shared/orbits/nbody.js';
import { NEWTON_G_SI } from '../src/shared/orbits/kepler.js';

export const ESCAPING_ID = 'c';
export const ESCAPE_END = 60;
const YEAR = 365.25 * 86400;
const mass_kg = 1.98847e30;
const time_s = 7 * YEAR / ESCAPE_END;
const length_m = Math.cbrt(NEWTON_G_SI * mass_kg * time_s ** 2);
export const ESCAPE_SI_SCALE = Object.freeze({mass_kg, time_s, length_m, speed_m_s:length_m/time_s});

const SEED = [
  [1, [-1.019441228080541, .08425642680376769, 0], [.24938032366335394, -.6390454992651939, 0]],
  [1.2, [1.0614219781942666, .11268100067973137, 0], [-.7057429309934378, .02549690455198288, 0]],
  [.85, [-.22272221033927053, 1.3335495879873633, 0], [.6816349778324367, .4391852930188179, 0]],
];
const norm = v => Math.hypot(...v);
const minus = (a,b) => a.map((x,i)=>x-b[i]);
const dot = (a,b) => a.reduce((s,x,i)=>s+x*b[i],0);

export function escapeFixture(delta=0) {
  const bodies=SEED.map(([mass,p,v],i)=>({id:'abc'[i],mass,position:p.slice(),velocity:v.slice()}));
  // Balanced pair perturbation preserves the system's total momentum.
  bodies[0].velocity[0]+=delta;
  bodies[1].velocity[0]-=delta/bodies[1].mass;
  const total=bodies.reduce((s,b)=>s+b.mass,0);
  for(const key of ['position','velocity']){
    const center=[0,1,2].map(k=>bodies.reduce((s,b)=>s+b.mass*b[key][k],0)/total);
    for(const b of bodies)b[key]=minus(b[key],center);
  }
  return bodies;
}

export function escapeState(result, row) {
  const [m0,m1,m2]=result.masses;
  const binaryMass=m0+m1;
  const y=row.state;
  const cm=(offset)=>[0,1,2].map(k=>(m0*y[offset+k]+m1*y[offset+6+k])/binaryMass);
  const r=minus(y.slice(12,15),cm(0)), v=minus(y.slice(15,18),cm(3));
  const binaryDistance=norm(minus(y.slice(0,3),y.slice(6,9)));
  const binarySpeed=norm(minus(y.slice(3,6),y.slice(9,12)));
  const distance=norm(r);
  return {time:row.time,distance,outwardSpeed:dot(r,v)/distance,escapeEnergy:dot(v,v)/2-(binaryMass+m2)/distance,
    binaryEnergy:binarySpeed**2/2-binaryMass/binaryDistance,binaryDistance};
}

export function verifyEscapeFixture() {
  const settings=(tol,maxStep,intervals)=>({start:0,end:ESCAPE_END,intervals,minSeparation:.001,
    G:1,maxStep,minStep:1e-10,relativeTolerance:tol,positionTolerance:tol/10,velocityTolerance:tol/10,
    maxEvaluations:360_000});
  const result=integrateNBody(escapeFixture(),settings(2e-12,.04,1024));
  const reference=integrateNBody(escapeFixture(),settings(1e-13,.02,4096));
  const changed=integrateNBody(escapeFixture(1e-7),settings(1e-13,.02,1024));
  const end=result.output.at(-1), exactEnd=reference.output.at(-1), changedEnd=changed.output.at(-1);
  const escPos=row=>row.state.slice(12,15);
  const nominal=nBodyInvariants(result.masses,result.output[0].state,1);
  const track=compileNBodyTrack(result);
  let maxEscapePositionError=0,maxEscapeVelocityError=0,maxEnergyDrift=0,maxMomentumDrift=0,maxAngularDrift=0;
  let tailPositionError=0,tailVelocityError=0;
  for (const [i,row] of reference.output.entries()){
    const p=track.sample(ESCAPING_ID,row.time);
    const posError=norm(minus(p.position,escPos(row))), velError=norm(minus(p.velocity,row.state.slice(15,18)));
    maxEscapePositionError=Math.max(maxEscapePositionError,posError);
    maxEscapeVelocityError=Math.max(maxEscapeVelocityError,velError);
    if(row.time>=40){
      tailPositionError=Math.max(tailPositionError,posError);
      tailVelocityError=Math.max(tailVelocityError,velError);
    }
    if(i%4!==0)continue;
    const conserved=nBodyInvariants(result.masses,result.output[i/4].state,1);
    maxEnergyDrift=Math.max(maxEnergyDrift,Math.abs(conserved.energy-nominal.energy)/Math.abs(nominal.energy));
    maxMomentumDrift=Math.max(maxMomentumDrift,norm(minus(conserved.momentum,nominal.momentum)));
    maxAngularDrift=Math.max(maxAngularDrift,norm(minus(conserved.angular,nominal.angular)));
  }
  const initial=escapeState(result,result.output[0]);
  const final=escapeState(result,end);
  // After separation is large compared to the binary, outward motion persists
  // on every verified sample to the end, not just at a single interpolated point.
  const outwardTail=reference.output.filter(row=>row.time>=40).map(row=>escapeState(reference,row));
  const tailMinEnergy=Math.min(...outwardTail.map(x=>x.escapeEnergy));
  const tailMinOutwardSpeed=Math.min(...outwardTail.map(x=>x.outwardSpeed));
  const tailMaxBinaryEnergy=Math.max(...outwardTail.map(x=>x.binaryEnergy));
  const isolatedTail=outwardTail.every(x=>x.distance>15*x.binaryDistance);
  return {result,track,changed:changedEnd.state,certificate:{initial,final,tailMinEnergy,tailMinOutwardSpeed,
    tailMaxBinaryEnergy,isolatedTail,maxEscapePositionError,maxEscapeVelocityError,tailPositionError,tailVelocityError,
    maxEnergyDrift,maxMomentumDrift,maxAngularDrift,
    endPositionDifference:norm(minus(escPos(end),escPos(exactEnd))),
    terminalPerturbation:norm(minus(escPos(changedEnd),escPos(exactEnd))),
    minSampledSeparation:Math.min(result.stats.minStageSeparation,reference.stats.minStageSeparation),
    positionAu:final.distance*length_m/149597870700, years:time_s*ESCAPE_END/YEAR,
    nodes:reference.output.length,
    // Independent SciPy 1.17 DOP853, rtol=1e-13, atol=1e-14; state from
    // vectorized Newtonian pair forces at t=60 (barycentric initial state).
    independentLightStateError:norm(minus(end.state.slice(12,18),
      [-2.104404094268798,-35.38286204169462,0,-.030597800445505006,-.6727847877862337,0]))}};
}
