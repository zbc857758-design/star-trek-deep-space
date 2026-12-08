import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { compileNBodyTrack } from '../src/shared/orbits/nbody.js';
import { difference } from '../tools/nbody-fixtures.mjs';

const filepath=new URL('../src/main/lagrangeTrack-v1.json',import.meta.url);
const data=JSON.parse(readFileSync(filepath,'utf8'));
const track=compileNBodyTrack(data.orbit);

test('finite unequal-mass Lagrange ephemeris keeps equilateral shape with varying sides', ()=>{
  const masses=data.orbit.masses, ids=data.orbit.ids;
  assert.equal(new Set(masses).size,3);
  assert.equal(ids.length,3);
  assert.ok(track.end*data.time_s/86400>600);
  for(let i=0;i<86;i++){
    const t=track.start+(track.end-track.start)*i/85;
    const p=ids.map(id=>track.sample(id,t).position);
    const lengths=[difference(p[0],p[1]),difference(p[0],p[2]),difference(p[1],p[2])];
    assert.ok(Math.max(...lengths)-Math.min(...lengths)<1e-9);
  }
  const edge=t=>difference(track.sample(ids[0],t).position,track.sample(ids[1],t).position);
  assert.ok(Math.abs(edge(track.start)-1.125)<1e-10);
  assert.ok(Math.abs(edge((track.start+track.end)/2)-1.875)<1e-9);
  assert.throws(()=>track.sample(ids[0],track.end+1),/ephemeris interval/);
  assert.ok(data.certificate.maxPositionScene_m<.05 && data.certificate.maxIdealScene_m<.05);
  assert.ok(data.certificate.maxVelocityScene_m_s<1e-6 && data.certificate.maxIdealVelocityScene_m_s<1e-6);
});

test('Lagrange fixture deterministically re-bakes to the checked-in track', ()=>{
  const p=spawnSync(process.execPath,['tools/bake-lagrange-track.mjs','--stdout'],{
    cwd:new URL('../',import.meta.url),encoding:'utf8',
  });
  assert.equal(p.status,0,p.stderr);
  assert.equal(p.stdout,readFileSync(filepath,'utf8'));
});
