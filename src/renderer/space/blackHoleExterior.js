import { CanvasTexture, LinearFilter, Mesh, PlaneGeometry, SRGBColorSpace, Vector2, Vector3, Vector4 } from 'three';
import { NodeMaterial } from 'three/webgpu';
import { abs, equirectUV, float, max, mix, normalize, positionGeometry, smoothstep, texture,
  uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { canReprojectLensCore, exteriorOpticalCamera, reprojectSample, rotationReprojection } from '../../shared/orbits/blackHoleExteriorCamera.js';
import { createBlackHoleOptics } from './blackHoleOptics.js';
import { EXTERIOR_DETAIL_PIXELS, EXTERIOR_PREVIEW_PIXELS, canKeepExteriorDetail, makeExteriorRayQuality } from '../../shared/orbits/blackHoleQuality.js';

const OVERSCAN=1.58;
const POSITION_TOL=Math.cos(7*Math.PI/180);
const HOLD_FULL_ms=8500,HOLD_END_ms=13000;
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);

/** Composes the last valid ray map through the *current* camera ray.
 * Missing pixels at the overscan border feather to the same world star field.
 */
export function createBlackHoleExterior(scene,{progressive=true,focused=true}={}) {
  let optics=null, canvas=null, sky=null, rendered=null, submitted=null, key=null, last=-Infinity, broken=false;
  let opticalSample=null, map=null, mapWidth=0, mapHeight=0, engagedAt=null;
  const quality=makeExteriorRayQuality();
  const newFrameMap=()=>{
    const t=new CanvasTexture(canvas);
    t.colorSpace=SRGBColorSpace;t.minFilter=t.magFilter=LinearFilter;t.generateMipmaps=false;
    return t;
  };
  const forward=new Vector3(),right=new Vector3(),up=new Vector3();
  const stats={submitted:0,displayed:0,skipped:0,disposed:0,reprojected:0,heldDetail:0,discardedPreview:0,maxAge_ms:0,maxPassWait_ms:0,passWait_ms:0,fresh:false,centerCovered:false,previewFrames:0,detailFrames:0,firstVisible_ms:null,firstDetail_ms:null,quality:null,frameSize:null,cinema:false,rayDensity:[1,1]};
  const fix={
    current:uniform(new Vector2(1,1)),previous:uniform(new Vector2(1,1)),
    rows:[uniform(new Vector3(1,0,0)),uniform(new Vector3(0,1,0)),uniform(new Vector3(0,0,1))],
    world:[uniform(new Vector3(1,0,0)),uniform(new Vector3(0,1,0)),uniform(new Vector3(0,0,1))],
    densityX:uniform(new Vector4(0,0,1,1)),densityY:uniform(new Vector4(0,0,1,1)),
    enabled:uniform(0),
    skyExposure:uniform(1),
  };
  function release() {
    if(sky){scene.remove(sky);sky.geometry.dispose();sky.material.dispose();}
    map?.dispose();map=null;opticalSample=null;mapWidth=mapHeight=0;engagedAt=null;quality.reset();
    if(optics){
      optics.dispose();
      canvas?.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
      stats.disposed++;
    }
    optics=null;sky=null;canvas=null;key=null;rendered=null;submitted=null;last=-Infinity;broken=false;
    stats.fresh=false;stats.centerCovered=false;stats.quality=null;stats.frameSize=null;
  }
  function init() {
    canvas=document.createElement('canvas');
    const starMap=scene.background?.isTexture ? scene.background : null;
    optics=createBlackHoleOptics(canvas,{maxPixels:EXTERIOR_DETAIL_PIXELS,preserveDrawingBuffer:true,sourceSky:starMap?.image});
    map=newFrameMap();
    const material=new NodeMaterial({depthTest:false,depthWrite:false,toneMapped:false});
    material.vertexNode=vec4(positionGeometry.xy,0,1);

    const ray=vec3(uv().mul(2).sub(1).mul(fix.current),1);
    const old=vec3(fix.rows[0].dot(ray),fix.rows[1].dot(ray),fix.rows[2].dot(ray));
    const sheet=old.xy.div(max(old.z,.0001)).div(fix.previous);
    const margin=float(1).sub(max(abs(sheet.x),abs(sheet.y)));
    const cover=smoothstep(0,.09,margin).mul(smoothstep(.0001,.006,old.z)).mul(fix.enabled);
    const raySample=(x,d)=>x.add(1).mul(d.z).add(x.sub(d.x).clamp(0,d.y.sub(d.x)).mul(d.w.sub(d.z))).sub(1);
    const sample=vec2(raySample(sheet.x,fix.densityX),raySample(sheet.y,fix.densityY));
    opticalSample=texture(map,sample.mul(.5).add(.5).clamp(.001,.999));
    const warped=opticalSample.rgb;
    const direction=normalize(fix.world[0].mul(ray.x).add(fix.world[1].mul(ray.y)).add(fix.world[2]));
    const natural=(starMap ? texture(starMap,equirectUV(direction)).rgb : vec3(.006,.008,.012)).mul(fix.skyExposure);
    // Same display curve as the ray pass, to avoid a seam against its unlensed sky.
    const naturalFilm=natural.mul(natural.mul(2.51).add(.03)).div(natural.mul(natural.mul(2.43).add(.59)).add(.14)).clamp(0,1);
    material.fragmentNode=vec4(mix(naturalFilm,warped,cover),1);
    sky=new Mesh(new PlaneGeometry(2,2),material);
    sky.frustumCulled=false;sky.renderOrder=-100000;sky.name='procedural-black-hole-exterior';
    sky.visible=false;scene.add(sky);
  }
  function update({profile,position,elapsed_s,camera,camWorld,width,height,now,eligible,cinema=false}) {
    if(!eligible || !profile || !position) {release();return false;}
    const relative=camWorld.toArray().map((v,i)=>v-position[i]);
    const range=Math.hypot(...relative)*1024, rg=range/profile.rg_m;
    const fov=camera.fov*Math.PI/180;
    if(rg<38||rg>400||fov<.17||fov>1.3||width<8||height<8) {release();return false;}
    right.set(1,0,0).applyQuaternion(camera.quaternion);
    up.set(0,1,0).applyQuaternion(camera.quaternion);
    forward.set(0,0,-1).applyQuaternion(camera.quaternion);
    const world={forward:forward.toArray(),right:right.toArray(),up:up.toArray()};
    const view=exteriorOpticalCamera({relativePosition:relative,rotationAxis:profile.rotationAxis,...world});
    if(!view){release();return false;}
    if(key!==profile.id) {
      release();key=profile.id;engagedAt=now;
      stats.firstVisible_ms=stats.firstDetail_ms=null;
    }
    if(!optics&&!broken)try{init();}catch(error){broken=true;console.warn('BLACK_HOLE_EXTERIOR_UNAVAILABLE',error);}
    if(!optics||!sky)return false;

    const aspect=camera.aspect, tangent=Math.tan(fov/2);
    const valid=frame=>!!frame && now-frame.submittedAt<HOLD_END_ms
      && Math.cos(view.azimuth_rad-frame.azimuth_rad)>POSITION_TOL
      && Math.abs(view.inclination_rad-frame.inclination_rad)<.12 && Math.abs(rg-frame.rg)<rg*.07;
    const toward=relative.map(v=>-v*1024/range), currentTangent=[aspect*tangent,tangent];
    const lensCoreCovered=frame=>cinema&&frame?.cinema&&valid(frame)&&canReprojectLensCore({
      toward,current:world,previous:frame.world,currentTangent,previousTangent:[frame.tanH,frame.tanV],
      // Inner disk and nearby strongly lensed structure, not the outer glow.
      coreSlope:Math.max(8,Math.min(16,profile.diskInner_rg+5))/rg,
    });
    const hasUsefulCoverage=(frame)=>{
      if(!valid(frame))return false;
      if(lensCoreCovered(frame))return true;
      const rows=rotationReprojection(world,frame.world);
      // Protect the central half of the image, not just one center pixel.
      return [[.25,.25],[.25,.75],[.75,.25],[.75,.75]].every(uv=>{
        const sample=reprojectSample(rows,[aspect*tangent,tangent],[frame.tanH,frame.tanV],uv);
        return !!sample&&sample.every(x=>x>.045&&x<.955);
      });
    };
    const refreshDetail=rendered?.tier==='detail' && rendered.cinema===cinema && hasUsefulCoverage(rendered);
    const keepDetail=canKeepExteriorDetail({tier:rendered?.tier,age_ms:now-rendered?.submittedAt,
      coverage:refreshDetail,matchingStyle:rendered?.cinema===cinema});
    let presented=false;
    if(submitted && !optics.busy()) {
      if(submitted.tier==='preview' && keepDetail && submitted.cinema===rendered.cinema) {
        submitted=null;
        stats.discardedPreview++;
      } else {
        presented=true;
        rendered=submitted;submitted=null;
        // Don't upload/resize the displayed texture until the replacement passes its fence.
        if(rendered.width!==mapWidth || rendered.height!==mapHeight) {
          const older=map;
          opticalSample.value=map=newFrameMap();
          mapWidth=rendered.width;mapHeight=rendered.height;
          older.dispose();
        } else map.needsUpdate=true;
        stats.displayed++;
        stats.passWait_ms=now-rendered.submittedAt;
        stats.maxPassWait_ms=Math.max(stats.maxPassWait_ms,stats.passWait_ms);
      }
    }
    fix.current.value.set(aspect*tangent,tangent);
    fix.skyExposure.value=rendered?.cinema ? .23*1.42 : 1;
    fix.world[0].value.copy(right);fix.world[1].value.copy(up);fix.world[2].value.copy(forward);

    // Pure rotation is valid without discarding a frame. Translational parallax
    // beyond modest local movement still invalidates the old optical data.
    const age=rendered ? now-rendered.submittedAt : Infinity;
    const fresh=valid(rendered);
    sky.visible=!!rendered;
    stats.fresh=fresh;stats.centerCovered=false;
    fix.enabled.value=fresh?Math.min(1,(HOLD_END_ms-age)/(HOLD_END_ms-HOLD_FULL_ms)):0;
    if(fresh) {
      const rows=rotationReprojection(world,rendered.world);
      const center=reprojectSample(rows,[aspect*tangent,tangent],[rendered.tanH,rendered.tanV],[.5,.5]);
      stats.centerCovered=!!center&&center.every(x=>x>=0&&x<=1);
      for(let i=0;i<3;i++)fix.rows[i].value.set(...rows[i]);
      fix.previous.value.set(rendered.tanH,rendered.tanV);
      fix.densityX.value.set(...rendered.axisDensity[0]);fix.densityY.value.set(...rendered.axisDensity[1]);
      if(dot(world.forward,rendered.world.forward)<.9999 || dot(world.up,rendered.world.up)<.9999)stats.reprojected++;
      stats.maxAge_ms=Math.max(stats.maxAge_ms,now-rendered.submittedAt);
    }
    if(fresh && presented && stats.centerCovered) {
      stats.firstVisible_ms??=now-engagedAt;
      if(rendered.tier==='detail')stats.firstDetail_ms??=now-engagedAt;
    }
    if(presented) {
      stats.quality=rendered.tier;stats.cinema=rendered.cinema;
      stats.frameSize=[rendered.width,rendered.height];
      stats.rayDensity=rendered.axisDensity.map(d=>d[3]);
      if(rendered.tier==='detail')stats.detailFrames++;else stats.previewFrames++;
    }
    const tier=progressive ? quality.choose({now,world,tangent,aspect,hasCoverage:fresh&&(stats.centerCovered||lensCoreCovered(rendered))&&rendered.cinema===cinema,keepDetail,refreshDetail}) : 'detail';
    if(tier==='hold')stats.heldDetail++;
    if(tier!=='hold' && now-last>=80 && !submitted && !presented)try{
      const outerFov=2*Math.atan(tangent*OVERSCAN);
      // Match the actual camera aperture, not separately rounded canvas dimensions.
      const frame=optics.render({profile,observerDistance_m:range,elapsed_s,width,height,
        inclination_rad:view.inclination_rad,exterior:view,verticalFov_rad:outerFov,cinema,
        focusRays:focused&&cinema&&tier==='detail',pixelBudget:tier==='preview'?EXTERIOR_PREVIEW_PIXELS:EXTERIOR_DETAIL_PIXELS});
      const t=Math.tan(outerFov/2);
      submitted={...view,world,rg,tier,cinema,width:frame.width,height:frame.height,axisDensity:frame.axisDensity,submittedAt:now,tanV:t,tanH:t*frame.width/frame.height};
      last=now;stats.submitted++;
    }catch(error){release();key=profile.id;broken=true;console.warn('BLACK_HOLE_EXTERIOR_FAILED',error);return false;}
    else if(submitted)stats.skipped++;
    return fresh;
  }
  return {update,release,stats:()=>({...stats,resident:!!sky,visible:!!sky?.visible})};
}
