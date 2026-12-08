import { NEWTON_G_SI } from './kepler.js';

export const NBODY_MODEL = 'newton-nbody-rk54-v1';
const C = [0, 1/5, 3/10, 4/5, 8/9, 1, 1];
const A = [
  [], [1/5], [3/40, 9/40], [44/45, -56/15, 32/9],
  [19372/6561, -25360/2187, 64448/6561, -212/729],
  [9017/3168, -355/33, 46732/5247, 49/176, -5103/18656],
  [35/384, 0, 500/1113, 125/192, -2187/6784, 11/84],
];
const B4 = [5179/57600, 0, 7571/16695, 393/640, -92097/339200, 187/2100, 1/40];
const DIFFERENCE = B4.map((coefficient, i) => (A[6][i] ?? 0)-coefficient);
const finiteIn = (x, lo, hi) => Number.isFinite(x) && x >= lo && x <= hi;
const vec3 = p => Array.isArray(p) && p.length === 3 && Array.from(p).every(Number.isFinite);
const errorWith = (code, text) => Object.assign(new Error(text), {code});
const isClose = err => err.code === 'CLOSE_APPROACH';

/** Bounded, non-softened pair forces. Caller supplies coherent units (SI by default).
 * Each state is [x,y,z,vx,vy,vz] per body in an inertial coordinate frame.
 */
export function integrateNBody(bodies, {
  start=0, end, intervals=128, maxStep, minStep, minSeparation,
  G=NEWTON_G_SI, relativeTolerance=1e-9, positionTolerance=1e-4, velocityTolerance=1e-7,
  maxEvaluations=240_000,
} = {}) {
  if (!Array.isArray(bodies) || bodies.length<3 || bodies.length>8 ||
      !Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(end-start) || start>=end ||
      !Number.isInteger(intervals) || intervals<1 || intervals>4096 ||
      !finiteIn(G, 1e-25, 1e5) || !finiteIn(maxStep, 1e-12, end-start) ||
      !finiteIn(minStep, 1e-15, maxStep) || !finiteIn(minSeparation, 1e-12, 1e20) ||
      !finiteIn(relativeTolerance, 1e-14, 1e-2) || !finiteIn(positionTolerance, 1e-16, 1e6) ||
      !finiteIn(velocityTolerance, 1e-16, 1e3) ||
      !Number.isInteger(maxEvaluations) || maxEvaluations<7 || maxEvaluations>2_000_000 ||
      !((end-start)/intervals > 8*Number.EPSILON*Math.max(Math.abs(start),Math.abs(end)))) {
    throw new RangeError('Out-of-budget N-body job');
  }
  const ids = new Set();
  const masses = [], gm = [];
  let y = new Float64Array(bodies.length*6);
  for (const [i,body] of bodies.entries()) {
    if (typeof body?.id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,239}$/.test(body.id) ||
        ids.has(body.id) || !finiteIn(body.mass, 1e-30, 1e45) ||
        !vec3(body.position) || !vec3(body.velocity) ||
        [...body.position,...body.velocity].some(n=>Math.abs(n)>1e22)) throw new RangeError('Invalid N-body initial state');
    y.set(body.position, i*6);
    y.set(body.velocity, i*6+3);
    ids.add(body.id); masses.push(body.mass); gm.push(body.mass*G);
  }
  let evaluations = 0, rejectedSteps = 0, acceptedSteps = 0;
  let minStageSeparation = Infinity;
  const sizes = y.length, ks = C.map(()=>new Float64Array(sizes));
  let trial = new Float64Array(sizes);
  const stateBuffer = new Float64Array(sizes);

  function slope(s, out) {
    if (++evaluations>maxEvaluations) throw errorWith('BUDGET','N-body force evaluation budget exhausted');
    for (let i=0; i<sizes; i+=6) {
      for (let k=0; k<3; k++) { out[i+k]=s[i+k+3]; out[i+k+3]=0; }
    }
    let stepLimit=Infinity;
    let minThisStage=Infinity;
    for (let i=0; i<sizes; i+=6) for (let j=i+6; j<sizes; j+=6) {
      const dx=s[j]-s[i], dy=s[j+1]-s[i+1], dz=s[j+2]-s[i+2];
      const r=Math.hypot(dx,dy,dz);
      if (!Number.isFinite(r)) throw errorWith('NONFINITE','N-body state exceeded numeric range');
      if (r<=minSeparation) throw errorWith('CLOSE_APPROACH','N-body trajectory reaches minimum supported separation');
      const relativeSpeed=Math.hypot(s[j+3]-s[i+3], s[j+4]-s[i+4], s[j+5]-s[i+5]);
      const gij=gm[i/6]+gm[j/6];
      const freeFallScale=r*Math.sqrt(r/gij);
      stepLimit=Math.min(stepLimit,0.15*freeFallScale,0.15*r/Math.max(relativeSpeed,1e-30));
      minThisStage=Math.min(minThisStage,r);
      const a=gm[j/6]/(r*r*r), b=gm[i/6]/(r*r*r);
      out[i+3]+=a*dx; out[i+4]+=a*dy; out[i+5]+=a*dz;
      out[j+3]-=b*dx; out[j+4]-=b*dy; out[j+5]-=b*dz;
    }
    return {stepLimit,minThisStage};
  }
  const initial=slope(y,ks[0]);
  let t=start,h=Math.min(maxStep,initial.stepLimit),currentLimit=initial.stepLimit;
  minStageSeparation=initial.minThisStage;
  const output=[{time:start,state:Array.from(y)}];
  for (let row=1; row<=intervals; row++) {
    const goal=row===intervals ? end : start+(end-start)*row/intervals;
    while (t<goal) {
      const remaining=goal-t;
      const step=Math.min(remaining,maxStep,currentLimit,h);
      if (!(step>0) || t+step===t || (step<minStep && step!==remaining)) {
        throw errorWith('MIN_STEP','N-body job cannot resolve this encounter within its time resolution');
      }
      let fail=false, stageMin=Infinity, newLimit=Infinity;
      try {
        for (let c=1;c<C.length;c++) {
          const result=c===6 ? trial : stateBuffer;
          for (let j=0;j<sizes;j++) {
            let v=0;
            for (let k=0;k<c;k++) v+=A[c][k]*ks[k][j];
            result[j]=y[j]+step*v;
          }
          const checked=slope(result,ks[c]);
          stageMin=Math.min(stageMin,checked.minThisStage);
          newLimit=Math.min(newLimit,checked.stepLimit);
        }
      } catch (error) {
        if (!isClose(error)) throw error;
        fail=true;
      }
      let ratio=fail ? Infinity : 0;
      if (!fail) for (let j=0;j<sizes;j++) {
        let diff=0;
        for (let k=0;k<C.length;k++) diff+=DIFFERENCE[k]*ks[k][j];
        const atol=j%6<3 ? positionTolerance : velocityTolerance;
        const relScale=Math.max(Math.abs(y[j]),Math.abs(trial[j]));
        const q=Math.abs(step*diff)/(atol+relativeTolerance*relScale);
        if (!Number.isFinite(q)) throw errorWith('NONFINITE','N-body numerical error is not finite');
        ratio=Math.max(ratio,q);
      }
      if (ratio<=1 && step<=2*newLimit) {
        [y,trial]=[trial,y];
        ks[0].set(ks[6]);
        currentLimit=newLimit;
        t=step===remaining ? goal : t+step;
        acceptedSteps++;
        minStageSeparation=Math.min(minStageSeparation,stageMin);
        h=step*Math.min(4,Math.max(0.2,0.9*ratio**-0.2));
      } else {
        rejectedSteps++;
        h=step*Math.min(0.55,Math.max(0.1,0.8*ratio**-0.2));
        if (h<minStep) {
          if (fail) throw errorWith('CLOSE_APPROACH','N-body trajectory reaches minimum supported separation');
          throw errorWith('MIN_STEP','N-body job exhausted step resolution');
        }
      }
    }
    output.push({time:goal,state:Array.from(y)});
  }
  return { model:NBODY_MODEL, ids:[...ids], masses, G, output,
    stats:{evaluations,acceptedSteps,rejectedSteps,minStageSeparation} };
}

export function nBodyInvariants(masses, y, G) {
  const momentum=[0,0,0], angular=[0,0,0], center=[0,0,0];
  let energy=0,totalMass=0;
  for(let i=0;i<masses.length;i++) {
    const o=i*6, m=masses[i];
    const [x,y0,z,u,v,w]=y.slice(o,o+6);
    totalMass+=m;
    energy+=0.5*m*(u*u+v*v+w*w);
    center[0]+=m*x; center[1]+=m*y0; center[2]+=m*z;
    momentum[0]+=m*u; momentum[1]+=m*v; momentum[2]+=m*w;
    angular[0]+=m*(y0*w-z*v); angular[1]+=m*(z*u-x*w); angular[2]+=m*(x*v-y0*u);
    for(let j=i+1;j<masses.length;j++) {
      const p=j*6, r=Math.hypot(y[p]-x,y[p+1]-y0,y[p+2]-z);
      energy-=G*m*masses[j]/r;
    }
  }
  return {energy,momentum,angular,center:center.map(v=>v/totalMass)};
}

/** Finite-interval read path only: no integration, regeneration, or extrapolation.
 * Navigation callers must certify spacing against a higher-resolution reference
 * before shipping a track. Integrator tolerance alone does not bound interpolation.
 */
export function compileNBodyTrack(record) {
  const {model, ids, output} = record ?? {};
  if (model!==NBODY_MODEL || !Array.isArray(ids) || ids.length<3 || ids.length>8 ||
      new Set(ids).size!==ids.length || ids.some(x=>typeof x!=='string' || !x || x.length>240) ||
      !Array.isArray(output) || output.length<2 || output.length>4097) {
    throw new RangeError('Invalid N-body ephemeris');
  }
  const width=ids.length*6;
  let previousTime=-Infinity;
  const frames=Array.from(output,(frame,i)=>{
    const {time,state}=frame ?? {};
    if (!Number.isFinite(time) || (i>0 && (!(time>previousTime) || !Number.isFinite(time-previousTime))) ||
        !Array.isArray(state) || state.length!==width || Array.from(state).some(x=>!Number.isFinite(x))) {
      throw new RangeError('Invalid N-body ephemeris frame');
    }
    previousTime=time;
    return {time,state:Float64Array.from(state)};
  });
  const start=frames[0].time,end=frames.at(-1).time;
  const offsets=new Map(ids.map((id,i)=>[id,i*6]));
  function sample(id,time) {
    const offset=offsets.get(id);
    if (offset===undefined) throw new RangeError('Unknown N-body identity');
    if (!Number.isFinite(time) || time<start || time>end) throw new RangeError('Outside certified ephemeris interval');
    let low=0,high=frames.length-1;
    while (high-low>1) {
      const mid=(low+high)>>1;
      if (time>=frames[mid].time) low=mid;
      else high=mid;
    }
    const a=frames[low],b=frames[high],dt=b.time-a.time,s=(time-a.time)/dt;
    if (s===0||s===1) {
      const f=(s===0?a:b).state;
      return {position:Array.from(f.slice(offset,offset+3)),velocity:Array.from(f.slice(offset+3,offset+6))};
    }
    const k=(3-2*s)*s*s, s0=s*(1-s)*(1-s), s1=s*s*(s-1);
    const kd=6*s*(1-s)/dt, d0=(1-s)*(1-3*s), d1=s*(3*s-2);
    const position=[], velocity=[];
    for (let i=offset;i<offset+3;i++) {
      const diff=b.state[i]-a.state[i],v=a.state[i+3],w=b.state[i+3];
      position.push(a.state[i]+k*diff+dt*(s0*v+s1*w));
      velocity.push(kd*diff+d0*v+d1*w);
    }
    return {position,velocity};
  }
  return Object.freeze({start,end,sample});
}
