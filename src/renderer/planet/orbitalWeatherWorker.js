import { weatherFrame } from '../../shared/galaxy/orbitalWeather.js';
self.onmessage=({data:{profile,step}})=>{
  const result=weatherFrame(profile,step);
  self.postMessage({step,...result},[result.rgba.buffer]);
};
