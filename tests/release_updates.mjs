import assert from 'node:assert/strict';
import test from 'node:test';
import { createReleaseUpdateChecker, UPDATE_ENDPOINT, UPDATE_REPOSITORY } from '../src/main/releaseUpdates.js';
import { mountReleaseUpdatePanel } from '../src/renderer/settings/releaseUpdatePanel.js';

const releasePage='https://github.com/'+UPDATE_REPOSITORY+'/releases';
function release(version='1.2.0',kind='setup.exe') {
  const tag='v'+version;
  const name='Enterprise-D-Flight-'+version+'-win-x64-'+kind;
  return {tag_name:tag,draft:false,prerelease:false,
    html_url:releasePage+'/tag/'+tag,assets:[{name,state:'uploaded',size:1234567,
      browser_download_url:releasePage+'/download/'+tag+'/'+name}]};
}
const response=(data,options={})=>new Response(JSON.stringify(data),{
  headers:{'content-type':'application/json'},...options});
const create=(options={})=>createReleaseUpdateChecker({
  platform:'win32',arch:'x64',version:'1.1.0',fetchRelease:()=>response(release()),...options});

test('opt in is local by default; manual check needs no opt-in; redirected requests are not followed',async()=>{
  let calls=0, pref=false;
  const options={readPreference:()=>pref,writePreference:x=>{pref=x;},fetchRelease:(url,req)=>{
    calls++;
    assert.equal(url,UPDATE_ENDPOINT);
    assert.equal(req.redirect,'error');
    assert.equal(req.credentials,'omit');
    assert.deepEqual(Object.keys(req.headers),['Accept']);
    assert.ok(req.signal instanceof AbortSignal);
    return response(release());
  }};
  const checker=create(options);
  assert.deepEqual(await checker.check('auto'),{status:'disabled'});
  assert.equal(calls,0);
  assert.equal(checker.enable('true'),false);
  assert.equal(checker.enable(true),true);
  assert.equal(create(options).settings().auto,true);
  checker.enable(false);
  assert.equal(create(options).settings().auto,false);
  assert.deepEqual(await checker.check('manual'),{status:'available',version:'1.2.0'});
  assert.equal(calls,1);
  const blocked=create({...options,platform:'linux'});
  assert.equal(blocked.settings().supported,false);
  assert.deepEqual(await blocked.check('manual'),{status:'unsupported'});
  assert.equal(calls,1);
});

test('strictly newer stable semver and exact Windows channel artifact',async()=>{
  for (const v of ['1.1.0','1.0.99']) {
    assert.equal((await create({fetchRelease:()=>response(release(v))}).check('manual')).status,'current');
  }
  for (const v of ['01.2.0','1.2.0-beta.1','1.2.0%2f','1.2.0/../x']) {
    assert.equal((await create({fetchRelease:()=>response(release(v))}).check('manual')).status,'no-release');
  }
  assert.equal((await create({portable:true}).check('manual')).status,'no-compatible-package');
  assert.equal((await create({portable:true,fetchRelease:()=>response(release('1.2.0','portable.zip'))}).check('manual')).status,'available');
  assert.equal((await create({fetchRelease:()=>response({...release(),draft:true})}).check('manual')).status,'no-release');
  assert.equal((await create({fetchRelease:()=>response({...release(),prerelease:true})}).check('manual')).status,'no-release');
  assert.equal((await create({fetchRelease:()=>response(release('1.10.0'))}).check('manual')).status,'available');
});

test('foreign and malformed URLs, redirects, large responses and errors never open',async()=>{
  for (const malformed of [
    {...release(),html_url:'https://github.com/other/repo/releases/tag/v1.2.0'},
    {...release(),html_url:release().html_url+'?next=https://foreign.invalid'},
    {...release(),assets:release().assets.map(x=>({...x,browser_download_url:'https://example.invalid/setup.exe'}))},
    {...release(),assets:release().assets.map(x=>({...x,state:'new'}))},
  ]) {
    const checker=create({fetchRelease:()=>response(malformed)});
    assert.equal((await checker.check('manual')).status,'no-compatible-package');
    assert.equal(await checker.confirmAndOpen({confirm:()=>assert.fail(),open:()=>assert.fail()}),false);
  }
  const oversized=create({fetchRelease:()=>response({...release(),body:'x'.repeat(270000)})});
  assert.equal((await oversized.check('manual')).status,'unavailable');
  const redirect=create({fetchRelease:()=>Response.redirect('https://example.invalid/api',302)});
  assert.equal((await redirect.check('manual')).status,'unavailable');
  const failed=create({fetchRelease:()=>{throw new Error('offline');}});
  assert.equal((await failed.check('manual')).status,'unavailable');
});

test('main release handoff requires confirmation and never accepts a URL from renderer',async()=>{
  let calls=0;
  const checker=create({readPreference:()=>true,fetchRelease:()=>{calls++;return response(release());}});
  const opened=[];
  const open=u=>opened.push(u);
  assert.equal(await checker.confirmAndOpen({confirm:()=>assert.fail(),open}),false);
  assert.strictEqual(checker.check('manual'),checker.check('auto'));
  assert.equal((await checker.check('auto')).status,'available');
  assert.equal(calls,1);
  assert.equal(await checker.confirmAndOpen({confirm:()=>false,open}),false);
  let allowed=true;
  assert.equal(await checker.confirmAndOpen({confirm:()=>{allowed=false;return true;},open,stillAllowed:()=>allowed}),false);
  const yes=checker.confirmAndOpen({confirm:async version=>{assert.equal(version,'1.2.0');return true;},open});
  assert.equal(await checker.confirmAndOpen({confirm:()=>assert.fail(),open}),false);
  assert.equal(await yes,true);
  assert.deepEqual(opened,[releasePage+'/tag/v1.2.0']);
});

function panelDoc() {
  const items={};
  return {getElementById: name=>items[name] ??= {hidden:true,dataset:{},event:{},
    addEventListener(k,f){this.event[k]=f;},
    fire(k){return this.event[k]();},
  }};
}
const tick=()=>new Promise(r=>setImmediate(r));
test('start-screen controls remain offline by default, persist choice, and show result',async()=>{
  const doc=panelDoc(), $=id=>doc.getElementById('ss-updates'+id);
  const calls=[];
  const api={updateSettings:async()=>({supported:true,current:'1.1.0',auto:false,portable:true}),
    updateCheck:async mode=>{calls.push(mode);return {status:'available',version:'1.2.0'};},
    updateEnable:async auto=>{calls.push(auto);return true;},
    updateOpenRelease:async(...args)=>{assert.equal(args.length,0);calls.push('open');}};
  await mountReleaseUpdatePanel(api,doc);
  assert.equal($('').hidden,false);
  assert.equal($('-auto').checked,false);
  assert.match($('-status').textContent,/1\.1\.0.*便携版/);
  assert.deepEqual(calls,[]);
  $('-auto').checked=true;
  await $('-auto').fire('change');
  $('-check').fire('click'); await tick();
  assert.equal($('-open').hidden,false);
  assert.equal($('').open,true);
  assert.match($('-status').textContent,/1\.2\.0/);
  await $('-open').fire('click');
  assert.deepEqual(calls,[true,'manual','open']);
  const next=panelDoc();
  await mountReleaseUpdatePanel({...api,updateSettings:async()=>({supported:true,current:'1.1.0',auto:true})},next);
  await tick();
  assert.equal(calls.at(-1),'auto');
  const other=panelDoc();
  await mountReleaseUpdatePanel({...api,updateSettings:async()=>({supported:false})},other);
  assert.equal(other.getElementById('ss-updates').hidden,true);
  assert.equal(calls.length,4);
});
