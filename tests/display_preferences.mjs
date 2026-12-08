import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bindDisplayPreferences,HUD_KEY} from '../src/renderer/settings/displayPreferences.js';
import {parseWarpFactor} from '../src/renderer/opsMenu.js';
test('warp field uses literal decimals and rejects mixed text',()=>{
  assert.equal(parseWarpFactor('5.5'),5.5);
  assert.equal(parseWarpFactor('9,975'),9.975);
  assert.equal(parseWarpFactor('.5'),.5);
  assert.equal(parseWarpFactor('55'),55);
  for(const bad of ['abc','5.5.6','1e4',' ','Infinity','-2','0x10'])assert.equal(parseWarpFactor(bad),null);
});
test('sensible default, large HUD persists, and reset clears the saved preference',()=>{
  const values=new Map([[HUD_KEY,'999']]);
  const storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  const css=new Map(),root={style:{setProperty:(k,v)=>css.set(k,v)}};
  let change;const scale={addEventListener:(_,f)=>{change=f;}};
  const c=bindDisplayPreferences({root,scale,storage});
  assert.equal(scale.value,'100');
  scale.value='130';change();
  assert.equal(values.get(HUD_KEY),'130');
  assert.equal(css.get('--hud-user-scale'),'1.3');
  assert.equal(bindDisplayPreferences({root,scale,storage}) instanceof Object,true);
  assert.equal(scale.value,'130');
  c.reset();
  assert.equal(css.get('--hud-user-scale'),'1');
  assert.equal(values.has(HUD_KEY),false);
});
