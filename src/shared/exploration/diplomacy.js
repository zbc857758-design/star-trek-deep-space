// Local patrol: two civil operators need disjoint relay channels.
export const DIPLOMACY=Object.freeze({
  channels:Object.freeze(['甲','乙','丙']),
  names:Object.freeze(['民运船队','科研观测组']),
  both:3,
  settled:'双方接受独立频道。星图已启用各自的分流导航信标。',
  withdrawn:'已退出协调；双方尚未改变广播或航线。',
});
const shift=(p,delta)=>p.map((x,i)=>x+delta[i]);
const point=(site,suffix,name,delta)=>({
  id:site.id+'-'+suffix,name,orbitPos_m:shift(site.orbitPos_m,delta),arrival_m:150_000,
});

export function diplomaticTerms(seed) {
  const a=(seed>>>2)%3;
  return [[a,(a+1)%3],[(seed>>>9)%3]];
}
export function validAllocation(seed,plan) {
  if (!Array.isArray(plan) || plan.length!==2 || plan[0]===plan[1]) return false;
  return diplomaticTerms(seed).every((slots,i)=>slots.includes(plan[i]));
}
export function diplomacyContacts(site) {
  return [
    point(site,'civil-0','民运船队 · 通讯中继',[3_000_000,3_000_000,5_000_000]),
    point(site,'civil-1','科研观测组 · 通讯中继',[5_000_000,-2_000_000,-4_000_000]),
  ];
}
const LANE_OFFSETS=[
  [7_000_000,0,9_000_000],[9_000_000,2_000_000,2_000_000],[10_000_000,-1_000_000,-7_000_000],
];
export function diplomacyRoutes(site,seed,receipt) {
  if (receipt?.outcome!=='settled' || !validAllocation(seed,receipt.channelPlan)) return [];
  return receipt.channelPlan.map((channel,operator)=>
    point(site,'channel-'+channel,DIPLOMACY.names[operator]+' · '+DIPLOMACY.channels[channel]+'频道分流信标',LANE_OFFSETS[channel]));
}

export function validDiplomaticReceipt(receipt,seed) {
  const mask=receipt.negotiationMask;
  if (mask!==undefined && (!Number.isInteger(mask) || mask<1 || mask>DIPLOMACY.both)) return false;
  if (receipt.outcome==='settled') return mask===DIPLOMACY.both && validAllocation(seed,receipt.channelPlan);
  return receipt.channelPlan===undefined && (receipt.outcome===undefined || receipt.outcome==='withdrawn');
}
