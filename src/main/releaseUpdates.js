// Public release metadata only. This module never downloads or executes programs.
export const UPDATE_REPOSITORY = 'zbc857758-design/star-trek-deep-space';
export const UPDATE_ENDPOINT = 'https://api.github.com/repos/' + UPDATE_REPOSITORY + '/releases/latest';
const RELEASE_PREFIX = 'https://github.com/' + UPDATE_REPOSITORY + '/releases';
const MAX_JSON = 256 * 1024;
const RECHECK_MS = 60_000;
const stable = input => typeof input === 'string' && /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(input);
const newer = (a,b) => {
  const right=b.split('.').map(Number);
  for (const [i, n] of a.split('.').map(Number).entries()) {
    if (n !== right[i]) return n > right[i];
  }
  return false;
};

async function limitedJson(response) {
  const len=Number(response.headers.get('content-length'));
  if (len > MAX_JSON || !response.headers.get('content-type')?.toLowerCase().includes('json')) {
    await response.body?.cancel();
    throw new Error('release data');
  }
  if (!response.body) throw new Error('no release data');
  const reader=response.body.getReader();
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let bytes=0, raw='';
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if (done) break;
      bytes+=value.length;
      if (bytes > MAX_JSON) throw new Error('release too large');
      raw+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(raw+decoder.decode());
  } finally {
    void reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}

export function createReleaseUpdateChecker({
  platform, arch, version, portable=false, fetchRelease=globalThis.fetch,
  readPreference=()=>false, writePreference=()=>{}, now=Date.now,
}={}) {
  const supported=platform==='win32' && arch==='x64' && stable(version);
  let preference=false;
  if (supported) {
    try { preference=readPreference()===true; } catch { /* opt in again */ }
  }
  let latest=null, saved=null, inFlight=null, opening=false, lastCheck=-Infinity;
  // Deliberately omit all remote URL strings, release notes and asset metadata from IPC.
  const settings=()=>({supported,auto:preference,current:supported ? version : null,portable:!!portable});
  function enable(auto) {
    if (!supported || typeof auto!=='boolean') return false;
    try { writePreference(auto); } catch { return false; }
    preference=auto;
    return true;
  }
  async function query() {
    latest=null;
    if (!supported) return {status:'unsupported'};
    let response;
    try {
      response=await fetchRelease(UPDATE_ENDPOINT,{
        method:'GET', redirect:'error', credentials:'omit',
        headers:{Accept:'application/vnd.github+json'},
        signal:AbortSignal.timeout(5000),
      });
      if (response.redirected || (response.url && response.url!==UPDATE_ENDPOINT)) {
        await response.body?.cancel();
        return {status:'unavailable'};
      }
      if (!response.ok) {
        await response.body?.cancel();
        return {status:response.status===404 ? 'no-release' : 'unavailable'};
      }
      const release=await limitedJson(response);
      const tag=release?.tag_name;
      if (typeof tag!=='string' || tag[0]!=='v' || !stable(tag.slice(1))
          || release.draft!==false || release.prerelease!==false) return {status:'no-release'};
      const next=tag.slice(1);
      if (!newer(next,version)) return {status:'current'};
      const url=RELEASE_PREFIX+'/tag/'+tag;
      const name='Enterprise-D-Flight-'+next+'-win-x64-'+(portable?'portable.zip':'setup.exe');
      if (release.html_url!==url || !Array.isArray(release.assets)
          || !release.assets.some(a=>a?.name===name && a.state==='uploaded'
            && Number.isSafeInteger(a.size) && a.size>0 && a.size<=2**31
            && a.browser_download_url===RELEASE_PREFIX+'/download/'+tag+'/'+name)) {
        return {status:'no-compatible-package'};
      }
      latest={url,version:next};
      return {status:'available',version:next};
    } catch { return {status:'unavailable'}; }
  }
  function check(mode) {
    if (!supported || (mode!=='manual' && mode!=='auto')) return Promise.resolve({status:'unsupported'});
    if (mode==='auto' && !preference) return Promise.resolve({status:'disabled'});
    if (inFlight) return inFlight;
    if (saved && now()-lastCheck<RECHECK_MS) return Promise.resolve(saved);
    inFlight=query().then(value=>{ saved=value; lastCheck=now(); return value; })
      .finally(()=>{inFlight=null;});
    return inFlight;
  }
  // Callers cannot supply a URL, and a stale or reentrant prompt cannot open it.
  async function confirmAndOpen({confirm, open, stillAllowed=()=>true}) {
    const candidate=latest;
    if (!candidate || opening || !stillAllowed()) return false;
    opening=true;
    try {
      if (await confirm(candidate.version)!==true || latest!==candidate || !stillAllowed()) return false;
      await open(candidate.url);
      return true;
    } catch { return false; }
    finally { opening=false; }
  }
  return {settings,enable,check,confirmAndOpen};
}
