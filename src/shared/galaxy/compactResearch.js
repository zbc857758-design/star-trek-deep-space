export const COMPACT_RESEARCH_REWARD=18;
const vector=v=>Array.isArray(v)&&v.length===3&&Array.from(v).every(Number.isFinite);

/** This only validates local single-player evidence, not multiplayer authority. */
export function compactReading(scene,{position,velocity,sublight}={}) {
  if(scene?.previewKind!=='compact'||sublight!==true||!vector(position)||!vector(velocity)||
     Math.hypot(...velocity)>=1200)return null;
  const target=scene.navigation[0].orbitPos_m;
  if(Math.hypot(...position.map((x,i)=>x-target[i]))>=5_000_000)return null;
  const range=Math.hypot(...position)*1024/scene.optics.rg_m;
  if(!(range>38&&range<400))return null;
  return {range_milliRg:Math.round(range*1000),
    signature:scene.optics.spin>0?'kerr':'schwarzschild',disk:scene.optics.feeding>0};
}
