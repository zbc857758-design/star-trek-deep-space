import test from 'node:test';
import assert from 'node:assert/strict';
import {blackHoleContinuity} from '../src/shared/orbits/blackHoleContinuity.js';
const coverage=(distanceRg,verticalFov=.9,height=1080)=>blackHoleContinuity({distanceRg,verticalFov,height});

test('distant angular appearance bridges the near tracer 320–400 rg cutoff without a hole',()=>{
  assert.equal(coverage(320).detail,1);
  assert.equal(coverage(360).detail,.5);
  for(let rg=320;rg<=420;rg++){
    const here=coverage(rg),next=coverage(rg+.01);
    assert.equal(here.visibility,1);
    assert.ok(here.detail>=next.detail);
    assert.ok(here.detail-next.detail<.001);
  }
  assert.equal(coverage(400).detail,0);
  assert.equal(coverage(1000).visibility,1);
});

test('retreat and wider warp FOV physically shrink the apparent disk, which fades at subpixel scale',()=>{
  assert.equal(coverage(1000).shadowPixels/coverage(2000).shadowPixels,2);
  assert.ok(coverage(1000,.9).shadowPixels>coverage(1000,1.4).shadowPixels);
  assert.ok(coverage(10000).visibility>coverage(19000).visibility);
  assert.equal(coverage(100000).visibility,0);
  assert.equal(coverage(0).visibility,0);
  assert.equal(coverage(1000,Infinity).visibility,0);
  assert.equal(coverage(1000,0).visibility,0);
});
