// Small deterministic physical and civilization model. This is a game catalog,
// not an atmosphere integration or a change to any existing orbit/collision radius.
const LUMINOSITY={M:.025,K:.32,G:1,F:3.2};
const HABITATS=['surface','subsurface-ocean','deep-crust','cloud-layer'];
export const PLANET_CLASS=Object.freeze({
  M:'温带岩质（M 级）', hot:'高温岩质', barren:'干燥岩质',
  ice:'冰质', 'ocean-ice':'冰壳海洋', giant:'气态巨行星',
});
export const FIELDS=Object.freeze(['mathematics','energy','propulsion','comms','bioscience']);
const rand=(key,label)=>{
  let h=0x811c9dc5;
  for(const c of `profile-v1/${key}/${label}`)h=Math.imul(h^c.charCodeAt(0),0x01000193);
  h=Math.imul(h^(h>>>16),0x7feb352d);
  h=Math.imul(h^(h>>>15),0x846ca68b);
  return ((h^(h>>>16))>>>0)/2**32;
};
const choice=(r,a)=>a[Math.floor(r*a.length)];
export function generatePlanetProfile({planet,star,seed}) {
  if(!planet||!Object.hasOwn(LUMINOSITY,star?.kind)||!Number.isFinite(planet.orbit?.axis_m)||planet.orbit.axis_m<=0)return null;
  const r=k=>rand(`${seed}/${planet.id}`,k);
  // Normalize flux in the game's authored habitable band. This is a calibrated
  // compressed-scale model, not use of game metres as physical AU.
  const reference_m=Math.sqrt(star.habitableInner_m*star.habitableOuter_m);
  const flux=(reference_m/planet.orbit.axis_m)**2;
  const kind=planet.kind, giant=kind==='gas', ice=kind==='ice';
  const inside=planet.orbit.axis_m>=star.habitableInner_m&&planet.orbit.axis_m<=star.habitableOuter_m;
  const liquidWater=kind==='rock'&&inside&&r('liquid-water')<.72;
  const oceanIce=ice&&flux<.85&&r('internal-heat')<.45;
  const air=liquidWater?'nitrogen-oxygen':giant?'hydrogen-helium':r('air')<.45?'carbon-dioxide':'trace';
  const pressure_kPa=giant?100:air==='trace'?Math.round(r('pressure')*8):air==='nitrogen-oxygen'?58+Math.round(r('pressure')*63):14+Math.round(r('pressure')*150);
  const albedo=giant?.48:ice?.58:liquidWater?.3:.18+r('albedo')*.2;
  const equilibrium=278.5*Math.pow(flux*(1-albedo),.25);
  const mean=liquidWater?Math.max(275,Math.min(304,equilibrium+32)):equilibrium+(pressure_kPa>10&&!giant?Math.min(88,pressure_kPa*.37):0);
  const swing=giant?null:Math.round((liquidWater?12:30)+95/(1+pressure_kPa/11)+r('thermal-inertia')*17);
  const classId=giant?'giant':ice?(oceanIce?'ocean-ice':'ice'):liquidWater?'M':mean>320?'hot':'barren';
  const environment={classId,air,pressure_kPa,mean_K:Math.round(mean),dayNight_K:swing,
    water:liquidWater?'surface':oceanIce?'subsurface':ice?'ice':'unconfirmed',
    stellarFlux_milli:Math.round(flux*1000)};
  const habitat=liquidWater?HABITATS[0]:oceanIce?HABITATS[1]:giant&&mean>=160&&mean<=370?HABITATS[3]:!giant&&r('crust-fluid')<.18?HABITATS[2]:null;
  // Rare non-M environments are speculative fiction; the habitat still has to
  // exist. No independent global tech level: theory can lag inherited equipment.
  const odds=habitat==='surface'?.20:habitat==='subsurface-ocean'?.065:habitat==='cloud-layer'?.025:habitat==='deep-crust'?.027:0;
  if(r('civilization')>=odds)return {environment,civilization:null};
  const tech=Object.fromEntries(FIELDS.map(field=>[field,Math.floor(r('tech/'+field)*6)]));
  if(habitat==='subsurface-ocean'||habitat==='deep-crust')tech.propulsion=Math.min(2,tech.propulsion);
  const preserved=r('archives')<.15;
  if(preserved){tech.mathematics=0;tech.energy=Math.max(4,tech.energy);}
  const stance=choice(r('stance'),['guarded','curious','non-interference']);
  const signal=tech.propulsion>=3&&tech.comms>=2&&r('beacon')<(.18+.12*(tech.propulsion-3));
  return {environment,civilization:{habitat,tech,stance,signal,
    observation:preserved?'inherited-infrastructure':habitat==='subsurface-ocean'?'tidal-pulse':habitat==='cloud-layer'?'pressure-band-colonies':null}};
}
// An orbital survey reports evidence, not an identity or completed contact.
export function planetSurveyEvidence(profile){
  return profile?.civilization ? (profile.civilization.signal?'orbital-transmissions':'structured-patterns') : 'no-confirmed-signals';
}
