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
window.runOptics=opts=>{
 const c=document.querySelector('#camera');
 window.__proceduralOptics??=createBlackHoleOptics(c,{maxPixels:960*540,preserveDrawingBuffer:true});
 const p=blackHoleArtProfile('qa/optical/reference',opts);
 const start=performance.now();
 const config={profile:p,width:opts.width,height:opts.height,observerDistance_m:p.rg_m*54,
  elapsed_s:opts.elapsed_s,inclination_rad:(opts.inclination_deg??77)*Math.PI/180,verticalFov_rad:34*Math.PI/180,
  cinema:opts.cinema,antialiasFilm:opts.aa};
 const result=window.__proceduralOptics.render(config);
 const ctx=c.getContext('webgl2');
 const bytes=new Uint8Array(result.width*result.height*4);
 ctx.readPixels(0,0,result.width,result.height,ctx.RGBA,ctx.UNSIGNED_BYTE,bytes);
 let near=0, bright=0, chroma=0,hash=2166136261;
 const luma=[];

 for(let i=0;i<bytes.length;i+=4){
  const a=bytes[i],b=bytes[i+1],d=bytes[i+2];
  luma.push(.2126*a+.7152*b+.0722*d);
  near+=a+b+d<45;bright+=a+b+d>300;chroma+=Math.abs(a-d);
  hash=Math.imul(hash^a,16777619);hash=Math.imul(hash^b,16777619);hash=Math.imul(hash^d,16777619);
 }
 const error=ctx.getError();
 return {result,error,bright,near,chroma,hash:hash>>>0,elapsedMs:performance.now()-start,luma};
};
</script></body></html>`;
app.whenReady().then(async()=>{
 protocol.handle('test-optics',req=>{
  const url=new URL(req.url);
  if(url.pathname==='/') return new Response(html,{headers:{'Content-Type':'text/html'}});
  const target=path.resolve(root,'.'+url.pathname);
  if (!target.startsWith(path.join(root,'src')+path.sep) || !target.endsWith('.js')) {
    return new Response('Not found',{status:404});
  }
  return net.fetch(pathToFileURL(target).toString());
 });
 const win=new BrowserWindow({width:960,height:540,useContentSize:true,show:true,webPreferences:{nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}});
 win.webContents.on('console-message',(_e,l,msg)=>{if(l>=2)console.error('renderer:',msg)});
 await win.loadURL('test-optics://bundle/');
 let ready=false;
 for(let i=0;i<100;i++){
    if(await win.webContents.executeJavaScript('typeof window.runOptics==="function"')){ready=true;break;}
    await new Promise(r=>setTimeout(r,80));
 }
 if(!ready)throw Error('optics module failed to load');
 const result=[];
 const base={massSolar:5.5e6,feeding:.038,spin:.89,elapsed_s:35,width:840,height:472,cinema:true};
 for(const [name,aa] of [['baseline',false],['resolved',true],['no-disk',true]]){
  const stats=await win.webContents.executeJavaScript('window.runOptics('+JSON.stringify({...base,aa,...(name==='no-disk'?{feeding:0}:{})})+')');
  const {luma,...report}=stats;
  console.log(name,JSON.stringify(report));
  if(stats.error)throw Error('WebGL errors '+stats.error);
  if(process.env.TREK_EDGE_SNAPSHOTS==='1'){
    const artifact=await win.webContents.capturePage();
    fs.writeFileSync(path.join(output,name+'.png'),artifact.toPNG());
  }
  result.push(stats);
 }
 const [raw,smooth,quiet]=result;
 const w=raw.result.width,h=raw.result.height;
 const gradient=(im,i)=>Math.hypot(im[i+1]-im[i-1],im[i+w]-im[i-w]);
 const laplace=(im,i)=>Math.abs(4*im[i]-im[i+1]-im[i-1]-im[i+w]-im[i-w]);
 let count=0,original=0,resolved=0,flat=0,flatChanged=0;
 for(let y=Math.round(h*.28);y<h*.72;y++)for(let x=Math.round(w*.33);x<w*.67;x++){
   const i=y*w+x,g=gradient(raw.luma,i);
   if(g>80){count++;original+=laplace(raw.luma,i);resolved+=laplace(smooth.luma,i);}
   if(g<2){flat++;if(Math.abs(raw.luma[i]-smooth.luma[i])>2)flatChanged++;}
 }
 console.log(JSON.stringify({selectedStrongEdges:count,originalLaplace:original,resolvedLaplace:resolved,flat,flatChanged}));
 if(!(count>100&&resolved<original*.97&&flatChanged<.1*flat&&quiet.bright<.1*raw.bright))
   throw Error('edge response or quiet object check failed');
 app.exit();
}).catch(e=>{console.error(e);app.exit(1)});
