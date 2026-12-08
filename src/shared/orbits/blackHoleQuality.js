// Ray budgets, not settings for the foreground renderer or for the optical scope.
export const EXTERIOR_DETAIL_PIXELS=840*472;
export const EXTERIOR_PREVIEW_PIXELS=420*236;
const TURN_THRESHOLD=Math.cos(1.5*Math.PI/180);
const SETTLE_ms=220;
export const DETAIL_GUARD_ms=5400;

// A coarse frame is useful only for recovery. Don't present it over usable
// detail with matching optics/style, even if it was queued during a swing.
export function canKeepExteriorDetail({tier,age_ms,coverage,matchingStyle}) {
  return tier==='detail' && age_ms>=0 && age_ms<DETAIL_GUARD_ms && coverage && matchingStyle;
}
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);

export function makeExteriorRayQuality() {
  let anchor=null, lastMotion=-Infinity;
  return {
    choose({now,world,tangent,aspect,hasCoverage,keepDetail=false,refreshDetail=false}) {
      if(!anchor || dot(world.forward,anchor.world.forward)<TURN_THRESHOLD ||
          dot(world.up,anchor.world.up)<TURN_THRESHOLD ||
          Math.abs(tangent/anchor.tangent-1)>.035 ||
          Math.abs(aspect/anchor.aspect-1)>.035) {
        anchor={world,tangent,aspect};
        lastMotion=now;
      }
      if(!hasCoverage)return 'preview';
      if(now-lastMotion>=SETTLE_ms)return 'detail';
      return keepDetail?'hold':refreshDetail?'detail':'preview';
    },
    reset(){anchor=null;lastMotion=-Infinity;},
  };
}

export function exteriorTextureSize(width,height,pixelBudget) {
  const k=Math.min(1,Math.sqrt(pixelBudget/(width*height)));
  return [Math.max(1,Math.floor(width*k)),Math.max(1,Math.floor(height*k))];
}
