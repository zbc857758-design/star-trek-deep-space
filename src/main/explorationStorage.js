import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { replaceJson } from './worldStorage.js';
import { EARTH_DOCK_ID, SHIELD_UPGRADE, nearEarthDockOrbit } from '../shared/exploration/engineering.js';
import { canSurveyPlanet,createPlanetSurvey,validPlanetSurvey } from '../shared/galaxy/planetSurvey.js';
import { compactReading, COMPACT_RESEARCH_REWARD } from '../shared/galaxy/compactResearch.js';
import { GALAXY_SCHEMA, galaxySystem } from '../shared/galaxy/generation.js';
import { createLiveGalaxyOrbit, validLiveGalaxyOrbit, compileGalaxySceneOrbit } from '../shared/galaxy/liveOrbit.js';
import { sevenLaneSummary, sevenLaneWaypoints, sevenLaneScene, compileSevenTrack, SEVEN_TRACK_VERSION } from '../shared/galaxy/sevenLane.js';
import { orbitPreviewLane, orbitPreviewScene, PREVIEW_VERSION, PREVIEW_CONFIG } from '../shared/galaxy/orbitPreviewLane.js';
import { firstGalaxyLane, firstGalaxySummary } from '../shared/galaxy/firstLane.js';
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
let sevenReference, lagrangeReference;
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

const previewLocal = (state) => {
  for (const [kind, visit] of Object.entries(state.orbitPreviews ?? {})) {
    if (state.transit?.region===visit.id) {
      return orbitPreviewScene(state.universe,kind,visit,kind==='lagrange' ? lagrangePreviewTrack().data : undefined);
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
  const system = state.trail ? neighborSystem(universe) : null;
  const galaxy=state.galaxyVisit===undefined ? null : firstGalaxyLane(universe);
  if (galaxy && (!state.fieldwork?.receipt || !state.transit || state.galaxyVisit?.schema!==GALAXY_SCHEMA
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
  const seven=state.sevenVisit===undefined ? null : sevenLaneWaypoints(universe);
  if (seven && (!state.fieldwork?.receipt || !state.transit || state.sevenVisit.schema!==SEVEN_TRACK_VERSION ||
      state.sevenVisit.id!==seven.id || !Number.isSafeInteger(state.sevenVisit.epoch_s) || state.sevenVisit.epoch_s<0)) {
    throw new Error('七曜试飞档案无效；数据未覆盖。');
  }
  const previewLanes=[];
  if (state.orbitPreviews!==undefined) {
    if (!state.orbitPreviews || typeof state.orbitPreviews!=='object' || Array.isArray(state.orbitPreviews) ||
        !state.fieldwork?.receipt || !state.transit) throw new Error('轨道观测档案无效；数据未覆盖。');
    for (const [kind,visit] of Object.entries(state.orbitPreviews)) {
      if(!Object.hasOwn(PREVIEW_CONFIG,kind))throw new Error('轨道观测档案无效；数据未覆盖。');
      const lane=orbitPreviewLane(universe,kind);
      if (!lane || visit?.id!==lane.id || visit.schema!==PREVIEW_VERSION || !Number.isSafeInteger(visit.epoch_s) || visit.epoch_s<0) {
        throw new Error('轨道观测档案无效；数据未覆盖。');
      }
      previewLanes.push(lane);
    }
  }
  if (state.transit != null) {
    const t = state.transit;
    const frontier=state.fieldwork?.receipt && system ? frontierSystem(universe) : null;
    const lane=t.via == null ? system : t.via===frontier?.id ? frontier : t.via===galaxy?.id ? galaxy : t.via===seven?.id ? seven : previewLanes.find(l=>l.id===t.via);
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
    !state.fieldwork?.receipt || state.frontierVisit !== frontierSystem(universe).id)) {
    throw new Error('星系到访记录无效；数据未覆盖。');
  }
  if (state.encounters != null) {
    const pool=['sol'];
    if (system) pool.push(system.id);
    if (state.fieldwork?.receipt) pool.push(frontierSystem(universe).id);
    const known=new Map(pool.flatMap(id=>encounterSites(universe,id)).map(site=>[site.id,site.kind]));
    if (!Array.isArray(state.encounters) || state.encounters.length>known.size
        || state.encounters.some((e,i)=>e?.status!=='discovered' || !known.has(e.id)
          || known.get(e.id)!==e.kind || !validEncounterOutcome(e,universe.seed,system?.planet) || state.encounters.findIndex(x=>x?.id===e.id)!==i)) {
      throw new Error('巡航发现档案无效；数据未覆盖。');
    }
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
  surveyed: state.surveyed,
  uploaded: state.ledger.length > 0,
  lifetime: earned(state),
  balance: earned(state) - (state.engineering?.cost ?? 0),
  shieldUpgrade: state.engineering?.id === SHIELD_UPGRADE.id,
  checkpoint: state.transit?.checkpoint ?? state.trail?.checkpoint ?? state.checkpoint,
  region: state.transit?.region ?? 'sol',
  neighbor: state.trail ? neighborSystem(state.universe) : null,
  frontier: state.fieldwork?.receipt ? frontierSystem(state.universe) : null,
  frontierVisited: typeof state.frontierVisit==='string',
  galaxy: state.fieldwork?.receipt ? firstGalaxySummary(state.universe) : null,
  galaxyLocal: state.galaxyVisit?.id===state.transit?.region && state.galaxyVisit
    ? firstGalaxyLane(state.universe,state.galaxyVisit.liveOrbit) : null,
  galaxyVisited: !!state.galaxyVisit,
  seven:state.fieldwork?.receipt ? sevenLaneSummary(state.universe) : null,
  orbitPreviews:state.fieldwork?.receipt ? Object.keys(PREVIEW_CONFIG).map(kind=>orbitPreviewLane(state.universe,kind)).filter(Boolean) : [],
  orbitPreviewLocal:previewLocal(state),
  compactResearch:state.compactResearch ? {
    id:state.compactResearch.id,uploaded:state.compactResearch.uploadedAt_ms!==null,
    reward:COMPACT_RESEARCH_REWARD,reading:state.compactResearch.reading,
  } : null,
  sevenLocal:state.sevenVisit?.id===state.transit?.region && state.sevenVisit
    ? sevenLaneScene(state.universe,state.sevenVisit,sevenPreviewTrack().data) : null,

  galaxySurveys: state.galaxyVisit?.surveys?.map(({id,version,source,recordedAt_ms,confidence,data})=>({
    id,version,source,recordedAt_ms,confidence,data:{radius_m:data.radius_m,gravity_mm_s2:data.gravity_mm_s2},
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

export function createExplorationStore(userDir, { write = replaceJson, now = ()=>performance.now(), wallTime = ()=>Date.now() } = {}) {
  let channel=null, corridorTrail=null, escortTrack=null; // Neither unfinished sequence persists across a restart.
  const file = path.join(userDir, 'exploration', 'campaign-v1.json');
  function load() {
    try {
      const state = JSON.parse(fs.readFileSync(file, 'utf8'));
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
    if (existing) return projection(existing);
    const campaignId = randomUUID();
    const state = validateV2({ version: VERSION, campaignId, surveyed: false, ledger: [], checkpoint: null,
      universe: { namespace: campaignId, seed: randomBytes(4).readUInt32BE(0), generation: GENERATOR_VERSION },
      trail: null,
    });
    write(file, state);
    return projection(state);
  }
  function execute(action, p) {
    const state = load();
    if (!state) throw new Error('请先开启探索存档。');
    if (action === 'scan') {
      if (state.surveyed) return projection(state);
      if (!inScienceRange('moon', p)) throw new Error('需在月球轨道扫描区内完成测绘。');
      state.surveyed = true;
      state.checkpoint = p.slice();
    } else if (action === 'upload') {
      if (state.ledger.length) return projection(state);
      if (!state.surveyed) throw new Error('没有待上传的测绘记录。');
      if (!finiteVector(p)) throw new Error('舰船状态不可用，稍后重试。');
      state.ledger.push({ id: STAGE, amount: REWARD, method:'ship' });
    } else if (action === 'scan-site') {
      if (!state.ledger.length || !siteInRange(surveySite(state.universe), p)) {
        throw new Error('请在深空信号覆盖范围内完成扫描。');
      }
      if (state.trail) return projection(state);
      state.trail = { id: surveySite(state.universe).id, checkpoint: p.slice() };
    } else if (action === 'jump-out' || action === 'jump-frontier' || action === 'jump-galaxy' || action === 'jump-seven' || (typeof action==='string' && action.startsWith('jump-') && Object.hasOwn(PREVIEW_CONFIG,action.slice(5))) || action === 'jump-home') {
      channel=null; corridorTrail=null; escortTrack=null;
      if (!state.trail) throw new Error('请先完成深空信号调查。');
      const region=state.transit?.region ?? 'sol';
      const neighbor=neighborSystem(state.universe);
      const frontier=state.fieldwork?.receipt ? frontierSystem(state.universe) : null;
      if (action==='jump-frontier' && !frontier) throw new Error('请先上传邻星系测绘，解锁新星系航线。');
      const galaxy=state.fieldwork?.receipt && (action==='jump-galaxy' || state.galaxyVisit)
        ? firstGalaxyLane(state.universe) : null;
      if (action==='jump-galaxy' && !galaxy) throw new Error('请先上传邻星系测绘，解锁银河航线。');
      const seven=state.fieldwork?.receipt && (action==='jump-seven' || state.sevenVisit) ? sevenLaneWaypoints(state.universe) : null;
      if (action==='jump-seven' && !seven) throw new Error('请先上传邻星系测绘，解锁七曜航线。');
      const previewKind=action==='jump-home'
        ? Object.keys(state.orbitPreviews ?? {}).find(k=>state.orbitPreviews[k].id===region)
        : Object.hasOwn(PREVIEW_CONFIG,action.slice(5)) ? action.slice(5) : null;
      if (previewKind && !state.fieldwork?.receipt) throw new Error('请先上传邻星系测绘，解锁轨道观测航线。');
      const activePreview=previewKind ? orbitPreviewLane(state.universe,previewKind) : null;
      if (previewKind && !activePreview) throw new Error('该星区未发现可用观测航线。');
      const lane=activePreview ?? (action==='jump-seven' || (action==='jump-home' && region===seven?.id) ? seven
        : action==='jump-galaxy' || (action==='jump-home' && region===galaxy?.id) ? galaxy
        : action==='jump-frontier' || (action==='jump-home' && region===frontier?.id) ? frontier : neighbor);
      const outbound=action!=='jump-home';
      if (region !== (outbound ? 'sol' : lane.id)
          || !siteInRange(outbound ? lane.departure : lane.returnGate, p)) {
        throw new Error('船不在当前星系的跃迁航点。');
      }
      if (action==='jump-galaxy' && !state.galaxyVisit) {
        // Keep a valid old-format rollback before attempting the first P1 write.
        const backup=path.join(path.dirname(file),'campaign-pre-p1.json');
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
        const duration=previewKind==='lagrange' ? lagrangePreviewTrack().duration_s : Infinity;
        if (prior && now_s>=prior.epoch_s+duration) throw new Error('轨道星历已过期；航路暂不开放。');
        state.orbitPreviews??={};
        state.orbitPreviews[previewKind]??={schema:PREVIEW_VERSION,id:lane.id,epoch_s:now_s};
      }
      state.transit={region:outbound ? lane.id : 'sol',checkpoint:outbound ? lane.arrival : lane.homeArrival,
        ...(lane===neighbor ? {} : {via:lane.id})};
      if (action==='jump-frontier') state.frontierVisit=frontier.id;
    } else if (action === 'scan-galaxy-planet') {
      const local=state.galaxyVisit?.id===state.transit?.region && state.galaxyVisit
        ? firstGalaxyLane(state.universe,state.galaxyVisit.liveOrbit) : null;
      let planet=local?.planets.find(point=>point.id===p?.id);
      if (!planet) throw new Error('请选择当前星系内的一颗行星。');
      const records=state.galaxyVisit.surveys ?? [];
      if (records.some(r=>r.id===planet.id)) return projection(state);
      if (planet.liveOrbit) {
        const t=p.orbitTime_s, wall=wallTime()/1000;
        if (!Number.isFinite(t) || t < planet.liveOrbit.epoch_s || Math.abs(wall-t) > 1800) {
          throw new Error('星历时间尚未同步。');
        }
        const motion=compileGalaxySceneOrbit(planet.liveOrbit)(t);
        planet={...planet,orbitPos_m:motion.position,orbitVelocity_m_s:motion.velocity};
      }
      if (!canSurveyPlanet(planet,p.position,p.velocity,p.sublight)) {
        throw new Error('仅可在目标行星安全测绘范围内，退出曲速并降低速度后采样。');
      }
      state.galaxyVisit.surveys=[...records,createPlanetSurvey(planet,wallTime())];
    } else if (action === 'scan-neighbor') {
      const system = state.trail ? neighborSystem(state.universe) : null;
      if (!system || state.transit?.region !== system.id || !planetSurveyRange(system.planet,p)) {
        throw new Error('需在邻星系行星的安全测绘轨道内完成扫描。');
      }
      if (state.fieldwork) return projection(state);
      state.fieldwork = {id:system.planet.id,location:p.slice(),receipt:null};
    } else if (action === 'upload-neighbor') {
      if (state.fieldwork?.receipt) return projection(state);
      if (!state.fieldwork) throw new Error('没有待上传的邻星系测绘记录。');
      if (!finiteVector(p)) throw new Error('舰船状态不可用，稍后重试。');
      state.fieldwork.receipt = {id:state.fieldwork.id,amount:NEIGHBOR_REWARD,method:'ship'};
    } else if (action === 'observe-compact') {
      const scene=previewLocal(state);
      const reading=compactReading(scene,p);
      if (!reading||p?.id!==scene.optics.id) {
        throw new Error('请在本黑洞的安全观测点停稳，退出曲速后采集。');
      }
      if (state.compactResearch) return projection(state);
      state.compactResearch={id:scene.optics.id,epoch_s:scene.epoch_s,reading,
        sample:{position:p.position.slice(),velocity:p.velocity.slice(),sublight:true},
        capturedAt_ms:Math.max(scene.epoch_s*1000,Math.floor(wallTime())),uploadedAt_ms:null};
    } else if (action === 'upload-compact') {
      const r=state.compactResearch;
      if(!r||p?.id!==r.id)throw new Error('没有待上传的黑洞观测数据。');
      if(r.uploadedAt_ms!==null)return projection(state);
      r.uploadedAt_ms=Math.max(r.capturedAt_ms,Math.floor(wallTime()));
    } else if (action === 'discover-encounter') {
      const region=state.transit?.region ?? 'sol';
      const records=state.encounters ?? [];
      if (records.some(record=>record.id===p?.id)) return projection(state);
      const receipt=discoverEncounter(state.universe,region,p?.id,p?.position,records.map(r=>r.id));
      if (!receipt) throw new Error('只有抵达当前星系的信号范围，才能记录巡航发现。');
      state.encounters=[...records,receipt];
    } else if (action === 'resolve-q') {
      const region=state.transit?.region ?? 'sol';
      const target=encounterSites(state.universe,region).find(row=>row.id===p?.id && row.kind==='anomaly');
      const receipt=state.encounters?.find(record=>record.id===p?.id);
      if (!target || receipt?.kind!=='anomaly') throw new Error('请先在当地扫描这处未知回波。');
      if (receipt.outcome) return projection(state);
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
      if (receipt.outcome) return projection(state);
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
      if (receipt.outcome) return projection(state);
      if (p.choice==='withdraw') {
        receipt.outcome='withdrawn';
      } else if (p.choice==='sample') {
        const view=observations.find(point=>point.id===p.waypoint);
        if (!view || !siteInRange(view,p.position)) throw new Error('请飞到所选观测位范围内再进行被动采样。');
        if ((receipt.surveyMask ?? 0)&view.bit) return projection(state);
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
        return projection(state);
      }
      if (receipt.outcome) return projection(state);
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
        if (receipt.invited) return projection(state);
        const stamp=now();
        if (p.choice==='start') {
          channel={id:receipt.id, first:stamp, last:stamp};
        } else if (channel?.id!==receipt.id || stamp<channel.last || stamp-channel.last>CONTACT_PROTOCOL.maxGap_ms) {
          channel=null;
          throw new Error('监听中断。请在边界外重新开始。');
        }
        channel.last=stamp;
        const left=CONTACT_PROTOCOL.hold_ms-(stamp-channel.first);
        if (left>0) return {...projection(state),contactWait_ms:left};
        receipt.invited=true;
        channel=null;
      } else throw new Error('这不是有效的接触操作。');
    } else if (action === 'resolve-voyager') {
      const region=state.transit?.region ?? 'sol';
      const receipt=state.encounters?.find(record=>record.id===p?.id && record.kind==='voyager');
      const anchor=receipt && encounterSites(state.universe,region).find(row=>row.id===receipt.id);
      if (!anchor) throw new Error('请先在当地扫描旧式信标。');
      if (receipt.outcome) return projection(state);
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
      if (receipt.outcome) return projection(state);
      if (p.choice==='withdraw') {
        receipt.outcome='withdrawn';
      } else if (isFacilityPower(p.choice)) {
        if (receipt.facilityPower===p.choice) return projection(state);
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
        return projection(state);
      }
      if (receipt.outcome) return projection(state);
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
          return {...projection(state),corridorPercent:Math.max(0,Math.floor(100*reading.along/goal))};
        }
        receipt.outcome='verified';
        corridorTrail=null;
      } else throw new Error('这不是有效的廊道操作。');
    } else if (action === 'resolve-rescue') {
      const region=state.transit?.region ?? 'sol';
      const receipt=state.encounters?.find(record=>record.id===p?.id && record.kind==='rescue');
      if (!receipt) throw new Error('请先在当地扫描漂移救生舱。');
      if (receipt.outcome) return projection(state);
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
          if (receipt.rescueAboard) return projection(state);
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
      if (receipt.outcome) return projection(state);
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
            return projection(state);
          }
          escortTrack={id:target.id,...next};
        } else throw new Error('货舰暂未处于该航行阶段。');
        return {...projection(state), escort:{distance:escortTrack.distance,moving:escortTrack.time!==undefined}};
      }
    } else if (action === 'resolve-buoy') {
      const region=state.transit?.region ?? 'sol';
      const receipt=state.encounters?.find(e=>e.id===p?.id && e.kind==='buoy');
      const system=neighborSystem(state.universe);
      const target=encounterSites(state.universe,region).find(row=>row.id===receipt?.id && row.kind==='buoy');
      if (!target || region!==system.id) throw new Error('请先在当地扫描科学浮标委托。');
      if (receipt.outcome) return projection(state);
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
      if (receipt.outcome) return projection(state);
      const contacts=diplomacyContacts(target);
      if (p.choice==='withdraw') {
        receipt.outcome='withdrawn';
      } else if (p.choice==='consult') {
        const i=p.operator;
        if ((i!==0 && i!==1) || p.sublight!==true || !siteInRange(contacts[i],p.position)) {
          throw new Error('请抵达对应一方的通讯中继，退出曲速后再询问。');
        }
        if ((receipt.negotiationMask ?? 0)&(1<<i)) return projection(state);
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
      if (receipt.outcome) return projection(state);
      if (p.choice==='withdraw') {
        receipt.outcome='withdrawn';
      } else if (p.choice==='observe') {
        const reading=shadowReading(survey.plan,p.position);
        if (p.sublight!==true || !reading?.altitudeOK) throw new Error('请先进入安全观测高度并退出曲速。');
        if (!reading.shadowed) throw new Error('直射星光还未被完全遮挡，无法记录。');
        receipt.outcome='observed';
      } else throw new Error('这不是有效的背阴观测操作。');
    } else if (action === 'install-shield-upgrade') {
      if (state.engineering) return projection(state);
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
    return projection(state);
  }
  return { open, execute };
}
