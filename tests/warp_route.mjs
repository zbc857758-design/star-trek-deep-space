import assert from 'node:assert/strict';
import test from 'node:test';
import {planWarpRoute,warpSegmentBlocker,warpObstacles} from '../src/shared/planet/warpRoute.js';
const radius=6.4e6;
const earth={id:'earth',center:[0,0,0],radius},moon={id:'moon',center:[384e6,0,0],radius:1.85e6};
test('route safely goes around a planet using intermediate waypoints, not through it',()=>{
  const a=[-8e6,0,0],targets=[earth,moon];
  assert.equal(warpSegmentBlocker(a,moon.center,targets),earth);
  const r=planWarpRoute(a,moon.center,2.7e6,targets);
  assert.ok(r.legs.length>1&&!r.direct);
  let from=a;
  for(const to of r.legs){assert.equal(warpSegmentBlocker(from,to,targets),null);from=to;}
  assert.ok(Math.abs(Math.hypot(...from.map((n,i)=>n-moon.center[i]))-2.7e6)<.001);
});
test('direct empty path, safe departure and impossible endpoint handled independently',()=>{
  const a=[-8e6,40e6,0],b=[384e6,40e6,0];
  assert.equal(planWarpRoute(a,b,2.7e6,[earth]).direct,true);
  assert.equal(planWarpRoute([2e6,0,0],[15e6,0,0],1e6,[earth]).direct,true);
  assert.equal(planWarpRoute(a,earth.center,1e5,[earth]),null);
  assert.equal(planWarpRoute(a,a,2.7e6,[earth]).alreadyThere,true);
});
test('uses inflated hull, terrain and reserve and hides marker-only hazards',()=>{
  const [p,...others]=warpObstacles([
    {key:'moon',center:[0,0,0],R:1.7e6,profile:{terrain:{}}},
    {key:'marker',center:[1,0,0],R:1.7e6,markerOnly:true},
  ],400,60_000);
  assert.ok(p.radius>1_795_400);assert.equal(others.length,0);
});
