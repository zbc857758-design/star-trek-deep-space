const rayDirectionGLSL = `float rayDirection(float x,vec4 d) {
  if(d.w==1.)return x;
  float a=(d.x+1.)*d.z-1., span=(d.y-d.x)*d.w;
  return -1.+(x+1.)/d.z+clamp(x-a,0.,span)*(1./d.w-1./d.z);
}
`;

export const opticalVertex = `#version 300 es
in vec2 vertex; out vec2 uv;
void main(){uv=vertex*.5+.5;gl_Position=vec4(vertex,0,1);}
`;

export const opticalFragment = `#version 300 es
precision highp float;
precision highp int;
in vec2 uv; out vec4 outputColor;
uniform vec2 size;
uniform vec4 densityX,densityY;
uniform float spin, observer, incline, diskInner, diskOuter, feeding, massSolar, phase, fov, encodeScale;
uniform uint seed;
uniform bool shipCamera, cinema;
uniform vec3 shipForward,shipRight,shipUp;
uniform float skyAzimuth;
uniform bool useWorldSky;
uniform vec3 tracerX,tracerY,tracerZ;
uniform sampler2D worldSky;
const float PI=3.141592653589793;
uint mixHash(uint x){x^=x>>16u;x*=0x7feb352du;x^=x>>15u;x*=0x846ca68bu;return x^(x>>16u);}
float hash01(uint x){return (float(mixHash(x))+.5)*2.3283064365386963e-10;}
float lattice(ivec2 ij,uint k){return hash01(uint(ij.x)*0x9e3779b9u^uint(ij.y)*0x85ebca6bu^k);}
float noise2(vec2 x,uint k){
  ivec2 ij=ivec2(floor(x));vec2 u=smoothstep(0.,1.,fract(x));
  return mix(mix(lattice(ij,k),lattice(ij+ivec2(1,0),k),u.x),
             mix(lattice(ij+ivec2(0,1),k),lattice(ij+ivec2(1,1),k),u.x),u.y);
}
vec3 sky(vec3 d){
  vec2 s=vec2(atan(d.y,d.x)/(2.*PI)+.5,asin(clamp(d.z,-1.,1.))/PI+.5);
  float dust=exp(-pow((d.z+.23*d.x+.04)/.22,2.));
  float clouds=noise2(s*vec2(11.,10.),seed+5u)*noise2(s*vec2(32.,31.),seed+7u)*dust;
  vec3 c=vec3(.0019,.0029,.006)+vec3(.013,.012,.018)*clouds;
  for(int i=0;i<2;i++){
    float density=i==0?460.:1060.;
    vec2 q=s*vec2(density,density*.52);
    ivec2 ij=ivec2(floor(q));
    uint r=uint(ij.x)*0xa7a31d33u^uint(ij.y)*0x52cae70du^seed^uint(i);
    if(hash01(r)<(i==0?.17:.24)){
      vec2 dxy=fract(q)-(.15+.7*vec2(hash01(r+7u),hash01(r+9u)));
      float br=i==0 ? .018+.48*pow(hash01(r+11u),10.) : .008+.19*pow(hash01(r+11u),7.);
      c+=mix(vec3(.80,.92,1.25),vec3(1.14,1.01,.79),hash01(r+29u))*exp(-dot(dxy,dxy)*(i==0?59.:17.))*br;
    }
  }
  return c;
}
// Carry the latitude/azimuth motion on a unit sphere instead of dividing
// by sin(theta)^2 near the rotation axis. Frame dragging is integrated separately.
struct Ray {vec2 uv;vec3 n;vec3 mn;float drag;};
Ray plusRay(Ray a,Ray b,float t) {
  return Ray(a.uv+t*b.uv,a.n+t*b.n,a.mn+t*b.mn,a.drag+t*b.drag);
}
Ray deriv(Ray y,vec4 k){
  float u=y.uv.x,m=y.n.z,u2=u*u,m2=m*m;
  float delta=max(1e-4,1.-2.*u+k.x*u2),P=1.+k.y*u2;
  vec3 bend=vec3(0.,0.,k.x*m)-(k.w+2.*k.x*m2)*y.n;
  return Ray(vec2(y.uv.y,2.*k.y*u*P-k.z*(u-3.*u2+2.*k.x*u2*u)),
    y.mn,bend,-spin*(P/delta-1.));
}
vec3 turn(vec3 p,float angle){
  float c=cos(angle),s=sin(angle);
  return vec3(c*p.x-s*p.y,s*p.x+c*p.y,p.z);
}
vec3 incidentSky(vec3 direction) {
  if(!useWorldSky)return sky(turn(direction,skyAzimuth));
  vec3 world=tracerX*direction.x+tracerY*direction.y+tracerZ*direction.z;
  vec2 point=vec2(atan(world.z,world.x)/(2.*PI)+.5,asin(clamp(world.y,-1.,1.))/PI+.5);
  return texture(worldSky,point).rgb*(cinema ? .23 : 1.);
}
vec4 emit(float r,float az,float l,float lapse,float inclinationFactor,int order){
  float rr=r*sqrt(r),spinRatio=spin/rr,omega=1./(rr+spin);
  float twist=az+skyAzimuth-.057*pow(r,1.38)-phase*omega;
  vec2 d=vec2(cos(twist),sin(twist));
  float a=noise2(4.*d+r*vec2(.29,-.11),seed+13u);
  float b=noise2(vec2(6.,7.)*d+r*vec2(1.71,-.33),seed+23u);
  float c=noise2(8.*d+r*vec2(6.1,.87),seed+37u);
  float streak=.59+.62*pow(a,.82)+.38*(b-.4)+.19*(c-.5);
  float edge=smoothstep(diskInner,diskInner+.65,r)*(1.-smoothstep(diskOuter-4.,diskOuter+.6,r));
  float radial=pow((diskInner+1.2)/r,2.2);
  float clock=sqrt(max(0.,1.-3./r+2.*spinRatio))/(1.+spinRatio);
  float red=clock/(lapse*clamp(1.-omega*l,.28,2.5));
  float t=pow(max(1e-5,pow((diskInner+1.2)/r,3.)*(1.-sqrt(diskInner/r))),.25)
    *pow(feeding/(massSolar/4e6),.25)*red;
  float warm=smoothstep(.03,1.,t);
  float alpha=min(.95,.68*edge*streak/sqrt(max(.14,inclinationFactor)));
  float shifted=red*red*red;
  float flux=5.2*pow(feeding,.54)*edge*radial*streak*(cinema?mix(1.,shifted,.43):shifted)*(order==0?1.:.81);
  vec3 colour=vec3(1.03,mix(.37,.96,warm),mix(.083,.86,warm));
  // A neutral hot ridge remains possible, but avoid tinting the entire disk ivory.
  if(cinema)colour=mix(colour,vec3(1.08,.89,.67),.17);
  return vec4(colour*flux,alpha);
}
vec3 opticalRay(vec2 screen) {
  float a2=spin*spin,m0=cos(incline),si=sin(incline),r=observer;
  float sig=r*r+a2*m0*m0,delta=r*r-2.*r+a2;
  float gtphi=-2.*spin*r*si*si/sig,lapse=sqrt(1.-2.*r/sig);
  float az=(r*r+a2)*(r*r+a2)-a2*delta*si*si;
  float gphiphi=az*si*si/sig;
  float normF=length(vec3(screen,1.));
  float L=(gtphi/lapse-screen.x*sqrt(gphiphi+gtphi*gtphi/(lapse*lapse))/normF)/lapse;
  float pt=screen.y*sqrt(sig)/(lapse*normF);
  float Q=pt*pt+m0*m0*(L*L/max(1e-9,si*si)-a2);
  float u=1./r,D=a2-spin*L,K=(L-spin)*(L-spin)+Q,P=1.+D*u*u;
  vec4 k=vec4(a2,D,K,Q+L*L);
  Ray ray=Ray(vec2(u,sqrt(max(0.,P*P-(1.-2.*u+a2*u*u)*K*u*u))),
    vec3(si,0.,m0),vec3(-m0*pt,-L/si,si*pt),0.);
  float B=sqrt(max(0.,L*L+Q)), cutoff=.995/(1.+sqrt(1.-a2)), outU=1./900.;
  float stepBase=min(.016,.048/max(2.,B)), rem=1.;
  vec3 col=vec3(0.);
  int order=0;
  for(int i=0;i<720;i++){
    Ray a=deriv(ray,k);
    float h=min(stepBase,.14/max(1.,abs(a.drag)));
    Ray b=deriv(plusRay(ray,a,.5*h),k);
    Ray c=deriv(plusRay(ray,b,.5*h),k);
    Ray d=deriv(plusRay(ray,c,h),k);
    Ray next=plusRay(plusRay(plusRay(plusRay(ray,a,h/6.),b,h/3.),c,h/3.),d,h/6.);
    if(next.uv.x>=cutoff)return col;
    if(next.uv.x<outU&&next.uv.y<0.){
      float f=clamp((ray.uv.x-outU)/(ray.uv.x-next.uv.x),0.,1.);
      vec3 n=normalize(mix(ray.n,next.n,f));
      return col+rem*incidentSky(turn(n,mix(ray.drag,next.drag,f)));
    }
    if(feeding>0.&&ray.n.z*next.n.z<0.&&order<5){
      float f=clamp(ray.n.z/(ray.n.z-next.n.z),0.,1.);
      float rd=1./mix(ray.uv.x,next.uv.x,f);
      if(rd>=diskInner&&rd<diskOuter+.75){
        vec3 n=mix(ray.n,next.n,f);
        float phi=atan(n.y,n.x)+mix(ray.drag,next.drag,f);
        vec4 hit=emit(rd,phi,L,lapse,min(1.,abs(mix(ray.mn.z,next.mn.z,f))/max(1.,B)),order);
        col+=rem*hit.a*hit.rgb;
        rem*=1.-hit.a;order++;
        if(rem<.01)return col;
      }
    }
    ray=next;
  }
  return col;
}
${rayDirectionGLSL}
void main(){
  vec2 p=vec2(rayDirection(2.*uv.x-1.,densityX),rayDirection(2.*uv.y-1.,densityY))*tan(fov*.5)*vec2(size.x/size.y,1.);
  if(!shipCamera) {outputColor=vec4(opticalRay(p)*encodeScale,1.);return;}
  vec3 sight=normalize(shipForward+p.x*shipRight+p.y*shipUp);
  vec3 radial=vec3(sin(incline),0.,cos(incline));
  vec3 north=vec3(-cos(incline),0.,sin(incline));
  float toward=-dot(sight,radial);
  vec3 unlensed=incidentSky(sight);
  // Lazily trace only the angular neighborhood of the hole. Blend out
  // very weak exterior bending, outside the modeled luminous disk.
  if(toward<=0.) {outputColor=vec4(unlensed*encodeScale,1.);return;}
  vec2 screen=vec2(sight.y,dot(sight,north))/toward;
  float projected=observer*length(screen);
  float mixIn=1.-smoothstep(diskOuter+13.,diskOuter+27.,projected);
  outputColor=vec4(mixIn>0. ? mix(unlensed,opticalRay(screen),mixIn)*encodeScale : unlensed*encodeScale,1.);
}`;

export const filmFragment = `#version 300 es
precision highp float;
in vec2 uv;out vec4 outputColor;
uniform sampler2D source;
uniform vec2 px;
uniform float decodeScale;
uniform bool cinema, edgeResolve;
uniform vec4 densityX,densityY;
${rayDirectionGLSL}
float rayAddress(float x,vec4 d){
  if(d.w==1.)return x;
  return (x+1.)*d.z+clamp(x-d.x,0.,d.y-d.x)*(d.w-d.z)-1.;
}
vec2 address(vec2 p){
  return .5+.5*vec2(rayAddress(2.*p.x-1.,densityX),rayAddress(2.*p.y-1.,densityY));
}
vec3 light(vec2 p){return texture(source,p).rgb*decodeScale;}
vec3 highlights(vec2 p){ vec3 x=light(p);float peak=max(x.r,max(x.g,x.b));return x*max(0.,1.-.34/max(peak,1e-5)); }
vec3 srgb(vec3 a){return mix(12.92*a,1.055*pow(a,vec3(1./2.4))-.055,step(.0031308,a));}
// Cinematic coverage resolve: blend only strong, coherent silhouette edges.
float edgeValue(vec3 rgb){return sqrt(max(0.,dot(rgb,vec3(.299,.587,.114))));}
vec3 resolveDiskEdge(vec3 base){
  float l=edgeValue(light(uv-vec2(px.x,0))), r=edgeValue(light(uv+vec2(px.x,0)));
  float b=edgeValue(light(uv-vec2(0,px.y))), t=edgeValue(light(uv+vec2(0,px.y)));
  float middle=edgeValue(base),span=max(max(l,r),max(b,t))-min(min(l,r),min(b,t));
  vec2 grad=vec2(r-l,t-b);
  float strength=length(grad);
  // Avoid isolated stars, flat areas and faint disk texture. Sample along
  // the edge rather than averaging the bright disk with the whole shadow.
  if(span<.09||strength<.085||middle>max(max(l,r),max(b,t))+.025)return base;
  vec2 stepUV=vec2(-grad.y,grad.x)*px*(.77/strength);
  vec3 taps=.5*(light(uv-stepUV)+light(uv+stepUV));
  return mix(base,taps,.76*smoothstep(.085,.29,strength));
}
float peakOf(vec3 value){return max(value.r,max(value.g,value.b));}
vec3 filmic(vec3 c){return clamp(c*(2.51*c+.03)/(c*(2.43*c+.59)+.14),0.,1.);}
vec3 cinemaShoulder(vec3 c){
  float peak=peakOf(c);
  if(peak<=.18)return filmic(c); // Keep the unlensed world sky's transfer identical.
  float shoulder=1.+.46*(peak-.18);
  vec3 rolled=c/shoulder;
  vec3 ratio=rolled/max(peakOf(rolled),1e-5);
  // Retain hue in bright filaments instead of pushing every channel independently to white.
  return mix(filmic(rolled),ratio*filmic(vec3(peakOf(rolled))),
    .57*smoothstep(.18,1.65,peak));
}
void main(){
  vec3 c=light(uv), bloom=vec3(0.);
  if(edgeResolve)c=resolveDiskEdge(c);
  vec2 origin=.5+.5*vec2(rayDirection(2.*uv.x-1.,densityX),rayDirection(2.*uv.y-1.,densityY));
  if(cinema){
    // Staggered circular quadrature approximates a smooth optical point-spread
    // function without copying the disk into eight isolated screen-space spokes.
    for(int i=0;i<12;i++){
      float angle=(float(i)+.5)*.523598776;
      vec2 d=vec2(cos(angle),sin(angle));
      vec2 outer=vec2(cos(angle+.261799388),sin(angle+.261799388));
      vec2 filmRadius=vec2(px.x/px.y,.999)*.008;
      bloom+=.010*highlights(address(origin+2.*d*px));
      bloom+=.006*highlights(address(origin+6.*outer*px));
      bloom+=.004*highlights(address(origin+filmRadius*d));
    }
    // The foreground accretion disk can legitimately cross the shadow. Dim only
    // synthetic halo in dark pixels; don't mask or recolor traced foreground rays.
    bloom*=mix(.045,1.,smoothstep(.014,.15,peakOf(c)));
  }else {
    for(int i=0;i<8;i++){
      float angle=float(i)*.78539816;
      vec2 d=vec2(cos(angle),sin(angle))*px;
      bloom+=.019*highlights(address(origin+2.*d))+.013*highlights(address(origin+6.*d))+.008*highlights(address(origin+13.*d));
    }
  }
  vec3 map=cinema?cinemaShoulder((c+bloom)*1.42):filmic(c+bloom);
  outputColor=vec4(srgb(map),1.);
}`;
