// First generator slice: one safe deep-space survey site in Sol.
// Its identity depends on the campaign and stable slot, never the tuning version.
export const GENERATOR_VERSION = 1;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const validNamespace = value => typeof value === 'string' && uuid.test(value);
export const validSeed = seed => Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff;

function noise(seed, stream) {
  let v = (seed ^ stream) >>> 0;
  v = Math.imul(v ^ (v >>> 16), 0x7feb352d);
  v = Math.imul(v ^ (v >>> 15), 0x846ca68b);
  return (v ^ (v >>> 16)) >>> 0;
}

export function surveySite({ namespace, seed, generation }) {
  if (!validNamespace(namespace) || !validSeed(seed) || generation !== GENERATOR_VERSION) {
    throw new Error('探索宇宙版本或种子无效');
  }
  return {
    id: 'sol-signal-' + namespace.replaceAll('-', '') + '-0',
    name: '深空调查信号',
    orbitPos_m: [
      520_000_000 + noise(seed, 1) % 90_000_000,
      180_000_000 + noise(seed, 2) % 60_000_000,
      330_000_000 + noise(seed, 3) % 70_000_000,
    ],
    arrival_m: 150_000,
    signature: ['宽频脉冲', '断续窄频谱', '周期性极化'][noise(seed, 4) % 3],
  };
}

export function siteInRange(site, position) {
  return Array.isArray(position) && position.length === 3
    && position.every(x => typeof x === 'number' && Number.isFinite(x))
    && Math.hypot(...position.map((x, i) => x - site.orbitPos_m[i])) <= site.arrival_m + 5_000;
}

// Each region has its own physical frame. No Sol object is moved to represent a new world.
export function neighborSystem(universe) {
  const site = surveySite(universe);
  const id = 'sector-1-0-0-system-0-' + universe.namespace.replaceAll('-', '');
  const radius_m = 1_600_000 + noise(universe.seed, 10) % 1_100_000;
  const center = [noise(universe.seed, 11) % 4_000_000, 0, noise(universe.seed, 12) % 4_000_000];
  const here = (dx,dy,dz) => [center[0]+dx,dy,center[2]+dz];
  return {
    id, name:'未编目邻星系',
    star: here(-210_000_000,75_000_000,-130_000_000),
    planet: { id:id+'-p0', name:'未编目岩质行星 I', radius_m, orbitPos_m:center,
      gravity_surface: 2.5 + (noise(universe.seed, 13)%160)/100,
      color: [0x6687aa,0xad7d61,0x879793][noise(universe.seed,14)%3] },
    departure: { id:id+'-out', name:'邻星系跃迁航点', arrival_m:150_000,
      orbitPos_m:site.orbitPos_m.map((x,i)=>x+[50_000_000,24_000_000,14_000_000][i]) },
    returnGate: { id:id+'-home', name:'返回太阳系航点', arrival_m:150_000,
      orbitPos_m:here(37_000_000,2_000_000,5_000_000) },
    arrival: here(12_000_000,4_000_000,2_000_000),
    homeArrival: site.orbitPos_m.map((x,i)=>x+[2_000_000,1_000_000,0][i]),
  };
}

export function planetSurveyRange(planet, position) {
  if (!planet || !Array.isArray(position) || position.length !== 3 || !position.every(Number.isFinite)) return false;
  const d=Math.hypot(...position.map((v,i)=>v-planet.orbitPos_m[i]));
  return d>=planet.radius_m+80_000 && d<=1.5*planet.radius_m+180_000;
}

// A different, append-only slot. Do not renumber or retune the first system.
export function frontierSystem(universe) {
  const source=surveySite(universe);
  const seed=universe.seed;
  const id='sector-1-1-0-system-0-'+universe.namespace.replaceAll('-','');
  const code='SR-02-'+String(noise(seed,35)%10000).padStart(4,'0');
  const center=[-3_000_000+noise(seed,31)%3_000_000,0,noise(seed,32)%3_000_000];
  const at=(x,y,z)=>[center[0]+x,center[1]+y,center[2]+z];
  return {
    id, name:code, star:at(-190_000_000,85_000_000,145_000_000),
    planet:{id:id+'-p0',name:code+'-P01 · 冰岩行星',orbitPos_m:center,
      radius_m:1_200_000+noise(seed,33)%800_000,gravity_surface:1.9+(noise(seed,34)%130)/100,
      color:0x9cc5d9},
    departure:{id:id+'-out',name:code+' 跃迁航点',arrival_m:150_000,
      orbitPos_m:source.orbitPos_m.map((x,i)=>x+[105_000_000,52_000_000,55_000_000][i])},
    returnGate:{id:id+'-home',name:'返回太阳系航点',arrival_m:150_000,orbitPos_m:at(38_000_000,2_000_000,16_000_000)},
    arrival:at(15_000_000,3_000_000,8_000_000),
    homeArrival:source.orbitPos_m.map((x,i)=>x+[105_900_000,53_000_000,55_000_000][i]),
  };
}
