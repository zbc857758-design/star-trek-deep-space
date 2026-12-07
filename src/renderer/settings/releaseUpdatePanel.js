const messages={
  current:'已经是最新版本。',
  'no-release':'当前没有可用的正式发布。',
  'no-compatible-package':'有新版本，但还没有匹配的 Windows 包。',
  unavailable:'暂时无法检查更新，可以稍后重试。',
  disabled:'启动时不会自动联网。',
};
export async function mountReleaseUpdatePanel(api = window.shipAPI, doc = document) {
  const panel=doc.getElementById('ss-updates');
  if (!panel || !api?.updateSettings || panel.dataset.initialized) return;
  panel.dataset.initialized='true';
  const prefs=await api.updateSettings();
  if (!prefs?.supported) return;
  const automatic=doc.getElementById('ss-updates-auto');
  const status=doc.getElementById('ss-updates-status');
  const check=doc.getElementById('ss-updates-check');
  const open=doc.getElementById('ss-updates-open');
  const base='当前版本 v'+prefs.current+(prefs.portable ? ' · 便携版' : '');
  let optedIn=prefs.auto===true;
  let busy=false;
  automatic.checked=optedIn;
  panel.hidden=false;
  status.textContent=base;
  async function run(mode) {
    if (busy) return;
    busy=true;
    check.disabled=true;
    open.hidden=true;
    status.textContent='正在检查正式发布…';
    try {
      const result=await api.updateCheck(mode);
      if (result?.status==='available') {
        status.textContent='发现新版 v'+result.version+'。在浏览器打开发布页获取。';
        open.hidden=false;
        panel.open=true;
      } else status.textContent=messages[result?.status] ?? base;
    } catch {
      status.textContent=messages.unavailable;
    } finally { check.disabled=false; busy=false; }
  }
  automatic.addEventListener('change',async()=>{
    automatic.disabled=true;
    const next=automatic.checked;
    try {
      if (await api.updateEnable(next)) optedIn=next;
      else status.textContent='没能保存自动检查设置。';
    } catch { status.textContent='没能保存自动检查设置。'; }
    finally { automatic.checked=optedIn; automatic.disabled=false; }
  });
  check.addEventListener('click',()=>void run('manual'));
  open.addEventListener('click',async()=>{
    open.disabled=true;
    try { await api.updateOpenRelease(); }
    catch { status.textContent='无法打开浏览器，请稍后重试。'; }
    finally { open.disabled=false; }
  });
  if (optedIn) void run('auto');
}
