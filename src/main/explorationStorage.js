import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { replaceJson } from './worldStorage.js';
import { inScienceRange } from '../shared/exploration/scienceRange.js';

import { GENERATOR_VERSION, validNamespace, validSeed, surveySite, siteInRange, neighborSystem, planetSurveyRange } from '../shared/exploration/generator.js';

const STAGE = 'moon-orbital-survey';
const REWARD = 12;
const VERSION = 2;
const NEIGHBOR_REWARD = 24;

function validateTraining(state) {
  const hasScan = state?.surveyed === true;
  const entry = state?.ledger?.[0];
  if (!validNamespace(state?.campaignId)
      || typeof state.surveyed !== 'boolean' || !Array.isArray(state.ledger)
      || state.ledger.length > 1
      || (hasScan !== (state.checkpoint !== null))
      || (entry && (!hasScan || entry.id !== STAGE || entry.amount !== REWARD))
      || (state.ledger.length && !entry)
      || (state.checkpoint !== null && !inScienceRange(entry ? 'earth' : 'moon', state.checkpoint))) {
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
  if (state.transit != null) {
    const t = state.transit;
    const expected = t.region === 'sol' ? system?.homeArrival
      : t.region === system?.id ? system?.arrival : null;
    if (!expected || !Array.isArray(t.checkpoint) || t.checkpoint.length !== 3
        || !t.checkpoint.every((x,i)=>x === expected[i])) {
      throw new Error('探索跃迁档案无效；数据未覆盖。');
    }
  }
  if (state.fieldwork != null) {
    const f = state.fieldwork;
    if (!state.transit || f.id !== system?.planet.id || !planetSurveyRange(system?.planet,f.location)
        || (f.receipt !== null && (f.receipt?.id !== f.id || f.receipt?.amount !== NEIGHBOR_REWARD
          || !inScienceRange('earth', f.receipt?.location)))) {
      throw new Error('邻星系科研档案无效；数据未覆盖。');
    }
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
const projection = state => ({
  surveyed: state.surveyed,
  uploaded: state.ledger.length > 0,
  lifetime: state.ledger.reduce((sum, entry) => sum + entry.amount, 0) + (state.fieldwork?.receipt?.amount ?? 0),
  checkpoint: state.transit?.checkpoint ?? state.trail?.checkpoint ?? state.checkpoint,
  region: state.transit?.region ?? 'sol',
  neighbor: state.trail ? neighborSystem(state.universe) : null,
  fieldwork: state.fieldwork ? {id:state.fieldwork.id,uploaded:!!state.fieldwork.receipt} : null,
  universe: state.universe,
  site: state.ledger.length ? { ...surveySite(state.universe),
    signature: state.trail ? surveySite(state.universe).signature : null } : null,
  siteSurveyed: state.trail !== null,
});

export function createExplorationStore(userDir, { write = replaceJson } = {}) {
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
      if (!inScienceRange('earth', p)) throw new Error('请先返回地球联邦中继覆盖范围。');
      state.ledger.push({ id: STAGE, amount: REWARD });
      state.checkpoint = p.slice();
    } else if (action === 'scan-site') {
      if (!state.ledger.length || !siteInRange(surveySite(state.universe), p)) {
        throw new Error('请在深空信号覆盖范围内完成扫描。');
      }
      if (state.trail) return projection(state);
      state.trail = { id: surveySite(state.universe).id, checkpoint: p.slice() };
    } else if (action === 'jump-out' || action === 'jump-home') {
      if (!state.trail) throw new Error('请先完成深空信号调查。');
      const system = neighborSystem(state.universe);
      const outbound = action === 'jump-out';
      const region = state.transit?.region ?? 'sol';
      if (region !== (outbound ? 'sol' : system.id)
          || !siteInRange(outbound ? system.departure : system.returnGate, p)) {
        throw new Error('船不在当前星系的跃迁航点。');
      }
      state.transit = {region:outbound ? system.id : 'sol',
        checkpoint:outbound ? system.arrival : system.homeArrival};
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
      if (state.transit?.region !== 'sol' || !inScienceRange('earth',p)) {
        throw new Error('请先返回太阳系地球联邦中继覆盖范围。');
      }
      state.fieldwork.receipt = {id:state.fieldwork.id,amount:NEIGHBOR_REWARD,location:p.slice()};
    } else {
      throw new Error('未知探索指令。');
    }
    write(file, validateV2(state));
    return projection(state);
  }
  return { open, execute };
}
