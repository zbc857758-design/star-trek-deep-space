import { createFreeMissionBoard } from './freeMissionBoard.js';
import { createGalaxyOverview } from './galaxyOverview.js';
import { compileRoamingFlight } from '../shared/galaxy/roamingFlight.js';
import { blackHoleFilmFraming } from '../shared/orbits/blackHoleFilmShot.js';
import { createBlackHoleExterior } from './space/blackHoleExterior.js';
import { compileOrbitPreview } from '../shared/galaxy/orbitPreviewLane.js';
import { createBlackHoleOptics } from './space/blackHoleOptics.js';
import { compileSevenTrack } from '../shared/galaxy/sevenLane.js';
import { compileGalaxySceneOrbit } from '../shared/galaxy/liveOrbit.js';
import { createWeatherAdvisories, overflightObservation } from '../shared/galaxy/orbitalWeather.js';
import { createOrbitalWeatherLayer } from './planet/orbitalWeatherLayer.js';
import { createLocalTerrainDetail } from './planet/localTerrainDetail.js';
import { createOrbitalRockAppearance } from './planet/orbitalRockAppearance.js';
import { orbitalRockSpec } from '../shared/galaxy/orbitalRock.js';
import { TERRAIN_DETAIL } from '../shared/galaxy/terrainDetailPolicy.js';
import { ROCK_PALETTE } from '../shared/galaxy/rockTerrain.js';
import { canResearchCivilization,inReceiverRange,researchOrbitAltitude } from '../shared/galaxy/civilizationSurvey.js';
import { MEET,rendezvousTarget,canCompleteRendezvous } from '../shared/galaxy/rendezvous.js';
import { PLANET_CLASS } from '../shared/galaxy/planetProfile.js';
import { PLANET_SURVEY,canSurveyPlanet } from '../shared/galaxy/planetSurvey.js';
import { BUOY, buoyOrbit, buoySignal } from '../shared/exploration/buoy.js';
import { DIPLOMACY, diplomacyContacts, diplomaticTerms, diplomacyRoutes } from '../shared/exploration/diplomacy.js';
import { ESCORT, escortSignal, escortHeading, escortFormation } from '../shared/exploration/escort.js';
import { CONTACT_PROTOCOL, inContactBand, distressRelay, facilityGuidance, FACILITY_RESULTS, isFacilityPower, DISTRESS_RESULTS, encounterDebrief, encounterSites, Q_PUZZLE, ruinsObservations, ruinsSampleCount, RUINS_RESULTS, VOYAGER_PROTOCOL, voyagerSignal, voyagerObservation, mirrorCorridor, measureMirrorCorridor, inMirrorCorridor, MIRROR_PROTOCOL, RESCUE_PROTOCOL, rescueSignal, canBoardRescue, canHandOffRescue, shadowSurvey, SHADOW_RESULTS } from '../shared/exploration/encounters.js';
import { FRONTIER_STAR_RADIUS_m, shadowReading, shadowRouteClear } from '../shared/exploration/shadow.js';
import { factionBadge } from './settings/factionBadge.js';
import { SHIELD_UPGRADE, nearEarthDockOrbit } from '../shared/exploration/engineering.js';
import { federationApproachStage, federationDockStatus, federationMapGuide, isFederationSpacedock, mountFederationService } from './federationService.js';
import { planetSurveyRange, siteInRange } from '../shared/exploration/generator.js';
import { inScienceRange } from '../shared/exploration/scienceRange.js';
import { createLanPeers, flightPhase } from './lanPeers.js';
// 渲染层入口：行星（cube-sphere LOD + 大气单次散射）+ 企业号 D + 飞行控制 + HUD
import {
  Scene, PerspectiveCamera, Color, Vector3, Quaternion, Group, Matrix4,
  DirectionalLight, HemisphereLight, AmbientLight, ACESFilmicToneMapping,
  Mesh, SphereGeometry, BoxGeometry, MeshStandardMaterial, MeshBasicMaterial,
} from 'three';
import { WebGPURenderer } from 'three/webgpu';
import { CONFIG, warpSpeed } from '../shared/config.js';
import { FlightController } from '../shared/flightController.js';
import { OrbitCameraRig } from '../shared/cameraRig.js';
import { cameraHullDistance, sweepHull } from '../shared/hullCollision.js';
import { loadShip } from './ship/shipModel.js';
import { MODEL_FREE_FLIGHT, MODEL_FREE_COLLISION } from '../shared/ship/modelFreeFlight.js';
import { PlanetSystem } from './planet/planetSystem.js';
import { PlanetFlight } from '../shared/planet/flightEnv.js';
import { R_PLANET, SUN_DIR, AIRLESS, PROFILE, PLANET_KEY } from '../shared/planet/constants.js';
import { PROFILES } from '../shared/planet/profiles.js';
import { terrainHeight } from '../shared/planet/terrain.js';
import { planWarpRoute,warpObstacles,warpSegmentBlocker } from '../shared/planet/warpRoute.js';
import { maxTerrainHeight, sweepSurface } from '../shared/planet/surfaceSweep.js';
import { createStarfieldTexture } from './space/starfield.js';
import { SolarView } from './space/solarView.js';
import { AU_m, EARTH_HELIO_POS_m } from '../shared/solar/solarBodies.js';
import { WarpFx } from './effects/warpFx.js';
import { ShipAudio } from './audio/shipAudio.js';
import { DEFAULT_BINDINGS, GamePreferences, eventKey, keyLabel } from './settings/preferences.js';
import { bindDisplayPreferences } from './settings/displayPreferences.js';
import { PauseMenu } from './settings/pauseMenu.js';
import { FirstOfficerTutorial, shouldOfferTutorial } from './settings/firstOfficerTutorial.js';
import { Autopilot } from './autopilot.js';
import { loadShipCatalog, presentStartScreen } from './startScreen.js';
import { CombatSystem } from './combat/CombatSystem.js';
import { NpcCombat } from './combat/npcCombat.js';
import { FxLayer } from './combat/fxLayer.js';
import { resolveShipModelUrl } from '../shared/ship/shipConfig.js';
import {
  placementOf, defaultOrbitKm, orbitBasis, bodyGamePos,
  helioToGame, gameToHelio, nearestBodyKeyHelio, detectionRadiusM,
} from '../shared/scenario/scenario.js';
import { OpsMenu } from './opsMenu.js';
import { DETECT_R_m, DockingSystem, dockingPose } from './docking.js';

const canvas = document.getElementById('view');
const el = {
  throttle: document.getElementById('hud-throttle'),
  speed: document.getElementById('hud-speed'),
  vspeed: document.getElementById('hud-vspeed'),
  alt: document.getElementById('hud-alt'),
  warp: document.getElementById('hud-warp'),
  time: document.getElementById('hud-time'),
  banner: document.getElementById('hud-msg'),
};
let opsMenu = null;
let cameraMode = 'rigid';               // rigid = 旧/默认刚性跟随；lag = 相机姿态慢半拍
try {
  const savedCamMode = localStorage.getItem('cameraMode');
  if (savedCamMode === 'lag' || savedCamMode === 'rigid') cameraMode = savedCamMode;
} catch { /* localStorage 不可用时保持默认 */ }

// ---------------- 性能采样（仅 ?perf=1 开启，不影响正常游戏）
const PERF = new URLSearchParams(location.search).has('perf');
const perfRec = PERF ? { acc: null, frames: 0, sum: {}, log: [], max: 0, maxFrame: null, spikes: 0 } : null;
function perfMark() {
  if (!PERF) return null;
  if (!perfRec.acc) {
    const t0 = performance.now();
    perfRec.acc = { t0, _mark: t0, physics: 0, aiCam: 0, world: 0, fxHud: 0, render: 0 };
  }
  return perfRec.acc;
}
function perfAccum(acc, key) {
  if (!PERF || !acc) return;
  const t = performance.now();
  acc[key] = t - (acc._mark ?? acc.t0);
  acc._mark = t;
}
function perfFinish(acc) {
  if (!PERF || !acc) return;
  perfRec.frames++;
  const total = performance.now() - acc.t0;
  if (total > perfRec.max) {
    perfRec.max = total;
    perfRec.maxFrame = {
      total: +total.toFixed(1),
      physics: +(acc.physics ?? 0).toFixed(1),
      aiCam: +(acc.aiCam ?? 0).toFixed(1),
      world: +(acc.world ?? 0).toFixed(1),
      fxHud: +(acc.fxHud ?? 0).toFixed(1),
      render: +(acc.render ?? 0).toFixed(1),
    };
  }
  if (total > 33.4) perfRec.spikes++;
  for (const k of ['physics', 'aiCam', 'world', 'fxHud', 'render']) {
    perfRec.sum[k] = (perfRec.sum[k] ?? 0) + (acc[k] ?? 0);
  }
  perfRec.sum.total = (perfRec.sum.total ?? 0) + total;
  perfRec.acc = null;
  if (perfRec.frames >= 60) {
    const n = perfRec.frames;
    const rep = { fps: +(1000 * n / perfRec.sum.total).toFixed(1), ms: {} };
    for (const k of ['physics', 'aiCam', 'world', 'fxHud', 'render']) rep.ms[k] = +(perfRec.sum[k] / n).toFixed(2);
    rep.ms.total = +(perfRec.sum.total / n).toFixed(2);
    rep.maxMs = +perfRec.max.toFixed(1);
    rep.maxFrame = perfRec.maxFrame;
    rep.spikes = perfRec.spikes;
    perfRec.log.push(rep);
    if (perfRec.log.length > 20) perfRec.log.shift();
    console.log('PERF_REPORT ' + JSON.stringify(rep));
    perfRec.frames = 0;
    perfRec.sum = {};
    perfRec.max = 0;
    perfRec.maxFrame = null;
    perfRec.spikes = 0;
  }
}
window.__perf = {
  enabled: PERF,
  log: () => perfRec?.log ?? [],
  reset: () => {
    if (!perfRec) return;
    perfRec.acc = null; perfRec.frames = 0; perfRec.sum = {}; perfRec.log = [];
    perfRec.max = 0; perfRec.maxFrame = null; perfRec.spikes = 0;
  },
};

const scene = new Scene();
let lanPeers = null;
const lanModels = new Map();
function updateLan(dt) {
  if (!lanPeers || !shipReady) return;
  const phase = flightPhase({warp:env.warpActive,pending:warpPending,navState:nav.state,
    intercept:autopilot.mode==='warp-intercept'});
  lanPeers.frame(dt,env.p,controller.quaternion,{
    length:playerDef.length_m, ship:playerDef.classId ?? playerDef.id,
    name:playerDef.shortName ?? playerDef.name ?? playerDef.id,
    phase,target:nav.target ?? null,
  },camWorld);
}
scene.background = new Color(0x03050a);

const camera = new PerspectiveCamera(
  CONFIG.camera.fovDeg,
  window.innerWidth / window.innerHeight,
  CONFIG.camera.near,
  CONFIG.camera.far,
);

// ---------------- 渲染器（WebGPU + reversedDepthBuffer）
let renderer;
let fxLayer = null;              // 武器特效叠加层（单独渲染 + bloom，再加色合成回主画面）
let backendName = 'unknown';
async function createRenderer() {
  try {
    // 本机 Chromium 不支持 adapter 的 featureLevel:'compatibility'（three r187 默认请求），
    // 因此自行创建 adapter/device 并注入，避免 WebGPU 被误判不可用。
    let device = null;
    const forceWebGL = new URLSearchParams(location.search).has('webgl');
    if (!forceWebGL && navigator.gpu) {
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (adapter) {
        try { device = await adapter.requestDevice(); } catch (e) { console.warn('requestDevice 失败', e); }
      }
      console.log('GPU_DIAG ' + JSON.stringify({ gpu: true, adapter: !!adapter, device: !!device, secure: isSecureContext }));
    } else {
      console.log('GPU_DIAG ' + JSON.stringify({ gpu: Boolean(navigator.gpu), forceWebGL, secure: isSecureContext }));
    }
    // Three r187 disables log depth if reversed depth survives backend init.
    // If WebGL2 has no EXT_clip_control, keep log depth instead of silently
    // using ordinary depth with the scene's 0.5 m–1e9 m clipping range.
    const depth = { reversedDepthBuffer: true, logarithmicDepthBuffer: true };
    renderer = device
      ? new WebGPURenderer({ canvas, antialias: true, device, ...depth })
      : new WebGPURenderer({ canvas, antialias: true, forceWebGL: true, ...depth });
    await renderer.init();
    backendName = renderer.backend?.isWebGPUBackend ? 'WebGPU' : 'WebGL2(fallback)';
  } catch (err) {
    console.warn('WebGPU 初始化失败，回退 WebGL2：', err?.message || err);
    renderer = new WebGPURenderer({ canvas, antialias: true, forceWebGL: true, logarithmicDepthBuffer: true });
    await renderer.init();
    backendName = 'WebGL2(fallback)';
  }
  console.log('GPU_DEPTH ' + JSON.stringify({
    backend: backendName,
    mode: renderer.reversedDepthBuffer ? 'reversed' : (renderer.logarithmicDepthBuffer ? 'logarithmic' : 'standard'),
  }));
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  // 自适应分辨率：高负载（<约 42 fps）时逐级降 DPR，恢复后再升回，避免长时间拖影卡顿
  const BASE_DPR = Math.min(window.devicePixelRatio || 1, 2);
  let dprCur = BASE_DPR;
  let dprT = 0, dprN = 0;
  const applyDpr = () => {
    renderer.setPixelRatio(dprCur);
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  window.__adaptQuality = (dt) => {
    if (document.hidden) return;
    dprT += dt; dprN++;
    if (dprT < 2) return;
    const avg = dprT / dprN;
    dprT = 0; dprN = 0;
    if (avg > 0.0235 && dprCur > 1.25) {
      dprCur = Math.max(1.25, +(dprCur - 0.25).toFixed(2));
      applyDpr();
    } else if (avg < 0.0125 && dprCur < BASE_DPR - 1e-3) {
      dprCur = Math.min(BASE_DPR, +(dprCur + 0.25).toFixed(2));
      applyDpr();
    }
  };
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
}

// ---------------- 光照（太阳方向与大气散射一致；强度可在 profile.lighting 覆盖）
const sunDir = new Vector3(...SUN_DIR).normalize();
const LIGHT = PROFILE.lighting ?? {};
const sun = new DirectionalLight(0xfff4e0, LIGHT.sun ?? CONFIG.planetScene.sunIntensity);
sun.position.copy(sunDir).multiplyScalar(1e5);
scene.add(sun);
scene.add(sun.target);
// 无大气天体：没有天空补光，环境光弱、反差硬（数值来自 profile）
const hemi = new HemisphereLight(LIGHT.sky ?? 0x9fc4ff, LIGHT.ground ?? 0x1a2233, LIGHT.hemi ?? (AIRLESS ? 0.16 : 0.35));
scene.add(hemi);
const ambient = new AmbientLight(LIGHT.ambientColor ?? (AIRLESS ? 0x2a2a2a : 0x223344), LIGHT.ambient ?? (AIRLESS ? 0.16 : 0.25));
scene.add(ambient);
const baselineLights={sun:sun.intensity,sunColor:sun.color.clone(),hemi:hemi.intensity,ambient:ambient.intensity};
const diskLightDirection=new Vector3();
let diskLightsActive=false;
function updateBlackHoleLights(profile,center) {
  if(!profile || !center){
    if(diskLightsActive){
      sun.position.copy(sunDir).multiplyScalar(1e5);sun.intensity=baselineLights.sun;
      sun.color.copy(baselineLights.sunColor);hemi.intensity=baselineLights.hemi;ambient.intensity=baselineLights.ambient;
    }
    diskLightsActive=false;
    return;
  }
  diskLightsActive=true;
  diskLightDirection.set(...center).sub(camWorld);
  const rangeRg=diskLightDirection.length()*1024/profile.rg_m;
  // Stylized local irradiance follows the emitting disk. A quiet hole does not light the hull.
  sun.position.copy(diskLightDirection.normalize()).multiplyScalar(1e5);
  sun.color.setHex(0xffcb95);
  sun.intensity=Math.min(3.2,Math.sqrt(profile.feeding)*1.85*(55/Math.max(26,rangeRg))**2);
  hemi.intensity=.055;ambient.intensity=.071;
}

// ---------------- 星空背景（equirect 贴图，WebGPU 下 Points 点精灵不可用）
scene.background = createStarfieldTexture(2048, 1024);
// 白天近地面大气很亮，星星应被冲淡；随高度上升逐渐显现（真实感）
// 曲线用 t^1.8：20 km 仍几乎看不见星，60 km 以上才明显。
const starFade = { lo_m: 0, hi_m: 80000 };
function updateStarVisibility() {
  // 无大气天体（月球/火星等）：没有白天散射，天空始终是星空
  const nb = env.nearestBody();
  if ((nb.body.profile?.atmo?.top_m ?? 0) <= 0) {
    scene.backgroundIntensity = 1;
    return;
  }
  const h = Math.max(0, env.altitude);
  const t = Math.max(0, Math.min(1, (h - starFade.lo_m) / (starFade.hi_m - starFade.lo_m)));
  scene.backgroundIntensity = 0.02 + 0.98 * Math.pow(t, 1.8);
}

// ---------------- 太阳本体：由太阳系渲染层统一提供（真实位置/真实视直径）

// ---------------- 飞船 / 行星物理
const shipRoot = new Group();
scene.add(shipRoot);
// 曲速表现层：视觉（不接管任何玩法状态，只读 env.warpActive）+ 音效
let preferenceStorage;
try { preferenceStorage = window.localStorage; } catch { /* disabled profile */ }
const preferences = new GamePreferences(preferenceStorage);
const shipAudio = new ShipAudio(CONFIG.audio);
shipAudio.setVolumes(preferences.volumes);
shipAudio.init();
// Unlock sound on title/menu interaction as well as the flight canvas.
function unlockShipAudio(e) {
  if (!e.isTrusted) return;
  shipAudio.resume();
  if (shipAudio.ctx?.state==='running') {
    window.removeEventListener('pointerdown',unlockShipAudio,true);
    window.removeEventListener('keydown',unlockShipAudio,true);
  }
}
window.addEventListener('pointerdown',unlockShipAudio,true);
window.addEventListener('keydown',unlockShipAudio,true);
const warpFx = new WarpFx({ scene, camera, shipRoot, cfg: CONFIG.warpFx });
window.__warpFx = warpFx;
// 调试/演示用：按 key 查询太阳系天体（真实游戏坐标 + 半径）
window.__solarInfo = (key) => {
  const p = PROFILES[key];
  return p ? { pos: p.orbitPos_m.slice(), R: p.radius_m, name: p.name } : null;
};
window.__shipAudio = shipAudio;
const controller = new FlightController(CONFIG);
const env = new PlanetFlight(controller, CONFIG);
env.initParked();
// 飞走完成（按下 Z 后正好 2 s，与进入音效卡点）才真正进入曲速
warpFx.onEngaged = () => {
  const allowed = warpPending && !docking.busy;
  warpPending = false;
  if (allowed && (!nav.target || (planSelectedWarp()&&!nav.course.result.alreadyThere))) {
    // The selected target can move during alignment and the two-second charge.
    // Only samples taken after cruise begins may be used to detect overshoot.
    nav.minDist=Infinity;
    env.manualWarpSafety=!nav.target;
    env.setWarp(true);
  } else {
    // A docking state change may have taken ownership during the start effect.
    warpFx.beginExit();
    combat?.cancelNacelles();
    if(allowed)flashBanner('未进入曲速：航线已变化或已在抵达范围。');
  }
  refreshWarpUi();
};

// ---------------- AI 舰船（同级舰共享一个类文件夹，实例来自 ships/index.json）
const aiShips = [];
let playerDef = null;
let playerGroup = null;
let combat = null;
let npcCombat = null;
const DEFAULT_AI_ORBITS = [
  { alt_m: 1200e3, inc_deg: 28, node_deg: 20, phase: 0.6 },
  { alt_m: 2600e3, inc_deg: 57, node_deg: 140, phase: 2.4 },
];
const EARTH_MU = 3.986004418e14;
const _aiX = new Vector3();
const _aiY = new Vector3();
const _aiZ = new Vector3();
const _aiF = new Vector3();
const _aiU = new Vector3();
const _aiR = new Vector3();
const _aiM = new Matrix4();
const _aiQ = new Quaternion();

/** 让 AI 舰机头朝向某点（+Z = 船头，+Y 尽量取当地竖直） */
function aiFaceQuat(pos, target, upHint = [0, 1, 0]) {
  _aiF.set(target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]);
  if (_aiF.lengthSq() < 1e-12) _aiF.set(0, 0, 1);
  _aiF.normalize();
  _aiU.set(upHint[0], upHint[1], upHint[2]);
  if (Math.abs(_aiU.dot(_aiF)) > 0.995) _aiU.set(0, 0, 1);
  _aiR.crossVectors(_aiU, _aiF).normalize();
  _aiU.crossVectors(_aiF, _aiR).normalize();
  return new Quaternion().setFromRotationMatrix(_aiM.makeBasis(_aiR, _aiU, _aiF));
}

/** 轨道相位处的位姿（位置 + 切向姿态） */
function aiOrbitPose(body, R, e1, e2, omega, phase) {
  const c = Math.cos(phase), sn = Math.sin(phase);
  const rel = [
    (e1[0] * c + e2[0] * sn) * R,
    (e1[1] * c + e2[1] * sn) * R,
    (e1[2] * c + e2[2] * sn) * R,
  ];
  const pos = [body.center[0] + rel[0], body.center[1] + rel[1], body.center[2] + rel[2]];
  const tangent = [
    -e1[0] * sn + e2[0] * c,
    -e1[1] * sn + e2[1] * c,
    -e1[2] * sn + e2[2] * c,
  ].map((v) => v * Math.sign(omega));
  const up = rel;
  const x = new Vector3().crossVectors(new Vector3(...up), new Vector3(...tangent)).normalize();
  const y = new Vector3().crossVectors(new Vector3(...tangent), x).normalize();
  const quat = new Quaternion().setFromRotationMatrix(
    new Matrix4().makeBasis(x, y, new Vector3(...tangent).normalize()),
  );
  return { pos, quat };
}

async function buildAiShips(otherDefs, playerModelGroup) {
  const earth = env.bodies.find((b) => b.key === 'earth');
  if (!earth) return;
  let idx = 0;
  for (const def of otherDefs) {
    let g;
    let metrics = null;
    if (resolveShipModelUrl(def) === resolveShipModelUrl(playerDef)) {
      // 同级舰：直接克隆玩家模型（几何/材质共享，省内存）
      g = playerModelGroup.clone(true);
      metrics = shipMetrics;
      const drop = [];
      g.traverse((o) => {
        if (o.name === 'noseAxisDebug' || o.name === 'colliderDebug') drop.push(o);
      });
      for (const o of drop) o.parent?.remove(o);
    } else {
      const r = await loadShip(resolveShipModelUrl(def), null, def, { debug: false });
      g = r.group;
      metrics = r.metrics;
    }
    scene.add(g);

    const placement = placementOf(def);
    const isStation = def.kind === 'station';
    const aiIdx = idx++;
    const orbit = placement === 'fixed' && def.fixed?.bodyKey
      ? { ...def.fixed, bodyKey: def.fixed.bodyKey }
      : (def.orbit ?? {
        ...DEFAULT_AI_ORBITS[aiIdx % DEFAULT_AI_ORBITS.length],
        bodyKey: 'earth',
        direction: 'prograde',
        // 同类默认轨道按序号错开相位，避免多艘无 orbit 配置的舰完全重叠
        phase: DEFAULT_AI_ORBITS[aiIdx % DEFAULT_AI_ORBITS.length].phase
          + Math.floor(aiIdx / DEFAULT_AI_ORBITS.length) * 1.15,
      });
    const requestedKey = placement === 'fixed'
      ? (def.fixed?.bodyKey ?? null)
      : (orbit.bodyKey ?? 'earth');
    const body = requestedKey
      ? (env.bodies.find((b) => b.key === requestedKey) ?? earth)
      : earth;
    const basis = orbitBasis(orbit.inc_deg ?? 28, orbit.node_deg ?? 20);
    const R = body.R + (Number(orbit.alt_m) || defaultOrbitKm(body.key) * 1000);
    const direction = orbit.direction === 'retrograde' ? -1 : 1;
    const omega = Math.sqrt((body.mu ?? EARTH_MU) / (R * R * R)) * direction;
    const ent = {
      id: def.id, def, name: def.name, short: def.shortName ?? def.name, aliases: def.aliases ?? [],
      group: g, metrics, placement, bodyKey: body.key,
      center: body.center.slice(), R, e1: basis.e1, e2: basis.e2,
      omega, phase: Number(orbit.phase) || 0,
      pos: [0, 0, 0], vel: [0, 0, 0],
      quat: new Quaternion(),
      static: false,
      orbitLike: placement === 'orbit' || (placement === 'fixed' && !!def.fixed?.bodyKey),
      patrol: null,
      dockedTo: def.dockedTo ?? null,
      engaged: false,
    };

    if (placement === 'patrol' && Array.isArray(def.patrol?.waypoints_helio_m)
      && def.patrol.waypoints_helio_m.length >= 2) {
      const pts = def.patrol.waypoints_helio_m.map((p) => helioToGame(p));
      const first = pts[0];
      const next = pts[1];
      ent.patrol = {
        pts, warpFactor: def.patrol.warpFactor ?? 0.5, i: 0, dir: 1, lastT: null,
      };
      ent.pos = first.slice();
      ent.vel = [0, 0, 0];
      const up = new Vector3(...env.up);
      ent.quat.copy(aiFaceQuat(first, next, [up.x, up.y, up.z]));
      ent.bodyKey = nearestBodyKeyHelio(def.patrol.waypoints_helio_m[0]);
      ent.orbitLike = false;
    } else if (placement === 'fixed' && !def.fixed?.bodyKey) {
      // 深空定点：存档使用日心坐标
      const hp = def.fixed?.position_helio_m ?? [0, 0, 0];
      const gp = helioToGame(hp);
      ent.pos = gp;
      ent.vel = [0, 0, 0];
      ent.bodyKey = nearestBodyKeyHelio(hp);
      ent.center = bodyGamePos(ent.bodyKey);
      ent.R = Math.hypot(gp[0] - ent.center[0], gp[1] - ent.center[1], gp[2] - ent.center[2]);
      ent.quat.copy(aiFaceQuat(gp, ent.center));
      ent.static = true;
      ent.staticPos = ent.pos.slice();
      ent.staticQuat = ent.quat.clone();
      ent.orbitLike = false;
    } else if (isStation && orbit.aboveStart && body.key === 'earth') {
      // 旧存档：地球船坞停在玩家出生点正上方，保持不公转
      let tangent = new Vector3(...env.initialEast).normalize();
      const up = new Vector3(...env.up);
      if (Math.abs(tangent.dot(up)) > 0.999) tangent.set(1, 0, 0);
      const radial = up;
      const lateral = (orbit.lateral_m ?? 0);
      const base = new Vector3(...env.p).sub(new Vector3(...earth.center)).normalize()
        .multiplyScalar(R).add(new Vector3(...earth.center));
      const pos = base.addScaledVector(tangent, lateral);
      ent.pos = [pos.x, pos.y, pos.z];
      ent.vel = [0, 0, 0];
      const x = new Vector3().crossVectors(radial, tangent).normalize();
      const y = new Vector3().crossVectors(tangent, x).normalize();
      ent.quat.setFromRotationMatrix(_aiM.makeBasis(x, y, tangent));
      ent.static = true;
      ent.staticPos = ent.pos.slice();
      ent.staticQuat = ent.quat.clone();
    } else {
      const pose = aiOrbitPose(body, R, basis.e1, basis.e2, omega, ent.phase);
      ent.pos = pose.pos;
      ent.vel = [
        (-basis.e1[0] * Math.sin(ent.phase) + basis.e2[0] * Math.cos(ent.phase)) * R * omega,
        (-basis.e1[1] * Math.sin(ent.phase) + basis.e2[1] * Math.cos(ent.phase)) * R * omega,
        (-basis.e1[2] * Math.sin(ent.phase) + basis.e2[2] * Math.cos(ent.phase)) * R * omega,
      ];
      ent.quat.copy(pose.quat);
      ent.static = placement === 'fixed';
      if (ent.static) {
        ent.staticPos = ent.pos.slice();
        ent.staticQuat = ent.quat.clone();
        ent.orbitLike = true;
      }
    }
    aiShips.push(ent);
  }
  // 初始停靠在某个对接口上的舰（例如奥德赛号停在 DS9）：先算好位姿
  resolveDockedPoses();
  for (const s of aiShips) {
    s.group.position.set(s.pos[0], s.pos[1], s.pos[2]);
    s.group.quaternion.copy(s.quat);
  }
  refreshSmFocusUi();
  console.log('AI_SHIPS ' + JSON.stringify(aiShips.map((s) => ({
    name: s.name, cls: s.def.classId, kind: s.def.kind,
    placement: s.placement, body: s.bodyKey,
    orbitRkm: Math.round((s.R ?? 0) / 1000),
    dockedTo: s.dockedTo?.targetId ?? null,
  }))));
}

/** 巡逻航线：按设定曲速在两点之间往返；不使用玩家曲速的灰色条状飞星特效 */
function updatePatrolPose(s, t) {
  const p = s.patrol;
  if (!p || p.pts.length < 2) return;
  const dt = p.lastT == null ? 0 : Math.max(0, Math.min(600, t - p.lastT));
  p.lastT = t;
  const speed = warpSpeed(p.warpFactor);
  let remain = speed * dt;
  let guard = 0;
  while (remain > 1e-6 && guard++ < 4000) {
    let ti = p.i + p.dir;
    if (ti < 0 || ti >= p.pts.length) {
      p.dir *= -1;
      ti = p.i + p.dir;
    }
    if (ti < 0 || ti >= p.pts.length) break;
    const a = s.pos;
    const b = p.pts[ti];
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) {
      p.i = ti;
      if (p.i === 0) p.dir = 1;
      else if (p.i === p.pts.length - 1) p.dir = -1;
      continue;
    }
    const step = Math.min(remain, len);
    s.pos = [a[0] + (dx / len) * step, a[1] + (dy / len) * step, a[2] + (dz / len) * step];
    remain -= step;
    if (step >= len - 1e-6) {
      p.i = ti;
      if (p.i === 0) p.dir = 1;
      else if (p.i === p.pts.length - 1) p.dir = -1;
    }
  }
  const ti = Math.max(0, Math.min(p.pts.length - 1, p.i + p.dir));
  const aim = p.pts[ti];
  const dx = aim[0] - s.pos[0], dy = aim[1] - s.pos[1], dz = aim[2] - s.pos[2];
  const len = Math.hypot(dx, dy, dz);
  if (len > 1e-6) {
    s.vel = [(dx / len) * speed, (dy / len) * speed, (dz / len) * speed];
    const bodyKey = nearestBodyKeyHelio(gameToHelio(s.pos));
    s.bodyKey = bodyKey;
    const c = bodyGamePos(bodyKey);
    const up = [s.pos[0] - c[0], s.pos[1] - c[1], s.pos[2] - c[2]];
    s.quat.copy(aiFaceQuat(s.pos, aim, up));
  } else {
    s.vel = [0, 0, 0];
  }
}

/** 轨道/固定/巡逻位姿（不含停靠舰与正在交战的敌舰） */
function updateAiPoses(t) {
  for (const s of aiShips) {
    if (s.dockedTo) continue;
    if (s.engaged) continue;          // 敌舰交战移动由 npcCombat 接管
    // 母舰侧解除对接后的子船：随动保持，相对母舰位置钉住（姿态不变）
    if (s.holdTo) {
      const h = s.holdTo;
      const parent = h.targetId === playerDef.id
        ? { pos: env.p, vel: env.v }
        : aiShips.find((x) => x.id === h.targetId);
      if (parent) {
        s.pos = [parent.pos[0] + h.offset[0], parent.pos[1] + h.offset[1], parent.pos[2] + h.offset[2]];
        s.vel = [parent.vel[0], parent.vel[1], parent.vel[2]];
        continue;
      }
      // 母舰已不存在：就地悬停在当前位置
      s.holdTo = null;
      s.static = true;
      s.staticPos = s.pos.slice();
      s.staticQuat = s.quat.clone();
    }
    if (s.patrol) {
      updatePatrolPose(s, t);
      continue;
    }
    if (s.static) {
      s.pos = s.staticPos.slice();
      s.quat.copy(s.staticQuat);
      s.vel = [0, 0, 0];
      continue;
    }
    const th = s.phase + s.omega * t;
    const c = Math.cos(th), sn = Math.sin(th);
    const rel = [
      (s.e1[0] * c + s.e2[0] * sn) * s.R,
      (s.e1[1] * c + s.e2[1] * sn) * s.R,
      (s.e1[2] * c + s.e2[2] * sn) * s.R,
    ];
    s.pos = [s.center[0] + rel[0], s.center[1] + rel[1], s.center[2] + rel[2]];
    s.vel = [
      (-s.e1[0] * sn + s.e2[0] * c) * s.R * s.omega,
      (-s.e1[1] * sn + s.e2[1] * c) * s.R * s.omega,
      (-s.e1[2] * sn + s.e2[2] * c) * s.R * s.omega,
    ];
    // 船头沿轨道切向，机腹朝地（逆向公转时 omega 为负，切向自动反向）
    _aiZ.set(s.vel[0], s.vel[1], s.vel[2]).normalize();
    _aiY.set(rel[0], rel[1], rel[2]).normalize();
    _aiX.crossVectors(_aiY, _aiZ).normalize();
    _aiY.crossVectors(_aiZ, _aiX).normalize();
    _aiM.makeBasis(_aiX, _aiY, _aiZ);
    s.quat.setFromRotationMatrix(_aiM);
  }
}

/** 把停靠在某艘船/空间站上的 AI 舰钉到对接口（每帧；按依赖顺序单遍求解） */
const _dockOrder = [];
function resolveDockedPoses() {
  // 父级先于子级排序（层数很浅，n 很小）：无停靠 → 父已就位 → 依此类推
  _dockOrder.length = 0;
  for (const s of aiShips) if (!s.dockedTo) _dockOrder.push(s);
  for (let guard = 0; guard < 8 && _dockOrder.length < aiShips.length; guard++) {
    for (const s of aiShips) {
      if (!s.dockedTo || _dockOrder.includes(s)) continue;
      const pid = s.dockedTo.targetId;
      if (pid === playerDef.id || _dockOrder.some((x) => x.id === pid)) _dockOrder.push(s);
    }
  }
  for (const s of _dockOrder) {
    if (!s.dockedTo) continue;
    const parent = s.dockedTo.targetId === playerDef.id
      ? { id: playerDef.id, def: playerDef, metrics: shipMetrics, pos: env.p, vel: env.v, quat: controller.quaternion }
      : aiShips.find((x) => x.id === s.dockedTo.targetId);
    if (!parent?.def) continue;
    const pose = dockingPose(parent, s.dockedTo.port ?? 0, s.def, s.dockedTo.myPort ?? null, s.metrics?.collisionProxies, s.metrics?.corridorCertified);
    if (!pose) continue;
    s.pos = [pose.pos.x, pose.pos.y, pose.pos.z];
    s.vel = [parent.vel[0], parent.vel[1], parent.vel[2]];
    s.quat.copy(pose.quat);
  }
}

/** 相机相对渲染：AI 舰组位置从世界位姿换算 */
function updateAiShips(camWorld) {
  for (const s of aiShips) {
    s.group.position.set(s.pos[0] - camWorld.x, s.pos[1] - camWorld.y, s.pos[2] - camWorld.z);
    s.group.quaternion.copy(s.quat);
  }
}

// ---------------- 自动驾驶（轨道 / 拦截）
const autopilot = new Autopilot({
  env, controller,
  onWarpStart: () => {
    if (env.warpActive || warpPending) return;
    setWarpFactor(9.975);
    toggleWarp();
  },
  onWarpStop: () => {
    if (env.warpActive || warpPending) toggleWarp();
  },
  onStatus: (msg) => flashBanner(msg),
  onFinish: (msg) => flashBanner(msg),
  onMatchVel: (t, sync) => {
    if (sync) engageVelSync(t, '速度同步 · 长期锁定（再按 M 取消）');
    else engageVelHold(t, '速度同步完成 · 随动保持');
  },
});
window.__autopilot = autopilot;

// ---------------- 对接（5000 m 探测 + 自动贴靠 + 停靠后切换飞船）
const docking = new DockingSystem({
  env,
  controller,
  getPlayerDef: () => playerDef,
  getPlayerProxies: () => env.colliders,
  getPlayerCertified: () => shipMetrics?.corridorCertified === true,
  getEntities: () => aiShips,
  onBanner: (msg) => flashBanner(msg),
  onBeforeDock: () => {
    autopilot.cancel();
    autopilot.stopOrbit();
    if (env.orbitHold) env.stopOrbitHold();
    if (env.warpActive || warpPending) toggleWarp();
    env.setImpulse(false, 0);
    env.setImpulseMode('normal');
    releaseVelSync();
    setRcsGear(0, true);
    Object.assign(keys, {
      pitchDown: false, pitchUp: false, rollLeft: false, rollRight: false,
      yawLeft: false, yawRight: false, rcsUp: false, rcsDown: false, rcsLeft: false, rcsRight: false, rcsFwd: false, rcsBack: false,
    });
  },
  onDocked: () => { opsMenu?.render(); },
});
window.__dock = docking;

// ---------------- 随动保持（解除对接 / 速度同步后不漂移）
// 目标舰是运动学位姿（不受重力），玩家舰是牛顿力学；一次性对齐速度后几秒内
// 会被重力拉开。这里在没有任何手动推进时把 env.autoVel 持续锁到目标速度
// （autoVel 分支本身跳过重力），等于"忽略一点物理"的编队飞行。
let velHold = null;            // { id, name, offset }
function engageVelHold(ent, msg) {
  if (!ent?.id || !ent.pos) return;
  velHold = {
    id: ent.id,
    name: ent.short ?? ent.name ?? ent.id,
    offset: [env.p[0] - ent.pos[0], env.p[1] - ent.pos[1], env.p[2] - ent.pos[2]],
  };
  if (msg) flashBanner(msg);
}
function releaseVelHold(msg) {
  if (!velHold) return;
  velHold = null;
  env.autoVel = null;
  if (msg) flashBanner(msg);
}

// ---------------- 持续速度同步（M）
// 与"随动保持"不同：同步一直保持，期间 O/L 低速档位只改变相对目标的速度；
// 档位回 0 就自动回到目标速度。再按一次 M 取消。
let velSync = null;            // { id, name }
function engageVelSync(ent, msg) {
  if (!ent?.id) return;
  velSync = { id: ent.id, name: ent.short ?? ent.name ?? ent.id };
  if (msg) flashBanner(msg);
}
function releaseVelSync(msg) {
  env.syncFrameVel = null;
  velSync = null;
  if (msg) flashBanner(msg);
}
function roamingVelocityMatch() {
  const local=activeSurveySystem();
  if(local?.previewKind!=='roaming'||nav.target!==local.planet.id||nav.state!=='arrived'||
    sevenEphemerisExpired()||env.warpActive||warpPending||env.orbitHold||env.groundContact||
    env.impulseActive||env.impulseBraking||rcsGear!==0||docking.busy||autopilot.mode!=='none'||
    distanceTo(local.planet.id)>1_000_000)return null;
  return local.planet.orbitVelocity_m_s ?? null;
}
function updateVelSync() {
  if (!velSync) { env.syncFrameVel = (rendezvousVelocityMatch()??roamingVelocityMatch())?.slice() ?? null; return; }
  const ent = velSync.id === playerDef.id ? null : aiShips.find((s) => s.id === velSync.id);
  const blocked = !ent
    || env.warpActive || warpPending
    || env.orbitHold
    || env.groundContact
    || docking.busy
    || autopilot.mode !== 'none';
  if (blocked) {
    releaseVelSync();
    return;
  }
  // 低速 RCS 档位与高速脉冲都叠加在目标速度之上；档位 0 保持同速
  const f = env.syncFrameVel ?? (env.syncFrameVel = [0, 0, 0]);
  f[0] = ent.vel[0]; f[1] = ent.vel[1]; f[2] = ent.vel[2];
}
/** E：锁定目标后开启持续速度同步；同步中再按一次取消 */
function toggleVelSync() {
  const t = combat?.lock;
  if (velSync || autopilot.mode === 'match-vel') {
    autopilot.cancel();
    releaseVelSync('速度同步已取消');
    setRcsGear(0, true);
    opsMenu?.render();
    return true;
  }
  if (!t) { flashBanner('未锁定目标 · 鼠标悬停飞船后点击锁定'); return false; }
  if (env.groundContact) { flashBanner('离地后才能速度同步'); return false; }
  if (docking.busy) { flashBanner('对接过程中无法速度同步'); return false; }
  releaseVelHold();
  setRcsGear(0, true);
  autopilot.startVelocityMatch(t, true);
  opsMenu?.render();
  return true;
}

// ---------------- 低速度档位（O/L 脉冲）：前进 6 档 + 后退 6 档，锁存
let rcsGear = 0;
function setRcsGear(g, silent = false) {
  const speeds = CONFIG.rcsGear?.speeds_mps ?? [80, 120, 180, 280, 380, 480];
  const next = Math.max(-speeds.length, Math.min(speeds.length, Math.round(g)));
  if (next === rcsGear) return;
  releaseVelHold();
  rcsGear = next;
  if (!silent) {
    flashBanner(next === 0
      ? (velSync ? `脉冲 0 档 · 与 ${velSync.name} 同速` : '脉冲 0 档 · 平滑刹停')
      : `脉冲 ${next > 0 ? '前进' : '后退'} ${Math.abs(next)} 档 · ${speeds[Math.abs(next) - 1]} m/s`);
  }
}
/** 每帧：仍无手动输入就续锁目标速度；有任何推进/自动驾驶/停靠动作即解除 */
function updateVelHold() {
  if (!velHold) return;
  const manual = rcsGear !== 0
    || env.thrustInput !== 0
    || env.rcsInput[0] !== 0 || env.rcsInput[1] !== 0
    || env.impulseActive || env.impulseBraking
    || env.warpActive || warpPending
    || env.orbitHold
    || env.groundContact
    || docking.busy
    || autopilot.mode !== 'none';
  const ent = velHold.id === playerDef.id ? null : aiShips.find((s) => s.id === velHold.id);
  if (manual || !ent) {
    // 自动驾驶/对接刚写过 autoVel 时不要清，避免抢掉它们本帧的目标速度
    const ours = autopilot.mode === 'none' && !docking.busy;
    velHold = null;
    if (ours) env.autoVel = null;
    if (manual) flashBanner('随动保持已解除');
    return;
  }
  // 目标速度 + 位置误差修正：纯速度锁会因跟踪滞后缓慢漂移，这里把相对位姿钉住
  const k = 1.25;               // 1/s；误差 → 速度修正的增益
  const maxC = 3000;            // m/s；修正速度上限
  const ex = (ent.pos[0] + velHold.offset[0]) - env.p[0];
  const ey = (ent.pos[1] + velHold.offset[1]) - env.p[1];
  const ez = (ent.pos[2] + velHold.offset[2]) - env.p[2];
  const em = Math.hypot(ex, ey, ez);
  const s = em > 1e-6 ? Math.min(k, maxC / em) : 0;
  env.autoVel = [ent.vel[0] + ex * s, ent.vel[1] + ey * s, ent.vel[2] + ez * s];
}

function parkedEntity(def, group, pos, quat, metrics) {
  return {
    id: def.id, def, name: def.name, short: def.shortName ?? def.name, aliases: def.aliases ?? [],
    group, metrics, bodyKey: 'earth', R: 0, e1: [1, 0, 0], e2: [0, 0, 1], omega: 0, phase: 0,
    pos: pos.slice(), vel: [0, 0, 0], quat: quat.clone(),
    static: true, staticPos: pos.slice(), staticQuat: quat.clone(),
    dockedTo: null,
  };
}

const _pf = new Vector3();
const _pu = new Vector3();
function setPlayerPose(ent) {
  env.p = ent.pos.slice();
  env.v = ent.vel.slice();
  _pf.set(0, 0, 1).applyQuaternion(ent.quat);
  _pu.set(0, 1, 0).applyQuaternion(ent.quat);
  controller.setAttitude(_pf, _pu, 0);
  controller.position.set(env.p[0], env.p[1], env.p[2]);
}

function rebuildCombat() {
  combat?.dispose();
  fxLayer?.clearHullProxies();
  fxLayer?.addHullProxy(playerGroup);
  combat = new CombatSystem({
    scene, camera, shipRoot,
    fx: fxLayer,
    hullWidth_m: shipMetrics?.hullWidth_m ?? playerDef.length_m * 0.7,
    def: playerDef,
    getCamWorld: () => camWorld,
    getShipQuat: () => controller.quaternion,
    getShipVel: () => env.v,
    aiShips,
    audio: shipAudio,
    onBanner: (msg) => flashBanner(msg),
    canFire: () => !env.warpActive && !warpPending,
    onPlayerHit: (target, attackerId) => npcCombat?.recordPlayerHit(target, attackerId),
    onTargetDestroyed: (t) => {
      if (autopilot.ic?.target === t || autopilot.mv?.target === t) autopilot.cancel();
      if (docking.menuTargetId && docking.menuTargetId === t.id) docking.cancelApproach();
    },
  });
  applyExplorationEngineering();
  window.__combat = combat;
  combat.prepareAudio().catch(() => {});
}

/**
 * 沿停靠关系切换玩家舰：停靠中只能回到母船；控制母船时只能换到停靠其上的子船。
 * 旧玩家舰留在原位成为 AI（停靠关系保留），新玩家舰的模型组移入 shipRoot。
 */
function switchPlayerTo(id) {
  if (!playerDef || !playerGroup || docking.guide) return false;
  const opt = docking.switchOptions(playerDef.id).find((o) => o.id === id);
  if (!opt) { flashBanner('无法切换 · 只能沿停靠关系切换'); return false; }
  const target = aiShips.find((s) => s.id === id);
  if (!target) return false;
  if (docking.isApproaching) docking.cancelApproach();

  autopilot.cancel();
  autopilot.stopOrbit();
  if (env.orbitHold) env.stopOrbitHold();
  if (env.warpActive || warpPending) toggleWarp();
  env.setImpulse(false, 0);
  releaseVelHold();
  releaseVelSync();
  setRcsGear(0, true);
  Object.assign(keys, {
    pitchDown: false, pitchUp: false, rollLeft: false, rollRight: false,
    yawLeft: false, yawRight: false, rcsUp: false, rcsDown: false, rcsLeft: false, rcsRight: false, rcsFwd: false, rcsBack: false,
  });

  const oldDef = playerDef;
  const oldGroup = playerGroup;
  const oldPos = env.p.slice();
  const oldQuat = controller.quaternion.clone();
  const oldEnt = parkedEntity(oldDef, oldGroup, oldPos, oldQuat, shipMetrics);

  // 把目标口和本舰口一起交给 AI，避免换船后自动重选船头口导致跳位。
  if (docking.docked) {
    oldEnt.dockedTo = { targetId: docking.docked.targetId, port: docking.docked.portIndex };
    if (docking.dockMyPortIndex != null) oldEnt.dockedTo.myPort = docking.dockMyPortIndex;
  }
  if (opt.role === 'parent') {
    // 母船也可能停靠在另一艘船/空间站上，切过去后要保留这层关系。
    docking.setPlayerDocked(target.dockedTo
      ? { targetId: target.dockedTo.targetId, portIndex: target.dockedTo.port ?? 0, myPortIndex: target.dockedTo.myPort }
      : null);
  } else {
    const rel = target.dockedTo ?? { port: 0 };
    docking.setPlayerDocked({ targetId: oldDef.id, portIndex: rel.port ?? 0, myPortIndex: rel.myPort });
  }

  shipRoot.remove(oldGroup);
  scene.add(oldGroup);
  aiShips.splice(aiShips.indexOf(target), 1);
  scene.remove(target.group);
  target.group.position.set(0, 0, 0);
  target.group.quaternion.identity();
  shipRoot.add(target.group);
  aiShips.push(oldEnt);

  playerDef = target.def;
  playerGroup = target.group;
  shipMetrics = target.metrics;
  env.applyColliders(shipMetrics?.collisionProxies ?? playerDef.colliders);
  setPlayerPose(target);
  docking.selectTarget(null);
  axisLine = null;
  colliderGroup = null;
  rebuildCombat();
  if (window.__flight) {
    window.__flight.playerDef = playerDef;
    window.__flight.combat = combat;
  }
  opsMenu.render();
  flashBanner(`已切换 · ${playerDef.shortName ?? playerDef.name}`);
  return true;
}
window.__switchShip = switchPlayerTo;

window.__dockInfo = () => ({
  playerId: playerDef?.id ?? null,
  mode: docking.mode,
  docked: docking.docked ? { ...docking.docked } : null,
  options: docking.switchOptions(playerDef?.id),
  targetId: docking.targetId,
  ap: docking.ap ? { leg: docking.ap.leg, n: (docking.ap.detourSide ? 2 : 1), t: +docking.ap.t.toFixed(1) } : null,
  last: docking.last ?? null,
  ship: { p: env.p.map((v) => Math.round(v)), speed: +(env.speed ?? 0).toFixed(1) },
  menu: docking.menuState(),
  ai: aiShips.map((s) => ({
    id: s.id, kind: s.def?.kind ?? 'ship', dockedTo: s.dockedTo?.targetId ?? null, port: s.dockedTo?.port ?? null,
  })),
});

// 测试/演示：把自己直接放到某目标对接口前方（不做动画）
window.__dockTest = {
  goto(id, dist = 3000, port = 0) {
    const t = aiShips.find((s) => s.id === id);
    if (!t || !playerDef) return false;
    const pose = dockingPose(t, port, playerDef, null, env.colliders);
    if (!pose) return false;
    const p = pose.portPos.clone().addScaledVector(pose.portDir, dist);
    env.p = [p.x, p.y, p.z];
    env.v = [t.vel[0], t.vel[1], t.vel[2]];
    env.autoVel = null;
    controller.setAttitude(pose.forward, pose.up, 0);
    controller.position.copy(p);
    return true;
  },
};

// 每个天体一个 PlanetSystem（近看都有自己的 cube-sphere 地形 LOD）；
// 远景天体按需初始化（靠近才启动 worker/区块），远离时挂起释放内存
const planets = new Map();
for (const key of Object.keys(PROFILES)) {
  planets.set(key, new PlanetSystem({ scene, renderer, camera, profile: PROFILES[key], key }));
}
const planet = planets.get(PLANET_KEY);
window.__planetSystems = planets;
const solarView = new SolarView({ scene, camera });

// 远景天体：靠近时按需启动精细地形，远离时挂起（只保留贴图）
const PLANET_WARM_D_m = 1.2e10;  // 1200 万公里内开始流式加载地形（接近段提前准备）
const PLANET_SLEEP_D_m = 2.4e10; // 2400 万公里外释放区块几何 + 终止 worker
function updatePlanetStreaming(camWorld) {
  for (const [k, ps] of planets) {
    if (k === 'earth' || k === 'moon' || k === PLANET_KEY) continue;  // 常驻
    const c = PROFILES[k].orbitPos_m;
    if (!c) continue;
    const d = Math.hypot(c[0] - camWorld.x, c[1] - camWorld.y, c[2] - camWorld.z);
    if (!ps.started) {
      if (d < PLANET_WARM_D_m) {
        const tx = solarView.texOf(k);
        if (tx && PROFILES[k].textures) PROFILES[k].textures.globalTexture = tx;
        ps.ensureInit(2);
      }
    } else if (d > PLANET_SLEEP_D_m) {
      ps.suspend();
    }
  }
}

let shipReady = false;
let axisLine = null;
let colliderGroup = null;
let shipMetrics = null;
let planetReady = false;

// ---------------- 星图导航（目标星球 / 自动转向 / 曲速自动停止）
const nav = {
  target: null,        // profile key
  course: null,
  minDist: Infinity,   // 最近距离（用于"距离开始变大就停"的防冲过头）
  state: 'idle',
  turnRateDeg_s: 22,   // 船头自动转向角速度
};
let warpPending = false;   // 蓄力/拉长/飞走中（2 s 后飞走完成才真正进入曲速）
let orbitSetKm = CONFIG.orbit.defaultAlt_km;   // 导航菜单里设定的目标轨道高度
const smPanel = document.getElementById('starmap');
const smCanvas = document.getElementById('starmap-canvas');
const smStatus = document.getElementById('starmap-status');
const smLaunchRoute=document.getElementById('sm-launch-route');
const smClearRoute=document.getElementById('sm-clear-route');
smClearRoute.addEventListener('click',()=>{
  if(paused||env.warpActive||warpPending)return;
  nav.target=null;nav.course=null;nav.state='idle';nav.minDist=Infinity;
  env.warpSpeedLimit=Infinity;buildStarMap();updateStarStatus();
});
smLaunchRoute.addEventListener('click',()=>{if(!paused&&nav.target&&(nav.course?.result||env.warpActive||warpPending))toggleWarp();});
const galaxyPanelP1=document.getElementById('p1-galaxy-overview');
const galaxyP1=createGalaxyOverview(galaxyPanelP1,{onSelectTarget:id=>{
  if(patrolBlocked())return;
  setChartMode('local');driveChartTo(id);
}});
function setChartMode(mode){
  smPanel.dataset.layer=mode;
  galaxyPanelP1.hidden=mode!=='galaxy';
  document.getElementById('p1-chart-local').setAttribute('aria-pressed',String(mode==='local'));
  document.getElementById('p1-chart-galaxy').setAttribute('aria-pressed',String(mode==='galaxy'));
  if(mode==='local')smResize();else drawStarMap();
}
document.getElementById('p1-chart-local').addEventListener('click',()=>setChartMode('local'));
document.getElementById('p1-chart-galaxy').addEventListener('click',()=>setChartMode('galaxy'));
const freeMissionBoard=createFreeMissionBoard(document.getElementById('free-mission-board'),{onLocate:id=>{if(!patrolBlocked())driveChartTo(id);},onAccept:async id=>{
  if(!exploration?.freeRoam||patrolBlocked())return false;
  explorationBusy=true;
  try{
    const r=await window.shipAPI.explorationCommand('accept-free-mission',{id});
    if(!r?.ok)return {ok:false,reason:r?.error};
    exploration=r.state;
    return true;
  }finally{explorationBusy=false;renderScience();}
}});

const smCrew = document.getElementById('starmap-crew');
let smPeerId = null;
let smCrewSig = '';
const smSearch = document.getElementById('starmap-search');
const smResults = document.getElementById('starmap-results');
let smHits = [];   // 命中测试：{kind, key|idx, x, y, r}
let smFocus = null;    // 聚焦的星球 key（null = 星系视图）
let smShipSel = -1;    // 聚焦视图里选中的舰船（aiShips 下标）
let smDockExpanded = null;   // 星图上展开对接子舰的母舰/空间站 id

// 星图视图：拖动平移 + 滚轮缩放（zoom = 相对 30 AU 全图的倍率）
const SM_FIT_AU = 30.1;
const SM_ZOOM_MAX = 2e6;   // 聚焦行星时倍率很大，滚轮不能再把它夹回系统视图
const smView = { zoom: 1, cx: 0, cz: 0, drag: null, moved: 0 };
function smFitScale() {
  const W = smCanvas.width, H = smCanvas.height;
  return (Math.min(W, H) / 2 - 26) / (SM_FIT_AU * AU_m) * smView.zoom;
}
function smProj(p) {
  const W = smCanvas.width, H = smCanvas.height;
  const s = smFitScale();
  return [W / 2 + (p[0] - smView.cx) * s, H / 2 - (p[2] - smView.cz) * s];
}

const activeOrbit = PROFILE.orbitPos_m ?? [0, 0, 0];   // 仅供参考（env.p 已是世界坐标）
function explorationSite(key) {
  const sys=activeSurveySystem();
  const civil=key?.endsWith('/rendezvous')&&localRendezvous().find(r=>r.target.id===key);
  if(civil)return civil.target;
  const choices=sys ? [...(sys.planets ?? [sys.planet]),...(sys.navigation ?? []),sys.returnGate]
    : [exploration?.site,exploration?.neighbor?.departure,exploration?.frontier?.departure,exploration?.galaxy?.departure,exploration?.seven?.departure,exploration?.roamingDeparture,...(exploration?.orbitPreviews ?? []).map(x=>x.departure)];
  return choices.find(x=>x?.id===key) ?? patrolMapSites().find(x=>x.id===key) ?? null;
}
function planSelectedWarp(){
  if(!nav.target)return false;
  const barriers=warpObstacles(env.bodies,env.colliderRadius,CONFIG.warp.guidedRouteBuffer_m);
  const result=planWarpRoute(env.p,targetOrbit(nav.target),arrivalDistance(nav.target),barriers);
  nav.course={key:nav.target,result,index:0,barriers,checkedAt:performance.now()};
  nav.minDist=Infinity;
  return !!result;
}
function drawWarpRoute(ctx,project){
  const c=nav.course;
  if(c?.key!==nav.target||!c?.result||nav.state==='arrived')return;
  const nodes=c.result.legs.slice(c.index);
  if(!nodes.length)return;
  ctx.save();ctx.strokeStyle='#68edbc';ctx.lineWidth=2;
  ctx.beginPath();ctx.moveTo(...project(env.p));
  for(const point of nodes)ctx.lineTo(...project(point));
  ctx.stroke();ctx.setLineDash([3,3]);
  for(const point of nodes.slice(0,-1)){
    const [x,y]=project(point);ctx.strokeRect(x-4,y-4,8,8);
  }
  ctx.restore();
}
function targetOrbit(key) { return (explorationSite(key) ?? PROFILES[key])?.orbitPos_m ?? [0, 0, 0]; }
/** 飞船在星系坐标里的位置 = 当前星球轨道位置 + 船体本地坐标 */
function shipSystemPos() { return env.p; }
function distanceTo(key) {
  const t = targetOrbit(key); const s = shipSystemPos();
  return Math.hypot(t[0] - s[0], t[1] - s[1], t[2] - s[2]);
}
/** 到达距离：目标半径的 1.5 倍 + 80 km（停在"看得见、不撞上"的位置） */
function arrivalDistance(key) {
  const target=explorationSite(key) ?? PROFILES[key];
  return target?.arrival_m ?? ((target?.radius_m ?? R_PLANET) * 1.5 + 80e3);
}
function fmtDist(m) {
  if (m >= 1e9) return (m / 1e9).toFixed(3) + ' Gm';
  if (m >= 1e6) return (m / 1e6).toFixed(1) + ' Mm';
  if (m >= 1e3) return (m / 1e3).toFixed(0) + ' km';
  return m.toFixed(0) + ' m';
}

function buildStarMap() { drawStarMap(); }

/** 玩家飞船在日心坐标里的屏幕位置（连线必须锚在这里，不能用屏幕中心） */
function smShipScreenPos() {
  return smProj([
    env.p[0] + EARTH_HELIO_POS_m[0],
    env.p[1] + EARTH_HELIO_POS_m[1],
    env.p[2] + EARTH_HELIO_POS_m[2],
  ]);
}

/** 太阳系星图：俯视黄道面，可拖动平移、滚轮缩放；点击星球进入聚焦视图 */
function drawStarMap() {
  if(smPanel.dataset.layer==='galaxy'){
    galaxyP1.update(exploration,activeSurveySystem(),{navigationAvailable:!patrolBlocked()});
    return;
  }
  const ctx = smCanvas.getContext('2d');
  const W = smCanvas.width, H = smCanvas.height;

  ctx.clearRect(0, 0, W, H);

  // 背景星点（固定伪随机，避免闪烁）
  let seed = 12345;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let i = 0; i < 220; i++) {
    const x = rnd() * W, y = rnd() * H, a = 0.10 + rnd() * 0.5;
    ctx.fillStyle = `rgba(200,220,255,${a.toFixed(2)})`;
    ctx.fillRect(x, y, 1.3, 1.3);
  }

  const [shipX, shipY] = smShipScreenPos();
  smHits = [];
  if (otherRegion()) { drawNeighborMap(ctx,W,H); return; }

  if (smFocus) drawFocusView(ctx, W, H, shipX, shipY);
  else drawSystemView(ctx, W, H, shipX, shipY);

  // 玩家飞船（世界坐标以地球为原点 → 换到日心坐标显示）
  if (shipX > -30 && shipX < W + 30 && shipY > -30 && shipY < H + 30) {
    const fwd = [controller.forward.x, controller.forward.z];
    const ang = Math.atan2(-fwd[1], fwd[0]);
    ctx.save();
    ctx.translate(shipX, shipY);
    ctx.rotate(ang);
    ctx.fillStyle = '#ffb86b';
    ctx.beginPath();
    ctx.moveTo(9, 0); ctx.lineTo(-6, 5); ctx.lineTo(-6, -5); ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawLanCrew(ctx, W, H);
  drawScienceSite(ctx, W, H, shipX, shipY);
  drawWarpRoute(ctx,p=>smProj(gameToHelio(p)));
  drawSmScaleBar(ctx, W, H);
  ctx.fillStyle = 'rgba(120,170,220,0.4)';
  ctx.font = '11px ui-monospace, Menlo, monospace';
  ctx.fillText(smFocus ? `${PROFILES[smFocus]?.name ?? ''} · 轨道视图 · 点击舰船选择` : '俯视 · 黄道面 · 拖动平移 / 滚轮缩放', 14, 16);
}

/** A real in-world waypoint, not a generated planet or a warp teleport. */
function drawScienceSite(ctx,w,h,sx,sy) {
  for (const point of [exploration?.site,exploration?.neighbor?.departure,exploration?.frontier?.departure,exploration?.galaxy?.departure,exploration?.seven?.departure,exploration?.roamingDeparture,...(exploration?.orbitPreviews ?? []).map(x=>x.departure),...patrolMapSites()]) {
    if (!point) continue;
    const [x,y]=smProj(gameToHelio(point.orbitPos_m));
    if (x<3 || x>w-3 || y<3 || y>h-3) continue;
    drawResearchPoint(ctx,point,6,x,y,sx,sy,smFocus || smView.zoom>10);
  }
}

function drawResearchPoint(ctx,point,r,x,y,sx,sy,label=true) {
  ctx.strokeStyle=ctx.fillStyle='#a4e9ff';
  if (nav.target===point.id && !nav.course?.result) {
    ctx.setLineDash([4,5]); ctx.beginPath(); ctx.moveTo(sx,sy); ctx.lineTo(x,y); ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.strokeRect(x-r,y-r,r*2,r*2);
  ctx.font='11px ui-monospace, Menlo, monospace';
  if (label || nav.target===point.id) ctx.fillText(point.name,x+r+3,y-8);
  smHits.push({kind:'science',key:point.id,x,y,r:r+5});
}

function drawNeighborMap(ctx,w,h) {
  const sys=activeSurveySystem(), c=sys.derivedGalaxy ? sys.star : sys.planet.orbitPos_m;
  const marks=patrolMapSites(), orbitDetail=buoyMapFocus && marks.some(p=>p.buoy);
  const span=sys.previewKind==='chaos'&&!sevenEphemerisExpired()
    ? Math.max(sys.chartSpan_m,2.65*Math.max(...sys.planets.map(p=>Math.hypot(p.orbitPos_m[0],p.orbitPos_m[2]))))
    : (sys.chartSpan_m ?? 100_000_000);
  const scale=Math.min(w,h)/(orbitDetail ? 2.7*(sys.planet.radius_m+BUOY.maxAlt_m) : span);
  const project=([x,,z])=>[w*(orbitDetail || sys.derivedGalaxy ? .48 : .36)+(x-c[0])*scale,h*.55-(z-c[2])*scale];
  const [sx,sy]=project(env.p);
  ctx.fillStyle='#a4e9ff'; ctx.font='12px ui-monospace, Menlo, monospace';
  ctx.fillText(orbitDetail ? '科学浮标 · 行星轨道近景' : sys.name+' · 当地坐标',14,18);
  if (orbitDetail) {
    const [px,py]=project(c);
    ctx.beginPath(); ctx.arc(px,py,sys.planet.radius_m*scale,0,2*Math.PI);
    ctx.fillStyle='rgba(132,177,210,0.18)'; ctx.fill();
  }
  const points=orbitDetail ? [[sys.planet,11],...marks.filter(p=>p.buoy).map(p=>[p,6])]
    : [...(sys.planets ?? [sys.planet]).map(p=>[p,sys.derivedGalaxy ? 5 : 11]),...(sys.navigation ?? []).map(p=>[p,7]),...localRendezvous().map(r=>[r.target,7]),[sys.returnGate,6],...marks.filter(showCorridorMark).map(p=>[p,6])];
  if (sys.derivedGalaxy && !sys.sevenDemo && !sys.physicsDemo) {
    const [px,py]=project(c);
    ctx.fillStyle='#ffd398';
    ctx.beginPath(); ctx.arc(px,py,Math.max(3,sys.starRadius_m*scale),0,2*Math.PI); ctx.fill();
  }
  for (const [point,r] of points) {
    if(point.trackKey && sevenEphemerisExpired()) continue;
    const [x,y]=project(point.orbitPos_m);
    if (point.fixedHazard) {
      ctx.strokeStyle='#b27354';
      ctx.beginPath();ctx.arc(x,y,point.radius_m*scale,0,2*Math.PI);ctx.stroke();
    }
    drawResearchPoint(ctx,point,r,x,y,sx,sy);
  }
  drawWarpRoute(ctx,project);
  ctx.fillStyle='#ffb86b'; ctx.fillRect(sx-3,sy-3,6,6);
}

const peerPhases = {
  idle:'常规飞行', aligning:'对准航线', engaging:'曲速蓄力', warp:'曲速航行',
  arriving:'曲速减速', arrived:'已抵达', overshoot:'已越过目标', intercept:'拦截',
};
function showLanPeer(id) {
  const peer = lanPeers?.roster().find(p=>p.id===id);
  if (!peer) return;
  smPeerId = id;
  smFocus = nearestBodyKeyHelio(gameToHelio(peer.pose.p)) ?? null;
  const center = gameToHelio(peer.pose.p);
  smView.cx = center[0];
  smView.cz = center[2];
  smView.zoom = smFocus ? Math.min(SM_ZOOM_MAX, Math.max(1,SM_FIT_AU*AU_m/(3*PROFILES[smFocus].radius_m))) : 1;
  drawStarMap();
  updateStarStatus();
}
function drawLanCrew(ctx,W,H) {
  if (!lanPeers || !smCrew) return;
  const list = lanPeers.roster();
  const selected = list.find(p=>p.id===smPeerId);
  if (!selected) smPeerId = null;
  const course = selected && Object.hasOwn(PROFILES,selected.pose.target ?? '') ? selected.pose.target : null;
  const signature = JSON.stringify([smPeerId,course,list.map(({id,pose})=>[id,pose.name,pose.phase,pose.target])]);
  smCrew.hidden = false;
  if (signature !== smCrewSig) {
    smCrewSig = signature;
    smCrew.replaceChildren(document.createTextNode(list.length ? '在线玩家：' : '房间内暂无其他玩家'));
    for (const {id,pose} of list) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.peerId = id;
      b.setAttribute('aria-pressed',String(smPeerId===id));
      const body = Object.hasOwn(PROFILES,pose.target ?? '') ? PROFILES[pose.target].name : '';
      b.textContent = pose.name+' #'+id.slice(0,4)+' · '+peerPhases[pose.phase]+(body?' → '+body:'');
      b.addEventListener('click',()=>showLanPeer(id));
      smCrew.append(b);
    }
    if (course) {
      const b = document.createElement('button');
      b.id = 'starmap-crew-course';
      b.type = 'button';
      b.textContent = '设为我的目的地';
      b.addEventListener('click',()=>{
        if (docking.busy) { flashBanner('请完成离泊后再设置航线'); return; }
        const latest = lanPeers.roster().find(p=>p.id===smPeerId)?.pose.target;
        if (latest && Object.hasOwn(PROFILES,latest)) selectTarget(latest);
      });
      smCrew.append(b);
    }
  }
  for (const {id,pose} of list) {
    const [x,y] = smProj(gameToHelio(pose.p));
    if (x < -10 || x > W+10 || y < -10 || y > H+10) continue;
    const on = id === smPeerId;
    if (on && course) {
      const [tx,ty] = smProj(gameToHelio(targetOrbit(course)));
      ctx.setLineDash([5,5]);
      ctx.strokeStyle = '#72e7ed';
      ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(tx,ty); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.fillStyle = '#72e7ed';
    ctx.beginPath();
    ctx.moveTo(x,y-7); ctx.lineTo(x+6,y); ctx.lineTo(x,y+7); ctx.lineTo(x-6,y); ctx.closePath();
    ctx.fill();
    ctx.font = '11px ui-monospace, Menlo, monospace';
    if (on || smFocus) ctx.fillText(pose.name,x+9,y-8);
    smHits.unshift({kind:'peer',id,x,y,r:8});
  }
}

/** 星系视图：太阳与各行星轨道（点击星球 = 聚焦，不直接设为目标） */
function drawSystemView(ctx, W, H, shipX, shipY) {
  const cx = W / 2, cy = H / 2;
  const s = smFitScale();

  // 各星球附近的舰船数量（用于低倍率下的「友 / 敌」徽标）
  const shipCount = new Map();
  for (const sh of aiShips) {
    const key = sh.bodyKey;
    const p = PROFILES[key];
    if (!key || !p?.orbitPos_m) continue;
    const d = Math.hypot(
      sh.pos[0] - p.orbitPos_m[0], sh.pos[1] - p.orbitPos_m[1], sh.pos[2] - p.orbitPos_m[2]);
    if (d > detectionRadiusM(key)) continue;
    const c = shipCount.get(key) ?? { f: 0, e: 0 };
    if (sh.def?.role === 'enemy') c.e++; else c.f++;
    shipCount.set(key, c);
  }

  // 轨道圈（以太阳为圆心，用日心坐标绘制）
  const [sunX, sunY] = smProj([0, 0, 0]);
  for (const k of Object.keys(PROFILES)) {
    const p = PROFILES[k];
    const pos = p.solar?.helioPos_m ?? p.orbitPos_m;
    if (!pos) continue;
    const r = Math.hypot(pos[0], pos[2]);
    if (r < 1e7) continue;
    const rr = r * s;
    if (rr < 5 || rr > Math.max(W, H) * 3) continue;
    ctx.setLineDash(k === nav.target ? [] : [3, 6]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = k === nav.target ? 'rgba(255,184,107,0.55)'
      : k === PLANET_KEY ? 'rgba(120,200,255,0.30)' : 'rgba(90,140,195,0.16)';
    ctx.beginPath(); ctx.arc(sunX, sunY, rr, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.setLineDash([]);

  // 太阳
  const sg = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, 18);
  sg.addColorStop(0, 'rgba(255,242,205,0.95)');
  sg.addColorStop(1, 'rgba(255,190,90,0)');
  ctx.fillStyle = sg;
  ctx.beginPath(); ctx.arc(sunX, sunY, 18, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffdf9a';
  ctx.beginPath(); ctx.arc(sunX, sunY, 4.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,225,160,0.9)';
  ctx.font = '14px ui-sans-serif, -apple-system, "PingFang SC", sans-serif';
  ctx.fillText('太阳', sunX + 10, sunY - 8);
  smHits.push({ kind: 'body', key: 'sun', x: sunX, y: sunY, r: 12 });

  // 天体
  for (const k of Object.keys(PROFILES)) {
    const p = PROFILES[k];
    const pos = p.solar?.helioPos_m ?? p.orbitPos_m;
    if (!pos || k === 'sun') continue;
    const [x, y] = smProj(pos);
    if (x < -50 || x > W + 50 || y < -30 || y > H + 30) continue;
    const isActive = k === PLANET_KEY;
    const isTarget = k === nav.target;
    const col = p.mapColor ?? [0.6, 0.6, 0.6];
    const rgb = col.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255));
    const rr = Math.max(3.5, Math.min(12, 3 + Math.log10((p.radius_m ?? 1e6) / 1000) * 1.7));

    if (isTarget) {
      ctx.strokeStyle = '#ffb86b';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, rr + 6, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(255,184,107,0.4)';
      ctx.beginPath(); ctx.moveTo(shipX, shipY); ctx.lineTo(x, y); ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.beginPath();
    ctx.arc(x, y, rr, 0, Math.PI * 2);
    ctx.fillStyle = `rgb(${rgb.join(',')})`;
    ctx.fill();
    ctx.strokeStyle = isActive ? 'rgba(140,220,255,0.9)' : 'rgba(0,0,0,0.5)';
    ctx.lineWidth = isActive ? 2 : 1;
    ctx.stroke();

    // 矮行星标签更淡，避免内圈拥挤；系统视图很小时只保留地球/有舰队的星球标签
    const hasShips = shipCount.has(k);
    const showLabel = smView.zoom > 1.8 || isActive || k === 'earth' || hasShips;
    if (showLabel) {
      const isDwarf = p.type === 'dwarf' || p.solar?.type === 'dwarf';
      ctx.fillStyle = isActive ? '#bfe4ff' : (isDwarf ? 'rgba(200,215,235,0.6)' : '#dfe9ff');
      ctx.font = '13px ui-sans-serif, -apple-system, "PingFang SC", sans-serif';
      ctx.fillText(p.name.split(' ')[0], x + rr + 6, y + 5);
      ctx.fillStyle = 'rgba(140,170,200,0.7)';
      ctx.font = '11px ui-monospace, Menlo, monospace';
      ctx.fillText(isActive ? '当前' : fmtDist(distanceTo(k)), x + rr + 6, y + 20);
    }
    const cnt = shipCount.get(k);
    if (cnt) {
      ctx.font = '10px ui-monospace, Menlo, monospace';
      const txtF = `●${cnt.f}`;
      const txtE = `●${cnt.e}`;
      const w = ctx.measureText(txtF).width + (cnt.e ? ctx.measureText(txtE).width + 7 : 0);
      const bx = x + rr + 6, by = y + 27;
      ctx.fillStyle = 'rgba(4, 10, 20, 0.82)';
      ctx.fillRect(bx - 3, by, w + 6, 14);
      let ox = bx;
      ctx.fillStyle = SHIP_FRIENDLY_COLOR;
      ctx.fillText(txtF, ox, by + 11);
      ox += ctx.measureText(txtF).width + 7;
      if (cnt.e) {
        ctx.fillStyle = SHIP_ENEMY_COLOR;
        ctx.fillText(txtE, ox, by + 11);
      }
    }

    if (isActive) {
      ctx.strokeStyle = 'rgba(140,220,255,0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, rr + 4, 0, Math.PI * 2); ctx.stroke();
    }
    smHits.push({ kind: 'body', key: k, x, y, r: rr + 8 });
  }

  // 全域舰船：太阳系内所有舰船都显示为标记点（友绿 / 敌红）；
  // 巡逻舰显示航线与移动标记，放大后显示名称标注。
  const labelRects = [];
  for (let i = 0; i < aiShips.length; i++) {
    const sh = aiShips[i];
    const col = shipRoleColor(sh);

    if (sh.patrol?.pts?.length >= 2) {
      ctx.setLineDash([4, 6]);
      ctx.strokeStyle = sh.def.role === 'enemy' ? 'rgba(255,107,107,0.22)' : 'rgba(95,224,138,0.20)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let k = 0; k < sh.patrol.pts.length; k++) {
        const [px, py] = smProj(gameToHelio(sh.patrol.pts[k]));
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const [x, y] = smProj(gameToHelio(sh.pos));
    if (x < -40 || x > W + 40 || y < -30 || y > H + 30) continue;
    const on = i === smShipSel;
    if (on) {
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(x, y, on ? 5.5 : 4.2, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    ctx.lineWidth = 1;
    ctx.stroke();
    // 巡逻舰加一段朝向短线，读起来像“正在移动”
    if (sh.patrol) {
      const sp = Math.hypot(sh.vel[0], sh.vel[2]) || 1;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (sh.vel[0] / sp) * 10, y - (sh.vel[2] / sp) * 10);
      ctx.stroke();
    }
    smHits.push({ kind: 'ship', idx: i, x, y, r: 10 });

    if (on || smView.zoom > 6) {
      ctx.font = '11px ui-monospace, Menlo, monospace';
      const label = sh.short;
      const w = ctx.measureText(label).width;
      const lx = x + 8, ly = y - 7;
      const hit = labelRects.some((r) => lx < r.x + r.w && lx + w > r.x && ly - 10 < r.y + r.h && ly > r.y);
      if (on || !hit) {
        labelRects.push({ x: lx - 2, y: ly - 11, w: w + 4, h: 14 });
        ctx.fillStyle = col;
        ctx.fillText(label, lx, ly);
      }
    }
  }
}

/** 聚焦视图：星球移到中央并放大，显示轨道图 + 轨道上的所有舰船 */
function drawFocusView(ctx, W, H, shipX, shipY) {
  const p = PROFILES[smFocus];
  const pos = p?.solar?.helioPos_m ?? p?.orbitPos_m;
  if (!p || !pos) return;
  const s = smFitScale();
  const [px, py] = smProj(pos);
  const ships = shipsAround(smFocus);
  const roots = ships.filter(({ s }) => !dockParentOf(s));   // 只画母舰/空间站，对接子舰折叠
  const pr_m = p.radius_m ?? 6e6;
  const focusCenter = bodyGamePos(smFocus);
  let outerR = pr_m;
  for (const { s: sh } of roots) {
    if (sh.orbitLike && sh.R) {
      outerR = Math.max(outerR, sh.R);
    } else {
      outerR = Math.max(outerR, Math.hypot(
        sh.pos[0] - focusCenter[0], sh.pos[1] - focusCenter[1], sh.pos[2] - focusCenter[2]));
    }
  }
  // 真实轨道只比球面高一两千公里（贴着脸），星图上示意图放大到球面的 2.55 倍，便于分辨
  const kR = Math.max(1, (2.55 * pr_m) / outerR);
  const detR = Math.min(detectionRadiusM(smFocus), outerR * 1.05);

  // 区域检测圈：以星球为中心，大范围检测附近舰船/物体
  ctx.setLineDash([2, 7]);
  ctx.strokeStyle = 'rgba(95,224,138,0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(px, py, Math.max(10, pr_m * s * 1.2, detR * kR * s), 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);

  // 轨道图（舰船/空间站的绕行轨道，俯视投影）；巡逻/深空单位只画当前位置
  for (const { s: sh } of roots) {
    if (!sh.orbitLike || !sh.e1 || !sh.e2 || !sh.R) continue;
    ctx.setLineDash([3, 5]);
    ctx.strokeStyle = 'rgba(120,180,240,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const N = 140;
    const cg = gameToHelio(sh.center);
    for (let i = 0; i <= N; i++) {
      const th = (i / N) * Math.PI * 2;
      const c = Math.cos(th), sn = Math.sin(th);
      const hx = cg[0] + (sh.e1[0] * c + sh.e2[0] * sn) * sh.R * kR;
      const hz = cg[2] + (sh.e1[2] * c + sh.e2[2] * sn) * sh.R * kR;
      const [ox, oy] = smProj([hx, 0, hz]);
      if (i === 0) ctx.moveTo(ox, oy); else ctx.lineTo(ox, oy);
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // 玩家 → 聚焦星球连线（锚在玩家三角的实际位置）
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = 'rgba(255,184,107,0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(shipX, shipY); ctx.lineTo(px, py); ctx.stroke();
  ctx.setLineDash([]);

  // 行星本体（按真实半径放大绘制）
  const pr = Math.max(10, (p.radius_m ?? 6e6) * s);
  const col = (p.mapColor ?? [0.6, 0.6, 0.6]).map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255));
  const g = ctx.createRadialGradient(px - pr * 0.35, py - pr * 0.35, pr * 0.1, px, py, pr);
  g.addColorStop(0, `rgb(${col.join(',')})`);
  g.addColorStop(1, `rgb(${col.map((v) => Math.round(v * 0.35)).join(',')})`);
  ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2);
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = 'rgba(140,220,255,0.7)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  if (smFocus === nav.target) {
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = '#ffb86b';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(px, py, pr + 9, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.fillStyle = '#dfe9ff';
  ctx.font = '14px ui-sans-serif, -apple-system, "PingFang SC", sans-serif';
  ctx.fillText(p.name.split(' ')[0], px + pr + 12, py + 5);
  ctx.fillStyle = 'rgba(140,170,200,0.75)';
  ctx.font = '11px ui-monospace, Menlo, monospace';
  ctx.fillText(`区域识别 ${roots.length} 艘 · 友绿 / 敌红`, px + pr + 12, py + 21);

  // 区域检测：轨道上的舰船 + 附近巡逻/深空单位；对接子舰收在母舰名下，展开时才列出
  for (const { s: sh, i } of roots) {
    let relX = sh.pos[0] - focusCenter[0];
    let relZ = sh.pos[2] - focusCenter[2];
    const rr = Math.hypot(relX, relZ);
    const maxRel = Math.max(pr_m * 2.35, 1);
    if (rr > maxRel) {
      relX *= maxRel / rr;
      relZ *= maxRel / rr;
    }
    const [x, y] = smProj([
      pos[0] + relX * kR,
      pos[1],
      pos[2] + relZ * kR,
    ]);
    const on = i === smShipSel;
    const roleCol = shipRoleColor(sh);
    if (on) {
      ctx.strokeStyle = roleCol;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x, y, 10, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(x, y, on ? 5 : 4, 0, Math.PI * 2);
    ctx.fillStyle = roleCol;
    ctx.fill();
    ctx.fillStyle = roleCol;
    ctx.font = '11px ui-monospace, Menlo, monospace';
    const kids = dockDescendants(sh.id);
    const expanded = kids.length > 0 && smDockExpanded === sh.id;
    const label = sh.short + (kids.length ? (expanded ? ' ▾' : ' ▸') : '');
    ctx.fillText(label, x + 9, y + 4);
    smHits.push({ kind: 'ship', idx: i, x, y, r: 11 });
    const lw = ctx.measureText(label).width;
    smHits.push({
      kind: 'ship', idx: i, x: x + 9 + lw / 2, y: y - 4,
      rx: lw / 2 + 5, ry: 11, label: true,
    });

    if (expanded) {
      let ty = y + 19;
      for (const { s: ch, i: ci, depth } of kids) {
        const lx = x + 13 + depth * 10;
        ctx.strokeStyle = 'rgba(140,200,255,0.25)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x + 5, y + 6); ctx.lineTo(lx - 4, ty - 3); ctx.stroke();
        const con = ci === smShipSel;
        ctx.beginPath(); ctx.arc(lx, ty - 3, 2, 0, Math.PI * 2);
        ctx.fillStyle = con ? '#ffb86b' : shipRoleColor(ch);
        ctx.fill();
        ctx.font = '10px ui-monospace, Menlo, monospace';
        ctx.fillStyle = con ? '#ffd9a8' : shipRoleColor(ch);
        ctx.fillText(ch.short, lx + 6, ty);
        const cw = ctx.measureText(ch.short).width;
        smHits.push({ kind: 'ship', idx: ci, x: lx + 8, y: ty - 3, r: 12 });
        smHits.push({
          kind: 'ship', idx: ci, x: lx + 6 + cw / 2, y: ty - 4,
          rx: cw / 2 + 5, ry: 10, label: true,
        });
        ty += 15;
      }
    }
  }
}

function drawSmScaleBar(ctx, W, H) {
  const s = smFitScale();
  let len_m, label;
  if (smFocus) {
    const cands = [1e3, 5e3, 1e4, 5e4, 1e5, 5e5, 1e6, 5e6, 1e7, 5e7, 1e8];
    len_m = cands[cands.length - 1];
    for (const c of cands) { if (c * s >= 60) { len_m = c; break; } }
    label = fmtDist(len_m);
  } else {
    const cands = [0.01, 0.05, 0.1, 0.5, 1, 5, 10, 50];
    let auLen = cands[cands.length - 1];
    for (const a of cands) { if (a * AU_m * s >= 60) { auLen = a; break; } }
    len_m = auLen * AU_m;
    label = `${auLen} AU`;
  }
  const pxLen = Math.min(len_m * s, W * 0.45);
  ctx.strokeStyle = 'rgba(140,180,220,0.7)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(14, H - 16); ctx.lineTo(14 + pxLen, H - 16); ctx.stroke();
  ctx.fillStyle = 'rgba(150,185,220,0.85)';
  ctx.font = '11px ui-monospace, Menlo, monospace';
  ctx.fillText(label, 16, H - 22);
}

/** 命中测试：标记点优先，文字标签其次（点名字也能选中/展开） */
function smHitTest(x, y) {
  let labelHit = null;
  for (const h of smHits) {
    const inside = h.rx != null
      ? Math.abs(x - h.x) <= h.rx && Math.abs(y - h.y) <= h.ry
      : Math.hypot(x - h.x, y - h.y) <= h.r;
    if (!inside) continue;
    if (h.label) { if (!labelHit) labelHit = h; continue; }
    return h;
  }
  return labelHit;
}

function onStarMapClick(ev) {
  const rect = smCanvas.getBoundingClientRect();
  const x = (ev.clientX - rect.left) * (smCanvas.width / rect.width);
  const y = (ev.clientY - rect.top) * (smCanvas.height / rect.height);
  const h = smHitTest(x, y);
  if (h) {
    if (h.kind === 'science') {
      if (!paused && !docking.busy && !env.warpActive && !warpPending) selectTarget(h.key);
      return;
    }
    if (h.kind === 'peer') { showLanPeer(h.id); return; }
    if (h.kind === 'ship') {
      const s = aiShips[h.idx];
      const parent = s ? dockParentOf(s) : null;
      if (!smFocus) { focusShip(h.idx); return; }   // 星系视图点舰船 → 聚焦其所在区域
      if (s && !parent) {
        // 点母舰/空间站：展开/收起它名下对接的舰船
        const kids = dockDescendants(s.id);
        smDockExpanded = kids.length
          ? (smDockExpanded === s.id ? null : s.id)
          : null;
        if (!smDockExpanded) {
          const cur = aiShips[smShipSel];
          if (cur && dockRootOf(cur) === s) smShipSel = h.idx;
        }
      } else if (s) {
        smDockExpanded = dockRootOf(s)?.id ?? smDockExpanded;
      }
      smShipSel = h.idx;
      refreshSmFocusUi();
      drawStarMap();
    } else if (h.key === 'sun') {
      resetSystemView();
    } else {
      focusPlanet(h.key);
      if(!paused&&!docking.busy&&!env.warpActive&&!warpPending)selectTarget(h.key);
    }
    return;
  }
  // 点空白处：取消舰船选择
  if (smFocus && smShipSel >= 0) { smShipSel = -1; refreshSmFocusUi(); drawStarMap(); }
}

/** 搜索匹配：天体（中文名 / 英文名 / key）+ AI 飞船（名称 / 别名） */
function smSearchMatches(q) {
  const s = (q ?? '').trim().toLowerCase();
  if (!s) return [];
  const out = [];
  for (const k of Object.keys(PROFILES)) {
    const p = PROFILES[k];
    if ((p.name ?? '').toLowerCase().includes(s) || k.includes(s)) {
      out.push({ kind: 'body', key: k, name: p.name });
    }
  }
  for (let i = 0; i < aiShips.length; i++) {
    const sh = aiShips[i];
    const hit = sh.name.toLowerCase().includes(s) || sh.short.toLowerCase().includes(s)
      || (sh.aliases ?? []).some((a) => a.toLowerCase().includes(s));
    if (hit) out.push({ kind: 'ship', idx: i, name: sh.name });
  }
  return out.slice(0, 8);
}

function searchItemDist(it) {
  if (it.kind === 'body') return fmtDist(distanceTo(it.key));
  const sh = aiShips[it.idx];
  return fmtDist(Math.hypot(sh.pos[0] - env.p[0], sh.pos[1] - env.p[1], sh.pos[2] - env.p[2]));
}

function renderSearchResults() {
  const list = smSearchMatches(smSearch.value);
  if (!list.length) {
    smResults.classList.add('hidden');
    smResults.innerHTML = '';
    return;
  }
  smResults.innerHTML = '';
  for (const it of list) {
    const div = document.createElement('div');
    div.textContent = `${it.name} · ${searchItemDist(it)}`;
    div.addEventListener('click', () => {
      smSearch.value = '';
      smResults.classList.add('hidden');
      if (it.kind === 'body') focusBody(it.key);
      else focusShip(it.idx);   // 舰船：先聚焦所在星球，再选中该舰
    });
    smResults.appendChild(div);
  }
  smResults.classList.remove('hidden');
}

/** 聚焦星球：移到星图中央、放大，并显示轨道图与轨道上的舰船（不直接设为目标） */
function focusPlanet(key) {
  const p = PROFILES[key];
  const pos = p?.solar?.helioPos_m ?? p?.orbitPos_m;
  if (!p || !pos || key === 'sun') return;
  smFocus = key;
  smShipSel = -1;
  smDockExpanded = null;
  smView.cx = pos[0];
  smView.cz = pos[2];
  // 视野半径 = 3 个行星半径：星球放大后占屏幕约 1/3，外围留给轨道图
  const pr_m = p.radius_m ?? 6e6;
  smView.zoom = Math.max(0.5, Math.min(SM_ZOOM_MAX, (SM_FIT_AU * AU_m) / (3 * pr_m)));
  refreshSmFocusUi();
  drawStarMap();
}

function focusShip(idx) {
  const s = aiShips[idx];
  if (!s) return;
  if (s.bodyKey) focusPlanet(s.bodyKey);
  smDockExpanded = dockParentOf(s) ? dockRootOf(s)?.id ?? null : null;
  smShipSel = idx;
  refreshSmFocusUi();
  drawStarMap();
}

/** 搜索定位：天体 → 聚焦该星球；太阳 → 回到星系视图 */
function focusBody(key) {
  if (key === 'sun') { resetSystemView(); return; }
  focusPlanet(key);
  if(!paused&&!docking.busy&&!env.warpActive&&!warpPending)selectTarget(key);
}

/** 面板尺寸（普通 / 放大）+ 画布分辨率 */
function smResize() {
  const big = smPanel.classList.contains('big');
  const panelW = smPanel.clientWidth || 460;
  const cssW = Math.max(320, panelW - 28);
  const maxCssH = Math.max(220, window.innerHeight * (big ? 0.6 : 0.5) - 100);
  const cssH = Math.min(cssW * 0.68, maxCssH);
  smCanvas.width = Math.round(cssW);
  smCanvas.height = Math.round(cssH);
  drawStarMap();
}

function selectTarget(key) {
  const target=explorationSite(key);
  if (target?.fixedHazard || target?.markerOnly) {
    flashBanner('目标位于强引力禁航区内。请选黑洞安全观测点。');
    return;
  }
  if (target?.trackKey && sevenEphemerisExpired()) {
    flashBanner('七曜星历已过期；请使用返航航点。');
    return;
  }
  if (target?.buoy) { flashBanner('科学浮标正在独立绕行；星图标记只用于观测。'); return; }
  if (!target && (otherRegion() || !Object.hasOwn(PROFILES,key))) return;
  if (target?.kind==='escort' && escortRun?.id===target.id) {
    selectTarget(escortHeading(target).id);
    return;
  }
  buoyMapFocus=false;
  const shadow=patrolMarks().shadow;
  if (target && shadow?.night.id===key && !shadowRouteClear(shadow.plan,env.p,target.orbitPos_m)) {
    flashBanner('直达会擦过行星。请先沿行星外缘绕开。');
    return;
  }
  const marks=patrolMarks();
  const patrol=patrolSites().find(p=>p.id===key) ?? (marks.parents.get(key));
  if (patrol) { patrolTarget=patrol.id; patrolNotice=''; }
  galaxySurveyNotice='';
  if (terrainIntent && terrainIntent!==key) { terrainIntent=null; terrainDetail?.stop(); }
  if (marks.ruins.some(view=>view.id===key)) ruinTarget=key;
  const medIndex=marks.mediation.findIndex(point=>point.id===key);
  if (medIndex>=0) mediationSelection=medIndex;
  if (env.warpActive) env.setWarp(false);
  nav.target = key;
  nav.minDist = distanceTo(key);
  nav.state = 'aligning';
  planSelectedWarp();
  buildStarMap();
  updateStarStatus();
}

function updateStarStatus() {
  smLaunchRoute.hidden=smClearRoute.hidden=!nav.target;
  smClearRoute.disabled=paused||env.warpActive||warpPending;
  smLaunchRoute.disabled=paused||docking.busy||(!env.warpActive&&!warpPending&&
    (!nav.course?.result||nav.course?.result?.alreadyThere||nav.state==='arrived'||nav.state==='overshoot'));
  setText(smLaunchRoute,env.warpActive||warpPending?'退出自动曲速':'开始自动曲速');
  if (!nav.target) {
    if (otherRegion()) { smStatus.textContent = '当地星图 · 选择行星或返回太阳系航点'; return; }
    smStatus.textContent = smFocus
      ? `${PROFILES[smFocus]?.name ?? smFocus} · 区域识别 ${shipsAround(smFocus).length} 艘 · 选择舰船可拦截 / 曲速拦截`
      : '点击星球查看区域舰船 · 放大后显示全舰标注（友绿 / 敌红）';
    return;
  }
  const site = explorationSite(nav.target);
  const p = site ?? PROFILES[nav.target];
  const d = distanceTo(nav.target);
  const arr = arrivalDistance(nav.target);
  const st = nav.state === 'arriving' ? '接近中' : nav.state === 'overshoot' ? '已越过最近点 · 已停止' :
    nav.state === 'arrived' ? '已抵达'
      : env.warpActive
        ? (env.warpSpeedLimit < warpSpeed(env.warpFactor) ? '自动减速接近' : '曲速航行')
        : `按 ${keyLabel(preferences.bindings.warp)} 启动自动航行`;
  const plan=nav.course?.key===nav.target?nav.course:null;
  const pathLabel=plan&&!plan.result?' · 无安全航线'
    : nav.state==='arrived'?''
    : plan?.result?.alreadyThere?' · 已在安全抵达范围'
    : plan?.result?.legs.length>1?` · 自动绕航 ${Math.min(plan.index+1,plan.result.legs.length)}/${plan.result.legs.length}`
    : plan?.result?' · 已规划直达':'';
  smStatus.textContent =
    (site && !site.radius_m ? `${site.name} · 调查航点 · ` : `${p.name} · R ${(p.radius_m / 1e3).toFixed(0)} km · g ${p.gravity_surface.toFixed(2)} · `) +
    `距离 ${fmtDist(d)} / 阈值 ${fmtDist(arr)} · ${st}${pathLabel}`;
}

/** 精确停靠：结束曲速；若离到达球面很近则贴合到球面（消除低速爬行/冲过头） */
function stopWarpAt(key, snap = true, keepActualPosition=false) {
  const arr = arrivalDistance(key);
  const c = targetOrbit(key);
  const s = env.p;
  const rel = [s[0] - c[0], s[1] - c[1], s[2] - c[2]];
  const l = Math.hypot(rel[0], rel[1], rel[2]) || 1;
  const closeEnough = Math.abs(l - arr) <= Math.max(50e3, arr * 0.25);
  env.setWarp(false);
  env.v = [0, 0, 0];
  if (snap && closeEnough && !keepActualPosition) {
    env.p = [c[0] + (rel[0] / l) * arr, c[1] + (rel[1] / l) * arr, c[2] + (rel[2] / l) * arr];
    controller.position.set(env.p[0], env.p[1], env.p[2]);
  }
  refreshWarpUi();
  if (snap && closeEnough) {
    nav.state = 'arrived';
    onArrive(explorationSite(key)?.orbitVelocity_m_s);
    if (exploration?.neighbor && !explorationBusy) {
      const local=activeSurveySystem();
      if (local) {
        if (key===local.returnGate.id) void performTransit('jump-home');
      } else if (key===exploration.neighbor.departure.id) void performTransit('jump-out');
      else if (key===exploration.frontier?.departure.id) void performTransit('jump-frontier');
      else if (key===exploration.galaxy?.departure.id) void performTransit('jump-galaxy');
      else if (key===exploration.seven?.departure.id) void performTransit('jump-seven');
      else if (key===exploration.roamingDeparture?.id) void performTransit('jump-roaming');
      else {
        const found=(exploration.orbitPreviews ?? []).find(x=>x.departure.id===key);
        if (found) void performTransit('jump-'+found.previewKind);
      }
    }
    return true;
  }
  nav.state = 'overshoot';
  updateStarStatus();
  return false;
}

/** 每帧：自动转向 + 曲速自动停止（含"距离变大也停"） */
function updateNav(dt) {
  if (!nav.target) return;
  if(nav.target.endsWith('/rendezvous')&&!explorationSite(nav.target)){
    if(env.warpActive)env.setWarp(false);
    if(warpPending)toggleWarp();
    nav.target=null;nav.state='idle';nav.minDist=Infinity;
    updateStarStatus();refreshWarpUi();
    flashBanner('联络艇会合窗口已结束。');
    return;
  }
  if (explorationSite(nav.target)?.trackKey && sevenEphemerisExpired()) {
    if (env.warpActive) env.setWarp(false);
    if (warpPending) toggleWarp();
    autopilot.cancel(); env.stopOrbitHold();
    nav.target=null; nav.state='idle'; nav.minDist=Infinity;
    updateStarStatus(); refreshWarpUi();
    flashBanner('七曜星历已过期 · 请从安全航点返航。');
    return;
  }
  const s=shipSystemPos(),original=targetOrbit(nav.target),arr=arrivalDistance(nav.target);
  const course=nav.course?.key===nav.target?nav.course:null;
  if(course&&!course.result){env.warpSpeedLimit=Infinity;return;}
  const legs=course?.result?.legs??[];
  let intermediate=course&&course.index<legs.length-1;
  let target=intermediate?legs[course.index]:original;
  let dir=target.map((x,i)=>x-s[i]),d=Math.hypot(...dir)||1;
  if(env.warpActive&&intermediate&&d<=2_000){
    course.index++;
    nav.minDist=Infinity;
    intermediate=course.index<legs.length-1;
    target=intermediate?legs[course.index]:original;
    dir=target.map((x,i)=>x-s[i]);d=Math.hypot(...dir)||1;
    if(!smPanel.classList.contains('hidden'))buildStarMap();
  }
  const manual=keys.pitchDown||keys.pitchUp||keys.rollLeft||keys.rollRight||keys.yawLeft||keys.yawRight;
  const guided=!!course&&env.warpActive&&nav.state!=='arrived';
  if(guided&&(performance.now()-course.checkedAt>240||env.orbitingBodies)){
    course.checkedAt=performance.now();
    const barriers=warpObstacles(env.bodies,env.colliderRadius,CONFIG.warp.guidedRouteBuffer_m);
    const end=intermediate?target:target.map((x,i)=>x-dir[i]*Math.min(1,arr/d));
    if(warpSegmentBlocker(s,end,barriers)&&d>(intermediate?2000:arr+1000)){
      if(!planSelectedWarp()){
        stopWarpAt(nav.target,false);
        flashBanner('航路变化，航行电脑找不到安全航线。已退出曲速。');
      }
      env.warpSpeedLimit=0;
      return;
    }
  }
  const turnRate=env.warpActive?60:nav.turnRateDeg_s;
  if(nav.state!=='arrived'&&(intermediate||d>arr*.9)&&(guided||!manual))controller.aimAt(dir,turnRate*Math.PI/180*dt);
  if(!env.warpActive){env.warpSpeedLimit=Infinity;return;}
  const align=(dir[0]*controller.forward.x+dir[1]*controller.forward.y+dir[2]*controller.forward.z)/d;
  if(guided&&align<.9999935){env.warpSpeedLimit=0;return;}
  const remain=d-(intermediate?0:arr);
  env.warpSpeedLimit=Math.max(1,remain/.6);
  if(!intermediate&&nav.target.endsWith('/rendezvous')&&d>=MEET.min_m&&d<=17_000){
    // A moving rendezvous may outrun warp taper. Exit in the permitted band and match velocity in place.
    stopWarpAt(nav.target,true,true);
  }else if(!intermediate&&remain<=Math.max(200,arr*.002)){
    stopWarpAt(nav.target,true,guided);
  }else if(d<nav.minDist){
    nav.minDist=d;nav.state='arriving';
  }else if(!guided&&d>nav.minDist+Math.max(500,d*5e-4)){
    stopWarpAt(nav.target,true);
  }
}

function onArrive(velocity) {
  // 停在太空：收油门（档位 0 = 熄火滑行），不做任何载入/传送
  controller.setThrottleLevel(2);
  env.v = velocity?.slice() ?? [0, 0, 0]; // 相对目标停稳
  env.thrustAccel = 0;
  updateStarStatus();
  refreshWarpUi();
}

document.getElementById('starmap-btn').addEventListener('click', () => {
  const wasHidden = smPanel.classList.contains('hidden');
  smPanel.classList.toggle('hidden');
  if (wasHidden) {
    smResize();
    refreshSmFocusUi();
    updateStarStatus();
  }
});
document.getElementById('starmap-close').addEventListener('click', () => smPanel.classList.add('hidden'));
document.getElementById('starmap-size').addEventListener('click', () => {
  smPanel.classList.toggle('big');
  smResize();
});
smSearch.addEventListener('input', renderSearchResults);
smSearch.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter') {
    const list = smSearchMatches(smSearch.value);
    if (list.length) {
      smSearch.value = '';
      smResults.classList.add('hidden');
      const it = list[0];
      if (it.kind === 'body') focusBody(it.key);
      else focusShip(it.idx);
      smSearch.blur();
    }
  } else if (ev.key === 'Escape') {
    smResults.classList.add('hidden');
    smSearch.blur();
  }
});
document.addEventListener('pointerdown', (ev) => {
  if (!smResults.contains(ev.target) && ev.target !== smSearch) smResults.classList.add('hidden');
});

// 拖动平移
smCanvas.addEventListener('pointerdown', (ev) => {
  smCanvas.setPointerCapture(ev.pointerId);
  smView.drag = { x: ev.clientX, y: ev.clientY };
  smView.moved = 0;
  smCanvas.classList.add('dragging');
});
smCanvas.addEventListener('pointermove', (ev) => {
  if (!smView.drag) return;
  const k = smCanvas.width / smCanvas.getBoundingClientRect().width;
  const dx = (ev.clientX - smView.drag.x) * k;
  const dy = (ev.clientY - smView.drag.y) * k;
  smView.drag.x = ev.clientX;
  smView.drag.y = ev.clientY;
  smView.moved += Math.abs(dx) + Math.abs(dy);
  const s = smFitScale();
  smView.cx -= dx / s;
  smView.cz += dy / s;
  drawStarMap();
});
smCanvas.addEventListener('pointerup', (ev) => {
  smCanvas.classList.remove('dragging');
  const dragged = smView.moved > 6;
  smView.drag = null;
  if (!dragged) onStarMapClick(ev);
});
smCanvas.addEventListener('pointercancel', () => {
  smView.drag = null;
  smCanvas.classList.remove('dragging');
});

// 滚轮缩放（以鼠标位置为中心）
smCanvas.addEventListener('wheel', (ev) => {
  ev.preventDefault();
  const rect = smCanvas.getBoundingClientRect();
  const k = smCanvas.width / rect.width;
  const mx = (ev.clientX - rect.left) * k;
  const my = (ev.clientY - rect.top) * k;
  const W = smCanvas.width, H = smCanvas.height;
  const s0 = smFitScale();
  const wx = smView.cx + (mx - W / 2) / s0;
  const wz = smView.cz + (H / 2 - my) / s0;
  const f = Math.pow(1.0016, -ev.deltaY);
  smView.zoom = Math.max(0.4, Math.min(SM_ZOOM_MAX, smView.zoom * f));
  const s1 = smFitScale();
  smView.cx = wx - (mx - W / 2) / s1;
  smView.cz = wz - (H / 2 - my) / s1;
  drawStarMap();
}, { passive: false });

window.addEventListener('resize', () => {
  if (!smPanel.classList.contains('hidden')) smResize();
});

// ---------------- 曲速控制（菜单驱动）
let bannerTimer = 0;
/** 短暂提示：只显示在菜单面板内，不覆盖游戏画面 */
function flashBanner(text) {
  el.banner.textContent = text;
  el.banner.style.display = 'block';
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => { el.banner.style.display = 'none'; }, 2200);
}
function fmtWarpSpeed(ws) {
  const C = 299792458;
  const km = ws / 1000;
  const txt = km >= 1e4 ? km.toLocaleString('en-US', { maximumFractionDigits: 0 }) : km.toFixed(0);
  const c = ws / C;
  const cTxt = c >= 100 ? Math.round(c).toLocaleString('en-US') : c.toFixed(2);
  return `${txt} km/s · ${cTxt} c`;
}
function refreshWarpUi() { opsMenu?.render(); }
function setWarpFactor(f) {
  const { minFactor, maxFactor } = CONFIG.warp;
  const v = Math.max(minFactor, Math.min(maxFactor, Number(f) || minFactor));
  env.warpFactor = v;
  refreshWarpUi();
}
function toggleWarp() {
  // 蓄力/拉长阶段再按一次 = 取消，不进入曲速
  if (warpPending) {
    warpPending = false;
    warpFx.abortEngage();
    combat?.cancelNacelles();
    refreshWarpUi();
    return;
  }
  if (env.warpActive) {
    env.setWarp(false);
    refreshWarpUi();
    if (warpFx.beginExit()) shipAudio.play('warpExit');
    return;
  }
  if (!canStartWarp()) return;
  // 已抵达/已越过目标时再开曲速 = 想离开：解除导航目标，
  // 否则 updateNav 会因 d <= 到达阈值 立刻把它停掉（表现为"点了没反应/瞬间停止"）
  if (nav.state === 'arrived' || nav.state === 'overshoot') {
    nav.target = null;
    nav.minDist = Infinity;
    nav.state = 'idle';
    updateStarStatus();
    buildStarMap();
  }
  if (nav.target) {
    if (explorationSite(nav.target)?.trackKey && sevenEphemerisExpired()) {
      flashBanner('七曜星历已过期；请使用返航航点。');
      return;
    }
    if(!planSelectedWarp()){
      flashBanner('航行电脑找不到安全航线。请换目标或先移到开阔处。');
      updateStarStatus();return;
    }
    if(nav.course.result.alreadyThere){
      nav.state='arrived';
      updateStarStatus();flashBanner('已在目标的安全抵达范围。');return;
    }
    setTimeScale(1);
  }
  // 高度限制：不能在贴地时启动曲速（否则视角一转就埋进地里）
  const minAlt = CONFIG.warp.minAltitude_m ?? 300;
  if (env.altitude < minAlt) {
    flashBanner(`高度不足 · 需要 ≥ ${minAlt} m 才能启动曲速`);
    return;
  }
  // 进入：蓄力 + 拉长 + 飞走共 2 s（与进入音效卡点），飞走完成才真正进入曲速
  if (env.orbitHold) env.stopOrbitHold();
  env.autoVel = null;
  warpPending = true;
  warpFx.engage();
  combat?.flashNacelles();
  shipAudio.play('warpEngage');
  refreshWarpUi();
}

function canStartWarp() {
  if (explorationBusy) { flashBanner('请等待科研／跃迁存档完成'); return false; }
  if (!docking.busy) return true;
  flashBanner(docking.isDocked ? '已停靠 · 请完成离泊后再启动曲速' : '正在对接或离泊 · 请先脱离引导再启动曲速');
  return false;
}

// Both the star map and operation menu must check before replacing the
// existing route or handing the controls to a different autopilot.
function startWarpIntercept(target) {
  if (!canStartWarp()) return false;
  if (!target) {
    flashBanner('未锁定目标 · 鼠标悬停飞船后点击锁定');
    return false;
  }
  nav.target = null;
  nav.minDist = Infinity;
  nav.state = 'idle';
  updateStarStatus();
  buildStarMap();
  if (!autopilot.startWarpIntercept(target)) return false;
  flashBanner(`曲速拦截 · ${target.name}`);
  return true;
}

// ---------------- 高速脉冲 / 地球轨道 / 拦截
function impulseSpeedOf(lv) {
  const maxLv = CONFIG.impulse.levels;
  const f = lv < 0 ? -CONFIG.impulse.reverseFraction : lv / maxLv;
  return Math.abs(f) * CONFIG.impulse.Vmax_mps;
}
function setImpulseLevel(level) {
  if (docking.busy) {
    flashBanner('对接或离泊期间无法调整高速脉冲');
    return;
  }
  const maxLv = CONFIG.impulse.levels;
  const l = Math.max(-1, Math.min(maxLv, Math.round(level)));
  if (l === 0) {
    if (env.impulseMode === 'high') {
      env.stopImpulse();       // 停档：短时间刹到 0
    } else {
      env.setImpulse(false, env.impulseLevel || 1);
    }
  } else {
    if (env.impulseMode !== 'high') env.setImpulseMode('high');
    autopilot.abort();
    if (env.orbitHold) env.stopOrbitHold();
    if (env.warpActive || warpPending) toggleWarp();
    env.setImpulse(true, l);
  }
  opsMenu?.render();
}
/** 高速脉冲档位阶梯：6…1 → 停档 → 倒档，O 加 / L 减 */
function stepImpulse(d) {
  const maxLv = CONFIG.impulse.levels;
  const lv = env.impulseMode === 'high' ? env.impulseLevel : 0;
  setImpulseLevel(Math.max(-1, Math.min(maxLv, lv + d)));
}
/** B / 菜单：常规脉冲（O/L 全推力）↔ 高速脉冲（1–6 档）；默认常规 */
function setImpulseMode(mode) {
  autopilot.abort();
  if (env.orbitHold) env.stopOrbitHold();
  if (env.warpActive || warpPending) toggleWarp();
  env.setImpulseMode(mode);
  // 旧档位推进已彻底弃用：控制器恒为 0 档，常规模式完全靠 O/L 脉冲档位推进
  controller.setThrottleLevel(2);
  setRcsGear(0, true);
  opsMenu?.render();
}

/** 导航菜单：进入指定高度（km）的地球圆轨道 */
function startOrbitAtKm(km) {
  const o = CONFIG.orbit;
  const k = Math.max(o.minAlt_km, Math.min(o.maxAlt_km, Number(km) || o.defaultAlt_km));
  if (!autopilot.startOrbit(k * 1000)) flashBanner('无法进入轨道：请靠近最近的星球');
  opsMenu?.render();
}

// ---------------- 星图聚焦：轨道图 + 舰船列表 + 拦截 / 曲速导航
const SHIP_FRIENDLY_COLOR = '#5fe08a';
const SHIP_ENEMY_COLOR = '#ff6b6b';
function shipRoleColor(s) {
  return s?.def?.role === 'enemy' ? SHIP_ENEMY_COLOR : SHIP_FRIENDLY_COLOR;
}
/** 区域检测：以星球为中心的大范围区域内的所有舰船/物体（含巡逻/深空单位） */
function shipsAround(key) {
  const c = bodyGamePos(key);
  const r = detectionRadiusM(key);
  return aiShips.map((s, i) => ({ s, i })).filter(({ s }) => {
    // 轨道/星球旁定点：bodyKey 就代表在该星球附近；
    // 巡逻/深空单位：bodyKey 只是“最近星球”，必须按实际距离判断区域检测
    if (s.orbitLike && s.bodyKey === key) return true;
    return Math.hypot(s.pos[0] - c[0], s.pos[1] - c[1], s.pos[2] - c[2]) <= r;
  });
}

// 停靠关系：对接子舰在星图上折叠到母舰/空间站名下，只显示母舰名
function dockParentOf(s) {
  const id = s?.dockedTo?.targetId;
  return id ? (aiShips.find((x) => x.id === id) ?? null) : null;
}
function dockRootOf(s) {
  let cur = s, guard = 0;
  while (guard++ < 8) {
    const p = dockParentOf(cur);
    if (!p) break;
    cur = p;
  }
  return cur;
}
function dockChildrenOf(id) {
  return aiShips.map((s, i) => ({ s, i })).filter(({ s }) => s.dockedTo?.targetId === id);
}
/** 所有对接后代（扁平、带层级深度，供星图下拉） */
function dockDescendants(id) {
  const out = [];
  const seen = new Set([id]);
  const walk = (pid, depth) => {
    for (const { s, i } of dockChildrenOf(pid)) {
      if (seen.has(s.id)) continue;
      seen.add(s.id);
      out.push({ s, i, depth });
      walk(s.id, depth + 1);
    }
  };
  walk(id, 0);
  return out;
}

function refreshSmFocusUi() {
  const box = document.getElementById('starmap-focus');
  if (!box) return;
  const badge=document.getElementById('sm-faction-badge');
  if (!smFocus) {
    box.classList.add('hidden');
    if (badge) badge.hidden=true;
    return;
  }
  box.classList.remove('hidden');

  const p = PROFILES[smFocus];
  const nameEl = document.getElementById('sm-focus-name');
  if (nameEl) nameEl.textContent = p?.name ?? smFocus;

  const list = shipsAround(smFocus);
  const roots = list.filter(({ s }) => !dockParentOf(s));   // 对接子舰折叠在母舰名下
  const countEl = document.getElementById('sm-ships-count');
  if (countEl) countEl.textContent = String(roots.length);

  const sel = aiShips[smShipSel];
  const inFocus = !!(sel && shipsAround(smFocus).some((x) => x.s === sel));
  if (badge) {
    const faction=factionBadge(inFocus ? sel.def : null);
    badge.hidden=!inFocus;
    if (badge.dataset.faction!==faction.key) badge.dataset.faction=faction.key;
    const label=document.getElementById('sm-faction-label');
    if (label) setText(label,faction.label);
  }
  const ic = document.getElementById('sm-focus-intercept');
  if (ic) ic.disabled = !inFocus;
  const wic = document.getElementById('sm-focus-warp-intercept');
  if (wic) wic.disabled = !inFocus;
  const fedHint = document.getElementById('sm-federation-hint');
  if (fedHint) fedHint.hidden = !(exploration && !lanPeers && inFocus && isFederationSpacedock(sel));

  const makeRow = (s, i, { child = false, depth = 0, caret = '' } = {}) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.i = String(i);
    b.className = 'sm-ship-row' + (child ? ' sm-ship-child' : '') + (i === smShipSel ? ' on' : '');
    if (child) b.style.paddingLeft = `${8 + depth * 12}px`;
    const nm = document.createElement('b');
    nm.textContent = caret + s.short;
    nm.style.color = shipRoleColor(s);
    const ds = document.createElement('span');
    const d = Math.hypot(s.pos[0] - env.p[0], s.pos[1] - env.p[1], s.pos[2] - env.p[2]);
    ds.textContent = fmtDist(d);
    b.append(nm, ds);
    return b;
  };

  const wrap = document.getElementById('sm-ships');
  if (wrap) {
    const sig = `${smFocus}|${smShipSel}|${smDockExpanded}|${list.map(({ i }) => i).join(',')}`;
    if (wrap.dataset.sig !== sig) {
      // 成员或选中变化才重建（避免定时刷新把正在点击的按钮换掉）
      wrap.dataset.sig = sig;
      wrap.innerHTML = '';
      if (!roots.length) {
        const d = document.createElement('div');
        d.className = 'sm-empty';
        d.textContent = '该星球轨道上暂无舰船';
        wrap.appendChild(d);
      }
      for (const { s, i } of roots) {
        const kids = dockDescendants(s.id);
        const expanded = kids.length > 0 && smDockExpanded === s.id;
        const b = makeRow(s, i, { caret: kids.length ? (expanded ? '▾ ' : '▸ ') : '' });
        b.addEventListener('click', () => {
          smDockExpanded = kids.length
            ? (smDockExpanded === s.id ? null : s.id)
            : null;
          if (!smDockExpanded) {
            const cur = aiShips[smShipSel];
            if (cur && dockRootOf(cur) === s) smShipSel = i;
          }
          smShipSel = i;
          refreshSmFocusUi();
          drawStarMap();
        });
        wrap.appendChild(b);
        if (expanded) {
          for (const { s: ch, i: ci, depth } of kids) {
            const cb = makeRow(ch, ci, { child: true, depth });
            cb.addEventListener('click', () => {
              smShipSel = ci;
              refreshSmFocusUi();
              drawStarMap();
            });
            wrap.appendChild(cb);
          }
        }
      }
    } else {
      for (const { s, i } of list) {
        const ds = wrap.querySelector(`[data-i="${i}"] span`);
        if (ds) {
          const d = Math.hypot(s.pos[0] - env.p[0], s.pos[1] - env.p[1], s.pos[2] - env.p[2]);
          ds.textContent = fmtDist(d);
        }
      }
    }
  }
}

function resetSystemView() {
  smFocus = null;
  smShipSel = -1;
  smDockExpanded = null;
  smView.cx = 0;
  smView.cz = 0;
  smView.zoom = 1;
  refreshSmFocusUi();
  drawStarMap();
}
document.getElementById('sm-focus-back').addEventListener('click', resetSystemView);
document.getElementById('sm-focus-warp').addEventListener('click', () => {
  if (!smFocus) return;
  selectTarget(smFocus);
  flashBanner(`曲速导航 · ${PROFILES[smFocus]?.name ?? smFocus}`);
});
document.getElementById('sm-focus-intercept').addEventListener('click', () => {
  const s = aiShips[smShipSel];
  if (!s) return;
  autopilot.startIntercept(s);
  flashBanner(`拦截航线 · ${s.name}`);
  smPanel.classList.add('hidden');
  refreshSmFocusUi();
});
document.getElementById('sm-focus-warp-intercept').addEventListener('click', () => {
  const s = aiShips[smShipSel];
  if (!s) return;
  if (startWarpIntercept(s)) smPanel.classList.add('hidden');
  refreshSmFocusUi();
});
document.getElementById('sm-ships-toggle').addEventListener('click', () => {
  const wrap = document.getElementById('sm-ships');
  wrap.classList.toggle('hidden');
  document.getElementById('sm-ships-toggle').classList.toggle('open', !wrap.classList.contains('hidden'));
});

// 测试钩子（星图聚焦 / 截图自检）
window.__starmap = {
  focusPlanet, focusShip, selectTarget, resetSystemView, drawStarMap,
  hits: () => smHits,
  state: () => ({ focus: smFocus, sel: smShipSel, expanded: smDockExpanded }),
  plannedRoute:()=>nav.course?.key===nav.target&&nav.course?.result?{...nav.course.result,index:nav.course.index}:null,
};

// ---------------- 输入
const keys = {
  pitchDown: false, pitchUp: false,
  rollLeft: false, rollRight: false,
  yawLeft: false, yawRight: false,
  // RCS 平移：↑↓ 上下 / ←→ 左右 / [ ] 前后
  rcsUp: false, rcsDown: false, rcsLeft: false, rcsRight: false,
  rcsFwd: false, rcsBack: false,
};

let timeAccel = 1;
// 时间倍率阶梯：= 加速，- 减速（菜单里也可直接输入任意值）
const TIME_SCALES = [0.1, 1, 10, 100, 300, 600, 1000, 10000, 100000];
function fmtTimeScale(v) {
  return (v < 1 ? v.toFixed(1) : v.toLocaleString('en-US')) + '×';
}
function setTimeScale(v) {
  timeAccel = env.orbitingBodies ? 1 : docking.limitTimeScale(Math.max(0.1, Math.min(100000, Number(v) || 1)));
  setText(el.time,fmtTimeScale(timeAccel));
  const reset=document.getElementById('time-reset');
  if(reset)reset.hidden=timeAccel===1;
  opsMenu?.render();
}
document.getElementById('time-reset').addEventListener('click',()=>setTimeScale(1));
function stepTimeScale(dir) {
  const next = dir > 0
    ? TIME_SCALES.find((v) => v > timeAccel + 1e-9)
    : [...TIME_SCALES].reverse().find((v) => v < timeAccel - 1e-9);
  if (next != null) setTimeScale(next);
}
el.time.textContent = fmtTimeScale(timeAccel);

const rig = new OrbitCameraRig(CONFIG.camera);

// ---------------- 数字键多级菜单（长期规范见 docs/ui-design.md）
let opsSoundOn = true;
function playOpsKey() {
  if (opsSoundOn) shipAudio.play('opsButton');
}
opsMenu = new OpsMenu({
  root: document.getElementById('ops-menu'),
  actions: {
    stop: () => { setRcsGear(0); setImpulseLevel(0); },
    mode: (m) => setImpulseMode(m),
    gear: (n) => setImpulseLevel(n),
    warpFactor: (v) => setWarpFactor(v),
    warpToggle: () => toggleWarp(),
    phaser: () => combat?.firePhaser(),
    pulse: () => combat?.firePulse(),
    torpedo: () => { combat?.onTorpedoDown(); combat?.onTorpedoUp(); },
    clearLock: () => combat?.clearLock(true),
    orbitStart: () => startOrbitAtKm(orbitSetKm),
    orbitAlt: (km) => {
      const o = CONFIG.orbit;
      orbitSetKm = Math.round(Math.max(o.minAlt_km, Math.min(o.maxAlt_km, Number(km) || o.defaultAlt_km)));
      opsMenu.render();
    },
    orbitStop: () => { autopilot.stopOrbit(); opsMenu.render(); },
    intercept: () => {
      const t = combat?.lock;
      if (!t) flashBanner('未锁定目标 · 鼠标悬停飞船后点击锁定');
      else autopilot.startIntercept(t);
      opsMenu.render();
    },
    warpIntercept: () => {
      startWarpIntercept(combat?.lock);
      opsMenu.render();
    },
    matchVel: () => { toggleVelSync(); },
    dockSelect: (id) => { docking.selectTarget(id); opsMenu.render(); },
    dockPickMyPort: (index) => { docking.pickMyPort(index); opsMenu.render(); },
    dockStart: (port) => {
      const ok = docking.start(docking.menuTargetId, port);
      opsMenu.stack = ['main', 'dock'];
      opsMenu.render();
      return ok;
    },
    dockCancel: () => { docking.cancelApproach(); opsMenu.render(); },
    undock: () => {
      const t = docking.docked ? aiShips.find((s) => s.id === docking.docked.targetId) : null;
      const ok = docking.undock();
      if (ok && t && !docking.guide) engageVelHold(t, '已解除对接 · 随动保持');
      opsMenu.render();
      return ok;
    },
    undockChild: (id) => { docking.undockChild(id); opsMenu.render(); },
    switchTo: (id) => { switchPlayerTo(id); },
    time: (v) => setTimeScale(v),
    camReset: () => rig.reset(),
    cameraMode: () => toggleCameraMode(),
    colliders: () => { if (colliderGroup) colliderGroup.visible = !colliderGroup.visible; },
    noseAxis: () => { if (axisLine) axisLine.visible = !axisLine.visible; },
    sound: () => { opsSoundOn = !opsSoundOn; },
  },
  state: () => {
    const t = combat?.lock;
    // shipRoot 是相机相对坐标，与目标同一坐标系，距离等价于世界距离
    const d = t?.group ? shipRoot.position.distanceTo(t.group.position) : 0;
    return {
      impulseMode: env.impulseMode,
      impulseLevel: env.impulseLevel,
      impulseActive: env.impulseActive,
      braking: env.impulseBraking,
      rcsGear,
      pulseState: combat?.pulseState ?? 'idle',
      pulseEnergy: combat ? Math.round(combat.pulseEnergy) : 0,
      pulseCd: combat ? Math.max(0, combat.pulseCd) : 0,
      hasPhaser: combat?.hasPhaser ?? false,
      hasTorpedo: combat?.hasTorpedo ?? false,
      hasPulse: combat?.hasPulse ?? false,
      warpActive: env.warpActive,
      warpPending,
      warpFactor: env.warpFactor,
      timeAccel,
      lock: t ?? null,
      lockName: t?.name,
      lockDist: d,
      orbitHold: !!env.orbitHold,
      orbitAltKm: env.orbitHold
        ? (env.orbitHold.R - (env.orbitHold.bodyR ?? R_PLANET)) / 1000 : 0,
      orbitSetKm,
      orbitBody: (() => {
        const nb = env.nearestBody();
        return String(nb.body?.profile?.name ?? nb.body?.key ?? '星球').split(' ')[0];
      })(),
      autoText: velSync ? `速度同步 · ${velSync.name}` : autopilot.statusText,
      velSync: velSync ? { id: velSync.id, name: velSync.name } : null,
      cameraMode,
      dock: docking.menuState(),
      switchOptions: docking.switchOptions(playerDef?.id),
      soundOn: opsSoundOn,
      shortcut: (id) => keyLabel(preferences.bindings[id]),
      colliders: !!colliderGroup?.visible,
      noseAxis: !!axisLine?.visible,
    };
  },
});

window.__opsMenu = opsMenu;
const NO_INPUT = location.search.includes('noinput');
let paused = false;
function clearHeldControls() {
  for (const id of Object.keys(keys)) keys[id] = false;
  env.rcsInput = [0, 0, 0];
  combat?.onTorpedoUp();
  dragging = false;
  pressAt = null;
}
const tutorial = new FirstOfficerTutorial({
  panel: document.getElementById('first-officer-briefing'),
  preferences,
  storage: preferenceStorage,
  openMap: () => {
    if (smPanel.classList.contains('hidden')) document.getElementById('starmap-btn').click();
  },
});
const displayPrefs=bindDisplayPreferences({
  root:document.documentElement,scale:document.querySelector('[data-ui-scale]'),
  toggle:document.querySelector('[data-fullscreen-toggle]'),api:window.shipAPI,storage:window.localStorage,
});
document.querySelector('#pause-menu [data-reset]').addEventListener('click',()=>displayPrefs.reset());
const pauseMenu = new PauseMenu({
  dialog: document.getElementById('pause-menu'),
  canPause: () => planetReady && !NO_INPUT,
  preferences,
  onPause: (value) => {
    paused = value;
    clearHeldControls();
    acc = 0;
    last = performance.now();
    shipAudio.setPaused(value);
    if (!value) tutorial.refresh();
  },
  onVolume: (volumes) => shipAudio.setVolumes(volumes),
  onTutorial: () => { if (!lanPeers) tutorial.reopen(); },
  onTitle: async () => {
    if (explorationBusy) throw new Error('正在保存探索记录，请稍后重试。');
    const result = await window.shipAPI?.leaveFlight?.();
    if (window.shipAPI && !result?.ok) throw new Error('正在写入或连接，请稍后重试。');
    const url = new URL(location.href);
    for (const key of ['ship', 'noinput', 'starmap', 'perf', 'combattest']) url.searchParams.delete(key);
    url.hash = '';
    location.replace(url.href);
  },
});
window.addEventListener('keydown', (e) => {
  if(e.key==='F10'&&!NO_INPUT){e.preventDefault();setTimeScale(1);return;}
  if (NO_INPUT || globalThis.document?.getElementById('black-hole-optical-dialog')?.open) return;
  if (blackHoleFilmStart!==null) {
    if(e.key==='Escape'){e.preventDefault();stopBlackHoleFilm();}
    return;
  }
  if (pauseMenu.handleKey(e) || paused || e.repeat) return;
  // 输入框内不拦截按键（星图搜索）
  const tag = e.target?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable ||
      (tag==='BUTTON'&&(e.key===' '||e.key==='Enter'))) return;
  const rawKey = eventKey(e);
  if (rawKey == null) return;
  if (rawKey === 'escape') {
    if(freeMissionBoard.isOpen()){freeMissionBoard.close();e.preventDefault();return;}
    if (opsMenu.handleKey(rawKey)) return;
    if (!smPanel.classList.contains('hidden')) {
      smPanel.classList.add('hidden');
      e.preventDefault();
      return;
    }
    if (pauseMenu.open()) e.preventDefault();
    return;
  }
  if (!planetReady) return;
  shipAudio.resume();                 // 浏览器自动播放策略：首次按键后才允许出声
  // 按键音效只在数字键上播放（其余快捷键不出声）
  if (/^[0-9]$/.test(rawKey)) playOpsKey();
  // Fixed operation-menu shortcuts have priority over customizable flight actions.
  if (opsMenu.handleKey(rawKey)) return;
  const action = preferences.actionFor(rawKey);
  if (!action) return;
  const k = DEFAULT_BINDINGS[action];
  // 手动姿态/推力输入 = 取消拦截自动驾驶（交给玩家）；高速模式下 O/L 是档位键
  const rcsKey = k === 'arrowup' || k === 'arrowdown' || k === 'arrowleft' || k === 'arrowright'
    || k === '[' || k === ']';
  const thrustManual = rcsKey || ((k === 'o' || k === 'l') && env.impulseMode !== 'high');
  const manualKey = 'wsadkp'.includes(k) || thrustManual;
  if (manualKey) {
    // 自动对接中按飞行键 = 中止对接；已停靠时锁住飞行键
    if (docking.isApproaching) {
      docking.cancelApproach();
      opsMenu.render();
      // In the hangar the same input only requests an exit. Do not latch an
      // impulse gear or held steering key that could take effect on release.
      if (docking.guide) {
        e.preventDefault();
        return;
      }
    } else if (docking.isDocked) {
      flashBanner('已停靠 · 菜单 5 → 1 解除对接');
      return;
    }
  }
  if (manualKey && (autopilot.mode.startsWith('intercept') || autopilot.mode === 'warp-intercept')) {
    autopilot.cancel();
    refreshSmFocusUi();
  }
  // 手动推力 = 脱离自动驾驶轨道转移 / 圆轨道保持
  if (thrustManual && autopilot.mode === 'orbit-transfer') {
    autopilot.abort();
    opsMenu.render();
  }
  if (thrustManual && env.orbitHold) {
    env.stopOrbitHold();
    opsMenu.render();
  }
  if (k === 'z') {
    // 曲速拦截/伴飞中按 Z = 脱离，而不是再次启动曲速
    if (autopilot.mode === 'warp-intercept') {
      autopilot.cancel();
      autopilot.stopOrbit();
      flashBanner('已脱离曲速拦截');
      refreshSmFocusUi();
      return;
    }
    if (autopilot.active) {
      autopilot.cancel();
      autopilot.stopOrbit();
      refreshSmFocusUi();
    }
    toggleWarp();
  }
  else if (k === 'b') setImpulseMode(env.impulseMode === 'high' ? 'normal' : 'high');
  else if (k === 'e') {
    e.preventDefault();
    combat?.onTorpedoDown();
  }
  else if (k === 'v') setImpulseLevel(env.impulseActive || env.impulseBraking ? 0 : (env.impulseLevel > 0 ? env.impulseLevel : 1));
  else if (k === ' ') {
    e.preventDefault();
    combat?.firePhaser();
  }
  else if (k === 'm') toggleVelSync();
  else if (k === '`' || k === '·') {
    combat?.clearLock(true);
  }
  else if (k === 'o') {
    if (env.impulseMode === 'high') stepImpulse(+1);
    else setRcsGear(rcsGear + 1);
  }
  else if (k === 'l') {
    if (env.impulseMode === 'high') stepImpulse(-1);
    else setRcsGear(rcsGear - 1);
  }
  else if (k === 'w') keys.pitchDown = true;
  else if (k === 's') keys.pitchUp = true;
  else if (k === 'a') keys.rollLeft = true;
  else if (k === 'd') keys.rollRight = true;
  else if (k === 'k') keys.yawLeft = true;
  else if (k === 'p') keys.yawRight = true;
  else if (k === 'q') combat?.firePulse();
  else if (k === 'arrowup') { e.preventDefault(); keys.rcsUp = true; }
  else if (k === 'arrowdown') { e.preventDefault(); keys.rcsDown = true; }
  else if (k === 'arrowleft') { e.preventDefault(); keys.rcsLeft = true; }
  else if (k === 'arrowright') { e.preventDefault(); keys.rcsRight = true; }
  else if (k === '[') { e.preventDefault(); keys.rcsFwd = true; }
  else if (k === ']') { e.preventDefault(); keys.rcsBack = true; }
  else if (k === '/') rig.reset();
  else if (k === 'n') {
    const on = combat?.toggleTargeting();
    flashBanner(`锁定标识 · ${on ? '开' : '关'}`);
  }
  else if (k === 'g' && axisLine) axisLine.visible = !axisLine.visible;
  else if (k === 'c') {
    // 曲速中按 C 直接停止（非曲速时保留碰撞代理显示开关）
    if (env.warpActive || warpPending) toggleWarp();
    else if (colliderGroup) colliderGroup.visible = !colliderGroup.visible;
  }
  else if (k === '=' || k === '+') stepTimeScale(+1);
  else if (k === '-' || k === '_') stepTimeScale(-1);
});

window.addEventListener('keyup', (e) => {
  const action = preferences.actionFor(eventKey(e, true));
  if (action === 'torpedo') combat?.onTorpedoUp();
  else if (Object.hasOwn(keys, action)) keys[action] = false;
});
window.addEventListener('blur', clearHeldControls);

// 左键拖动 = 环绕相机（不影响飞船）；滚轮 = 调距
// 星图 / HUD 面板上的鼠标操作不传给 3D 相机（拖动星图时飞船视角保持不动）
const isUiEvent = (e) => !!(e.target && e.target.closest && e.target.closest('#exp-panel, #starmap, #ops-menu, #ops-col, #start-screen, #pause-menu, #first-officer-briefing'));
let dragging = false;
let pressAt = null;
let sawPressed = false;
let lastMouse = { x: 0, y: 0 };
window.addEventListener('mousedown', (e) => {
  if (paused || NO_INPUT || blackHoleFilmStart!==null || e.button !== 0 || isUiEvent(e)) return;
  shipAudio.resume();
  dragging = true;
  pressAt = { x: e.clientX, y: e.clientY };
  sawPressed = (e.buttons & 1) === 1;
  lastMouse = { x: e.clientX, y: e.clientY };
});
window.addEventListener('mouseup', (e) => {
  if (e.button !== 0) return;
  // 只有"按下后没怎么移动"的干净点击才算锁定；拖动永远是拖动
  if (!paused && dragging && pressAt && Math.hypot(e.clientX - pressAt.x, e.clientY - pressAt.y) < 5) {
    combat?.handleClick(e.clientX, e.clientY);
  }
  dragging = false;
  pressAt = null;
});
window.addEventListener('mouseleave', () => { dragging = false; pressAt = null; });
window.addEventListener('blur', () => { dragging = false; pressAt = null; });
window.addEventListener('mousemove', (e) => {
  if (paused || NO_INPUT || blackHoleFilmStart!==null) return;
  combat?.onPointerMove(e.clientX, e.clientY);
  if (!dragging) return;
  // 在窗口外松开左键时收不到 mouseup：靠 buttons 判断，避免"没按键也在转视角"
  if (e.buttons & 1) sawPressed = true;
  else if (sawPressed) { dragging = false; pressAt = null; return; }
  const dx = e.clientX - lastMouse.x;
  const dy = e.clientY - lastMouse.y;
  lastMouse = { x: e.clientX, y: e.clientY };
  rig.drag(dx, dy);
});
window.addEventListener('wheel', (e) => {
  if (isUiEvent(e)) return;        // 星图/面板内滚动不缩放飞船镜头
  e.preventDefault();
  if (paused || NO_INPUT || blackHoleFilmStart!==null) return;
  rig.zoom(e.deltaY);
}, { passive: false });

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  if (renderer) renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------------- 相机：第三人称追尾（正后方 800 m，朝向与船头一致）
const camWorld = new Vector3();
const lookMat = new Matrix4();
const camForward = new Vector3();
const camRight = new Vector3();
const camUp = new Vector3();
const camUpW = new Vector3();
const shakeQ = new Quaternion();
const shakeAxis = new Vector3();
const camFollowQ = new Quaternion();    // 延迟跟随模式下的相机姿态
let camFollowInit = false;
let camFovDeg = CONFIG.camera.fovDeg;
let camGroundT = 1;                 // 贴地时相机沿视线段的可用比例（平滑，避免来回闪）
const _camShipPos = new Vector3();
const _camTmp = new Vector3();

const _cameraShipInverse = new Quaternion();
const _cameraHullDir = new Vector3();

function placeCamera(dt = 0) {
  const shipPos = _camShipPos.set(env.p[0], env.p[1], env.p[2]);
  // 刚性追尾：相机位置/朝向由飞船四元数直接驱动，滚转、俯仰、翻转都会连续跟随。
  // 延迟跟随：相机姿态用四元数 slerp 慢慢追飞船，转弯时能看到飞船在画面里先转过去。
  const shipQ = controller.quaternion;
  if (!camFollowInit) { camFollowQ.copy(shipQ); camFollowInit = true; }
  if (cameraMode === 'lag' && dt > 0) {
    const tau = Math.max(0.05, CONFIG.camera.followLagTau_s ?? 0.5);
    camFollowQ.slerp(shipQ, 1 - Math.exp(-dt / tau));
  } else {
    camFollowQ.copy(shipQ);
  }
  const camQ = camFollowQ;
  // 贴地保护用最近天体（不写死地球，否则在别的星球会钻地）
  const nb = env.nearestBody();
  const bc = nb.body.center;

  const build = () => {
    if (docking.guide || docking.isDockedInHangar) {
      // Keep the view inside the same surveyed tube; free orbit can put the
      // camera through a hangar wall even when the actual shuttle is clear.
      camWorld.copy(shipPos).addScaledVector(controller.forward, -24);
      camUpW.copy(controller.up);
      return;
    }
    const local = rig.getLocalFrame();
    _camTmp.copy(local.dir).applyQuaternion(camQ);
    let distance = rig.distance;
    const hullMargin = Math.max(1, camera.near * 2);
    if (distance < env.colliderRadius + hullMargin) {
      _cameraShipInverse.copy(shipQ).invert();
      _cameraHullDir.copy(_camTmp).applyQuaternion(_cameraShipInverse);
      distance = cameraHullDistance(_cameraHullDir.toArray(), env.colliders, distance, hullMargin);
    }
    camWorld.copy(shipPos).addScaledVector(_camTmp, distance);
    camUpW.copy(local.up).applyQuaternion(camQ).normalize();
  };
  build();

  // 贴地保护按“相机所在方向”的实际地形高度算（写死船下地形会让相机钻山）
  const MARGIN = 5;
  // 出发点、终点都在地面之上也可能穿过地平线或山脊；
  // 使用和曲速飞行相同的表面扫掠，而不是只在终点进地时才检查。
  const segX = camWorld.x - shipPos.x;
  const segY = camWorld.y - shipPos.y;
  const segZ = camWorld.z - shipPos.z;
  const hit = sweepSurface(env.p, [camWorld.x, camWorld.y, camWorld.z], [nb.body], MARGIN);
  const tTarget = hit ? Math.max(Math.min(1, 0.01 / Math.hypot(segX, segY, segZ)), hit.t) : 1;
  // 收紧立即生效（几何连续，不会跳）；放松缓慢过渡（离开地面时不弹）
  if (tTarget < camGroundT) camGroundT = tTarget;
  else if (dt > 0) camGroundT += (tTarget - camGroundT) * Math.min(1, dt * 2.2);
  else camGroundT = tTarget;
  if (tTarget >= 1 && camGroundT > 0.999) camGroundT = 1;
  if (camGroundT !== 1) {
    camWorld.set(shipPos.x + segX * camGroundT, shipPos.y + segY * camGroundT, shipPos.z + segZ * camGroundT);
  }
  // 兜底：船贴地时视线段本身可能略低于地表，沿径向最小抬起（连续，不会闪）
  {
    const crx = camWorld.x - bc[0], cry = camWorld.y - bc[1], crz = camWorld.z - bc[2];
    const crl = Math.hypot(crx, cry, crz);
    if (crl < nb.body.R + maxTerrainHeight(nb.body.profile) + MARGIN) {
      const [nx, ny, nz] = crl > 0 ? [crx / crl, cry / crl, crz / crl] : env.up;
      const need = nb.body.R + terrainHeight(nx, ny, nz, nb.body.profile, nb.body.R) + MARGIN;
      if (crl < need) camWorld.set(bc[0] + nx * need, bc[1] + ny * need, bc[2] + nz * need);
    }
  }
  // 相机相对渲染：相机在原点
  camera.position.set(0, 0, 0);
  lookMat.lookAt(camWorld, shipPos, camUpW);
  camera.quaternion.setFromRotationMatrix(lookMat);
  camera.updateMatrixWorld();
  camera.getWorldDirection(camForward);
  camRight.crossVectors(camForward, camUpW).normalize();
  camUp.crossVectors(camRight, camForward).normalize();

  // 速度感 FOV：随速率从 fovDeg 张到 fovMaxDeg（平滑插值，避免突变）
  // 曲速表现层接管 FOV 时保持同步，交接瞬间不会突然缩放（避免"弹一下"）
  // 高速脉冲不参与速度 FOV：启动/结束时不产生镜头前后伸缩
  const spd = Math.abs(env.speed);
  if (warpFx.active) {
    camFovDeg = camera.fov;
  } else {
    const highDrive = env.impulseMode === 'high' || env.impulseActive || env.impulseBraking;
    const fovTarget = highDrive
      ? CONFIG.camera.fovDeg
      : CONFIG.camera.fovDeg
        + (CONFIG.camera.fovMaxDeg - CONFIG.camera.fovDeg)
        * Math.min(1, spd / (CONFIG.camera.fovSpeedRef_mps || CONFIG.throttle.Vmax_mps));
    const k = dt > 0 ? Math.min(1, dt * 3.2) : 1;
    camFovDeg += (fovTarget - camFovDeg) * k;
    if (Math.abs(camera.fov - camFovDeg) > 1e-3) {
      camera.fov = camFovDeg;
      camera.updateProjectionMatrix();
    }
  }

  // 镜头微抖：推力加速度 + 高速时的极轻微抖动（真实感，幅度 <0.4°）
  const ampDeg = CONFIG.camera.shakeAmplitude_deg
    * Math.min(1, Math.abs(env.thrustAccel) / (CONFIG.throttle.maxAccel_mps2 || 1))
    + CONFIG.camera.shakeAmplitude_deg * CONFIG.camera.shakeSpeedGain * spd;
  if (ampDeg > 1e-4) {
    const t = performance.now() * 0.001;
    const a = ampDeg * Math.PI / 180;
    shakeAxis.set(Math.sin(t * 37.1), Math.cos(t * 29.3), 0).normalize();
    shakeQ.setFromAxisAngle(shakeAxis, a * Math.sin(t * 53.7));
    camera.quaternion.multiply(shakeQ);
    camera.updateMatrixWorld();
  }
}

/** 视角模式：rigid = 旧/默认刚性跟随；lag = 相机姿态延迟跟随 */
function setCameraMode(mode) {
  cameraMode = mode === 'lag' ? 'lag' : 'rigid';
  try { localStorage.setItem('cameraMode', cameraMode); } catch { /* 忽略存储失败 */ }
  camFollowQ.copy(controller.quaternion);
  camFollowInit = true;
  flashBanner(cameraMode === 'lag' ? '视角模式 · 柔性跟随' : '视角模式 · 刚性跟随');
  opsMenu?.render();
}
function toggleCameraMode() {
  setCameraMode(cameraMode === 'lag' ? 'rigid' : 'lag');
}

// ---------------- HUD
let hudTick = 0;
function fmtAlt(alt) {
  const a = alt;
  if (Math.abs(a) >= 1000) return `${(a / 1000).toFixed(a >= 1000e3 ? 0 : 1)} km`;
  return `${a.toFixed(1)} m`;
}
function fmtSpeed(v) {
  const a = Math.abs(v);
  if (a >= 1e6) return `${(a / 1000).toLocaleString('en-US', { maximumFractionDigits: 0 })} km/s`;
  if (a >= 1000) return `${(a / 1000).toFixed(2)} km/s`;
  return `${a.toFixed(0)} m/s`;
}
// 文本没变就不写 DOM，避免每帧触发样式/布局计算
function setText(node, text) {
  if (node._t === text) return;
  node._t = text;
  node.textContent = text;
}
let exploration = null, explorationBusy = false, renderFederationService = null;
const solBodies=env.bodies, solPrimary=env.primary, solFleet=[];
let neighborVisuals=null,terrainIntent=null,terrainDetail=null,orbitalWeatherLayer=null,galaxySceneSystem=null,sevenSceneClock=null,blackHoleClock=null,blackHoleExterior=null;
const activeSurveySystem=()=>[exploration?.neighbor,exploration?.frontier,galaxySceneSystem ?? exploration?.roamingLocal ?? exploration?.orbitPreviewLocal ?? exploration?.sevenLocal ?? exploration?.galaxyLocal]
  .find(sys=>sys && sys.id===exploration.region) ?? null;
const orbitPreviewButtons={lagrange:'exp-lagrange-route',relativity:'exp-relativity-route',kerr:'exp-kerr-route',compact:'exp-compact-route',chaos:'exp-chaos-route'};
const blackHoleModelLabel=profile=>profile.spin>0?'旋转黑洞 · Kerr':'非旋转黑洞';
const otherRegion=()=>!!activeSurveySystem();
const sevenEphemerisExpired=()=>!!sevenSceneClock && sevenSceneClock.elapsed(env.time)>=sevenSceneClock.duration_s;
let escortRun=null, escortMark=null, buoyMapFocus=false;
let patrolTarget=null, ruinTarget=null, mediationSelection=0, patrolNotice='', patrolCache=null;
const NO_PATROL_MARKS={all:[],ruins:[],relay:null,guidance:null,corridor:null,shadow:null,mediation:[],parents:new Map()};
function patrolSites() {
  if (!exploration?.universe) return [];
  const {universe,region}=exploration;
  if (patrolCache?.universe!==universe || patrolCache.region!==region) {
    patrolCache={universe,region,sites:encounterSites(universe,region)};
  }
  return patrolCache.sites;
}
function patrolMarks() {
  const sites=patrolSites();
  if (!patrolCache || !exploration?.universe) return NO_PATROL_MARKS;
  const cache=patrolCache, receipts=exploration.encounters;
  if (cache.receipts!==receipts) {
    const ruinSite=sites.find(p=>p.kind==='ruins'), distressSite=sites.find(p=>p.kind==='distress');
    const facility=sites.find(p=>p.kind==='facility'), mirror=sites.find(p=>p.kind==='mirror');
    const weak=sites.find(p=>p.kind==='shadow'), cargo=sites.find(p=>p.kind==='escort');
    const conflict=sites.find(p=>p.kind==='mediation');
    const receipt=parent=>receipts.find(r=>r.id===parent?.id);
    const relay=distressRelay(cache.universe,cache.region,receipt(distressSite));
    const ruins=ruinsObservations(cache.universe,cache.region,receipt(ruinSite));
    const guidance=facilityGuidance(cache.universe,cache.region,receipt(facility));
    const corridor=mirrorCorridor(cache.universe,cache.region,receipt(mirror));
    const shadow=shadowSurvey(cache.universe,cache.region,receipt(weak));
    const parents=new Map(ruins.map(view=>[view.id,ruinSite]));
    if (relay) parents.set(relay.id,distressSite);
    if (guidance) parents.set(guidance.id,facility);
    if (shadow) parents.set(shadow.night.id,weak);
    const agreement=receipt(conflict);
    const mediation=!agreement ? [] : agreement.outcome
      ? diplomacyRoutes(conflict,cache.universe.seed,agreement) : diplomacyContacts(conflict);
    for (const point of mediation) parents.set(point.id,conflict);
    const heading=receipt(cargo) && !receipt(cargo).outcome ? escortHeading(cargo) : null;
    if (heading) parents.set(heading.id,cargo);
    if (corridor) {
      parents.set(corridor.entry.id,mirror);
      parents.set(corridor.exit.id,mirror);
    }
    cache.receipts=receipts;
    cache.marks={all:[...sites,...(relay ? [relay] : []),...(guidance ? [guidance] : []),...(corridor ? [corridor.entry,corridor.exit] : []),...(shadow ? [shadow.night] : []),...(heading ? [heading] : []),...ruins,...mediation],ruins,relay,guidance,corridor,shadow,mediation,parents};
  }
  return cache.marks;
}
function patrolMapSites() {
  const marks=patrolMarks().all;
  // Unidentified marks keep the original approach. Refinement begins only after discovery.
  if (!marks.some(site=>(['voyager','mirror','rescue','escort','buoy'].includes(site.kind)) && patrolReceipt(site))) return marks;
  return marks.map(site=>{
    if (site.kind==='buoy' && patrolReceipt(site)?.outcome==='deployed') {
      return buoySignal(site,activeSurveySystem()?.planet,patrolReceipt(site).buoy,Date.now()) ?? site;
    }
    if (site.kind==='voyager' && patrolReceipt(site)) return voyagerSignal(site,Date.now());
    if (site.kind==='escort' && patrolReceipt(site)) {
      const outcome=patrolReceipt(site).outcome;
      const mark=escortSignal(site,outcome==='arrived' ? ESCORT.length : escortDistance(site));
      return outcome==='arrived' ? {...mark,name:'货舰 · 已完成安全交接'} : mark;
    }
    if (site.kind==='mirror' && patrolReceipt(site)) return {...site,name:'伪航标 · 不可信'};
    if (site.kind==='rescue' && patrolReceipt(site)) {
      const signal=rescueSignal(site,Date.now());
      return patrolReceipt(site).rescueAboard ? {...signal,name:'空救生舱 · 乘员已接回'} : signal;
    }
    return site;
  });
}
const patrolRelay=site=>site?.kind==='distress' ? patrolMarks().relay : null;
const patrolGuidance=site=>site?.kind==='facility' ? patrolMarks().guidance : null;
const patrolCorridor=site=>site?.kind==='mirror' ? patrolMarks().corridor : null;
const patrolShadow=site=>site?.kind==='shadow' ? patrolMarks().shadow : null;
const patrolReceipt=site=>exploration?.encounters.find(r=>r.id===site?.id);
const availableRuinViews=receipt=>receipt?.kind==='ruins' && !receipt.outcome
  ? patrolMarks().ruins.filter(view=>!((receipt.surveyMask ?? 0)&view.bit)) : [];
const activeRuinView=views=>views.find(view=>view.id===ruinTarget) ?? views[0];
const activePatrol=()=>{const sites=patrolSites();
  return sites.find(p=>p.id===patrolTarget) ?? sites[0] ?? null;};

function applyExplorationRegion() {
  const sys=activeSurveySystem(), away=!!sys;
  smSearch.disabled=away; smResults.replaceChildren();
  if (away && env.bodies===solBodies) {
    const planetsHere=sys.planets ?? [sys.planet];
    if (sys.derivedGalaxy) galaxySceneSystem=sys;
    const startTime=env.time, wall=Date.now()/1000;
    const track=sys.previewKind==='roaming' ? compileRoamingFlight(sys) : sys.sevenDemo ? compileSevenTrack(sys.sevenTrack) : sys.physicsDemo ? compileOrbitPreview(sys) : null;
    if(sys.optics)blackHoleClock=simTime=>Math.max(0,wall-sys.epoch_s)+simTime-startTime;
    if (track) sevenSceneClock={duration_s:track.duration_s,
      elapsed:simTime=>Math.max(0,wall-sys.epoch_s)+(simTime-startTime)};
    const modelBody=p=>{
      const profile={...p,atmo:{top_m:0},palette:ROCK_PALETTE,terrain:p.terrain ?? {continentAmp:0,mountainAmp:0,detailAmp:0}};
      const body={key:p.id,profile,center:p.orbitPos_m,R:p.radius_m,mu:p.gravity_surface*p.radius_m**2,
        fixedHazard:!!p.fixedHazard,markerOnly:!!p.markerOnly};
      if (track && p.trackKey) {
        body.orbitTime_s=simTime=>sys.epoch_s+sevenSceneClock.elapsed(simTime);
        body.motion=simTime=>{
          const elapsed=sevenSceneClock.elapsed(simTime);
          const state=track.sample(p.trackKey,Math.min(track.duration_s,elapsed));
          return elapsed>=track.duration_s ? {...state,velocity:[0,0,0]} : state;
        };
        const first=body.motion(startTime);
        p.orbitPos_m.splice(0,3,...first.position);
        body.orbitVelocity_m_s=profile.orbitVelocity_m_s=p.orbitVelocity_m_s=first.velocity;
      } else if(p.liveOrbit) {
        const orbit=compileGalaxySceneOrbit(p.liveOrbit);
        const epoch=Math.max(wall,p.liveOrbit.epoch_s);
        body.orbitTime_s=simTime=>epoch+(simTime-startTime);
        body.motion=simTime=>orbit(body.orbitTime_s(simTime));
        const first=body.motion(startTime);
        p.orbitPos_m.splice(0,3,...first.position);
        body.orbitVelocity_m_s=profile.orbitVelocity_m_s=p.orbitVelocity_m_s=first.velocity;
      }
      return body;
    };
    const models=planetsHere.map(modelBody);
    env.bodies=models.filter(b=>!b.markerOnly); env.primary=env.bodies[0];
    if (sys.derivedGalaxy && !sys.sevenDemo && !sys.physicsDemo) {
      env.bodies.push(modelBody({id:sys.id+'/star/0',name:'本地恒星',orbitPos_m:sys.star,
        radius_m:sys.starRadius_m,gravity_surface:14}));
    }
    env.orbitingBodies=models.filter(b=>b.motion);
    if(!env.orbitingBodies.length)env.orbitingBodies=null;
    solFleet.push(...aiShips.splice(0));
    for (const ship of solFleet) ship.group.visible=false;
    for (const ps of planets.values()) ps.root.visible=false;
    solarView.group.visible=false;
    const nodes=planetsHere.map(p=>{
      const radius=(p.visualRadius_m ?? p.radius_m)-(p.terrain ? p.terrain.continentAmp+p.terrain.detailAmp+100 : 0);
      const material=['luminous','black-hole','orbit-probe'].includes(p.kind) ? new MeshBasicMaterial({color:p.color})
        : new MeshStandardMaterial({color:p.color,roughness:1});
      const rockSpec=orbitalRockSpec(p,sys);
      const appearance=rockSpec ? createOrbitalRockAppearance(rockSpec,material) : null;
      const mesh=new Mesh(new SphereGeometry(radius,rockSpec?96:48,rockSpec?64:32),material);
      mesh.name=p.id;
      return {mesh,position:p.orbitPos_m,radius_m:p.radius_m,appearance};
    });
    if (!sys.sevenDemo && !sys.physicsDemo) {
      if (sys.star && env.primary) {
        // Local phases follow the visible star instead of Sol's arbitrary light direction.
        sun.position.set(...sys.star).sub(new Vector3(...env.primary.center)).normalize().multiplyScalar(1e5);
      }
      const star=new Mesh(new SphereGeometry(sys.starRadius_m ?? FRONTIER_STAR_RADIUS_m,24,16),new MeshBasicMaterial({color:0xffd398}));
      star.name=sys.id+'-star';
      nodes.push({mesh:star,position:sys.star});
    }
    scene.add(...nodes.map(n=>n.mesh)); neighborVisuals=nodes;
  } else if (!away && env.bodies!==solBodies) {
    env.bodies=solBodies; env.primary=solPrimary;
    galaxySceneSystem=null; sevenSceneClock=null; blackHoleClock=null; env.orbitingBodies=null;
    sun.position.copy(sunDir).multiplyScalar(1e5);
    for (const ship of solFleet) ship.group.visible=!ship.dead;
    aiShips.push(...solFleet.splice(0));
    for (const ps of planets.values()) ps.root.visible=ps.started;
    solarView.group.visible=true;
    if (neighborVisuals) for (const {mesh,appearance} of neighborVisuals) {
      scene.remove(mesh); appearance?.dispose(); mesh.geometry.dispose(); mesh.material.dispose();
    }
    neighborVisuals=null;
  }
}

function positionExplorationArrival() {
  env.p=exploration.checkpoint.slice(); env.v=[0,0,0]; env.autoVel=null;
  env.stopOrbitHold(); env.setWarp(false); env.setImpulse(false,0);
  releaseVelHold(); releaseVelSync(); setRcsGear(0,true);
  controller.position.set(...env.p);
}

async function performTransit(command) {
  explorationBusy=true; renderScience();
  const msg=document.getElementById('exp-feedback');
  try {
    const r=await window.shipAPI.explorationCommand(command,env.p.slice());
    if (!r?.ok) { msg.textContent=r?.error ?? '无法记录跃迁'; return; }
    exploration=r.state;
    clearEscortRun(); escortMark=null; buoyMapFocus=false; terrainIntent=null; terrainDetail?.stop(); orbitalWeatherLayer?.stop(true);
    patrolTarget=null; patrolNotice=''; mediationSelection=0; galaxySurveyNotice='';
    autopilot.cancel(); combat?.clearLock();
    nav.target=null; nav.state='idle'; nav.minDist=Infinity;
    applyExplorationRegion();
    positionExplorationArrival();
    smFocus=null; smShipSel=-1;
    if (otherRegion()) msg.textContent=`已跃迁至${activeSurveySystem().name}；本地星图已切换。`;
    else {
      msg.textContent='已返回太阳系。';
      smView.zoom=900;
      const p=gameToHelio(env.p); smView.cx=p[0]; smView.cz=p[2];
    }
    placeCamera(); buildStarMap(); updateStarStatus();
  } catch { msg.textContent='无法记录跃迁，请重试航线。'; }
  finally { explorationBusy=false; renderScience(); }
}

function scienceObjective() {
  const sys=exploration.neighbor;
  if (exploration.fieldwork?.uploaded) {
    const local=activeSurveySystem(), next=exploration.frontier;
    return {target:local?.returnGate.id ?? next.departure.id,command:'transit',automatic:true,
      course:local ? '设置太阳系返航航线' : '设置新星系航线',action:'抵达后自动跃迁',
      summary:local ? `${local.name} · ${local.derivedGalaxy || local.id===next.id ? '已访问，未完成探索' : '可选行星或返航'}`
        : `${next.name} · ${exploration.frontierVisited ? '已访问，未完成探索' : '航线开放'} · 累计贡献 ${exploration.lifetime}`};
  }
  if (sys && otherRegion() && !exploration.fieldwork) return {
    target:sys.planet.id,command:'scan-neighbor',course:'设置邻星系行星航线',action:'扫描邻星系行星',
    summary:'已进入未编目邻星系 · 前往岩质行星测绘轨道',
    feedback:'已记录邻星系测绘，可在舰上直接上传。'};
  if (sys && exploration.fieldwork) return {
    target:null,command:'upload-neighbor',remote:true,course:'无需设置返航航线',action:'舰上上传邻星系测绘',
    summary:'邻星系数据待上传 · 可直接舰上结算',
    feedback:'邻星系测绘已登记，贡献只结算一次。'};
  if (sys) {
    const away=otherRegion();
    return {target:(away ? sys.returnGate : sys.departure).id,command:'transit',automatic:true,
      course:away ? '设置返回太阳系航线' : '设置邻星系跃迁航线',action:'抵达后自动跃迁',
      summary:away ? '邻星系测绘待上传 · 请由星门返航' : '深空扫描已保存 · 邻星系跃迁已解锁'};
  }
  if (exploration.uploaded) {
    return { target:exploration.site.id, command:'scan-site', course:'设置深空信号航线',
      action:'扫描深空信号', finished:exploration.siteSurveyed,
      summary:exploration.siteSurveyed
        ? `深空扫描已保存 · ${exploration.site.signature} · 累计贡献 ${exploration.lifetime}`
        : `月球测绘已归档 · 累计贡献 ${exploration.lifetime} · 深空调查信号已解锁`,
      feedback:'深空信号扫描已保存在探索档，尚未结算贡献。' };
  }
  if (exploration.surveyed) {
    return { target:null, command:'upload', remote:true, course:'无需设置返航航线', action:'舰上上传月球测绘',
      summary:'月球测绘待上传 · 可直接舰上结算', feedback:'上传完成，联邦已登记本次测绘。' };
  }
  return { target:'moon', command:'scan', course:'设置月球航线', action:'扫描月球',
    summary:'前往月球 · 抵达后完成轨道扫描', feedback:'月球数据已记录，尚未计入贡献。' };
}

let galaxyButtonsKey='', galaxySurveyNotice='';
const planetArchive=id=>exploration?.galaxySurveys.find(row=>row.id===id);
const civilizationRecord=id=>exploration?.civilizationRecords?.find(r=>r.id===id);
const catalogLane=local=>!!local&&local.id===exploration?.galaxy?.id;
let rendezvousMesh=null;
function localRendezvous(visual=false){
  const system=activeSurveySystem();
  if(!catalogLane(system))return [];
  const t=Date.now();
  return (exploration.civilizationRecords??[]).flatMap(row=>{
    if(!row.rendezvous)return [];
    const planet=system.planets.find(p=>p.id===row.id);
    const target=rendezvousTarget(planet,row.rendezvous,t,visual);
    return target?[{planet,row,target}]:[];
  });
}
function rendezvousVelocityMatch(){
  if(nav.state!=='arrived'||env.warpActive||warpPending||env.orbitHold||env.groundContact||autopilot.mode!=='none'||
    env.impulseActive||env.impulseBraking||rcsGear!==0||docking.busy)return null;
  const t=localRendezvous().find(r=>r.target.id===nav.target)?.target;
  return t&&Math.hypot(...env.p.map((x,i)=>x-t.orbitPos_m[i]))<=2*MEET.max_m?t.orbitVelocity_m_s:null;
}
function updateRendezvousVisual(){
  const view=env.warpActive?null:localRendezvous(true)
    .map(r=>({...r,range:Math.hypot(...env.p.map((x,i)=>x-r.target.orbitPos_m[i]))}))
    .filter(r=>r.range<MEET.visibility_m).sort((a,b)=>a.range-b.range)[0];
  if(!view){if(rendezvousMesh)rendezvousMesh.visible=false;return;}
  if(!rendezvousMesh){
    rendezvousMesh=new Group();
    rendezvousMesh.name='civilian-rendezvous-vessel';
    const design=new MeshStandardMaterial({color:0x557f86,metalness:.58,roughness:.37,emissive:0x122e36});
    const pods=new MeshStandardMaterial({color:0xeee0c5,metalness:.35,roughness:.54});
    const lights=new MeshBasicMaterial({color:0x95fff0});
    const piece=(shape,material,scale,pos)=>{
      const m=new Mesh(shape,material);m.scale.set(...scale);m.position.set(...pos);rendezvousMesh.add(m);
    };
    piece(new SphereGeometry(1,24,16),design,[78,31,157],[0,0,0]);
    piece(new BoxGeometry(1,1,1),design,[234,24,82],[0,-12,-30]);
    for(const x of [-111,111]){
      piece(new SphereGeometry(1,18,12),pods,[22,24,76],[x,-9,-58]);
      piece(new SphereGeometry(1,12,8),lights,[5,4,5],[x,8,-122]);
    }
    piece(new SphereGeometry(1,18,12),lights,[35,9,16],[0,24,57]);
    scene.add(rendezvousMesh);
  }
  rendezvousMesh.visible=true;
  rendezvousMesh.userData.targetId=view.target.id;
  rendezvousMesh.position.set(...view.target.orbitPos_m).sub(camWorld);
  const forward=new Vector3(...view.target.orbitVelocity_m_s).normalize();
  rendezvousMesh.quaternion.setFromUnitVectors(new Vector3(0,0,1),forward);
}
function renderRendezvousControls(selected,blocked){
  const panel=document.getElementById('exp-civ-meeting');
  const active=localRendezvous(), record=selected&&civilizationRecord(selected.id);
  const current=active.find(r=>r.target.id===nav.target||r.planet.id===selected?.id)??active[0];
  const showOffer=!!record?.canRendezvous&&!record.rendezvous;
  panel.hidden=!current&&!showOffer&&!record?.rendezvous;
  if(panel.hidden)return;
  panel.dataset.planetId=current?.planet.id??selected?.id??'';
  const actions={arrange:showOffer&&!current,course:!!current,meet:!!current,depart:!!current};
  for(const [choice,visible] of Object.entries(actions)){
    const button=document.getElementById('exp-meeting-'+choice);
    button.hidden=!visible;
    button.disabled=blocked || (choice==='arrange'&&!canResearchCivilization(selected,env.p,env.v,corridorSublight()))
      || (choice==='meet'&&!canCompleteRendezvous(current?.target,env.p,env.v,corridorSublight()));
  }
  const range=current&&Math.hypot(...env.p.map((x,i)=>x-current.target.orbitPos_m[i]));
  const relative=current&&Math.hypot(...env.v.map((x,i)=>x-current.target.orbitVelocity_m_s[i]));
  setText(document.getElementById('exp-meeting-status'),current?
    `民用联络艇 · 距离 ${(range/1000).toFixed(1)} km · 相对速度 ${Math.round(relative)} m/s · 保持 7–24 km，≤120 m/s`
    : record?.rendezvous?.outcome==='met'?'已完成民用联络艇会合，无需登舰。':record?.rendezvous?.outcome==='withdrawn'?'已通知对方取消会合。'
      :record?.rendezvous?'会合窗口已结束。':'对方同意安排民用联络艇。舰长可选择会合或继续航行。');
}
async function handleRendezvous(choice){
  const id=document.getElementById('exp-civ-meeting').dataset.planetId,local=activeSurveySystem();
  const planet=catalogLane(local)&&local.planets.find(p=>p.id===id);
  if(!planet||patrolBlocked())return;
  if(choice==='course'){
    const target=localRendezvous().find(r=>r.planet.id===id)?.target;
    if(target)driveChartTo(target.id);
    return;
  }
  explorationBusy=true;galaxySurveyNotice='';renderGalaxy();
  try{
    const result=await window.shipAPI.explorationCommand('civilization-rendezvous',{...galaxyTelemetry(planet),choice});
    if(!result?.ok){galaxySurveyNotice=result?.error??'未保存会合。';return;}
    exploration=result.state;
    if(choice!=='arrange'&&nav.target===planet.id+'/rendezvous'){
      nav.target=planet.id;nav.state='arrived';nav.minDist=Infinity;
    }
    buildStarMap();updateStarStatus();
  }catch{galaxySurveyNotice='未保存会合。';}
  finally{explorationBusy=false;renderGalaxy();}
}
let signalLane='', receiversTried=new Set(), receiverBusy=false;
function galaxyTelemetry(planet){
  return {id:planet.id,position:env.p.slice(),velocity:env.v.slice(),sublight:corridorSublight(),
    orbitTime_s:env.bodies.find(b=>b.key===planet.id)?.orbitTime_s?.(env.time)};
}
function listenDuringFlyby(local){
  const lane=catalogLane(local)?local.id:'';
  if(lane!==signalLane){signalLane=lane;receiversTried=new Set();}
  if(!lane||paused||explorationBusy||receiverBusy||!window.shipAPI)return;
  const inRange=local.planets.filter(p=>inReceiverRange(p,env.p));
  for(const id of receiversTried)if(!inRange.some(p=>p.id===id))receiversTried.delete(id);
  const planet=inRange.find(p=>!receiversTried.has(p.id)&&!civilizationRecord(p.id)?.signal);
  if(!planet)return;
  receiversTried.add(planet.id);receiverBusy=true;
  window.shipAPI.explorationCommand('listen-civilization',galaxyTelemetry(planet)).then(r=>{
    const signal=r?.state?.radio;
    if(!r?.ok)return;
    if(!signal||signalLane!==lane||exploration.region!==lane)return;
    const records=exploration.civilizationRecords??[], found=records.find(r=>r.id===signal.id);
    exploration={...exploration,civilizationRecords:found
      ? records.map(r=>r.id===signal.id?{...r,signal:true}:r) : [...records,signal]};
    flashBanner(`舰长，${planet.name} 检出重复航天讯号。来源未核实。`);
  }).catch(()=>{}).finally(()=>{receiverBusy=false;});
}
async function researchCivilization(){
  const planet=activeGalaxyPlanet();
  if(!planet||!catalogLane(activeSurveySystem())||patrolBlocked()||
    !canResearchCivilization(planet,env.p,env.v,corridorSublight()))return;
  explorationBusy=true;galaxySurveyNotice='';renderGalaxy();
  try{
    const r=await window.shipAPI.explorationCommand('research-civilization',galaxyTelemetry(planet));
    if(!r?.ok){galaxySurveyNotice=r?.error??'复测未保存。';return;}
    exploration=r.state;
    const result=civilizationRecord(planet.id);
    galaxySurveyNotice=result?.study?'远距研究已确认文明，已归档首位研究者。不是已建立外交接触。'
      :'第一视线已记录。请沿轨道横移至少 25 公里后复测。';
    document.getElementById('exp-galaxy-brief').open=true;
  }catch{galaxySurveyNotice='复测未保存，请重试。';}
  finally{explorationBusy=false;renderGalaxy();}
}
const diplomacyLabels={
  waiting:'通讯官：已发出问候，等待对方回讯。',
  declined:'对方明确拒绝往来。舰桥已归档，不再重呼，不影响航行。',
  withdrawn:'舰长礼貌结束通讯。保留研究档案，未建立正式接触。',
};
function diplomacyText(record){
  const d=record.diplomacy;
  if(!d)return record.study.canHail?'已找到可用通讯频道。须由舰长主动呼叫。':'未找到可双向联络的频道，保持被动观察。';
  if(d.stage==='confirmed')return d.channel==='restricted'
    ? '双方已完成有限身份交换。对方只同意远距通讯，未允许接近。'
    : '双方已确认身份并交换通讯协议。未授权靠近或登舰。';
  if(d.stage==='offered')return d.channel==='restricted'?'对方只同意远距交换身份，不允许接近。'
    : d.canDiscussRendezvous?'对方邀请交换身份，表示可在后续通讯中商谈会合。'
    :'对方邀请交换身份，仅提供远距通讯。';
  return diplomacyLabels[d.stage]??'';
}
function renderCivilizationChannel(record,inRange,blocked){
  const panel=document.getElementById('exp-civ-channel');
  panel.hidden=!record?.study;
  if(panel.hidden)return;
  const d=record.diplomacy;
  const ready=d?.stage==='waiting'&&Date.now()>=d.readyAt_ms;
  const actions={hail:!d&&record.study.canHail,receive:d?.stage==='waiting',exchange:d?.stage==='offered',withdraw:d?.stage==='offered'};
  for(const [choice,visible] of Object.entries(actions)){
    const button=document.getElementById('exp-civ-'+choice);
    button.hidden=!visible;
    button.disabled=blocked||!inRange||(choice==='receive'&&!ready);
  }
  setText(document.getElementById('exp-civ-channel-status'),diplomacyText(record)+(Object.values(actions).some(Boolean)&&!inRange
    ? ' 返回安全通讯轨道再操作。' : ''));
}
async function contactCivilization(choice){
  const planet=activeGalaxyPlanet(),r=planet&&civilizationRecord(planet.id);
  if(!r?.study||!catalogLane(activeSurveySystem())||patrolBlocked()
    ||!canResearchCivilization(planet,env.p,env.v,corridorSublight()))return;
  explorationBusy=true;galaxySurveyNotice='';renderGalaxy();
  try {
    const res=await window.shipAPI.explorationCommand('civilization-channel',{...galaxyTelemetry(planet),choice});
    if(res?.ok){
      exploration=res.state;
      if(choice==='receive'||choice==='exchange')flashBanner(diplomacyText(civilizationRecord(planet.id)));
    }else galaxySurveyNotice=res?.error??'通讯未保存。';
  }catch {galaxySurveyNotice='通讯未保存，请重试。';}
  finally {explorationBusy=false;renderGalaxy();}
}
const activeGalaxyPlanet=()=>activeSurveySystem()?.planets?.find(p=>p.id===nav.target);
const terrainCandidate=()=>activeSurveySystem()?.planets?.find(p=>p.kind==='rock' && p.id===(terrainIntent ?? nav.target));
function toggleTerrainIntent() {
  const p=terrainCandidate();
  if (!p || patrolBlocked()) return;
  if (terrainIntent) { terrainIntent=null; terrainDetail?.stop(); }
  else terrainIntent=p.id;
  renderGalaxy();
}
function terrainOrbitAvailable(p) {
  if (!p || !terrainIntent || autopilot.mode==='orbit-transfer' || patrolBlocked()) return false;
  const nb=env.nearestBody();
  return nb.body?.key===p.id && Math.hypot(...env.p.map((x,i)=>x-p.orbitPos_m[i]))<1.65*p.radius_m+250_000;
}
function startTerrainOrbit() {
  if (!terrainOrbitAvailable(terrainCandidate())) return;
  nav.target=null; nav.state='idle'; nav.minDist=Infinity;
  startOrbitAtKm(TERRAIN_DETAIL.orbit_m/1000);
  buildStarMap(); updateStarStatus(); renderGalaxy();
}
function renderTerrainInspection() {
  const p=terrainCandidate(), pane=document.getElementById('exp-terrain-inspection');
  pane.hidden=!p;
  if(!p)return;
  const intent=document.getElementById('exp-terrain-intent'), orbit=document.getElementById('exp-terrain-orbit');
  intent.disabled=patrolBlocked();
  orbit.disabled=!terrainOrbitAvailable(p);
  setText(intent,terrainIntent ? '结束近地地形调查' : '开启近地地形调查');
  const state=terrainDetail?.stats().state;
  setText(document.getElementById('exp-terrain-state'),!terrainIntent ? '未申请细载；星图和过航只保留低模。'
    : state==='visible' ? '已加载当地地形网格，离开后释放。'
    : state==='loading' || state==='settling' ? '正在获取当地地形。'
    : state==='failed' ? '细载未能完成，可取消后重试。'
    : '待进入近地轨道并稳定飞行；远处不启动细载。');
}
function updateTerrainInspection(now,camera) {
  if (!terrainIntent) return;
  const body=env.bodies.find(b=>b.key===terrainIntent && b.profile.kind==='rock');
  terrainDetail??=createLocalTerrainDetail(scene);
  terrainDetail.update({body,position:env.p,speed_mps:Math.hypot(...env.v.map((v,i)=>v-(body?.orbitVelocity_m_s?.[i] ?? 0))),now,camera,
    eligible:!!body && !patrolBlocked() && timeAccel===1 && !(env.impulseActive && env.impulseMode==='high')});
}
async function surveyGalaxyPlanet() {
  const planet=activeGalaxyPlanet();
  if (!planet || patrolBlocked() || planetArchive(planet.id)?.version===2
      || !canSurveyPlanet(planet,env.p,env.v,corridorSublight())) return;
  explorationBusy=true; galaxySurveyNotice=''; renderGalaxy();
  try {
    const r=await window.shipAPI.explorationCommand('scan-galaxy-planet',{
      id:planet.id,position:env.p.slice(),velocity:env.v.slice(),sublight:corridorSublight(),
      orbitTime_s:env.bodies.find(b=>b.key===planet.id)?.orbitTime_s?.(env.time),
    });
    if (!r?.ok) { galaxySurveyNotice=r?.error ?? '行星档案未更新。'; return; }
    exploration=r.state;
    document.getElementById('exp-galaxy-brief').open=true;
    galaxySurveyNotice='已保存独立行星档案；尚未深研或上传。';
  } catch { galaxySurveyNotice='行星档案未更新，请重试。'; }
  finally { explorationBusy=false; renderGalaxy(); }
}
function driveChartTo(key) {
  if (patrolBlocked()) return;
  if(smPanel.dataset.layer==='galaxy')setChartMode('local');
  if (!otherRegion()) {
    const q=gameToHelio(targetOrbit(key));
    smFocus=null; smView.zoom=900;
    smView.cx=(q[0]+EARTH_HELIO_POS_m[0])/2;
    smView.cz=(q[2]+EARTH_HELIO_POS_m[2])/2;
  }
  if (smPanel.classList.contains('hidden')) document.getElementById('starmap-btn').click();
  selectTarget(key);
}
function canObserveBlackHole() {
  const local=activeSurveySystem();
  if(!local?.optics || !local.navigation?.[0] || paused || patrolBlocked()) return false;
  const radius=Math.hypot(...env.p)*1024/local.optics.rg_m;
  return radius>38 && radius<400 && !env.warpActive && !warpPending
    && Math.hypot(...env.p.map((v,i)=>v-local.navigation[0].orbitPos_m[i]))<5_000_000
    && env.speed<1200;
}
let blackHoleFilmStart=null;
const filmSight=new Vector3(), filmAim=new Vector3(), filmUp=new Vector3(),filmRight=new Vector3();
function stopBlackHoleFilm() {
  blackHoleFilmStart=null;
  document.body.classList.remove('black-hole-film');
  document.getElementById('black-hole-film-exit').hidden=true;
  document.getElementById('exp-black-hole-film')?.focus({preventScroll:true});
}
function startBlackHoleFilm() {
  if(!canObserveBlackHole() || document.getElementById('black-hole-optical-dialog').open)return;
  clearHeldControls();
  dragging=false;pressAt=null;blackHoleFilmStart=performance.now();
  document.body.classList.add('black-hole-film');
  document.getElementById('black-hole-film-exit').hidden=false;
  canvas.focus({preventScroll:true});
}
function placeBlackHoleFilm(now) {
  if(blackHoleFilmStart===null)return false;
  if(!canObserveBlackHole()){stopBlackHoleFilm();return false;}
  const local=activeSurveySystem();
  const shot=blackHoleFilmFraming((now-blackHoleFilmStart)/1000,env.colliderRadius,camera.aspect);
  filmSight.set(...local.planet.orbitPos_m).sub(_camShipPos.set(...env.p)).normalize();
  filmUp.set(...local.optics.rotationAxis);
  filmRight.crossVectors(filmSight,filmUp);
  if(filmRight.lengthSq()<1e-5)filmRight.crossVectors(filmSight,controller.up);
  if(filmRight.lengthSq()<1e-5)filmRight.crossVectors(filmSight,filmAim.set(Math.abs(filmSight.x)<.8?1:0,0,Math.abs(filmSight.x)<.8?0:1));
  filmRight.normalize().applyAxisAngle(filmSight,shot.roll_rad);
  filmUp.crossVectors(filmRight,filmSight).normalize();
  camWorld.copy(_camShipPos).addScaledVector(filmSight,-shot.distance_m)
    .addScaledVector(filmRight,shot.lateral_m).addScaledVector(filmUp,shot.rise_m);
  filmAim.copy(camWorld).add(filmSight).addScaledVector(filmRight,-shot.sightX).addScaledVector(filmUp,-shot.sightY);
  lookMat.lookAt(camWorld,filmAim,filmUp);
  camera.quaternion.setFromRotationMatrix(lookMat);
  camera.fov=shot.verticalFov_deg;camera.updateProjectionMatrix();camera.updateMatrixWorld();
  camera.getWorldDirection(camForward);
  camRight.crossVectors(camForward,filmUp).normalize();
  camUp.crossVectors(camRight,camForward).normalize();
  return true;
}
function openBlackHoleOptics() {
  if(!canObserveBlackHole()) {
    flashBanner('请先飞到安全观测点并减速。');
    return;
  }
  const modal=document.getElementById('black-hole-optical-dialog');
  if(modal.open)return;
  const canvas=document.getElementById('black-hole-optical-canvas');
  const status=document.getElementById('black-hole-optical-status');
  const local=activeSurveySystem(), profile=local.optics;
  const from=env.p.slice(), distance=Math.hypot(...from);
  const dot=profile.rotationAxis.reduce((a,v,i)=>a+v*from[i],0)/distance;
  const incline=Math.max(.009,Math.min(Math.PI-.009,Math.acos(Math.max(-1,Math.min(1,dot)))));
  let optics;
  try { optics=createBlackHoleOptics(canvas,{maxPixels:1920*1080}); }
  catch(error) { console.warn('BLACK_HOLE_OPTICS_UNAVAILABLE',error);flashBanner('当前设备未能初始化光学观测。');return; }
  clearHeldControls();
  document.getElementById('black-hole-optical-title').textContent=local.opticalName+' · 光学观测';
  modal.showModal();
  status.textContent=`舰载光学阵列 · 实时引力透镜 · ${blackHoleModelLabel(profile)} · 观测区外禁止接近`;
  const toggle=document.getElementById('black-hole-optical-detail');
  const record=document.getElementById('black-hole-optical-record');
  const researchNotice=document.getElementById('black-hole-optical-research');
  record.hidden=local.previewKind!=='compact';record.disabled=true;
  setText(researchNotice,local.previewKind==='compact'&&exploration.compactResearch?'观测样本已保存。':'');
  toggle.textContent='高清定格';toggle.setAttribute('aria-pressed','false');
  delete canvas.dataset.rendered;
  let handle=0,lastFrame=-Infinity,still=false,stillDrawn=false,stillStatus=null;
  let frameSubmitted=false, frameComplete=false;
  const collect=async()=>{
    if(!frameComplete||!canObserveBlackHole()||activeSurveySystem()!==local||explorationBusy||exploration.compactResearch)return;
    explorationBusy=true;record.disabled=true;
    try {
      const r=await window.shipAPI.explorationCommand('observe-compact',{id:profile.id,
        position:env.p.slice(),velocity:env.v.slice(),sublight:corridorSublight()});
      if(r?.ok){exploration=r.state;setText(researchNotice,'观测数据已存入舰载档案。返回舰桥即可直接上传。');}
      else setText(researchNotice,r?.error??'观测数据未保存。');
    } catch {setText(researchNotice,'观测数据未保存，请重试。');}
    finally{explorationBusy=false;renderScience();}
  };
  record.addEventListener('click',collect);
  const onDetail=()=>{
    still=!still;stillDrawn=false;stillStatus=null;lastFrame=-Infinity;
    toggle.textContent=still ? '恢复动态' : '高清定格';
    toggle.setAttribute('aria-pressed',String(still));
    if(still)status.textContent='光学阵列正在重新计算高分辨率光路…';
  };
  toggle.addEventListener('click',onDetail);
  modal.addEventListener('close',()=>{
    toggle.removeEventListener('click',onDetail);
    record.removeEventListener('click',collect);
    cancelAnimationFrame(handle);optics.dispose();
  },{once:true});
  function frameOptics(ms) {
    if(!modal.open)return;
    if(!canObserveBlackHole() || activeSurveySystem()!==local) {modal.close();return;}
    const ready=!optics.busy();
    if(frameSubmitted&&ready)frameComplete=true;
    record.disabled=!frameComplete||explorationBusy||!!exploration.compactResearch;
    if (stillStatus && still && ready) {status.textContent=stillStatus;stillStatus=null;}
    if (!stillDrawn && ms-lastFrame>=100 && ready) {
      const rect=canvas.getBoundingClientRect();
      const scale=still ? Math.min(1920/rect.width,1080/rect.height)
        : Math.min(1,Math.sqrt((640*360)/(rect.width*rect.height)));
      try {
        const output=optics.render({profile,observerDistance_m:distance*1024,
          inclination_rad:incline,elapsed_s:blackHoleClock(env.time),
          width:rect.width*scale,height:rect.height*scale});
        canvas.dataset.rendered='true';
        frameSubmitted=true;
        stillDrawn=still;
        const label=`舰载光学阵列 · ${still ? '高分辨率定格' : '引力透镜实时计算'} · ${output.width}×${output.height} · ${blackHoleModelLabel(profile)}`;
        if(still)stillStatus=label; else status.textContent=label;
      } catch(error){
        console.warn('BLACK_HOLE_OPTICS_FAILED',error);
        status.textContent='光学阵列暂不可用。可从星图查看返航航点。';
        return;
      }
      lastFrame=ms;
    }
    handle=requestAnimationFrame(frameOptics);
  }
  handle=requestAnimationFrame(frameOptics);
}
const orbitalAdvisories=createWeatherAdvisories();
const seasonText={spring:'春季',summer:'夏季',autumn:'秋季',winter:'冬季',muted:'季节变化弱',
  'warm-orbit':'较暖轨道段','cool-orbit':'较冷轨道段'};
const precipitationText={none:'无明显降水',rain:'降雨',snow:'降雪'};
function renderGalaxy() {
  const panel=document.getElementById('exp-galaxy');
  const next=exploration.galaxy, local=activeSurveySystem()?.derivedGalaxy ? activeSurveySystem() : null, away=otherRegion();
  panel.hidden=!next || (away && !local);
  const route=document.getElementById('exp-galaxy-route');
  route.hidden=!!local;
  route.disabled=patrolBlocked();
  const sevenRoute=document.getElementById('exp-seven-route');
  sevenRoute.hidden=away || !exploration.seven;
  sevenRoute.disabled=route.disabled;
  for (const [kind,id] of Object.entries(orbitPreviewButtons)) {
    const btn=document.getElementById(id);
    btn.hidden=away || !exploration.orbitPreviews?.some(x=>x.previewKind===kind);
    btn.disabled=route.disabled;
  }
  const opticsButton=document.getElementById('exp-black-hole-optics');
  opticsButton.hidden=!local?.optics;
  opticsButton.disabled=!canObserveBlackHole();
  const filmButton=document.getElementById('exp-black-hole-film');
  filmButton.hidden=!local?.optics;filmButton.disabled=opticsButton.disabled;
  const buttons=document.getElementById('exp-galaxy-planets');
  listenDuringFlyby(local);
  if (panel.hidden) return;
  renderTerrainInspection();
  setText(document.getElementById('exp-galaxy-state'),local
    ? local.previewKind==='relativity' ? '弦渊 · 黑洞探针观测 · 仅限安全观测点'
      : local.optics ? `${local.name} · ${local.optics.feeding===0 ? '未见吸积盘' : local.optics.feeding<.1 ? '弱吸积' : '可见吸积盘'} · 仅限安全观测点`
      : local.previewKind==='roaming' ? (sevenEphemerisExpired()?'流浪行星 · 本地星历到期，可返航':local.name+' · 移动目标')
      : local.previewKind==='chaos' ? (sevenEphemerisExpired()?'离弦 · 星历过期，可返航':'离弦 · 混沌三星 · 七年演化星历')
      : local.previewKind==='lagrange' ? '拉格朗日椭圆解 · 三星同形缩放'
      : local.sevenDemo
      ? `${local.name} · ${sevenEphemerisExpired() ? '星历过期，请返航' : '七颗恒星 · 共用有限星历'}`
      : `${local.name} · ${local.planets.length} 颗行星 · 已到访，未完成探索`
    : `${next.name} · ${next.planetCount} 颗行星 · ${exploration.galaxyVisited ? '已到访，未完成探索' : '尚未到访'}`);
  const key=local?.id ?? '';
  const targets=local?.optics ? local.navigation : [...(local?.navigation ?? []),...(local?.planets ?? [])];
  if (key!==galaxyButtonsKey) {
    galaxyButtonsKey=key;
    buttons.replaceChildren(...targets.map(p=>{
      const b=document.createElement('button');
      b.type='button'; b.textContent=p.name; b.dataset.galaxyPlanet=p.id;
      b.addEventListener('click',()=>driveChartTo(p.id));
      return b;
    }));
  }
  const blocked=patrolBlocked(), selected=activeGalaxyPlanet();
  for (let i=0;i<buttons.children.length;i++) {
    const b=buttons.children[i],p=targets[i];
    b.disabled=blocked || (!!p.trackKey && sevenEphemerisExpired());
    b.setAttribute('aria-pressed',String(selected?.id===p.id));
    setText(b,(local.sevenDemo||local.physicsDemo) ? p.name : p.name+(civilizationRecord(p.id)?.study?' · 文明确认':civilizationRecord(p.id)?.signal?' · 收到信号':planetArchive(p.id) ? ' · 已测绘' : ' · 未测绘'));
  }
  const scan=document.getElementById('exp-galaxy-survey'), feedback=document.getElementById('exp-galaxy-survey-status');
  const brief=document.getElementById('exp-galaxy-brief');
  const selectedRecord=selected && planetArchive(selected.id);
  const resultPlanet=selected ?? local?.planets.find(p=>planetArchive(p.id));
  const result=resultPlanet && planetArchive(resultPlanet.id);
  const eligible=selected && canSurveyPlanet(selected,env.p,env.v,corridorSublight());
  scan.hidden=feedback.hidden=!local || !!local?.sevenDemo || !!local?.physicsDemo;
  scan.disabled=blocked || !eligible || selectedRecord?.version===2;
  const research=document.getElementById('exp-civ-research');
  const known=selected&&civilizationRecord(selected.id);
  research.hidden=!catalogLane(local)||!selectedRecord?.data?.evidence||selectedRecord.data.evidence==='no-confirmed-signals'||!!known?.study;
  research.disabled=blocked||!canResearchCivilization(selected,env.p,env.v,corridorSublight());
  const researchOrbit=document.getElementById('exp-civ-orbit');
  researchOrbit.hidden=research.hidden||!known?.hasSample;
  researchOrbit.disabled=blocked||env.nearestBody()?.body?.key!==selected?.id||!!env.orbitHold||autopilot.mode!=='none';
  setText(research,known?.hasSample?'采集第二视线':'开始文明远距研究');
  renderCivilizationChannel(catalogLane(local)?known:null,!research.disabled,blocked);
  renderRendezvousControls(catalogLane(local)?selected:null,blocked);
  brief.hidden=!result;
  if (!local) { document.getElementById('exp-orbital-weather').hidden=true; orbitalAdvisories({}); return; }
  setText(feedback,galaxySurveyNotice || (!selected ? '选中一颗行星后可设航线。'
    : selectedRecord?.version===2 ? '行星档案已归档；异常信号不代表已确认文明。'
    : selectedRecord ? '已有基础读数，飞回测绘范围可补录大气与温差。'
    : eligible ? '已进入安全测绘范围，可保留基础读数。'
    : `飞抵选中的行星，退出曲速并将速度降至 ${PLANET_SURVEY.maxSpeed_mps} m/s 以下。`));
  const weather=document.getElementById('exp-orbital-weather'), reading=orbitalWeatherLayer?.stats();
  const planet=reading?.resident && local.planets.find(p=>p.id===reading.planetId);
  const obs=planet&&!env.warpActive&&!warpPending&&overflightObservation(planet,env.p,reading.step,reading.seasonTime_s);
  weather.hidden=!obs;
  if(obs) {
    const hh=String(Math.floor(obs.minute/60)).padStart(2,'0'),mm=String(obs.minute%60).padStart(2,'0');
    const latitude=`${obs.latitude_deg<0?'南':'北'}纬 ${Math.round(Math.abs(obs.latitude_deg))}°`;
    const precip=precipitationText[obs.precipitation];
    const rate=obs.precipitation==='none'?'':` ${obs.precipitation_mm_h.toFixed(1)} 毫米/小时${obs.precipitation==='snow'?'（液态折算）':''}`;
    const hazard=obs.hazard==='snowstorm'?'强风雪':'强降雨伴大风';
    setText(weather,`轨道气象通报 · 舰下点${latitude} · 当地 ${hh}:${mm} · ${seasonText[obs.season]} · ${Math.round(obs.K-273.15)} °C（估算） · ${precip}${rate}${obs.hazard?' · '+hazard:''}`);
    if(!patrolBlocked()&&orbitalAdvisories({planetId:planet.id,step:reading.step,hazard:obs.hazard,now:performance.now()}))
      flashBanner(`舰长，${planet.name} 舰下区域观测到${hazard}；如需派穿梭机，请避开该区。`);
  } else orbitalAdvisories({});
  if (result) {
    const {environment:e,evidence}=result.data;
    const ground=e?.classId==='giant'?'参考层重力':'表面重力';
    const basic=`${resultPlanet.name} · 半径 ${Math.round(result.data.radius_m/1000)} km · ${ground} ${(result.data.gravity_mm_s2/1000).toFixed(1)} m/s²`;
    const air={'nitrogen-oxygen':'氮氧','hydrogen-helium':'氢氦','carbon-dioxide':'二氧化碳',trace:'近真空'};
    const signals={'orbital-transmissions':'截获重复轨道讯号，来源未核实','structured-patterns':'检测到有规律的异常，建议复测','no-confirmed-signals':'本次未确认异常信号'};
    const details=e?` · ${PLANET_CLASS[e.classId]} · ${air[e.air]}大气${e.classId==='giant'?'（以 100 kPa 为参考层）':` ${e.pressure_kPa} kPa`} · ${e.classId==='giant'?'参考温度':'估算均温'} ${Math.round(e.mean_K-273.15)} °C${e.dayNight_K===null?'':` · 估算昼夜温差 ${e.dayNight_K} °C`} · ${signals[evidence]}`:'';
    const civil=civilizationRecord(resultPlanet.id),study=civil?.study;
    const contact=civil?.diplomacy;
    const habitat={surface:'地表聚落','subsurface-ocean':'冰壳下聚落','deep-crust':'深地层聚落','cloud-layer':'大气浮空聚落'};
    const feature={'inherited-infrastructure':'有继承设施的迹象','tidal-pulse':'活动与潮汐同步','pressure-band-colonies':'聚落随气压带迁移'};
    const summary=study?` · 首位研究者：${study.observer.slice(0,8).toUpperCase()} · 远距研究确认${habitat[study.habitat]}${study.observation?'，'+feature[study.observation]:''} · ${contact?.stage==='confirmed'?`首次通讯接触：${contact.observer.slice(0,8).toUpperCase()}（${contact.channel==='restricted'?'有限身份交换':'双方身份交换'}）`:'尚未建立外交接触'}`:'';
    setText(document.getElementById('exp-galaxy-brief-result'),basic+details+summary);
  }
}
let compactUploadNotice='';
function renderCompactMission() {
  const local=activeSurveySystem(),r=exploration.compactResearch;
  const panel=document.getElementById('exp-compact-research'),upload=document.getElementById('exp-compact-upload');
  panel.hidden=local?.previewKind!=='compact'&&!r;
  if(panel.hidden)return;
  upload.hidden=!r||r.uploaded;
  upload.disabled=patrolBlocked();
  const observation=r ? `${r.reading.signature==='kerr'?'Kerr':'非旋转黑洞'} · ${r.reading.disk?'可见吸积盘':'未见吸积盘'}` : '';
  setText(document.getElementById('exp-compact-research-status'),r?.uploaded ? `观测已归档 · ${observation} · +${r.reward} 探索贡献`
    : compactUploadNotice || (r ? `${observation} · 数据已保存，可直接从舰上上传。` : '前往安全观测点，减速后打开光学阵列，采集并保存一份有效观测。'));
}
function renderScience() {
  if (!exploration) return;
  renderGalaxy();renderCompactMission();
  document.getElementById('exp-roaming-trace').hidden=!exploration.fieldwork?.uploaded;
  document.getElementById('exp-roaming-locate').disabled=patrolBlocked();
  const roamingRoute=document.getElementById('exp-roaming-route');
  roamingRoute.hidden=!exploration.roamingDeparture||otherRegion();
  roamingRoute.disabled=patrolBlocked();
  const objective = document.getElementById('exp-objective');
  const course = document.getElementById('exp-course');
  const action = document.getElementById('exp-action');
  const jobs=document.getElementById('exp-free-jobs');
  jobs.hidden=!exploration.freeRoam;
  jobs.disabled=!!explorationBusy;
  if(exploration.freeRoam)freeMissionBoard.update(exploration.crewMissions??[],{acceptAvailable:!patrolBlocked()});
  if(exploration.freeRoam){
    const local=activeSurveySystem(), neighboring=local?.id===exploration.neighbor?.id;
    setText(objective,local?`${local.name} · 已到访，自由调查`:'单人自由探索 · 在银河总览选未知星区，无需领取委托。');
    course.hidden=false;course.disabled=patrolBlocked();
    setText(course,local?'定位返回太阳系航点':'打开银河总览');
    action.hidden=!neighboring||!!exploration.fieldwork?.uploaded;
    action.disabled=patrolBlocked()||(!exploration.fieldwork&&!planetSurveyRange(exploration.neighbor.planet,env.p));
    setText(action,exploration.fieldwork?'舰上上传邻星系测绘':'扫描邻星系行星');
    return;
  }
  action.hidden=false;
  const step = scienceObjective();
  const reachable = !step.automatic && !env.warpActive && !warpPending && (step.remote || (step.command === 'scan-site'
    ? siteInRange(exploration.site, env.p) : step.command === 'scan-neighbor'
      ? planetSurveyRange(exploration.neighbor.planet,env.p) : inScienceRange(step.target, env.p)));
  if (objective.textContent !== step.summary) objective.textContent = step.summary;
  if (course.textContent !== step.course) course.textContent = step.course;
  course.hidden = !!step.remote;
  course.disabled = !!step.remote || !!step.finished || explorationBusy || docking.busy || env.warpActive || warpPending;
  if (action.textContent !== step.action) action.textContent = step.action;
  action.disabled = !!step.finished || explorationBusy || !reachable;
}

function applyExplorationEngineering() {
  if (exploration?.shieldUpgrade && !lanPeers) {
    combat?.setExplorationShieldFactor(SHIELD_UPGRADE.capacityFactor);
  }
}

const federationContext = () => ({exploration,online:!!lanPeers,docking,combat,
  blocked:paused || explorationBusy || env.warpActive || warpPending});
let engineeringNotice = '';
function engineeringAvailable() {
  return !!exploration && !exploration.shieldUpgrade
    && exploration.lifetime >= SHIELD_UPGRADE.lifetimeRequired && exploration.balance >= SHIELD_UPGRADE.cost
    && federationDockStatus(federationContext()) === 'ready' && !!combat && nearEarthDockOrbit(env.p);
}

function renderEngineering() {
  if (!exploration) return;
  const btn=document.getElementById('exp-shield-upgrade');
  const status=document.getElementById('exp-engineering-status');
  btn.disabled=!engineeringAvailable();
  setText(btn,exploration.shieldUpgrade ? '护盾扩容已安装 +10%' : `安装护盾扩容 +10%（${SHIELD_UPGRADE.cost} 点）`);
  const detail=exploration.shieldUpgrade ? '容量增加，不自动补盾'
    : exploration.lifetime < SHIELD_UPGRADE.lifetimeRequired ? '提交邻星系测绘后解锁'
    : explorationBusy ? '正在处理…' : btn.disabled ? '停靠地球轨道船坞后可安装' : '就绪；只扣一次';
  const text=`累计 ${exploration.lifetime} · 可用 ${exploration.balance} · ${engineeringNotice || detail}`;
  if (status.textContent!==text) status.textContent=text;
}
function renderFederationMapGuide() {
  const btn=document.getElementById('exp-dock-route');
  const status=document.getElementById('exp-dock-route-status');
  const context=federationContext();
  const guide=federationMapGuide(context,aiShips);
  btn.disabled=guide.state!=='ready';
  const stage=guide.state==='ready' ? federationApproachStage(context,aiShips[guide.index],env.p,DETECT_R_m) : 'far';
  const arrivalHint={
    far:'定位后可从星图选择曲速拦截，不会自动开曲速。',
    rendezvous:'船坞在附近 · 从星图选「拦截」继续靠近。',
    'in-range':'已进入对接范围 · 按 5 打开「对接」，选择空闲泊位。',
    berthed:'已停靠联邦船坞 · 可以办理维修或升级。',
  }[stage];
  const hint={ready:arrivalHint,
    return:'请先通过当地返航航点回到太阳系。',
    busy:'当前仍在操作中，结束后可定位船坞。',
    unavailable:'此场景没有可定位的地球联邦船坞。'}[guide.state];
  setText(status,hint);
}
function patrolBlocked() {
  return !exploration || !!lanPeers || paused || explorationBusy || docking.busy || env.warpActive || warpPending;
}

function patrolCanScan(site) {
  return site && !patrolBlocked() && !exploration.encounters.some(r=>r.id===site.id) && siteInRange(site,env.p);
}

let contactListen=null;
function stopContactListening(notice='') {
  const reading=contactListen;
  if (!reading) return;
  contactListen=null;
  clearTimeout(reading.timer);
  patrolNotice=notice;
  // Reset partial listening even if the next action happens within one interval.
  void window.shipAPI.explorationCommand('resolve-contact',{id:reading.site.id,choice:'cancel'}).catch(()=>{});
}
async function pollContact(reading, choice) {
  if (reading!==contactListen) return;
  if (patrolBlocked() || activePatrol()?.id!==reading.site.id || !inContactBand(reading.site,env.p)) {
    stopContactListening('监听中断。请在边界外重新开始。'); renderPatrol();
    return;
  }
  try {
    const r=await window.shipAPI.explorationCommand('resolve-contact',
      {id:reading.site.id,choice,position:env.p.slice()});
    if (reading!==contactListen) return;
    if (!r?.ok) stopContactListening(r?.error ?? '监听失败，请重试。');
    else if (r.state.contactWait_ms>0) {
      reading.left=r.state.contactWait_ms;
      reading.timer=setTimeout(()=>void pollContact(reading,'listen'),450);
    } else {
      contactListen=null;
      exploration=r.state;
    }
  } catch {
    if (reading===contactListen) stopContactListening('监听失败，请重试。');
  }
  renderPatrol();
}
async function resolveContact(choice) {
  const site=activePatrol(), receipt=patrolReceipt(site);
  if (patrolBlocked() || receipt?.kind!=='contact' || receipt.outcome) return;
  if (choice!=='withdraw' && !inContactBand(site,env.p)) return;
  if (choice==='listen') {
    if (contactListen) stopContactListening('已停止监听，可重新开始。');
    else if (!receipt.invited) {
      patrolNotice='';
      contactListen={site,left:CONTACT_PROTOCOL.hold_ms};
      void pollContact(contactListen,'start');
    }
    renderPatrol();
    return;
  }
  stopContactListening();
  explorationBusy=true; patrolNotice=''; renderPatrol();
  try {
    const r=await window.shipAPI.explorationCommand('resolve-contact',{id:site.id,choice,position:env.p.slice()});
    if (r?.ok) exploration=r.state;
    else patrolNotice=r?.error ?? '未能记录接触结果。';
  } catch { patrolNotice='归档失败，请重试。'; }
  finally { explorationBusy=false; renderPatrol(); }
}

const voyagerReading=site=>voyagerObservation(voyagerSignal(site,Date.now()),env.p,env.v,controller.forward.toArray());
async function resolveVoyager(choice) {
  const site=activePatrol(), receipt=patrolReceipt(site);
  if (patrolBlocked() || receipt?.kind!=='voyager' || receipt.outcome
      || (choice==='record' && !voyagerReading(site)?.ready)) return;
  explorationBusy=true; patrolNotice=''; renderPatrol();
  try {
    const r=await window.shipAPI.explorationCommand('resolve-voyager',
      {id:site.id,choice,position:env.p.slice(),velocity:env.v.slice(),forward:controller.forward.toArray()});
    if (r?.ok) exploration=r.state;
    else patrolNotice=r?.error ?? '未能保存探测器记录。';
  } catch { patrolNotice='归档失败，请重试。'; }
  finally { explorationBusy=false; renderPatrol(); }
}

async function resolveFacility(choice) {
  const site=activePatrol(), receipt=patrolReceipt(site);
  if (patrolBlocked() || receipt?.kind!=='facility' || receipt.outcome) return;
  if (choice!=='withdraw') {
    const target=choice==='validate-guidance' ? patrolGuidance(site) : site;
    if (!target || !siteInRange(target,env.p) || (isFacilityPower(choice) && receipt.facilityPower)) return;
  }
  explorationBusy=true; patrolNotice=''; renderPatrol();
  try {
    const r=await window.shipAPI.explorationCommand('resolve-facility',{id:site.id,choice,position:env.p.slice()});
    if (r?.ok) {
      exploration=r.state;
      if (!smPanel.classList.contains('hidden')) buildStarMap();
    } else patrolNotice=r?.error ?? '未能保存设施记录。';
  } catch { patrolNotice='归档失败，请重试。'; }
  finally { explorationBusy=false; renderPatrol(); }
}

let corridorRun=null;
function showCorridorMark(point) {
  if (point.escortRole==='heading') return false; // nav has access, chart shows the actual cargo position.

  if (point.kind==='mirror') {
    const receipt=patrolReceipt(point);
    return !receipt || !!receipt.outcome; // keep the active corridor marker readable
  }
  if (!point.corridorRole) return true;
  const receipt=exploration.encounters.find(r=>r.kind==='mirror');
  return !receipt?.outcome && point.corridorRole===(corridorRun ? 'exit' : 'entry');
}
function stopCorridor(notice='') {
  const run=corridorRun;
  if (!run) return;
  corridorRun=null;
  clearTimeout(run.timer);
  patrolNotice=notice;
  void window.shipAPI.explorationCommand('resolve-mirror',{id:run.site.id,choice:'cancel'}).catch(()=>{});
  if (!smPanel.classList.contains('hidden')) buildStarMap();
}
function corridorSublight() { return !env.warpActive && !warpPending; }
async function pollMirror(run,choice) {
  if (corridorRun!==run) return;
  if (patrolBlocked() || activePatrol()?.id!==run.site.id || !inMirrorCorridor(measureMirrorCorridor(run.lane,env.p))) {
    stopCorridor('轨迹中断；可以回入口重试或绕行。'); renderPatrol(); return;
  }
  try {
    const r=await window.shipAPI.explorationCommand('resolve-mirror',
      {id:run.site.id,choice,position:env.p.slice(),sublight:corridorSublight()});
    if (corridorRun!==run) return;
    if (!r?.ok) stopCorridor(r?.error ?? '轨迹未能保存，可以从入口重试。');
    else if (typeof r.state.corridorPercent==='number') {
      run.progress=r.state.corridorPercent;
      run.timer=setTimeout(()=>void pollMirror(run,'follow'),320);
    } else {
      corridorRun=null;
      exploration=r.state;
    }
  } catch {
    if (corridorRun===run) stopCorridor('轨迹未能保存，可以从入口重试。');
  }
  renderPatrol();
}
async function resolveMirror(choice) {
  const site=activePatrol(), receipt=patrolReceipt(site), lane=patrolCorridor(site);
  if (patrolBlocked() || !lane || receipt.outcome) return;
  if (choice==='begin') {
    if (corridorRun) stopCorridor('已停止记录，可回入口重试。');
    else if (siteInRange(lane.entry,env.p)) {
      patrolNotice='';
      corridorRun={site,lane,progress:0};
      // Selection only turns the ship. Propulsion stays with the player.
      selectTarget(lane.exit.id);
      void pollMirror(corridorRun,'begin');
    }
    renderPatrol(); return;
  }
  stopCorridor();
  explorationBusy=true; patrolNotice=''; renderPatrol();
  try {
    const r=await window.shipAPI.explorationCommand('resolve-mirror',{id:site.id,choice});
    if (r?.ok) exploration=r.state;
    else patrolNotice=r?.error ?? '未能保存离开记录。';
  } catch { patrolNotice='归档失败，请重试。'; }
  finally { explorationBusy=false; renderPatrol(); }
}

let rescueNotice='';
const manifestReceipt=()=>exploration?.encounters.find(r=>r.kind==='rescue' && r.rescueAboard);
const pendingRescue=()=>{const receipt=manifestReceipt(); return receipt && !receipt.outcome ? receipt : null;};
function renderRescueManifest() {
  const receipt=manifestReceipt();
  document.getElementById('exp-rescue-manifest').hidden=!receipt;
  if (!receipt) return;
  const pending=!receipt.outcome;
  const inZone=pending && canHandOffRescue(exploration.region,env.p,env.v);
  const route=document.getElementById('exp-rescue-route'), deliver=document.getElementById('exp-rescue-deliver');
  route.hidden=deliver.hidden=!pending;
  route.disabled=!pending || patrolBlocked();
  deliver.disabled=!inZone || patrolBlocked();
  setText(route,otherRegion() ? '设置返航航线' : '设置医疗移交航线');
  setText(document.getElementById('exp-rescue-status'),rescueNotice || (pending
    ? (inZone ? '医务室：三位乘员在舰，可移交地球中继。'
      : '医务室：三位乘员在舰。返回地球中继覆盖区并减速后移交。')
    : RESCUE_PROTOCOL.delivered));
}
async function resolveRescue(choice) {
  const site=activePatrol(), receipt=choice==='deliver' ? pendingRescue() : patrolReceipt(site);
  if (patrolBlocked() || receipt?.kind!=='rescue' || receipt.outcome) return;
  if (choice==='board' && (receipt.rescueAboard || !canBoardRescue(rescueSignal(site,Date.now()),env.p,env.v))) return;
  if (choice==='deliver' && !canHandOffRescue(exploration.region,env.p,env.v)) return;
  const sublight=corridorSublight();
  rescueNotice=''; patrolNotice=''; explorationBusy=true; renderPatrol();
  try {
    const r=await window.shipAPI.explorationCommand('resolve-rescue',
      {id:receipt.id,choice,position:env.p.slice(),velocity:env.v.slice(),sublight});
    if (r?.ok) {
      exploration=r.state;
      if (!smPanel.classList.contains('hidden')) buildStarMap();
    } else if (choice==='deliver') rescueNotice=r?.error ?? '暂未完成移交。';
    else patrolNotice=r?.error ?? '暂未完成救援操作。';
  } catch {
    if (choice==='deliver') rescueNotice='移交未保存，请重试。';
    else patrolNotice='救援未保存，请重试。';
  } finally { explorationBusy=false; renderPatrol(); }
}
function setRescueRoute() {
  if (!pendingRescue() || patrolBlocked()) return;
  const key=activeSurveySystem()?.returnGate.id ?? 'earth';
  rescueNotice='';
  if (!otherRegion()) {
    smFocus=null; smView.zoom=900;
    smView.cx=EARTH_HELIO_POS_m[0]; smView.cz=EARTH_HELIO_POS_m[2];
  }
  if (smPanel.classList.contains('hidden')) document.getElementById('starmap-btn').click();
  selectTarget(key);
  renderRescueManifest();
}

async function resolveShadow(choice) {
  const site=activePatrol(), receipt=patrolReceipt(site), survey=patrolShadow(site);
  const sublight=corridorSublight();
  if (patrolBlocked() || !survey || receipt.outcome
      || (choice==='observe' && !shadowReading(survey.plan,env.p)?.ready)) return;
  explorationBusy=true; patrolNotice=''; renderPatrol();
  try {
    const r=await window.shipAPI.explorationCommand('resolve-shadow',
      {id:site.id,choice,position:env.p.slice(),sublight});
    if (r?.ok) exploration=r.state;
    else patrolNotice=r?.error ?? '未能保存观测结果。';
  } catch { patrolNotice='归档失败，请重试。'; }
  finally { explorationBusy=false; renderPatrol(); }
}

const escortDistance=site=>escortMark?.id===site.id ? escortMark.distance : 0;
const currentEscortFormation=site=>escortFormation(site,escortDistance(site),env.p,env.v);
function clearEscortRun() {
  if (escortRun) clearTimeout(escortRun.timer);
  escortRun=null;
}
function clearEscortCourse(id) {
  if (nav.target!==id && nav.target!==id+'-course') return;
  nav.target=null; nav.state='idle'; nav.minDist=Infinity;
  updateStarStatus();
}
function refreshEscortMap() {
  if (!smPanel.classList.contains('hidden')) buildStarMap();
}
async function pollEscort(run,choice) {
  if (escortRun!==run) return;
  if (patrolBlocked() || timeAccel!==1 || activePatrol()?.id!==run.id) choice='hold';
  try {
    const result=await window.shipAPI.explorationCommand('resolve-escort',{
      id:run.id,choice,time:env.time,position:env.p.slice(),velocity:env.v.slice(),sublight:corridorSublight(),
    });
    if (escortRun!==run) return;
    if (!result?.ok) {
      void window.shipAPI.explorationCommand('resolve-escort',{id:run.id,choice:'hold'}).catch(()=>{});
      clearEscortRun(); patrolNotice=result?.error ?? '护航中断，货舰正在待命。';
    } else if (!result.state.escort) {
      clearEscortRun(); clearEscortCourse(run.id); exploration=result.state; refreshEscortMap();
    } else {
      const {distance,moving}=result.state.escort;
      escortMark={id:run.id,distance};
      if (moving) run.timer=setTimeout(()=>void pollEscort(run,'follow'),300);
      else {
        clearEscortRun();
        if (activePatrol()?.id===run.id) patrolNotice='编队已中断，货舰停在最后确认点。重新会合后可以继续护航。';
      }
    }
  } catch {
    if (escortRun!==run) return;
    void window.shipAPI.explorationCommand('resolve-escort',{id:run.id,choice:'hold'}).catch(()=>{});
    clearEscortRun();
    patrolNotice='护航通信中断，请重新会合。';
  }
  renderPatrol();
}
async function resolveEscort(choice) {
  const site=activePatrol(), receipt=patrolReceipt(site);
  if (site?.kind!=='escort' || !receipt || receipt.outcome || patrolBlocked()) return;
  if (choice==='depart') {
    if (escortRun) {
      clearTimeout(escortRun.timer);
      await pollEscort(escortRun,'hold');
    } else if (timeAccel===1 && currentEscortFormation(site)?.ready) {
      patrolNotice=''; escortRun={id:site.id};
      await pollEscort(escortRun,'depart');
    }
    return;
  }
  clearEscortRun();
  explorationBusy=true; patrolNotice=''; renderPatrol();
  try {
    const r=await window.shipAPI.explorationCommand('resolve-escort',{id:site.id,choice:'withdraw'});
    if (r?.ok) { clearEscortCourse(site.id); exploration=r.state; refreshEscortMap(); }
    else patrolNotice=r?.error ?? '未能记录解除护航。';
  } catch { patrolNotice='未能记录解除护航。'; }
  finally { explorationBusy=false; renderPatrol(); }
}

function mediationIsLocal() {
  return patrolMarks().mediation.some(point=>siteInRange(point,env.p));
}
function renderMediation(receipt) {
  const panel=document.getElementById('exp-mediation');
  panel.hidden=receipt?.kind!=='mediation' || receipt.outcome==='withdrawn';
  if (panel.hidden) return;
  const mask=receipt.negotiationMask ?? 0;
  const groups=diplomaticTerms(exploration.universe.seed);
  const terms=groups.map((lanes,i)=>DIPLOMACY.names[i]+'：'+(mask&(1<<i)
    ? '接受 '+lanes.map(lane=>DIPLOMACY.channels[lane]).join('、')+' 频道' : '尚未接洽'));
  if (receipt.outcome==='settled') {
    setText(document.getElementById('exp-mediation-terms'),receipt.channelPlan.map((channel,i)=>
      DIPLOMACY.names[i]+' → '+DIPLOMACY.channels[channel]+'频道').join('；'));
  } else setText(document.getElementById('exp-mediation-terms'),terms.join('；'));
  const propose=document.getElementById('exp-mediation-proposal');
  propose.hidden=!!receipt.outcome || mask!==DIPLOMACY.both;
  document.getElementById('exp-med-propose').disabled=propose.hidden || patrolBlocked() || !mediationIsLocal();
}
async function resolveMediation(choice) {
  const site=activePatrol(), receipt=patrolReceipt(site);
  if (receipt?.kind!=='mediation' || receipt.outcome || patrolBlocked()) return;
  const points=patrolMarks().mediation, operator=mediationSelection;
  const plan=['exp-med-transport','exp-med-science'].map(id=>Number(document.getElementById(id).value));
  patrolNotice=''; explorationBusy=true; renderPatrol();
  try {
    const r=await window.shipAPI.explorationCommand('resolve-mediation',{
      id:site.id,choice,operator,plan,position:env.p.slice(),sublight:corridorSublight(),
    });
    if (!r?.ok) { patrolNotice=r?.error ?? '协调记录未能保存。'; return; }
    if (choice==='consult' && r.state.encounters.find(e=>e.id===site.id)?.negotiationMask!==DIPLOMACY.both) {
      mediationSelection=1-operator;
    }
    if (choice!=='consult' && points.some(point=>point.id===nav.target)) {
      nav.target=null; nav.state='idle'; nav.minDist=Infinity;
    }
    exploration=r.state;
    if (choice!=='consult') updateStarStatus();
    if (!smPanel.classList.contains('hidden')) buildStarMap();
  } catch { patrolNotice='协调记录未能保存。'; }
  finally { explorationBusy=false; renderPatrol(); }
}

function buoyCourse(receipt) {
  if (patrolBlocked()) return;
  if (receipt.outcome==='deployed') {
    const wasOpen=!smPanel.classList.contains('hidden');
    buoyMapFocus=!(wasOpen && buoyMapFocus);
    if (!wasOpen) document.getElementById('starmap-btn').click();
    buildStarMap(); renderPatrol();
  } else if (!receipt.outcome && autopilot.mode!=='orbit-transfer') {
    nav.target=null; nav.state='idle'; nav.minDist=Infinity;
    patrolNotice='';
    startOrbitAtKm(BUOY.suggestedAlt_m/1000);
    buildStarMap(); updateStarStatus(); renderPatrol();
  }
}
async function resolveBuoy(choice) {
  const site=activePatrol(), receipt=patrolReceipt(site);
  if (receipt?.kind!=='buoy' || receipt.outcome || patrolBlocked()) return;
  patrolNotice=''; explorationBusy=true; renderPatrol();
  try {
    const r=await window.shipAPI.explorationCommand('resolve-buoy',{
      id:site.id,choice,position:env.p.slice(),velocity:env.v.slice(),sublight:corridorSublight(),
    });
    if (!r?.ok) { patrolNotice=r?.error ?? '未能保存浮标记录。'; return; }
    if (choice==='deploy' && nav.target===site.id) {
      nav.target=null; nav.state='idle'; nav.minDist=Infinity;
    }
    exploration=r.state;
    if (choice==='deploy') {
      const wasOpen=!smPanel.classList.contains('hidden');
      buoyMapFocus=true;
      if (!wasOpen) document.getElementById('starmap-btn').click();
      buildStarMap(); updateStarStatus();
    }
  } catch { patrolNotice='未能保存浮标记录。'; }
  finally { explorationBusy=false; renderPatrol(); }
}

function renderPatrol() {
  if (!exploration) return;
  renderRescueManifest();
  const site=activePatrol();
  const receipt=patrolReceipt(site);
  const detail=encounterDebrief(receipt);
  renderMediation(receipt);
  const buoyActive=receipt?.kind==='buoy' && !receipt.outcome;
  const buoyDeployed=receipt?.kind==='buoy' && receipt.outcome==='deployed';
  const bPlanet=buoyActive || buoyDeployed ? activeSurveySystem()?.planet : null;
  const orbit=buoyActive ? buoyOrbit(bPlanet,env.p,env.v)
    : buoyDeployed ? buoyOrbit(bPlanet,receipt.buoy.position,receipt.buoy.velocity) : null;
  const medActive=receipt?.kind==='mediation' && !receipt.outcome;
  const medPoints=receipt?.kind==='mediation' ? patrolMarks().mediation : [];
  const medPoint=medPoints[mediationSelection];
  const medConsulted=(receipt?.negotiationMask ?? 0)&(1<<mediationSelection);
  const qActive=receipt?.kind==='anomaly' && !receipt.outcome;
  document.getElementById('exp-q-choices').hidden=!qActive;
  if (qActive) {
    const closeEnough=siteInRange(site,env.p);
    setText(document.getElementById('exp-q-prompt'),closeEnough ? Q_PUZZLE.prompt : '回到信号范围可继续核验；也可结束调查。');
    document.getElementById('exp-q-a').disabled=patrolBlocked() || !closeEnough;
    document.getElementById('exp-q-b').disabled=patrolBlocked() || !closeEnough;
    document.getElementById('exp-q-withdraw').disabled=patrolBlocked();
  }
  const escort=receipt?.kind==='escort' && !receipt.outcome;
  const formation=escort ? currentEscortFormation(site) : null;
  const flyingEscort=escort && escortRun?.id===site.id;
  const shade=receipt?.kind==='shadow' && !receipt.outcome ? patrolShadow(site) : null;
  const shadowState=shade ? shadowReading(shade.plan,env.p) : null;
  const rescueActive=receipt?.kind==='rescue' && !receipt.outcome && !receipt.rescueAboard;
  const mirrorActive=receipt?.kind==='mirror' && !receipt.outcome;
  const lane=mirrorActive ? patrolCorridor(site) : null;
  if (corridorRun && (!lane || corridorRun.site.id!==site.id || patrolBlocked()
      || !inMirrorCorridor(measureMirrorCorridor(lane,env.p)))) {
    stopCorridor('轨迹中断；可以回入口重试或绕行。');
  }
  const facilityActive=receipt?.kind==='facility' && !receipt.outcome;
  const choosePower=facilityActive && !receipt.facilityPower;
  const guidance=facilityActive ? patrolGuidance(site) : null;
  const atFacility=facilityActive && siteInRange(site,env.p), atGuidance=guidance && siteInRange(guidance,env.p);
  document.getElementById('exp-facility-choices').hidden=!choosePower;
  document.getElementById('exp-facility-guidance').disabled=patrolBlocked() || !choosePower || !atFacility;
  document.getElementById('exp-facility-archive').disabled=patrolBlocked() || !choosePower || !atFacility;
  const voyagerActive=receipt?.kind==='voyager' && !receipt.outcome;
  const reading=voyagerActive ? voyagerReading(site) : null;
  const contactActive=receipt?.kind==='contact' && !receipt.outcome;
  const contactInRange=contactActive && inContactBand(site,env.p);
  if (contactListen && (!contactInRange || patrolBlocked() || site.id!==contactListen.site.id)) {
    stopContactListening('监听中断。请在边界外重新开始。');
  }
  const distressActive=receipt?.kind==='distress' && !receipt.outcome;
  const relay=distressActive ? patrolRelay(site) : null;
  const views=availableRuinViews(receipt), view=activeRuinView(views);
  const withdraw=document.getElementById('exp-patrol-withdraw');
  withdraw.hidden=!buoyActive && !medActive && !escort && !shade && !rescueActive && !mirrorActive && !facilityActive && !voyagerActive && !contactActive && !distressActive && !view;
  withdraw.disabled=patrolBlocked();
  const changeView=document.getElementById('exp-ruins-next-view');
  changeView.hidden=views.length<2 && medPoints.length<2;
  changeView.disabled=patrolBlocked() || (views.length<2 && medPoints.length<2);
  setText(changeView,medPoints.length ? (medActive ? '换联络方' : '换分流航线') : '换观测位');
  const inRelay=relay && siteInRange(relay,env.p), atView=view && siteInRange(view,env.p);
  setText(document.getElementById('exp-patrol-objective'),buoyDeployed && orbit
    ? `科学浮标 · 近拱点 ${Math.round(orbit.low/1000)} km · 远拱点 ${Math.round(orbit.high/1000)} km`
    : buoyActive ? '科学浮标 · 建立安全近圆轨道' : medActive
    ? `民用频道协调 · ${medPoint?.name ?? site.name}`
    : escort
    ? `民用货舰 · 护航进度 ${Math.floor(escortDistance(site)/ESCORT.length*100)}% · 高速脉冲 1 档`
    : shade
    ? `遗迹弱回波 · 背阴观测高度 ${Math.ceil(shade.plan.minAlt_m/1000)}–${Math.floor(shade.plan.maxAlt_m/1000)} 公里`
    : lane
    ? (corridorRun ? '伪航标 · 亚光速测绘安全廊道' : '伪航标 · 前往安全廊道入口')
    : view
    ? `${view.name} · 被动测绘 ${ruinsSampleCount(receipt.surveyMask)} / 3`
    : guidance ? `${guidance.name} · 现场验证导航广播`
    : voyagerActive ? '旧式信标 · 100–210 km、相对速度 ≤110 m/s、偏角 ≤1.5°'
    : relay ? `${relay.name} · ${detail.discovery}`
    : site ? `${site.name} · ${site.objective}` : '暂未收到巡航信号。');
  const outcome=(receipt?.kind==='buoy' ? BUOY : receipt?.kind==='mediation' ? DIPLOMACY : receipt?.kind==='escort' ? ESCORT : receipt?.kind==='shadow' ? SHADOW_RESULTS : receipt?.kind==='rescue' ? RESCUE_PROTOCOL : receipt?.kind==='mirror' ? MIRROR_PROTOCOL : receipt?.kind==='facility' ? FACILITY_RESULTS : receipt?.kind==='voyager' ? VOYAGER_PROTOCOL : receipt?.kind==='contact' ? CONTACT_PROTOCOL : receipt?.kind==='ruins' ? RUINS_RESULTS : receipt?.kind==='distress' ? DISTRESS_RESULTS : Q_PUZZLE)[receipt?.outcome];
  setText(document.getElementById('exp-patrol-status'),patrolNotice || outcome
    || (buoyActive ? (orbit ? '检查通过：浮标会继承本舰的安全轨道，可释放。'
      : autopilot.mode==='orbit-transfer' ? '正在转入科研轨道，稳住后才可释放。'
      : '当前轨道不适合释放。可使用自动驾驶进入 400 km 科研轨道。')
      : medActive ? (receipt.negotiationMask===DIPLOMACY.both
      ? '双方条件已记录。在任一通讯中继范围内，为两方选用互不冲突的频道。'
      : '抵达对应通讯中继才能询问对方。两方都确认后才能分流。')
      : formation ? `距离 ${(formation.range/1000).toFixed(0)} km · 速度差 ${(formation.deltaV/1000).toFixed(1)} km/s · ${flyingEscort
      ? '编队航行中；不要开曲速' : timeAccel!==1 ? '请先恢复正常时间倍率' : formation.ready ? '已对上编队，可以起航' : '保持 35–275 km、同向速度差 ≤18 km/s'}`
      : shade ? (shadowState?.ready ? '行星已完全遮住恒星，可做低干扰观测。'
      : !shadowState?.altitudeOK ? '尚未进入安全观测高度；可定位背阴观测区。'
      : '直射星光仍在，噪声过强；需要继续转入完整阴影。')
      : receipt?.kind==='rescue' && receipt.rescueAboard ? '救生舱已空。三位乘员的移交进度见「舰上医务室」。'
      : lane ? (corridorRun ? `轨迹 ${corridorRun.progress}% · 沿出口方向用高速脉冲 1 档前进；不要开曲速。`
      : siteInRange(lane.entry,env.p) ? '已到安全入口。开始记录后，舰首将对准出口，不会自动推进。' : detail.discovery)
      : facilityActive ? (choosePower ? detail.discovery
      : guidance ? (atGuidance ? '已抵达引导信标，可验证广播。' : '导航已获供电，新航点已标记。档案台不再可用。')
      : '档案台已获供电，可在设施现场下载。不会开启导航信标。')
      : voyagerActive ? (reading ? `${(reading.range/1000).toFixed(1)} km · ${reading.relative.toFixed(0)} m/s · 偏角 ${reading.offAxis.toFixed(1)}° · ${reading.ready ? '可被动收录' : '调整航速和指向'}` : detail.discovery)
      : contactActive ? (contactListen ? `被动监听中 · 约 ${Math.ceil(contactListen.left/1000)} 秒。保持在边界外。`
      : receipt.invited ? CONTACT_PROTOCOL.invited+(contactInRange ? '' : ' 返回许可范围后可发送问候。')
      : contactInRange ? detail.discovery : '进入距离边界中心 90 至 155 公里的监听区。')
      : view ? (atView ? '已到观测位，可记录本方向的轮廓。' : '择任意顺序从三个观测位取样；重复同一方向不计。')
      : relay ? (inRelay ? '已进入中继范围，可读取证据。' : '星图已标记第二现场；可前往中继或结束调查。')
      : detail ? `已记录 · ${detail.discovery}` : site ? (siteInRange(site,env.p) ? '已进入信号范围。' : '进入信号范围后可主动扫描。') : ''));
  const courseButton=document.getElementById('exp-patrol-course'), scanButton=document.getElementById('exp-patrol-scan');
  setText(courseButton,buoyDeployed ? (buoyMapFocus && !smPanel.classList.contains('hidden') ? '返回区域星图' : '查看浮标星图')
    : buoyActive ? (autopilot.mode==='orbit-transfer' ? '正在入轨' : '进入 400 km 科研轨道') : medPoint ? (medActive ? '设置通讯中继航线' : '设置分流信标航线') : escort ? (formation?.range<=ESCORT.maxRange ? '对准货舰航向' : '设置会合航线') : shade ? '设置背阴观测航线' : lane ? (corridorRun ? '对准廊道出口' : '定位廊道入口') : guidance ? '设置引导航线' : voyagerActive ? '对准遥测信标' : view ? '设置观测航线' : relay ? '设置中继航线' : '设置巡航航线');
  setText(scanButton,buoyActive ? '释放科学浮标' : buoyDeployed ? '浮标已释放' : medActive ? (medConsulted ? '已询问本方' : '询问频道条件') : escort ? (flyingEscort ? '暂停护航' : '与货舰起航') : shade ? '开始低干扰观测' : rescueActive ? '传送乘员上舰' : receipt?.kind==='rescue' && receipt.rescueAboard ? '乘员已接回' : lane ? (corridorRun ? '停止记录' : '开始记录航迹') : facilityActive ? (choosePower ? '先分配供电' : guidance ? '验证导航广播' : '下载转运档案') : voyagerActive ? '被动收录遥测' : contactActive ? (contactListen ? '停止监听' : receipt.invited ? '发送问候' : '开始被动监听') : view ? '记录轮廓' : relay ? '读取撤离证据' : '扫描信号');
  courseButton.disabled=patrolBlocked() || !site || (buoyActive && autopilot.mode==='orbit-transfer');
  scanButton.disabled=buoyActive ? patrolBlocked() || !orbit : medActive ? patrolBlocked() || !!medConsulted || !siteInRange(medPoint,env.p) : escort ? patrolBlocked() || (!flyingEscort && (timeAccel!==1 || !formation?.ready)) : shade ? patrolBlocked() || !shadowState?.ready : rescueActive ? patrolBlocked() || !canBoardRescue(rescueSignal(site,Date.now()),env.p,env.v) : lane ? patrolBlocked() || (!corridorRun && !siteInRange(lane.entry,env.p)) : facilityActive ? patrolBlocked() || choosePower || !(guidance ? atGuidance : atFacility) : voyagerActive ? patrolBlocked() || !reading?.ready : contactActive ? patrolBlocked() || !contactInRange : view ? patrolBlocked() || !atView : relay ? patrolBlocked() || !inRelay : !patrolCanScan(site);
  document.getElementById('exp-patrol-next').disabled=patrolBlocked() || patrolSites().length<2;
}

async function resolveQ(choice) {
  const site=activePatrol();
  const receipt=exploration?.encounters.find(record=>record.id===site?.id);
  if (patrolBlocked() || receipt?.kind!=='anomaly' || receipt.outcome
      || (choice!=='withdraw' && !siteInRange(site,env.p))) return;
  explorationBusy=true; patrolNotice=''; renderPatrol();
  try {
    const r=await window.shipAPI.explorationCommand('resolve-q',{id:site.id,choice,position:env.p.slice()});
    if (r?.ok) exploration=r.state;
    else patrolNotice=r?.error ?? '选择尚未归档。';
  } catch { patrolNotice='归档失败，请重试。'; }
  finally { explorationBusy=false; renderPatrol(); }
}

async function resolveDistress(choice) {
  const site=activePatrol();
  const receipt=exploration?.encounters.find(r=>r.id===site?.id);
  const relay=patrolRelay(site);
  if (patrolBlocked() || !relay || receipt.outcome
      || (choice==='recover' && !siteInRange(relay,env.p))) return;
  explorationBusy=true; patrolNotice=''; renderPatrol();
  try {
    const r=await window.shipAPI.explorationCommand('resolve-distress',{id:site.id,choice,position:env.p.slice()});
    if (r?.ok) exploration=r.state;
    else patrolNotice=r?.error ?? '未能归档求救调查。';
  } catch { patrolNotice='归档失败，请重试。'; }
  finally { explorationBusy=false; renderPatrol(); }
}

async function surveyRuins(choice) {
  const site=activePatrol();
  const views=availableRuinViews(patrolReceipt(site)), view=activeRuinView(views);
  if (patrolBlocked() || !view || (choice==='sample' && !siteInRange(view,env.p))) return;
  explorationBusy=true; patrolNotice=''; renderPatrol();
  try {
    const r=await window.shipAPI.explorationCommand('survey-ruins',
      {id:site.id,choice,waypoint:view.id,position:env.p.slice()});
    if (r?.ok) {
      exploration=r.state;
      if (!smPanel.classList.contains('hidden')) buildStarMap();
    } else patrolNotice=r?.error ?? '未能保存遗迹测绘。';
  } catch { patrolNotice='归档失败，请重试。'; }
  finally { explorationBusy=false; renderPatrol(); }
}

function focusPatrolSurvey(site) {
  smFocus=null;
  const p=gameToHelio(site.orbitPos_m);
  smView.zoom=SM_FIT_AU*AU_m/45_000_000;
  smView.cx=p[0];
  smView.cz=p[2];
}

function mountPatrol() {
  document.getElementById('exp-med-propose').addEventListener('click',()=>void resolveMediation('propose'));
  document.getElementById('exp-rescue-route').addEventListener('click',setRescueRoute);
  document.getElementById('exp-rescue-deliver').addEventListener('click',()=>void resolveRescue('deliver'));
  document.getElementById('exp-facility-guidance').addEventListener('click',()=>void resolveFacility('guidance'));
  document.getElementById('exp-facility-archive').addEventListener('click',()=>void resolveFacility('archive'));
  document.getElementById('exp-patrol-withdraw').addEventListener('click',()=>{
    if (activePatrol()?.kind==='ruins') void surveyRuins('withdraw');
    else if (activePatrol()?.kind==='contact') void resolveContact('withdraw');
    else if (activePatrol()?.kind==='voyager') void resolveVoyager('withdraw');
    else if (activePatrol()?.kind==='facility') void resolveFacility('withdraw');
    else if (activePatrol()?.kind==='mirror') void resolveMirror('withdraw');
    else if (activePatrol()?.kind==='rescue') void resolveRescue('withdraw');
    else if (activePatrol()?.kind==='buoy') void resolveBuoy('withdraw');
    else if (activePatrol()?.kind==='mediation') void resolveMediation('withdraw');
    else if (activePatrol()?.kind==='escort') void resolveEscort('withdraw');
    else if (activePatrol()?.kind==='shadow') void resolveShadow('withdraw');
    else void resolveDistress('withdraw');
  });
  document.getElementById('exp-ruins-next-view').addEventListener('click',()=>{
    if (patrolReceipt(activePatrol())?.kind==='mediation' && patrolMarks().mediation.length===2 && !patrolBlocked()) {
      mediationSelection=1-mediationSelection;
      patrolNotice=''; renderPatrol(); return;
    }
    const views=availableRuinViews(patrolReceipt(activePatrol()));
    if (patrolBlocked() || views.length<2) return;
    ruinTarget=views[(views.indexOf(activeRuinView(views))+1)%views.length].id;
    patrolNotice=''; renderPatrol();
  });
  document.getElementById('exp-q-a').addEventListener('click',()=>void resolveQ('repeat-a'));
  document.getElementById('exp-q-b').addEventListener('click',()=>void resolveQ('repeat-b'));
  document.getElementById('exp-q-withdraw').addEventListener('click',()=>void resolveQ('withdraw'));
  document.getElementById('exp-patrol-course').addEventListener('click',()=>{
    const site=activePatrol();
    const receipt=patrolReceipt(site);
    if (receipt?.kind==='buoy' && receipt.outcome!=='withdrawn') { buoyCourse(receipt); return; }
    const view=activeRuinView(availableRuinViews(receipt));
    const lane=receipt && !receipt.outcome ? patrolCorridor(site) : null;
    const shade=receipt && !receipt.outcome ? patrolShadow(site) : null;
    const escort=receipt?.kind==='escort' && !receipt.outcome;
    const marker=escort ? currentEscortFormation(site)?.range<=ESCORT.maxRange
      ? escortHeading(site) : escortSignal(site,escortDistance(site)) : null;
    const medPoint=receipt?.kind==='mediation' ? patrolMarks().mediation[mediationSelection] : null;
    const target=(medPoint ?? marker ?? shade?.night ?? (lane ? (corridorRun ? lane.exit : lane.entry) : view))
      ?? (receipt && !receipt.outcome ? patrolGuidance(site) ?? patrolRelay(site) : null) ?? site;
    if (patrolBlocked() || !target) return;
    if (view) focusPatrolSurvey(site);
    else if (!otherRegion()) {
      smFocus=null; smView.zoom=900;
      const p=gameToHelio(target.orbitPos_m);
      smView.cx=(p[0]+EARTH_HELIO_POS_m[0])/2;
      smView.cz=(p[2]+EARTH_HELIO_POS_m[2])/2;
    }
    if (smPanel.classList.contains('hidden')) document.getElementById('starmap-btn').click();
    selectTarget(target.id);
    renderPatrol();
  });
  document.getElementById('exp-patrol-next').addEventListener('click',()=>{
    const sites=patrolSites();
    if (patrolBlocked() || sites.length<2) return;
    patrolTarget=sites[(sites.indexOf(activePatrol())+1)%sites.length].id;
    patrolNotice=''; renderPatrol();
  });
  document.getElementById('exp-patrol-scan').addEventListener('click',async()=>{
    const site=activePatrol();
    const receipt=patrolReceipt(site);
    if (receipt?.kind==='mirror') { await resolveMirror('begin'); return; }
    if (receipt?.kind==='rescue') { await resolveRescue('board'); return; }
    if (receipt?.kind==='buoy') { await resolveBuoy('deploy'); return; }
    if (receipt?.kind==='mediation') { await resolveMediation('consult'); return; }
    if (receipt?.kind==='escort') { await resolveEscort('depart'); return; }
    if (receipt?.kind==='shadow') { await resolveShadow('observe'); return; }
    if (receipt?.kind==='facility') {
      if (receipt.facilityPower) await resolveFacility(receipt.facilityPower==='guidance' ? 'validate-guidance' : 'read-archive');
      return;
    }
    if (receipt?.kind==='voyager') { await resolveVoyager('record'); return; }
    if (receipt?.kind==='contact') { await resolveContact(receipt.invited ? 'greet' : 'listen'); return; }
    if (availableRuinViews(receipt).length) { await surveyRuins('sample'); return; }
    if (patrolRelay(site)) { await resolveDistress('recover'); return; }
    if (!patrolCanScan(site)) return;
    explorationBusy=true; patrolNotice=''; renderPatrol();
    try {
      const r=await window.shipAPI.explorationCommand('discover-encounter',{id:site.id,position:env.p.slice()});
      if (r?.ok) {
        exploration=r.state;
        if (!smPanel.classList.contains('hidden')) {
          if (site.kind==='ruins') focusPatrolSurvey(site);
          buildStarMap();
        }
      } else patrolNotice=r?.error ?? '未能记录巡航发现。';
    } catch { patrolNotice='记录失败，请重试。'; }
    finally { explorationBusy=false; renderPatrol(); }
  });
  renderPatrol();
}
function startSciencePanel() {
  document.getElementById('exp-panel').hidden = false;
  const feedback = document.getElementById('exp-feedback');
  const actionUnavailable = () => document.getElementById('exp-action').disabled;
  renderFederationService = mountFederationService({
    button: document.getElementById('exp-repair'),
    feedback: document.getElementById('exp-repair-status'),
    context: federationContext,
  });
  renderFederationService();
  renderEngineering();
  renderFederationMapGuide();
  mountPatrol();
  document.getElementById('exp-dock-route').addEventListener('click', () => {
    const guide=federationMapGuide(federationContext(),aiShips);
    if (guide.state!=='ready') return;
    smSearch.value='';
    smResults.replaceChildren();
    smResults.classList.add('hidden');
    if (smPanel.classList.contains('hidden')) document.getElementById('starmap-btn').click();
    focusShip(guide.index);
  });
  document.getElementById('exp-shield-upgrade').addEventListener('click', async () => {
    if (!engineeringAvailable()) return;
    engineeringNotice=''; explorationBusy=true; renderEngineering();
    try {
      const r=await window.shipAPI.explorationCommand('install-shield-upgrade',env.p.slice());
      if (!r?.ok) { engineeringNotice=r?.error ?? '升级未完成'; return; }
      exploration=r.state;
      applyExplorationEngineering();
    } catch { engineeringNotice='存档未更新，请重试'; }
    finally { explorationBusy=false; renderEngineering(); }
  });
  document.getElementById('exp-terrain-intent').addEventListener('click',toggleTerrainIntent);
  document.getElementById('exp-terrain-orbit').addEventListener('click',startTerrainOrbit);
  for(const choice of ['arrange','course','meet','depart'])
    document.getElementById('exp-meeting-'+choice).addEventListener('click',()=>void handleRendezvous(choice));
  for(const choice of ['hail','receive','exchange','withdraw'])
    document.getElementById('exp-civ-'+choice).addEventListener('click',()=>void contactCivilization(choice));
  document.getElementById('exp-civ-orbit').addEventListener('click',()=>{
    const planet=activeGalaxyPlanet(), record=planet&&civilizationRecord(planet.id);
    if(!planet||!record?.hasSample||record.study||patrolBlocked()||env.orbitHold||autopilot.mode!=='none'||
      env.nearestBody()?.body?.key!==planet.id)return;
    if(autopilot.startOrbit(researchOrbitAltitude(planet)))flashBanner('正在转入文明观测轨道。与首条视线拉开距离后，选择复测。');
  });
  document.getElementById('exp-civ-research').addEventListener('click',()=>void researchCivilization());
  document.getElementById('exp-galaxy-survey').addEventListener('click',()=>void surveyGalaxyPlanet());
  document.getElementById('exp-galaxy-route').addEventListener('click',()=>{
    if (exploration?.galaxy && !otherRegion()) driveChartTo(exploration.galaxy.departure.id);
  });
  document.getElementById('exp-seven-route').addEventListener('click',()=>{
    if (exploration?.seven && !otherRegion()) driveChartTo(exploration.seven.departure.id);
  });
  for (const [kind,id] of Object.entries(orbitPreviewButtons)) {
    document.getElementById(id).addEventListener('click',()=>{
      const preview=exploration?.orbitPreviews?.find(x=>x.previewKind===kind);
      if (preview && !otherRegion())driveChartTo(preview.departure.id);
    });
  }
  document.getElementById('exp-roaming-route').addEventListener('click',()=>{
    if(exploration?.roamingDeparture&&!otherRegion())driveChartTo(exploration.roamingDeparture.id);
  });
  document.getElementById('exp-roaming-locate').addEventListener('click',async()=>{
    if(!exploration?.fieldwork?.uploaded||patrolBlocked())return;
    const out=document.getElementById('exp-roaming-status');
    explorationBusy=true;renderScience();
    try{
      const r=await window.shipAPI.explorationCommand('trace-roaming');
      if(!r?.ok){setText(out,r?.error??'星历查询失败。');return;}
      exploration=r.state;
      const s=exploration.roamingReading;
      if(s.status==='tracked')setText(out,`流浪行星 · 观测网格 ${s.position.sector.join(' · ')} · 演化 ${s.years.toFixed(2)} 年`);
      else setText(out,`流浪行星身份保留 · 星历待续算 · 上次确认网格 ${s.lastConfirmed.sector.join(' · ')}`);
    }catch{setText(out,'星历查询失败，请重试。');}
    finally{explorationBusy=false;renderScience();}
  });
  document.getElementById('exp-compact-upload').addEventListener('click',async()=>{
    const r=exploration?.compactResearch;
    if(!r||r.uploaded||patrolBlocked())return;
    explorationBusy=true;renderScience();
    try {
      const response=await window.shipAPI.explorationCommand('upload-compact',{id:r.id});
      if(response?.ok){exploration=response.state;compactUploadNotice='';}
      else compactUploadNotice=response?.error??'上传失败，请重试。';
    }catch{compactUploadNotice='上传失败，请重试。';}
    finally{explorationBusy=false;renderScience();}
  });
  document.getElementById('exp-black-hole-optics').addEventListener('click',openBlackHoleOptics);
  document.getElementById('exp-black-hole-film').addEventListener('click',startBlackHoleFilm);
  document.getElementById('black-hole-film-exit').addEventListener('click',stopBlackHoleFilm);
  document.getElementById('black-hole-optical-close').addEventListener('click',()=>{
    document.getElementById('black-hole-optical-dialog').close();
  });
  document.getElementById('exp-free-jobs').addEventListener('click',()=>{
    if(exploration?.freeRoam)freeMissionBoard.open();
  });
  document.getElementById('exp-course').addEventListener('click', () => {
    if(exploration?.freeRoam){
      if(patrolBlocked())return;
      const local=activeSurveySystem();
      if(local)driveChartTo(local.returnGate.id);
      else {
        if(smPanel.classList.contains('hidden'))document.getElementById('starmap-btn').click();
        setChartMode('galaxy');
      }
      return;
    }
    if (paused || explorationBusy || docking.busy || env.warpActive || warpPending) return;
    const {target,command,finished} = scienceObjective();
    if (finished || !target) return;
    if (command === 'scan-site' || command === 'transit' || command === 'scan-neighbor') {
      smFocus = null;
      smView.zoom = 900;
      const p = gameToHelio(targetOrbit(target));
      smView.cx = (p[0] + EARTH_HELIO_POS_m[0]) / 2;
      smView.cz = (p[2] + EARTH_HELIO_POS_m[2]) / 2;
      if (smPanel.classList.contains('hidden')) document.getElementById('starmap-btn').click();
    }
    selectTarget(target);
    feedback.textContent = `航线已设 · 按 ${keyLabel(preferences.bindings.warp)} 启动曲速`;
  });
  document.getElementById('exp-action').addEventListener('click', async () => {
    if (paused || explorationBusy || env.warpActive || warpPending) return;
    if(exploration?.freeRoam){
      if(activeSurveySystem()?.id!==exploration.neighbor?.id||patrolBlocked())return;
      explorationBusy=true;renderScience();
      try{
        const name=exploration.fieldwork?'upload-neighbor':'scan-neighbor';
        const r=await window.shipAPI.explorationCommand(name,env.p.slice());
        if(r?.ok)exploration=r.state;
        else feedback.textContent=r?.error??'未保存测绘数据。';
      }finally{explorationBusy=false;renderScience();}
      return;
    }
    const step = scienceObjective();
    if (step.finished || step.automatic || actionUnavailable()) return;
    explorationBusy = true;
    renderScience();
    try {
      const r = await window.shipAPI.explorationCommand(step.command, env.p.slice());
      if (!r?.ok) { feedback.textContent = r?.error ?? '操作失败'; return; }
      exploration = r.state;
      feedback.textContent = step.feedback;
      buildStarMap();
    } catch { feedback.textContent = '操作失败，请重试。'; }
    finally { explorationBusy = false; renderScience(); }
  });
  renderScience();
}

function updateHud() {
  if (hudTick % 15 === 0) {
    renderScience();
    renderFederationService?.();
    renderEngineering();
    renderFederationMapGuide();
    renderPatrol();
  }
  const rcsOn = env.rcsInput && env.rcsInput[0] !== 0;
  setText(el.throttle, rcsOn
    ? 'RCS 平移'
    : velHold
      ? `随动 · ${velHold.name}`
      : (env.impulseMode === 'high'
      ? (env.impulseActive ? `脉冲 ${env.impulseLevel}` : '高速待机')
      : (rcsGear > 0 ? `脉冲 前进 ${rcsGear}` : (rcsGear < 0 ? `脉冲 后退 ${-rcsGear}` : '脉冲 0 · 保持'))));
  setText(el.speed, fmtSpeed(env.speed));
  setText(el.vspeed, `${env.lastVerticalSpeed >= 0 ? '+' : ''}${env.lastVerticalSpeed.toFixed(1)} m/s`);
  setText(el.alt, fmtAlt(env.altitude));
  if (el.warp) {
    const decel = env.warpActive && env.warpSpeedLimit < warpSpeed(env.warpFactor);
    setText(el.warp, env.warpActive ? `WARP ${env.warpFactor}${decel ? ' · 减速' : ''}` : '关闭');
  }
  if (hudTick++ % 15 === 0) {
    opsMenu?.render();
    refreshSmFocusUi();
    if (!smPanel.classList.contains('hidden')) {
      drawStarMap();
      updateStarStatus();
    }
  }
}

// ---------------- 主循环
const DT = CONFIG.sim.fixedStep_s;
let last = performance.now();
let acc = 0;
let fps = 0;
let frames = 0;
let fpsT = 0;
let lastHullContact = null;

function resolvePlayerHull(start) {
  if (!shipReady || docking.isDocked) return;
  const end = env.p;
  let first = null;
  for (const target of aiShips) {
    // Attached craft move with us, so their relative position isn't a collision.
    if (target.dead || target.dockedTo?.targetId === playerDef.id) continue;
    if (docking.insideCertifiedGuide(target, start, end)) continue;
    const hit = sweepHull(start, end, controller.quaternion, env.colliders, target, env.colliderRadius);
    if (hit && (!first || hit.t < first.hit.t)) first = { hit, target };
  }
  if (!first) { lastHullContact = null; return; }
  const { hit, target } = first;
  env.p = hit.position;
  controller.position.set(...env.p);
  const rel = new Vector3(...env.v).sub(new Vector3(...target.vel));
  const inward = rel.dot(hit.normal);
  if (inward < 0) env.v = env.v.map((v, i) => v - inward * hit.normal.getComponent(i));
  if (env.warpActive) {
    env.setWarp(false);
    env.v = target.vel.slice();
  }
  if (autopilot.mode !== 'none') autopilot.cancel();
  if (env.orbitHold) env.stopOrbitHold();
  if (docking.isApproaching) {
    if (docking.guide) docking.interruptGuide(hit.t);
    else docking.cancelApproach();
    env.v = target.vel.slice();
  }
  if (lastHullContact !== target.id) {
    lastHullContact = target.id;
    flashBanner(`舰体接触 · ${target.short ?? target.name}`);
  }
}

function frame(now) {
  if (paused) {
    terrainDetail?.stop(); orbitalWeatherLayer?.stop();
    updateLan(Math.min((now-last)/1000,0.1));
    last = now;
    return;
  }
  const pAcc = perfMark();
  const raw = Math.min((now - last) / 1000, 0.1);
  last = now;
  acc += raw;

  const guidanceOwnsSteering=env.warpActive&&nav.course?.key===nav.target&&!!nav.course?.result;
  const pitchDir = guidanceOwnsSteering?0:(keys.pitchDown ? +1 : 0) + (keys.pitchUp ? -1 : 0);
  const rollDir = guidanceOwnsSteering?0:(keys.rollLeft ? +1 : 0) + (keys.rollRight ? -1 : 0);
  const yawDir = guidanceOwnsSteering?0:(keys.yawLeft ? +1 : 0) + (keys.yawRight ? -1 : 0);

  // 导航/自动驾驶在物理步进之前设定本帧的曲速限速与转向（避免首帧全速冲过头）
  updateNav(raw);
  docking.updateApproach(raw);
  autopilot.update(raw);

  // 常规低速推进 = O/L 脉冲档位；RCS 平移 = ↑↓ / ←→ / [ ]
  env.thrustInput = 0;
  env.rcsInput = [
    keys.rcsRight ? 1 : (keys.rcsLeft ? -1 : 0),
    keys.rcsUp ? 1 : (keys.rcsDown ? -1 : 0),
    keys.rcsFwd ? 1 : (keys.rcsBack ? -1 : 0),
  ];
  const gearAllowed = env.impulseMode !== 'high' && !env.warpActive && !warpPending
    && !env.impulseActive && !env.impulseBraking && !env.orbitHold
    && autopilot.mode === 'none' && !docking.isApproaching && !docking.isDocked;
  env.rcsGear = gearAllowed ? rcsGear : null;
  updateVelHold();
  updateVelSync();

  const hullStart = env.p.slice();
  for (const s of aiShips) {
    s.collisionPrev = s.pos.slice();
    if (s.metrics?.corridorCertified) {
      s.collisionPrevQuat ??= new Quaternion();
      s.collisionPrevQuat.copy(s.quat);
    }
  }
  // Keep the displayed selection at the constrained rate. Do not silently
  // restore an extreme multiplier when the shuttle clears the hangar.
  const simScale = (env.orbitingBodies||guidanceOwnsSteering) ? 1 : docking.limitTimeScale(timeAccel);
  if (simScale !== timeAccel) setTimeScale(simScale);
  const simStart = env.time;
  let steps=0, remainingPhysicsSteps=192, budgetLimited=false;
  const physicsDeadline=simScale>1?performance.now()+7:0;
  while(acc>=DT&&steps<8){
    const budget=physicsDeadline?{maxSubsteps:remainingPhysicsSteps,deadline_ms:physicsDeadline}:undefined;
    const result=env.advance(DT,simScale,
      docking.guide?{rcs:[0,0,0]}:{pitchDir,rollDir,yawDir,rcs:env.rcsInput},undefined,budget);
    acc-=DT;steps++;
    if(env.warpSafety){acc=0;break;}
    if(budget){
      remainingPhysicsSteps-=result.steps;
      if(result.truncated||remainingPhysicsSteps<=0||performance.now()>=physicsDeadline){
        budgetLimited=result.truncated||acc>=DT;
        acc%=DT;break; // Drop old high-speed wall ticks; never replay them after a reset.
      }
    }
  }
  if(steps>0)setText(el.time,fmtTimeScale(timeAccel)+(budgetLimited?' · 限速':''));
  if(env.warpSafety){
    const {body,buffer_m}=env.warpSafety;
    env.warpSafety=null; nav.target=null;nav.state='idle';nav.minDist=Infinity;
    setRcsGear(0,true);setImpulseLevel(0);setTimeScale(1);
    updateStarStatus();
    flashBanner(`航线前方有 ${body?.profile?.name??body?.key??"行星级天体"} · 已在安全边界退出曲速（${Math.round(buffer_m/1000)} 公里）`);
  }
  const simElapsed = env.time - simStart;
  if (simElapsed > 0) {
    for (const s of aiShips) {
      if (!s.metrics?.corridorCertified) continue;
      const prev = s.guidanceSample ??= {quat:new Quaternion(),vel:[0,0,0],dt:0};
      prev.quat.copy(s.quat);
      prev.vel[0] = s.vel[0]; prev.vel[1] = s.vel[1]; prev.vel[2] = s.vel[2];
      prev.dt = simElapsed;
    }
  }
  perfAccum(pAcc, 'physics');

  // AI 世界位姿 → 曲速伴飞跟随 → 停靠跟随（玩家）→ 停靠链（AI）→ 相机
  updateAiPoses(env.time);
  autopilot.postUpdate();
  docking.syncGuide(simElapsed);
  docking.syncDocked();
  resolveDockedPoses();
  resolvePlayerHull(hullStart);
  docking.finishGuideFrame();
  placeCamera(raw);
  const filmMode=placeBlackHoleFilm(now);
  updateLan(raw);
  // 曲速启动镜头导演：蓄力/拉长/飞走段把相机钉在原地（不追尾）
  warpFx.holdCamera(camWorld, camera);
  shipRoot.position.set(env.p[0] - camWorld.x, env.p[1] - camWorld.y, env.p[2] - camWorld.z);
  shipRoot.quaternion.copy(controller.quaternion);
  // 敌舰 AI：移动/开火（必须在 AI 组位置写入之前）
  npcCombat?.update(raw, camWorld);
  // AI 舰（相机相对渲染）
  updateAiShips(camWorld);
  updateRendezvousVisual();
  perfAccum(pAcc, 'aiCam');
  // 武器/锁定/护盾（依赖本帧更新后的舰体与 AI 位置）
  combat?.update(raw);
  if (neighborVisuals && otherRegion()) {
    const nearby=env.nearestBody().body;
    const stableFlight=!env.warpActive&&!warpPending&&!docking.busy&&!env.impulseActive&&!env.autoVel
      &&autopilot.mode!=='orbit-transfer'&&timeAccel===1;
    for (const {mesh,position,radius_m,appearance} of neighborVisuals) {
      mesh.position.set(...position).sub(camWorld);
      if(!appearance)continue;
      const current=nearby?.key===mesh.name;
      appearance.update({now,radius_m,stableFlight:stableFlight&&current,
        distance_m:current?Math.hypot(...env.p.map((v,i)=>v-position[i])):Infinity,
        speed_mps:current?Math.hypot(...env.v.map((v,i)=>v-(nearby.orbitVelocity_m_s?.[i]??0))):Infinity});
    }
    updateTerrainInspection(now,camWorld);
    const local=exploration?.galaxyLocal;
    if(local){
      const body=env.nearestBody().body;
      const display=body?.profile.orbitalWeather ? body.profile : null;
      if(display)orbitalWeatherLayer??=createOrbitalWeatherLayer(scene);
      orbitalWeatherLayer?.update({planet:display,position:env.p,velocity:env.v.map((v,i)=>v-(body?.orbitVelocity_m_s?.[i] ?? 0)),
        flight:!env.warpActive && !warpPending && !docking.busy && !env.impulseActive && !env.autoVel && autopilot.mode!=='orbit-transfer' && timeAccel===1,
        now,camera:camWorld,seasonTime_s:local.weatherEpoch_s===null?undefined:Math.max(0,Date.now()/1000-local.weatherEpoch_s)});
    }
  } else {
    for (const p of planets.values()) p.update(camWorld, [camForward.x, camForward.y, camForward.z]);
    updatePlanetStreaming(camWorld);
    solarView.update(camWorld, env.time, env.up, env.altitude);
  }
  updateStarVisibility();
  perfAccum(pAcc, 'world');

  // 曲速表现层 + 音效（只读 env.warpActive 等状态，不参与任何玩法判定）
  if (warpFx.state === 'cruising' && !env.warpActive) {
    // 自动到达 / 冲过头 / 撞地导致的曲速结束，同样走退出表现
    if (warpFx.beginExit()) shipAudio.play('warpExit');
  }
  warpFx.update(raw, warpSpeed(env.warpActive ? env.warpFactor : 0), camWorld);
  shipAudio.setLoop('engine', warpFx.warpVisual || env.impulseActive);
  shipAudio.setLoop('rcs', !env.warpActive
    && (pitchDir !== 0 || rollDir !== 0 || yawDir !== 0
      || env.rcsInput.some(v=>v!==0) || (env.rcsGear!==null && env.rcsGear!==0)));

  frames++;
  fpsT += raw;
  if (fpsT >= 0.5) { fps = frames / fpsT; frames = 0; fpsT = 0; }
  window.__adaptQuality?.(raw);
  updateHud(fps);
  perfAccum(pAcc, 'fxHud');
  const scopeOpen=document.getElementById('black-hole-optical-dialog').open;
  const opticalRegion=activeSurveySystem();
  const profile=opticalRegion?.optics;
  updateBlackHoleLights(profile,opticalRegion?.planet?.orbitPos_m);
  if(profile && !scopeOpen && !blackHoleExterior) {
    blackHoleExterior=createBlackHoleExterior(scene);
  }
  const ownsOpticalBackground=blackHoleExterior?.update({
    profile,position:opticalRegion?.planet?.orbitPos_m,
    elapsed_s:blackHoleClock?.(env.time),camera,camWorld,now,cinema:filmMode,
    width:renderer.domElement.clientWidth,height:renderer.domElement.clientHeight,
    eligible:!!profile && !scopeOpen,trace:!env.warpActive && !warpPending,
  });
  if(profile) {
    const prop=neighborVisuals?.find(v=>v.mesh.name===opticalRegion.planet.id);
    if(prop)prop.mesh.visible=!ownsOpticalBackground;
  }
  if(!scopeOpen){
    renderer.render(scene, camera);
    if (fxLayer && fxLayer.hasActiveContent()) fxLayer.render();
  }
  perfAccum(pAcc, 'render');
  perfFinish(pAcc);
}

// ---------------- 开局位置：按场景编辑器里的部署方式出生
/** 轨道/星球旁定点/深空/巡逻：不需要等 AI 舰构建，先放好玩家位姿 */
function spawnPlayerFromScenario(def) {
  if (!def || def.dockedTo) return false;
  const placement = placementOf(def);
  const setAttitude = (forward, up) => {
    controller.setAttitude(
      new Vector3(forward[0], forward[1], forward[2]).normalize(),
      new Vector3(up[0], up[1], up[2]).normalize(),
      0,
    );
    controller.position.set(env.p[0], env.p[1], env.p[2]);
  };

  if (placement === 'patrol' && def.patrol?.waypoints_helio_m?.length >= 2) {
    const pts = def.patrol.waypoints_helio_m.map((p) => helioToGame(p));
    env.p = pts[0].slice();
    env.v = [0, 0, 0];
    const key = nearestBodyKeyHelio(def.patrol.waypoints_helio_m[0]);
    const center = bodyGamePos(key);
    const up = [
      env.p[0] - center[0], env.p[1] - center[1], env.p[2] - center[2],
    ];
    const fwd = [
      pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], pts[1][2] - pts[0][2],
    ];
    setAttitude(fwd, up);
    return true;
  }

  if (placement === 'fixed' && def.fixed) {
    let gp;
    if (def.fixed.bodyKey) {
      const body = env.bodies.find((b) => b.key === def.fixed.bodyKey);
      if (!body) return false;
      const basis = orbitBasis(def.fixed.inc_deg ?? 28, def.fixed.node_deg ?? 20);
      const R = body.R + (Number(def.fixed.alt_m)
        || defaultOrbitKm(def.fixed.bodyKey) * 1000);
      const th = Number(def.fixed.phase) || 0;
      const c = Math.cos(th), s = Math.sin(th);
      const rel = [
        (basis.e1[0] * c + basis.e2[0] * s) * R,
        (basis.e1[1] * c + basis.e2[1] * s) * R,
        (basis.e1[2] * c + basis.e2[2] * s) * R,
      ];
      gp = [body.center[0] + rel[0], body.center[1] + rel[1], body.center[2] + rel[2]];
      env.p = gp;
      const dir = def.fixed.direction === 'retrograde' ? -1 : 1;
      const tangent = [
        -basis.e1[0] * s + basis.e2[0] * c,
        -basis.e1[1] * s + basis.e2[1] * c,
        -basis.e1[2] * s + basis.e2[2] * c,
      ].map((v) => v * dir);
      setAttitude(tangent, rel);
    } else {
      const hp = def.fixed.position_helio_m ?? [0, 0, 0];
      gp = helioToGame(hp);
      env.p = gp;
      const key = nearestBodyKeyHelio(hp);
      const center = bodyGamePos(key);
      setAttitude(
        [center[0] - gp[0], center[1] - gp[1], center[2] - gp[2]],
        [0, 1, 0],
      );
    }
    env.v = [0, 0, 0];
    controller.position.set(env.p[0], env.p[1], env.p[2]);
    return true;
  }

  if (placement === 'orbit' && def.orbit) {
    const key = def.orbit.bodyKey ?? 'earth';
    const body = env.bodies.find((b) => b.key === key);
    if (!body) return false;
    const R = body.R + (Number(def.orbit.alt_m) || defaultOrbitKm(key) * 1000);
    // 旧空间站的 aboveStart：相对当前地面出生点上方停靠，保持旧行为
    if (def.orbit.aboveStart && key === 'earth') {
      const up = new Vector3(...env.up).normalize();
      let tangent = new Vector3(...env.initialEast).normalize();
      if (Math.abs(tangent.dot(up)) > 0.999) tangent.set(1, 0, 0);
      const radial = up;
      const base = new Vector3(...env.p).sub(new Vector3(...body.center)).normalize()
        .multiplyScalar(R).add(new Vector3(...body.center));
      const pos = base.addScaledVector(tangent, def.orbit.lateral_m ?? 0);
      env.p = [pos.x, pos.y, pos.z];
      env.v = [0, 0, 0];
      setAttitude(
        [tangent.x, tangent.y, tangent.z],
        [radial.x, radial.y, radial.z],
      );
      return true;
    }
    const basis = orbitBasis(def.orbit.inc_deg ?? 28, def.orbit.node_deg ?? 20);
    const dir = def.orbit.direction === 'retrograde' ? -1 : 1;
    const omega = Math.sqrt((body.mu ?? EARTH_MU) / (R * R * R)) * dir;
    const th = Number(def.orbit.phase) || 0;
    const c = Math.cos(th), s = Math.sin(th);
    const rel = [
      (basis.e1[0] * c + basis.e2[0] * s) * R,
      (basis.e1[1] * c + basis.e2[1] * s) * R,
      (basis.e1[2] * c + basis.e2[2] * s) * R,
    ];
    env.p = [body.center[0] + rel[0], body.center[1] + rel[1], body.center[2] + rel[2]];
    const tangent = [
      (-basis.e1[0] * s + basis.e2[0] * c) * dir,
      (-basis.e1[1] * s + basis.e2[1] * c) * dir,
      (-basis.e1[2] * s + basis.e2[2] * c) * dir,
    ];
    const speed = R * Math.abs(omega);
    env.v = [
      (tangent[0] / (Math.hypot(...tangent) || 1)) * speed,
      (tangent[1] / (Math.hypot(...tangent) || 1)) * speed,
      (tangent[2] / (Math.hypot(...tangent) || 1)) * speed,
    ];
    setAttitude(tangent, rel);
    return true;
  }
  return false;
}

// ---------------- 启动
async function boot() {
  // 先选船（--smoke / noinput 自动选第一艘；?ship=id 指定）
  const params = new URLSearchParams(location.search);
  const autoShip = params.get('ship') || (NO_INPUT ? true : null);
  const defs = await loadShipCatalog();
  const selected = await presentStartScreen(defs, { auto: autoShip, onExploration: state => { exploration = state; } });
  if (!selected) throw new Error('ships/ 中没有可用飞船，请用飞船编辑器新建');
  playerDef = selected;
  env.applyColliders(selected.colliders);
  env.initParked();
  // 场景编辑器里配置了轨道/定点/巡逻的舰船：直接在该位置开局，而不是地面
  const spawned = spawnPlayerFromScenario(selected);
  // 进入游戏默认推进：常规（低速）脉冲，O/L 正/反推力；不是高速档
  env.setImpulseMode('normal');
  env.setImpulse(false, 0);
  controller.setThrottleLevel(2);
  el.banner.style.display = 'block';
  el.banner.textContent = `LOADING ${selected.shortName}…`;

  await createRenderer();
  if (!exploration && await window.shipAPI?.lanEnabled?.()) {
    lanPeers = createLanPeers(scene,payload => window.shipAPI.lanState(payload),{
      modelFor: (ship) => lanModels.get(ship)?.clone(true) ?? null,
    });
    window.addEventListener('beforeunload', () => lanPeers.dispose(), {once:true});
  }
  fxLayer = new FxLayer({ renderer, camera });
  placeCamera();
  renderer.setAnimationLoop(frame);

  const { group, axisLine: ax, colliderGroup: cg, metrics } = selected === MODEL_FREE_FLIGHT
    ? {group:new Group(),axisLine:null,colliderGroup:new Group(),metrics:{
      rawSize:[0,0,0],scaledSize:[4,4,12],longestAxisScaled:12,scaleFactor:1,noseAxis:'+Z',
      colliders:1,collisionProxies:MODEL_FREE_COLLISION,collisionRadius:7,
      halfLocal:[2,2,6],localHalfZ:6,hullWidth_m:4,corridorCertified:false,
    }}
    : await loadShip(
      resolveShipModelUrl(selected),
      (p) => { el.banner.textContent = `LOADING ${selected.shortName}… ${(p * 100).toFixed(0)}%`; },
      selected,
    );
  shipRoot.add(group);
  playerGroup = group;
  shipMetrics = metrics;
  env.applyColliders(metrics.collisionProxies);
  if (!selected.dockedTo && !spawned) env.initParked();
  // 同级舰共享模型；其它 AI 舰按各自 class 文件夹加载（或克隆玩家模型）
  // 场景只放 index.json 里显式配置的舰；未配置的类只在开始列表里可选，不自动刷进场景
  const others = defs.filter((d) => d.id !== selected.id && d.sceneDefault !== false);
  await buildAiShips(others, group);
  if (lanPeers) {
    for (const {def,model} of [{def:selected,model:group},...aiShips.map(s=>({def:s.def,model:s.group}))]) {
      const modelRot = model.getObjectByName('modelRot');
      if (modelRot) lanModels.set(def.classId ?? def.id,modelRot.clone(true));
    }
  }

  // 停靠出生要等母舰/空间站构建完成：直接放到对接口并进入停靠状态
  if (selected.dockedTo) {
    if (docking.restoreScenarioDock(selected.dockedTo)) {
      // 停靠开局时稍微拉远并抬高镜头，避免相机卡在空间站/舱壁内部
      rig.distance = Math.max(rig.distance, 2600);
      rig.pitch = Math.max(rig.pitch, 0.45);
      placeCamera();
      flashBanner(`开局停靠 · ${selected.dockedTo.targetId}`);
    } else {
      env.initParked();
      flashBanner('指定泊位不可用 · 已按默认位置开局');
    }
  }

  fxLayer.addHullProxy(group);
  combat = new CombatSystem({
    scene, camera, shipRoot,
    fx: fxLayer,
    hullWidth_m: metrics.hullWidth_m,
    def: selected,
    getCamWorld: () => camWorld,
    getShipQuat: () => controller.quaternion,
    getShipVel: () => env.v,
    aiShips,
    audio: shipAudio,
    onBanner: (msg) => flashBanner(msg),
    canFire: () => !env.warpActive && !warpPending,
    onPlayerHit: (target, attackerId) => npcCombat?.recordPlayerHit(target, attackerId),
    onTargetDestroyed: (t) => {
      if (autopilot.ic?.target === t || autopilot.mv?.target === t) autopilot.cancel();
      if (docking.menuTargetId && docking.menuTargetId === t.id) docking.cancelApproach();
    },
  });
  applyExplorationEngineering();
  window.__combat = combat;
  window.__fxLayer = fxLayer;
  npcCombat = new NpcCombat({
    scene, camera, fx: fxLayer, aiShips,
    getPlayer: () => ({
      id: playerDef.id,
      pos: env.p,
      vel: env.v,
      name: playerDef.shortName ?? playerDef.name,
      def: playerDef,
      alive: (combat?.playerHealth?.hull ?? 1) > 0,
    }),
    getCamWorld: () => camWorld,
    damageShip: (t, sh, h) => combat?.damageShip(t, sh, h),
    damagePlayer: (sh, h) => combat?.damagePlayer(sh, h),
    hitShield: (t, p, k) => combat?.hitShield(t, p, k),
    onBanner: (msg) => flashBanner(msg),
  });
  await combat.prepareAudio();

  axisLine = ax;
  colliderGroup = cg;
  if (axisLine) axisLine.visible = CONFIG.ship.debugNoseAxis;
  shipMetrics = metrics;
  if (exploration?.checkpoint && !otherRegion()) positionExplorationArrival();
  if (exploration) startSciencePanel();
  shipReady = true;
  el.banner.style.display = 'block';
  el.banner.textContent = '构建行星地形…';

  // 开局只初始化地球/月球/当前星球；其余天体在靠近时按需启动（省内存/省启动时间）
  const eager = new Set(['earth', 'moon', PLANET_KEY]);
  await Promise.all([...planets.entries()]
    .filter(([k]) => eager.has(k))
    .map(([k, p]) => p.init(k === PLANET_KEY ? 4 : 1)));
  await solarView.init();
  if (otherRegion()) {
    applyExplorationRegion(); positionExplorationArrival(); placeCamera();
  }
  planetReady = true;
  el.banner.style.display = 'none';
  buildStarMap();
  if (location.search.includes('starmap')) { smPanel.classList.remove('hidden'); smResize(); }
  window.shipAPI?.focusWindow?.();
  const tutorialEligible = shouldOfferTutorial({ interactive: !NO_INPUT, online: !!lanPeers, autoShip });
  document.querySelector('#pause-menu [data-tutorial]').hidden = !tutorialEligible;
  if (tutorialEligible) tutorial.offer();

  console.log('SHIP_READY ' + JSON.stringify({
    backend: backendName,
    reversedDepth: renderer.reversedDepthBuffer,
    ship: selected.id,
    classId: selected.classId,
    bboxRaw: metrics.rawSize,
    bboxScaled: metrics.scaledSize,
    longestAxisScaled: metrics.longestAxisScaled,
    scaleFactor: metrics.scaleFactor,
    noseAxis: metrics.noseAxis,
    colliders: metrics.colliders,
    planetRadius: R_PLANET,
    altitude: +env.altitude.toFixed(3),
    cameraDistance: CONFIG.planetScene.cameraDistance_m,
    vmax: CONFIG.throttle.Vmax_mps,
    phaserReload: selected.phaser.reload_s,
    fleet: others.map((d) => `${d.id}:${d.classId}`),
  }));

  window.__flight = {
    controller, env, planet, rig, CONFIG, keys, camera, scene, renderer, aiShips,
    autopilot, combat, npcCombat, playerDef, shipRoot, docking, setTimeScale,
    setRcsGear,
    getRcsGear: () => rcsGear,
    getVelHold: () => velHold,
    getVelSync: () => velSync,
    toggleVelSync,
    toggleCameraMode,
    getCameraMode: () => cameraMode,
    getLanRoster: () => lanPeers?.roster() ?? [],
    terrainDetailStats:()=>terrainDetail?.stats() ?? {starts:0,pending:0,resident:0},
    orbitalWeatherStats:()=>orbitalWeatherLayer?.stats() ?? {starts:0,frames:0,resident:0,worker:0},
    blackHoleExteriorStats:()=>blackHoleExterior?.stats() ?? {submitted:0,displayed:0,resident:false,visible:false},
  };
  window.__warpToggle = toggleWarp;      // 调试/巡检入口（--warpdemo）
  window.__warpState = () => ({ state: warpFx.state, fov: camera.fov, far: camera.far, scaleZ: +shipRoot.scale.z.toFixed(3) });
}

boot().catch((e) => {
  console.error('BOOT_FAIL', e?.stack || e?.message || e);
  const b = document.getElementById('hud-msg');
  if (b) { b.style.display = 'block'; b.textContent = 'BOOT FAILED: ' + (e?.message || e); }
});
