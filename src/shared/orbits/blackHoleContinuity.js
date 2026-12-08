export const NEAR_LENS_BLEND_START_RG=320;
export const NEAR_LENS_LIMIT_RG=400;
const smooth=(lo,hi,x)=>{
  const t=Math.max(0,Math.min(1,(x-lo)/(hi-lo)));
  return t*t*(3-2*t);
};

/** Transition in angular space, independent of the game's geometry far plane.
 * At subpixel size fade unresolved irradiance rather than pinning a fixed icon.
 */
export function blackHoleContinuity({distanceRg,verticalFov,height}){
  if(!Number.isFinite(distanceRg)||distanceRg<=0||!Number.isFinite(verticalFov)
    ||verticalFov<=0||verticalFov>=Math.PI||!(height>0))return {detail:0,visibility:0,shadowPixels:0};
  const shadowPixels=5.2/distanceRg*height/(2*Math.tan(verticalFov/2));
  return {detail:1-smooth(NEAR_LENS_BLEND_START_RG,NEAR_LENS_LIMIT_RG,distanceRg),
    visibility:smooth(.20,.85,shadowPixels),shadowPixels};
}
