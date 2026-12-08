import test from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion } from 'three';
import { NpcCombat } from '../src/renderer/combat/npcCombat.js';
import { CombatSystem } from '../src/renderer/combat/CombatSystem.js';
import { mayInitiateEngagement, SELF_DEFENSE_WINDOW_S } from '../src/renderer/combat/engagementPolicy.js';

const vessel = (role='friendly', hostility='wary', faction='neutral') => ({
  name:role, def:{role,hostility,faction}, pos:[0,0,500], quat:new Quaternion(), vel:[0,0,0], static:true,
});
const playerDef={role:'player', faction:'federation'};
function fixture(...ships) {
  let player={id:'test-player',pos:[0,0,0],alive:true,def:playerDef};
  const fires=[];
  const ai=Object.assign(Object.create(NpcCombat.prototype), {
    aiShips:ships, states:new Map(), retaliations:new Map(),time:0,
    getPlayer:()=>player,torpedoes:{update(){}}, fx:{scene:{remove(){}}},
    _initState(ship) {
      const st={beam:{update(){}},target:null,phaserCd:0,torpCd:0};
      this.states.set(ship,st);return st;
    },
    _fire(ship,st) {fires.push([ship,st.target]);},
  });
  return {ai,fires,setPlayer(next){player={...player,...next};}};
}

test('legacy enemy tagging, faction and proximity never alone trigger a volley',()=>{
  const enemy=vessel('enemy'), friendly=vessel(), undecided=vessel('neutral','wary','romulan');
  const {ai,fires}=fixture(enemy,friendly,undecided);
  ai.update(1,{});
  assert.deepEqual(fires,[]);
  assert.equal(ai.states.size,0);
});

test('only authored implacable enemies initiate against an eligible ship',()=>{
  const {ai,fires}=fixture(vessel('enemy','implacable','romulan'));
  ai.update(1,{});
  assert.equal(fires[0][1].type,'player');
  const ally=vessel('enemy','implacable','federation');
  assert.equal(mayInitiateEngagement(ally,{def:playerDef}),false);
  assert.equal(mayInitiateEngagement(vessel('friendly','implacable'),{def:playerDef}),false);
  assert.equal(mayInitiateEngagement(vessel('enemy','implacable'),vessel('enemy')),false);
});

test('only the ship that suffered damage retaliates; switched player ID and expiry clear permission',()=>{
  const victim=vessel(), bystander=vessel('neutral');
  const {ai,fires,setPlayer}=fixture(victim,bystander);
  ai.recordPlayerHit(victim,'different-ship');
  ai.update(.1,{});
  assert.equal(fires.length,0);
  ai.recordPlayerHit(victim,'test-player');
  ai.update(.1,{});
  assert.deepEqual(fires.map(([ship])=>ship),[victim]);
  setPlayer({id:'different-ship'});
  ai.update(.1,{});
  assert.equal(fires.length,1);
  ai.recordPlayerHit(victim,'different-ship');
  ai.update(SELF_DEFENSE_WINDOW_S+1,{});
  assert.equal(fires.length,1);
});

test('defense against an NPC targets the real attacker, not the nearby player',()=>{
  const victim=vessel(), attacker=vessel('enemy');
  const {ai,fires}=fixture(victim,attacker);
  ai._recordShipHit(victim,attacker);
  ai.update(.1,{});
  assert.equal(fires.length,1);
  assert.equal(fires[0][1].ship,attacker);
});

test('damage hook is emitted only for a real surviving player weapon hit, never generic damage or lock',()=>{
  const target={group:{}};
  const hits=[];
  const system=Object.assign(Object.create(CombatSystem.prototype),{
    aiHealth:new Map([[target,{hull:100,shield:100}]]),aiShields:new Map(),
    onPlayerHit:(...args)=>hits.push(args),def:{id:'test-player'},
  });
  system.lock=target;
  assert.equal(system.damageShip(target,10,10),true);
  assert.equal(system._damage(target,0,0,true),false);
  assert.deepEqual(hits,[]);
  assert.equal(system._damage(target,10,10,true),true);
  assert.deepEqual(hits,[[target,'test-player']]);
});
