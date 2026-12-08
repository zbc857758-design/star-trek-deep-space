import {DataTexture,LinearFilter,LinearMipmapLinearFilter,RepeatWrapping,SRGBColorSpace} from 'three';
import {buildOrbitalRockMap,canRefineOrbitalRock,ORBITAL_ROCK_MAP} from '../../shared/galaxy/orbitalRock.js';

function texture(pixels,width,height){
  const map=new DataTexture(pixels,width,height);
  map.colorSpace=SRGBColorSpace;map.wrapS=RepeatWrapping;map.anisotropy=8;
  map.generateMipmaps=true;map.minFilter=LinearMipmapLinearFilter;map.magFilter=LinearFilter;
  map.needsUpdate=true;
  return map;
}

/** The coarse global map is not a terrain mesh. One nearby target may refine its albedo;
 * existing near-ground terrain streaming remains separately opt-in.
 */
export function createOrbitalRockAppearance(spec,material,createWorker=()=>new Worker(
  new URL('./orbitalRockMapWorker.js',import.meta.url),{type:'module'})){
  const coarse=texture(buildOrbitalRockMap(spec,...ORBITAL_ROCK_MAP.coarse),...ORBITAL_ROCK_MAP.coarse);
  material.map=coarse;material.color.setHex(0xffffff);
  let fine=null,worker=null,eligibleSince=null,retryAfter=0,refinements=0;
  const cancel=()=>{if(worker){worker.terminate();worker=null;}};
  const releaseFine=()=>{
    if(fine){material.map=coarse;fine.dispose();fine=null;}
  };
  return {
    update({now,...state}){
      if(!canRefineOrbitalRock(state)){
        eligibleSince=null;cancel();releaseFine();
        return;
      }
      eligibleSince??=now;
      if(fine||worker||now<retryAfter||now-eligibleSince<ORBITAL_ROCK_MAP.settle_ms)return;
      try {
        const current=createWorker();worker=current;
        current.onmessage=({data})=>{
          if(worker!==current)return;
          cancel();
          const [w,h]=ORBITAL_ROCK_MAP.close;
          if(!(data instanceof Uint8Array)||data.length!==w*h*4){retryAfter=now+5000;return;}
          fine=texture(data,w,h);material.map=fine;refinements++;
        };
        current.onerror=()=>{if(worker===current){cancel();retryAfter=now+5000;}};
        current.postMessage(spec);
      } catch {cancel();retryAfter=now+5000;}
    },
    stats:()=>({refinements,resident:!!fine,pending:!!worker}),
    dispose(){cancel();releaseFine();coarse.dispose();material.map=null;},
  };
}
