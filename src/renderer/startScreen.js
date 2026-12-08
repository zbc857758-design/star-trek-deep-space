// 开始界面：读取 ships/ 目录中的飞船，选择一艘进入游戏
import { normalizeShipDef, mergeShipInstance } from '../shared/ship/shipConfig.js';
import { placementOf, defaultOrbitKm, nearestBodyKeyHelio } from '../shared/scenario/scenario.js';
import { SOLAR_BY_KEY } from '../shared/solar/solarBodies.js';
import { mountReleaseUpdatePanel } from './settings/releaseUpdatePanel.js';

import { MODEL_FREE_FLIGHT } from '../shared/ship/modelFreeFlight.js';
import { factionBadge } from './settings/factionBadge.js';
const planetName = (key) => SOLAR_BY_KEY[key]?.name?.split(' ')[0] ?? String(key ?? '地球');

/** 是否已在场景编辑器里部署（有轨道/定点/巡逻/停靠才算） */
export function isDeployedDef(def) {
  return !!(def?.dockedTo || def?.orbit || def?.fixed || def?.patrol);
}

/** 该飞船部署在哪颗星球：轨道/星球旁定点直接用 bodyKey，深空/巡逻按最近星球算 */
function placementPlanet(def, byId, depth = 0) {
  if (depth > 4) return 'earth';
  if (def.dockedTo) {
    const t = byId?.get(def.dockedTo.targetId);
    return t ? placementPlanet(t, byId, depth + 1) : 'earth';
  }
  const p = placementOf(def);
  if (p === 'patrol') {
    const wp = def.patrol?.waypoints_helio_m?.[0];
    return wp ? nearestBodyKeyHelio(wp) : 'earth';
  }
  if (p === 'fixed') {
    if (def.fixed?.bodyKey) return def.fixed.bodyKey;
    const pos = def.fixed?.position_helio_m;
    return pos ? nearestBodyKeyHelio(pos) : 'earth';
  }
  return def.orbit?.bodyKey ?? 'earth';
}

function placementText(def, byId) {
  const explicit = !!(def.dockedTo || def.orbit || def.fixed || def.patrol);
  if (!explicit) return '地球 · 地面起飞（未部署到场景）';
  const p = placementOf(def);
  const planet = planetName(placementPlanet(def, byId));
  if (def.dockedTo) {
    const t = byId?.get(def.dockedTo.targetId);
    return `${planet} · 停靠 ${t?.shortName ?? t?.name ?? def.dockedTo.targetId}`;
  }
  if (p === 'patrol') return `${planet}附近 · 曲速巡逻`;
  if (p === 'fixed') {
    return def.fixed?.bodyKey ? `${planet}附近 · 定点` : `深空定点 · 最近 ${planet}`;
  }
  const key = def.orbit?.bodyKey ?? 'earth';
  const alt = Math.round((def.orbit?.alt_m ?? defaultOrbitKm(key) * 1000) / 1000);
  if (def.orbit?.aboveStart) return `${planet}上方定点 · ${alt} km`;
  const dir = def.orbit?.direction === 'retrograde' ? '逆向' : '正向';
  return `${planet}轨道 · ${alt} km · ${dir}`;
}

/** 读取飞船列表：Electron 下走 IPC（能扫描目录），浏览器下走 manifest */
export async function loadShipCatalog() {
  try {
    if (window.shipAPI?.listShips) {
      const r = await window.shipAPI.listShips();
      if (r?.ok && Array.isArray(r.ships)) {
        return r.ships.map(normalizeShipDef);
      }
    }
  } catch (e) {
    console.warn('SHIP_LIST_IPC_FAIL ' + (e?.message || e));
  }
  try {
    const idx = await fetch('app://bundle/ships/index.json').then((r) => r.json());
    const classes = new Map();
    const defs = [];
    for (const inst of (idx.ships || [])) {
      const item = typeof inst === 'string' ? { id: inst, classId: inst } : inst;
      const classId = item.classId || item.id;
      try {
        if (!classes.has(classId)) {
          classes.set(classId, await fetch(`app://bundle/ships/${encodeURIComponent(classId)}/ship.json`).then((r) => r.json()));
        }
        defs.push(mergeShipInstance(classes.get(classId), item));
      } catch (e) {
        console.warn('SHIP_JSON_FAIL ' + classId + ' :: ' + (e?.message || e));
      }
    }
    return defs;
  } catch (e) {
    console.warn('SHIP_MANIFEST_FAIL ' + (e?.message || e));
    return [];
  }
}

function cardHtml(def, byId) {
  const faction=factionBadge(def);
  return `
    <div class="ss-name">${def.shortName ?? def.name}</div>
    <div class="ss-place">${placementText(def, byId)}</div>
    <div class="ss-meta">
      <span>${def.class}</span>
      <span class="faction-badge" data-faction="${faction.key}">${faction.label}</span>
      <span class="ss-role">${def.playable ? '可驾驶' : '不可驾驶'}</span>
    </div>
  `;
}

/**
 * 显示开始界面。返回选中的飞船配置。
 * auto：测试/命令行跳过的自动选择（传 id 或 true）。
 */
export function presentStartScreen(defs, { auto = null, onExploration = null } = {}) {
  // 不再按“角色”筛选：每一艘飞船都可以驾驶，也不再限定为友军/敌军
  return new Promise((resolve) => {
    const root = document.getElementById('start-screen');
    const list = document.getElementById('ss-list');
    const hint = document.getElementById('ss-hint');
    const startBtn = document.getElementById('ss-start');
    const explorationBtn = document.getElementById('ss-exploration');
    const freeExplorer=document.getElementById('ss-free-exploration');
    const editBtn = document.getElementById('ss-edit');
    const deleteBtn = document.getElementById('ss-delete');
    const newShipBtn = document.getElementById('ss-new-ship');
    const sceneEditorBtn = document.getElementById('ss-scene-editor');
    const openShipsBtn = document.getElementById('ss-open-ships');
    const refreshBtn = document.getElementById('ss-refresh');
    // 世界（场景）选择
    const worldSelect = document.getElementById('ss-world-select');
    const worldNewBtn = document.getElementById('ss-world-new');
    const worldRenameBtn = document.getElementById('ss-world-rename');
    const worldCreate = document.getElementById('ss-world-create');
    const worldNameInput = document.getElementById('ss-world-name');
    const worldBlankBtn = document.getElementById('ss-world-blank');
    const worldCopyBtn = document.getElementById('ss-world-copy');
    const worldNameSaveBtn = document.getElementById('ss-world-name-save');
    const worldCancelBtn = document.getElementById('ss-world-cancel');
    const worldApi = !!(window.shipAPI?.worldsList && window.shipAPI?.worldsCreate
      && window.shipAPI?.worldsActivate && window.shipAPI?.worldsRename);
    const titleScreen = document.getElementById('title-screen');
    const selectionScreen = document.getElementById('ship-selection');
    const titleSolo = document.getElementById('title-solo');
    const titleLan = document.getElementById('title-lan');
    const titleBack = document.getElementById('ss-title-back');
    const roomPanel = document.getElementById('ss-lan');
    const roomAddress = document.getElementById('ss-lan-url');
    const roomCode = document.getElementById('ss-lan-code');
    const roomStatus = document.getElementById('ss-lan-status');
    const roomButtons = Object.fromEntries(['host','join','solo'].map(id=>[id,document.getElementById('ss-lan-'+id)]));
    let roomBusy = false, roomActive = false;
    let worlds = [];
    let activeWorldId = '';
    let shipsDir = '';

    if (!root || !list) {
      // 没有开始界面 DOM（旧页面）：直接选第一艘可玩船
      resolve(defs[0] ?? null);
      return;
    }

    let available = defs.filter(isDeployedDef);
    // 显式 ?ship=id 仍允许（巡检/调试）；正常进入只从“已部署”的单位里选
    if (auto===true && !available.length) { resolve(MODEL_FREE_FLIGHT); return; }
    const autoId = auto === true
      ? (available.find((d) => d.playable)?.id ?? available[0]?.id)
      : auto;
    if (autoId) {
      const hit = defs.find((d) => d.id === autoId) ?? available[0] ?? MODEL_FREE_FLIGHT;
      root.style.display = 'none';
      resolve(hit);
      return;
    }

    let selected = available.find((d) => d.playable) ?? available[0] ?? null;
    let cards = [];
    let byId = new Map(defs.map((d) => [d.id, d]));

    const syncButtons = () => {
      startBtn.disabled = roomBusy || (roomActive && !selected?.playable);
      if (explorationBtn) explorationBtn.disabled = roomBusy || roomActive;
      if(freeExplorer)freeExplorer.disabled=roomBusy||roomActive;
      if (worldApi && worldSelect) worldSelect.disabled = roomBusy || roomActive || !worlds.length;
      if (worldNewBtn) worldNewBtn.disabled = roomBusy || roomActive;
      if (worldRenameBtn) worldRenameBtn.disabled = roomBusy || roomActive;
      editBtn.disabled = roomBusy || roomActive || !selected;
      deleteBtn.disabled = roomBusy || roomActive || !selected;
      if (newShipBtn) newShipBtn.disabled = roomBusy || roomActive;
      if (sceneEditorBtn) sceneEditorBtn.disabled = roomBusy || roomActive;
    };

    const render = () => {
      list.innerHTML = '';
      cards = [];
      byId = new Map(defs.map((d) => [d.id, d]));
      available = defs.filter(isDeployedDef);
      if (!defs.length) {
        selected = null;
        list.innerHTML = '<div class="ss-empty">本版不附舰模，可直接进入自由探索。若要显示舰体，请用「制作新飞船」导入自己的模型。</div>';
        hint.textContent = '当前以无舰模视角飞行';
        syncButtons();
        return;
      }
      if (!available.length) {
        selected = null;
        list.innerHTML = `<div class="ss-empty">场景里还没有部署可驾驶单位<br/>请先打开「场景编辑器」，把飞船/空间站放到星球轨道、定点或停靠位置。</div>`;
        hint.textContent = '可无舰模飞行；如需驾驶导入的舰船，请在场景编辑器部署。';
        syncButtons();
        return;
      }
      if (!available.some((d) => d.id === selected?.id)) {
        selected = available.find((d) => d.playable) ?? available[0] ?? null;
      }
      for (const def of available) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'ss-card' + (selected?.id === def.id ? ' on' : '');
        card.innerHTML = cardHtml(def, byId);
        card.addEventListener('click', () => {
          selected = def;
          for (const c of cards) c.classList.toggle('on', c === card);
          syncButtons();
          hint.textContent = def.playable ? `已选择 ${def.name}` : `${def.name} 未标记为可驾驶`;
        });
        card.addEventListener('dblclick', () => { if (def.playable) enter(); });
        list.appendChild(card);
        cards.push(card);
      }
      hint.textContent = selected ? `已选择 ${selected.name}` : '请选择一艘飞船';
      syncButtons();
    };

    const enter = async () => {
      if (roomBusy || (roomActive && !selected?.playable)) return;
      if (roomActive) {
        roomBusy = true;
        syncButtons();
        let valid = false;
        try { valid = await window.shipAPI.lanEnabled(); }
        catch { /* keep the start screen open */ }
        roomBusy = false;
        if (!valid) {
          roomStatus.textContent = '场景已变动，请返回单人再重新开房或加入。';
          syncButtons();
          return;
        }
      }
      root.style.display = 'none';
      window.removeEventListener('focus', onFocus);
      window.shipAPI?.focusWindow?.();
      resolve(selected?.playable ? selected : MODEL_FREE_FLIGHT);
    };
    const onFocus = () => { /* 编辑器保存后返回：刷新列表与各世界单位数 */ refresh(); refreshWorlds(); };

    async function refresh() {
      if (!root || root.style.display === 'none') return;
      defs = await loadShipCatalog();
      available = defs.filter(isDeployedDef);
      if (!available.some((d) => d.id === selected?.id)) {
        selected = available.find((d) => d.playable) ?? available[0] ?? null;
      }
      render();
    }

    const openEditor = async (classId = null) => {
      if (window.shipAPI?.openEditor) {
        const r = await window.shipAPI.openEditor(classId ?? undefined);
        if (!r?.ok) hint.textContent = '编辑器打开失败：' + (r?.error || '未知错误');
      } else {
        hint.textContent = '编辑器只能在 Electron 桌面版中打开';
      }
    };

    const removeSelected = async () => {
      if (!selected) return;
      if (!window.shipAPI?.deleteShip) { hint.textContent = '只能在 Electron 桌面版中删除'; return; }
      const name = selected.name;
      startBtn.disabled = true;
      editBtn.disabled = true;
      deleteBtn.disabled = true;
      const r = await window.shipAPI.deleteShip({ id: selected.id, classId: selected.classId, name });
      if (r?.ok) {
        hint.textContent = `已删除 ${name}`;
        await refresh();
      } else if (!r?.canceled) {
        hint.textContent = '删除失败：' + (r?.error || '未知错误');
        syncButtons();
      }
    };

    // ---------------- 世界（一个世界 = 一整套完整场景）
    async function refreshWorlds() {
      if (!worldApi || !worldSelect) return;
      const r = await window.shipAPI.worldsList();
      if (!r?.ok) { hint.textContent = '读取世界列表失败：' + (r?.error || '未知错误'); return; }
      worlds = r.worlds || [];
      activeWorldId = r.activeWorldId;
      worldSelect.innerHTML = '';
      for (const w of worlds) {
        const opt = document.createElement('option');
        opt.value = w.id;
        opt.textContent = `${w.name} · ${w.count} 个单位`;
        opt.selected = w.id === activeWorldId;
        worldSelect.appendChild(opt);
      }
      worldSelect.disabled = roomBusy || roomActive || !worlds.length;
    }

    function openWorldPanel(mode) {
      if (!worldCreate) return;
      worldCreate.classList.remove('hidden');
      worldBlankBtn.classList.toggle('hidden', mode !== 'create');
      worldCopyBtn.classList.toggle('hidden', mode !== 'create');
      worldNameSaveBtn.classList.toggle('hidden', mode !== 'rename');
      const cur = worlds.find((w) => w.id === activeWorldId);
      worldNameInput.value = mode === 'rename' ? (cur?.name ?? '') : '';
      worldNameInput.placeholder = mode === 'rename'
        ? '新的世界名称'
        : '世界名称，例如：世界二 · 联邦边境';
      worldNameInput.focus();
      worldNameInput.select();
    }

    /** 新建世界：copy=true 复制当前世界（在基础上改），false 从零创建 */
    async function createWorld(copy) {
      if (!worldApi) return;
      const name = String(worldNameInput.value || '').trim();
      if (!name) { hint.textContent = '请先给新世界起个名字'; worldNameInput.focus(); return; }
      worldBlankBtn.disabled = true;
      worldCopyBtn.disabled = true;
      const r = await window.shipAPI.worldsCreate({ name, copyFrom: copy ? activeWorldId : null });
      worldBlankBtn.disabled = false;
      worldCopyBtn.disabled = false;
      if (!r?.ok) { hint.textContent = '新建世界失败：' + (r?.error || '未知错误'); return; }
      worldCreate.classList.add('hidden');
      activeWorldId = r.activeWorldId;
      await refresh();
      await refreshWorlds();
      hint.textContent = copy
        ? `已复制原世界 →「${name}」；可在场景编辑器里继续修改`
        : `已创建空白世界「${name}」；请用场景编辑器部署单位`;
    }

    async function renameWorld() {
      if (!worldApi) return;
      const name = String(worldNameInput.value || '').trim();
      if (!name) { hint.textContent = '世界名称不能为空'; worldNameInput.focus(); return; }
      const r = await window.shipAPI.worldsRename({ id: activeWorldId, name });
      if (!r?.ok) { hint.textContent = '改名失败：' + (r?.error || '未知错误'); return; }
      worldCreate.classList.add('hidden');
      await refreshWorlds();
      hint.textContent = `当前世界已命名为「${name}」`;
    }

    async function switchWorld(id) {
      if (!worldApi || !id || id === activeWorldId) return;
      worldSelect.disabled = true;
      const r = await window.shipAPI.worldsActivate(id);
      worldSelect.disabled = false;
      if (!r?.ok) {
        hint.textContent = '切换世界失败：' + (r?.error || '未知错误');
        await refreshWorlds();
        return;
      }
      activeWorldId = r.activeWorldId;
      await refresh();
      await refreshWorlds();
      hint.textContent = `已进入「${r.world?.name ?? id}」· 原世界已保存`;
    }

    worldSelect?.addEventListener('change', () => switchWorld(worldSelect.value));
    worldNewBtn?.addEventListener('click', () => openWorldPanel('create'));
    worldRenameBtn?.addEventListener('click', () => openWorldPanel('rename'));
    worldBlankBtn?.addEventListener('click', () => createWorld(false));
    worldCopyBtn?.addEventListener('click', () => createWorld(true));
    worldNameSaveBtn?.addEventListener('click', renameWorld);
    worldCancelBtn?.addEventListener('click', () => worldCreate?.classList.add('hidden'));

    if (roomPanel && window.shipAPI?.lanConfigure) {
      roomPanel.hidden = false;
      for (const [mode, button] of Object.entries(roomButtons)) button.addEventListener('click', async () => {
        if (roomBusy || (roomActive && mode !== 'solo')) return;
        roomBusy = true;
        roomStatus.textContent = '正在准备联机…';
        syncButtons();
        for (const b of Object.values(roomButtons)) b.disabled = true;
        try {
          const result = await window.shipAPI.lanConfigure({mode,url:roomAddress.value.trim(),code:roomCode.value.trim().toLowerCase()});
          if (!result?.ok) {
            roomStatus.textContent = result?.error ?? '联机设置失败';
          } else {
            roomActive = mode !== 'solo';
            if (mode === 'host') {
              roomAddress.value = result.url;
              roomCode.value = result.code;
              roomStatus.textContent = '房间已开。把地址和口令填进本机另一窗口，双方各自选船出发。';
            } else {
              roomStatus.textContent = roomActive ? '已加入房间 · 选船出发' : '当前为单人模式';
            }
          }
        } catch { roomStatus.textContent = '联机设置失败'; }
        finally {
          roomBusy = false;
          roomButtons.host.disabled = roomButtons.join.disabled = roomActive;
          roomButtons.solo.disabled = !roomActive;
          syncButtons();
        }
      });
      roomButtons.solo.disabled = true;
    }

    if (explorationBtn && onExploration && window.shipAPI?.explorationOpen) {
      const open=(button,mode)=>{if(!button)return;button.hidden=false;
        button.addEventListener('click',async()=>{
          if(roomBusy||roomActive)return;
          const preferred=mode==='free-roam'? selected : available.find(d=>d.id==='enterprise-d'&&d.playable) ?? selected;
          const ship=preferred?.playable ? preferred : MODEL_FREE_FLIGHT;
          roomBusy=true;syncButtons();
          try {
            const opened=await window.shipAPI.explorationOpen(mode);
            if(!opened?.ok){hint.textContent=opened?.error??'无法打开探索档';return;}
            onExploration(opened.state);root.style.display='none';
            window.removeEventListener('focus',onFocus);window.shipAPI?.focusWindow?.();resolve(ship);
          }catch{hint.textContent='无法打开探索档';}
          finally{roomBusy=false;syncButtons();}
        });
      };
      open(explorationBtn,undefined);
      open(freeExplorer,'free-roam');
    }

    const showSelection = (online = false) => {
      titleScreen.hidden = true;
      selectionScreen.hidden = false;
      if (roomPanel && window.shipAPI?.lanConfigure) {
        roomPanel.hidden = !online && !roomActive;
        roomPanel.open = online || roomActive;
      }
      if (online) roomAddress?.focus();
      else (list.querySelector('.ss-card.on') ?? titleBack).focus();
    };
    titleSolo?.addEventListener('click', () => showSelection());
    if (titleLan && window.shipAPI?.lanConfigure) {
      titleLan.hidden = false;
      titleLan.addEventListener('click', () => showSelection(true));
    }
    titleBack?.addEventListener('click', async () => {
      if (roomBusy) return;
      if (roomActive) {
        roomBusy = true;
        syncButtons();
        try {
          const result = await window.shipAPI.lanConfigure({mode:'solo'});
          if (!result?.ok) { roomStatus.textContent = '未能断开联机，请重试。'; return; }
          roomActive = false;
          roomAddress.value = roomCode.value = '';
          roomStatus.textContent = '当前为单人模式';
          roomButtons.host.disabled = roomButtons.join.disabled = false;
          roomButtons.solo.disabled = true;
        } catch { roomStatus.textContent = '未能断开联机，请重试。'; return; }
        finally { roomBusy = false; syncButtons(); }
      }
      selectionScreen.hidden = true;
      titleScreen.hidden = false;
      titleSolo.focus();
    });
    startBtn.addEventListener('click', enter);
    refreshBtn.addEventListener('click', refresh);
    openShipsBtn?.addEventListener('click', async () => {
      if (!window.shipAPI?.openShipsFolder) { hint.textContent = '只能在 Electron 桌面版中打开'; return; }
      await window.shipAPI.openShipsFolder();
    });
    editBtn.addEventListener('click', () => { if (selected) openEditor(selected.classId); });
    deleteBtn.addEventListener('click', removeSelected);
    newShipBtn?.addEventListener('click', () => openEditor(null));
    sceneEditorBtn?.addEventListener('click', async () => {
      if (!window.shipAPI?.openSceneEditor) {
        hint.textContent = '场景编辑器只能在 Electron 桌面版中打开';
        return;
      }
      const r = await window.shipAPI.openSceneEditor();
      if (!r?.ok) hint.textContent = '场景编辑器打开失败：' + (r?.error || '未知错误');
    });
    window.addEventListener('focus', onFocus);

    if (worldApi) {
      refreshWorlds();
    } else {
      // 浏览器模式没有世界管理：隐藏世界栏
      const bar = root.querySelector('.ss-world');
      if (bar) bar.style.display = 'none';
      if (worldCreate) worldCreate.style.display = 'none';
    }
    if (window.shipAPI?.getShipsDir) {
      window.shipAPI.getShipsDir()
        .then((r) => { if (r?.ok) { shipsDir = r.dir; render(); } })
        .catch(() => { /* 浏览器模式没有目录 */ });
    }
    render();
    root.style.display = '';
    titleSolo?.focus();
    void mountReleaseUpdatePanel().catch(() => {});
  });
}
