// Player actions are requests. The campaign store derives the response from
// the modeled society, then archives only those stages both sides actually took.
export const DIPLOMACY_DELAY_ms=4200;
export function replyForCivilization(civilization){
  if((civilization?.tech?.comms??0)<2)return null;
  if(civilization.stance==='non-interference')return 'declines';
  return civilization.stance==='guarded'?'restricted':'invitation';
}
const time=t=>Number.isSafeInteger(t)&&t>0;
export function validDiplomacy(log,study,civilization,observer){
  const reply=replyForCivilization(civilization);
  return !!log&&!!study&&!!reply&&time(log.openedAt_ms)&&log.openedAt_ms>=study.time_ms
    && (log.replyAt_ms===undefined
      ? log.response===undefined&&log.closedAt_ms===undefined&&log.decision===undefined&&log.contactObserver===undefined
      : time(log.replyAt_ms)&&log.replyAt_ms-log.openedAt_ms>=DIPLOMACY_DELAY_ms&&log.response===reply
        && (log.decision===undefined
          ? log.closedAt_ms===undefined&&log.contactObserver===undefined
          : ['withdrawn','exchanged'].includes(log.decision)&&reply!=='declines'&&time(log.closedAt_ms)&&log.closedAt_ms>=log.replyAt_ms
            && (log.decision==='exchanged'?log.contactObserver===observer:log.contactObserver===undefined)));
}
export function publicDiplomacy(log,civilization){
  if(!log)return undefined;
  if(log.replyAt_ms===undefined)return {stage:'waiting',readyAt_ms:log.openedAt_ms+DIPLOMACY_DELAY_ms};
  if(log.response==='declines')return {stage:'declined'};
  if(log.decision==='withdrawn')return {stage:'withdrawn'};
  if(log.decision==='exchanged')return {stage:'confirmed',observer:log.contactObserver,at_ms:log.closedAt_ms,
    channel:log.response==='restricted'?'restricted':'open'};
  // This is a willingness/capability flag, not a ship or interception.
  return {stage:'offered',channel:log.response==='restricted'?'restricted':'open',
    canDiscussRendezvous:log.response==='invitation'&&civilization.signal&&civilization.tech.propulsion>=4};
}
