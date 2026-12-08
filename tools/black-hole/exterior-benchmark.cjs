const fs=require('node:fs');
const {app,BrowserWindow,net,protocol}=require('electron');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const root=path.resolve(process.env.TREK_ROOT ?? path.join(__dirname,'../..'));
protocol.registerSchemesAsPrivileged([{scheme:'qa-optics',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}]);
const html=`<!doctype html><style>html,body{margin:0;background:#000} canvas{display:block}</style>
<script type="importmap" nonce="optics-benchmark">{"imports":{"three":"/node_modules/three/build/three.module.js","three/webgpu":"/node_modules/three/build/three.webgpu.js","three/tsl":"/node_modules/three/build/three.tsl.js"}}</script>
<script type="module" nonce="optics-benchmark">
import {Scene,Vector3,PerspectiveCamera} from 'three';
import {WebGPURenderer} from 'three/webgpu';
import {blackHoleArtProfile} from '/src/shared/orbits/blackHoleArt.js';
import {createBlackHoleExterior} from '/src/renderer/space/blackHoleExterior.js';
import {createStarfieldTexture} from '/src/renderer/space/starfield.js';
const renderer=new WebGPURenderer({forceWebGL:true});
const width=1000,height=650;
renderer.setSize(width,height);document.body.append(renderer.domElement);
await renderer.init();
const background=createStarfieldTexture();
const cases={
  relativity:{massSolar:8e36/1.98847e30,spin:0,feeding:.86,axis:[0,1,0],at:[0,68e6,-305e6]},
  kerr:{massSolar:5.5e6,spin:.89,feeding:.038,axis:[.48,.85,.2],at:[83e6,78e6,-447e6]},
};
window.runCase=(kind,progressive,motion=false,angle=.155,focused=true,film=motion)=>new Promise((resolve,reject)=>{
  const {at,...options}=cases[kind];
  const profile=blackHoleArtProfile('qa/optical/'+kind,options), position=[0,0,0];
  const camWorld=new Vector3(...at),scene=new Scene();
  scene.background=background;
  const camera=new PerspectiveCamera(49,width/height,1,1e9);
  camera.position.copy(camWorld);camera.lookAt(0,0,0);scene.updateMatrixWorld(true);
  const ext=createBlackHoleExterior(scene,{progressive,focused});
  window.releaseCase?.();
  window.releaseCase=()=>ext.release();
  const start=performance.now();
  let firstSize=null,firstFrame=null,turnAt=null,turnDetails=0,initialDetail=null,previewAt=null,turnPreviewFrames=0;
  function step(){
    try{
      const now=performance.now();
      if(now-start>25000)throw Error('did not present detail: '+JSON.stringify(ext.stats()));
      const active=ext.update({profile,position,elapsed_s:32,camera,camWorld,width,height,now,eligible:true,cinema:film});
      renderer.render(scene,camera);
      const s=ext.stats();
      if(active && s.firstVisible_ms!==null && !firstSize){
        firstSize=s.frameSize;firstFrame=performance.now()-start;
      }
      if(turnAt!==null && (!active || !s.centerCovered)) {
        throw Error('turn lost optical coverage: '+JSON.stringify(s));
      }
      if(active && s.firstDetail_ms!==null){
        if(motion){
          if(turnAt===null){
            initialDetail=s.detailFrames;previewAt=s.previewFrames;
            camera.rotateY(angle);
            camera.updateMatrixWorld(true);
            turnAt=now;
          }else if(s.quality!=='detail'){
            throw Error('covered turn lost the HD lens: '+JSON.stringify(s));
          }else {
            turnDetails++;turnPreviewFrames=s.previewFrames-previewAt;
            if(s.detailFrames>initialDetail && turnDetails>=5){
              if(s.heldDetail<1 || s.reprojected<1 || turnPreviewFrames!==0 || s.rayDensity.some(x=>x!==1.62))throw Error('turn did not retain focused detail: '+JSON.stringify(s));
              ext.release();resolve({kind,angle,turnDetails,turnPreviewFrames,heldDetail:s.heldDetail,
                reprojected:s.reprojected,returnedDetailFrames:s.detailFrames,returnedRayDensity:s.rayDensity});return;
            }
          }
          requestAnimationFrame(step);
          return;
        }
        const result={kind,progressive,firstMs:firstFrame,detailMs:performance.now()-start,firstSize,
          detailSize:s.frameSize,rayDensity:s.rayDensity,frames:[s.previewFrames,s.detailFrames]};
        resolve(result);
      }else requestAnimationFrame(step);
    }catch(e){ext.release();reject(e);}
  }
  step();
});
</script>`;
app.whenReady().then(async()=>{
  protocol.handle('qa-optics',req=>{
    const u=new URL(req.url);
    if(u.pathname==='/')return new Response(html,{headers:{
      'Content-Type':'text/html',
      'Content-Security-Policy':"default-src 'none'; script-src 'self' 'nonce-optics-benchmark'; style-src 'unsafe-inline'",
    }});
    const target=path.resolve(root,'.'+u.pathname);
    if(!target.endsWith('.js') || !['src','node_modules/three'].some(dir=>target.startsWith(path.join(root,dir)+path.sep))){
      return new Response('Not found',{status:404});
    }
    return net.fetch(pathToFileURL(target).href);
  });
  const win=new BrowserWindow({width:1000,height:650,useContentSize:true,show:true,webPreferences:{nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}});
  win.webContents.on('console-message',(_e,l,msg)=>{if(l>=2)console.error('renderer:',msg);});
  await win.loadURL('qa-optics://bench/');
  let ready=false;
  for(let i=0;i<100;i++){
    if(await win.webContents.executeJavaScript('typeof runCase==="function"')){ready=true;break;}
    await new Promise(r=>setTimeout(r,70));
  }
  if(!ready)throw Error('bench renderer did not initialize');
  if(process.env.TREK_OPTICS_FOCUS==='1'){
    for(const kind of ['relativity','kerr']){
      for(const focused of [false,true]){
        const row=await win.webContents.executeJavaScript(`runCase(${JSON.stringify(kind)},true,false,.155,${focused},true)`);
        if(row.rayDensity.some(x=>x!==(focused?1.62:1)))throw Error('density did not change '+JSON.stringify(row));
        await win.webContents.executeJavaScript("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
        const file=kind+(focused?'-focused.png':'-uniform.png');
        fs.writeFileSync(file,(await win.capturePage()).toPNG());
        await win.webContents.executeJavaScript("releaseCase()");
        console.log('FOCUSED_RAY_MAP',JSON.stringify({focused,...row,file}));
      }
      console.log('LARGE_TURN',JSON.stringify(await win.webContents.executeJavaScript(
        `runCase(${JSON.stringify(kind)},true,true,35*Math.PI/180)`)));
    }
    app.exit();return;
  }
  if(process.env.TREK_OPTICS_MOTION==='1'){
    for(const kind of ['relativity','kerr']) for(const angle of [.155,35*Math.PI/180]){
      console.log('HD_REPROJECTED_TURN',JSON.stringify(await win.webContents.executeJavaScript(
        `runCase(${JSON.stringify(kind)},true,true,${angle})`)));
    }
    app.exit();return;
  }
  const med=a=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)];
  for(const kind of ['relativity','kerr']){
    const rows=[];
    for(const progressive of [false,true,true,false,false,true]){
      const row=await win.webContents.executeJavaScript(`runCase(${JSON.stringify(kind)},${progressive})`);
      if(!row.firstSize?.length || !row.detailSize?.length || row.frames[1]!==1 ||
        (progressive && (!row.frames[0]||row.firstSize[0]>=row.detailSize[0]||row.firstMs>=row.detailMs))) {
        throw Error('invalid progression '+JSON.stringify(row));
      }
      rows.push(row);
      console.log(JSON.stringify(row));
    }
    const baseline=rows.filter(r=>!r.progressive), fast=rows.filter(r=>r.progressive);
    const b=med(baseline.map(r=>r.firstMs)), f=med(fast.map(r=>r.firstMs));
    console.log(JSON.stringify({kind,medianBaseline_ms:b,medianFirstOptical_ms:f,
      medianDetail_ms:med(fast.map(r=>r.detailMs)),fractionSaved:1-f/b}));
  }
  app.exit();
}).catch(e=>{console.error(e);app.exit(1);});
