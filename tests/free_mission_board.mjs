import assert from 'node:assert/strict';
import test from 'node:test';
import {createFreeMissionBoard} from '../src/renderer/freeMissionBoard.js';

const sample={id:'survey',title:'观测冰岩行星',description:'逐点记录温差。不需返站。',status:'available'};
const second={id:'escort',title:'护航委派',description:'保护通行的运输舰队。',status:'completed'};

function setup(options) {
  const doc={};
  class Node {
    constructor(tag){this.tag=tag;this.ownerDocument=doc;this.children=[];this.attrs={};this.handlers={};
      this.className='';this.textContent='';this.isConnected=true;this.hidden=false;
      this.classList={add:cls=>{this.className=[this.className,cls].filter(Boolean).join(' ');}};
    }
    append(...nodes){this.children.push(...nodes);}
    replaceChildren(...nodes){this.children=nodes;}
    setAttribute(key,value){this.attrs[key]=value;}
    addEventListener(key,fn){this.handlers[key]=fn;}
    contains(node){return this===node||this.children.some(x=>x.contains(node));}
    find(cls){if(this.className.split(' ').includes(cls))return this;
      for (const node of this.children){const found=node.find(cls);if(found)return found;}
      return null;
    }
    focus(){doc.activeElement=this;}
    click(){if(!this.hidden&&!this.disabled)return this.handlers.click?.();}
  }
  doc.createElement=tag=>new Node(tag);
  const container=doc.createElement('section');
  const opener=doc.createElement('button');opener.focus();
  const board=createFreeMissionBoard(container,options);
  return {doc,container,opener,board,get:cls=>container.find('free-board-'+cls)};
}

test('board is opt-in, renders an honest empty state, and Escape returns focus',()=>{
  let closed=0;
  const c=setup({onClose:()=>closed++});
  assert.ok(!c.board.isOpen());
  c.board.open();
  assert.equal(c.doc.activeElement,c.get('close'));
  assert.match(c.get('empty').textContent,/仍可照常航行和探索/);
  assert.ok(c.get('layout').hidden);
  const events=[];
  c.container.handlers.keydown({key:'Escape',preventDefault:()=>events.push('prevent'),stopPropagation:()=>events.push('stop')});
  assert.deepEqual(events,['prevent','stop']);
  assert.equal(c.doc.activeElement,c.opener);
  assert.equal(closed,1);
  assert.ok(!c.board.isOpen());
});

test('browsing is read-only and only the explicitly chosen available task can be accepted',async ()=>{
  const accepted=[];
  const c=setup({onAccept:id=>{
    accepted.push(id);
    c.board.update([{...sample,status:'accepted'},second]);
  }});
  c.board.update([sample,second,{...sample,title:'duplicate'},null]);
  c.board.open();
  assert.equal(c.get('list').children.length,2);
  assert.ok(c.get('accept').hidden);
  c.get('list').children[1].children[0].click();
  assert.match(c.get('description').textContent,/运输舰队/);
  assert.ok(c.get('accept').hidden);
  c.get('list').children[0].children[0].click();
  assert.match(c.get('description').textContent,/温差/);
  assert.deepEqual(accepted,[]);
  assert.ok(!c.get('accept').hidden);
  await c.get('accept').click();
  assert.deepEqual(accepted,['survey']);
  assert.equal(c.get('notice').textContent,'任务已领取。');
  assert.ok(c.get('accept').hidden);
});

test('acceptance is locked by flight state and debounced, rejecting without fake rewards or state',async()=>{
  let reject;
  let calls=0;
  const c=setup({onAccept:()=>{
    calls++;
    return new Promise((_resolve,fail)=>{reject=fail;});
  }});
  c.board.update([sample],{acceptAvailable:false});
  c.board.open();
  c.get('pick').click();
  assert.ok(c.get('accept').disabled);
  c.get('accept').click();
  assert.equal(calls,0);
  c.board.update([sample],{acceptAvailable:true});
  const pending=c.get('accept').click();
  c.get('accept').click();
  assert.equal(calls,1);
  reject(new Error('登记失败，请重试。'));
  await pending;
  assert.equal(c.get('notice').textContent,'登记失败，请重试。');
  assert.ok(!c.get('accept').disabled);
});
