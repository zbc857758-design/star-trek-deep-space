import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_BINDINGS } from '../src/renderer/settings/preferences.js';
import { FirstOfficerTutorial, shouldOfferTutorial, TUTORIAL_KEY } from '../src/renderer/settings/firstOfficerTutorial.js';

const node = () => {
  const events = new Map();
  return { hidden: true, textContent: '',
    addEventListener: (n,f) => events.set(n,f),
    fire: (name,e) => events.get(name)?.(e) };
};
const memory=()=>{
  const storage=new Map();
  return {getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),storage};
};
function create(storage=memory(), bindings={...DEFAULT_BINDINGS}) {
  const fields=new Map('title line progress prev next skip map'.split(' ').map(x => [x,node()]));
  const panel=node(), flat=name=>fields.get(name);
  panel.querySelector=s=>flat(s.slice(10,-1));
  let maps=0;
  const tutor=new FirstOfficerTutorial({panel,preferences:{bindings},storage,openMap:()=>maps++});
  return {panel,flat,tutor,storage,bindings,maps:()=>maps};
}
test('offline eligible only, skip persists but manual reopen still works',()=>{
  assert.ok(shouldOfferTutorial({interactive:true,online:false}));
  assert.ok(!shouldOfferTutorial({interactive:true,online:true}));
  assert.ok(!shouldOfferTutorial({interactive:false,online:false}));
  assert.ok(!shouldOfferTutorial({interactive:true,online:false,autoShip:'Enterprise'}));
  const c=create();
  assert.ok(c.tutor.offer());
  assert.equal(c.panel.hidden,false);
  assert.match(c.flat('line').textContent,/我是您的大副/);
  c.flat('skip').fire('click');
  assert.ok(c.panel.hidden);
  assert.equal(c.storage.getItem(TUTORIAL_KEY),'skipped');
  assert.deepEqual([...c.storage.storage.keys()],[TUTORIAL_KEY]);
  const next=create(c.storage);
  assert.ok(!next.tutor.offer());
  next.tutor.reopen();
  assert.equal(next.panel.hidden,false);
  assert.equal(next.flat('title').textContent,'接管舰桥');
});
test('four lessons reflect custom controls and complete without changing storage beyond tutorial',()=>{
  const c=create();
  c.bindings.pitchDown='u'; c.bindings.warp='x';
  c.tutor.offer();
  const next=()=>c.flat('next').fire('click');
  next(); assert.match(c.flat('line').textContent,/U \/ S/);
  next(); assert.match(c.flat('title').textContent,/低速/);
  next(); assert.equal(c.flat('map').hidden,false);
  c.flat('map').fire('click'); assert.equal(c.maps(),1);
  next(); assert.match(c.flat('line').textContent,/按 X 启动曲速/);
  c.bindings.warp='h';c.tutor.refresh();assert.match(c.flat('line').textContent,/按 H 启动曲速/);
  next(); assert.ok(c.panel.hidden);
  assert.deepEqual([...c.storage.storage.entries()],[[TUTORIAL_KEY,'complete']]);
});
test('corrupt or inaccessible storage remains skippable; focus guard only intercepts button activation',()=>{
  const fallback=create({getItem(){throw 1;},setItem(){throw 1;}});
  assert.ok(fallback.tutor.offer());
  let intercepted=0;
  for(const [key,tagName] of [[' ','BUTTON'],['Enter','BUTTON'],['Escape','BUTTON'],['w','BUTTON'],[' ','DIV']]) {
    fallback.panel.fire('keydown',{key,target:{tagName},stopPropagation(){intercepted++;}});
  }
  assert.equal(intercepted,2);
  fallback.flat('skip').fire('click');
  assert.ok(fallback.panel.hidden);
  assert.ok(!fallback.tutor.offer());
});
