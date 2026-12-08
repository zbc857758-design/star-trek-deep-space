import { galaxySummary, galaxySystem, GALAXY_SCHEMA } from './generation.js';
import { generatePlanetProfile } from './planetProfile.js';
import { orbitalWeatherProfile } from './orbitalWeather.js';
import { rockyTerrain } from './rockTerrain.js';
import { surveySite } from '../exploration/generator.js';

const ADDRESS=Object.freeze([2,0,0]);
const PLANET_TYPES=Object.freeze({
  rock:{color:0xba8673,gravity_surface:4.4}, ice:{color:0x85b9df,gravity_surface:2.6},
  gas:{color:0xd0b289,gravity_surface:12},
});
const AXES=[[1,0,0],[0,0,1],[-1,0,0],[0,0,-1]];
const shift=(p,d)=>p.map((x,i)=>x+d[i]);
const gate=(id,name,orbitPos_m)=>({id,name,orbitPos_m,arrival_m:150_000});

export function firstGalaxySummary(universe) {
  const catalog=galaxySummary(universe,ADDRESS,0,GALAXY_SCHEMA);
  const position=shift(surveySite(universe).orbitPos_m,[167_000_000,-55_000_000,93_000_000]);
  return {...catalog,departure:gate(catalog.id+'/out',catalog.name+' · 银河星系航点',position)};
}

// Server/main derives evidence on demand, never in the chart/scene payload.
export function firstGalaxyPlanetProfile(universe,id) {
  const system=galaxySystem(universe,ADDRESS);
  const planet=system.planets.find(p=>p.id===id);
  return generatePlanetProfile({planet,star:system.star,seed:universe.seed});
}

/** Static regional render positions for this first flight slice, not moving orbits. */
export function firstGalaxyLane(universe, liveOrbit) {
  const summary=firstGalaxySummary(universe), model=galaxySystem(universe,ADDRESS,0,GALAXY_SCHEMA);
  const planets=model.planets.map(planet=>({
    ...PLANET_TYPES[planet.kind],kind:planet.kind,id:planet.id,name:summary.name+' · '+planet.name,radius_m:planet.radius_m,
    orbitPos_m:AXES[Math.floor(planet.orbit.phase_mdeg/90_000)].map(n=>n*planet.orbit.axis_m || 0),
  }));
  if (liveOrbit?.bodyId===planets[1].id) {
    planets[1].liveOrbit=liveOrbit.elements;
  }
  for (let i=0;i<planets.length;i++){
    const p=planets[i];
    if(p.kind!=='rock')continue;
    p.terrain=rockyTerrain(p,universe.seed);
    const weather=orbitalWeatherProfile(p,model.star,model.planets[i].orbit.axis_m,universe.seed,model.planets[i].orbit);
    if(weather)p.orbitalWeather=weather;
  }
  const planet=planets[0], offset=planet.radius_m+11_000_000;
  return {...summary,weatherEpoch_s:liveOrbit?.elements?.epoch_s ?? null,planet,planets,derivedGalaxy:true,star:[0,0,0],starRadius_m:model.star.radius_m,
    chartSpan_m:Math.max(...model.planets.map(p=>p.orbit.apoapsis_m))*2.9,
    arrival:shift(planet.orbitPos_m,[0,offset,2_000_000]),
    returnGate:gate(summary.id+'/home','返回太阳系航点',shift(planet.orbitPos_m,[0,offset+12_000_000,9_000_000])),
    homeArrival:shift(summary.departure.orbitPos_m,[1_700_000,1_000_000,0]),
  };
}
