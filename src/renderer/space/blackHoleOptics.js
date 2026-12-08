import { BLACK_HOLE_ART_VERSION } from '../../shared/orbits/blackHoleArt.js';
import { exteriorRayDensity } from '../../shared/orbits/blackHoleExteriorCamera.js';
import { exteriorTextureSize } from '../../shared/orbits/blackHoleQuality.js';
import { LIGHT_SPEED_m_s } from '../../shared/orbits/schwarzschild.js';
import { opticalVertex, opticalFragment, filmFragment } from './blackHoleOpticsShader.js';

/** A procedural optical observation canvas. Call only while its viewport is visible.
 * The raster is a GPU product, not a supplied/cached surface map.
 * The camera targets the black hole at a finite observer distance.
 */
export function createBlackHoleOptics(canvas,{maxPixels=960*540,preserveDrawingBuffer=false,sourceSky=null}={}) {
  if (!Number.isSafeInteger(maxPixels) || maxPixels<1024 || maxPixels>3840*2160) throw new RangeError('Invalid optical budget');
  const gl=canvas.getContext('webgl2',{alpha:false,depth:false,stencil:false,antialias:false,preserveDrawingBuffer});
  if(!gl)throw new Error('Black-hole optics requires WebGL2');
  const compile=(type,code)=>{
    const s=gl.createShader(type);
    gl.shaderSource(s,code);gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){
      const error=gl.getShaderInfoLog(s);gl.deleteShader(s);throw new Error(error);
    }
    return s;
  };
  function link(code) {
    const v=compile(gl.VERTEX_SHADER,opticalVertex), f=compile(gl.FRAGMENT_SHADER,code), p=gl.createProgram();
    gl.attachShader(p,v);gl.attachShader(p,f);
    gl.bindAttribLocation(p,0,'vertex');gl.linkProgram(p);
    gl.deleteShader(v);gl.deleteShader(f);
    if(!gl.getProgramParameter(p,gl.LINK_STATUS)){const msg=gl.getProgramInfoLog(p);gl.deleteProgram(p);throw new Error(msg);}
    return p;
  }
  const optics=link(opticalFragment), film=link(filmFragment);
  const opticsLocations=Object.fromEntries('size densityX densityY spin observer incline diskInner diskOuter feeding massSolar phase fov encodeScale seed cinema shipCamera shipForward shipRight shipUp skyAzimuth useWorldSky worldSky tracerX tracerY tracerZ'.split(' ')
    .map(key=>[key,gl.getUniformLocation(optics,key)]));
  const filmLocations=Object.fromEntries('source px decodeScale cinema edgeResolve densityX densityY'.split(' ').map(key=>[key,gl.getUniformLocation(film,key)]));
  const vao=gl.createVertexArray(),quad=gl.createBuffer();
  gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,quad);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
  const fbo=gl.createFramebuffer(),color=gl.createTexture(),skyTex=gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D,skyTex);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,!!sourceSky);
  let useSky=!!sourceSky;
  try{
    if(sourceSky)gl.texImage2D(gl.TEXTURE_2D,0,gl.SRGB8_ALPHA8,gl.RGBA,gl.UNSIGNED_BYTE,sourceSky);
    else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,255]));
  }catch {
    useSky=false;
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,255]));
  }
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
  gl.activeTexture(gl.TEXTURE0);
  let hdr=Boolean(gl.getExtension('EXT_color_buffer_float'));
  gl.getExtension('OES_texture_float_linear');
  let w=0,h=0,disposed=false,pending=null;
  function resize(width,height,budget) {
    const [nextW,nextH]=exteriorTextureSize(width,height,budget);
    if(nextW===w&&nextH===h)return;
    w=nextW;h=nextH;
    canvas.width=w;canvas.height=h;
    gl.bindTexture(gl.TEXTURE_2D,color);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
    const alloc=()=>gl.texImage2D(gl.TEXTURE_2D,0,hdr?gl.RGBA16F:gl.RGBA8,w,h,0,gl.RGBA,hdr?gl.HALF_FLOAT:gl.UNSIGNED_BYTE,null);
    alloc();
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,color,0);
    if(hdr&&gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE){hdr=false;alloc();}
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw new Error('Cannot allocate optical framebuffer');
  }
  function busy() {
    if (!pending) return false;
    const wait=gl.clientWaitSync(pending,0,0);
    if(wait===gl.TIMEOUT_EXPIRED)return true;
    gl.deleteSync(pending);pending=null;
    return false;
  }
  function render({profile,observerDistance_m,elapsed_s,width,height,inclination_rad,verticalFov_rad=.68,exterior=null,pixelBudget=maxPixels,cinema=false,antialiasFilm=true,focusRays=false}) {
    if(disposed)throw new Error('Black-hole optics disposed');
    const r=observerDistance_m/profile?.rg_m;
    if(profile?.version!==BLACK_HOLE_ART_VERSION || !Number.isFinite(r)||r<38||r>400 ||
        !Number.isFinite(inclination_rad)||inclination_rad<.009||inclination_rad>Math.PI-.009 ||
        !Number.isFinite(verticalFov_rad)||verticalFov_rad<.17||verticalFov_rad>(exterior?2.12:1.3) ||
        !Number.isFinite(elapsed_s)||Math.abs(elapsed_s)>2e10||
        !Number.isFinite(width)||width<8||width>16384||!Number.isFinite(height)||height<8||height>16384) {
      throw new RangeError('Optical camera is outside calibrated range');
    }
    if(!Number.isSafeInteger(pixelBudget)||pixelBudget<1024||pixelBudget>maxPixels)throw new RangeError('Invalid optical frame budget');
    resize(width,height,pixelBudget);
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);gl.viewport(0,0,w,h);
    gl.bindVertexArray(vao);gl.useProgram(optics);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,null);
    const u=opticsLocations;
    const tangent=Math.tan(verticalFov_rad/2);
    const axisDensity=exterior ? exteriorRayDensity(exterior,[tangent*w/h,tangent],focusRays) : [[0,0,1,1],[0,0,1,1]];
    gl.uniform4fv(u.densityX,axisDensity[0]);gl.uniform4fv(u.densityY,axisDensity[1]);
    gl.uniform2f(u.size,w,h);gl.uniform1f(u.spin,profile.spin);
    gl.uniform1f(u.observer,r);gl.uniform1f(u.incline,inclination_rad);gl.uniform1f(u.fov,verticalFov_rad);
    gl.uniform1f(u.diskInner,profile.diskInner_rg);gl.uniform1f(u.diskOuter,profile.diskOuter_rg);
    gl.uniform1f(u.feeding,profile.feeding);gl.uniform1f(u.massSolar,profile.massSolar);
    gl.uniform1ui(u.seed,profile.seed);
    gl.uniform1i(u.shipCamera,exterior?1:0);
    gl.uniform1i(u.cinema,cinema?1:0);
    gl.uniform1f(u.skyAzimuth,exterior?.azimuth_rad ?? 0);
    gl.uniform1i(u.worldSky,1);
    gl.uniform1i(u.useWorldSky,exterior&&useSky ? 1 : 0);
    if(exterior){
      gl.uniform3fv(u.shipForward,exterior.forward);
      gl.uniform3fv(u.shipRight,exterior.right);
      gl.uniform3fv(u.shipUp,exterior.up);
      gl.uniform3fv(u.tracerX,exterior.tracerX);
      gl.uniform3fv(u.tracerY,exterior.tracerY);
      gl.uniform3fv(u.tracerZ,exterior.tracerZ);
    }
    gl.uniform1f(u.phase,elapsed_s*LIGHT_SPEED_m_s/profile.rg_m);gl.uniform1f(u.encodeScale,hdr?1:1/16);
    gl.drawArrays(gl.TRIANGLES,0,3);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.useProgram(film);
    gl.bindTexture(gl.TEXTURE_2D,color);gl.uniform1i(filmLocations.source,0);
    gl.uniform2f(filmLocations.px,1/w,1/h);gl.uniform1f(filmLocations.decodeScale,hdr?1:16);
    gl.uniform1i(filmLocations.cinema,cinema?1:0);
    gl.uniform4fv(filmLocations.densityX,axisDensity[0]);gl.uniform4fv(filmLocations.densityY,axisDensity[1]);
    gl.uniform1i(filmLocations.edgeResolve,cinema&&antialiasFilm?1:0);
    gl.drawArrays(gl.TRIANGLES,0,3);
    if(pending)gl.deleteSync(pending);
    pending=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
    gl.flush();
    return {width:w,height:h,hdr,axisDensity};
  }
  return {render,busy,dispose(){
    if(disposed)return;
    disposed=true;
    if(pending)gl.deleteSync(pending);
    pending=null;
    gl.deleteTexture(color);gl.deleteTexture(skyTex);gl.deleteFramebuffer(fbo);
    gl.deleteBuffer(quad);gl.deleteVertexArray(vao);gl.deleteProgram(optics);gl.deleteProgram(film);
  }};
}
