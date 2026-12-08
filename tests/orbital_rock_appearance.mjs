import test from 'node:test';
import assert from 'node:assert/strict';
import {MeshStandardMaterial} from 'three';
import {frontierSystem,neighborSystem} from '../src/shared/exploration/generator.js';
import {firstGalaxyLane} from '../src/shared/galaxy/firstLane.js';
import {buildOrbitalRockMap,canRefineOrbitalRock,orbitalRockSpec,ORBITAL_ROCK_MAP,rockSampler} from '../src/shared/galaxy/orbitalRock.js';
import {createOrbitalRockAppearance} from '../src/renderer/planet/orbitalRockAppearance.js';

const universe={namespace:'12345678-1234-4234-9234-123456789abc',seed:182,generation:1};
const neighbor=neighborSystem(universe),frontier=frontierSystem(universe);
const spec=orbitalRockSpec(neighbor.planet,neighbor);

test('legacy screenshot planet and frontier receive deterministic rock profiles; non-rocks do not',()=>{
  assert.ok(spec);
  assert.deepEqual(orbitalRockSpec(neighborSystem(universe).planet,neighbor),spec);
  assert.notEqual(orbitalRockSpec(frontier.planet,frontier).seed,spec.seed);
  const galaxy=firstGalaxyLane(universe);
  for(const p of galaxy.planets)assert.equal(!!orbitalRockSpec(p,galaxy),p.kind==='rock');
  assert.equal(orbitalRockSpec({id:'gas',kind:'gas'},neighbor),null);
  assert.equal(orbitalRockSpec({id:'black-hole',kind:'black-hole'},neighbor),null);
});

test('orbital albedo is repeatable, has visible broad regions and no longitude edge',()=>{
  const [w,h]=ORBITAL_ROCK_MAP.coarse, pixels=buildOrbitalRockMap(spec,w,h);
  assert.deepEqual(pixels,buildOrbitalRockMap(spec,w,h));
  assert.notDeepEqual(pixels,buildOrbitalRockMap({...spec,seed:spec.seed+1},w,h));
  const colors=new Set();
  let min=255,max=0;
  for(let i=0;i<pixels.length;i+=4){
    const r=pixels[i];min=Math.min(min,r);max=Math.max(max,r);
    colors.add((r<<16)+(pixels[i+1]<<8)+pixels[i+2]);
    assert.equal(pixels[i+3],255);
  }
  assert.ok(max-min>55);
  assert.ok(colors.size>500);
  const sample=rockSampler(spec), a=new Uint8Array(4), b=new Uint8Array(4);
  for(const y of [-1,-.7,0,.7,1]){
    const r=Math.sqrt(1-y*y);
    sample(-r,y,0,a,0);
    sample(-r,y,Math.sin(2*Math.PI)*r,b,0);
    assert.deepEqual(a,b);
  }
});

test('close albedo requires sustained slow near-flight, then returns to low-res immediately on flyby',()=>{
  const workers=[];
  const material=new MeshStandardMaterial({color:0xffffff});
  const rock=createOrbitalRockAppearance(spec,material,()=>{
    const job={postMessage:()=>{},terminate(){this.terminated=true;}};
    workers.push(job);return job;
  });
  const initial=material.map;
  const close={distance_m:3_000_000,radius_m:1_700_000,speed_mps:3000,stableFlight:true};
  assert.equal(canRefineOrbitalRock(close),true);
  rock.update({...close,now:0,speed_mps:50_000});
  rock.update({...close,now:500,stableFlight:false});
  rock.update({...close,now:800,distance_m:10_000_000});
  assert.equal(workers.length,0);
  rock.update({...close,now:900});
  rock.update({...close,now:1349});
  assert.equal(workers.length,0);
  rock.update({...close,now:1350});
  assert.equal(workers.length,1);
  rock.update({...close,now:1360,speed_mps:26_000});
  assert.equal(workers[0].terminated,true);
  const [w,h]=ORBITAL_ROCK_MAP.close;
  workers[0].onmessage({data:new Uint8Array(w*h*4)});
  assert.equal(material.map,initial);
  rock.update({...close,now:1400});
  rock.update({...close,now:1850});
  workers[1].onmessage({data:new Uint8Array(w*h*4)});
  assert.equal(material.map.image.width,w);
  assert.deepEqual(rock.stats(),{refinements:1,resident:true,pending:false});
  rock.update({...close,now:1900,distance_m:1e8});
  assert.equal(material.map,initial);
  rock.dispose();
  assert.equal(material.map,null);
});
