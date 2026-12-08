import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_BINDINGS } from '../src/renderer/settings/preferences.js';
import { FirstOfficerTutorial, bridgeLessons, shouldOfferTutorial, TUTORIAL_KEY } from '../src/renderer/settings/firstOfficerTutorial.js';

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
test('the complete bridge course is navigable, uses current bindings, and preserves game data',()=>{
  const c=create();
  c.bindings.pitchDown='u'; c.bindings.warp='x'; c.bindings.impulseToggle='t';
  const lessons=bridgeLessons(c.bindings);
  c.tutor.offer();
  const next=()=>c.flat('next').fire('click');
  for(const [i,lesson] of lessons.entries()){
    next();
    assert.equal(c.flat('title').textContent,lesson.title);
    assert.equal(c.flat('progress').textContent,`${i+1} / ${lessons.length}`);
    assert.equal(c.flat('map').hidden,!lesson.map);
    assert.equal(c.flat('prev').hidden,i===0);
    if(i===0)assert.match(c.flat('line').textContent,/U \/ S/);
    if(lesson.title==='高速脉冲与制动')assert.match(c.flat('line').textContent,/T 启动或制动/);
    if(lesson.title==='在星图设定航线'){
      c.flat('map').fire('click');assert.equal(c.maps(),1);
      c.flat('prev').fire('click');
      assert.equal(c.flat('title').textContent,'高速脉冲与制动');
      next();assert.equal(c.flat('title').textContent,lesson.title);
    }
    if(lesson.title==='执行曲速与抵达'){
      assert.match(c.flat('line').textContent,/按 X 启动曲速/);
      c.bindings.warp='h';c.tutor.refresh();assert.match(c.flat('line').textContent,/按 H 启动曲速/);
    }
    assert.equal(c.storage.storage.size,0);
  }
  assert.equal(c.flat('next').textContent,'完成');
  next();
  assert.ok(c.panel.hidden);
  assert.deepEqual([...c.storage.storage.entries()],[[TUTORIAL_KEY,'complete']]);
  const later=create(c.storage);
  assert.equal(later.tutor.offer(),false);
  later.tutor.reopen();
  assert.equal(later.flat('progress').textContent,`1 / ${lessons.length}`);
});
test('the course explains exact startup, decimal input, arrival, docking, and the offline science loop',()=>{
  const lessons=bridgeLessons(DEFAULT_BINDINGS);
  assert.equal(lessons.length,11);
  const brief=title=>lessons.find(x=>x.title===title).briefing;
  assert.match(brief('设定曲速因子'),/顶部「曲速」.*5\.5.*Enter.*1 → 4 → 1/);
  assert.match(brief('执行曲速与抵达'),/已抵达.*测绘、入轨/);
  assert.match(brief('船坞对接与离泊'),/先挑空闲接口.*解除对接/);
  assert.match(brief('科研训练：扫描与上传'),/银河探索 · 训练远征.*设置月球航线.*扫描月球.*舰上上传月球测绘.*不用返航/);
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
