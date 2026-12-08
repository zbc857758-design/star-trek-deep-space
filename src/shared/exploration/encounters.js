import { frontierSystem, neighborSystem, siteInRange, surveySite } from './generator.js';
import { buoyRequestPosition, validBuoyReceipt } from './buoy.js';
import { validDiplomaticReceipt } from './diplomacy.js';
import { shadowPlan } from './shadow.js';
import { inScienceRange } from './scienceRange.js';

const STORIES=Object.freeze({
  ruins:Object.freeze({
    name:'非制式结构回波',
    objective:'巡航传感器发现一组规则回波。可主动设航线近距离复查。',
    discovery:'单次回波不足以判定来源；从三个不同方向作被动观测。',
    actions:Object.freeze(['绘制轮廓','保持距离离开']),
  }),
  distress:Object.freeze({
    name:'衰减求救信号',
    objective:'一段旧求救信号仍在重复。可抵达信标确认来源。',
    discovery:'信标只有航向和时间戳。它指向第二处坐标，尚未证实有人撤离。',
    actions:Object.freeze(['定位撤离中继','结束调查']),
  }),
  rescue:Object.freeze({
    name:'漂移救生舱',
    objective:'短脉冲符合救生舱的通用呼号。靠近确认生命迹象。',
    discovery:'三位乘员仍在舱内。靠近并减小相对速度后，可以把人员传送进舰上医务室。',
    actions:Object.freeze(['传送乘员上舰','送往地球医疗中继','未接人前撤出']),
  }),
  buoy:Object.freeze({
    name:'行星轨道浮标委托',
    objective:'测绘阵列请求在本地行星布放一枚无推力科研浮标。先扫描委托信号。',
    discovery:'浮标完全继承释放时的运动。请先建立安全的近圆轨道，停在原地或高速掠过都不能投放。',
    actions:Object.freeze(['进入科研轨道','释放科学浮标','取消布放']),
  }),
  escort:Object.freeze({
    name:'迷航货运呼号',
    objective:'一艘民用货舰仍在广播会合坐标。靠近扫描以确认情况。',
    discovery:'货舰失去了导航指引。用高速脉冲 1 档与它同向、保持编队至安全交接区；不要开曲速。',
    actions:Object.freeze(['与货舰会合','同航护送','解除护航']),
  }),
  facility:Object.freeze({
    name:'濒失电的休眠设施',
    objective:'传感器捕捉到休眠设施的短促自检。近距扫描供电状态。',
    discovery:'设施只剩一份电力。引导天线与档案读取器只能恢复其一，供电后不能改选。',
    actions:Object.freeze(['给救援导航供电','给档案台供电','不干预离开']),
  }),
  contact:Object.freeze({
    name:'未知接触边界',
    objective:'探测到主动回应。可前往边界观察，不代表已经进入对方领地。',
    discovery:'边界只返回了一串静默标记。保持在安全距离，被动监听后才能确认对方是否欢迎交流。',
    actions:Object.freeze(['被动监听','许可后发送问候','保持距离退出']),
  }),
  mediation:Object.freeze({
    name:'重叠民用导航广播',
    objective:'两路民用广播在同一频道互相覆盖。靠近扫描，看看双方是否愿意协调。',
    discovery:'民运船队与科研观测组都愿意协调，但接收设备支持的频道不同。分别到两处通讯中继询问条件。',
    actions:Object.freeze(['询问双方','分配独立频道','退出协调']),
  }),
  shadow:Object.freeze({
    name:'被星光淹没的遗迹回波',
    objective:'行星附近有一个周期性弱回波，可先测到受日照影响的基准。',
    discovery:'直射星光遮住了遗迹的信号。沿行星外围转入背阴，再用低干扰仪器观测。',
    actions:Object.freeze(['前往行星背阴区','在安全高度观测','放弃调查']),
  }),
  mirror:Object.freeze({
    name:'自报捷径的信号',
    objective:'一条未登记航路正在广播。可由舰长决定是否靠近验证。',
    discovery:'一打主动扫描，捷径的读数突然折返。有人在伪造航标；惯性测绘标出一条绕开的安全廊道。',
    actions:Object.freeze(['记录亚光速绕行','撤出调查']),
  }),
  anomaly:Object.freeze({
    name:'偏置引力回波',
    objective:'记录到未知的周期性偏差。可近距离复查，也可以略过。',
  }),
  voyager:Object.freeze({
    name:'古老探测器回波',
    objective:'收到极微弱的旧式无线电特征。可调整航线确认目标。',
    discovery:'确认是早期人类的窄带信标。只有低相对速度且精确指向时才能分辨完整遥测。',
    actions:Object.freeze(['对准漂移中的信标','低速被动收录','不干预其飞行']),
  }),
});

// Fingerprint the canonical campaign, not wall clock, visits, or menu refreshes.
// No dependency on random-number state shared with rendering.
const Q_DEBRIEF=Object.freeze({
  discovery:'扫描完成的一刻，Q 承认这片回波是他布置的考验。只有一组读数在两轮里完全相同。',
  actions:Object.freeze(['核对重复回波','结束调查并离开']),
});

function fingerprint(seed, input) {
  let hash=(2166136261 ^ seed) >>> 0;
  for (let i=0;i<input.length;i++) hash=Math.imul(hash ^ input.charCodeAt(i),16777619) >>> 0;
  hash=Math.imul(hash ^ (hash >>> 16),0x7feb352d) >>> 0;
  return (hash ^ (hash >>> 15)) >>> 0;
}

function site(namespace, kind, position) {
  return Object.freeze({
    id:'encounter-'+kind+'-'+namespace.replaceAll('-',''),
    kind, ...STORIES[kind], orbitPos_m:Object.freeze(position),
    arrival_m:150000,
  });
}

const shift=(position, delta)=>position.map((n,i)=>n+delta[i]);

/** Optional map sites. Calling this function never discovers them or starts a task. */
export function encounterSites(universe, systemId) {
  // Validate the seed/namespace/version even in Sol (same contract as generator.js).
  const anchor=surveySite(universe);
  const {namespace,seed}=universe;
  if (systemId==='sol') {
    const sites=[site(namespace,'ruins',shift(anchor.orbitPos_m,[-18000000,21000000,-17000000]))];
    if (fingerprint(seed,namespace+':voyager-1:v1') % 64 === 0) {
      sites.push(site(namespace,'voyager',shift(anchor.orbitPos_m,[-28000000,41000000,35000000])));
    }
    return Object.freeze(sites);
  }
  const neighbor=neighborSystem(universe);
  if (systemId===neighbor.id) {
    const sites=[site(namespace,'distress',shift(neighbor.arrival,[11000000,6000000,9000000]))];
    if (fingerprint(seed,namespace+':facility:v1') % 4 !== 0) {
      sites.push(site(namespace,'facility',shift(neighbor.arrival,[7000000,5000000,24000000])));
    }
    if (fingerprint(seed,namespace+':buoy:v1') % 4 < 3) {
      sites.push(site(namespace,'buoy',buoyRequestPosition(neighbor)));
    }
    if (fingerprint(seed,namespace+':escort:v1') % 4 < 3) {
      sites.push(site(namespace,'escort',shift(neighbor.arrival,[23_000_000,11_000_000,-12_000_000])));
    }
    if (fingerprint(seed,namespace+':rescue:v1') % 4 < 3) {
      sites.push(site(namespace,'rescue',shift(neighbor.arrival,[15000000,3000000,-19000000])));
    }
    return Object.freeze(sites);
  }
  const frontier=frontierSystem(universe);
  if (systemId===frontier.id) {
    const sites=[site(namespace,'contact',shift(frontier.arrival,[-2000000,4500000,18000000]))];
    if (fingerprint(seed,namespace+':unknown-field:v1') % 16 === 0) {
      sites.push(site(namespace,'anomaly',shift(frontier.arrival,[4500000,9000000,-12000000])));
    }
    if (fingerprint(seed,namespace+':mirror:v1') % 2 === 0) {
      sites.push(site(namespace,'mirror',shift(frontier.arrival,[16000000,-4000000,-19000000])));
    }
    if (fingerprint(seed,namespace+':mediation:v1') % 4 < 3) {
      sites.push(site(namespace,'mediation',shift(frontier.arrival,[21_000_000,13_000_000,12_000_000])));
    }
    if (fingerprint(seed,namespace+':shadow:v1') % 4 < 3) {
      sites.push(site(namespace,'shadow',shadowPlan(frontier).daylight));
    }
    return Object.freeze(sites);
  }
  return Object.freeze([]);
}

/**
 * Validate explicit local discovery; never issues a reward or marks a body/system
 * explored. Caller requires normal flight and persists this receipt in its ledger.
 */
export function discoverEncounter(universe, systemId, id, position, seenIds=[]) {
  if (typeof id!=='string' || !Array.isArray(seenIds) || seenIds.includes(id)) return null;
  const target=encounterSites(universe,systemId).find(row=>row.id===id);
  if (!target || !siteInRange(target,position)) return null;
  return Object.freeze({id:target.id, kind:target.kind, status:'discovered'});
}


export const Q_PUZZLE=Object.freeze({
  prompt:'Q：哪个信号两次都没变？甲组 3–1–3 / 3–1–3；乙组 4–2–1 / 4–6–1。',
  mismatch:'乙组在第二轮变了。Q 让回波再响一次，你可以重试。',
  decoded:'Q 停止干扰。基准回波已校验，归档为「已解读」。',
  withdrawn:'你关闭主动扫描，选择离开。保留发现记录，归档为「已撤离」；没有核验回波。',
});

export const DISTRESS_RESULTS=Object.freeze({
  recovered:'已取得中继证据：三艘民船曾离港，接收站从未确认到达。幸存者状况仍未知。',
  withdrawn:'已结束调查：保留信标发现，未读取撤离记录。',
});

/** The second waypoint is charted only after the first signal is examined. */
export function distressRelay(universe, systemId, receipt) {
  if (receipt?.kind!=='distress' || receipt.status!=='discovered') return null;
  const beacon=encounterSites(universe,systemId).find(p=>p.kind==='distress' && p.id===receipt.id);
  if (!beacon) return null;
  const spread=fingerprint(universe.seed,beacon.id+':relay:v1') % 3_000_000;
  return Object.freeze({
    id:beacon.id+'-relay', name:'撤离记录中继',
    orbitPos_m:Object.freeze(shift(beacon.orbitPos_m,[12_000_000,3_000_000,-9_000_000-spread])),
    arrival_m:150_000,
  });
}

export const RUINS_RESULTS=Object.freeze({
  charted:'三向轮廓吻合：规则拱面与一条塌陷通道构成了人工遗迹。已被动测绘，未接触遗迹。',
  withdrawn:'已结束测绘：保留所取方位记录，未确认遗迹轮廓。',
});
export const RUINS_FULL_MASK=0b111;
const RUINS_BASELINES=Object.freeze([
  [16_000_000,3_000_000,0],[-8_000_000,3_000_000,13_856_406],[-8_000_000,3_000_000,-13_856_406],
]);

/** A three-sided baseline around the same source, sampled in any order. */
export function ruinsObservations(universe, systemId, receipt) {
  if (systemId!=='sol' || receipt?.kind!=='ruins' || receipt.status!=='discovered') return [];
  const origin=encounterSites(universe,systemId).find(p=>p.kind==='ruins' && p.id===receipt.id);
  if (!origin) return [];
  const turns=fingerprint(universe.seed,origin.id+':baseline:v1') % 4;
  return Object.freeze(RUINS_BASELINES.map(([x,y,z],i)=>{
    for (let turn=0;turn<turns;turn++) [x,z]=[-z,x];
    return Object.freeze({id:origin.id+'-view-'+i, name:'遗迹观测位 '+['甲','乙','丙'][i],
      orbitPos_m:Object.freeze(shift(origin.orbitPos_m,[x,y,z])), arrival_m:150_000, bit:1<<i});
  }));
}

export function ruinsSampleCount(mask=0) {
  return Number(!!(mask&1))+Number(!!(mask&2))+Number(!!(mask&4));
}

export const CONTACT_PROTOCOL=Object.freeze({
  minRange_m:90_000, hold_ms:6_000, maxGap_ms:1_800,
  invited:'对方发出接触许可：限此处短讯交流，未邀请你越过边界。',
  greeted:'已建立初次接触。双方交换识别讯号，约定不越过边界。',
  withdrawn:'已退出接触，未向对方发送问候。',
});

export function inContactBand(target, position) {
  return target?.kind==='contact' && siteInRange(target,position)
    && Math.hypot(...position.map((n,i)=>n-target.orbitPos_m[i]))>=CONTACT_PROTOCOL.minRange_m;
}

export const VOYAGER_PROTOCOL=Object.freeze({
  minRange_m:100_000, maxRange_m:210_000, maxRelative_m_s:110, maxAngle_deg:1.5,
  documented:'档案校勘吻合：旅行者 1 号。已收录遥测，没有改变探测器轨迹。（虚构未来航次）',
  withdrawn:'已离开古老信标，未收录遥测，也未干预探测器。',
});

// Small, deterministic apparent track around the original acquisition mark.
// This is an in-game ephemeris, not the real probe's course.
export function voyagerSignal(site,timestamp_ms) {
  if (site?.kind!=='voyager' || !Number.isFinite(timestamp_ms)) return null;
  const dt=timestamp_ms % 1_000_000;
  const phase=2*Math.PI*(dt/1_000_000+fingerprint(0,site.id+':track:v1')/2**32);
  const dx=10_000*Math.cos(phase), dz=6_000*Math.sin(phase);
  const rate_s=2*Math.PI/1000;
  return {...site,name:'漂移中的旧式信标',orbitPos_m:shift(site.orbitPos_m,[dx,0,dz]),
    velocity_m_s:[-10_000*rate_s*Math.sin(phase),0,6_000*rate_s*Math.cos(phase)]};
}

const finiteVector=v=>Array.isArray(v) && v.length===3 && v.every(Number.isFinite);
export function voyagerObservation(signal,position,velocity,forward) {
  if (!signal || ![position,velocity,forward].every(finiteVector)) return null;
  const line=signal.orbitPos_m.map((n,i)=>n-position[i]);
  const range=Math.hypot(...line), attitude=Math.hypot(...forward);
  const relative=Math.hypot(...velocity.map((n,i)=>n-signal.velocity_m_s[i]));
  if (!Number.isFinite(range) || !Number.isFinite(relative) || range===0 || !(attitude>=0.99 && attitude<=1.01)) return null;
  const cosine=line.reduce((sum,n,i)=>sum+n*forward[i],0)/(range*attitude);
  const offAxis=Math.acos(Math.max(-1,Math.min(1,cosine)))*180/Math.PI;
  const ready=range>=VOYAGER_PROTOCOL.minRange_m && range<=VOYAGER_PROTOCOL.maxRange_m
    && relative<=VOYAGER_PROTOCOL.maxRelative_m_s && offAxis<=VOYAGER_PROTOCOL.maxAngle_deg;
  return {range,relative,offAxis,ready};
}

function isVoyagerReceipt(telemetry) {
  return telemetry && Number.isInteger(telemetry.range_m)
    && telemetry.range_m>=VOYAGER_PROTOCOL.minRange_m && telemetry.range_m<=VOYAGER_PROTOCOL.maxRange_m
    && Number.isInteger(telemetry.relative_mm_s)
    && telemetry.relative_mm_s>=0 && telemetry.relative_mm_s<=1000*VOYAGER_PROTOCOL.maxRelative_m_s
    && Number.isInteger(telemetry.angle_mdeg)
    && telemetry.angle_mdeg>=0 && telemetry.angle_mdeg<=1000*VOYAGER_PROTOCOL.maxAngle_deg;
}
export const FACILITY_RESULTS=Object.freeze({
  'guidance-verified':'已从现场验证救援导航正常广播。可继续使用星图上的引导航点；设施档案未读取。',
  'archive-saved':'已保存最后一份人员转运档案，尚无幸存证明。未恢复救援导航。',
  withdrawn:'已离开休眠设施，未完成后续验证或读取。',
});
export const isFacilityPower=value=>value==='guidance' || value==='archive';

export function facilityGuidance(universe,systemId,receipt) {
  if (receipt?.kind!=='facility' || receipt.status!=='discovered' || receipt.facilityPower!=='guidance') return null;
  const facility=encounterSites(universe,systemId).find(point=>point.id===receipt.id && point.kind==='facility');
  if (!facility) return null;
  return Object.freeze({id:facility.id+'-guidance',name:'已点亮的救援引导信标',
    orbitPos_m:Object.freeze(shift(facility.orbitPos_m,[17_000_000,-4_000_000,-6_000_000])),
    arrival_m:150_000});
}

export const MIRROR_PROTOCOL=Object.freeze({
  length_m:1_200_000, width_m:190_000, entryRange_m:155_000, endSlack_m:75_000,
  maxStep_m:300_000, maxGap_ms:1750,
  verified:'已沿安全廊道完成亚光速测绘。伪捷径已标注；原返航航路从未受影响。',
  withdrawn:'已离开伪航标，未完成廊道测绘。舰船与返航路线照常可用。',
});

export function mirrorCorridor(universe,systemId,receipt) {
  if (receipt?.kind!=='mirror' || receipt.status!=='discovered') return null;
  const source=encounterSites(universe,systemId).find(point=>point.id===receipt.id && point.kind==='mirror');
  if (!source) return null;
  const entry=Object.freeze({id:source.id+'-in',name:'安全廊道入口',corridorRole:'entry',
    orbitPos_m:Object.freeze(shift(source.orbitPos_m,[2_600_000,0,0])),arrival_m:150_000});
  const exit=Object.freeze({id:source.id+'-out',name:'安全廊道出口',corridorRole:'exit',
    orbitPos_m:Object.freeze(shift(entry.orbitPos_m,[MIRROR_PROTOCOL.length_m,0,0])),arrival_m:150_000});
  return Object.freeze({entry,exit});
}

export function measureMirrorCorridor(corridor,position) {
  if (!corridor || !finiteVector(position)) return null;
  const [along,y,z]=position.map((n,i)=>n-corridor.entry.orbitPos_m[i]);
  return {along,lateral:Math.hypot(y,z)};
}

export function inMirrorCorridor(reading) {
  return reading && reading.lateral<=MIRROR_PROTOCOL.width_m
    && reading.along>=-MIRROR_PROTOCOL.entryRange_m
    && reading.along<=MIRROR_PROTOCOL.length_m+MIRROR_PROTOCOL.endSlack_m;
}

export const RESCUE_PROTOCOL=Object.freeze({
  passengers:3, speed_mps:180,
  delivered:'地球医疗中继已确认接收三位乘员。医务室不再有待移交乘员。',
  withdrawn:'未接人，已退出救援。救生舱未被拖带或改动。',
});

export function rescueSignal(site,timestamp_ms) {
  if (site?.kind!=='rescue' || !Number.isFinite(timestamp_ms)) return null;
  const angle=(timestamp_ms % 600_000)/600_000*Math.PI*2;
  return {...site,orbitPos_m:shift(site.orbitPos_m,[2200*Math.cos(angle),0,1400*Math.sin(angle)]),
    velocity_m_s:[-2200*Math.PI/300*Math.sin(angle),0,1400*Math.PI/300*Math.cos(angle)]};
}

export function canBoardRescue(signal,position,velocity) {
  return !!signal && siteInRange(signal,position) && finiteVector(velocity)
    && Math.hypot(...velocity.map((n,i)=>n-signal.velocity_m_s[i]))<=RESCUE_PROTOCOL.speed_mps;
}

export function canHandOffRescue(region,position,velocity) {
  return region==='sol' && inScienceRange('earth',position) && finiteVector(velocity)
    && Math.hypot(...velocity)<=RESCUE_PROTOCOL.speed_mps;
}

export const SHADOW_RESULTS=Object.freeze({
  observed:'恒星完全被行星遮挡后，遗迹的周期轮廓第一次分辨清楚。已归档低干扰读数。',
  withdrawn:'已结束调查，只保留弱回波发现，未取得背阴观测。',
});

export function shadowSurvey(universe,systemId,receipt) {
  if (receipt?.kind!=='shadow' || receipt.status!=='discovered') return null;
  const region=frontierSystem(universe);
  if (systemId!==region.id) return null;
  const day=encounterSites(universe,systemId).find(row=>row.id===receipt.id && row.kind==='shadow');
  if (!day) return null;
  const plan=shadowPlan(region);
  const night=Object.freeze({id:day.id+'-safe-shade',name:'安全背阴观测区',
    orbitPos_m:Object.freeze(plan.shade),arrival_m:150_000});
  return {day,night,plan};
}

export function validEncounterOutcome(receipt,seed,planet) {
  if (receipt?.kind==='buoy') {
    return receipt.facilityPower===undefined && receipt.surveyMask===undefined
      && receipt.telemetry===undefined && receipt.invited===undefined && receipt.rescueAboard===undefined
      && receipt.negotiationMask===undefined && receipt.channelPlan===undefined
      && (receipt.outcome==='deployed' ? validBuoyReceipt(planet,receipt.buoy)
        : receipt.buoy===undefined && (receipt.outcome===undefined || receipt.outcome==='withdrawn'));
  }
  if (receipt?.buoy!==undefined) return false;
  if (receipt?.kind==='mediation') {
    return receipt.facilityPower===undefined && receipt.surveyMask===undefined
      && receipt.telemetry===undefined && receipt.invited===undefined && receipt.rescueAboard===undefined
      && validDiplomaticReceipt(receipt,seed);
  }
  if (receipt?.negotiationMask!==undefined || receipt?.channelPlan!==undefined) return false;
  if (receipt?.kind==='shadow' || receipt?.kind==='escort') {
    return receipt.facilityPower===undefined && receipt.surveyMask===undefined
      && receipt.telemetry===undefined && receipt.invited===undefined && receipt.rescueAboard===undefined
      && (receipt.outcome===undefined || receipt.outcome===(receipt.kind==='escort' ? 'arrived' : 'observed') || receipt.outcome==='withdrawn');
  }

  if (receipt?.rescueAboard!==undefined && (receipt.kind!=='rescue' || receipt.rescueAboard!==true)) return false;
  if (receipt?.kind==='rescue') {
    return receipt.facilityPower===undefined && receipt.surveyMask===undefined
      && receipt.telemetry===undefined && receipt.invited===undefined
      && (receipt.outcome===undefined
        || (receipt.rescueAboard===true && receipt.outcome==='delivered')
        || (receipt.rescueAboard===undefined && receipt.outcome==='withdrawn'));
  }

  if (receipt?.kind==='mirror') {
    return receipt.facilityPower===undefined && receipt.surveyMask===undefined
      && receipt.telemetry===undefined && receipt.invited===undefined
      && (receipt.outcome===undefined || receipt.outcome==='verified' || receipt.outcome==='withdrawn');
  }

  if (receipt?.facilityPower!==undefined && (receipt.kind!=='facility' || !isFacilityPower(receipt.facilityPower))) return false;
  if (receipt?.kind==='facility') {
    return receipt.surveyMask===undefined && receipt.telemetry===undefined && receipt.invited===undefined
      && (receipt.outcome===undefined || receipt.outcome==='withdrawn'
        || (receipt.facilityPower==='guidance' && receipt.outcome==='guidance-verified')
        || (receipt.facilityPower==='archive' && receipt.outcome==='archive-saved'));
  }

  if (receipt?.telemetry!==undefined && receipt.kind!=='voyager') return false;
  if (receipt?.kind==='voyager') return receipt.invited===undefined && receipt.surveyMask===undefined
    && (receipt.outcome==='documented' ? isVoyagerReceipt(receipt.telemetry)
      : receipt.telemetry===undefined && (receipt.outcome===undefined || receipt.outcome==='withdrawn'));

  if (receipt?.invited!==undefined && (receipt.kind!=='contact' || receipt.invited!==true)) return false;
  if (receipt?.kind==='contact') {
    return receipt.surveyMask===undefined && (receipt.outcome===undefined
      || receipt.outcome==='withdrawn' || (receipt.outcome==='greeted' && receipt.invited===true));
  }
  if (receipt?.kind==='ruins') {
    const mask=receipt.surveyMask===undefined ? 0 : receipt.surveyMask;
    if (!Number.isInteger(mask) || mask<0 || mask>RUINS_FULL_MASK) return false;
    return mask===RUINS_FULL_MASK ? receipt.outcome==='charted'
      : receipt.outcome===undefined || receipt.outcome==='withdrawn';
  }
  if (receipt?.surveyMask!==undefined) return false;
  if (receipt?.outcome === undefined) return true;
  if (receipt.kind==='anomaly') return receipt.outcome==='decoded' || receipt.outcome==='withdrawn';
  if (receipt.kind==='distress') return receipt.outcome==='recovered' || receipt.outcome==='withdrawn';
  return false;
}

export function qChoiceResult(receipt, choice) {
  if (receipt?.kind!=='anomaly' || receipt.status!=='discovered' || receipt.outcome!==undefined) return null;
  if (choice==='repeat-a') return 'decoded';
  if (choice==='repeat-b') return 'mismatch';
  if (choice==='withdraw') return 'withdrawn';
  return null;
}

// The Q/false-reading reveal is intentionally absent from its map/site data.
// Present this only after an actual validated discovery receipt has been stored.
export function encounterDebrief(receipt) {
  if (!receipt || receipt.status!=='discovered' || !Object.hasOwn(STORIES,receipt.kind)) return null;
  const details=receipt.kind==='anomaly' ? Q_DEBRIEF : STORIES[receipt.kind];
  return Object.freeze({discovery:details.discovery,actions:details.actions});
}
