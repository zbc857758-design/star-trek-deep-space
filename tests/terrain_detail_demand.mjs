import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene,Vector3 } from 'three';
import { detailGate,TERRAIN_DETAIL,detailTile } from '../src/shared/galaxy/terrainDetailPolicy.js';
import { rockyTerrain,ROCK_PALETTE } from '../src/shared/galaxy/rockTerrain.js';
import { faceDir } from '../src/shared/planet/cubesphere.js';
import { terrainHeight } from '../src/shared/planet/terrain.js';
import { sweepSurface } from '../src/shared/planet/surfaceSweep.js';
import { createLocalTerrainDetail } from '../src/renderer/planet/localTerrainDetail.js';

const radius_m=1_200_000, p={id:'prototype/rock/0',kind:'rock',radius_m,gravity_surface:4.4};
const profile={...p,terrain:rockyTerrain(p,42),palette:ROCK_PALETTE};
const body={key:p.id,R:radius_m,center:[1e9,-4e8,3e8],profile};

test('unarmed, distant and fast passes never qualify; dwell, hysteresis and discontinuities are enforced',()=>{
  const baseline={id:p.id,eligible:true,altitude_m:220_000,speed_mps:2200};
  let state=null;
  for(let now=0;now<10_000;now+=25){
    for(const override of [{eligible:false},{altitude_m:4e6},{speed_mps:12000}])
      assert.equal(detailGate(null,{...baseline,...override,now}),null);
  }
  for(let now=0;now<=TERRAIN_DETAIL.dwell_ms;now+=50){
    state=detailGate(state,{...baseline,now});
    assert.equal(state.active,now>=TERRAIN_DETAIL.dwell_ms);
  }
  state=detailGate(state,{...baseline,altitude_m:290_000,speed_mps:6000,now:730});
  assert.equal(state.active,true);
  assert.equal(detailGate(null,{...baseline,altitude_m:290_000,now:730}),null);
  assert.equal(detailGate(state,{...baseline,eligible:false,now:750}),null);
  assert.equal(detailGate(state,{...baseline,speed_mps:12000,now:750}),null);
  assert.equal(detailGate(state,{...baseline,id:'other',now:750}).active,false);
  assert.equal(detailGate(state,{...baseline,now:1250}).active,false);
});

test('the flight detail adapter posts one bounded job, cancels late results and frees its single mesh',()=>{
  const scene=new Scene(), workers=[];
  const spawn=()=>{
    const w={posts:[],postMessage(m){this.posts.push(m);},terminate(){this.dead=true;}};
    workers.push(w);return w;
  };
  const loader=createLocalTerrainDetail(scene,{spawn});
  const camera=new Vector3(), pos=(x,y=100)=>[body.center[0]+body.R+x,body.center[1]+y,body.center[2]+100];
  const tick=(now,alt=220_000,speed=2500,eligible=true)=>loader.update({body,position:pos(alt),camera,now,speed_mps:speed,eligible});
  for(let now=0;now<1000;now+=50){tick(now,1e6);tick(now,200_000,22_000);tick(now,200_000,2000,false);}
  assert.equal(workers.length,0);
  for(let now=1000;now<=1900;now+=100)tick(now);
  assert.equal(workers.length,1);
  assert.equal(workers[0].posts.length,1);
  assert.equal(loader.stats().pending,1);
  const payload=w=>({key:w.posts[0].key,origin:[0,0,0],positions:new Float32Array(9),
    normals:new Float32Array(9),colors:new Float32Array(9),indices:new Uint32Array([0,1,2])});
  const stopped=workers[0], late=stopped.onmessage;
  tick(1950,1e6);
  assert.ok(stopped.dead);
  late({data:payload(stopped)});
  assert.equal(loader.stats().buffered,0);
  assert.equal(loader.stats().cancelled,1);
  for(let now=2000;now<=2800;now+=100)tick(now);
  const w=workers[1];
  w.onmessage({data:payload(w)});
  tick(2850);
  assert.equal(loader.stats().resident,1);
  assert.equal(scene.children.length,1);
  tick(2900,220_000,35_000);
  assert.ok(w.dead);
  assert.equal(loader.stats().resident,0);
  assert.equal(loader.stats().worker,0);
  assert.equal(loader.stats().evicted,1);
  assert.equal(scene.children.length,0);
});

test('actual terrain worker and collision share heights and a cube face seam',async ()=>{
  const messages=[];
  globalThis.self={postMessage:r=>messages.push(r)};
  await import('../src/renderer/planet/terrainWorker.js');
  const {grid,level}=TERRAIN_DETAIL, n=2**level,N=grid+3;
  const emit=(face,ix,iy)=>{
    self.onmessage({data:{id:1,key:'tile',face,level,ix,iy,grid,uvTiles:1,profile}});
    const r=messages.pop(),bytes=['positions','normals','uvs','uvGs','colors','indices'].reduce((sum,k)=>sum+r[k].byteLength,0);
    assert.ok(bytes<100_000);
    return r;
  };
  const a=emit(0,n-1,16),b=emit(5,0,16);
  const v=(r,i,j)=>r.origin.map((x,k)=>x+r.positions[(j*N+i)*3+k]);
  for(let j=1;j<=grid+1;j++){
    const av=v(a,grid+1,j), bv=v(b,1,j);
    assert.ok(Math.hypot(...av.map((x,i)=>x-bv[i]))<0.03);
  }
  const tile=detailTile([1,0.05,0.2]), c=emit(tile.face,tile.ix,tile.iy);
  const coord=(i,within)=>-1+2*(i+within)/n;
  const point=faceDir(tile.face,coord(tile.ix,.5),coord(tile.iy,.5));
  const world=r=>body.center.map((x,i)=>x+point[i]*r);
  const h=terrainHeight(...point,profile,radius_m), worldMesh=v(c,grid/2+1,grid/2+1);
  assert.ok(Math.abs(Math.hypot(...worldMesh)-radius_m-h)<0.03);
  const hit=sweepSurface(world(radius_m+200_000),world(radius_m-200_000),[body]);
  assert.equal(hit.body,body);
  assert.ok(Math.abs(Math.hypot(...hit.position.map((x,i)=>x-body.center[i]))-(radius_m+h))<.05);
  assert.notEqual(h,0);
  assert.deepEqual(rockyTerrain(p,42),profile.terrain);
  assert.equal(rockyTerrain({...p,kind:'gas'},42),null);
});
