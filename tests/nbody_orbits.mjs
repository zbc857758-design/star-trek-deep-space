import test from 'node:test';
import assert from 'node:assert/strict';
import { integrateNBody, nBodyInvariants } from '../src/shared/orbits/nbody.js';
import { NEWTON_G_SI } from '../src/shared/orbits/kepler.js';
import { figureEight, burrau, sevenRing, settings, difference, burrauOutcome } from '../tools/nbody-fixtures.mjs';

const checkInvariants=(out,tolerance)=>{
  const begin=nBodyInvariants(out.masses,out.output[0].state,out.G);
  return Math.max(...out.output.map(({state})=>{
    const x=nBodyInvariants(out.masses,state,out.G);
    assert.ok(difference(x.momentum,begin.momentum)<tolerance);
    assert.ok(difference(x.angular,begin.angular)<tolerance);
    const drift=Math.abs(x.energy-begin.energy)/Math.abs(begin.energy);
    assert.ok(drift<tolerance);
    return drift;
  }));
};

test('published equal-mass 3-body figure-eight closes rather than three independent ellipses', t=>{
  const run=integrateNBody(figureEight(),settings(6.32591398));
  const closure=difference(run.output[0].state,run.output.at(-1).state);
  const energyDrift=checkInvariants(run,5e-9);
  assert.ok(closure<2e-7);
  t.diagnostic(JSON.stringify({closure,relativeEnergyDrift:energyDrift,evaluations:run.stats.evaluations}));
});

test('seven mutually gravitating bodies agree with independent rotating 7-gon solution', t=>{
  const {bodies,omega}=sevenRing();
  const run=integrateNBody(bodies,settings(Math.PI/omega));
  let err=0;
  for(const row of run.output) for(let i=0;i<7;i++) {
    const a=row.time*omega+2*Math.PI*i/7;
    err=Math.max(err,difference(row.state.slice(i*6,i*6+3),[2*Math.cos(a),2*Math.sin(a),0]));
  }
  assert.ok(err<1e-8);
  const energyDrift=checkInvariants(run,5e-9);
  // Change only body seven's mass; body one's immediate motion must change.
  const changed=structuredClone(bodies);
  changed[6].mass*=2;
  const out=integrateNBody(changed,settings(.12,{intervals:1}));
  const orig=integrateNBody(bodies,settings(.12,{intervals:1}));
  assert.ok(difference(out.output[1].state.slice(0,3),orig.output[1].state.slice(0,3))>0.0003);
  t.diagnostic(JSON.stringify({maxPositionError:err,relativeEnergyDrift:energyDrift,evaluations:run.stats.evaluations}));
});

test('same seven-body solution in SI, not dependent on normalized fixture units', ()=>{
  const {bodies,omega}=sevenRing();
  const length=149597870700, mass=1.99e30;
  const tau=Math.sqrt(length**3/(NEWTON_G_SI*mass)), speed=length/tau;
  const scaleIn=(b)=>({ ...b,mass:b.mass*mass, position:b.position.map(x=>x*length),velocity:b.velocity.map(x=>x*speed) });
  const out=integrateNBody(bodies.map(scaleIn),{
    end:Math.PI*tau/omega, intervals:128, G:NEWTON_G_SI,maxStep:.08*tau,minStep:1e-11*tau,
    minSeparation:2e-7*length, relativeTolerance:1e-11,
    positionTolerance:1e-12*length,velocityTolerance:1e-12*speed,
  });
  assert.ok(difference(out.output.at(-1).state.slice(0,3).map(x=>x/length),[-2,0,0])<1e-8);
});

test('Burrau three-body trajectory: near-encounter sensitivity beats step-refinement error', t=>{
  const b=burrau(), perturb=burrau();
  perturb[0].velocity[0]=1e-6;
  perturb[1].velocity[0]=-0.75e-6; // no change in total momentum
  const opts=(eps,h)=>settings(40,{intervals:80,maxStep:h,relativeTolerance:eps,positionTolerance:eps/10,velocityTolerance:eps/10});
  const a=integrateNBody(b,opts(1e-12,.08));
  const fine=integrateNBody(b,opts(1e-13,.04));
  const shifted=integrateNBody(perturb,opts(1e-13,.04));
  const p=r=>r.output.at(-1).state.slice(0,3);
  const numerical=difference(p(a),p(fine)), physical=difference(p(fine),p(shifted));
  const referenceError=difference(p(fine),[1.62200610,2.85831466,0]);
  assert.ok(referenceError<1e-5); // independently computed SciPy DOP853 checkpoint
  assert.ok(physical>0.00005 && physical>20*numerical);
  assert.ok(fine.stats.minStageSeparation<0.001);
  t.diagnostic(JSON.stringify({numerical,physical,ratio:physical/numerical,referenceError}));
});

test('Burrau finite interval resolves a bound pair and outward light body at two tolerances', t=>{
  const out=[1e-12,1e-13].map(eps=>integrateNBody(burrau(),settings(80,{
    intervals:400,relativeTolerance:eps,positionTolerance:eps/10,velocityTolerance:eps/10})));
  const observed=out.map(r=>burrauOutcome(r.output.at(-1).state));
  for (const p of observed) {
    assert.ok(p.escapeEnergy>0.1 && p.outwardSpeed>1 && p.distance>40);
    assert.ok(p.separationBinary<2 && p.binaryEnergy<-1);
  }
  t.diagnostic(JSON.stringify(observed));
});

test('refuses singular starts, unresolved encounters, replay-budget overruns and duplicate identities', ()=>{
  const b=burrau();
  assert.throws(()=>integrateNBody(b,settings(10,{minSeparation:4})),{code:'CLOSE_APPROACH'});
  assert.throws(()=>integrateNBody(b,settings(10,{maxEvaluations:7})),{code:'BUDGET'});
  assert.throws(()=>integrateNBody(b,settings(10,{intervals:5000})),/budget/);
  assert.throws(()=>integrateNBody([b[0],b[0],b[2]],settings(10)),/initial state/);
  const close=burrau();
  close[0].position=[0,0.3,0];
  assert.throws(()=>integrateNBody(close,settings(.2,{minSeparation:.1})),{code:'CLOSE_APPROACH'});
});

test('persisted finite ephemerides sample position and velocity without solving and reject past endpoint', async ()=>{
  const { compileNBodyTrack }=await import('../src/shared/orbits/nbody.js');
  const {bodies,omega}=sevenRing(), end=Math.PI/omega;
  const result=integrateNBody(bodies,settings(end,{intervals:192}));
  const restored=JSON.parse(JSON.stringify(result));
  const first=compileNBodyTrack(result),second=compileNBodyTrack(restored);
  for(let i=0;i<192;i++) {
    const time=end*(i+0.37)/192, angle=omega*time;
    const p=first.sample('s0',time);
    assert.deepEqual(p,second.sample('s0',time));
    assert.ok(difference(p.position,[2*Math.cos(angle),2*Math.sin(angle),0])<1e-8);
    assert.ok(difference(p.velocity,[-2*omega*Math.sin(angle),2*omega*Math.cos(angle),0])<1e-7);
  }
  assert.deepEqual(first.sample('s0',end).position,result.output.at(-1).state.slice(0,3));
  assert.throws(()=>first.sample('s0',end+1),/ephemeris interval/);
  assert.throws(()=>first.sample('absent',end),/identity/);
  restored.output[1].time=restored.output[0].time;
  assert.throws(()=>compileNBodyTrack(restored),/ephemeris frame/);
});

test('unequal-mass Lagrange triangle: both circular and elliptic variants', t=>{
  const masses=[1,0.20,0.05], mu=masses.reduce((a,b)=>a+b), a=2;
  const raw=[[0,0,0],[1,0,0],[0.5,Math.sqrt(3)/2,0]];
  const center=raw[0].map((_,k)=>raw.reduce((n,v,i)=>n+v[k]*masses[i],0)/mu);
  const period=2*Math.PI*Math.sqrt(a**3/mu), metric=[];
  for(const ecc of [0,0.35]){
    const peri=a*(1-ecc), speed=Math.sqrt(mu*(1+ecc)/(a*(1-ecc)));
    const initial=raw.map((v,i)=>{
      const q=v.map((x,k)=>x-center[k]);
      return {id:'T'+i,mass:masses[i],position:q.map(x=>peri*x),velocity:[-speed*q[1],speed*q[0],0]};
    });
    const sol=integrateNBody(initial,settings(period,{intervals:128}));
    const sidelen=(row,i,j)=>difference(row.state.slice(6*i,6*i+3),row.state.slice(6*j,6*j+3));
    let worstShape=0;
    for(const row of sol.output) {
      worstShape=Math.max(worstShape,Math.abs(sidelen(row,0,1)-sidelen(row,0,2)),
        Math.abs(sidelen(row,0,1)-sidelen(row,1,2)));
    }
    const apoSide=sidelen(sol.output[64],0,1);
    assert.ok(Math.abs(apoSide-a*(1+ecc))<1e-8);
    assert.ok(worstShape<1e-9);
    assert.ok(difference(sol.output.at(-1).state,sol.output[0].state)<1e-8);
    metric.push({ecc,periSide:peri,apoSide,worstShape});
  }
  t.diagnostic(JSON.stringify(metric));
});
