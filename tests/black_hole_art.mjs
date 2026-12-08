import test from 'node:test';
import assert from 'node:assert/strict';
import { blackHoleArtProfile } from '../src/shared/orbits/blackHoleArt.js';
import { orbitPreviewLane, orbitPreviewScene, compileOrbitPreview } from '../src/shared/galaxy/orbitPreviewLane.js';
import { LIGHT_SPEED_m_s } from '../src/shared/orbits/schwarzschild.js';
import { opticalFragment, filmFragment } from '../src/renderer/space/blackHoleOpticsShader.js';

test('per-ID optical art is reproducible with real mass scaling and spin-dependent inner disk',()=>{
  const x=blackHoleArtProfile('test/reference',{massSolar:4e6,spin:0,feeding:.8});
  const y=blackHoleArtProfile('test/reference',{massSolar:8e6,spin:0,feeding:.8});
  const z=blackHoleArtProfile('test/reference',{massSolar:4e6,spin:.81,feeding:0});
  assert.equal(y.rg_m/x.rg_m,2);
  assert.equal(x.horizon_rg,2);
  assert.equal(x.diskInner_rg,6);
  assert.ok(z.diskInner_rg<3 && z.horizon_rg<2);
  assert.equal(z.feeding,0);
  const first=Array.from({length:20},(_,i)=>blackHoleArtProfile('sample/'+i));
  const other=Array.from({length:20},(_,i)=>blackHoleArtProfile('sample/'+(19-i))).reverse();
  assert.deepEqual(first,other);
  assert.ok(new Set(first.map(x=>x.spin)).size>15);
  assert.throws(()=>blackHoleArtProfile('sample',{spin:1.1}),/supported/);
  assert.throws(()=>blackHoleArtProfile('sample',{axis:[0,0,0]}),/supported/);
  assert.match(opticalFragment,/Deriv|deriv/);
  assert.deepEqual([...opticalFragment.matchAll(/uniform sampler2D (\w+);/g)].map(x=>x[1]),['worldSky'],'first pass can only sample the procedural background');
  assert.match(filmFragment,/sampler2D source/,'film stage reads its own render target only');
});

test('observer is outside the black-hole exclusion; preview spot sees the actual GR orbit',()=>{
  const universe={namespace:'4e2e6a64-f41c-47cb-a663-a3f112173193',seed:10901,generation:1};
  const lane=orbitPreviewLane(universe,'relativity');
  const sys=orbitPreviewScene(universe,'relativity',{id:lane.id,epoch_s:123});
  const hazard=sys.planets[0], domain=compileOrbitPreview(sys), point=sys.navigation[0].orbitPos_m;
  assert.equal(sys.optics.spin,0,'observe the same non-rotating metric used for the local probe');
  assert.ok(hazard.visualRadius_m<hazard.radius_m/10);
  assert.ok(Math.hypot(...point)>hazard.radius_m*2);
  assert.ok(Math.hypot(...point)*1024/sys.optics.rg_m>38);
  assert.equal(sys.planets[1].markerOnly,true);
  const one=domain.sample('probe',0),next=domain.sample('probe',domain.notice.radialHours*3600);
  assert.ok(Math.abs(Math.hypot(...one.position)-Math.hypot(...next.position))<1);
  assert.ok(Math.hypot(...one.position.map((x,i)=>x-next.position[i]))>1e7);
  assert.ok(Math.hypot(...one.velocity)<LIGHT_SPEED_m_s/1024);
  assert.throws(()=>domain.sample('probe',domain.duration_s+1),/window/);
});
