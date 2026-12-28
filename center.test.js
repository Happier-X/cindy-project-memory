const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');

class Element {
  constructor(text='',value=''){
    this.textContent=text;this.value=value;this.options=[];this.children=[];this.dataset={};this.isConnected=true;
    this.classList={_s:new Set(),toggle(c){this._s.has(c)?this._s.delete(c):this._s.add(c)},add(c){this._s.add(c)},remove(c){this._s.delete(c)},contains(c){return this._s.has(c)}};
  }
  append(...items){this.children.push(...items);this.lastChild=items[items.length-1];}
  replaceChildren(...items){this.children=items;this.options=items.filter(x=>x.valueIsOpt);if(this.options.length)this.value=this.options[0].value;this.lastChild=items[items.length-1];}
  add(item){if(!this.options.length)this.value=item.value;this.options.push(item);}
  setAttribute(){}
  focus(){}
}
const Opt=class{constructor(t,v){this.text=t;this.value=v;this.valueIsOpt=true}};

test('center page provides simple list, search, add, edit and delete',async()=>{
  const els={},calls=[];
  for(const [,id] of fs.readFileSync('plugin/center.html','utf8').matchAll(/id="(\w+)"/g))els[id]=new Element();
  const notes=[
    {id:'1',project:'C:/A',text:'发布需要张工确认',ready:true,kind:'workflow',status:'approved',revision:0},
    {id:'2',project:'C:/B',text:'打包使用 release',ready:true,kind:'workflow',status:'approved',revision:0}
  ];
  const scope=vm.createContext({navigator:{language:'zh-CN'},crypto:require('node:crypto').webcrypto,
    document:{getElementById:id=>els[id],createElement:()=>new Element()},Option:Opt,
    setInterval,clearInterval,setTimeout,clearTimeout,fetch:async()=>({ok:true}),
    BroadcastChannel:class{
      addEventListener(_,cb){this.listen=cb}
      removeEventListener(){}
      postMessage(msg){
        calls.push(msg);
        if(msg.kind==='add')notes.push({id:'3',project:msg.project,text:msg.text,ready:true,revision:0});
        if(msg.kind==='save'){const n=notes.find(x=>x.id===msg.id);if(n)n.text=msg.text}
        if(msg.kind==='remove'){const i=notes.findIndex(x=>x.id===msg.id);if(i>=0)notes.splice(i,1)}
        this.listen({data:{reply:msg.request,ok:true,state:{notes},bytes:100,count:1}});
      }
    }});
  await vm.runInContext(fs.readFileSync('plugin/center.js','utf8'),scope);
  assert.equal(els.list.children.length,2);
  assert.ok(!els.stats);assert.ok(!els.insightStats);
  els.query.value='张工';els.query.oninput();
  assert.equal(els.list.children.length,1);
  els.query.value='';els.query.oninput();
  els.addBtn.onclick();els.addText.value='新增的一条规则';
  await els.addSave.onclick();
  assert.equal(notes.length,2);
  els.project.value='C:/A';els.project.onchange();
  els.addBtn.onclick();els.addText.value='新增的一条规则';
  await els.addSave.onclick();
  assert.equal(notes.length,3);
  const firstCard=els.list.children[0];
  const area=firstCard.children[1];
  area.value='改后的规则';area.oninput();
  const saveBtn=firstCard.children[2].children[2];
  assert.equal(saveBtn.disabled,false);
  await saveBtn.onclick();
  assert.ok(notes.some(n=>n.text==='改后的规则'));
  const delBtn=firstCard.children[2].children[1];
  await delBtn.onclick();
  assert.equal(notes.length,3);
  await delBtn.onclick();
  assert.equal(notes.length,2);
});
