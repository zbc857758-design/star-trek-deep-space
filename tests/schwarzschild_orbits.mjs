import test from 'node:test';
import assert from 'node:assert/strict';
import { compileSchwarzschildOrbit, SCHWARZSCHILD_MODEL, LIGHT_SPEED_m_s } from '../src/shared/orbits/schwarzschild.js';

const sample={model:SCHWARZSCHILD_MODEL,mass_kg:8e36,p:12,eccentricity:0.35,epoch_s:0};
const near=(a,b,eps)=>assert.ok(Math.abs(a-b)<eps,`${a} vs ${b}, tolerance ${eps}`);
const dist=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));

test('stable circular boundary is different from the horizon; reject separatrix and model mismatch',()=>{
  const circ=compileSchwarzschildOrbit({...sample,p:8,eccentricity:0});
  near(circ.horizon_m/circ.rUnit_m,2,1e-13);
  near(circ.circularISCO_m/circ.rUnit_m,6,1e-13);
  assert.equal(circ.radialPeriod_s,null);
  assert.equal(circ.periapsisAdvance_rad,null);
  const period=2*Math.PI*8**1.5*circ.rUnit_m/LIGHT_SPEED_m_s;
  assert.ok(dist(circ.sample(period/4).position_m.map(x=>x/circ.rUnit_m),[0,8,0])<1e-12);
  assert.throws(()=>compileSchwarzschildOrbit({...sample,p:6,eccentricity:0}),/stable/);
  assert.throws(()=>compileSchwarzschildOrbit({...sample,p:6.69}),/stable/);
  assert.throws(()=>compileSchwarzschildOrbit({...sample,model:'Kerr'}),/Unsupported/);
});

test('near apsidal precession advances rather than replaying an ellipse; matches weak-field limit',t=>{
  const rel=compileSchwarzschildOrbit(sample);
  assert.ok(rel.periapsisAdvance_rad>2.6 && rel.periapsisAdvance_rad<2.7);
  near(rel.sample(rel.radialPeriod_s/2).radius_m/rel.rUnit_m,12/(1-0.35),1e-10);
  near(rel.sample(rel.radialPeriod_s).radius_m/rel.rUnit_m,12/(1+0.35),1e-10);
  near(rel.sample(rel.radialPeriod_s).longitude_rad,rel.periapsisAdvance_rad,1e-12);
  const weak=compileSchwarzschildOrbit({...sample,p:1e5});
  near(weak.periapsisAdvance_rad/(6*Math.PI/1e5),1,6e-5);
  assert.ok(dist(rel.sample(-0.001).position_m,rel.sample(0.001).position_m)<1e6);
  t.diagnostic(JSON.stringify({radialPeriod_s:rel.radialPeriod_s,advance_deg:rel.periapsisAdvance_rad*180/Math.PI}));
});

test('independent proper-time geodesic integrator matches the coordinate-time orbit',()=>{
  const out=compileSchwarzschildOrbit(sample);
  const tScale=out.rUnit_m/LIGHT_SPEED_m_s;
  const L=out.specificAngularMomentum_rgc, E=out.specificEnergy;
  // State [areal radius, proper-time radial speed, phi, far-observer time].
  let y=[sample.p/(1+sample.eccentricity),0,0,0];
  const step=0.005;
  const rhs=([r,u])=>[u,-1/r**2+L**2/r**3-3*L**2/r**4,L/r**2,E/(1-2/r)];
  const add=(a,b,dt)=>a.map((x,i)=>x+dt*b[i]);
  const period=out.radialPeriod_s/tScale;
  const wanted=[0.17,0.49,0.73,0.91,1.07].map(x=>period*x);
  for(const goal of wanted) {
    let before;
    while(y[3]<goal) {
      before=y;
      const k1=rhs(y),k2=rhs(add(y,k1,step/2)),k3=rhs(add(y,k2,step/2)),k4=rhs(add(y,k3,step));
      y=y.map((x,i)=>x+step*(k1[i]+2*k2[i]+2*k3[i]+k4[i])/6);
    }
    const f=(goal-before[3])/(y[3]-before[3]), r=before[0]+f*(y[0]-before[0]),phi=before[2]+f*(y[2]-before[2]);
    const probe=out.sample(goal*tScale);
    assert.ok(dist(probe.position_m.map(x=>x/out.rUnit_m),[r*Math.cos(phi),r*Math.sin(phi),0])<5e-8);
  }
});
