const STATUS=Object.freeze({
  available:'可领取',
  accepted:'进行中',
  completed:'已完成',
  unavailable:'暂不可领取',
});

function normalize(rows) {
  const ids=new Set();
  return (Array.isArray(rows)?rows:[]).flatMap(row=>{
    if(typeof row?.id!=='string'||!row.id||ids.has(row.id)||typeof row.title!=='string'||!row.title.trim())return [];
    ids.add(row.id);
    return [{id:row.id,title:row.title,description:typeof row.description==='string'?row.description:'',
      canLocate:row.canLocate===true,status:Object.hasOwn(STATUS,row.status)?row.status:'unavailable'}];
  });
}

/** Non-modal bridge console: choosing a row only displays its briefing. */
export function createFreeMissionBoard(container,{onAccept,onLocate,onClose}={}) {
  const doc=container.ownerDocument;
  const make=(tag,cls,text)=>{
    const node=doc.createElement(tag);
    if(cls)node.className=cls;
    if(text)node.textContent=text;
    return node;
  };
  const button=(cls,text)=>{
    const node=make('button',cls,text);
    node.type='button';
    return node;
  };
  let rows=[], selected=null, pending=null, acceptAvailable=true, opener=null, signature;
  let listSignature;
  const visibleButtons=new Map();
  const details=make('section','free-board-details');
  const notice=make('p','free-board-notice');
  notice.setAttribute('role','status');
  const title=make('h2',null,'舰队任务板');
  const closeButton=button('free-board-button free-board-close','关闭');
  closeButton.setAttribute('aria-label','关闭舰队任务板');
  const header=make('header','free-board-heading');
  header.append(title,closeButton);
  const intro=make('p','free-board-intro','自由航行无需领取任务。接受任务不会改变航向，也不会立即发放奖励。');
  const list=make('ul','free-board-list');
  list.setAttribute('aria-label','舰队委派');
  const empty=make('p','free-board-empty','目前没有舰队委派。你仍可照常航行和探索。');
  const layout=make('div','free-board-layout');
  layout.append(list,details);
  const briefTitle=make('h3');
  briefTitle.tabIndex=-1;
  const briefStatus=make('p','free-board-status');
  const description=make('p','free-board-description');
  const accept=button('free-board-button free-board-accept','领取此任务');
  const locate=button('free-board-button free-board-locate','在星图定位');
  details.append(briefTitle,briefStatus,description,accept,locate);
  container.classList.add('free-mission-board');
  container.setAttribute('role','region');
  container.setAttribute('aria-label','舰队任务板');
  container.hidden=true;
  container.replaceChildren(header,intro,empty,layout,notice);

  const current=()=>rows.find(row=>row.id===selected);
  function renderDetails() {
    const row=current();
    briefTitle.textContent=row?.title ?? '选择一项委派';
    briefStatus.textContent=row ? STATUS[row.status] : '';
    description.textContent=row ? row.description||'此委派暂无补充简报。' : '先查阅委派简报，准备好后再领取。';
    locate.hidden=!row?.canLocate||row.status!=='accepted'||!onLocate;
    locate.disabled=!acceptAvailable;
    accept.hidden=row?.status!=='available';
    accept.disabled=!row || row.status!=='available'|| !acceptAvailable || pending!==null || !onAccept;
    accept.textContent=pending===row?.id?'正在领取…':'领取此任务';
    for(const [id,node] of visibleButtons)node.setAttribute('aria-pressed',String(id===selected));
  }
  function renderList() {
    const key=JSON.stringify(rows.map(({id,title,status})=>[id,title,status]));
    if(key===listSignature)return;
    listSignature=key;
    const focusId=[...visibleButtons].find(([,node])=>node===doc.activeElement)?.[0];
    visibleButtons.clear();
    list.replaceChildren();
    for(const row of rows) {
      const item=make('li');
      const pick=button('free-board-button free-board-pick');
      pick.append(make('span','free-board-title',row.title),make('small','free-board-status',STATUS[row.status]));
      pick.addEventListener('click',()=>{
        selected=row.id;notice.textContent='';renderDetails();
        briefTitle.focus();
      });
      visibleButtons.set(row.id,pick);
      item.append(pick);list.append(item);
    }
    if(focusId)(visibleButtons.get(focusId)??closeButton).focus({preventScroll:true});
  }
  function render() {
    empty.hidden=rows.length>0;
    layout.hidden=rows.length===0;
    renderList();
    renderDetails();
  }
  const api={
    update(nextRows,{acceptAvailable:enabled=true}={}) {
      const next=normalize(nextRows);
      const key=JSON.stringify([next,enabled]);
      if(key===signature)return;
      signature=key;
      const focusedOnAccept=doc.activeElement===accept;
      rows=next;
      acceptAvailable=enabled;
      if(!current())selected=null;
      render();
      if(focusedOnAccept&&accept.hidden)(visibleButtons.get(selected)??closeButton).focus({preventScroll:true});
    },
    open() {
      if(!container.hidden)return;
      opener=doc.activeElement;
      notice.textContent='';
      container.hidden=false;
      render();
      closeButton.focus({preventScroll:true});
    },
    close() {
      if(container.hidden)return;
      container.hidden=true;
      if(container.contains(doc.activeElement)&&opener?.isConnected&&!container.contains(opener))opener.focus({preventScroll:true});
      opener=null;
      onClose?.();
    },
    isOpen:()=>!container.hidden,
  };
  closeButton.addEventListener('click',()=>api.close());
  container.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||event.defaultPrevented)return;
    event.preventDefault(); event.stopPropagation(); api.close();
  });
  locate.addEventListener('click',()=>{
    const row=current();
    if(!container.hidden&&!locate.disabled&&!locate.hidden&&row){
      api.close();
      onLocate(row.id);
    }
  });
  accept.addEventListener('click',async ()=>{
    const row=current();
    if(container.hidden||accept.disabled||!row||row.status!=='available')return;
    pending=row.id;
    notice.textContent='正在登记任务…';
    renderDetails();
    try {
      const result=await onAccept(row.id);
      if(result===false||result?.ok===false)throw new Error(result?.reason||'任务暂时无法领取。');
      // Only the refreshed mission state confirms an acceptance, never the click itself.
      if(selected===row.id&&!container.hidden) {
        notice.textContent=rows.find(item=>item.id===row.id)?.status==='accepted'?'任务已领取。':'';
      }
    } catch (error) {
      if(selected===row.id&&!container.hidden) {
        notice.textContent=error instanceof Error&&error.message ? error.message : '任务暂时无法领取。';
      }
    } finally {
      pending=null;
      renderDetails();
    }
  });
  render();
  return api;
}
