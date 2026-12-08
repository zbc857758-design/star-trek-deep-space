import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { compileBoundTwoBody, NEWTON_G_SI, TWO_BODY_MODEL } from '../src/shared/orbits/kepler.js';

const AU = 149_597_870_700;
const DAY = 86_400;
const YEAR = 365.25 * DAY;
const rad = deg => deg * Math.PI/180;
const solarGM = 1.32712440041279419e20;
const base = {
  model: TWO_BODY_MODEL, centralMass_kg: solarGM / NEWTON_G_SI, secondaryMass_kg: 0,
  semiMajorAxis_m: AU, eccentricity: 0, inclination_rad: 0, node_rad: 0,
  periapsisArgument_rad: 0, meanAtEpoch_rad: 0, epoch_s: 0, minSeparation_m: 696_000_000,
};
const norm = v => Math.hypot(...v);
const dist = (x,y) => norm(x.map((v,i) => v-y[i]));
const near = (a,b,tol) => assert.ok(Math.abs(a-b) <= tol, `${a} vs ${b}: ±${tol}`);
const cross = ([a,b,c],[x,y,z]) => [b*z-c*y,c*x-a*z,a*y-b*x];

test('JPL Mercury at J2000: independent coordinate fixture and Newtonian orbital period', () => {
  // Table 1 of https://ssd.jpl.nasa.gov/planets/approx_pos.html at T=0.
  const mercury = compileBoundTwoBody({ ...base, semiMajorAxis_m: 0.38709927*AU, eccentricity: 0.20563593,
    inclination_rad: rad(7.00497902), node_rad: rad(48.33076593),
    periapsisArgument_rad: rad(77.45779628-48.33076593), meanAtEpoch_rad: rad(252.25032350-77.45779628),
    secondaryMass_kg: 22031.868551e9/NEWTON_G_SI });
  const reference = [-19460980613.990646, -66913981136.10062, -3679931051.06441];
  assert.ok(dist(mercury.sample(0).position_m, reference) < 0.1);
  near(mercury.period_s/DAY, 87.96946, 0.0001);
});

test('circle analytic position and velocity; eccentricity gives correct apsides and energy', () => {
  const circle = compileBoundTwoBody(base);
  const q = circle.sample(circle.period_s/4);
  assert.ok(dist(q.position_m, [0,AU,0]) < 0.01);
  near(q.velocity_m_s[0], -Math.sqrt(solarGM/AU), 1e-8);
  const orbit = compileBoundTwoBody({ ...base, eccentricity: 0.72, inclination_rad: 0.38,
    node_rad: -0.8, periapsisArgument_rad: 2 });
  const h0 = cross(orbit.sample(0).position_m, orbit.sample(0).velocity_m_s);
  near(norm(orbit.sample(0).position_m), 0.28*AU, 0.01);
  near(norm(orbit.sample(orbit.period_s/2).position_m), 1.72*AU, 0.01);
  const energy = -solarGM/(2*AU);
  for (let i=-200; i<=200; i++) {
    const {position_m,velocity_m_s} = orbit.sample(i*orbit.period_s/31);
    near(norm(velocity_m_s)**2/2-solarGM/norm(position_m), energy, 1e-5);
    assert.ok(dist(h0, cross(position_m,velocity_m_s))/norm(h0) < 3e-15);
  }
});

test('independent Newton force RK4 agrees on a tilted eccentric orbit', () => {
  const orbit = compileBoundTwoBody({ ...base, eccentricity: 0.43, inclination_rad: 2.4,
    node_rad: 0.45, periapsisArgument_rad: 0.12, meanAtEpoch_rad: 1.6 });
  const initial = orbit.sample(0);
  const dt = orbit.period_s/8192;
  let state = [...initial.position_m,...initial.velocity_m_s];
  const d = ([x,y,z,vx,vy,vz]) => {
    const f = -solarGM/Math.hypot(x,y,z)**3;
    return [vx,vy,vz,x*f,y*f,z*f];
  };
  const sum = (a,b,f) => a.map((x,i)=>x+b[i]*f);
  for (let i=1; i<=12288; i++) {
    const k1 = d(state), k2 = d(sum(state,k1,dt/2)), k3 = d(sum(state,k2,dt/2)), k4 = d(sum(state,k3,dt));
    state = state.map((x,j)=>x+dt*(k1[j]+2*k2[j]+2*k3[j]+k4[j])/6);
    if (i%1024===0) {
      const ref = orbit.sample(i*dt);
      assert.ok(dist(ref.position_m,state.slice(0,3))/AU < 2e-10);
      assert.ok(dist(ref.velocity_m_s,state.slice(3)) < 2e-5);
    }
  }
});

test('binary barycenter is stationary and preserves relative position and velocity', () => {
  const bodyMass = base.centralMass_kg*0.4;
  const orbit = compileBoundTwoBody({ ...base, secondaryMass_kg: bodyMass, eccentricity: 0.2 });
  const time = orbit.period_s*0.42;
  const s = orbit.barycentric(time), relative = orbit.sample(time);
  for (const field of ['position_m','velocity_m_s']) {
    for (let k=0; k<3; k++) {
      const a = s.central[field][k], b = s.secondary[field][k], v = relative[field][k];
      near(a+0.4*b, 0, 3e-16*Math.max(1,Math.abs(v)));
      near(b-a, v, 3e-16*Math.max(1,Math.abs(v)));
    }
  }
});

test('fixed elements survive cold start; two readers agree at year seven regardless of reads', () => {
  const orbit = compileBoundTwoBody({ ...base, eccentricity: 0.413, semiMajorAxis_m: 0.63*AU, epoch_s: 153112000 });
  const t = orbit.elements.epoch_s + 7*YEAR;
  const state = orbit.sample(t);
  // No relationship to previous sample order or first observation timestamp.
  orbit.sample(t-3916);
  assert.deepEqual(orbit.sample(t), state);
  assert.ok(dist(state.position_m, orbit.sample(orbit.elements.epoch_s).position_m) > 1e9);
  const proc = spawnSync(process.execPath, ['tools/sample-kepler-orbit.mjs', String(t)], {
    input: JSON.stringify(orbit.elements), encoding: 'utf8',
    cwd: new URL('../',import.meta.url),
  });
  assert.equal(proc.status, 0, proc.stderr);
  assert.deepEqual(JSON.parse(proc.stdout).relative, state);
});

test('rejects cross-envelope and strong-field orbits, avoids near-parabolic cancellation', () => {
  assert.throws(()=>compileBoundTwoBody({...base,eccentricity: 1}),/orbital elements/);
  assert.throws(()=>compileBoundTwoBody({...base,semiMajorAxis_m: 1, minSeparation_m: 1}),/clearance/);
  assert.throws(()=>compileBoundTwoBody({...base,semiMajorAxis_m: 1e8, centralMass_kg: 1e39,
    minSeparation_m: 0}),/weak-field/);
  assert.throws(()=>compileBoundTwoBody(base).sample(Infinity),/time/);
  const orbit = compileBoundTwoBody({...base, semiMajorAxis_m: 1e17, eccentricity: 1-1e-8,
    meanAtEpoch_rad: 1e-13, minSeparation_m: 0});
  const p = orbit.sample(0);
  const e = orbit.elements.eccentricity;
  const recovered = Math.asin(p.position_m[1]/(1e17*Math.sqrt((1-e)*(1+e))));
  const f = (1-e)*recovered+e*recovered**3*(1/6-recovered**2/120+recovered**4/5040);
  near(f, 1e-13, 1e-27);
  assert.ok(norm(p.velocity_m_s)>100_000);
});

test('one successful local first-compute; year-seven read after restart does not regenerate', async t => {
  const { mkdtemp, readdir, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createLocalOrbitStore } = await import('../src/server/localOrbitStore.js');
  const dir = await mkdtemp(join(tmpdir(), 'p1-orbit-store-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const key = 'galaxy/dev/sector/2/0/0/system/0/planet/4';
  const store = createLocalOrbitStore(dir);
  assert.equal(await store.read(key), null);
  let calls = 0;
  const create = async () => {
    calls++;
    return { ...base, eccentricity: 0.29, semiMajorAxis_m: 0.63*AU };
  };
  const all = await Promise.all(Array.from({length: 24}, () => store.ensure(key, create)));
  assert.equal(calls, 1);
  assert.equal((await readdir(dir)).length, 1);
  const reopened = createLocalOrbitStore(dir);
  const later = await reopened.ensure(key, () => { throw new Error('cannot regenerate'); });
  const t7 = 7*YEAR;
  assert.deepEqual(later.sample(t7), all[0].sample(t7));
  const cold = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import {createLocalOrbitStore} from './src/server/localOrbitStore.js';
    const orbit = await createLocalOrbitStore(process.argv[1]).read(process.argv[2]);
    console.log(JSON.stringify(orbit.sample(Number(process.argv[3]))));
  `, dir, key, String(t7)], { encoding: 'utf8', cwd: new URL('../',import.meta.url) });
  assert.equal(cold.status, 0, cold.stderr);
  assert.deepEqual(JSON.parse(cold.stdout), all[0].sample(t7));
});

test('first write wins across instances; malformed persisted records never regenerate', async t => {
  const { mkdtemp, readdir, rm, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createLocalOrbitStore } = await import('../src/server/localOrbitStore.js');
  const dir = await mkdtemp(join(tmpdir(), 'p1-orbit-race-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const a = createLocalOrbitStore(dir, { maxPending: 1 }), b = createLocalOrbitStore(dir);
  let arrivals = 0, resume;
  const barrier = new Promise(resolve => { resume=resolve; });
  const build = eccentricity => async () => {
    if (++arrivals === 2) resume();
    await barrier;
    return { ...base, eccentricity };
  };
  const p = a.ensure('planet/race', build(0.2));
  await assert.rejects(a.ensure('other', () => base), /capacity/);
  const [first, second] = await Promise.all([p, b.ensure('planet/race', build(0.37))]);
  assert.deepEqual(first.elements, second.elements);
  assert.ok([0.2,0.37].includes(first.elements.eccentricity));
  const files = await readdir(dir);
  assert.equal(files.length, 1);
  await writeFile(join(dir,files[0]), '{ corrupt', 'utf8');
  let regenerated = false;
  await assert.rejects(a.ensure('planet/race', () => { regenerated=true; return base; }), SyntaxError);
  assert.equal(regenerated, false);
});
