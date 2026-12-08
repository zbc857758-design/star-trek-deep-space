import {buildOrbitalRockMap,ORBITAL_ROCK_MAP} from '../../shared/galaxy/orbitalRock.js';

self.addEventListener('message',({data})=>{
  const [width,height]=ORBITAL_ROCK_MAP.close;
  const pixels=buildOrbitalRockMap(data,width,height);
  self.postMessage(pixels,[pixels.buffer]);
});
