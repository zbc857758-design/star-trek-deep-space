import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { roamingDeparture, roamingRegion } from '../shared/galaxy/roamingFlight.js';
import { createRoamingWorld, roamingRecord, validRoamingRecord } from './roamingWorld.js';
import { replaceJson } from './worldStorage.js';
import { EARTH_DOCK_ID, SHIELD_UPGRADE, nearEarthDockOrbit } from '../shared/exploration/engineering.js';
import { canOfferRendezvous,newRendezvous,validRendezvous,rendezvousTarget,canCompleteRendezvous } from '../shared/galaxy/rendezvous.js';
import { DIPLOMACY_DELAY_ms,replyForCivilization,validDiplomacy,publicDiplomacy } from '../shared/galaxy/civilizationDiplomacy.js';
import { canResearchCivilization,inReceiverRange,relativePosition,researchBaseline } from '../shared/galaxy/civilizationSurvey.js';
import { canSurveyPlanet,createPlanetSurvey,validPlanetSurvey } from '../shared/galaxy/planetSurvey.js';
import { compactReading, COMPACT_RESEARCH_REWARD } from '../shared/galaxy/compactResearch.js';
import { GALAXY_SCHEMA, galaxySystem } from '../shared/galaxy/generation.js';
import { createLiveGalaxyOrbit, validLiveGalaxyOrbit, compileGalaxySceneOrbit } from '../shared/galaxy/liveOrbit.js';
import { sevenLaneSummary, sevenLaneWaypoints, sevenLaneScene, compileSevenTrack, SEVEN_TRACK_VERSION } from '../shared/galaxy/sevenLane.js';
import { orbitPreviewLane, orbitPreviewScene, PREVIEW_VERSION, PREVIEW_CONFIG } from '../shared/galaxy/orbitPreviewLane.js';
import { firstGalaxyLane, firstGalaxySummary, firstGalaxyPlanetProfile } from '../shared/galaxy/firstLane.js';
import { buoyOrbit } from '../shared/exploration/buoy.js';
import { DIPLOMACY, diplomacyContacts, validAllocation } from '../shared/exploration/diplomacy.js';
import { ESCORT, followEscort } from '../shared/exploration/escort.js';
import { shadowReading } from '../shared/exploration/shadow.js';
import { inScienceRange } from '../shared/exploration/scienceRange.js';

import { CONTACT_PROTOCOL, inContactBand, distressRelay, facilityGuidance, isFacilityPower, discoverEncounter, encounterSites, qChoiceResult, Q_PUZZLE, ruinsObservations, RUINS_FULL_MASK, validEncounterOutcome, voyagerSignal, voyagerObservation, mirrorCorridor, measureMirrorCorridor, inMirrorCorridor, MIRROR_PROTOCOL, rescueSignal, canBoardRescue, canHandOffRescue, shadowSurvey } from '../shared/exploration/encounters.js';
import { GENERATOR_VERSION, validNamespace, validSeed, surveySite, siteInRange, neighborSystem, frontierSystem, planetSurveyRange } from '../shared/exploration/generator.js';

const STAGE = 'moon-orbital-survey';
const REWARD = 12;
const VERSION = 2;
const NEIGHBOR_REWARD = 24;
const finiteVector=v=>Array.isArray(v)&&v.length===3&&Array.from(v).every(Number.isFinite);
let sevenReference, lagrangeReference, chaosReference;
function sevenPreviewTrack() {
  if (sevenReference) return sevenReference;
  const data=JSON.parse(fs.readFileSync(new URL('./sevenTrack-v1.json',import.meta.url),'utf8'));
  const compiled=compileSevenTrack(data);
  sevenReference={data,duration_s:compiled.duration_s};
  return sevenReference;
}

function lagrangePreviewTrack() {
  if (!lagrangeReference) {
    const data=JSON.parse(fs.readFileSync(new URL('./lagrangeTrack-v1.json',import.meta.url),'utf8'));
    const checked=compileSevenTrack(data,3);
    lagrangeReference={data,duration_s:checked.duration_s};
  }
  return lagrangeReference;
}

function chaosPreviewTrack() {
  if(!chaosReference) {
    const data=JSON.parse(fs.readFileSync(new URL('./chaosTrack-v1.json',import.meta.url),'utf8'));
    const checked=compileSevenTrack(data,3);
    chaosReference={data,duration_s:checked.duration_s};
  }
  return chaosReference;
}
const regionalTrackFor=kind=>kind==='chaos' ? chaosPreviewTrack() : kind==='lagrange' ? lagrangePreviewTrack() : null;
const previewLocal = (state) => {
  for (const [kind, visit] of Object.entries(state.orbitPreviews ?? {})) {
    if (state.transit?.region===visit.id) {
      return orbitPreviewScene(state.universe,kind,visit,regionalTrackFor(kind)?.data);
    }
  }
  return null;
};
function validateTraining(state) {
  const hasScan = state?.surveyed === true;
  const entry = state?.ledger?.[0];
  if (!validNamespace(state?.campaignId)
      || typeof state.surveyed !== 'boolean' || !Array.isArray(state.ledger)
      || state.ledger.length > 1
      || (hasScan !== (state.checkpoint !== null))
      || (entry && (!hasScan || entry.id !== STAGE || entry.amount !== REWARD || (entry.method!==undefined && entry.method!=='ship')))
      || (state.ledger.length && !entry)
      || (state.checkpoint !== null && !inScienceRange(entry && entry.method!=='ship' ? 'earth' : 'moon', state.checkpoint))) {
    throw new Error('探索档无效；原自由模式和探索档未写入。');
  }
  return state;
}
const lanesOpen=state=>state.freeRoam===true||!!state.fieldwork?.receipt;
const firstLaneOpen=state=>state.freeRoam===true||!!state.trail;
function freeDestinations(universe){
  return [neighborSystem(universe),frontierSystem(universe),firstGalaxySummary(universe),sevenLaneSummary(universe),
    ...Object.keys(PREVIEW_CONFIG).map(kind=>orbitPreviewLane(universe,kind)).filter(Boolean)];
}
function missionSites(state,region){
  if(state.galaxyVisit?.id===region&&state.freeVisits.includes(region)){
    return firstGalaxyLane(state.universe).planets.map(p=>({id:p.id,kind:'planet-survey',name:p.name}));
  }
  return encounterSites(state.universe,region);
}
function missionRows(state){
  if(!state.freeRoam)return [];
  const region=state.transit?.region??'sol', available=missionSites(state,region);
  const knownRegions=['sol',...state.freeVisits];
  const visited=new Map(knownRegions.flatMap(id=>missionSites(state,id)).map(site=>[site.id,site]));
  const ordered=[...available,...state.freeJobs.map(id=>visited.get(id)).filter(site=>site&&!available.some(a=>a.id===site.id))];
  const labels={anomaly:'调查异常信号',distress:'核对失联信标',ruins:'巡航遗迹测绘',contact:'近距通讯调查',
    voyager:'核查古老探测器信号',facility:'调查失落设施',mirror:'核查不明导航回波',rescue:'定位求救器',
    shadow:'背阴观测',escort:'协调民用护航',mediation:'通讯频道协调',buoy:'科学浮标观测','planet-survey':'建立行星档案'};
  return ordered.map(site=>{
    const record=state.encounters?.find(row=>row.id===site.id);
    const surveyed=site.kind==='planet-survey'&&state.galaxyVisit?.surveys?.some(row=>row.id===site.id&&row.version===2);
    return {id:site.id,title:site.kind==='planet-survey'?`${site.name} · 建立行星档案`:labels[site.kind]??'舰载调查',
      canLocate:available.some(row=>row.id===site.id),
      description:site.kind==='planet-survey'?'抵达目标的安全测绘区，降速后用舰载扫描建立档案。也可以不领任务，自由测绘。'
        :site.name+'。在当地星图定位信号，抵达后按舰载提示行动；领取本身不结算。',
      status:surveyed?'completed':record?.outcome?(record.outcome==='withdrawn'?'unavailable':'completed'):
        state.freeJobs.includes(site.id)?'accepted':'available'};
  });
}
function validateV2(state) {
  validateTraining(state);
  const { universe, trail } = state;
  if (state.version !== VERSION || universe?.namespace !== state.campaignId
      || !validSeed(universe.seed) || universe.generation !== GENERATOR_VERSION
      || (trail !== null && (
        !state.ledger.length || trail?.id !== surveySite(universe).id
        || !siteInRange(surveySite(universe), trail.checkpoint)))) {
    throw new Error('探索种子或调查档案无效；数据未覆盖。');
  }
  if(state.freeRoam!==undefined){
    const keys=state.freeRoam===true&&Array.isArray(state.freeVisits)?new Set(freeDestinations(universe).map(d=>d.id)):null;
    if(!keys||state.freeVisits.length>keys.size||new Set(state.freeVisits).size!==state.freeVisits.length||
      state.freeVisits.some(id=>!keys.has(id))||
      (state.transit?.region&&state.transit.region!=='sol'&&state.transit.region!==state.roamingVisit?.id&&!state.freeVisits.includes(state.transit.region))||
      !Array.isArray(state.freeJobs)||new Set(state.freeJobs).size!==state.freeJobs.length)throw Error('自由探索到访档案无效。');
    const jobs=new Set(['sol',...state.freeVisits].flatMap(id=>missionSites(state,id)).map(row=>row.id));
    if(state.freeJobs.length>jobs.size||state.freeJobs.some(id=>!jobs.has(id)))throw Error('自由探索委托档案无效。');
  }else if(state.freeVisits!==undefined||state.freeJobs!==undefined)throw Error('探索档模式不符。');
  const system = firstLaneOpen(state) ? neighborSystem(universe) : null;
  const galaxy=state.galaxyVisit===undefined ? null : firstGalaxyLane(universe);
  if (galaxy && (!lanesOpen(state) || !state.transit || state.galaxyVisit?.schema!==GALAXY_SCHEMA
      || state.galaxyVisit?.id!==galaxy.id)) {
    throw new Error('银河到访档案无效；数据未覆盖。');
  }
  if (state.galaxyVisit?.liveOrbit!==undefined && !validLiveGalaxyOrbit(galaxySystem(universe,[2,0,0]),state.galaxyVisit.liveOrbit)) {
    throw new Error('星历档案无效；数据未覆盖。');
  }
  if (state.galaxyVisit?.surveys!==undefined) {
    const records=state.galaxyVisit.surveys, seen=new Set();
    if (!galaxy || !Array.isArray(records) || records.length>galaxy.planets.length || records.some(record=>{
      const planet=galaxy.planets.find(p=>p.id===record?.id);
      if (seen.has(record?.id) || !validPlanetSurvey(planet,record)) return true;
      seen.add(record.id);
      return false;
    })) throw new Error('逐星测绘档案无效；数据未覆盖。');
  }
  if(state.galaxyVisit?.civilizations!==undefined){
    const rows=state.galaxyVisit.civilizations, seen=new Set();
    const validTime=t=>Number.isSafeInteger(t)&&t>0;
    if(!galaxy||!Array.isArray(rows)||rows.length>galaxy.planets.length||rows.some(r=>{
      const planet=galaxy.planets.find(x=>x.id===r?.id);
      const c=planet&&firstGalaxyPlanetProfile(universe,r.id)?.civilization;
      if(!c||seen.has(r.id)||(!r.signalAt_ms&&!r.sample))return true;
      seen.add(r.id);
      if(r.signalAt_ms!==undefined&&(!validTime(r.signalAt_ms)||!c.signal))return true;
      const validSample=sample=>{
        const altitude=finiteVector(sample?.offset_m)?Math.hypot(...sample.offset_m)-planet.radius_m:Infinity;
        return validTime(sample?.time_ms)&&altitude>=80_000&&altitude<=.5*planet.radius_m+180_000;
      };
      if(r.sample&&(!validSample(r.sample)||
          !state.galaxyVisit.surveys?.some(s=>s.id===r.id&&s.version===2&&s.data.evidence!=='no-confirmed-signals')))return true;
      if(r.study!==undefined&&(!r.sample||!validSample(r.study)||r.study.observer!==state.campaignId
        ||!researchBaseline(r.sample.offset_m,r.study.offset_m,r.study.time_ms-r.sample.time_ms)))return true;
      if(r.diplomacy!==undefined&&!validDiplomacy(r.diplomacy,r.study,c,state.campaignId))return true;
      return r.rendezvous!==undefined&&(!validRendezvous(r.rendezvous)||r.diplomacy?.decision!=='exchanged'
        ||!canOfferRendezvous(c,r.diplomacy.response==='invitation'?'open':'restricted')
        ||r.rendezvous.at_ms<r.diplomacy.closedAt_ms);
    }))throw Error('文明档案无效；数据未覆盖。');
  }
  const seven=state.sevenVisit===undefined ? null : sevenLaneWaypoints(universe);
  if (seven && (!lanesOpen(state) || !state.transit || state.sevenVisit.schema!==SEVEN_TRACK_VERSION ||
      state.sevenVisit.id!==seven.id || !Number.isSafeInteger(state.sevenVisit.epoch_s) || state.sevenVisit.epoch_s<0)) {
    throw new Error('七曜试飞档案无效；数据未覆盖。');
  }
  const previewLanes=[];
  if (state.orbitPreviews!==undefined) {
    if (!state.orbitPreviews || typeof state.orbitPreviews!=='object' || Array.isArray(state.orbitPreviews) ||
        !lanesOpen(state) || !state.transit) throw new Error('轨道观测档案无效；数据未覆盖。');
    for (const [kind,visit] of Object.entries(state.orbitPreviews)) {
      if(!Object.hasOwn(PREVIEW_CONFIG,kind))throw new Error('轨道观测档案无效；数据未覆盖。');
      const lane=orbitPreviewLane(universe,kind);
      if (!lane || visit?.id!==lane.id || visit.schema!==PREVIEW_VERSION || !Number.isSafeInteger(visit.epoch_s) || visit.epoch_s<0) {
        throw new Error('轨道观测档案无效；数据未覆盖。');
      }
      previewLanes.push(lane);
    }
  }
  let roamingLane=null;
  if(state.roamingVisit!==undefined){
    if(!state.roamingPlanet||!state.fieldwork?.receipt||!state.transit)throw new Error('流浪行星航行档案无效。');
    roamingLane=roamingRegion(universe,state.roamingPlanet,state.roamingVisit?.sector);
    if(state.roamingVisit?.id!==roamingLane.id)throw new Error('流浪行星航行档案无效。');
  }
  if (state.transit != null) {
    const t = state.transit;
    const frontier=lanesOpen(state) && system ? frontierSystem(universe) : null;
    const lane=t.via == null ? system : t.via===frontier?.id ? frontier : t.via===galaxy?.id ? galaxy : t.via===seven?.id ? seven : t.via===roamingLane?.id ? roamingLane : previewLanes.find(l=>l.id===t.via);
    const expected=t.region==='sol' ? lane?.homeArrival
      : t.region===lane?.id ? lane?.arrival : null;
    if (!expected || !Array.isArray(t.checkpoint) || t.checkpoint.length !== 3
        || !t.checkpoint.every((x,i)=>x === expected[i])) {
      throw new Error('探索跃迁档案无效；数据未覆盖。');
    }
  }
  if (state.fieldwork != null) {
    const f = state.fieldwork;
    if (!state.transit || f.id !== system?.planet.id || !planetSurveyRange(system?.planet,f.location)
        || (f.receipt !== null && (f.receipt?.id !== f.id || f.receipt?.amount !== NEIGHBOR_REWARD
          || (f.receipt.method==='ship' ? Object.hasOwn(f.receipt,'location') :
            f.receipt.method!==undefined || !inScienceRange('earth', f.receipt?.location))))) {
      throw new Error('邻星系科研档案无效；数据未覆盖。');
    }
  }
  if (state.frontierVisit != null && (
    !lanesOpen(state) || state.frontierVisit !== frontierSystem(universe).id)) {
    throw new Error('星系到访记录无效；数据未覆盖。');
  }
  if (state.encounters != null) {
    const pool=['sol'];
    if (system) pool.push(system.id);
    if (lanesOpen(state)) pool.push(frontierSystem(universe).id);
    const known=new Map(pool.flatMap(id=>encounterSites(universe,id)).map(site=>[site.id,site.kind]));
    if (!Array.isArray(state.encounters) || state.encounters.length>known.size
        || state.encounters.some((e,i)=>e?.status!=='discovered' || !known.has(e.id)
          || known.get(e.id)!==e.kind || !validEncounterOutcome(e,universe.seed,system?.planet) || state.encounters.findIndex(x=>x?.id===e.id)!==i)) {
      throw new Error('巡航发现档案无效；数据未覆盖。');
    }
  }
  if (state.roamingPlanet!==undefined&&(!state.fieldwork?.receipt||!validRoamingRecord(universe,state.roamingPlanet))) {
    throw new Error('流浪行星档案无效；数据未覆盖。');
  }
  if (state.compactResearch!==undefined) {
    const r=state.compactResearch, visit=state.orbitPreviews?.compact;
    const scene=visit && orbitPreviewScene(universe,'compact',visit);
    const data=scene && compactReading(scene,r?.sample);
    if(!data||r.reading?.range_milliRg!==data.range_milliRg||r.reading?.signature!==data.signature||
       r.reading?.disk!==data.disk||r.id!==scene.optics.id||r.epoch_s!==visit.epoch_s||
       !Number.isSafeInteger(r.capturedAt_ms)||r.capturedAt_ms<visit.epoch_s*1000||
       (r.uploadedAt_ms!==null&&(!Number.isSafeInteger(r.uploadedAt_ms)||r.uploadedAt_ms<r.capturedAt_ms))) {
      throw new Error('黑洞观测档案无效；数据未覆盖。');
    }
  }
  if (state.engineering != null && (
    state.engineering.id !== SHIELD_UPGRADE.id || state.engineering.cost !== SHIELD_UPGRADE.cost
    || state.engineering.station !== EARTH_DOCK_ID
    || !state.fieldwork?.receipt || !nearEarthDockOrbit(state.engineering.location))) {
    throw new Error('船坞升级档案无效；数据未覆盖。');
  }
  return state;
}
function upgradeV1(state) {
  validateTraining(state);
  return validateV2({ ...state, version: VERSION, universe: {
    namespace: state.campaignId, seed: Number.parseInt(state.campaignId.slice(0,8),16),
    generation: GENERATOR_VERSION,
  }, trail: null });
}
const earned = state => state.ledger.reduce((sum,entry)=>sum+entry.amount,0) + (state.fieldwork?.receipt?.amount ?? 0)
  + (state.compactResearch?.uploadedAt_ms!=null ? COMPACT_RESEARCH_REWARD : 0);
const projection = state => ({
  ...(state.freeRoam?{freeRoam:true,visitedRegions:state.freeVisits.slice(),crewMissions:missionRows(state)}:{}),
  surveyed: state.surveyed,
  uploaded: state.ledger.length > 0,
  lifetime: earned(state),
  balance: earned(state) - (state.engineering?.cost ?? 0),
  shieldUpgrade: state.engineering?.id === SHIELD_UPGRADE.id,
  checkpoint: state.transit?.checkpoint ?? state.trail?.checkpoint ?? state.checkpoint,
  region: state.transit?.region ?? 'sol',
  neighbor: firstLaneOpen(state) ? neighborSystem(state.universe) : null,
  frontier: lanesOpen(state) ? frontierSystem(state.universe) : null,
  frontierVisited: typeof state.frontierVisit==='string',
  galaxy: lanesOpen(state) ? firstGalaxySummary(state.universe) : null,
  galaxyLocal: state.galaxyVisit?.id===state.transit?.region && state.galaxyVisit
    ? firstGalaxyLane(state.universe,state.galaxyVisit.liveOrbit) : null,
  galaxyVisited: !!state.galaxyVisit,
  seven:lanesOpen(state) ? sevenLaneSummary(state.universe) : null,
  orbitPreviews:lanesOpen(state) ? Object.keys(PREVIEW_CONFIG).map(kind=>orbitPreviewLane(state.universe,kind)).filter(Boolean) : [],
  orbitPreviewLocal:previewLocal(state),
  roamingPlanet:state.roamingPlanet ? {id:state.roamingPlanet.id} : null,
  compactResearch:state.compactResearch ? {
    id:state.compactResearch.id,uploaded:state.compactResearch.uploadedAt_ms!==null,
    reward:COMPACT_RESEARCH_REWARD,reading:state.compactResearch.reading,
  } : null,
  sevenLocal:state.sevenVisit?.id===state.transit?.region && state.sevenVisit
    ? sevenLaneScene(state.universe,state.sevenVisit,sevenPreviewTrack().data) : null,

  civilizationRecords: (state.galaxyVisit?.civilizations??[]).map(r=>{
    const c=r.study&&firstGalaxyPlanetProfile(state.universe,r.id).civilization;
    return {id:r.id,signal:!!r.signalAt_ms,hasSample:!!r.sample,
      ...(c?{study:{method:'remote-research',at_ms:r.study.time_ms,observer:r.study.observer,
        habitat:c.habitat,observation:c.observation,propulsion:c.tech.propulsion,canHail:!!replyForCivilization(c)},
        ...(r.diplomacy?{diplomacy:publicDiplomacy(r.diplomacy,c)}:{}),
        canRendezvous:r.diplomacy?.decision==='exchanged'&&canOfferRendezvous(c,r.diplomacy.response==='invitation'?'open':'restricted'),
        ...(r.rendezvous?{rendezvous:{...r.rendezvous,e1:r.rendezvous.e1.slice(),e2:r.rendezvous.e2.slice()}}:{})}:{})};
  }),
  galaxySurveys: state.galaxyVisit?.surveys?.map(({id,version,source,recordedAt_ms,confidence,data})=>({
    id,version,source,recordedAt_ms,confidence,data:{radius_m:data.radius_m,gravity_mm_s2:data.gravity_mm_s2,
      ...(version===2?{environment:{...data.environment},evidence:data.evidence}:{})},
  })) ?? [],
  encounters: state.encounters?.map(({id,kind,status,outcome,surveyMask,invited,telemetry,facilityPower,rescueAboard,negotiationMask,channelPlan,buoy})=>({
    id,kind,status,...(outcome ? {outcome} : {}),...(surveyMask ? {surveyMask} : {}),...(invited ? {invited} : {}),...(facilityPower ? {facilityPower} : {}),...(rescueAboard ? {rescueAboard} : {}),
    ...(negotiationMask ? {negotiationMask} : {}),...(channelPlan ? {channelPlan:channelPlan.slice()} : {}),
    ...(buoy ? {buoy:{epoch_ms:buoy.epoch_ms,position:buoy.position.slice(),velocity:buoy.velocity.slice()}} : {}),
    ...(telemetry ? {telemetry:{range_m:telemetry.range_m,relative_mm_s:telemetry.relative_mm_s,angle_mdeg:telemetry.angle_mdeg}} : {}),
  })) ?? [],
  fieldwork: state.fieldwork ? {id:state.fieldwork.id,uploaded:!!state.fieldwork.receipt} : null,
  universe: state.universe,
  site: state.ledger.length ? { ...surveySite(state.universe),
    signature: state.trail ? surveySite(state.universe).signature : null } : null,
  siteSurveyed: state.trail !== null,
});

export function createExplorationStore(userDir, { write = replaceJson, now = ()=>performance.now(), wallTime = ()=>Date.now(), freeRoam=false } = {}) {
  const roam=createRoamingWorld();
  const clock=()=>Math.floor(wallTime()/1000);
  const project=state=>{
    const display=projection(state);
    if(state.roamingPlanet){
      if(display.region==='sol'){
        const reading=roam.locate(state.roamingPlanet,clock());
        if(reading.status==='tracked')display.roamingDeparture=roamingDeparture(state.universe,state.roamingPlanet);
      } else if(display.region===state.roamingVisit?.id){
        display.roamingLocal=roam.flight(state.universe,state.roamingPlanet,state.roamingVisit.sector,clock());
      }
    }
    return display;
  };
  let channel=null, corridorTrail=null, escortTrack=null; // Neither unfinished sequence persists across a restart.
  const file = path.join(userDir, 'exploration', freeRoam?'free-roam-v1.json':'campaign-v1.json');
  function load() {
    try {
      const state = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!!state?.freeRoam!==freeRoam||freeRoam&&state?.version!==VERSION)throw Error('自由探索与训练档不能互换。');
      if (state?.version !== 1) return validateV2(state);
      const upgraded = upgradeV1(state);
      // Recreate the validated original atomically before touching the v1 file.
      // A failed migration leaves either the original, or a complete v2 with backup.
      write(path.join(path.dirname(file), 'campaign-pre-v2.json'), state);
      write(file, upgraded);
      return upgraded;
    }
    catch (err) {
      if (err.code === 'ENOENT') return null;
      throw err;
    }
  }
  function open() {
    const existing = load();
    if (existing) return project(existing);
    const campaignId = randomUUID();
    const state = validateV2({ version: VERSION, campaignId, surveyed: false, ledger: [], checkpoint: null,
      universe: { namespace: campaignId, seed: randomBytes(4).readUInt32BE(0), generation: GENERATOR_VERSION },
      trail: null,
      ...(freeRoam?{freeRoam:true,freeVisits:[],freeJobs:[]}:{}),
    });
    write(file, state);
    return project(state);
  }
  function execute(action, p) {
    const state = load();
    if (!state) throw new Error('请先开启探索存档。');
    if(action==='accept-free-mission'){
      if(!state.freeRoam)throw Error('请先进入单人自由探索。');
      const site=missionRows(state).find(x=>x.id===p?.id&&x.canLocate);
      if(!site||!['available','accepted'].includes(site.status))throw Error('当前区域没有可领取的该项委托。');
      if(state.freeJobs.includes(site.id))return project(state);
      state.freeJobs.push(site.id);
    } else if (action==='trace-roaming') {
      if(!state.fieldwork?.receipt)throw new Error('请先提交邻星系测绘。');
      const t=Math.floor(wallTime()/1000),prior=state.roamingPlanet;
      state.roamingPlanet??=roamingRecord(state.universe,t);
      const roamingReading=roam.locate(state.roamingPlanet,t);
      if(!prior)write(file,validateV2(state));
      return {...project(state),roamingReading};
    } else if(action==='jump-roaming') {
      if(!state.roamingPlanet||state.transit?.region!=='sol'||
          !siteInRange(roamingDeparture(state.universe,state.roamingPlanet),p))throw new Error('请先在太阳系抵达追踪跃迁航点。');
      const reading=roam.locate(state.roamingPlanet,clock());
      if(reading.status!=='tracked')throw new Error('流浪行星星历待续算，暂不能追踪跃迁。');
      const lane=roamingRegion(state.universe,state.roamingPlanet,reading.position.sector);
      state.roamingVisit={id:lane.id,sector:lane.sector};
      state.transit={region:lane.id,checkpoint:lane.arrival,via:lane.id};
    } else if (action === 'scan') {
      if (state.surveyed) return project(state);
      if (!inScienceRange('moon', p)) throw new Error('需在月球轨道扫描区内完成测绘。');
      state.surveyed = true;
      state.checkpoint = p.slice();
    } else if (action === 'upload') {
      if (state.ledger.length) return project(state);
      if (!state.surveyed) throw new Error('没有待上传的测绘记录。');
      if (!finiteVector(p)) throw new Error('舰船状态不可用，稍后重试。');
      state.ledger.push({ id: STAGE, amount: REWARD, method:'ship' });
    } else if (action === 'scan-site') {
      if (!state.ledger.length || !siteInRange(surveySite(state.universe), p)) {
        throw new Error('请在深空信号覆盖范围内完成扫描。');
      }
      if (state.trail) return project(state);
      state.trail = { id: surveySite(state.universe).id, checkpoint: p.slice() };
    } else if (action === 'jump-out' || action === 'jump-frontier' || action === 'jump-galaxy' || action === 'jump-seven' || (typeof action==='string' && action.startsWith('jump-') && Object.hasOwn(PREVIEW_CONFIG,action.slice(5))) || action === 'jump-home') {
      channel=null; corridorTrail=null; escortTrack=null;
      if (!firstLaneOpen(state)) throw new Error('请先完成深空信号调查。');
      const region=state.transit?.region ?? 'sol';
      const neighbor=neighborSystem(state.universe);
      const frontier=lanesOpen(state) ? frontierSystem(state.universe) : null;
      if (action==='jump-frontier' && !frontier) throw new Error('请先上传邻星系测绘，解锁新星系航线。');
      const galaxy=lanesOpen(state) && (action==='jump-galaxy' || state.galaxyVisit)
        ? firstGalaxyLane(state.universe) : null;
      if (action==='jump-galaxy' && !galaxy) throw new Error('请先上传邻星系测绘，解锁银河航线。');
      const seven=lanesOpen(state) && (action==='jump-seven' || state.sevenVisit) ? sevenLaneWaypoints(state.universe) : null;
      if (action==='jump-seven' && !seven) throw new Error('请先上传邻星系测绘，解锁七曜航线。');
      const previewKind=action==='jump-home'
        ? Object.keys(state.orbitPreviews ?? {}).find(k=>state.orbitPreviews[k].id===region)
        : Object.hasOwn(PREVIEW_CONFIG,action.slice(5)) ? action.slice(5) : null;
      if (previewKind && !lanesOpen(state)) throw new Error('请先上传邻星系测绘，解锁轨道观测航线。');
      const activePreview=previewKind ? orbitPreviewLane(state.universe,previewKind) : null;
      if (previewKind && !activePreview) throw new Error('该星区未发现可用观测航线。');
      const returningRoam=action==='jump-home'&&region===state.roamingVisit?.id
        ? roamingRegion(state.universe,state.roamingPlanet,state.roamingVisit.sector) : null;
      const lane=returningRoam ?? activePreview ?? (action==='jump-seven' || (action==='jump-home' && region===seven?.id) ? seven
        : action==='jump-galaxy' || (action==='jump-home' && region===galaxy?.id) ? galaxy
        : action==='jump-frontier' || (action==='jump-home' && region===frontier?.id) ? frontier : neighbor);
      const outbound=action!=='jump-home';
      if (region !== (outbound ? 'sol' : lane.id)
          || !siteInRange(outbound ? lane.departure : lane.returnGate, p)) {
        throw new Error('船不在当前星系的跃迁航点。');
      }
      if (action==='jump-galaxy' && !state.galaxyVisit) {
        // Keep a valid old-format rollback before attempting the first P1 write.
        const backup=path.join(path.dirname(file),state.freeRoam?'free-roam-pre-p1.json':'campaign-pre-p1.json');
        if (!fs.existsSync(backup)) write(backup,state);
        state.galaxyVisit={schema:GALAXY_SCHEMA,id:galaxy.id,liveOrbit:createLiveGalaxyOrbit(
          galaxySystem(state.universe,[2,0,0]),Math.floor(wallTime()/1000))};
      }
      if (action==='jump-seven') {
        const preview=sevenPreviewTrack();
        const now_s=Math.floor(wallTime()/1000);
        if (state.sevenVisit && now_s>=state.sevenVisit.epoch_s+preview.duration_s) {
          throw new Error('七曜星历已过期；航路暂不开放。');
        }
        state.sevenVisit??={schema:SEVEN_TRACK_VERSION,id:seven.id,epoch_s:now_s};
      }
      if (activePreview && outbound) {
        const now_s=Math.floor(wallTime()/1000);
        const prior=state.orbitPreviews?.[previewKind];
        const duration=regionalTrackFor(previewKind)?.duration_s ?? Infinity;
        if (prior && now_s>=prior.epoch_s+duration) throw new Error('轨道星历已过期；航路暂不开放。');
        state.orbitPreviews??={};
        state.orbitPreviews[previewKind]??={schema:PREVIEW_VERSION,id:lane.id,epoch_s:now_s};
      }
      state.transit={region:outbound ? lane.id : 'sol',checkpoint:outbound ? lane.arrival : lane.homeArrival,
        ...(lane===neighbor ? {} : {via:lane.id})};
      if(state.freeRoam&&outbound&&!state.freeVisits.includes(lane.id))state.freeVisits.push(lane.id);
      if (action==='jump-frontier') state.frontierVisit=frontier.id;
    } else if (['scan-galaxy-planet','listen-civilization','research-civilization','civilization-channel','civilization-rendezvous'].includes(action)) {
      const local=state.galaxyVisit?.id===state.transit?.region && state.galaxyVisit
        ? firstGalaxyLane(state.universe,state.galaxyVisit.liveOrbit) : null;
      let planet=local?.planets.find(point=>point.id===p?.id);
      if (!planet) throw new Error('请选择当前星系内的一颗行星。');
      const records=state.galaxyVisit.surveys ?? [];
      if (action==='scan-galaxy-planet'&&records.some(r=>r.id===planet.id && r.version===2)) return project(state);
      if (planet.liveOrbit) {
        const t=p.orbitTime_s, wall=wallTime()/1000;
        if (!Number.isFinite(t) || t < planet.liveOrbit.epoch_s || Math.abs(wall-t) > 1800) {
          throw new Error('星历时间尚未同步。');
        }
        const motion=compileGalaxySceneOrbit(planet.liveOrbit)(t);
        planet={...planet,orbitPos_m:motion.position,orbitVelocity_m_s:motion.velocity};
      }
      const model=firstGalaxyPlanetProfile(state.universe,planet.id),time_ms=Math.floor(wallTime());
      const rows=state.galaxyVisit.civilizations??[], row=rows.find(x=>x.id===planet.id)??{id:planet.id};
      if(action==='listen-civilization'){
        // A passive listen returns only a positive receiver event, not absence,
        // civilization stats, or a second copy of the whole campaign state.
        if(!inReceiverRange(planet,p.position)||!model?.civilization?.signal)return {radio:null};
        if(!row.signalAt_ms){
          row.signalAt_ms=time_ms;
          if(!rows.includes(row))rows.push(row);
          state.galaxyVisit.civilizations=rows;
          write(file,validateV2(state));
        }
        return {radio:{id:planet.id,signal:true}};
      }
      if(action==='civilization-rendezvous'){
        if(row.diplomacy?.decision!=='exchanged'||!canOfferRendezvous(model?.civilization,
          row.diplomacy.response==='invitation'?'open':'restricted'))throw Error('对方尚未同意会合，或不具备近地航天能力。');
        const meeting=row.rendezvous;
        if(p.choice==='arrange'){
          if(meeting)return project(state);
          if(!canResearchCivilization(planet,p.position,p.velocity,p.sublight))throw Error('请先返回安全通讯轨道。');
          row.rendezvous=newRendezvous(planet,p.position,Math.max(time_ms,row.diplomacy.closedAt_ms));
        }else if(p.choice==='depart'||p.choice==='meet'){
          if(!meeting)throw Error('尚未安排会合。');
          if(meeting.outcome)return project(state);
          if(time_ms<meeting.at_ms)throw Error('舰上时间尚未同步。');
          if(p.choice==='meet'&&!canCompleteRendezvous(rendezvousTarget(planet,meeting,time_ms),p.position,p.velocity,p.sublight))
            throw Error('保持 7–24 公里间距，将相对速度降到 120 m/s 以下，再请求会合。');
          meeting.outcome=p.choice==='meet'?'met':'withdrawn';
          meeting.closedAt_ms=time_ms;
        }else throw Error('未知的会合操作。');
        write(file,validateV2(state));
        return project(state);
      }
      if(action==='civilization-channel'){
        const answer=replyForCivilization(model?.civilization);
        if(!row.study||!answer)throw Error('文明尚未确认，或没有可建立双向联系的通讯渠道。');
        if(!canResearchCivilization(planet,p.position,p.velocity,p.sublight))
          throw Error('请在该行星的安全通讯轨道内操作，曲速中不能建立会话。');
        const log=row.diplomacy;
        if(p.choice==='hail'){
          if(log)return project(state);
          row.diplomacy={openedAt_ms:Math.max(time_ms,row.study.time_ms)};
        }else if(p.choice==='receive'){
          if(!log)throw Error('请先发送通讯请求。');
          if(log.replyAt_ms)return project(state);
          if(time_ms-log.openedAt_ms<DIPLOMACY_DELAY_ms)throw Error('正在等待回讯。');
          Object.assign(log,{replyAt_ms:time_ms,response:answer});
        }else if(p.choice==='exchange'||p.choice==='withdraw'){
          if(!log?.replyAt_ms||log.response==='declines')throw Error('没有双方同意的通讯邀请。');
          if(log.decision)return project(state);
          if(time_ms<log.replyAt_ms)throw Error('舰上时间尚未同步。');
          Object.assign(log,{closedAt_ms:time_ms,decision:p.choice==='exchange'?'exchanged':'withdrawn'});
          if(p.choice==='exchange')log.contactObserver=state.campaignId;
        }else throw Error('未知的通讯操作。');
        write(file,validateV2(state));
        return project(state);
      }
      const allowed=action==='research-civilization'?canResearchCivilization:canSurveyPlanet;
      if (!allowed(planet,p.position,p.velocity,p.sublight)) {
        throw new Error('仅可在目标行星安全测绘范围内，退出曲速并降低速度后采样。');
      }
      if(action==='research-civilization'){
        if(!model?.civilization||!records.some(r=>r.id===planet.id&&r.version===2&&r.data.evidence!=='no-confirmed-signals'))
          throw Error('先完成有异常信号的行星测绘。');
        if(row.study)return project(state);
        const offset_m=relativePosition(planet,p.position);
        if(!row.sample)row.sample={offset_m,time_ms};
        else {
          if(!researchBaseline(row.sample.offset_m,offset_m,time_ms-row.sample.time_ms))
            throw Error('沿轨道横向移动至少 25 公里，再从另一条视线复测。');
          row.study={observer:state.campaignId,time_ms,offset_m};
        }
        if(!rows.includes(row))rows.push(row);
        state.galaxyVisit.civilizations=rows;
      } else {
        state.galaxyVisit.surveys=[...records.filter(r=>r.id!==planet.id),createPlanetSurvey(planet,time_ms,model)];
      }
    } else if (action === 'scan-neighbor') {
      const system = firstLaneOpen(state) ? neighborSystem(state.universe) : null;
      if (!system || state.transit?.region !== system.id || !planetSurveyRange(system.planet,p)) {
        throw new Error('需在邻星系行星的安全测绘轨道内完成扫描。');
      }
      if (state.fieldwork) return project(state);
      state.fieldwork = {id:system.planet.id,location:p.slice(),receipt:null};
    } else if (action === 'upload-neighbor') {
      if (state.fieldwork?.receipt) return project(state);
      if (!state.fieldwork) throw new Error('没有待上传的邻星系测绘记录。');
      if (!finiteVector(p)) throw new Error('舰船状态不可用，稍后重试。');
      state.fieldwork.receipt = {id:state.fieldwork.id,amount:NEIGHBOR_REWARD,method:'ship'};
    } else if (action === 'observe-compact') {
      const scene=previewLocal(state);
      const reading=compactReading(scene,p);
      if (!reading||p?.id!==scene.optics.id) {
        throw new Error('请在本黑洞的安全观测点停稳，退出曲速后采集。');
      }
      if (state.compactResearch) return project(state);
      state.compactResearch={id:scene.optics.id,epoch_s:scene.epoch_s,reading,
        sample:{position:p.position.slice(),velocity:p.velocity.slice(),sublight:true},
        capturedAt_ms:Math.max(scene.epoch_s*1000,Math.floor(wallTime())),uploadedAt_ms:null};
    } else if (action === 'upload-compact') {
      const r=state.compactResearch;
      if(!r||p?.id!==r.id)throw new Error('没有待上传的黑洞观测数据。');
      if(r.uploadedAt_ms!==null)return project(state);
      r.uploadedAt_ms=Math.max(r.capturedAt_ms,Math.floor(wallTime()));
    } else if (action === 'discover-encounter') {
      const region=state.transit?.region ?? 'sol';
      const records=state.encounters ?? [];
      if (records.some(record=>record.id===p?.id)) return project(state);
      const receipt=discoverEncounter(state.universe,region,p?.id,p?.position,records.map(r=>r.id));
      if (!receipt) throw new Error('只有抵达当前星系的信号范围，才能记录巡航发现。');
      state.encounters=[...records,receipt];
    } else if (action === 'resolve-q') {
      const region=state.transit?.region ?? 'sol';
      const target=encounterSites(state.universe,region).find(row=>row.id===p?.id && row.kind==='anomaly');
      const receipt=state.encounters?.find(record=>record.id===p?.id);
      if (!target || receipt?.kind!=='anomaly') throw new Error('请先在当地扫描这处未知回波。');
      if (receipt.outcome) return project(state);
      const result=qChoiceResult(receipt,p?.choice);
      if (!result) throw new Error('这不是有效的调查选择。');
      // Withdrawal may be logged anywhere in the system and never blocks flight.
      if (result!=='withdrawn' && !siteInRange(target,p?.position)) throw new Error('重新核对读数前，请回到信号范围。');
      if (result==='mismatch') throw new Error(Q_PUZZLE.mismatch);
      receipt.outcome=result;
    } else if (action === 'resolve-distress') {
      const region=state.transit?.region ?? 'sol';
      const receipt=state.encounters?.find(record=>record.id===p?.id);
      const relay=distressRelay(state.universe,region,receipt);
      if (!relay) throw new Error('请先在当地扫描原始求救信标。');
      if (receipt.outcome) return project(state);
      if (p.choice==='recover') {
        if (!siteInRange(relay,p.position)) throw new Error('只能在撤离记录中继现场读取证据。');
        receipt.outcome='recovered';
      } else if (p.choice==='withdraw') {
        receipt.outcome='withdrawn';
      } else throw new Error('这不是有效的调查选择。');
    } else if (action === 'survey-ruins') {
      const region=state.transit?.region ?? 'sol';
      const receipt=state.encounters?.find(record=>record.id===p?.id);
      const observations=ruinsObservations(state.universe,region,receipt);
      if (observations.length===0) throw new Error('请先在太阳系扫描遗迹的原始回波。');
      if (receipt.outcome) return project(state);
      if (p.choice==='withdraw') {
        receipt.outcome='withdrawn';
      } else if (p.choice==='sample') {
        const view=observations.find(point=>point.id===p.waypoint);
        if (!view || !siteInRange(view,p.position)) throw new Error('请飞到所选观测位范围内再进行被动采样。');
        if ((receipt.surveyMask ?? 0)&view.bit) return project(state);
        receipt.surveyMask=(receipt.surveyMask ?? 0)|view.bit;
        if (receipt.surveyMask===RUINS_FULL_MASK) receipt.outcome='charted';
      } else throw new Error('这不是有效的测绘选择。');
    } else if (action === 'resolve-contact') {
      const region=state.transit?.region ?? 'sol';
      const receipt=state.encounters?.find(record=>record.id===p?.id && record.kind==='contact');
      const target=receipt && encounterSites(state.universe,region).find(row=>row.id===receipt.id);
      if (!target) throw new Error('请先在当地扫描未知接触边界。');
      if (p.choice==='cancel') {
        channel=null;
        return project(state);
      }
      if (receipt.outcome) return project(state);
      if (p.choice==='withdraw') {
        channel=null;
        receipt.outcome='withdrawn';
      } else if (p.choice==='greet') {
        if (!receipt.invited) throw new Error('尚未收到对方的接触许可。');
        if (!inContactBand(target,p.position)) throw new Error('只能在边界外的许可范围发送问候。');
        receipt.outcome='greeted';
      } else if (p.choice==='start' || p.choice==='listen') {
        if (!inContactBand(target,p.position)) {
          channel=null;
          throw new Error('请留在距离边界中心 90 至 155 公里的范围内监听。');
        }
        if (receipt.invited) return project(state);
        const stamp=now();
        if (p.choice==='start') {
          channel={id:receipt.id, first:stamp, last:stamp};
        } else if (channel?.id!==receipt.id || stamp<channel.last || stamp-channel.last>CONTACT_PROTOCOL.maxGap_ms) {
          channel=null;
          throw new Error('监听中断。请在边界外重新开始。');
        }
        channel.last=stamp;
        const left=CONTACT_PROTOCOL.hold_ms-(stamp-channel.first);
        if (left>0) return {...project(state),contactWait_ms:left};
        receipt.invited=true;
        channel=null;
      } else throw new Error('这不是有效的接触操作。');
    } else if (action === 'resolve-voyager') {
      const region=state.transit?.region ?? 'sol';
      const receipt=state.encounters?.find(record=>record.id===p?.id && record.kind==='voyager');
      const anchor=receipt && encounterSites(state.universe,region).find(row=>row.id===receipt.id);
      if (!anchor) throw new Error('请先在当地扫描旧式信标。');
      if (receipt.outcome) return project(state);
      if (p.choice==='withdraw') {
        receipt.outcome='withdrawn';
      } else if (p.choice==='record') {
        const reading=voyagerObservation(voyagerSignal(anchor,wallTime()),p.position,p.velocity,p.forward);
        if (!reading?.ready) throw new Error('遥测暂不可分辨：请减速，保持观测距离，并重新对准信标。');
        receipt.telemetry={range_m:Math.round(reading.range),
          relative_mm_s:Math.round(reading.relative*1000),angle_mdeg:Math.round(reading.offAxis*1000)};
        receipt.outcome='documented';
      } else throw new Error('这不是有效的探测器调查操作。');
    } else if (action === 'resolve-facility') {
      const region=state.transit?.region ?? 'sol';
      const receipt=state.encounters?.find(record=>record.id===p?.id && record.kind==='facility');
      const facility=receipt && encounterSites(state.universe,region).find(row=>row.id===receipt.id);
      if (!facility) throw new Error('请先在当地扫描休眠设施。');
      if (receipt.outcome) return project(state);
      if (p.choice==='withdraw') {
        receipt.outcome='withdrawn';
      } else if (isFacilityPower(p.choice)) {
        if (receipt.facilityPower===p.choice) return project(state);
        if (receipt.facilityPower) throw new Error('最后一份电力已分配，不能切换系统。');
        if (!siteInRange(facility,p.position)) throw new Error('必须在休眠设施附近才能分配供电。');
        receipt.facilityPower=p.choice;
      } else if (p.choice==='validate-guidance') {
        const beacon=facilityGuidance(state.universe,region,receipt);
        if (!beacon || !siteInRange(beacon,p.position)) throw new Error('给引导天线供电后，需在信标现场验证广播。');
        receipt.outcome='guidance-verified';
      } else if (p.choice==='read-archive') {
        if (receipt.facilityPower!=='archive' || !siteInRange(facility,p.position)) {
          throw new Error('给档案台供电后，需在设施现场下载档案。');
        }
        receipt.outcome='archive-saved';
      } else throw new Error('这不是有效的设施操作。');
    } else if (action === 'resolve-mirror') {
      const region=state.transit?.region ?? 'sol';
      const receipt=state.encounters?.find(record=>record.id===p?.id && record.kind==='mirror');
      const corridor=mirrorCorridor(state.universe,region,receipt);
      if (!corridor) throw new Error('请先在当地扫描伪航标。');
      if (p.choice==='cancel') {
        corridorTrail=null;
        return project(state);
      }
      if (receipt.outcome) return project(state);
      if (p.choice==='withdraw') {
        corridorTrail=null;
        receipt.outcome='withdrawn';
      } else if (p.choice==='begin' || p.choice==='follow') {
        const reading=measureMirrorCorridor(corridor,p.position);
        const stop=message=>{corridorTrail=null; throw new Error(message);};
        if (p.sublight!==true || !inMirrorCorridor(reading)) {
          stop('已中断轨迹。请从安全入口重新以亚光速通过。');
        }
        const stamp=now();
        if (p.choice==='begin') {
          if (!siteInRange(corridor.entry,p.position)) stop('到达安全廊道入口后才可开始记录。');
        } else if (corridorTrail?.id!==receipt.id || stamp<corridorTrail.stamp
            || stamp-corridorTrail.stamp>MIRROR_PROTOCOL.maxGap_ms
            || Math.hypot(...p.position.map((n,i)=>n-corridorTrail.position[i]))>MIRROR_PROTOCOL.maxStep_m) {
          stop('轨迹不连续。请回入口重新记录。');
        }
        corridorTrail={id:receipt.id,stamp,position:p.position.slice()};
        const goal=MIRROR_PROTOCOL.length_m-MIRROR_PROTOCOL.endSlack_m;
        if (reading.along<goal) {
          return {...project(state),corridorPercent:Math.max(0,Math.floor(100*reading.along/goal))};
        }
        receipt.outcome='verified';
        corridorTrail=null;
      } else throw new Error('这不是有效的廊道操作。');
    } else if (action === 'resolve-rescue') {
      const region=state.transit?.region ?? 'sol';
      const receipt=state.encounters?.find(record=>record.id===p?.id && record.kind==='rescue');
      if (!receipt) throw new Error('请先在当地扫描漂移救生舱。');
      if (receipt.outcome) return project(state);
      if (p.choice==='deliver') {
        if (!receipt.rescueAboard) throw new Error('尚未接回救生舱乘员。');
        if (p.sublight!==true || !canHandOffRescue(region,p.position,p.velocity)) {
          throw new Error('只有在地球医疗中继范围内以低速保持亚光速，才能移交。');
        }
        receipt.outcome='delivered';
      } else {
        const target=encounterSites(state.universe,region).find(row=>row.id===receipt.id && row.kind==='rescue');
        if (!target) throw new Error('载入的是另一个星系；请先返回救生舱所在区域。');
        if (p.choice==='board') {
          if (receipt.rescueAboard) return project(state);
          if (p.sublight!==true || !canBoardRescue(rescueSignal(target,wallTime()),p.position,p.velocity)) {
            throw new Error('靠近救生舱并匹配低相对速度后，才能传送。');
          }
          receipt.rescueAboard=true;
        } else if (p.choice==='withdraw') {
          if (receipt.rescueAboard) throw new Error('乘员已在本舰，可以稍后送往地球医疗中继。');
          receipt.outcome='withdrawn';
        } else throw new Error('这不是有效的救援操作。');
      }
    } else if (action === 'resolve-escort') {
      const region=state.transit?.region ?? 'sol';
      const receipt=state.encounters?.find(record=>record.id===p?.id && record.kind==='escort');
      const target=encounterSites(state.universe,region).find(row=>row.id===receipt?.id && row.kind==='escort');
      if (!target) throw new Error('请先在当地扫描民用货舰呼号。');
      if (receipt.outcome) return project(state);
      if (p.choice==='withdraw') {
        receipt.outcome='withdrawn';
      } else {
        const previous=escortTrack?.id===target.id ? escortTrack : {id:target.id,distance:0};
        const ongoing=previous.time!==undefined;
        if (p.choice==='hold') {
          escortTrack={id:target.id,distance:previous.distance};
        } else if ((p.choice==='depart' && !ongoing) || (p.choice==='follow' && ongoing)) {
          const next=followEscort(target,previous,p,now());
          if (next.distance>=ESCORT.length) {
            receipt.outcome='arrived';
            // Keep the last verified sample if saving fails so the client can hold/retry.
            write(file,validateV2(state));
            escortTrack=null;
            return project(state);
          }
          escortTrack={id:target.id,...next};
        } else throw new Error('货舰暂未处于该航行阶段。');
        return {...project(state), escort:{distance:escortTrack.distance,moving:escortTrack.time!==undefined}};
      }
    } else if (action === 'resolve-buoy') {
      const region=state.transit?.region ?? 'sol';
      const receipt=state.encounters?.find(e=>e.id===p?.id && e.kind==='buoy');
      const system=neighborSystem(state.universe);
      const target=encounterSites(state.universe,region).find(row=>row.id===receipt?.id && row.kind==='buoy');
      if (!target || region!==system.id) throw new Error('请先在当地扫描科学浮标委托。');
      if (receipt.outcome) return project(state);
      if (p.choice==='withdraw') {
        receipt.outcome='withdrawn';
      } else if (p.choice==='deploy') {
        if (p.sublight!==true || !buoyOrbit(system.planet,p.position,p.velocity)) {
          throw new Error('浮标不能自行制动。请先退出曲速并进入安全的近圆轨道。');
        }
        receipt.buoy={epoch_ms:Math.floor(wallTime()),position:p.position.slice(),velocity:p.velocity.slice()};
        receipt.outcome='deployed';
      } else throw new Error('这不是有效的浮标操作。');
    } else if (action === 'resolve-mediation') {
      const region=state.transit?.region ?? 'sol';
      const receipt=state.encounters?.find(e=>e.id===p?.id && e.kind==='mediation');
      const target=encounterSites(state.universe,region).find(row=>row.id===receipt?.id && row.kind==='mediation');
      if (!target) throw new Error('请先在当地扫描重叠的导航广播。');
      if (receipt.outcome) return project(state);
      const contacts=diplomacyContacts(target);
      if (p.choice==='withdraw') {
        receipt.outcome='withdrawn';
      } else if (p.choice==='consult') {
        const i=p.operator;
        if ((i!==0 && i!==1) || p.sublight!==true || !siteInRange(contacts[i],p.position)) {
          throw new Error('请抵达对应一方的通讯中继，退出曲速后再询问。');
        }
        if ((receipt.negotiationMask ?? 0)&(1<<i)) return project(state);
        receipt.negotiationMask=(receipt.negotiationMask ?? 0)|(1<<i);
      } else if (p.choice==='propose') {
        if (receipt.negotiationMask!==DIPLOMACY.both) throw new Error('尚未收齐双方的频道条件。');
        if (p.sublight!==true || !contacts.some(relay=>siteInRange(relay,p.position))) {
          throw new Error('请在任一方通讯中继的覆盖范围内提交。');
        }
        if (!validAllocation(state.universe.seed,p.plan)) {
          throw new Error('方案未获双方同意：两方必须各用自身支持且互不相同的频道。');
        }
        receipt.channelPlan=p.plan.slice();
        receipt.outcome='settled';
      } else throw new Error('这不是有效的协调操作。');
    } else if (action === 'resolve-shadow') {
      const region=state.transit?.region ?? 'sol';
      const receipt=state.encounters?.find(record=>record.id===p?.id && record.kind==='shadow');
      const survey=shadowSurvey(state.universe,region,receipt);
      if (!survey) throw new Error('请先在当地扫描遗迹弱回波。');
      if (receipt.outcome) return project(state);
      if (p.choice==='withdraw') {
        receipt.outcome='withdrawn';
      } else if (p.choice==='observe') {
        const reading=shadowReading(survey.plan,p.position);
        if (p.sublight!==true || !reading?.altitudeOK) throw new Error('请先进入安全观测高度并退出曲速。');
        if (!reading.shadowed) throw new Error('直射星光还未被完全遮挡，无法记录。');
        receipt.outcome='observed';
      } else throw new Error('这不是有效的背阴观测操作。');
    } else if (action === 'install-shield-upgrade') {
      if (state.engineering) return project(state);
      if (!state.fieldwork?.receipt || earned(state) < SHIELD_UPGRADE.lifetimeRequired
          || earned(state) < SHIELD_UPGRADE.cost) {
        throw new Error('先上传邻星系测绘，解锁工程图。');
      }
      if (state.transit?.region !== 'sol' || !nearEarthDockOrbit(p)) {
        throw new Error('必须在地球轨道船坞办理升级。');
      }
      state.engineering = {id:SHIELD_UPGRADE.id,cost:SHIELD_UPGRADE.cost,
        station:EARTH_DOCK_ID,location:p.slice()};
    } else {
      throw new Error('未知探索指令。');
    }
    write(file, validateV2(state));
    if (action==='resolve-escort') escortTrack=null;
    return project(state);
  }
  return { open, execute };
}
