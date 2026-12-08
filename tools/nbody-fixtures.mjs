// Normalized Newtonian reference fixtures. These are NOT generated star-map addresses.
export const body = (id,mass,position,velocity)=>({id,mass,position,velocity});
export const figureEight = () => [
  body('1',1,[.97000436,-.24308753,0],[.93240737/2,.86473146/2,0]),
  body('2',1,[-.97000436,.24308753,0],[.93240737/2,.86473146/2,0]),
  body('3',1,[0,0,0],[-.93240737,-.86473146,0]),
];
export const burrau = () => [body('light',3,[0,4,0],[0,0,0]),
  body('middle',4,[3,0,0],[0,0,0]),body('heavy',5,[0,0,0],[0,0,0])];
export function sevenRing() {
  const count=7,mass=0.3,radius=2;
  // Sum all radial force components for a regular equal-mass 7-gon.
  let acceleration=0;
  for (let k=1;k<count;k++) {
    const angle=2*Math.PI*k/count;
    const chord=2*radius*Math.sin(angle/2);
    acceleration+=mass*radius*(1-Math.cos(angle))/chord**3;
  }
  const omega=Math.sqrt(acceleration/radius);
  const bodies=Array.from({length:count},(_,i)=>{
    const phase=2*Math.PI*i/count;
    return body('s'+i,mass,[radius*Math.cos(phase),radius*Math.sin(phase),0],
      [-radius*omega*Math.sin(phase),radius*omega*Math.cos(phase),0]);
  });
  return {bodies,omega};
}
export const settings=(end,opts={})=>({
  end, intervals: 128, maxStep:Math.min(.08,end), minStep:1e-11,minSeparation:2e-7,G:1,
  relativeTolerance:1e-11,positionTolerance:1e-12,velocityTolerance:1e-12,
  maxEvaluations:1_750_000, ...opts,
});
const hypot=v=>Math.hypot(...v);
export const difference=(a,b)=>hypot(a.map((x,i)=>x-b[i]));
const sub=(x,y)=>x.map((v,i)=>v-y[i]);
/** Specific two-cluster energy and receding radial speed; a finite-time diagnostic. */
export function burrauOutcome(state) {
  const l=state.slice(0,3),m=state.slice(6,9),h=state.slice(12,15);
  const lv=state.slice(3,6),mv=state.slice(9,12),hv=state.slice(15,18);
  const relative=l.map((x,i)=>x-(4*m[i]+5*h[i])/9);
  const speed=lv.map((x,i)=>x-(4*mv[i]+5*hv[i])/9);
  const distance=hypot(relative);
  return {distance, separationBinary:hypot(sub(m,h)),
    outwardSpeed:relative.reduce((u,x,i)=>u+x*speed[i],0)/distance,
    escapeEnergy:0.5*hypot(speed)**2-12/distance,
    binaryEnergy:0.5*hypot(sub(mv,hv))**2-9/hypot(sub(m,h))};
}
