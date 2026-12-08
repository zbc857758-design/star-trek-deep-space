export const FRONTIER_STAR_RADIUS_m=6_000_000;
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const dot=(a,b)=>a.reduce((acc,x,i)=>acc+x*b[i],0);
const length=v=>Math.hypot(...v);
const unit=v=>v.map(x=>x/length(v));
const finiteVec=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));

/** Daylight reference and dark-side guide intentionally share a safe limb. */
export function shadowPlan(system) {
  const {planet,star,arrival}=system;
  const center=planet.orbitPos_m, R=planet.radius_m;
  const toward=unit(sub(star,center)), incoming=sub(arrival,center);
  const tangent=unit(incoming.map((n,i)=>n-dot(incoming,toward)*toward[i]));
  const point=(light,side)=>center.map((n,i)=>n+R*(light*toward[i]+side*tangent[i]));
  return {
    daylight:point(0.8,1.8), shade:point(-1.7,0.52),
    center,radius_m:R,star, minAlt_m:Math.max(250_000,0.25*R),maxAlt_m:1.2*R,
  };
}

/** Full stellar disk must be behind the planet, not just its center. */
export function shadowReading(plan,position){
  if (!finiteVec(position)) return null;
  const toPlanet=sub(plan.center,position), toStar=sub(plan.star,position);
  const r=length(toPlanet), d=length(toStar), altitude_m=r-plan.radius_m;
  const altitudeOK=altitude_m>=plan.minAlt_m && altitude_m<=plan.maxAlt_m;
  if (!Number.isFinite(r) || !Number.isFinite(d) || r<=plan.radius_m || d<=FRONTIER_STAR_RADIUS_m || r>=d) {
    return {altitude_m,altitudeOK,shadowed:false,ready:false};
  }
  const separation=Math.acos(clamp(dot(toPlanet,toStar)/(r*d),-1,1));
  const blocked=Math.asin(plan.radius_m/r)-separation-Math.asin(FRONTIER_STAR_RADIUS_m/d);
  const shadowed=blocked>=0;
  return {altitude_m,altitudeOK,shadowed,ready:altitudeOK&&shadowed};
}

/** Preflight guard for this optional route. Never changes the actual collision model. */
export function shadowRouteClear(plan,from,to) {
  if (!finiteVec(from) || !finiteVec(to)) return false;
  const ray=sub(to,from), relative=sub(from,plan.center), len2=dot(ray,ray);
  const t=len2>0 ? clamp(-dot(relative,ray)/len2,0,1) : 0;
  return length(relative.map((n,i)=>n+t*ray[i]))>=plan.radius_m+130_000;
}
