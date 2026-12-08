import assert from 'node:assert/strict';
import test from 'node:test';
import {createGalaxyOverview,galaxyOverviewModel} from '../src/renderer/galaxyOverview.js';
import {neighborSystem,frontierSystem} from '../src/shared/exploration/generator.js';
import {firstGalaxySummary} from '../src/shared/galaxy/firstLane.js';
import {sevenLaneSummary} from '../src/shared/galaxy/sevenLane.js';
import {orbitPreviewLane,PREVIEW_CONFIG} from '../src/shared/galaxy/orbitPreviewLane.js';

const universe={namespace:'12345678-1234-4234-9234-123456789abc',seed:182,generation:1};
const neighbor=neighborSystem(universe),frontier=frontierSystem(universe);
const full={region:'sol',neighbor,frontier,galaxy:firstGalaxySummary(universe),seven:sevenLaneSummary(universe),
  orbitPreviews:Object.keys(PREVIEW_CONFIG).map(kind=>orbitPreviewLane(universe,kind)).filter(Boolean)};

test('free mode and pre-unlock exploration show Sol only; initial lane appears only with its departure',()=>{
  const free=galaxyOverviewModel(null,null);
  assert.equal(free.mode,'free');
  assert.deepEqual(free.locations.map(({id,current,target})=>[id,current,target]),[['sol',true,null]]);
  assert.equal(galaxyOverviewModel({region:'sol'},null).locations.length,1);
  assert.deepEqual(galaxyOverviewModel({region:'sol',neighbor},null).locations.map(x=>x.id),['sol',neighbor.id]);
});

test('the known chart uses matching real departure IDs, ignores malformed and duplicated lanes',()=>{
  const lanes=[neighbor,frontier,full.galaxy,full.seven,...full.orbitPreviews];
  const result=galaxyOverviewModel({...full,orbitPreviews:[
    ...full.orbitPreviews, neighbor, {id:'bad',departure:{id:'wrong',orbitPos_m:[0,0,NaN]}},
  ]},null);
  assert.equal(result.locations.length,lanes.length+1);
  assert.deepEqual(result.locations.slice(1).map(x=>[x.id,x.target]),lanes.map(x=>[x.id,x.departure.id]));
  assert.equal(result.locations.filter(x=>x.current).length,1);
  assert.ok(result.locations.some(x=>x.type==='拉格朗日三体观测区'));
  assert.ok(result.locations.some(x=>x.type==='致密天体观测区'));
});

test('in a remote region only the matching local return gate is selectable',()=>{
  const snapshot={...full,region:frontier.id};
  const away=galaxyOverviewModel(snapshot,frontier);
  assert.deepEqual(away.locations.filter(x=>x.current).map(x=>x.id),[frontier.id]);
  assert.deepEqual(away.locations.filter(x=>x.target).map(x=>[x.id,x.target]),[['sol',frontier.returnGate.id]]);
  assert.ok(galaxyOverviewModel(snapshot,neighbor).locations.every(x=>!x.target));
  assert.ok(galaxyOverviewModel(snapshot,null).locations.every(x=>!x.target));
});

function fakeDOM() {
  const doc={};
  class Node {
    constructor(tag){this.tag=tag;this.ownerDocument=doc;this.attrs={};this.dataset={};this.children=[];
      this.classList={add:cls=>{this.className=[this.className,cls].filter(Boolean).join(' ');}};this.events={};}
    setAttribute(k,v){this.attrs[k]=String(v);}
    append(...nodes){this.children.push(...nodes);}
    replaceChildren(...nodes){this.children=nodes;}
    contains(node){return this===node||this.children.some(x=>x.contains(node));}
    addEventListener(type,fn){this.events[type]=fn;}
    select(tag){return this.children.flatMap(n=>[...(n.tag===tag?[n]:[]),...n.select(tag)]);}
    focus(){if(!this.disabled)doc.activeElement=this;}
    click(){if(!this.disabled)this.events.click?.();}
  }
  doc.createElement=tag=>new Node(tag);doc.createElementNS=(_ns,tag)=>new Node(tag);
  return {doc,container:doc.createElement('section')};
}

test('keyboard-addressable real controls select lanes, preserve focus on repeat draw, and obey flight locks',()=>{
  const {doc,container}=fakeDOM(), selected=[];
  const view=createGalaxyOverview(container,{onSelectTarget:id=>selected.push(id)});
  view.update(null,null);
  assert.match(container.select('p')[0].textContent,/单人自由模式仅开放太阳系/);
  assert.equal(container.select('button').length,0);
  view.update(full,null);
  const button=container.select('button')[0];
  assert.match(button.attrs['aria-label'],/未编目邻星系/);
  button.focus();
  view.update({...full},null);
  assert.equal(container.select('button')[0],doc.activeElement);
  button.click();
  assert.deepEqual(selected,[neighbor.departure.id]);
  view.update(full,null,{navigationAvailable:false});
  assert.ok(container.select('button').every(x=>x.disabled));
  container.select('button')[0].click();
  assert.equal(selected.length,1);
  view.update({...full,region:neighbor.id},neighbor);
  assert.equal(container.select('button').length,1);
  container.select('button')[0].click();
  assert.deepEqual(selected,[neighbor.departure.id,neighbor.returnGate.id]);
  assert.match(container.select('figcaption')[0].textContent,/非距离或坐标比例尺/);
});

test('P1 free roam lists unknown routes with selectable authentic departure IDs without a job gate',()=>{
  const route={id:'delta/0',name:'Internal name',departure:{id:'gate/delta',orbitPos_m:[1,2,3]}};
  let m=galaxyOverviewModel({freeRoam:true,region:'sol',visitedRegions:[],galaxy:route},null);
  assert.equal(m.locations[1].target,'gate/delta');assert.equal(m.locations[1].type,'未到访');
  assert.match(m.locations[1].name,/未知/);
  m=galaxyOverviewModel({freeRoam:true,region:'sol',visitedRegions:['delta/0'],galaxy:route},null);
  assert.equal(m.locations[1].name,'Internal name');
});
