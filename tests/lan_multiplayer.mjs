import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { Scene,Vector3,Quaternion } from 'three';
import { makeRelay } from '../src/multiplayer/relay.js';
import { makeClient } from '../src/multiplayer/client.js';
import { relayEndpoint,TTL,VERSION,readPose } from '../src/multiplayer/protocol.js';
import { createLanPeers,flightPhase } from '../src/renderer/lanPeers.js';

test('two network peers share position and orientation, with world isolation and expiry', async t=>{
  let now=12345;
  const {server,secret:code}=makeRelay({now:()=>now});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const url='http://127.0.0.1:'+server.address().port;
  const a=randomUUID(), b=randomUUID();
  const first=makeClient({url,code,id:a}), second=makeClient({url,code,id:b});
  const bad=makeClient({url,code:'0'.repeat(24),id:randomUUID()});
  const poseA={p:[193000012345.67,-57,3],q:[0,0,0,1],length:23, ship:'danube',name:'多瑙河号',phase:'warp',target:'moon'};
  const poseB={p:[193000012400.67,700,-17],q:[0,0,1,0],length:64,ship:'galaxy',name:'企业号',phase:'arrived',target:'mars'};
  const world='earth';
  assert.deepEqual(await first({world,pose:poseA}),[]);
  assert.deepEqual(await second({world,pose:poseB}),[{id:a,pose:poseA}]);
  assert.deepEqual(await first({world,pose:poseA}),[{id:b,pose:poseB}]);
  assert.equal(await bad({world,pose:poseA}),null);
  const invalid=await fetch(relayEndpoint(url),{
    method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+code},
    body:JSON.stringify({v:VERSION,id:b,world,pose:{...poseB,q:[0,0,0,0]}}),
  });
  assert.equal(invalid.status,400);
  assert.deepEqual(await second({world:'moon',pose:poseB}),[]);
  assert.deepEqual(await first({world,pose:poseA}),[]);
  await second({world,pose:poseB});
  now+=TTL+1;
  assert.deepEqual(await first({world,pose:poseA}),[]);
});

test('client accepts only explicit local room endpoints and does not follow redirects',async()=>{
  for(const u of ['https://127.0.0.1:3765','http://8.8.8.8:3765','http://example.com:3765',
    'http://x@y:3765','http://127.0.0.1:3765/?redirect=1']) assert.equal(relayEndpoint(u),null);
  assert.equal(relayEndpoint('http://192.168.1.5:3765'),'http://192.168.1.5:3765/v2/state');
  let request;
  const send=makeClient({url:'http://127.0.0.1:3765',code:'a'.repeat(24),id:randomUUID(),
    fetcher:async(_url,options)=>{request=options;return new Response('',{status:302});}});
  assert.equal(await send({world:'earth',pose:{p:[1,2,3],q:[0,0,0,1],length:23,ship:'danube',name:'多瑙河号',phase:'idle',target:null}}),null);
  assert.equal(request.redirect,'error');
});

test('flight overlay renders a camera-relative marker and cleans up', async t=>{
  const label={style:{},setAttribute(){},remove(){this.removed=true;}};
  t.mock.method(Date,'now',()=>0);
  const restore=Object.getOwnPropertyDescriptor(globalThis,'document');
  globalThis.document={createElement:()=>label,body:{append(){}}};
  t.after(()=>{if(restore)Object.defineProperty(globalThis,'document',restore);else delete globalThis.document;});
  const scene=new Scene();
  const q=new Quaternion();
  const a=1e11;
  const data={length:23,ship:'danube',name:'多瑙河号',phase:'warp',target:'moon'};
  const room=createLanPeers(scene,async()=>[{id:randomUUID(),pose:{p:[a+10,22,15],q:[0,0,0,1],...data}}]);
  room.frame(0.017,[a,0,0],q,data,new Vector3(a,20,5));
  await new Promise(resolve=>setImmediate(resolve));
  room.frame(0.017,[a,0,0],q,data,new Vector3(a,20,5));
  assert.equal(scene.children.length,1);
  assert.deepEqual(scene.children[0].position.toArray(),[10,2,10]);
  assert.match(label.textContent,/1 人/);
  assert.equal(room.roster()[0].pose.target,'moon');
  room.dispose();
  assert.equal(scene.children.length,0);
  assert.equal(label.removed,true);
});

test('room probe checks version, password and exact scene before launching', async t=>{
  const {server,secret}=makeRelay({world:'scene-a'});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const url='http://127.0.0.1:'+server.address().port;
  const player=makeClient({url,code:secret,id:randomUUID()});
  const bad=makeClient({url,code:'0'.repeat(24),id:randomUUID()});
  const pose={p:[1,2,3],q:[0,0,0,1],length:23,ship:'danube',name:'多瑙河号',phase:'idle',target:null};
  assert.equal(await player.check('scene-a'),'');
  assert.match(await player.check('scene-b'),/场景不同/);
  assert.match(await bad.check('scene-a'),/口令/);
  assert.equal(await player({world:'scene-b',pose}),null);
  assert.deepEqual(await player({world:'scene-a',pose}),[]);
});

test('invalid map metadata is rejected; local warp phases are ordered',()=>{
  const pose={p:[1,2,3],q:[0,0,0,1],length:23,ship:'danube',name:'多瑙河号',phase:'idle',target:null};
  assert.equal(readPose({...pose,ship:'../index.html'}),null);
  assert.equal(readPose({...pose,ship:'Defiant'}).ship,'Defiant');
  assert.equal(readPose({...pose,target:'__proto__'}),null);
  assert.equal(readPose({...pose,phase:'untrusted'}),null);
  assert.equal(flightPhase({pending:true,navState:'aligning'}),'engaging');
  assert.equal(flightPhase({warp:true,navState:'arriving'}),'arriving');
  assert.equal(flightPhase({navState:'arrived'}),'arrived');
});
