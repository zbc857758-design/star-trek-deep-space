import { BufferGeometry,BufferAttribute,Mesh,MeshStandardMaterial } from 'three';
import { detailGate,detailTile } from '../../shared/galaxy/terrainDetailPolicy.js';

// No workers, textures, or terrain buffers exist until the demand gate admits
// a local tile. One worker, one posted job, one reply, one resident GPU mesh.
export function createLocalTerrainDetail(scene,{spawn=()=>new Worker(new URL('./terrainWorker.js',import.meta.url),{type:'module'})}={}) {
  let gate=null,worker=null,pending=null,ready=null,mesh=null,settled=null,wanted=null,failed=null;
  const counts={starts:0,completed:0,cancelled:0,evicted:0,errors:0,lastBuild_ms:0,peakBytes:0};
  const same=(a,b)=>a?.key===b?.key;
  function removeMesh(){
    if(!mesh)return;
    scene.remove(mesh);mesh.geometry.dispose();mesh.material.dispose();
    mesh=null;settled=null;counts.evicted++;
  }
  function stop(){
    gate=null; wanted=null; failed=null;
    if(pending)counts.cancelled++;
    pending=null;ready=null;
    if(worker){worker.terminate();worker=null;}
    removeMesh();
  }
  function begin(task) {
    failed=null;
    try{
      const w=worker ?? (worker=spawn());
      pending=task;
      w.onmessage=({data:r})=>{
        if (worker!==w || pending!==task || r?.key!==task.key) return;
        pending=null;
        if(same(wanted,task)) ready={...r,task};
      };
      w.onerror=()=>{
        if(worker!==w || pending!==task)return;
        counts.errors++;failed=task.key;pending=null;worker=null;
        w.terminate();
      };
      w.postMessage(task.message);
      counts.starts++;
    } catch {
      counts.errors++;failed=task.key;pending=null;
      if(worker){worker.terminate();worker=null;}
    }
  }
  function update({body,position,speed_mps,eligible,now,camera}) {
    const relative=body?.profile?.terrain && position.map((x,i)=>x-body.center[i]);
    const id=relative ? body.key : null;
    gate=detailGate(gate,{id,eligible,altitude_m:relative ? Math.hypot(...relative)-body.R : NaN,speed_mps,now});
    if(!gate){stop();return;}
    if(!gate.active){
      if(worker || mesh) {
        const pass=gate;
        stop();
        gate=pass;
      }
      return;
    }
    const tile=detailTile(relative);
    if(!tile){stop();return;}
    const key=id+':'+tile.key;
    wanted={key,message:{...tile,key,id:key,profile:body.profile,uvTiles:1},body};
    if(ready && !same(wanted,ready.task))ready=null;
    if(ready){
      const at=performance.now(), r=ready;ready=null;
      const geo=new BufferGeometry();
      geo.setAttribute('position',new BufferAttribute(r.positions,3));
      geo.setAttribute('normal',new BufferAttribute(r.normals,3));
      geo.setAttribute('color',new BufferAttribute(r.colors,3));
      geo.setIndex(new BufferAttribute(r.indices,1));
      const octets=['positions','normals','colors','indices','uvs','uvGs'].reduce((sum,k)=>sum+(r[k]?.byteLength??0),0);
      counts.peakBytes=Math.max(octets,counts.peakBytes);
      removeMesh();
      mesh=new Mesh(geo,new MeshStandardMaterial({vertexColors:true,roughness:1}));
      mesh.name='p1-near-terrain'; scene.add(mesh);
      settled={key:r.key,origin:r.origin,body:r.task.body,bytes:octets};
      counts.completed++;counts.lastBuild_ms=performance.now()-at;
    }
    if(mesh)mesh.position.set(...settled.origin.map((x,i)=>x+settled.body.center[i])).sub(camera);
    if(!pending && !same(settled,wanted) && failed!==key)begin(wanted);
  }
  function stats(){return {...counts,pending:pending?1:0,buffered:ready?1:0,resident:mesh?1:0,
    worker:worker?1:0,active:!!gate?.active,state:!gate?'idle':!gate.active?'settling':mesh?'visible':failed?'failed':'loading'};}
  return {update,stop,stats};
}
