import { maxTerrainHeight } from './surfaceSweep.js';
const subtract=(a,b)=>a.map((n,i)=>n-b[i]);
const dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0);
const unit=v=>{const n=Math.hypot(...v);return n>0?v.map(x=>x/n):null;};
const valid=v=>Array.isArray(v)&&v.length===3&&Array.from(v).every(Number.isFinite);
const DIRS=[];
for(const x of [-1,0,1])for(const y of [-1,0,1])for(const z of [-1,0,1])if(x||y||z)DIRS.push(unit([x,y,z]));
export const WARP_ROUTE_MARGIN_m=35_000;
export function warpObstacles(bodies,clearance,buffer){
  return bodies.filter(b=>!b.markerOnly&&valid(b.center)&&b.R>0).map(b=>({
    id:b.key,center:b.center,radius:b.R+maxTerrainHeight(b.profile)+clearance+buffer+WARP_ROUTE_MARGIN_m,
  }));
}
export function warpSegmentBlocker(from,to,obstacles){
  if(!valid(from)||!valid(to))return {id:'invalid'};
  const d=subtract(to,from), dd=dot(d,d);
  for(const body of obstacles){
    const a=subtract(from,body.center),a2=dot(a,a),r2=body.radius**2;
    const z=subtract(to,body.center),z2=dot(z,z);
    const projected=dot(a,d);
    // An already nearby vessel may depart outwards, never cut inward.
    if(a2<r2&&projected>=0&&z2>a2)continue;
    if(a2<r2||z2<r2)return body;
    if(dd>0){
      const t=Math.max(0,Math.min(1,-projected/dd));
      const closest=a.map((x,i)=>x+d[i]*t);
      if(dot(closest,closest)<=r2)return body;
    }
  }
  return null;
}
function shortestVisibilityPath(nodes,obstacles){
  const h=nodes.length,cost=new Float64Array(h).fill(Infinity), prev=new Int32Array(h).fill(-1),used=new Uint8Array(h);
  const encountered=new Set();
  cost[0]=0;
  for(let pass=0;pass<h;pass++){
    let at=-1;for(let i=0;i<h;i++)if(!used[i]&&Number.isFinite(cost[i])&&(at<0||cost[i]<cost[at]))at=i;
    if(at<0)break;
    if(at===1){
      const path=[];for(let i=1;i>0;i=prev[i])path.push(nodes[i]);
      return {path:path.reverse(),encountered};
    }
    used[at]=1;
    for(let i=0;i<h;i++)if(!used[i]){
      const price=cost[at]+Math.hypot(...subtract(nodes[i],nodes[at]));
      if(price>=cost[i])continue;
      const block=warpSegmentBlocker(nodes[at],nodes[i],obstacles);
      if(block){encountered.add(block);continue;}
      cost[i]=price;prev[i]=at;
    }
  }
  return {path:null,encountered};
}
export function planWarpRoute(start,target,arrival,obstacles){
  if(!valid(start)||!valid(target)||!Number.isFinite(arrival)||arrival<0)return null;
  const offset=subtract(start,target),len=Math.hypot(...offset);
  if(len<=arrival)return {legs:[],direct:true,alreadyThere:true};
  const radial=unit(offset);
  const end=target.map((x,i)=>x+radial[i]*arrival);
  const first=warpSegmentBlocker(start,end,obstacles);
  if(!first)return {legs:[end],direct:true,alreadyThere:false};
  const nodes=[start,end], included=new Set();
  const add=body=>{
    if(included.has(body)||included.size>=5)return false;
    included.add(body);
    for(const radial of DIRS){
      const candidate=body.center.map((x,i)=>x+radial[i]*body.radius*1.48);
      if(!obstacles.some(b=>Math.hypot(...subtract(candidate,b.center))<=b.radius))nodes.push(candidate);
    }
    return true;
  };
  add(first);
  for(let i=0;i<5;i++){
    const {path,encountered}=shortestVisibilityPath(nodes,obstacles);
    if(path)return {legs:path,direct:path.length===1,alreadyThere:false};
    let any=false;for(const body of encountered){if(add(body))any=true;}
    if(!any)break;
  }
  return null;
}
