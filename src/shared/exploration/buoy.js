const TAU = 2*Math.PI;
export const BUOY = Object.freeze({
  suggestedAlt_m:400_000, minAlt_m:220_000, maxAlt_m:850_000, maxEccentricity:0.06,
  deployed:'科学浮标已释放，正在独立绕行。当地星图可追踪。',
  withdrawn:'已取消布放。没有释放浮标，不影响原有航线。',
});
const vec=v=>Array.isArray(v) && v.length===3 && v.every(Number.isFinite);
const add=(v,w)=>v.map((x,i)=>x+w[i]);
const sub=(v,w)=>v.map((x,i)=>x-w[i]);
const scale=(v,k)=>v.map(x=>x*k);
const dot=(v,w)=>v.reduce((sum,x,i)=>sum+x*w[i],0);
const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
const mag=v=>Math.hypot(...v);

export function buoyRequestPosition(region) {
  const radial=sub(region.arrival,region.planet.orbitPos_m);
  return add(region.planet.orbitPos_m,scale(radial,(region.planet.radius_m+480_000)/mag(radial)));
}

/** Infer a local two-body orbit from the ship's actual state at a passive release.
 * The compact receipt retains those state vectors, not client-provided elements.
 */
export function buoyOrbit(planet,p,v,limits=BUOY) {
  if (!planet || !vec(p) || !vec(v)) return null;
  const r0=sub(p,planet.orbitPos_m), r=mag(r0), mu=planet.gravity_surface*planet.radius_m**2;
  if (!Number.isFinite(r) || r<=planet.radius_m || !Number.isFinite(mu) || mu<=0) return null;
  const h=cross(r0,v), L=mag(h);
  const energy=dot(v,v)/2-mu/r;
  if (!(energy<0) || !Number.isFinite(L) || L<1) return null;
  const a=-mu/(2*energy), radial=scale(r0,1/r);
  const ecc=sub(scale(cross(v,h),1/mu),radial), e=mag(ecc);
  if (!(e<=limits.maxEccentricity)) return null;
  const low=a*(1-e)-planet.radius_m, high=a*(1+e)-planet.radius_m;
  if (!(low>=limits.minAlt_m && high<=limits.maxAlt_m)) return null;
  const normal=scale(h,1/L), e1=e>1e-10 ? scale(ecc,1/e) : radial;
  const e2=cross(normal,e1), b=a*Math.sqrt(1-e*e);
  const E=Math.atan2(dot(r0,e2)/b,dot(r0,e1)/a+e);
  return {a,b,e,e1,e2,low,high,m0:E-e*Math.sin(E),omega:Math.sqrt(mu/a**3)};
}
export function validBuoyReceipt(planet,release) {
  return Number.isSafeInteger(release?.epoch_ms) && release.epoch_ms>0
    && !!buoyOrbit(planet,release.position,release.velocity);
}
export function buoySignal(site,planet,release,time_ms) {
  if (!Number.isSafeInteger(release?.epoch_ms) || !Number.isFinite(time_ms)) return null;
  const o=buoyOrbit(planet,release.position,release.velocity);
  if (!o) return null;
  const m=(o.m0+o.omega*Math.max(0,time_ms-release.epoch_ms)/1000)%TAU;
  let E=m;
  for(let i=0;i<6;i++) E-=(E-o.e*Math.sin(E)-m)/(1-o.e*Math.cos(E));
  const r=add(scale(o.e1,o.a*(Math.cos(E)-o.e)),scale(o.e2,o.b*Math.sin(E)));
  return {id:site.id+'-orbiter',name:'科学浮标 · 在轨',
    orbitPos_m:add(planet.orbitPos_m,r),arrival_m:150_000,buoy:true};
}
