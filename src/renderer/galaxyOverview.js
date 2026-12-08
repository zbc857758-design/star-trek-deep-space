const SOL='sol';
const groups=[
  ['neighbor','邻近调查区'], ['frontier','边疆调查区'], ['galaxy','银河调查区'], ['seven','七体引力观测区'],
];
const previews={
  compact:'致密天体观测区', lagrange:'拉格朗日三体观测区',
  relativity:'黑洞相对论观测区', kerr:'旋转黑洞观测区',
};

function gateId(gate) {
  return typeof gate?.id==='string' && gate.id.length && Array.isArray(gate.orbitPos_m)
    && gate.orbitPos_m.length===3 && gate.orbitPos_m.every(Number.isFinite) ? gate.id : null;
}

/** Only advertise routes in the exploration snapshot; never enumerate the procedural catalog here. */
export function galaxyOverviewModel(exploration, local) {
  const region=exploration?.region ?? SOL;
  const away=region!==SOL;
  const locations=[{id:SOL,name:'太阳系',type:'出航中枢',current:!away,
    target:away && local?.id===region ? gateId(local.returnGate) : null}];
  if (!exploration) return {mode:'free',away,locations};
  const seen=new Set([SOL]);
  const add=(lane,type)=>{
    if(typeof lane?.id!=='string'||!lane.id||seen.has(lane.id)||!gateId(lane.departure))return;
    seen.add(lane.id);
    const unknown=exploration.freeRoam===true&&!exploration.visitedRegions?.includes(lane.id)&&lane.id!==region;
    locations.push({id:lane.id,name:unknown?`未知星区 ${String(locations.length).padStart(2,'0')}`:lane.name||lane.departure.name||type,type:unknown?'未到访':type,
      current:lane.id===region,target:away?null:lane.departure.id});
  };
  for (const [key,label] of groups) add(exploration[key],label);
  for (const lane of exploration.orbitPreviews??[]) add(lane,previews[lane?.previewKind]??'已编目观测区');
  return {mode:exploration.freeRoam?'free-roam':'exploration',away,locations};
}

const NS='http://www.w3.org/2000/svg';
function renderLanes(doc,locations) {
  // Arbitrary points encoding departure connections, not spatial positions.
  const slots=[[94,115],[185,44],[185,186],[259,24],[259,90],[259,140],[259,206],
    [339,46],[339,115],[339,184]];
  const svg=doc.createElementNS(NS,'svg');
  svg.setAttribute('class','galaxy-lanes'); svg.setAttribute('viewBox','0 0 385 230');
  svg.setAttribute('aria-hidden','true'); svg.setAttribute('focusable','false');
  const visible=locations.slice(0,slots.length);
  for (let i=1;i<visible.length;i++) {
    const line=doc.createElementNS(NS,'line');
    for (const [key,value] of Object.entries({x1:slots[0][0],y1:slots[0][1],x2:slots[i][0],y2:slots[i][1]})) {
      line.setAttribute(key,value);
    }
    svg.append(line);
  }
  for (let i=0;i<visible.length;i++) {
    const [x,y]=slots[i], node=doc.createElementNS(NS,'g');
    if (visible[i].current) node.setAttribute('class','is-current');
    const circle=doc.createElementNS(NS,'circle');
    circle.setAttribute('cx',x);circle.setAttribute('cy',y);circle.setAttribute('r',i===0?'19':'13');
    const mark=doc.createElementNS(NS,'text');
    mark.setAttribute('x',x);mark.setAttribute('y',y);mark.textContent=i===0?'SOL':String(i);
    node.append(circle,mark);svg.append(node);
  }
  return svg;
}

export function createGalaxyOverview(container,{onSelectTarget}={}) {
  const doc=container.ownerDocument;
  let previous;
  const el=(tag,cls,text)=>{
    const node=doc.createElement(tag);
    if(cls)node.className=cls;
    if(text)node.textContent=text;
    return node;
  };
  container.classList.add('galaxy-overview');
  return {update(exploration,local,{navigationAvailable=true}={}) {
    const model=galaxyOverviewModel(exploration,local);
    const signature=JSON.stringify([model,navigationAvailable]);
    if(signature===previous)return;
    previous=signature;
    const focusKey=container.contains(doc.activeElement)?doc.activeElement.dataset?.galaxyId:null;
    const info=model.mode==='free'?'单人自由模式仅开放太阳系。进入探索档并完成调查，才能解锁星际航线。'
      :model.away?'星际航线以太阳系为中枢。先抵达本地的返回航点，才能从太阳系选取下一条航线。'
      :model.locations.length===1?'尚无已解锁的星际航线。推进探索档的调查即可解锁。'
      :model.mode==='free-roam'?'未知星区可以直接前往，不必接受委托。先设星际出发航点，抵达后跃迁。'
      :'选择已解锁的星系，将其太阳系出发航点设为本地导航目标。抵达航点后才能跃迁。';
    const text=el('p','galaxy-info',info);
    const layout=el('div','galaxy-layout');
    const figure=el('figure','galaxy-topology');
    figure.append(renderLanes(doc,model.locations),el('figcaption',null,'航路示意 · 非距离或坐标比例尺'));
    const list=el('ol','galaxy-list');
    const rows=new Map();
    for(const [index,location] of model.locations.entries()) {
      const row=el('li','galaxy-route');
      const marker=el('span','galaxy-route-mark',index===0?'SOL':String(index));
      marker.setAttribute('aria-hidden','true');
      const description=el('div','galaxy-route-description');
      const name=el('strong',null,location.name);
      if(location.current) {
        row.classList.add('is-current'); name.setAttribute('aria-current','location');
      }
      description.append(name,el('small',null,location.current?location.type+' · 当前区域':location.type));
      row.append(marker,description);
      if(location.target){
        const button=el('button','galaxy-route-action',location.id===SOL?'定位返回航点':'设为航点');
        button.type='button';button.disabled=!navigationAvailable;
        button.dataset.galaxyId=location.id;
        button.setAttribute('aria-label',location.id===SOL?'定位返回太阳系航点':'设定航点：'+location.name);
        button.addEventListener('click',()=>onSelectTarget?.(location.target));row.append(button);
        rows.set(location.id,button);
      }
      list.append(row);
    }
    layout.append(figure,list);
    container.replaceChildren(text,layout);
    rows.get(focusKey)?.focus({preventScroll:true});
  }};
}
