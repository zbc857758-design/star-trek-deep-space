import assert from 'node:assert/strict';
import test from 'node:test';
import { compileNBodyTrack } from '../src/shared/orbits/nbody.js';
import { ESCAPE_END, ESCAPING_ID, verifyEscapeFixture } from '../tools/chaos-escape-fixture.mjs';

test('normalized scattering transitions from bound light body to a separated, outward, positive-energy escape', t=>{
  const {result,certificate:c,track}=verifyEscapeFixture();
  assert.equal(c.years,7);
  assert.ok(c.positionAu>39 && c.positionAu<41);
  assert.ok(c.initial.escapeEnergy<-1.6);
  assert.ok(c.tailMinEnergy>.35 && c.tailMinOutwardSpeed>.9 && c.tailMaxBinaryEnergy<-2 && c.isolatedTail);
  assert.ok(c.final.distance>49 && c.minSampledSeparation>.09);
  assert.ok(c.maxEnergyDrift<2e-10 && c.maxMomentumDrift<2e-13 && c.maxAngularDrift<2e-10);
  assert.ok(c.independentLightStateError<2e-8);
  assert.ok(c.endPositionDifference<2e-8 && c.terminalPerturbation>.001);
  assert.ok(c.terminalPerturbation>20000*c.endPositionDifference);
  // Endpoint convergence is not evidence of a precision track during near encounters.
  assert.ok(c.tailPositionError<1e-8 && c.tailVelocityError<1e-8);
  assert.ok(c.maxEscapePositionError<.001 && c.maxEscapeVelocityError<.051);
  const reopened=compileNBodyTrack(JSON.parse(JSON.stringify(result)));
  assert.deepEqual(reopened.sample(ESCAPING_ID,ESCAPE_END),track.sample(ESCAPING_ID,ESCAPE_END));
  assert.throws(()=>track.sample(ESCAPING_ID,ESCAPE_END+.01), /Outside certified ephemeris/);
  t.diagnostic(JSON.stringify(c));
});
