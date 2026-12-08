// Procedural reference renderer; no sampled images or external assets.
// g++ -std=c++17 -O3 -fopenmp relativistic-film.cpp -o black-hole-film
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>

constexpr double pi=3.14159265358979323846, G=6.67430e-11, C=299792458., sun=1.98847e30;
struct V { double x=0,y=0,z=0; };
V operator+(V a,V b){return{a.x+b.x,a.y+b.y,a.z+b.z};}
V operator-(V a,V b){return{a.x-b.x,a.y-b.y,a.z-b.z};}
V operator*(V a,double s){return{a.x*s,a.y*s,a.z*s};}
double dot(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;}
V unit(V a){return a*(1/std::sqrt(dot(a,a)));}
double mix(double a,double b,double u){return a+(b-a)*u;}
double sat(double x){return std::clamp(x,0.,1.);}
double smooth(double a,double b,double x){const double z=sat((x-a)/(b-a));return z*z*(3-2*z);}
uint32_t hash(uint32_t x){x^=x>>16;x*=0x7feb352dU;x^=x>>15;x*=0x846ca68bU;return x^(x>>16);}
double rand01(uint32_t x){return (double(hash(x))+0.5)*2.3283064365386963e-10;}
double val(int i,int j,uint32_t seed){
  return rand01(uint32_t(i)*0x9e3779b9U^uint32_t(j)*0x85ebca6bU^seed);
}
double noise(double x,double y,uint32_t seed){
  int i=int(std::floor(x)), j=int(std::floor(y));
  double u=smooth(0,1,x-i),v=smooth(0,1,y-j);
  return mix(mix(val(i,j,seed),val(i+1,j,seed),u),mix(val(i,j+1,seed),val(i+1,j+1,seed),u),v);
}

struct Setup {
  double solarMass, accretion, inclination_deg, elapsed_s, observer_m, heightFov_deg;
  uint32_t seed; int width,height, samples;
  double spin=0;
  double rg,R, diskOuter, field, nearLapse, phase, inner, horizon, mu0, sin0;
  V camera, horizontal, vertical;
  void update() {
    rg=G*solarMass*sun/(C*C);R=observer_m/rg;
    if (R<38||R>400) throw std::runtime_error("view range must be 38..400 gravitational radii");
    double i=inclination_deg*pi/180, s=std::sin(i), c=std::cos(i);
    camera={s,0,c};horizontal={0,1,0};vertical={-c,0,s}; sin0=s;mu0=c;
    const double z1=1+std::cbrt(1-spin*spin)*(std::cbrt(1+spin)+std::cbrt(1-spin));
    const double z2=std::sqrt(3*spin*spin+z1*z1);
    inner=3+z2-std::sqrt((3-z1)*(3+z1+2*z2));
    horizon=1+std::sqrt(1-spin*spin);
    field=std::tan(heightFov_deg*pi/360);
    diskOuter=21+8*rand01(seed^0xacb74231U);
    nearLapse=std::sqrt(1-2*R/(R*R+spin*spin*c*c));
    phase=elapsed_s*C/rg;
  }
};

struct Hit { double r,angle,lz,onPlane; };
struct Path { std::array<Hit,5> disk; int count=0; bool captured=false; V sky; };
double acc(double u){return u*(3*u-1);}
void rk4(double &u,double &v,double h) {
  const double a=acc(u), b=acc(u+h*v/2), c=acc(u+h*(v+h*a/2)/2),
    d=acc(u+h*(v+h*b/2));
  u+=h*(v+(2*v+h*a)+(2*v+h*b)+(v+h*c))/6;
  v+=h*(a+2*b+2*c+d)/6;
}
Path traceSchwarzschild(const Setup& s,double x,double y) {
  Path output;
  const double q=std::hypot(x,y);
  if(q<1e-9){output.captured=true;return output;}
  const V tangent=(s.horizontal*x+s.vertical*y)*(1/q);
  const double b=s.R*q/std::sqrt(1+q*q)/s.nearLapse;
  const double axial=-b*(s.camera.x*tangent.y-s.camera.y*tangent.x);
  // The orbit plane contains the observer radial vector and image tangent.
  // Every intersection with the equatorial disk is a root separated by pi.
  double crossAt=std::atan2(-s.camera.z,tangent.z);
  while(crossAt<=1e-10)crossAt+=pi;
  double phi=0,u=1/s.R,v=std::sqrt(std::max(0.,1/(b*b)-u*u+2*u*u*u));
  constexpr double endU=1./900.;
  const double maxPhi=b>13 ? 4.5 : 15.;
  while(phi<maxPhi){
    const double step=std::min({b>14?.042:.019,crossAt-phi,maxPhi-phi});
    const double oldU=u, oldV=v;
    rk4(u,v,step);
    if(u>=.495||!std::isfinite(u)){output.captured=true;return output;}
    if(u<=endU&&v<0){
      const double angle=phi+step*sat((oldU-endU)/(oldU-u));
      // At finite extraction sphere the outgoing direction is not exactly radial.
      output.sky=unit(s.camera*(std::cos(angle)-std::sin(angle)*(-endU/v))+
                     tangent*(std::sin(angle)+std::cos(angle)*(-endU/v)));
      return output;
    }
    if(phi+step==phi || step<1e-12) {
      crossAt+=pi;
      continue;
    }
    phi+=step;
    if(crossAt-phi<1e-10){
      const double r=1/u;
      if(r>=6&&r<=s.diskOuter+.75&&output.count<5) {
        const V point=s.camera*std::cos(phi)+tangent*std::sin(phi);
        const double slope=std::abs(-s.camera.z*std::sin(phi)+tangent.z*std::cos(phi));
        output.disk[output.count++]={r,std::atan2(point.y,point.x),axial,slope};
      }
      crossAt+=pi;
    }
    if (!std::isfinite(oldV)) break;
  }
  // Numerically unresolved near-critical rays must not invent a bright line.
  output.captured=true;
  return output;
}


// Kerr null rays in dimensionless Mino time. E is normalized to one.
// u=1/r and m=cos(theta) keep radial and latitude turning points smooth.
struct KerrRay {
  double a,lambda,eta;
  double u,v,m,w,phi;
};
using RayState=std::array<double,5>;
RayState rhs(const KerrRay& ray,const RayState& p) {
  const auto [u,v,m,w,phi]=p;
  (void)phi;
  const double a2=ray.a*ray.a,L=ray.lambda,Q=ray.eta;
  const double D=a2-ray.a*L,K=(L-ray.a)*(L-ray.a)+Q;
  const double u2=u*u,m2=m*m;
  const double P=1+D*u2, delta=std::max(0.0001,1-2*u+a2*u2);
  return {v,2*D*u*P-K*(u-3*u2+2*a2*u2*u),
    w,(a2-Q-L*L)*m-2*a2*m2*m,
    -(ray.a*P/delta+L/std::max(1e-9,1-m2)-ray.a)};
}
RayState rkKerr(const KerrRay& ray,const RayState& p,double h) {
  RayState tmp, result;
  const auto a=rhs(ray,p);
  for(int i=0;i<5;i++)tmp[i]=p[i]+h*a[i]/2;
  const auto b=rhs(ray,tmp);
  for(int i=0;i<5;i++)tmp[i]=p[i]+h*b[i]/2;
  const auto c=rhs(ray,tmp);
  for(int i=0;i<5;i++)tmp[i]=p[i]+h*c[i];
  const auto d=rhs(ray,tmp);
  for(int i=0;i<5;i++)result[i]=p[i]+h*(a[i]+2*b[i]+2*c[i]+d[i])/6;
  return result;
}
KerrRay initializeKerr(const Setup& s,double x,double y) {
  const double a=s.spin,r=s.R,m=s.mu0,si=s.sin0;
  const double sigma=r*r+a*a*m*m,delta=r*r-2*r+a*a;
  const double az=(r*r+a*a)*(r*r+a*a)-a*a*delta*si*si;
  const double gtphi=-2*a*r*si*si/sigma;
  const double gtt=-(1-2*r/sigma);
  const double gphiphi=az*si*si/sigma;
  const double normF=std::sqrt(1+x*x+y*y), bphi=-x/normF, btheta=y/normF;
  const double E=s.nearLapse,L=(gtphi/E+bphi*std::sqrt(gphiphi-gtphi*gtphi/gtt))/E;
  const double pTheta=btheta*std::sqrt(sigma)/E;
  const double Q=pTheta*pTheta + m*m*(L*L/std::max(1e-9,si*si)-a*a);
  const double u=1/r, D=a*a-a*L, K=(L-a)*(L-a)+Q;
  const double P=1+D*u*u,d=1-2*u+a*a*u*u;
  return {a,L,Q,u,std::sqrt(std::max(0.,P*P-d*K*u*u)),m,si*pTheta,0};
}
Path traceKerr(const Setup& s,double x,double y) {
  Path out;
  const KerrRay ray=initializeKerr(s,x,y);
  RayState p={ray.u,ray.v,ray.m,ray.w,ray.phi};
  const double b=std::sqrt(std::max(0.,ray.lambda*ray.lambda+ray.eta));
  const double captureU=.995/s.horizon, outerU=1./900.;
  for (int count=0;count<2200;count++) {
    // Resolve rapid axis or horizon turns without letting an invalid path glow.
    const auto d=rhs(ray,p);
    const double h=std::min({.015,.038/std::max(2.,b),.115/std::max(1.,std::abs(d[4])),
      .32*(1-std::min(.9999999,std::abs(p[2])))/std::max(.005,std::abs(p[3]))});
    const RayState next=rkKerr(ray,p,h);
    if(next[0]>=captureU||!std::isfinite(next[0])||!std::isfinite(next[4])){out.captured=true;return out;}
    if(next[0]<outerU&&next[1]<0){
      const double f=sat((p[0]-outerU)/(p[0]-next[0]));
      const double az=mix(p[4],next[4],f),m=std::clamp(mix(p[2],next[2],f),-1.,1.);
      const double s0=std::sqrt(std::max(0.,1-m*m));
      out.sky={s0*std::cos(az),s0*std::sin(az),m};
      return out;
    }
    if(p[2]*next[2]<0&&out.count<5) {
      double lo=0,hi=1;
      for(int i=0;i<8;i++){
        const double z=(lo+hi)/2,m=rkKerr(ray,p,h*z)[2];
        if(m*p[2]>0)lo=z;
        else hi=z;
      }
      const auto at=rkKerr(ray,p,h*(lo+hi)/2);
      const double radius=1/at[0];
      if(radius>=s.inner&&radius<=s.diskOuter+.75)out.disk[out.count++]={radius,at[4],ray.lambda,
        std::min(1.,std::abs(at[3])/std::max(1.,b))};
    }
    p=next;
  }
  out.captured=true;return out;
}
Path trace(const Setup& s,double x,double y) {
  return s.spin==0 ? traceSchwarzschild(s,x,y) : traceKerr(s,x,y);
}

V starField(V p,uint32_t seed) {
  const double a=std::atan2(p.y,p.x)/(2*pi)+.5,b=(std::asin(std::clamp(p.z,-1.,1.))/pi+.5);
  const double dust=std::exp(-std::pow((p.z+.23*p.x+.04)/.22,2.0));
  const double cloudy=noise(11*a,10*b,seed+5)*noise(32*a,31*b,seed+7);
  V out={.0019+.013*dust*cloudy,.0029+.012*dust*cloudy,.006+.018*dust*cloudy};
  for(int layer:{0,1}){
    const double density=layer==0?460:1060;
    const double sx=a*density,sy=b*density*.52;
    const int i=int(std::floor(sx)),j=int(std::floor(sy));
    const uint32_t id=uint32_t(i)*0xa7a31d33U^uint32_t(j)*0x52cae70dU^seed^uint32_t(layer);
    if(rand01(id)<(layer==0?.17:.24)){
      const double x=sx-i-(.15+.7*rand01(id+7)),y=sy-j-(.15+.7*rand01(id+9));
      const double peak=layer==0 ? .018+std::pow(rand01(id+11),10)*.48 : .008+std::pow(rand01(id+11),7)*.19;
      const double light=std::exp(-(x*x+y*y)*(layer==0?59:17))*peak;
      const double t=rand01(id+29);
      out=out+V{mix(.80,1.14,t),mix(.92,1.01,t),mix(1.25,.79,t)}*light;
    }
  }
  return out;
}

V diskColor(const Setup& s,const Hit& h,double* alpha,int order) {
  const double r=h.r, omega=1/(std::pow(r,1.5)+s.spin);
  const double twist=h.angle-.057*std::pow(r,1.38)-s.phase*omega;
  // Periodic seeded fluid-like streaks; these are NOT a GRMHD simulation.
  const double u=std::cos(twist),v=std::sin(twist);
  const double broad=noise(4*u+.29*r,4*v-.11*r,s.seed+13);
  const double filaments=noise(6*u+1.71*r,7*v-.33*r,s.seed+23);
  const double fine=noise(8*u+6.1*r,8*v+.87*r,s.seed+37);
  const double striation=.59+.62*std::pow(broad,.82)+.38*(filaments-.4)+.19*(fine-.5);
  const double edge=smooth(s.inner,s.inner+.65,r)*(1-smooth(s.diskOuter-4.,s.diskOuter+.6,r));
  const double radial=std::pow((s.inner+1.2)/r,2.2);
  const double rootR=std::sqrt(r);
  const double emitterLapse=std::sqrt(std::max(0.,1-3/r+2*s.spin/(r*rootR)))/(1+s.spin/(r*rootR));
  const double shift=emitterLapse/(s.nearLapse*std::clamp(1-omega*h.lz,.28,2.5));
  const double temperature=std::pow(std::max(.00001,std::pow((s.inner+1.2)/r,3)*(1-std::sqrt(s.inner/r))),.25)
    *std::pow(s.accretion/(s.solarMass/4.0e6),.25)*shift;
  const double cool=smooth(.03,1.00,temperature);
  const double glow=5.2*std::pow(s.accretion,.54)*edge*radial*striation*std::pow(shift,3.0)
    *(order==0?1.:.81);
  *alpha=std::min(.95,.68*edge*striation/std::sqrt(std::max(.14,h.onPlane)));
  return V{1.03,mix(.37,.96,cool),mix(.083,.86,cool)}*glow;
}

V pixel(const Setup& s,double i,double j) {
  const double aspect=double(s.width)/s.height;
  const double x=(2*i/s.width-1)*s.field*aspect, y=(1-2*j/s.height)*s.field;
  const Path p=trace(s,x,y);
  V light; double through=1;
  if(s.accretion>0)for(int k=0;k<p.count;k++){
    double fill=0;
    const V emission=diskColor(s,p.disk[k],&fill,k);
    light=light+emission*(through*fill);
    through*=1-fill;
  }
  if(!p.captured)light=light+starField(p.sky,s.seed)*through;
  return light;
}

double srgb(double x){return x<=.0031308?12.92*x:1.055*std::pow(x,1./2.4)-.055;}
double tonemap(double x){return sat((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14));}
std::vector<V> downsample(const std::vector<V>& src,int w,int h,int& dw,int& dh){
  dw=(w+1)/2;dh=(h+1)/2;
  std::vector<V> result(size_t(dw)*dh);
  for(int j=0;j<dh;j++)for(int i=0;i<dw;i++){
    V sum; double taps=0;
    for(int y=0;y<2;y++)for(int x=0;x<2;x++)if(2*i+x<w&&2*j+y<h){
      sum=sum+src[(2*j+y)*w+2*i+x];taps++;
    }
    result[j*dw+i]=sum*(1/taps);
  }
  return result;
}
void blur(std::vector<V>& img,int w,int h) {
  std::vector<V> tmp(img.size());
  double k[5]={1./16,4./16,6./16,4./16,1./16};
  for(int j=0;j<h;j++)for(int i=0;i<w;i++){
    V a;for(int d=-2;d<=2;d++)a=a+img[j*w+std::clamp(i+d,0,w-1)]*k[d+2];tmp[j*w+i]=a;
  }
  for(int j=0;j<h;j++)for(int i=0;i<w;i++){
    V a;for(int d=-2;d<=2;d++)a=a+tmp[std::clamp(j+d,0,h-1)*w+i]*k[d+2];img[j*w+i]=a;
  }
}
void bloom(std::vector<V>& source,int w,int h){
  auto extract=source;
  for(auto& v:extract){
    const double p=std::max({v.x,v.y,v.z});
    v=v*(p>.36 ? 1-.36/p : 0);
  }
  int iw=w, ih=h;
  for(int level=0;level<5;level++){
    int dw,dh;
    auto small=downsample(extract,iw,ih,dw,dh);
    blur(small,dw,dh);blur(small,dw,dh);
    const double weight=std::array<double,5>{.11,.12,.10,.064,.038}[level];
    for(int j=0;j<h;j++)for(int i=0;i<w;i++){
      const double px=(i+.5)*dw/w-.5,py=(j+.5)*dh/h-.5;
      const int x0=std::clamp(int(std::floor(px)),0,dw-1), y0=std::clamp(int(std::floor(py)),0,dh-1);
      const int x1=std::min(dw-1,x0+1),y1=std::min(dh-1,y0+1);
      const double x=sat(px-x0),y=sat(py-y0);
      const V val=small[y0*dw+x0]*((1-x)*(1-y))+small[y0*dw+x1]*(x*(1-y))
        +small[y1*dw+x0]*((1-x)*y)+small[y1*dw+x1]*(x*y);
      source[j*w+i]=source[j*w+i]+val*weight;
    }
    extract=std::move(small);iw=dw;ih=dh;
  }
}

int opticalChecks(){
  Setup s{};s.solarMass=4e6;s.observer_m=60*G*s.solarMass*sun/(C*C);
  s.inclination_deg=89.;s.heightFov_deg=40;s.update();
  const double critical=std::sqrt(27.);
  auto detector=[&](double b) {
    const double sin=b*s.nearLapse/s.R;
    return sin/std::sqrt(1-sin*sin);
  };
  for(double sign:{-1.,1.}){
    if(!traceSchwarzschild(s,sign*detector(.97*critical),0).captured ||
       traceSchwarzschild(s,sign*detector(1.03*critical),0).captured)
      throw std::runtime_error("Schwarzschild photon capture boundary failed");
    for(double scale:{.8,.97,1.03,1.2}) {
      const double q=sign*detector(scale*critical);
      if(traceSchwarzschild(s,q,0).captured!=traceKerr(s,q,0).captured)
        throw std::runtime_error("zero-spin limit disagrees with Schwarzschild tracer");
    }
  }
  auto shadowEdge=[&](double sign){
    double lo=.015,hi=.17;
    for(int i=0;i<24;i++) {
      const double w=(lo+hi)/2;
      if(trace(s,sign*w,0).captured)lo=w;else hi=w;
    }
    return (lo+hi)/2;
  };
  const double left0=shadowEdge(-1),right0=shadowEdge(1);
  s.spin=.81;s.update();
  const double leftr=shadowEdge(-1),rightr=shadowEdge(1);
  if(std::abs(left0-right0)>1e-7||std::abs(leftr-rightr)<.035||!(s.inner<3)) {
    throw std::runtime_error("Kerr shadow did not shift as expected");
  }
  // Compare same Kerr rays at an independent equatorial analytic boundary:
  // Obtain r_ph and lambda from the equatorial photon R=R'=0 condition.
  // Use only the finite inclination above for asymmetry; exact equatorial is
  // used here in a separate planar setup with the local tetrad.
  s.inclination_deg=90;s.update();
  double maxBoundaryError=0;
  for(double sign:{-1.,1.}){
    const double r=2*(1+std::cos(2*std::acos(-sign*s.spin)/3));
    const double lambda=(r*r*(r-3)+s.spin*s.spin*(r+1))/(s.spin*(1-r));
    const double edge=shadowEdge(lambda>0?-1:1);
    const auto ray=initializeKerr(s,lambda>0?-edge:edge,0);
    maxBoundaryError=std::max(maxBoundaryError,std::abs(ray.lambda-lambda));
  }
  if(maxBoundaryError>.01)throw std::runtime_error("Kerr equatorial capture boundary disagrees with analytic photon orbit");
  std::cout<<"schwarzschild_edges="<<left0<<","<<right0
    <<" kerr_edges="<<leftr<<","<<rightr<<" max_equatorial_impact_error_rg="<<maxBoundaryError<<"\n";
  return 0;
}

int main(int argc,char**argv){
  try{
    if(argc==2 && std::string(argv[1])=="--self-test")return opticalChecks();
    if(argc<2)throw std::runtime_error("output.ppm [width height solarMass accretion inclination seed time_s R_in_rg samples fov spin]");
    Setup s{};
    s.width=argc>2?std::stoi(argv[2]):960;s.height=argc>3?std::stoi(argv[3]):640;
    s.solarMass=argc>4?std::stod(argv[4]):4e6; s.accretion=argc>5?std::stod(argv[5]):.91;
    s.inclination_deg=argc>6?std::stod(argv[6]):77; s.seed=argc>7?std::stoul(argv[7]):91218;
    s.elapsed_s=argc>8?std::stod(argv[8]):0; const double cameraRg=argc>9?std::stod(argv[9]):48;
    s.samples=argc>10?std::stoi(argv[10]):2; s.heightFov_deg=argc>11?std::stod(argv[11]):38;
    s.spin=argc>12?std::stod(argv[12]):0;
    if(s.width<32||s.height<32||s.width>4096||s.height>4096||s.samples<1||s.samples>4||
       !(s.solarMass>=3&&s.solarMass<=1e11)||!(s.accretion>=0&&s.accretion<=10)||
       !(s.inclination_deg>=.5&&s.inclination_deg<=89.5)||!(s.spin>=0&&s.spin<=.93)||!(s.heightFov_deg>=10&&s.heightFov_deg<=75)||
       !std::isfinite(s.elapsed_s))throw std::runtime_error("out-of-bounds settings");
    s.observer_m=cameraRg*G*s.solarMass*sun/(C*C);s.update();
    std::vector<V> scene(size_t(s.width)*s.height);
    #pragma omp parallel for schedule(dynamic,3)
    for(int j=0;j<s.height;j++) for(int i=0;i<s.width;i++){
      V sum;
      for(int y=0;y<s.samples;y++)for(int x=0;x<s.samples;x++)
        sum=sum+pixel(s,i+(x+.5)/s.samples,j+(y+.5)/s.samples);
      scene[j*s.width+i]=sum*(1./(s.samples*s.samples));
    }
    bloom(scene,s.width,s.height);
    std::ofstream stream(argv[1],std::ios::binary);
    stream<<"P6\n"<<s.width<<" "<<s.height<<"\n255\n";
    for(const auto& p:scene)for(double v:{p.x,p.y,p.z}){
      const unsigned char c=std::lround(sat(srgb(tonemap(v)))*255);
      stream.put(char(c));
    }
    if(!stream)throw std::runtime_error("failed to write frame");
    std::cout<<"mass_solar="<<s.solarMass<<" spin="<<s.spin<<" horizon_m="<<s.horizon*s.rg
      <<" inner_disk_m="<<s.inner*s.rg<<" disk_outer_m="<<s.diskOuter*s.rg<<" observer_m="<<s.observer_m<<"\n";
  }catch(const std::exception& e){std::cerr<<e.what()<<"\n";return 1;}
}
