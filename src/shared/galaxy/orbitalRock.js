import {fbm,valueNoise3} from '../planet/noise.js';

export const ORBITAL_ROCK_MAP=Object.freeze({coarse:[256,128],close:[2048,1024],maxSpeed_mps:25_000,settle_ms:450});
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const band=(lo,hi,v)=>{const t=clamp((v-lo)/(hi-lo),0,1);return t*t*(3-2*t);};
const hash=id=>[...id].reduce((v,c)=>Math.imul(v^c.charCodeAt(0),16777619)>>>0,2166136261);
const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};

export function orbitalRockSpec(planet,region) {
  const legacy=!planet?.kind&&(region?.planet===planet || region?.planet?.id===planet?.id)
    && !region?.derivedGalaxy&&!region?.physicsDemo;
  if(typeof planet?.id!=='string'||!(planet.kind==='rock'||legacy))return null;
  return {seed:hash(planet.id)^(planet.terrain?.seed??0),color:planet.color??0x98806b};
}

export function canRefineOrbitalRock({distance_m,radius_m,speed_mps,stableFlight}) {
  return stableFlight&&radius_m>0&&distance_m>=radius_m
    &&distance_m<=radius_m*2.5&&speed_mps>=0&&speed_mps<=ORBITAL_ROCK_MAP.maxSpeed_mps;
}

function craterTable(seed){
  const random=rng(seed), count=260, rows=Array.from({length:48},()=>[]);
  for(let i=0;i<count;i++){
    const y=random()*2-1, a=random()*Math.PI*2, xy=Math.sqrt(1-y*y);
    const radius=i<8 ? .12+random()*.18 : .012+.107*(random()**3);
    const c={x:Math.cos(a)*xy,y,z:Math.sin(a)*xy,r:radius**2, strength:.15+.85*random()};
    const lower=clamp(Math.floor((y-radius*1.5+1)*24),0,47);
    const higher=clamp(Math.floor((y+radius*1.5+1)*24),0,47);
    for(let row=lower;row<=higher;row++) rows[row].push(c);
  }
  return rows;
}

export function rockSampler({seed,color}) {
  const rows=craterTable(seed);
  const hue=[color>>16&255,color>>8&255,color&255];
  const s=(seed>>>0)%4096;
  return (x,y,z,pixels,offset)=>{
    const domain=valueNoise3(x*4.6+s,y*4.6-s,z*4.6+s);
    const strata=fbm(x*6+domain*.8,y*6+18.1,z*6-27.7+s,4);
    const grain=valueNoise3(x*96-s,y*96+s,z*96+123.7);
    const dust=valueNoise3(x*245+s,y*245+42.9,z*245-s);
    const scours=fbm(x*34+domain*1.6-s,y*34+s,z*34+domain*.65,3);
    const dark=band(-.42,.18,strata);
    const channels=1-band(.015,.15,Math.abs(valueNoise3(x*16+s,y*16+21.7,z*16-s)+domain*.19));
    let deposits=0;
    for(const c of rows[clamp(Math.floor((y+1)*24),0,47)]){
      const arc2=(x-c.x)**2+(y-c.y)**2+(z-c.z)**2;
      if(arc2>c.r*2.25)continue;
      const r=Math.sqrt(arc2/c.r)*(1+.17*grain);
      const floor=-.20*(1-band(.64,.94,r));
      const raised=.23*band(.70,.94,r)*(1-band(.95,1.17,r));
      const ejecta=.09*(1-band(1,1.47,r))*band(.98,1.19,r);
      deposits+=(floor+raised+ejecta)*c.strength;
    }
    const value=clamp(.63+dark*.40+grain*.09+channels*.10+domain*.19+scours*.085+dust*.035+deposits,.35,1.28);
    const hueShift=domain*15+strata*9;
    pixels[offset]=clamp((hue[0]*.72+60+hueShift)*value,0,255);
    pixels[offset+1]=clamp((hue[1]*.63+53+hueShift*.20)*value,0,255);
    pixels[offset+2]=clamp((hue[2]*.55+49-hueShift*.75)*value,0,255);
    pixels[offset+3]=255;
  };
}

/** Equirectangular orbital albedo generated on a 3D unit sphere, south-to-north rows for Three UVs. */
export function buildOrbitalRockMap(spec,width,height){
  const paint=rockSampler(spec), result=new Uint8Array(width*height*4);
  const lon=Array.from({length:width},(_,x)=>{const a=2*Math.PI*(x+.5)/width;return [-Math.cos(a),Math.sin(a)];});
  for(let row=0;row<height;row++){
    const latitude=Math.PI*((row+.5)/height-.5), y=Math.sin(latitude), horizontal=Math.cos(latitude);
    for(let col=0;col<width;col++){
      const [x,z]=lon[col];
      paint(x*horizontal,y,z*horizontal,result,4*(row*width+col));
    }
  }
  return result;
}
