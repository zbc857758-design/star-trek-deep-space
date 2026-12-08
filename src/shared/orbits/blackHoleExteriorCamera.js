const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const norm=a=>Math.hypot(...a);
const scale=(a,s)=>a.map(x=>x*s);
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const isVector=x=>Array.isArray(x)&&x.length===3&&Array.from(x).every(Number.isFinite);
function unit(v) {
  const n=norm(v);
  if(!(n>1e-9))throw new RangeError('Degenerate optical basis');
  return scale(v,1/n);
}

/** Transform the real ship camera into the tracer's radial/azimuthal frame.
 * Inputs are scene vectors; mass/scene distance conversion is performed by
 * the caller. Keeping sky azimuth distinct makes rotating cameras see one sky.
 */
export function exteriorOpticalCamera({relativePosition,rotationAxis,forward,right,up}) {
  if (![relativePosition,rotationAxis,forward,right,up].every(isVector))throw new TypeError('Expected finite camera vectors');
  const radial=unit(relativePosition), axis=unit(rotationAxis);
  const cosine=Math.max(-1,Math.min(1,dot(radial,axis)));
  const inclination_rad=Math.acos(cosine);
  if(inclination_rad<.009||inclination_rad>Math.PI-.009)return null; // explicit polar limit
  const equator=unit(sub(radial,scale(axis,cosine)));
  const east=cross(axis,equator);
  const baseline=Math.abs(axis[0])<.9 ? [1,0,0] : [0,0,1];
  const ref=unit(sub(baseline,scale(axis,dot(axis,baseline))));
  const azimuth_rad=Math.atan2(dot(equator,cross(axis,ref)),dot(equator,ref));
  const toTracer=v=>[dot(v,equator),dot(v,east),dot(v,axis)];
  return {inclination_rad,azimuth_rad,forward:toTracer(unit(forward)),right:toTracer(unit(right)),up:toTracer(unit(up)),
    tracerX:equator,tracerY:east,tracerZ:axis};
}

/** Rows mapping a current image ray [x*tanHalfH, y*tanHalfV, 1] into the old basis. */
export function rotationReprojection(current,previous) {
  return [previous.right,previous.up,previous.forward]
    .map(axis=>[dot(axis,current.right),dot(axis,current.up),dot(axis,current.forward)]);
}
export function reprojectSample(rows,cameraTangent,oldTangent,[x,y]) {
  const v=[(2*x-1)*cameraTangent[0],(2*y-1)*cameraTangent[1],1];
  const old=rows.map(a=>dot(a,v));
  if(old[2]<=1e-5)return null;
  return [old[0]/old[2]/oldTangent[0]/2+.5,old[1]/old[2]/oldTangent[1]/2+.5];
}

// Redistribute a fixed ray budget toward the projected hole, without reducing
// overscan. Each axis still maps [-1,1] bijectively onto the full image.
export function exteriorRayDensity(view, tangent, enabled) {
  const toward=[-Math.sin(view.inclination_rad),0,-Math.cos(view.inclination_rad)];
  const z=dot(view.forward,toward);
  return [view.right,view.up].map((axis,i)=>{
    const projected=dot(axis,toward)/(z*tangent[i]);
    if(!enabled || z<=0 || !Number.isFinite(projected) || Math.abs(projected)>.93) return [0,0,1,1];
    const center=Math.min(.64,Math.max(-.64,projected));
    const radius=.30, inside=1.62, outside=(1-radius*inside)/(1-radius);
    return [center-radius,center+radius,outside,inside];
  });
}
export function rayDensitySample(x,[lo,hi,outside,inside]) {
  return (x+1)*outside + Math.min(hi-lo,Math.max(0,x-lo))*(inside-outside)-1;
}
export function rayDensityDirection(x,[lo,hi,outside,inside]) {
  const a=(lo+1)*outside-1, b=a+(hi-lo)*inside;
  return -1+(x+1)/outside + Math.min(b-a,Math.max(0,x-a))*(1/inside-1/outside);
}

// A circular cone around the lens can still be safe when the new view's
// central rectangle is not. Frustum plane tests avoid projecting through z=0.
export function canReprojectLensCore({toward,current,previous,currentTangent,previousTangent,coreSlope}) {
  const sinRadius=coreSlope/Math.hypot(1,coreSlope);
  const clearances=(basis,[x,y])=>{
    const f=dot(toward,basis.forward), r=dot(toward,basis.right), u=dot(toward,basis.up);
    return [(x*f-Math.abs(r))/Math.hypot(1,x),(y*f-Math.abs(u))/Math.hypot(1,y)];
  };
  return dot(toward,current.forward)>0 &&
    clearances(current,currentTangent).every(x=>x>=-sinRadius) &&
    clearances(previous,previousTangent.map(x=>.91*x)).every(x=>x>sinRadius);
}
