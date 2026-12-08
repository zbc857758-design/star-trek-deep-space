import assert from 'node:assert/strict';
import {test} from 'node:test';
import {canResearchCivilization,inReceiverRange,researchBaseline,researchOrbitAltitude} from '../src/shared/galaxy/civilizationSurvey.js';

test('civilization sampling accepts a safe physical orbit relative to a moving planet, not a fast radial dive',()=>{
  const planet={radius_m:1_350_000,gravity_surface:4.4,orbitPos_m:[10e6,8e6,-20e6],orbitVelocity_m_s:[730,-500,250]};
  const h=researchOrbitAltitude(planet),r=planet.radius_m+h;
  const p=[planet.orbitPos_m[0]+r,...planet.orbitPos_m.slice(1)];
  const speed=Math.sqrt(planet.gravity_surface*planet.radius_m**2/r);
  assert.ok(speed>250);
  const circular=[730,-500+speed,250];
  assert.ok(canResearchCivilization(planet,p,circular,true));
  assert.ok(!canResearchCivilization(planet,p,circular,false));
  assert.ok(!canResearchCivilization(planet,p,[730-speed,-500,250],true));
  assert.ok(!canResearchCivilization(planet,p,[730,-500+2*speed,250],true));
  assert.ok(inReceiverRange(planet,p));
  assert.ok(!inReceiverRange(planet,[p[0]+20e6,p[1],p[2]]));
  assert.ok(researchBaseline([r,0,0],[r,27000,0],3000));
  assert.ok(!researchBaseline([r,0,0],[r,27000,0],2999));
  assert.ok(!researchBaseline([r,0,0],[r+90000,0,0],3000));
});
