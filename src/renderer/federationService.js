// P0 Federation service exists only at the original Earth Spacedock in
// the local campaign. Read current flight state again on every request.
const EARTH_SPACEDOCK = 'earth-space-dock';
const statusText = {
  dock: '停靠地球轨道船坞后，才可免费维修舰体、补充护盾。',
  busy: '当前无法办理舰船服务，请先结束跃迁、引导或暂停。',
  ready: '地球轨道船坞 · 已就绪 · 不扣贡献',
  full: '舰体与护盾已满，无需服务。',
  unavailable: '暂无可用的舰船状态。',
  repaired: '已维修舰体并补满护盾 · 未消耗贡献',
};

export function federationServiceStatus({ exploration, online, blocked, docking, combat }) {
  if (!exploration || online) return 'unavailable';
  if (blocked || docking?.guide) return 'busy';
  const rel = docking?.docked;
  const target = rel?.targetId === EARTH_SPACEDOCK ? docking.entityById(EARTH_SPACEDOCK) : null;
  if (exploration.region !== 'sol' || !docking?.isDocked || !target || target.dead
      || target.def?.kind !== 'station' || target.def?.role !== 'friendly'
      || target.def?.classId !== EARTH_SPACEDOCK || target.bodyKey !== 'earth'
      || !Number.isInteger(rel.portIndex) || rel.portIndex < 0
      || !(rel.portIndex < (target.def.dockingPorts?.length ?? 0) || docking.isDockedInHangar)) return 'dock';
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
