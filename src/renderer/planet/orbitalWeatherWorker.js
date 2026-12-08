import { weatherFrame } from '../../shared/galaxy/orbitalWeather.js';
self.onmessage=({data:{profile,step,seasonTime_s}})=>{
  const result=weatherFrame(profile,step,seasonTime_s);
  self.postMessage({step,seasonTime_s,...result},[result.rgba.buffer]);
};
