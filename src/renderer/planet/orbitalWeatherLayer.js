import { DataTexture,LinearFilter,RepeatWrapping,Mesh,SphereGeometry,MeshLambertMaterial } from 'three';
import { WEATHER,maySimulateWeather } from '../../shared/galaxy/orbitalWeather.js';

export function createOrbitalWeatherLayer(scene,{spawn=()=>new Worker(new URL('./orbitalWeatherWorker.js',import.meta.url),{type:'module'})}={}) {
  const lastStep=new Map(); // only already viewed planets in the local system
  let active=null, worker=null, mesh=null, tex=null, pending=false, ready=null, last=-Infinity, climate=null, phaseTime=null, errored=false;
  let starts=0, frames=0, released=0, changed=0;
  function stop(reset=false){
    if(worker)worker.terminate();
    if(mesh){scene.remove(mesh);mesh.geometry.dispose();mesh.material.dispose();tex.dispose();released++;}
    active=null;worker=null;mesh=null;tex=null;pending=false;ready=null;last=-Infinity;climate=null;phaseTime=null;errored=false;
    if(reset)lastStep.clear();
  }
  function update({planet,position,velocity,flight,now,camera,seasonTime_s}) {
    if(!maySimulateWeather(planet,position,velocity,flight)) {if(active)stop();return;}
    if(active!==planet.id){stop();active=planet.id;}
    if(ready){
      if(!mesh){
        tex=new DataTexture(ready.rgba,WEATHER.width,WEATHER.height);
        tex.minFilter=tex.magFilter=LinearFilter;
        tex.wrapS=RepeatWrapping;
        mesh=new Mesh(new SphereGeometry(planet.radius_m+WEATHER.cloudAltitude_m,48,32),
          new MeshLambertMaterial({map:tex,color:0xf4f7ff,transparent:true,depthWrite:false,opacity:.9}));
        mesh.name='p1-orbital-weather-shell';scene.add(mesh);
      } else {
        const prev=tex.image.data;
        if(prev.some((n,i)=>n!==ready.rgba[i]))changed++;
        tex.image.data=ready.rgba;
      }
      tex.needsUpdate=true;climate=ready.climate;phaseTime=ready.seasonTime_s;
      lastStep.set(active,ready.step);
      frames++;ready=null;
    }
    if(mesh)mesh.position.set(...planet.orbitPos_m).sub(camera);
    if(errored || pending || now-last<WEATHER.step_ms) return;
    try{
      if(!worker){worker=spawn();starts++;}
      const w=worker, step=(lastStep.get(active)??-1)+1;
      w.onmessage=({data})=>{if(worker===w && data.step===step){pending=false;ready=data;}};
      w.onerror=()=>{if(worker===w){worker=null;pending=false;errored=true;w.terminate();}};
      w.postMessage({profile:planet.orbitalWeather,step,seasonTime_s});
      pending=true;last=now;
    }catch{if(worker)worker.terminate();worker=null;errored=true;pending=false;}
  }
  const stats=()=>({starts,frames,changed,released,worker:worker?1:0,resident:mesh?1:0,climate,seasonTime_s:phaseTime??undefined,planetId:active,step:lastStep.get(active) ?? null});
  return {update,stop,stats};
}
