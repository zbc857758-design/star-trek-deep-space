const {app,BrowserWindow,protocol,net}=require('electron');
const fs=require('node:fs'), path=require('node:path'),{pathToFileURL}=require('node:url');
const root=path.resolve(process.env.TREK_ROOT ?? path.join(__dirname,'../..'));
const output=path.resolve(process.env.TREK_OPTICS_OUTPUT ?? process.cwd());
fs.mkdirSync(output,{recursive:true});
protocol.registerSchemesAsPrivileged([{scheme:'test-optics',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}]);
const html=`<!doctype html><html><head><title>Optics integration check</title><meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'nonce-p1-optics'; style-src 'unsafe-inline'"><style>
html,body{margin:0;width:100%;height:100%;background:#000;}canvas{display:block;width:100%;height:100%;object-fit:contain;}
</style></head><body><canvas id="camera"></canvas><script type="module" nonce="p1-optics">
import {createBlackHoleOptics} from '/src/renderer/space/blackHoleOptics.js';
import {blackHoleArtProfile} from '/src/shared/orbits/blackHoleArt.js';
window.generatedProfiles=async count=>{
 const profiles=Array.from({length:count},(_,i)=>blackHoleArtProfile('qa/generated/'+i));
 const encoded=new TextEncoder().encode(JSON.stringify(profiles));
 return {count,bright:profiles.find(p=>p.feeding>.36),quiet:profiles.find(p=>p.feeding===0),
   distinctSeeds:new Set(profiles.map(p=>p.seed)).size,hash:await sha256(encoded)};
};
const sha256=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
 x=>x.toString(16).padStart(2,'0')).join('');
window.runOptics=async opts=>{
 const c=document.querySelector('#camera');
 window.__proceduralOptics??=createBlackHoleOptics(c,{maxPixels:960*540,preserveDrawingBuffer:true});
 const p=blackHoleArtProfile(opts.id??'qa/optical/reference',opts);
 const start=performance.now();
 const config={profile:p,width:opts.width,height:opts.height,observerDistance_m:opts.distance_m??p.rg_m*54,
  elapsed_s:opts.elapsed_s,inclination_rad:(opts.inclination_deg??77)*Math.PI/180,verticalFov_rad:39*Math.PI/180};
 const result=window.__proceduralOptics.render(config);
 const ctx=c.getContext('webgl2');
 const bytes=new Uint8Array(result.width*result.height*4);
 ctx.readPixels(0,0,result.width,result.height,ctx.RGBA,ctx.UNSIGNED_BYTE,bytes);
 let near=0, bright=0, chroma=0,hash=2166136261;
 for(let i=0;i<bytes.length;i+=4){
  const a=bytes[i],b=bytes[i+1],d=bytes[i+2];
  near+=a+b+d<45;bright+=a+b+d>300;chroma+=Math.abs(a-d);
  hash=Math.imul(hash^a,16777619);hash=Math.imul(hash^b,16777619);hash=Math.imul(hash^d,16777619);
 }
 const error=ctx.getError();
 return {result,error,bright,near,chroma,hash:hash>>>0,sha:opts.digest?await sha256(bytes):null,elapsedMs:performance.now()-start};
};
</script></body></html>`;
app.whenReady().then(async()=>{
 let imageRequests=0;
 protocol.handle('test-optics',req=>{
  const url=new URL(req.url);
  if(req.destination==='image'||/\.(png|jpe?g|webp|ktx|gif|svg)$/i.test(url.pathname))imageRequests++;
  if(url.pathname==='/') return new Response(html,{headers:{'Content-Type':'text/html'}});
  const target=path.resolve(root,'.'+url.pathname);
  if (!target.startsWith(path.join(root,'src')+path.sep) || !target.endsWith('.js')) {
    return new Response('Not found',{status:404});
  }
  return net.fetch(pathToFileURL(target).toString());
 });
 const win=new BrowserWindow({width:960,height:540,useContentSize:true,show:true,webPreferences:{nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}});
 win.webContents.on('console-message',(_e,l,msg)=>{if(l>=2)console.error('renderer:',msg)});
 const initialize=async()=>{
 await win.loadURL('test-optics://bundle/');
 let ready=false;
 for(let i=0;i<100;i++){
    if(await win.webContents.executeJavaScript('typeof window.runOptics==="function"')){ready=true;break;}
    await new Promise(r=>setTimeout(r,80));
 }
 if(!ready)throw Error('optics module failed to load');
 };
 await initialize();
 if(process.env.TREK_OPTICS_PROCEDURAL==='1'){
  const cases=()=>win.webContents.executeJavaScript('generatedProfiles(1024)');
  const profile=await cases();
  if(profile.distinctSeeds!==1024||!profile.bright||!profile.quiet)throw Error('Generated profiles lack diversity');
  const opts={id:profile.bright.id,digest:true,width:640,height:360,elapsed_s:20};
  const run=async o=>{
    const r=await win.webContents.executeJavaScript('runOptics('+JSON.stringify(o)+')');
    if(r.error||!r.sha)throw Error('Invalid raster result '+JSON.stringify(r));
    return {sha:r.sha,bright:r.bright,width:r.result.width,height:r.result.height};
  };
  const first=await run(opts);
  await initialize(); // New document and WebGL context; no texture or raster cache reuse.
  const secondProfile=await cases(), repeat=await run(opts);
  if(profile.hash!==secondProfile.hash||first.sha!==repeat.sha)throw Error('Cold generation changed');
  const quiet=await run({...opts,id:profile.quiet.id});
  const mass=await run({...opts,massSolar:1.2*profile.bright.massSolar,distance_m:profile.bright.rg_m*54});
  const spin=await run({...opts,spin:profile.bright.spin>.4?0:.89});
  const epoch=await run({...opts,elapsed_s:20+130*profile.bright.rg_m/299792458});
  if(new Set([first.sha,quiet.sha,mass.sha,spin.sha,epoch.sha]).size!==5||first.bright<100||
     quiet.bright>first.bright*.05||imageRequests!==0)throw Error('Procedural control failed '+JSON.stringify({first,quiet,mass,spin,epoch,imageRequests}));
  console.log('PROCEDURAL_REBUILD',JSON.stringify({profiles:profile.count,distinctSeeds:profile.distinctSeeds,
     registrySha:profile.hash,first,repeat,quiet,mass,spin,epoch,imageRequests}));
  app.exit();return;
 }
 const result=[];
 const base={massSolar:4e6,feeding:.82,elapsed_s:0,width:960,height:540};
 for(const [name,opt] of [['nonspin',{spin:0}],['spinning',{spin:.72}],['later',{spin:.72,elapsed_s:350}],['quiet',{spin:.51,feeding:0,inclination_deg:66}]]){
  const stats=await win.webContents.executeJavaScript('window.runOptics('+JSON.stringify({...base,...opt})+')');
  console.log(name,JSON.stringify(stats));
  if(stats.error)throw Error('WebGL errors '+stats.error);
  const artifact=await win.webContents.capturePage();
  fs.writeFileSync(path.join(output,name+'.png'),artifact.toPNG());
  result.push(stats);
 }
 if(result[1].bright<3000||result[3].bright>result[1].bright*.05||
    result[0].hash===result[1].hash||result[1].hash===result[2].hash)throw Error('Optical cases not distinguishable');
 app.exit();
}).catch(e=>{console.error(e);app.exit(1)});
