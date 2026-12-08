// 对接系统：5000 m 球形探测 + 船头朝前的平滑接近 + 贴靠后把飞船锁定在目标对接口上。
// 只接管 env.autoVel 与 controller 姿态；不改变飞行物理本身。
import { Vector3, Quaternion, Matrix4 } from 'three';
import { exteriorBerthOffset, hullOverlaps, sweepHull } from '../shared/hullCollision.js';
import { berthCenter, classOf, HANGAR, hangarAvailable, hangarStationAvailable } from '../shared/spacedockCorridor.js';

export const DETECT_R_m = 5000;
const DOCK_GAP_m = 0.6;
const TURN_DEG_S = 35;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function needsExteriorBerth(target, shipDef) {
  const id = shipDef?.classId ?? shipDef?.id;
  return target.def?.classId === 'earth-space-dock' || id === 'danube';
}

/** 目标实体当前世界位姿（实体 pos/vel 为 f64 世界坐标，quat 为姿态） */
function poseOf(ent) {
  return {
    pos: new Vector3(ent.pos[0], ent.pos[1], ent.pos[2]),
    vel: new Vector3(ent.vel[0], ent.vel[1], ent.vel[2]),
    quat: ent.quat,
  };
}

/** 对接口世界位置 / 朝外方向 / 目标上方向 */
export function portWorld(target, portIndex) {
  const ports = target.def?.dockingPorts ?? [];
  const special = portIndex === HANGAR.index && hangarStationAvailable(target);
  const port = special
    ? { position: berthCenter(), direction: HANGAR.direction, radius_m: 4, guided: true }
    : ports[portIndex];
  if (!port) return null;
  const pos = new Vector3(...target.pos);
  const quat = target.quat;
  const Pw = new Vector3(...port.position).applyQuaternion(quat).add(pos);
  const Dw = new Vector3(...port.direction).applyQuaternion(quat).normalize();
  const axes = {
    x: new Vector3(1, 0, 0).applyQuaternion(quat),
    y: new Vector3(0, 1, 0).applyQuaternion(quat),
    z: new Vector3(0, 0, 1).applyQuaternion(quat),
  };
  const Uw = axes.y;
  return { Pw, Dw, Uw, axes, port };
}

/** v 去掉沿 n 的分量 */
function perp(v, n) {
  return v.clone().addScaledVector(n, -v.dot(n));
}

/**
 * 目标口“上方向”在停靠平面内的参考。
 * 顶部/底部对接口时 Uw 与停靠轴平行（投影≈0），改用目标本体的侧向轴，
 * 否则零向量会让姿态基退化、每帧随机翻转（视觉上一直闪）。
 */
function rollRefWorld(pw, F) {
  const ut = perp(pw.Uw, F);
  if (ut.lengthSq() > 1e-6) return ut.normalize();
  for (const c of [pw.axes.x, pw.axes.z, pw.axes.y]) {
    const p = perp(c, F);
    if (p.lengthSq() > 1e-6) return p.normalize();
  }
  return null;
}

/** 子船本地轴里挑一个与停靠轴不平行的，投影到停靠平面作为滚转参考 */
function localRollRef(quat, F) {
  for (const l of [new Vector3(0, 1, 0), new Vector3(0, 0, 1), new Vector3(1, 0, 0)]) {
    const p = perp(l.applyQuaternion(quat), F);
    if (p.lengthSq() > 1e-4) return p.normalize();
  }
  return null;
}

/** a→b 的旋转；反向平行时 setFromUnitVectors 的转轴不确定，用固定 180° 代替 */
function quatFromVectors(a, b) {
  if (a.dot(b) > -0.99999) return new Quaternion().setFromUnitVectors(a, b);
  let axis = new Vector3().crossVectors(a, new Vector3(0, 1, 0));
  if (axis.lengthSq() < 1e-8) axis.crossVectors(a, new Vector3(1, 0, 0));
  return new Quaternion().setFromAxisAngle(axis.normalize(), Math.PI);
}

/**
 * 在本船应该停成的姿态：本船对接口（优先船头方向的口）贴合目标口，
 * 本船 +Z（船头）朝向目标口内侧。没有对接口的船用船头直接贴靠。
 */
export function dockingPose(target, portIndex, shipDef, myPortIndex = null, shipProxies = shipDef?.colliders, playerCertified = false) {
  const pw = portWorld(target, portIndex);
  if (!pw || (pw.port.guided && !hangarAvailable(target, shipDef, playerCertified))) return null;
  const F = pw.Dw.clone().multiplyScalar(-1);   // 停靠后船头方向
  const ports = shipDef?.dockingPorts ?? [];
  let myPort = null;
  if (ports.length && !pw.port.guided) {
    // 指定了本舰对接口就用它；否则自动挑最接近船头的口
    myPort = (myPortIndex != null && ports[myPortIndex])
      ? ports[myPortIndex]
      : ports.reduce((best, p) => {
        const d = p.direction[2];                  // 与本地 +Z（船头）的夹角余弦
        return d > best.d ? { p, d } : best;
      }, { p: ports[0], d: -Infinity }).p;
  }
  const up = new Vector3(0, 1, 0);
  let quat;
  let pos;
  if (myPort) {
    const dL = new Vector3(...myPort.direction).normalize();
    quat = quatFromVectors(dL, F);
    // 绕停靠轴把舰体上方滚到与目标上方一致
    const up0 = localRollRef(quat, F);
    const ut = rollRefWorld(pw, F);
    if (up0 && ut) {
      const ang = Math.atan2(up0.clone().cross(ut).dot(F), up0.dot(ut));
      quat = new Quaternion().setFromAxisAngle(F, ang).multiply(quat);
    }
    pos = pw.Pw.clone().sub(new Vector3(...myPort.position).applyQuaternion(quat));
    pos.addScaledVector(pw.Dw, DOCK_GAP_m);
  } else {
    const y = rollRefWorld(pw, F);
    if (y) {
      const x = new Vector3().crossVectors(y, F).normalize();
      const y2 = new Vector3().crossVectors(F, x).normalize();
      quat = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y2, F));
    } else {
      quat = new Quaternion();
    }
    pos = pw.port.guided ? pw.Pw.clone() : pw.Pw.clone().addScaledVector(pw.Dw, (shipDef?.length_m ?? 100) * 0.5 + DOCK_GAP_m);
  }
  // Some legacy berths are embedded in the hull. Spacedock and Danube use
  // exterior berths until the affected hangars have authored entry corridors.
  const targetProxies = target.metrics?.collisionProxies ?? target.def?.colliders;
  if (!pw.port.guided && needsExteriorBerth(target, shipDef) && targetProxies?.length) {
    const hull = shipProxies?.length ? shipProxies : [{
      type: 'obb', center: [0, 0, 0], halfExtents: Array(3).fill((shipDef?.length_m ?? 100) / 2),
    }];
    const inv = target.quat.clone().invert();
    const localPos = pos.clone().sub(new Vector3(...target.pos)).applyQuaternion(inv);
    const localDir = pw.Dw.clone().applyQuaternion(inv);
    const offset = exteriorBerthOffset(localPos.toArray(), localDir.toArray(),
      inv.multiply(quat), hull, targetProxies);
    pos.addScaledVector(pw.Dw, offset);
    pw.Pw.addScaledVector(pw.Dw, offset);
  }
  const upV = up.applyQuaternion(quat);
  // pose.forward 必须是"停靠后的船头方向"：局部 +Z 经 quat 转过去。
  // 只有船头对接口 (+Z) 才恰好等于停靠轴 F；船尾/侧面口时不能用 F，
  // 否则姿态与位置会各按一套方向摆放，船体会离对接口一段距离。
  const noseV = new Vector3(0, 0, 1).applyQuaternion(quat);
  return { pos, quat, forward: noseV, up: upV, portPos: pw.Pw, portDir: pw.Dw, dockAxis: F, guided: !!pw.port.guided };
}

export class DockingSystem {
  constructor({ env, controller, getPlayerDef, getPlayerProxies, getPlayerCertified, getEntities, onBanner, onBeforeDock, onDocked }) {
    this.env = env;
    this.controller = controller;
    this.getPlayerDef = getPlayerDef;
    this.getPlayerProxies = getPlayerProxies;
    this.getPlayerCertified = getPlayerCertified;
    this.guide = null;
    this.getEntities = getEntities;
    this.onBanner = onBanner || (() => {});
    this.onBeforeDock = onBeforeDock || (() => {});
    this.onDocked = onDocked || (() => {});
    this.mode = 'idle';        // idle | approach | docked
    this.docked = null;        // { targetId, portIndex }
    this.targetId = null;
    this.portIndex = 0;
    this.ap = null;
    this.menuTargetId = null;
    this.myPortIndex = null;        // 菜单里选中的本舰对接口（未选 = 自动挑船头方向的口）
    this.dockMyPortIndex = null;    // 本次停靠实际使用的本舰对接口（保持在整个停靠期间）
  }

  get isDocked() { return this.mode === 'docked' && !!this.docked; }
  get isApproaching() { return this.mode === 'approach'; }
  get isDockedInHangar() {
    return this.isDocked && this.docked.portIndex === HANGAR.index
      && this.canGuide(this.entityById(this.docked.targetId));
  }
  get busy() { return this.mode !== 'idle'; }

  limitTimeScale(requested) {
    // Limit the whole hangar approach, before the ship reaches the surveyed
    // tube. With accelerated orbital motion the staging controller overshoots.
    return this.guide || (this.isApproaching && this.ap?.hangar)
      ? Math.min(requested, 1) : requested;
  }

  canGuide(target) {
    return hangarAvailable(target, this.getPlayerDef(), this.getPlayerCertified?.());
  }

  entityById(id) {
    return this.getEntities().find((s) => s.id === id) ?? null;
  }

  playerId() {
    return this.getPlayerDef()?.id ?? null;
  }

  /** 由切换飞船流程直接设置停靠关系（不做动画） */
  setPlayerDocked(rel) {
    this.guide = null;
    this.docked = rel ? { targetId: rel.targetId, portIndex: rel.portIndex ?? 0 } : null;
    if (this.docked) {
      this.mode = 'docked';
      this.env.autoVel = null;
    } else {
      this.mode = 'idle';
      this.env.autoVel = null;
    }
    this.ap = null;
    this.targetId = null;
    this.myPortIndex = null;
    this.dockMyPortIndex = rel?.myPortIndex ?? null;
  }

  /** 恢复场景停靠关系。找不到指定泊位时拒绝，不能偷偷改用别的泊位。 */
  restoreScenarioDock(rel) {
    if (!rel?.targetId) return false;
    const target = this.entityById(rel.targetId);
    const portIndex = rel.port ?? 0;
    if (!target || target.dead || !Number.isInteger(portIndex) || portIndex < 0) return false;
    const pose = dockingPose(target, portIndex, this.getPlayerDef(), null,
      this.getPlayerProxies?.(), this.getPlayerCertified?.());
    if (!pose) return false;
    this.setPlayerDocked({ targetId: target.id, portIndex });
    this.env.p = pose.pos.toArray();
    this.env.v = target.vel.slice();
    this.env.orbitHold = null;
    this.env.impulseActive = false;
    this.env.impulseBraking = false;
    this.controller.setAttitude(pose.forward, pose.up, 0);
    this.controller.position.copy(pose.pos);
    return true;
  }

  /** 本舰的对接口清单（含占用的子船），菜单用来先选“用哪个口对接/解除” */
  myPorts() {
    const me = this.playerId();
    const def = this.getPlayerDef();
    const children = this.getEntities()
      .filter((e) => e.id !== me && e.dockedTo?.targetId === me);
    return (def?.dockingPorts ?? []).map((p, i) => {
      const child = children.find((c) => (c.dockedTo.port ?? 0) === i);
      return {
        index: i,
        name: `${i + 1}号口`,
        radius_m: p.radius_m,
        occupied: child ? { id: child.id, name: child.short ?? child.name ?? child.id } : null,
      };
    });
  }

  /** 停靠时本舰实际使用的口（与 dockingPose 的自动选择规则一致，用于菜单标注） */
  myDockedPortIndex() {
    if (this.dockMyPortIndex != null) return this.dockMyPortIndex;
    const ports = this.getPlayerDef()?.dockingPorts ?? [];
    if (!ports.length) return null;
    let best = 0;
    let bestD = -Infinity;
    ports.forEach((p, i) => {
      const d = p.direction?.[2] ?? 0;   // 与本地 +Z（船头）的夹角余弦
      if (d > bestD) { bestD = d; best = i; }
    });
    return best;
  }

  /** 菜单选择本舰对接口（对接前调用） */
  pickMyPort(index) {
    const n = this.getPlayerDef()?.dockingPorts?.length ?? 0;
    this.myPortIndex = index != null && index >= 0 && index < n ? index : null;
  }

  // ---------------------------------------------------------------- 菜单数据
  /** 5000 m 内的可对接目标（按距离排序），以及最近目标（超出范围也给出提示） */
  menuState() {
    const me = this.playerId();
    const list = this.getEntities()
      .filter((e) => e.id !== me && (e.def?.dockingPorts?.length ?? 0) > 0)
      .map((e) => {
        const d = Math.hypot(e.pos[0] - this.env.p[0], e.pos[1] - this.env.p[1], e.pos[2] - this.env.p[2]);
        return {
          id: e.id,
          name: e.short ?? e.name ?? e.id,
          fullName: e.name ?? e.id,
          dist: d,
          ports: e.def.dockingPorts.length + Number(this.canGuide(e)),
          kind: e.def.kind ?? 'ship',
        };
      })
      .sort((a, b) => a.dist - b.dist);
    const inRange = list.filter((t) => t.dist <= DETECT_R_m);
    const sel = this.menuTargetId ? list.find((t) => t.id === this.menuTargetId) : null;
    const dockedEnt = this.docked ? this.entityById(this.docked.targetId) : null;
    // 停靠在本舰上的子船：母舰侧（含空间站）也能发起解除对接
    const children = this.getEntities()
      .filter((e) => e.id !== me && e.dockedTo?.targetId === me)
      .map((e) => {
        const port = e.dockedTo.port ?? 0;
        return { id: e.id, name: e.short ?? e.name ?? e.id, port, portName: `${port + 1}号口` };
      });
    const myPorts = this.myPorts();
    const dockedMy = this.isDocked ? this.myDockedPortIndex() : null;
    return {
      myPorts,
      myPort: this.myPortIndex != null && myPorts[this.myPortIndex]
        ? { index: this.myPortIndex, name: myPorts[this.myPortIndex].name }
        : null,
      children,
      docked: this.docked
        ? {
          targetId: this.docked.targetId,
          portIndex: this.docked.portIndex,
          name: dockedEnt?.short ?? dockedEnt?.name ?? this.docked.targetId,
          myPortName: dockedMy == null ? null : `${dockedMy + 1}号口`,
        }
        : null,
      approaching: this.isApproaching,
      targets: inRange,
      nearest: inRange[0] ?? list[0] ?? null,
      selected: sel ? { ...sel, ports: this.portOptions(sel.id) } : null,
    };
  }

  selectTarget(id) {
    this.menuTargetId = id ?? null;
  }

  portOptions(targetId) {
    const t = this.entityById(targetId);
    if (!t) return [];
    const me = this.playerId();
    const occupants = this.getEntities()
      .filter((e) => e.id !== me && e.dockedTo?.targetId === t.id);
    const ports = (t.def?.dockingPorts ?? []).map((p, i) => ({
      index: i, name: `${i + 1}号口`, radius_m: p.radius_m,
    }));
    if (this.canGuide(t)) ports.push({
      index: HANGAR.index, name: '5号口 · Danube 内机库', radius_m: 4,
    });
    return ports.map((p) => {
      const o = occupants.find((e) => (e.dockedTo.port ?? 0) === p.index);
      return { ...p, occupied: o ? { id: o.id, name: o.short ?? o.name ?? o.id } : null };
    });
  }

  // ---------------------------------------------------------------- 对接动作
  start(targetId, portIndex = 0) {
    const t = this.entityById(targetId);
    if (!t || !(t.def?.dockingPorts?.length)) {
      this.onBanner?.('目标没有可用的对接口');
      return false;
    }
    if (this.isDocked) { this.onBanner?.('已停靠，请先解除对接'); return false; }
    if (this.guide) return false;
    if (portIndex === HANGAR.index && t.def.dockingPorts.length === HANGAR.index && !this.canGuide(t)) {
      this.onBanner?.('内机库只开放给已校验的原版 Danube 和地球船坞');
      return false;
    }
    // 先选的本舰对接口若已被子船占用，不能重复使用
    if (this.myPortIndex != null) {
      const used = this.getEntities().some((e) => e.id !== this.playerId()
        && e.dockedTo?.targetId === this.playerId() && (e.dockedTo.port ?? 0) === this.myPortIndex);
      if (used) {
        this.onBanner?.(`本舰 ${this.myPortIndex + 1}号口已被占用 · 请选择其它对接口`);
        return false;
      }
    }
    // 目标若处于解除对接后的随动保持，先转为静止悬停，避免与本舰互相跟随成环
    if (t.holdTo) {
      t.holdTo = null;
      t.static = true;
      t.staticPos = t.pos.slice();
      t.staticQuat = t.quat.clone();
    }
    const idx = clamp(portIndex, 0, t.def.dockingPorts.length - 1 + Number(this.canGuide(t)));
    // 对方这个口已经停着别的船：不能占用
    const occupant = this.getEntities().find((e) => e.id !== this.playerId()
      && e.dockedTo?.targetId === t.id && (e.dockedTo.port ?? 0) === idx);
    if (occupant) {
      this.onBanner?.(`${t.short ?? t.name} ${idx + 1}号口已停靠 ${occupant.short ?? occupant.name} · 请选择其它口`);
      return false;
    }
    this.onBeforeDock?.();
    const def = this.getPlayerDef();
    this.dockMyPortIndex = this.myPortIndex;
    const pose = dockingPose(t, idx, def, this.dockMyPortIndex, this.getPlayerProxies?.(), this.getPlayerCertified?.());
    if (!pose) return false;

    const p = new Vector3(...this.env.p);
    const stagingDist = pose.guided ? HANGAR.outer - HANGAR.centerAtBerth : Math.max(500, (def?.length_m ?? 100) * 0.8, (t.def.length_m ?? 100) * 0.45 + 250);
    const toP = p.clone().sub(pose.portPos);
    const movingTarget = Math.hypot(t.vel[0], t.vel[1], t.vel[2]) > 100;
    const along = toP.dot(pose.portDir);
    const behind = along < stagingDist * 0.2;
    const exterior = needsExteriorBerth(t, def);
    let detourSide = null;
    // 船坞即使在公转也需要绕过站体；普通移动目标保留直接追踪。
    if (behind && (!movingTarget || exterior)) {
      if (pose.guided) {
        const side = new Vector3().crossVectors(pose.up, pose.portDir).normalize();
        detourSide = side.multiplyScalar(toP.dot(side) < 0 ? -1 : 1);
      } else {
        const perp = toP.clone().addScaledVector(pose.portDir, -toP.dot(pose.portDir));
        if (perp.lengthSq() < 1) perp.copy(pose.up);
        detourSide = perp.normalize();
      }
    }

    this.mode = 'approach';
    this.docked = null;
    this.targetId = targetId;
    this.portIndex = idx;
    // 航点不再存世界坐标：目标移动/公转时每帧根据当前对接口位姿重新计算
    this.ap = { stagingDist, detourSide, exterior, hangar: pose.guided,
      detourAlong: along, leg: 0, t: 0, fast: movingTarget };
    this.env.autoVel = [0, 0, 0];
    this.env.setImpulse(false, 0);
    this.env.setImpulseMode('normal');
    this.onBanner?.(this.dockMyPortIndex == null
      ? `对接 ${t.short ?? t.name} · ${idx + 1}号口`
      : `本舰 ${this.dockMyPortIndex + 1}号口 → ${t.short ?? t.name} · ${idx + 1}号口`);
    return true;
  }

  cancelApproach(message = '已中止对接') {
    if (this.mode !== 'approach') return false;
    if (this.guide) {
      this.guide.out = true;
      this.onBanner?.('正在沿机库通道退出');
      return true;
    }
    this.env.autoVel = null;
    this.mode = 'idle';
    this.ap = null;
    this.targetId = null;
    this.dockMyPortIndex = null;
    this.onBanner?.(message);
    return true;
  }

  /** Check third-party hulls on an instantaneous berth move. */
  findBerthBlocker(start, end, quat, proxies, movingId, berthId) {
    return this.getEntities().find((other) => {
      if (other.id === berthId || other.id === movingId || other.dead
        || (movingId != null && other.dockedTo?.targetId === movingId)) return false;
      // Freeze the obstruction at its current pose; this is not a physics interval.
      return sweepHull(start, end, quat, proxies, { ...other, collisionPrev: other.pos })
        || hullOverlaps(end, quat, proxies, other);
    });
  }

  undock() {
    if (!this.isDocked) return false;
    const t = this.entityById(this.docked.targetId);
    const pose = t ? dockingPose(t, this.docked.portIndex, this.getPlayerDef(), this.dockMyPortIndex, this.getPlayerProxies?.(), this.getPlayerCertified?.()) : null;
    if (pose?.guided) {
      this.setGuide(t, true);
      this.docked = null;
      this.onBanner?.('正在退出内机库');
      return true;
    }
    const release = pose?.pos.clone().addScaledVector(pose.portDir, 60);
    if (release) {
      const proxies = this.getPlayerProxies?.() ?? this.env.colliders ?? this.getPlayerDef()?.colliders;
      const blocker = this.findBerthBlocker(this.env.p, release.toArray(), pose.quat, proxies, this.playerId(), t.id);
      if (blocker) {
        this.onBanner?.(`离泊路线被阻挡 · ${blocker.short ?? blocker.name ?? blocker.id} · 保持停靠`);
        return false;
      }
    }
    // 解除对接 = 平移让开 60 m，但速度仍与母船/空间站完全同步（不额外加减速）
    this.env.autoVel = null;
    this.env.impulseActive = false;
    this.env.impulseBraking = false;
    this.env.orbitHold = null;
    if (release && t) {
      const p = release;
      this.env.p = [p.x, p.y, p.z];
      this.env.v = [t.vel[0], t.vel[1], t.vel[2]];
      this.controller.position.set(p.x, p.y, p.z);
    }
    this.docked = null;
    this.mode = 'idle';
    this.dockMyPortIndex = null;
    this.myPortIndex = null;
    this.onBanner?.('已解除对接');
    return true;
  }

  /** 母舰侧解除对接：把停靠在本舰（含空间站）某口上的子船放出去 */
  undockChild(childId) {
    const me = this.playerId();
    const child = this.entityById(childId);
    if (!me || !child || child.dockedTo?.targetId !== me) return false;
    const parent = {
      id: me, def: this.getPlayerDef(),
      pos: this.env.p, vel: this.env.v, quat: this.controller.quaternion,
    };
    const pose = dockingPose(parent, child.dockedTo.port ?? 0, child.def, child.dockedTo.myPort ?? null, child.metrics?.collisionProxies);
    if (child.dockedTo.port === HANGAR.index && classOf(parent.def) === 'earth-space-dock') {
      this.onBanner?.('请切换到 Danube 后使用机库引导退出');
      return false;
    }
    const release = pose?.pos.clone().addScaledVector(pose.portDir, 60);
    if (release) {
      const proxies = child.metrics?.collisionProxies ?? child.def.colliders;
      const blocker = this.findBerthBlocker(child.pos, release.toArray(), pose.quat, proxies, child.id, me);
      if (blocker) {
        this.onBanner?.(`子舰离泊路线被阻挡 · ${blocker.short ?? blocker.name ?? blocker.id} · 保持停靠`);
        return false;
      }
    }
    child.dockedTo = null;
    if (release) {
      // 与子舰侧解除一致：沿口外向平移 60 m，速度与母舰完全同步
      const p = release;
      child.pos = [p.x, p.y, p.z];
      child.vel = [parent.vel[0], parent.vel[1], parent.vel[2]];
      child.quat.copy(pose.quat);
      child.static = true;
      child.staticPos = child.pos.slice();
      child.staticQuat = child.quat.clone();
      // 随动保持：解除后相对母舰位置不变，不被母舰的高速飞行甩开
      child.holdTo = {
        targetId: me,
        offset: [p.x - parent.pos[0], p.y - parent.pos[1], p.z - parent.pos[2]],
      };
    }
    this.onBanner?.(`已解除对接 · ${child.short ?? child.name ?? child.id}`);
    return true;
  }

  // ---------------------------------------------------------------- 每帧
  /** 接近段：航点 → 对正 → 低速贴靠 */
  updateApproach(dt) {
    if (this.mode !== 'approach' || this.guide) return;
    const t = this.entityById(this.targetId);
    const def = this.getPlayerDef();
    const pose = t ? dockingPose(t, this.portIndex, def, this.dockMyPortIndex, this.getPlayerProxies?.(), this.getPlayerCertified?.()) : null;
    if (!t || !pose) { this.cancelApproach(); return; }
    const ap = this.ap;
    ap.t += dt;
    if (ap.t > 120) {
      this.env.autoVel = null;
      this.mode = 'idle';
      this.ap = null;
      this.targetId = null;
      this.onBanner?.('对接超时：已恢复手动控制');
      return;
    }

    const p = new Vector3(...this.env.p);
    const fwd = this.controller.forward;
    const turn = TURN_DEG_S * Math.PI / 180 * dt;

    // 航点段：船头指向航点；最终段：船头固定朝对接姿态（不再追着“指向对接口”转，
    // 否则越过接口附近时目标方向会瞬间翻转，飞船原地绕圈）。
    // 关键：停靠点/中转点始终跟随目标的“当前”对接口位姿，而不是 start() 时的快照。
    // 否则目标在轨道上以数 km/s 移动时，飞船会飞向留在原地的旧航点，永远追不上。
    const staging = (ap.exterior ? pose.pos : pose.portPos).clone().addScaledVector(pose.portDir, ap.stagingDist);
    const waypoints = [];
    if (ap.detourSide) {
      let side = ap.detourSide.clone();
      side.addScaledVector(pose.portDir, -side.dot(pose.portDir));
      if (side.lengthSq() < 1e-6) side.copy(pose.up);
      side.normalize();
      if (ap.exterior) {
        const lateral = Math.max(ap.stagingDist, (t.def.length_m ?? 100) * 0.65 + (def?.length_m ?? 100));
        const offset = side.multiplyScalar(lateral);
        // Travel sideways first, then parallel to the berth normal, rather than
        // cutting diagonally from the backside through the station.
        waypoints.push(pose.portPos.clone().add(offset).addScaledVector(pose.portDir, ap.detourAlong));
        waypoints.push(staging.clone().add(offset));
      } else {
        waypoints.push(pose.portPos.clone().addScaledVector(side, ap.stagingDist));
      }
    }
    waypoints.push(staging);
    const wp = waypoints[ap.leg];
    let aim;
    let velDir;
    let speed;
    let guidancePoint = staging;
    const fast = !!ap.fast;
    if (pose.guided && !wp) {
      // Settle at the surveyed exterior entry before engaging the guide.
      const toEntry = staging.clone().sub(p);
      const dist = toEntry.length();
      const relSpeed = new Vector3(...this.env.v).sub(new Vector3(...t.vel)).length();
      if (dist < 1.0 && relSpeed < 14
        && fwd.dot(pose.forward) > 0.9998 && this.controller.up.dot(pose.up) > 0.9998) {
        this.setGuide(t, false);
        this.onBanner?.('已进入 Danube 机库引导通道');
        return;
      }
      aim = pose.forward.clone();
      velDir = dist > 1e-8 ? toEntry.multiplyScalar(1 / dist) : aim;
      speed = Math.min(50, dist * 0.5);
    } else if (wp) {
      guidancePoint = wp;
      const toWp = wp.clone().sub(p);
      const dWp = toWp.length();
      aim = dWp > 1e-3 ? toWp.multiplyScalar(1 / dWp) : pose.forward.clone();
      velDir = aim;
      let g = clamp((fwd.dot(aim) - 0.1) / 0.5, 0, 1);
      if (fast) g = Math.max(0.35, g);   // 移动目标：边转身边快速接近，不能一直等机头对准
      speed = pose.guided ? Math.min(300, 0.55 * dWp) * Math.max(0.6, g)
        : clamp(dWp / (fast ? 1.2 : 4), 2, fast ? 3000 : 600) * g;
      if (dWp < (pose.guided ? 18 : fast ? 80 : 45)) ap.leg++;
    } else {
      const toDock = pose.pos.clone().sub(p);
      const d = toDock.length();
      aim = pose.forward.clone();
      let g = clamp((fwd.dot(aim) - 0.15) / 0.6, 0, 1);
      if (fast) g = Math.max(0.35, g);
      // 指数收敛：速度 ≈ 剩余距离 × 系数，越近越慢，避免贴到口上又弹开
      // A fast moving station still needs a damped final berth approach.
      // The velocity servo has inertia; too much gain overshoots the skin.
      const berthGain = ap.exterior
        ? Math.min(0.5, 0.23 / Math.max(0.05, this.env.cfg?.impulse?.autoTau_s ?? 0.45))
        : fast ? 1.5 : 0.9;
      speed = Math.min(fast ? 1200 : 150, d * berthGain)
        * (0.25 + 0.75 * g);
      velDir = d > 1e-6 ? toDock.multiplyScalar(1 / d) : aim;
    }

    // 全程按"目标上方"为基准对齐姿态（含滚转），平着飞进口，不在贴口瞬间掰正
    this.controller.aimAttitude(aim, pose.up, turn, pose.forward);
    const tvel = t.vel;
    const spinVelocity = new Vector3();
    const sample = t.guidanceSample;
    if (pose.guided && sample?.dt > 0) {
      // This delta belongs to the previous physics interval, not the next
      // render frame. Keep the last physical sample even across zero-step frames.
      const offset = guidancePoint.clone().sub(new Vector3(...t.pos));
      const prevOffset = offset.clone().applyQuaternion(t.quat.clone().invert()).applyQuaternion(sample.quat);
      spinVelocity.copy(offset).sub(prevOffset).multiplyScalar(1 / sample.dt);
      // The physical velocity servo otherwise lags orbital acceleration, which
      // can leave the Danube several metres off the surveyed entry axis.
      const tau = this.env.cfg?.impulse?.autoTau_s ?? 0.45;
      spinVelocity.addScaledVector(new Vector3(...t.vel).sub(new Vector3(...sample.vel)), tau / sample.dt);
    }
    this.env.autoVel = [
      tvel[0] + velDir.x * speed + spinVelocity.x,
      tvel[1] + velDir.y * speed + spinVelocity.y,
      tvel[2] + velDir.z * speed + spinVelocity.z,
    ];

    // 最终贴靠判定：位置、姿态、相对速度都到位才吸合
    const dockDist = pose.pos.distanceTo(p);
    const dv = Math.hypot(
      this.env.v[0] - tvel[0], this.env.v[1] - tvel[1], this.env.v[2] - tvel[2],
    );
    const noseDot = this.controller.forward.dot(pose.forward);
    const upDot = this.controller.up.dot(pose.up);
    this.last = {
      leg: ap.leg, dockDist: +dockDist.toFixed(1),
      align: +noseDot.toFixed(3), upAlign: +upDot.toFixed(3),
      dv: +dv.toFixed(2), speed: +speed.toFixed(1),
    };
    // 目标在轨道上高速移动时，位置/速度跟踪会有几米的稳态误差；
    // 判定阈值按本船长度给余量，避免一直贴在口边却因为 1–2 m 误差不吸合。
    const snapDist = fast
      ? Math.max(10, Math.min(30, (def?.length_m ?? 100) * 0.06))
      : Math.max(6, Math.min(20, (def?.length_m ?? 100) * 0.05));
    if (!pose.guided && ap.leg >= waypoints.length && dockDist < snapDist
      && noseDot > Math.cos(10 * Math.PI / 180)
      && upDot > Math.cos(18 * Math.PI / 180)
      && dv < (fast ? 100 : 30)) {
      // This snap happens before the frame's hull sweep and a docked craft
      // is excluded from that sweep. Check third-party hulls before latching.
      const end = pose.pos.toArray();
      const proxies = this.getPlayerProxies?.() ?? this.env.colliders ?? def?.colliders;
      const blocker = this.findBerthBlocker(this.env.p, end, pose.quat, proxies, this.playerId(), t.id);
      if (blocker) {
        this.cancelApproach(`泊位被阻挡 · ${blocker.short ?? blocker.name ?? blocker.id} · 已恢复手动控制`);
        return;
      }
      this.env.p = end;
      this.env.v = [tvel[0], tvel[1], tvel[2]];
      this.controller.setAttitude(pose.forward, pose.up, 0);
      this.controller.position.set(pose.pos.x, pose.pos.y, pose.pos.z);
      this.env.autoVel = [tvel[0], tvel[1], tvel[2]];
      this.docked = { targetId: this.targetId, portIndex: this.portIndex };
      this.mode = 'docked';
      this.ap = null;
      this.targetId = null;
      this.onDocked?.(t, this.docked.portIndex);
      this.onBanner?.(`已对接 ${t.short ?? t.name} · ${this.docked.portIndex + 1}号口`
        + (this.dockMyPortIndex == null ? '' : `（本舰 ${this.dockMyPortIndex + 1}号口）`));
    }
  }

  setGuide(target, out) {
    const s = out ? HANGAR.centerAtBerth : HANGAR.outer;
    this.guide = { targetId: target.id, out, s, lastS: s };
    this.mode = 'approach';
    this.env.autoVel = target.vel.slice();
  }

  syncGuide(dt) {
    if (!this.guide) return;
    const g = this.guide;
    const t = this.entityById(g.targetId);
    if (!t || t.dead || !this.canGuide(t)) {
      this.guide = null;
      this.cancelApproach();
      return;
    }
    const pose = dockingPose(t, HANGAR.index, this.getPlayerDef(), null, this.getPlayerProxies?.(), this.getPlayerCertified?.());
    if (!pose) return;
    g.lastS = g.s;
    const wanted = g.out ? HANGAR.outer : HANGAR.centerAtBerth;
    const distance = Math.abs(wanted - g.s);
    const rate = Math.min(HANGAR.speed, Math.max(2, distance * 0.6));
    g.s += Math.sign(wanted - g.s) * Math.min(distance, rate * Math.min(0.1, Math.max(0, dt)));
    const pos = pose.pos.clone().addScaledVector(pose.portDir, g.s - HANGAR.centerAtBerth);
    this.env.p = pos.toArray();
    this.env.v = t.vel.slice();
    this.env.autoVel = t.vel.slice();
    this.controller.position.copy(pos);
    this.controller.setAttitude(pose.forward, pose.up, 0);
  }

  /** Only the specific moving station, with the audited shuttle on the guide. */
  insideCertifiedGuide(target, start, end) {
    const g = this.guide;
    if (!g || g.targetId !== target.id || !this.canGuide(target)) return false;
    const dir = new Vector3(...HANGAR.direction).normalize();
    const right = new Vector3().crossVectors(new Vector3(0, 1, 0), dir).normalize();
    const up = new Vector3().crossVectors(dir, right).normalize();
    const origin = new Vector3(...HANGAR.origin);
    const inside = (point, pos, q) => {
      const local = new Vector3(...point).sub(new Vector3(...pos))
        .applyQuaternion(q.clone().invert()).sub(origin);
      const axial = local.dot(dir);
      return Math.abs(local.dot(right)) < 0.5 && Math.abs(local.dot(up)) < 0.4
        && axial >= HANGAR.centerAtBerth - 0.1 && axial <= HANGAR.outer + 0.5;
    };
    return inside(start, target.collisionPrev ?? target.pos, target.collisionPrevQuat ?? target.quat)
      && inside(end, target.pos, target.quat);
  }

  interruptGuide(t) {
    if (!this.guide) return;
    const g = this.guide;
    g.s = g.lastS + (g.s - g.lastS) * clamp(t, 0, 1);
    g.out = true;
  }

  finishGuideFrame() {
    const g = this.guide;
    if (!g || g.s !== (g.out ? HANGAR.outer : HANGAR.centerAtBerth)) return;
    const target = this.entityById(g.targetId);
    this.guide = null;
    this.ap = null;
    this.targetId = null;
    if (!g.out && target) {
      this.docked = { targetId: target.id, portIndex: HANGAR.index };
      this.mode = 'docked';
      this.onDocked?.(target, HANGAR.index);
      this.onBanner?.('已停靠 · 地球船坞 Danube 内泊位');
    } else {
      this.docked = null;
      this.mode = 'idle';
      this.env.autoVel = null;
      this.onBanner?.('已退出内机库');
    }
  }

  /** 已停靠：每帧把本船钉在目标对接口上（目标移动也跟随） */
  syncDocked() {
    if (!this.isDocked) return;
    const t = this.entityById(this.docked.targetId);
    if (!t) {
      this.docked = null;
      this.mode = 'idle';
      this.env.autoVel = null;
      return;
    }
    const pose = dockingPose(t, this.docked.portIndex, this.getPlayerDef(), this.dockMyPortIndex, this.getPlayerProxies?.(), this.getPlayerCertified?.());
    if (!pose) return;
    this.env.p = [pose.pos.x, pose.pos.y, pose.pos.z];
    this.env.v = [t.vel[0], t.vel[1], t.vel[2]];
    this.env.autoVel = [t.vel[0], t.vel[1], t.vel[2]];
    this.controller.setAttitude(pose.forward, pose.up, 0);
    this.controller.position.set(pose.pos.x, pose.pos.y, pose.pos.z);
  }

  // ---------------------------------------------------------------- 切换飞船
  /**
   * 可切换的飞船：母船（本舰停靠在它上面时）+ 停靠在本舰上的子船。
   * 停靠中也能切到自己的子船（例如带着穿梭艇对接空间站后，切去驾驶穿梭艇）。
   */
  switchOptions(playerId = this.playerId()) {
    const out = [];
    if (this.docked) {
      const p = this.entityById(this.docked.targetId);
      if (p && !(this.docked.portIndex === HANGAR.index && this.canGuide(p))) out.push({ id: p.id, name: p.short ?? p.name, role: 'parent' });
    }
    for (const e of this.getEntities()) {
      if (e.id === playerId) continue;
      if (e.dockedTo?.targetId === playerId) {
        out.push({ id: e.id, name: e.short ?? e.name, role: 'child', port: e.dockedTo.port ?? 0 });
      }
    }
    return out;
  }
}
