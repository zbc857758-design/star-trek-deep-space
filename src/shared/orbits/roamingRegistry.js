// A finite SI ephemeris registry for escaped bodies. No solver runs in this
// module. Trusted generation/continuation supplies new, verified segments;
// a caller must enforce a conservative encounter search before accepting them.
const VERSION=1;
const DOMAIN=Object.freeze({tiny:-(1n<<63n),large:(1n<<63n)-1n});
const MODES=new Set(['mutual-gravity','galactic-background','outer-approximation','encounter-gravity']);
const keyFor=/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,239}$/;
const validTime=t=>Number.isFinite(t)&&Math.abs(t)<=Number.MAX_SAFE_INTEGER;
const float3=x=>Array.isArray(x)&&x.length===3&&Array.from(x).every(Number.isFinite);
const vector=(x,where)=>{
  if(!float3(x)) throw new RangeError('Invalid SI vector: '+where);
  return x.slice();
};
function cells(arr) {
  if(!Array.isArray(arr)||arr.length!==3)throw new RangeError('Invalid sector');
  return Array.from(arr,s=>{
    if(typeof s!=='string'||!/^(?:0|-?[1-9][0-9]{0,18})$/.test(s))throw new RangeError('Invalid sector coordinate');
    const v=BigInt(s);
    if(v<DOMAIN.tiny||v>DOMAIN.large)throw new RangeError('Sector outside int64');
    return v;
  });
}
function core(s,start,end) {
  const dt=end-start, p=s.left.position_m,q=s.right.position_m;
  const a=s.left.velocity_m_s,b=s.right.velocity_m_s;
  return { dt,p,q,a,b, controls:p.map((x,i)=>[x,x+a[i]*dt/3,q[i]-b[i]*dt/3,q[i]]) };
}
function evaluate(segment,t_s) {
  const {p,q,a,b,dt}=segment.core;
  if(t_s===segment.record.from_s)return {position_m:p.slice(),velocity_m_s:a.slice()};
  if(t_s===segment.record.until_s)return {position_m:q.slice(),velocity_m_s:b.slice()};
  const u=(t_s-segment.record.from_s)/dt;
  const k=(3-2*u)*u*u, h0=u*(1-u)**2, h1=u*u*(u-1);
  const dk=6*u*(1-u)/dt, d0=(1-u)*(1-3*u),d1=u*(3*u-2);
  return {position_m:p.map((x,i)=>x+(q[i]-x)*k+dt*(h0*a[i]+h1*b[i])),
    velocity_m_s:p.map((x,i)=>(q[i]-x)*dk+d0*a[i]+d1*b[i])};
}
const validConfig=(value,low,high)=>Number.isSafeInteger(value)&&value>=low&&value<=high;

/**
 * Ephemeris only. Position is an int64 sector triplet plus meter offsets,
 * velocity is in m/s and time is SI seconds on the authoritative game clock.
 * Sector/time buckets index conservative Hermite Bezier-hull bounds; track
 * lookup is binary search and sector lookup only checks that bucket.
 */
export function createRoamingRegistry({
  sectorSize_m=149_597_870_700,bucket_s=4*86400,maxIndexKeysPerSegment=512,
  maxSegments=40_000,maxPerBucket=128,
}={}) {
  if(!validConfig(sectorSize_m,1,1e17)||!validConfig(bucket_s,1,1e12)||
     !validConfig(maxIndexKeysPerSegment,1,4096)||!validConfig(maxSegments,1,100_000)||
     !validConfig(maxPerBucket,1,1024))throw new RangeError('Invalid registry budget');
  const tracks=new Map(), index=new Map();
  let count=0;
  const config={sectorSize_m,bucket_s,maxIndexKeysPerSegment,maxSegments,maxPerBucket};
  const bucket=t=>Math.floor(t/bucket_s);
  const key=(xyz,b)=>xyz.join(',')+'/'+b;
  const validateCell=v=>{if(v<DOMAIN.tiny||v>DOMAIN.large)throw new RangeError('Orbit crosses int64 sector domain');return v;};

  function absolute(segment,state) {
    const offsets=state.position_m.map(n=>Math.floor(n/sectorSize_m));
    const sector=segment.anchor.map((q,i)=>validateCell(q+BigInt(offsets[i])).toString());
    const offset_m=state.position_m.map((n,i)=>n-offsets[i]*sectorSize_m);
    return {sector,offset_m,velocity_m_s:state.velocity_m_s};
  }
  function append(id, candidate) {
    if(typeof id!=='string'||!keyFor.test(id))throw new RangeError('Invalid roaming identity');
    if(count===maxSegments)throw new RangeError('Ephemeris segment budget exhausted');
    const {from_s,until_s,sector,source,positionError_m,velocityError_m_s}=candidate??{};
    if(!validTime(from_s)||!validTime(until_s)||from_s>=until_s||!MODES.has(source)||
        !Number.isFinite(positionError_m)||positionError_m<0||positionError_m>=sectorSize_m||
        !Number.isFinite(velocityError_m_s)||velocityError_m_s<0)throw new RangeError('Invalid ephemeris span or error budget');
    const anchor=cells(sector);
    const node=(data,label)=>({position_m:vector(data?.position_m,label),velocity_m_s:vector(data?.velocity_m_s,label)});
    const left=node(candidate.left,'left'), right=node(candidate.right,'right');
    const path=core({left,right},from_s,until_s);
    const bound=128*sectorSize_m;
    const box=path.controls.map(coords=>{
      if(coords.some(v=>!Number.isFinite(v)||Math.abs(v)+positionError_m>bound))throw new RangeError('Ephemeris must be locally rebased');
      return [Math.floor((Math.min(...coords)-positionError_m)/sectorSize_m),Math.floor((Math.max(...coords)+positionError_m)/sectorSize_m)];
    });
    const first=bucket(from_s),last=bucket(until_s);
    if(box.reduce((n,[lo,hi])=>n*(hi-lo+1),last-first+1)>maxIndexKeysPerSegment)
      throw new RangeError('Ephemeris index budget exceeded; split interval');
    const track=tracks.get(id)??[];
    const prior=track.at(-1);
    if(prior){
      if(prior.record.until_s!==from_s)throw new RangeError('Ephemeris must append without overlaps or gaps');
      const previous=prior.record.right;
      const dx=anchor.map((n,i)=>Number(n-prior.anchor[i])*sectorSize_m+left.position_m[i]-previous.position_m[i]);
      const dv=left.velocity_m_s.map((v,i)=>v-previous.velocity_m_s[i]);
      if(Math.hypot(...dx)>1e-3 || Math.hypot(...dv)>1e-6)
        throw new RangeError('Ephemeris continuation must preserve position and velocity');
    }
    const record={from_s,until_s,sector:anchor.map(String),source,positionError_m,velocityError_m_s,left,right};
    const s={id,record,anchor,core:path};
    const keys=[];
    for(let a=box[0][0];a<=box[0][1];a++)for(let b=box[1][0];b<=box[1][1];b++)for(let c=box[2][0];c<=box[2][1];c++){
      const xyz=[a,b,c].map((offset,i)=>validateCell(anchor[i]+BigInt(offset)));
      for(let t=first;t<=last;t++){
        const addr=key(xyz,t);
        if(index.get(addr)?.length===maxPerBucket)throw new RangeError('Sector time bucket at capacity');
        keys.push(addr);
      }
    }
    // Publish atomically only after checking capacity for every affected bucket.
    for(const addr of keys){
      if(!index.has(addr))index.set(addr,[]);
      index.get(addr).push(s);
    }
    track.push(s); tracks.set(id,track); count++;
  }

  function publicState(segment,t_s) {
    return {id:segment.id,time_s:t_s,source:segment.record.source,
      positionError_m:segment.record.positionError_m,velocityError_m_s:segment.record.velocityError_m_s,
      ...absolute(segment,evaluate(segment,t_s))};
  }
  function sample(id,t_s) {
    if(!validTime(t_s))throw new RangeError('Invalid ephemeris time');
    const path=tracks.get(id);
    if(!path||t_s<path[0].record.from_s||t_s>path.at(-1).record.until_s)return null;
    let lo=0,hi=path.length;
    while(lo+1<hi){
      const mid=Math.floor((lo+hi)/2);
      if(path[mid].record.from_s<=t_s)lo=mid;
      else hi=mid;
    }
    return publicState(path[lo],t_s);
  }

  function querySector(sector,t_s) {
    const address=cells(sector).map(String);
    if(!validTime(t_s))throw new RangeError('Invalid ephemeris time');
    const entries=index.get(key(address,bucket(t_s)))??[];
    const byId=new Map();
    for(const s of entries){
      if(t_s<s.record.from_s||t_s>s.record.until_s)continue;
      const last=byId.get(s.id);
      if(last&&last.record.from_s>=s.record.from_s)continue;
      byId.set(s.id,s);
    }
    const objects=[...byId.values()].map(s=>publicState(s,t_s))
      .filter(p=>p.sector.every((q,i)=>q===address[i])).sort((p,q)=>p.id<q.id?-1:p.id>q.id?1:0);
    return {objects,candidatesChecked:entries.length};
  }
  function snapshot() {
    return {version:VERSION,config:{...config},records:[...tracks].map(([id,records])=>({id,
      segments:records.map(s=>structuredClone(s.record)),
    }))};
  }
  return Object.freeze({append,sample,querySector,snapshot});
}

export function restoreRoamingRegistry(snapshot) {
  if(snapshot?.version!==VERSION||!Array.isArray(snapshot.records)||!snapshot.config)
    throw new RangeError('Invalid roaming registry snapshot');
  const registry=createRoamingRegistry(snapshot.config), ids=new Set();
  for(const {id,segments} of snapshot.records){
    if(ids.has(id)||!Array.isArray(segments)||!segments.length)throw new RangeError('Duplicate or empty roaming snapshot');
    ids.add(id);
    for(const segment of segments)registry.append(id,segment);
  }
  return registry;
}
