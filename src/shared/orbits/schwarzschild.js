import { NEWTON_G_SI } from './kepler.js';

export const SCHWARZSCHILD_MODEL='schwarzschild-bound-si-v1';
export const LIGHT_SPEED_m_s=299_792_458;
const TAU=2*Math.PI, TABLE=1024;
const X=[-0.8611363115940526,-0.3399810435848563,0.3399810435848563,0.8611363115940526];
const W=[0.34785484513745385,0.6521451548625461,0.6521451548625461,0.34785484513745385];
const safeSeconds=x=>Number.isFinite(x)&&Math.abs(x)<=Number.MAX_SAFE_INTEGER;
const bounded=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;

// Schwarzschild coordinate time as seen by a far-away observer, with
// dimensionless areal radii r/(GM/c²). Not a Newtonian force correction.
// See https://doi.org/10.1103/PhysRevD.91.124014 for the Darwin parameterization.
export function compileSchwarzschildOrbit(input) {
  const {model, mass_kg, p, eccentricity:e, epoch_s, periapsisLongitude_rad=0}=input ?? {};
  if(model!==SCHWARZSCHILD_MODEL)throw new TypeError('Unsupported relativistic model');
  if(!bounded(mass_kg,1e23,1e43)||!bounded(e,0,0.95)||!bounded(p,6+2*e+0.01,1e6)||
      !safeSeconds(epoch_s)||!bounded(periapsisLongitude_rad,-TAU,TAU)) {
    throw new RangeError('Only bound stable Schwarzschild test-particle orbits are supported');
  }
  const rUnit=NEWTON_G_SI*mass_kg/LIGHT_SPEED_m_s**2;
  const tUnit=rUnit/LIGHT_SPEED_m_s;
  const q=(p-2)**2-4*e*e;
  const specificEnergy=Math.sqrt(q/(p*(p-3-e*e)));
  const specificAngularMomentum_rgc=p/Math.sqrt(p-3-e*e);
  const root=Math.sqrt(q);
  const dq=(chi)=>{
    const x=e*Math.cos(chi), radial=p-6-2*x, reference=1+x;
    const r=p/reference, dPhi=Math.sqrt(p/radial);
    const dt=r*r*root/((p-2-2*x)*Math.sqrt(radial));
    return {r,dt,dPhi};
  };
  function integrate(a,b) {
    let t=0, phi=0;
    const h=(b-a)/2, center=a+h;
    for(let i=0;i<4;i++) {
      const d=dq(center+h*X[i]);
      t+=W[i]*d.dt; phi+=W[i]*d.dPhi;
    }
    return {t:t*h,phi:phi*h};
  }
  const grid=TAU/TABLE,time=new Float64Array(TABLE+1),longitude=new Float64Array(TABLE+1);
  for(let i=1;i<=TABLE;i++) {
    const s=integrate((i-1)*grid,i*grid);
    time[i]=time[i-1]+s.t;
    longitude[i]=longitude[i-1]+s.phi;
  }
  const period_s=time[TABLE]*tUnit, azimuth_rad=longitude[TABLE], excess=azimuth_rad-TAU;
  const angularSpeed_circular_rad_s=1/(p**1.5*tUnit);
  function sample(t_s) {
    if(!safeSeconds(t_s))throw new RangeError('Invalid coordinate time');
    const since=t_s-epoch_s;
    if (Math.abs(since)>period_s*1e9) throw new RangeError('Time exceeds relativistic phase precision budget');
    if(e===0) {
      const phi=(((since % (TAU/angularSpeed_circular_rad_s))*angularSpeed_circular_rad_s)+periapsisLongitude_rad)%TAU;
      return asState(p,phi,0,angularSpeed_circular_rad_s*tUnit,0);
    }
    const loops=Math.floor(since/period_s);
    const remainder=since%period_s;
    const phaseTime=(remainder<0 ? remainder+period_s : remainder)/tUnit;
    let lo=0,hi=TABLE;
    while(hi-lo>1) {
      const mid=(lo+hi)>>1;
      if(time[mid]<=phaseTime)lo=mid;
      else hi=mid;
    }
    const x0=lo*grid;
    let x=x0+(phaseTime-time[lo])*grid/(time[hi]-time[lo]);
    for(let i=0;i<4;i++) {
      const error=integrate(x0,x).t+time[lo]-phaseTime;
      x=Math.max(x0,Math.min(x0+grid,x-error/dq(x).dt));
    }
    const d=dq(x), local=longitude[lo]+integrate(x0,x).phi;
    const phi=((loops*excess)%TAU+local+periapsisLongitude_rad)%TAU;
    const dr=p*e*Math.sin(x)/(1+e*Math.cos(x))**2;
    return asState(d.r,phi,dr/d.dt,d.dPhi/d.dt,x);
  }
  function asState(r,phi,drdt,dphidt,anomaly_rad) {
    const cx=Math.cos(phi),sy=Math.sin(phi);
    const speed=LIGHT_SPEED_m_s;
    return {radius_m:r*rUnit,longitude_rad:phi,anomaly_rad,
      position_m:[r*rUnit*cx,r*rUnit*sy,0],
      coordinateVelocity_m_s:[speed*(drdt*cx-r*dphidt*sy),speed*(drdt*sy+r*dphidt*cx),0]};
  }
  return Object.freeze({model, mass_kg, rUnit_m:rUnit, horizon_m:2*rUnit, circularISCO_m:6*rUnit,
    periapsis_m:rUnit*p/(1+e), apoapsis_m:rUnit*p/(1-e), radialPeriod_s:e===0 ? null : period_s,
    azimuthPerRadialPeriod_rad:e===0 ? null : azimuth_rad, periapsisAdvance_rad:e===0 ? null : excess,
    specificEnergy,specificAngularMomentum_rgc, sample});
}
