import { CONFIG, warpSpeed } from '../shared/config.js';

const fmtKm = (m) => (m >= 1e6 ? `${(m / 1e6).toFixed(2)} Mm` : `${(m / 1e3).toFixed(0)} km`);
const fmtSpeed = (v) => {
  const a = Math.abs(v);
  if (a >= 1e6) return `${(a / 1e3).toLocaleString('en-US', { maximumFractionDigits: 0 })} km/s`;
  if (a >= 1e3) return `${(a / 1e3).toFixed(2)} km/s`;
  return `${a.toFixed(0)} m/s`;
};

export function parseWarpFactor(text){
  const input=String(text).trim();
  if(!/^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(input))return null;
  const value=Number(input.replace(',','.'));
  return Number.isFinite(value)?value:null;
}

export class OpsMenu {
  /**
   * @param {object} opts
   * @param {HTMLElement} opts.root 菜单容器
   * @param {object} opts.actions 动作集合（见 main.js 装配处）
   * @param {() => object} opts.state 只读状态快照
   */
  constructor({ root, actions, state }) {
    this.root = root;
    this.actions = actions;
    this.state = state;
    this.stack = ['main'];
    this.input = null;
    this.domKey = '';
    this.noteNode = null;
    this.nativeInput = null;
    this.el = {
      crumb: root.querySelector('#ops-crumb'),
      items: root.querySelector('#ops-items'),
      foot: root.querySelector('#ops-foot'),
      quickWarp: root.querySelector('#quick-warp'),
    };
    this.el.quickWarp?.addEventListener('click',()=>{
      this.input=null;
      this.stack=this.pageId==='warp'?['main']:['main','engine','warp'];
      this.render();
    });
    this.render();
  }

  _openInput(item) {
    this.input={item,raw:item.input.native?String(this.state().warpFactor):''};
    this.render();
  }

  get pageId() { return this.stack[this.stack.length - 1]; }
  get inInput() { return !!this.input; }

  /** 键盘入口：返回 true 表示本次按键已被菜单消费 */
  handleKey(k) {
    if (this.input) {
      if(this.input.item.input.native)return false;
      if (k >= '0' && k <= '9' && k.length === 1) { this.input.raw += k; this.render(); return true; }
      if (k === 'backspace') { this.input.raw = this.input.raw.slice(0, -1); this.render(); return true; }
      if (k === 'enter') { this._commit(); return true; }
      if (k === 'escape') { this.input = null; this.render(); return true; }
      return false;      // 其余按键（飞行键、Z 曲速）照常生效
    }
    if (k < '0' || k > '9' || k.length !== 1) return false;
    // 数字键一律归菜单所有，避免落到游戏快捷键
    if (k === '0') {
      if (this.stack.length > 1) { this.stack.pop(); this.render(); }
      return true;
    }
    const page = this._pages(this.state())[this.pageId];
    const item = page.items.find((it) => it.k === k);
    if (!item) return true;
    this._activate(item);
    return true;
  }
  _activate(item) {
    if (typeof item.to === 'function') {
      const to = item.to();
      if (to) this.stack.push(to);
    } else if (item.to) this.stack.push(item.to);
    else if (item.input) return this._openInput(item);
    else item.run?.();
    this.render();
  }

  _warpField(wrap){
    if(this.nativeInput?.isConnected)return;
    this.domKey='';
    const form=document.createElement('form');
    form.className='ops-form';
    const label=document.createElement('label');
    label.textContent='曲速因子';
    const field=document.createElement('input');
    field.type='text'; field.inputMode='decimal'; field.autocomplete='off';
    field.spellcheck=false;field.maxLength=10;
    field.value=this.input.raw;field.placeholder='5.5';field.setAttribute('aria-describedby','ops-warp-help');
    label.append(field);
    const save=document.createElement('button');
    save.type='submit';save.textContent='保存';
    const cancel=document.createElement('button');
    cancel.type='button';cancel.textContent='取消';
    const hint=document.createElement('output');hint.id='ops-warp-help';
    const {minFactor,maxFactor}=CONFIG.warp;
    const update=()=>{
      this.input.raw=field.value;
      const value=this._parse();
      const valid=value!==null&&value>=minFactor&&value<=maxFactor;
      save.disabled=!valid;
      field.setAttribute('aria-invalid',String(!valid&&field.value.trim()!==''));
      hint.textContent=valid?`约 ${fmtSpeed(warpSpeed(value))}`:`请输入 ${minFactor}–${maxFactor}，例如 5.5`;
    };
    const close=()=>{this.input=null;this.render();this.el.quickWarp?.focus();};
    const submit=()=>{if(save.disabled)return;this._commit();this.el.quickWarp?.focus();};
    form.addEventListener('submit',event=>{event.preventDefault();submit();});
    cancel.addEventListener('click',close);
    form.addEventListener('keydown',event=>{
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}
      else if(event.key==='Enter'&&event.target===field&&!event.isComposing){event.preventDefault();event.stopPropagation();submit();}
    });
    form.addEventListener('input',update);
    form.append(label,save,cancel,hint);
    wrap.replaceChildren(form);
    this.nativeInput=field;
    update();
    field.focus();field.select();
  }

  /** 每帧刷新（低频）：状态标记 / 读数 */
  render() {
    const s = this.state();
    const pages = this._pages(s);
    const page = pages[this.pageId];
    // 顶部通栏：面包屑 + 横向排列的数字项
    this.el.crumb.textContent = this.stack.map((id) => pages[id].title).join(' › ');

    const wrap = this.el.items;
    const quick=this.el.quickWarp;
    if(quick){
      const title=`曲速 ${s.warpFactor}`;
      if(quick.textContent!==title)quick.textContent=title;
      quick.setAttribute('aria-pressed',String(this.pageId==='warp'));
    }
    if(this.input?.item.input.native){
      this._warpField(wrap);
      this.el.foot.textContent='输入小数 · Enter 保存';
      return;
    }
    this.nativeInput=null;
    if (this.input) {
      this.domKey='';
      wrap.textContent = '';
      const it = this.input.item;
      const row = document.createElement('div');
      row.className = 'ops-item input';
      const k = document.createElement('b');
      k.textContent = it.k;
      const t = document.createElement('span');
      t.textContent = it.input.label;
      const v = document.createElement('em');
      const raw = this.input.raw;
      const num = this._parse();
      v.textContent = raw
        ? `${raw}${it.input.mode === 'decimal' ? '  →  ' + (num ?? '') : ''}`
        : (it.input.def != null ? `默认 ${it.input.def}` : '—');
      row.append(k, t, v);
      wrap.appendChild(row);
      if (it.input.mode === 'decimal' && num) {
        const hint = document.createElement('div');
        hint.className = 'ops-hint';
        hint.textContent = `WARP ${num} · ${fmtSpeed(warpSpeed(num))}`;
        wrap.appendChild(hint);
      }
      this.el.foot.textContent = `数字录入 · ⌫ 删除 · Enter ${it.input.confirm ?? '确认'} · Esc 取消`;
      return;
    }

    const key=JSON.stringify([this.pageId,page.items.map(it=>[it.k,it.label,!!it.on,!!it.disabled])]);
    if(key===this.domKey){
      if(this.noteNode&&this.noteNode.textContent!==page.note)this.noteNode.textContent=page.note??'';
      return;
    }
    this.domKey=key;
    wrap.textContent = '';
    for (const it of page.items) {
      const row = document.createElement('button');
      row.type='button';
      row.disabled=!!it.disabled;
      row.dataset.opsKey=it.k;
      row.addEventListener('click',()=>this.handleKey(it.k));
      row.className = 'ops-item' + (it.on ? ' on' : '');
      const k = document.createElement('b');
      k.textContent = it.k;
      const t = document.createElement('span');
      t.textContent = it.label;
      row.append(k, t);
      wrap.appendChild(row);
    }
    this.noteNode=null;
    if (page.note) {
      const note = document.createElement('div');
      note.className = 'ops-note';
      note.textContent = page.note;
      this.noteNode=note;
      wrap.appendChild(note);
    }
    this.el.foot.textContent = this.stack.length > 1 ? '0 = 返回上一级' : '数字进入 · 0 = 返回';
  }

  // ---------------------------------------------------------------- 解析
  _parse() {
    const raw = this.input?.raw;
    if (!raw) return null;
    if(this.input.item.input.native)return parseWarpFactor(raw);
    if (this.input.item.input.mode === 'int') return Number(raw);
    // 第一位是整数位，其余全部是小数位（9 9 7 5 → 9.975）
    return Number(raw[0]) + (raw.length > 1 ? Number('0.' + raw.slice(1)) : 0);
  }

  _commit() {
    const it = this.input.item;
    const v = this._parse() ?? it.input.def ?? null;
    if (v == null) { this.render(); return; }
    this.input = null;
    it.input.commit(v);
    this.render();
  }

  // ---------------------------------------------------------------- 页面
  _pages(s) {
    const gear = s.impulseLevel;
    const levelText = gear === 0 ? '停档' : (gear < 0 ? '倒档' : `第 ${gear} 档`);
    const rcsText = s.rcsGear > 0 ? `前进 ${s.rcsGear} 档`
      : (s.rcsGear < 0 ? `后退 ${-s.rcsGear} 档` : '0 档 · 保持');
    const engineNow = s.warpActive
      ? `曲速 WARP ${s.warpFactor}`
      : (s.warpPending ? '曲速蓄力中'
        : (s.impulseMode === 'high' ? `高速脉冲 · ${levelText}` : `低速脉冲 · ${rcsText}`));
    const shortcut = (id, fallback) => s.shortcut?.(id) ?? fallback;
    const warpNow = s.warpActive
      ? '航行中'
      : (s.warpPending ? '蓄力 / 拉长中' : '待命');
    // 目标条目（选择后进入对方对接口选择）
    const targetItem = (t) => ({
      label: `${t.name} · ${fmtKm(t.dist)} · ${t.ports}口${t.kind === 'station' ? ' · 空间站' : ''}`,
      to: () => { this.actions.dockSelect(t.id); return 'dockPorts'; },
    });
    return {
      main: {
        title: '舰桥操作',
        items: [
          { k: '1', label: '引擎', to: 'engine' },
          { k: '2', label: '武器', to: 'weapons' },
          { k: '3', label: '导航', to: 'nav' },
          { k: '4', label: '系统', to: 'system' },
          { k: '5', label: '对接', to: 'dock', on: !!s.dock?.docked },
          ...(s.switchOptions?.length ? [{ k: '6', label: '切换飞船', to: 'switch' }] : []),
        ],
      },
      engine: {
        title: '引擎',
        note: `当前：${engineNow}`,
        items: [
          { k: '1', label: '停档 / 制动', run: () => this.actions.stop() },
          { k: '2', label: `脉冲驱动（${shortcut('throttleUp', 'O')}/${shortcut('throttleDown', 'L')} 档位）`, run: () => this.actions.mode('normal'), on: s.impulseMode !== 'high' },
          { k: '3', label: '高速脉冲', to: 'impulse', on: s.impulseMode === 'high' },
          { k: '4', label: '曲速', to: 'warp', on: s.warpActive || s.warpPending },
        ],
      },
      impulse: {
        title: '高速脉冲',
        note: `当前：${levelText}${s.braking ? '（制动中）' : ''} · ${shortcut('throttleUp', 'O')} 加 / ${shortcut('throttleDown', 'L')} 减`,
        items: [
          ...[1, 2, 3, 4, 5, 6].map((n) => ({
            k: String(n), label: `第 ${n} 档`,
            on: s.impulseMode === 'high' && s.impulseActive && gear === n,
            run: () => this.actions.gear(n),
          })),
          { k: '7', label: '倒档', on: s.impulseMode === 'high' && s.impulseActive && gear === -1, run: () => this.actions.gear(-1) },
          { k: '8', label: '停档 / 制动', on: s.impulseMode === 'high' && gear === 0, run: () => this.actions.gear(0) },
        ],
      },
      warp: {
        title: '曲速',
        note: `因子 ${s.warpFactor} · ${fmtSpeed(warpSpeed(s.warpFactor))} · ${warpNow}`,
        items: [
          {
            k: '1', label: '曲速因子',
            input: { mode: 'decimal', native:true, confirm: '保存', commit: (v) => this.actions.warpFactor(v) },
          },
          { k: '2', label: `${(s.warpActive || s.warpPending) ? '退出曲速' : '启动曲速'}（${shortcut('warp', 'Z')}）`, on: s.warpActive || s.warpPending, run: () => this.actions.warpToggle() },
        ],
      },
      weapons: {
        title: '武器',
        note: `${s.lock ? `锁定：${s.lockName} · ${fmtKm(s.lockDist)}` : '未锁定目标（鼠标悬停飞船后点击锁定）'}`
          + ` · 脉冲${!s.hasPulse ? '未安装' : (s.pulseState === 'burst' ? '点射中' : (s.pulseState === 'cooldown' ? `冷却 ${s.pulseCd.toFixed(1)}s` : `能量 ${s.pulseEnergy}`))}`,
        items: [
          { k: '1', label: s.hasPhaser ? `相位炮（${shortcut('phaser', 'Space')}）` : '相位炮 · 未安装', run: () => this.actions.phaser() },
          { k: '2', label: s.hasTorpedo ? `鱼雷（${shortcut('torpedo', 'E')}）` : '鱼雷 · 未安装', run: () => this.actions.torpedo() },
          { k: '3', label: s.hasPulse ? `脉冲炮（${shortcut('pulse', 'Q')}）· 前向点射` : '脉冲炮 · 未安装', run: () => this.actions.pulse() },
          { k: '4', label: `解除锁定（${shortcut('clearTarget', '\`')}）`, run: () => this.actions.clearLock() },
        ],
      },
      nav: {
        title: '导航',
        note: `${s.orbitHold ? `当前圆轨道 ${Math.round(s.orbitAltKm)} km · ` : ''}`
          + `自动选择最近星球（${s.orbitBody ?? '星球'}） · 默认 ${CONFIG.orbit.defaultAlt_km} km`
          + ` · 最低 ${CONFIG.orbit.minAlt_km} km`
          + (s.autoText ? ` · ${s.autoText}` : ''),
        items: [
          { k: '1', label: `进入星球轨道（${s.orbitBody ?? '最近星球'} · ${s.orbitSetKm} km）`, run: () => this.actions.orbitStart() },
          {
            k: '2', label: '设定轨道高度',
            input: { mode: 'int', confirm: '保存', def: s.orbitSetKm, commit: (v) => this.actions.orbitAlt(v) },
          },
          { k: '3', label: '脱离轨道', run: () => this.actions.orbitStop() },
          { k: '4', label: '拦截锁定目标（高速脉冲）', run: () => this.actions.intercept() },
          { k: '5', label: '曲速拦截锁定目标', run: () => this.actions.warpIntercept?.() },
          { k: '6', label: s.velSync ? `取消速度同步（${shortcut('matchVelocity', 'M')}）· ${s.velSync.name}` : `速度同步（${shortcut('matchVelocity', 'M')}）`, on: !!s.velSync, run: () => this.actions.matchVel() },
        ],
      },
      system: {
        title: '系统',
        note: `时间 ${s.timeAccel}× · 按键音效 ${s.soundOn ? '开' : '关'}`,
        items: [
          { k: '1', label: `时间倍率（${shortcut('timeFaster', '=')} / ${shortcut('timeSlower', '-')}）`, input: { mode: 'int', commit: (v) => this.actions.time(v) } },
          { k: '2', label: `相机复位（${shortcut('resetCamera', '/')}）`, run: () => this.actions.camReset() },
          { k: '3', label: `碰撞代理 ${s.colliders ? '开' : '关'}（${shortcut('stopWarpOrColliders', 'C')}）`, on: s.colliders, run: () => this.actions.colliders() },
          { k: '4', label: `船头轴线 ${s.noseAxis ? '开' : '关'}（${shortcut('axis', 'G')}）`, on: s.noseAxis, run: () => this.actions.noseAxis() },
          { k: '5', label: `按键音效 ${s.soundOn ? '开' : '关'}`, on: s.soundOn, run: () => this.actions.sound() },
          { k: '6', label: `视角 · ${s.cameraMode === 'lag' ? '柔性跟随' : '刚性跟随'}`, on: s.cameraMode === 'lag', run: () => this.actions.cameraMode() },
        ],
      },
      dock: {
        title: '对接',
        note: (() => {
          const d = s.dock ?? {};
          if (d.docked) {
            return `停靠于 ${d.docked.name} · 对方 ${d.docked.portIndex + 1}号口`
              + (d.docked.myPortName ? ` · 本舰 ${d.docked.myPortName}` : '');
          }
          if (d.approaching) return '自动对接中 · 手动姿态键可中止';
          const ports = d.myPorts ?? [];
          if (ports.length) {
            const used = ports.filter((p) => p.occupied).length;
            return `本舰 ${ports.length} 个对接口 · 已用 ${used} · 先选本舰接口，再选对接目标`;
          }
          if (d.targets?.length) return `本舰无对接口 · 船头贴靠 · 5000 m 内 ${d.targets.length} 个目标`;
          if (d.nearest) return `5000 m 内无目标 · 最近 ${d.nearest.name} ${fmtKm(d.nearest.dist)}`;
          return '5000 m 内无可对接目标';
        })(),
        items: (() => {
          const d = s.dock ?? {};
          const items = [];
          // 对接双方都能解除：本舰停靠于母舰 → 解除自己；子船停靠在本舰（含空间站）→ 按口逐个放出
          if (d.docked) {
            items.push({
              label: `解除对接（${d.docked.name}${d.docked.myPortName ? ` · 本舰${d.docked.myPortName}` : ''}）`,
              run: () => this.actions.undock(),
            });
          }
          for (const c of d.children ?? []) {
            items.push({
              label: `${c.portName} · 解除对接（${c.name}）`,
              run: () => this.actions.undockChild(c.id),
            });
          }
          if (d.approaching) items.push({ label: '中止自动对接', run: () => this.actions.dockCancel() });
          if (!d.docked && !d.approaching) {
            const ports = d.myPorts ?? [];
            if (ports.length) {
              // 先选本舰用哪个口：空闲 → 选目标；被子船占用 → 可直接解除
              for (const p of ports) {
                if (p.occupied) {
                  items.push({
                    label: `${p.name} · 已停靠 ${p.occupied.name} → 解除对接`,
                    run: () => this.actions.undockChild(p.occupied.id),
                  });
                } else {
                  items.push({
                    label: `${p.name} · 空闲 → 选择对接目标`,
                    to: () => { this.actions.dockPickMyPort(p.index); return 'dockTargets'; },
                  });
                }
              }
            } else {
              for (const t of d.targets ?? []) items.push(targetItem(t));
            }
          }
          if (s.switchOptions?.length && !d.approaching) items.push({ label: '切换飞船', to: 'switch' });
          return items.slice(0, 9).map((it, i) => ({ ...it, k: String(i + 1) }));
        })(),
      },
      dockTargets: {
        title: `对接目标 · 本舰 ${s.dock?.myPort?.name ?? '船头'}`,
        note: (() => {
          const d = s.dock ?? {};
          if (d.targets?.length) return `5000 m 内 ${d.targets.length} 个目标 · 选目标后再选对方对接口`;
          if (d.nearest) return `5000 m 内无目标 · 最近 ${d.nearest.name} ${fmtKm(d.nearest.dist)}`;
          return '5000 m 内无可对接目标';
        })(),
        items: (s.dock?.targets ?? []).slice(0, 9).map((t, i) => ({
          ...targetItem(t),
          k: String(i + 1),
        })),
      },
      dockPorts: {
        title: `对接口 · ${s.dock?.selected?.name ?? '—'}`,
        note: s.dock?.selected
          ? `本舰 ${s.dock?.myPort?.name ?? '船头'} → ${fmtKm(s.dock.selected.dist)} · 选择对方接口后自动平滑接近`
          : '返回上一级重新选择目标',
        items: (s.dock?.selected?.ports ?? []).slice(0, 9).map((p, i) => ({
          k: String(i + 1),
          label: `${p.name} · ${p.occupied
            ? `已停靠 ${p.occupied.name}（不可用）`
            : `半径 ${Math.round(p.radius_m ?? 0)} m`}`,
          run: () => this.actions.dockStart(p.index),
        })),
      },
      switch: {
        title: '切换飞船',
        note: '可切到母船，以及停靠在本舰上的子船',
        items: (s.switchOptions ?? []).slice(0, 9).map((o, i) => ({
          k: String(i + 1),
          label: `${o.role === 'parent' ? '母船' : '子船'} · ${o.name}`
            + (o.role === 'child' ? `（${(o.port ?? 0) + 1}号口）` : ''),
          run: () => this.actions.switchTo(o.id),
        })),
      },
    };
  }
}
