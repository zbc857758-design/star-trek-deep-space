import { compactScene, nearbyCompactLane } from './compactCatalog.js';
import { galaxyAddress } from './generation.js';
import { surveySite } from '../exploration/generator.js';
import { compileSevenTrack } from './sevenLane.js';
import { NEWTON_G_SI } from '../orbits/kepler.js';
import { blackHoleArtProfile, SOLAR_MASS_kg } from '../orbits/blackHoleArt.js';
import { compileSchwarzschildOrbit, SCHWARZSCHILD_MODEL } from '../orbits/schwarzschild.js';

export const PREVIEW_VERSION=1;
// Match the existing relativistic flight scene distance scale.
const OPTICAL_DISTANCE_SCALE=1024;
export const PREVIEW_CONFIG=Object.freeze({
  compact:null,
  chaos:{slot:11,name:'离弦 · 混沌三星观测区',depart:[-207_000_000,120_000_000,134_000_000],
    arrival:[90_000_000,205_000_000,-22_000_000],home:[112_000_000,223_000_000,18_000_000],chartSpan_m:740_000_000},
  lagrange:{slot:8,name:'三星等边构型',depart:[-83_000_000,108_000_000,-124_000_000],
    arrival:[163_000_000,13_000_000,0],home:[175_000_000,19_000_000,6_000_000],chartSpan_m:495_000_000},
  relativity:{slot:9,name:'弦渊 · 黑洞观测区',depart:[155_000_000,-86_000_000,116_000_000],
    arrival:[0,82_000_000,-331_000_000],home:[40_000_000,92_000_000,-337_000_000],chartSpan_m:820_000_000},
  kerr:{slot:10,name:'隐潮 · 旋转黑洞观测区',depart:[-161_000_000,-107_000_000,-98_000_000],
    arrival:[94_000_000,88_000_000,-496_000_000],home:[141_000_000,102_000_000,-492_000_000],chartSpan_m:1_240_000_000},
});
const gate=(id,name,orbitPos_m,arrival_m=150_000)=>({id,name,orbitPos_m,arrival_m});
const shifted=(a,b)=>a.map((v,i)=>v+b[i]);

export function orbitPreviewLane(universe,kind) {
  if(!Object.hasOwn(PREVIEW_CONFIG,kind))throw new RangeError('Unknown orbit preview');
  if(kind==='compact')return nearbyCompactLane(universe);
  const cfg=PREVIEW_CONFIG[kind], {id}=galaxyAddress(universe.namespace,[2,1,0],cfg.slot);
  const departure=gate(id+'/out',cfg.name+' · 跃迁航点',shifted(surveySite(universe).orbitPos_m,cfg.depart));
  return {id,name:cfg.name,previewKind:kind,departure,arrival:cfg.arrival,
    returnGate:gate(id+'/home','返回太阳系航点',cfg.home),
    homeArrival:shifted(departure.orbitPos_m,[1_700_000,1_000_000,0]),
    chartSpan_m:cfg.chartSpan_m,star:[0,0,0],derivedGalaxy:true,physicsDemo:true};
}

export function orbitPreviewScene(universe,kind,visit,regionalTrack) {
  const lane=orbitPreviewLane(universe,kind),epoch_s=visit.epoch_s;
  if(kind==='compact')return compactScene(universe,lane,epoch_s);
  if(kind==='chaos') {
    const planets=regionalTrack.orbit.ids.map((trackKey,i)=>{
      const radius_m=[695_700,816_400,591_300][i];
      const gravity_surface=NEWTON_G_SI*SOLAR_MASS_kg*regionalTrack.orbit.masses[i]/(regionalTrack.sceneScale**3*radius_m**2);
      return {id:lane.id+'/body/'+trackKey,trackKey,name:['离弦 A','离弦 B','离弦 C · 逃逸伴星'][i],
        kind:'luminous',radius_m,gravity_surface,orbitPos_m:[0,0,0],color:[0xffe7c4,0xe7edff,0xffca9c][i]};
    });
    const navigation=[gate(lane.id+'/observe','离弦安全观测点',[69_000_000,165_000_000,7_000_000],420_000)];
    return {...lane,track:regionalTrack,planets,planet:planets[0],epoch_s,navigation};
  }
  if(kind==='lagrange') {
    const planets=regionalTrack.orbit.ids.map((trackKey,i)=>({
      id:lane.id+'/body/'+trackKey,trackKey,name:'等边三星 '+String(i+1).padStart(2,'0'),
      kind:'luminous',radius_m:i===0?1_600_000:950_000,gravity_surface:10,orbitPos_m:[0,0,0],
      color:[0xfff1d2,0xffd3b2,0xe8edff][i],
    }));
    return {...lane,track:regionalTrack,epoch_s,planets,planet:planets[0]};
  }
  const kerr=kind==='kerr', opticalName=kerr?'隐潮':'弦渊';
  const blackHole={id:lane.id+'/black-hole',name:opticalName+'黑洞 · 禁航区',kind:'black-hole',
    orbitPos_m:[0,0,0],radius_m:kerr?182_000_000:130_000_000,gravity_surface:0,
    fixedHazard:true,color:0x000000};
  const navigation=[gate(lane.id+'/observe','黑洞安全观测点',
    kerr?[83_000_000,78_000_000,-447_000_000]:[0,68_000_000,-305_000_000],420_000)];
  if(kerr) {
    // Kerr null rays for optics only. Do not put a Schwarzschild probe in this metric.
    const optics=blackHoleArtProfile(blackHole.id,{massSolar:5.5e6,spin:.89,feeding:.038,axis:[.48,.85,.2]});
    blackHole.visualRadius_m=optics.horizon_rg*optics.rg_m/OPTICAL_DISTANCE_SCALE;
    return {...lane,opticalName,optics,epoch_s,planets:[blackHole],planet:blackHole,navigation};
  }
  const probe={id:lane.id+'/probe/1',name:'相对论观测探针',trackKey:'probe',kind:'orbit-probe',
    orbitPos_m:[0,0,0],radius_m:30_000,gravity_surface:0,markerOnly:true,color:0x79e8ff};
  const orbitalParameters={model:SCHWARZSCHILD_MODEL,mass_kg:8e36,p:12,eccentricity:.35,epoch_s};
  const optics=blackHoleArtProfile(blackHole.id,{massSolar:orbitalParameters.mass_kg/SOLAR_MASS_kg,
    feeding:.86,spin:0,axis:[0,1,0]});
  blackHole.visualRadius_m=optics.horizon_rg*optics.rg_m/OPTICAL_DISTANCE_SCALE;
  return {...lane,orbitalParameters,opticalName,optics,epoch_s,planets:[blackHole,probe],planet:blackHole,navigation};
}

export function compileOrbitPreview(sys) {
  if(sys.previewKind==='lagrange'||sys.previewKind==='chaos')return compileSevenTrack(sys.track,3);
  if(sys.previewKind==='kerr'||sys.previewKind==='compact')return null;
  if(sys.previewKind!=='relativity')throw new RangeError('Unknown orbit preview');
  const physical=compileSchwarzschildOrbit({...sys.orbitalParameters,epoch_s:0});
  const scale=OPTICAL_DISTANCE_SCALE;
  const asScene=([x,y,z])=>[x/scale,z/scale,-y/scale];
  return {duration_s:physical.radialPeriod_s*20_000,
    notice:{radialHours:physical.radialPeriod_s/3600,precession_deg:physical.periapsisAdvance_rad*180/Math.PI},
    sample(id,elapsed_s) {
      if (id!=='probe' || !Number.isFinite(elapsed_s) || elapsed_s<0 || elapsed_s>physical.radialPeriod_s*20_000) {
        throw new RangeError('Outside relativistic observation window');
      }
      const state=physical.sample(elapsed_s);
      return {position:asScene(state.position_m),velocity:asScene(state.coordinateVelocity_m_s)};
    }};
}
