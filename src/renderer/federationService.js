import { EARTH_DOCK_ID } from '../shared/exploration/engineering.js';

// P0 Federation service exists only at the original Earth Spacedock in
// the local campaign. Read current flight state again on every request.
const EARTH_SPACEDOCK = EARTH_DOCK_ID;
const statusText = {
  dock: '停靠地球轨道船坞后，才可免费维修舰体、补充护盾。',
  busy: '当前无法办理舰船服务，请先结束跃迁、引导或暂停。',
  ready: '地球轨道船坞 · 已就绪 · 不扣贡献',
  full: '舰体与护盾已满，无需服务。',
  unavailable: '暂无可用的舰船状态。',
  repaired: '已维修舰体并补满护盾 · 未消耗贡献',
};

export function isFederationSpacedock(target) {
  return !!target && target.id===EARTH_SPACEDOCK && !target.dead
    && target.def?.kind==='station' && target.def?.role==='friendly'
    && target.def?.classId===EARTH_SPACEDOCK && target.bodyKey==='earth';
}

// Selection aid only. It neither requests a berth nor arms the autopilot.
export function federationMapGuide({exploration,online,blocked,docking}, ships) {
  if (!exploration || online) return {state:'unavailable',index:-1};
  if (exploration.region!=='sol') return {state:'return',index:-1};
  if (blocked || docking?.guide || docking?.isApproaching) return {state:'busy',index:-1};
  const index=ships.findIndex(isFederationSpacedock);
  return index<0 ? {state:'unavailable',index:-1} : {state:'ready',index};
}

export function federationApproachStage(context, ship, position, detectionRadius) {
  if (!isFederationSpacedock(ship) || !Array.isArray(ship.pos) || !Array.isArray(position)
      || !Number.isFinite(detectionRadius) || detectionRadius<=0) return 'far';
  if (federationDockStatus(context)==='ready') return 'berthed';
  const distance=Math.hypot(...ship.pos.map((n,i)=>n-position[i]));
  if (distance<=detectionRadius) return 'in-range';
  // Guidance only. Keep both propulsion and berth allocation with the existing controls.
  return distance <= Math.max(12000,(Number(ship.def.length_m)||300)*8)+5000 ? 'rendezvous' : 'far';
}

export function federationDockStatus({ exploration, online, blocked, docking }) {
  if (!exploration || online) return 'unavailable';
  if (blocked || docking?.guide) return 'busy';
  const rel = docking?.docked;
  const target = rel?.targetId === EARTH_SPACEDOCK ? docking.entityById(EARTH_SPACEDOCK) : null;
  if (exploration.region !== 'sol' || !docking?.isDocked || !isFederationSpacedock(target)
      || !Number.isInteger(rel.portIndex) || rel.portIndex < 0
      || !(rel.portIndex < (target.def.dockingPorts?.length ?? 0) || docking.isDockedInHangar)) return 'dock';
  return 'ready';
}

export function federationServiceStatus(context) {
  const dock = federationDockStatus(context);
  if (dock !== 'ready') return dock;
  const {combat}=context;
  const health = combat?.playerHealth, max = combat?.playerMaxHealth;
  if (![health?.hull,health?.shield,max?.hull,max?.shield].every(Number.isFinite)
      || health.hull < 0 || health.shield < 0 || max.hull <= 0 || max.shield < 0
      || health.hull > max.hull || health.shield > max.shield) return 'unavailable';
  return health.hull === max.hull && health.shield === max.shield ? 'full' : 'ready';
}

export function requestFederationService(context) {
  const state = federationServiceStatus(context);
  if (state !== 'ready') return state;
  context.combat.restoreAtSpacedock();
  return 'repaired';
}

export function mountFederationService({ button, feedback, context }) {
  let completed = false;
  const render = result => {
    const status = federationServiceStatus(context());
    if (result === 'repaired') completed = true;
    if (status !== 'full') completed = false;
    button.disabled = status !== 'ready';
    const text = statusText[completed ? 'repaired' : result ?? status];
    if (feedback.textContent !== text) feedback.textContent = text;
  };
  button.addEventListener('click', () => render(requestFederationService(context())));
  return render;
}
