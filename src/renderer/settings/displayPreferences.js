export const HUD_SCALES=Object.freeze([100,115,130,150]);
export const HUD_KEY='trek.ui.scale.v1';
const normalize=value=>HUD_SCALES.includes(Number(value))?Number(value):100;
export function bindDisplayPreferences({root,scale,toggle,api,storage}){
  const apply=value=>{
    const size=normalize(value);
    root.style.setProperty('--hud-user-scale',String(size/100));
    if(scale)scale.value=String(size);
    return size;
  };
  let initial=100;
  try{initial=storage?.getItem(HUD_KEY);}catch{}
  apply(initial);
  scale?.addEventListener('change',()=>{
    const size=apply(scale.value);
    try{storage?.setItem(HUD_KEY,String(size));}catch{}
  });
  if(toggle){
    toggle.disabled=!api?.toggleFullscreen;
    toggle.addEventListener('click',async()=>{
      toggle.disabled=true;
      try{
        const result=await api.toggleFullscreen();
        if(result?.ok)toggle.dataset.displayFullscreen=String(result.fullscreen);
      }catch{}finally{toggle.disabled=false;}
    });
  }
  return {reset:()=>{apply(100);try{storage?.removeItem(HUD_KEY);}catch{}}};
}
