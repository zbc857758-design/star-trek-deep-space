import test from 'node:test';
import assert from 'node:assert/strict';
import { exteriorOpticalCamera } from '../src/shared/orbits/blackHoleExteriorCamera.js';
import { opticalFragment } from '../src/renderer/space/blackHoleOpticsShader.js';

const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-12,`${a} versus ${b}`);
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const radialPoint=[12,2,0], axis=[0,1,0], right=[0,0,-1];
const forward=radialPoint.map(x=>-x), up=[-2,12,0];
const setup={relativePosition:radialPoint,rotationAxis:axis,forward,right,up};

test('exterior camera centers the physical direction and preserves side and up orientation',()=>{
  const view=exteriorOpticalCamera(setup);
  const i=view.inclination_rad;
  const outward=[Math.sin(i),0,Math.cos(i)], n=[-Math.cos(i),0,Math.sin(i)];
  close(view.azimuth_rad,0);
  close(dot(view.forward,outward),-1);
  close(view.forward[1],0);
  close(dot(view.forward,n),0);
  close(view.right[1],1);
  close(dot(view.up,n),1);
});

test('external steering moves the lens off-center, and the sky has a world azimuth',()=>{
  const delta=.4, view=exteriorOpticalCamera({...setup,forward:forward.map((x,i)=>x+right[i]*delta*Math.hypot(...forward))});
  const toward=-dot(view.forward,[Math.sin(view.inclination_rad),0,Math.cos(view.inclination_rad)]);
  close(view.forward[1]/toward,delta);
  const south=exteriorOpticalCamera({relativePosition:[-12,-2,0],rotationAxis:axis,
    forward:[12,2,0],right:[0,0,1],up:[-2,12,0]});
  close(Math.abs(south.azimuth_rad),Math.PI);
  assert.ok(south.inclination_rad>Math.PI/2);
  assert.equal(exteriorOpticalCamera({...setup,relativePosition:[0,10,0]}),null);
  assert.match(opticalFragment,/sight=normalize\(shipForward/,'shader uses off-axis view');
  assert.match(opticalFragment,/if\(toward<=0\./,'no lens integration looking away');
});

test('rotation reprojection preserves screen rays through fast yaw, zoom and the rear limit',async ()=>{
  const {rotationReprojection,reprojectSample}=await import('../src/shared/orbits/blackHoleExteriorCamera.js');
  const angle=.62,c=Math.cos(angle),s=Math.sin(angle);
  const first={right:[1,0,0],up:[0,1,0],forward:[0,0,-1]};
  const turned={right:[c,0,s],up:[0,1,0],forward:[s,0,-c]};
  const rows=rotationReprojection(turned,first);
  const now=[.76,.436],before=now.map(x=>1.58*x);
  const center=reprojectSample(rows,now,before,[.5,.5]);
  close(center[0],.5+Math.tan(angle)/(2*before[0]));
  close(center[1],.5);
  assert.ok(center[0]<1,'overscan covers the new center before a fresh frame');
  // Find the previously forward hole in the turned viewport, then sample it.
  const screenHole=.5-.5*Math.tan(angle)/(.76);
  assert.ok(screenHole>0);
  close(reprojectSample(rows,now,before,[screenHole,.5])[0],.5);
  const identity=rotationReprojection(first,first);
  const uv=reprojectSample(identity,now,before,[.8,.2]);
  close(uv[0],.5+.3/1.58); close(uv[1],.5-.3/1.58);
  assert.equal(reprojectSample(rotationReprojection({...first,right:[-1,0,0],forward:[0,0,1]},first),now,before,[.5,.5]),null);
});

test('ray budget favors first arrival and fast motion, then returns to full quality',async ()=>{
  const {makeExteriorRayQuality,exteriorTextureSize,EXTERIOR_DETAIL_PIXELS,EXTERIOR_PREVIEW_PIXELS}
    =await import('../src/shared/orbits/blackHoleQuality.js');
  const policy=makeExteriorRayQuality();
  const world=(a=0)=>({forward:[Math.sin(a),0,-Math.cos(a)],up:[0,1,0]});
  const choose=(now,w=world(),covered=true,tangent=.5)=>policy.choose({now,world:w,tangent,aspect:16/9,hasCoverage:covered});
  assert.equal(choose(0,world(),false),'preview');
  assert.equal(choose(200),'preview');
  assert.equal(choose(221),'detail');
  assert.equal(choose(222,world(.03)),'preview');
  assert.equal(choose(442,world(.03)),'detail');
  assert.equal(choose(900,world(.03),false),'preview','translation and incomplete history must recover');
  assert.equal(choose(901,world(.03),true,.55),'preview','zoom motion matters');
  assert.equal(choose(1122,world(.03),true,.55),'detail');
  policy.reset();
  assert.equal(choose(2000),'preview');
  const [x,y]=exteriorTextureSize(1920,1080,EXTERIOR_DETAIL_PIXELS);
  const [u,v]=exteriorTextureSize(1920,1080,EXTERIOR_PREVIEW_PIXELS);
  assert.ok(u*v<x*y*.26 && x*y<=EXTERIOR_DETAIL_PIXELS);
  assert.ok(Math.abs(u/v-x/y)<.02);
  assert.deepEqual(exteriorTextureSize(320,210,EXTERIOR_PREVIEW_PIXELS),[320,210]);
});

test('optional film framing starts off-center, drifts, and stays ship-relative',async()=>{
  const {blackHoleFilmFraming}=await import('../src/shared/orbits/blackHoleFilmShot.js');
  const a=blackHoleFilmFraming(0,300,16/9),b=blackHoleFilmFraming(2,300,16/9);
  assert.ok(a.distance_m>=1800 && a.lateral_m>0 && a.rise_m>0);
  assert.equal(a.distance_m,b.distance_m);
  assert.ok(a.lateral_m>b.lateral_m && a.roll_rad<b.roll_rad);
  assert.equal(a.verticalFov_deg,b.verticalFov_deg);
  assert.ok(a.sightX>0);
  assert.match(opticalFragment,/if\(feeding>0\./,'an inactive disk does not glow in film view');
});

test('motion reprojects existing detail instead of downgrading while the lens is still covered',async()=>{
  const {makeExteriorRayQuality,canKeepExteriorDetail,DETAIL_GUARD_ms}=await import('../src/shared/orbits/blackHoleQuality.js');
  const m=makeExteriorRayQuality(),world={forward:[0,0,-1],up:[0,1,0]},base={world,tangent:.36,aspect:1.6};
  const frame={tier:'detail',age_ms:1000,coverage:true,matchingStyle:true};
  assert.equal(m.choose({...base,now:40,hasCoverage:true,keepDetail:canKeepExteriorDetail(frame)}),'hold');
  assert.equal(m.choose({...base,now:41,hasCoverage:false,keepDetail:false,refreshDetail:false}),'preview');
  assert.equal(canKeepExteriorDetail({...frame,matchingStyle:false}),false);
  assert.equal(canKeepExteriorDetail({...frame,age_ms:DETAIL_GUARD_ms}),false);
  assert.equal(m.choose({...base,now:42,hasCoverage:true,keepDetail:false,refreshDetail:true}),'detail');
  assert.equal(m.choose({...base,now:262,hasCoverage:true,keepDetail:true}),'detail');
});

test('cinematic ray density preserves overscan coverage, is invertible, and follows the projected hole',async()=>{
  const {exteriorRayDensity,rayDensitySample,rayDensityDirection}=await import('../src/shared/orbits/blackHoleExteriorCamera.js');
  const view=exteriorOpticalCamera(setup), tangent=[1.08,.70];
  const [h,v]=exteriorRayDensity(view,tangent,true);
  close(h[3]*v[3],2.6244);
  for(const pair of [h,v]){
    close(rayDensitySample(-1,pair),-1);close(rayDensitySample(1,pair),1);
    let previous=-Infinity;
    for(let i=0;i<=1000;i++){
      const ray=i/500-1, uv=rayDensitySample(ray,pair);
      assert.ok(uv>previous);
      close(rayDensityDirection(uv,pair),ray);previous=uv;
    }
  }
  assert.deepEqual(exteriorRayDensity(view,tangent,false),[[0,0,1,1],[0,0,1,1]]);
  const ang=.42,c=Math.cos(ang),s=Math.sin(ang);
  const turned={...view,forward:view.forward.map((x,i)=>x*c+view.right[i]*s),
    right:view.right.map((x,i)=>x*c-view.forward[i]*s)};
  const [shifted]=exteriorRayDensity(turned,tangent,true);
  close((shifted[0]+shifted[1])/2,-Math.tan(ang)/tangent[0]);
  assert.deepEqual(exteriorRayDensity({...turned,forward:turned.forward.map(x=>-x)},tangent,true),[[0,0,1,1],[0,0,1,1]]);
});

test('wide cinematic yaw preserves fully covered lens core; clipped, behind and offscreen cores do not hold',async()=>{
  const {canReprojectLensCore,exteriorRayDensity}=await import('../src/shared/orbits/blackHoleExteriorCamera.js');
  const basis=deg=>{
    const a=deg*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
    return {forward:[s,0,-c],right:[c,0,s],up:[0,1,0]};
  };
  const wide={toward:[0,0,-1],current:basis(35),previous:basis(0),currentTangent:[.70,.456],
    previousTangent:[1.11,.72],coreSlope:.25};
  assert.ok(canReprojectLensCore(wide));
  assert.ok(!canReprojectLensCore({...wide,previous:basis(-52)}));
  assert.ok(!canReprojectLensCore({...wide,previousTangent:[1.1,.2]}));
  assert.ok(!canReprojectLensCore({...wide,current:basis(70)}));
  assert.ok(!canReprojectLensCore({...wide,current:basis(180)}));
  const view=exteriorOpticalCamera({...setup,forward:radialPoint.map(x=>-x)});
  const theta=35*Math.PI/180;
  const turn={...view,forward:view.forward.map((x,i)=>x*Math.cos(theta)+view.right[i]*Math.sin(theta)),
    right:view.right.map((x,i)=>x*Math.cos(theta)-view.forward[i]*Math.sin(theta))};
  const [lo,hi,,density]=exteriorRayDensity(turn,wide.previousTangent,true)[0];
  assert.ok(lo<-.63&&hi>-.63&&lo>-1);
  close(density,1.62);
});
