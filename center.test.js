const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');

class Element {
  constructor(text='',value=''){this.textContent=text;this.value=value;this.options=[];this.children=[]}
  append(...items){this.children.push(...items)}
  replaceChildren(...items){this.children=items;this.options=[];this.value=''}
  add(item){if(!this.options.length)this.value=item.value;this.options.push(item)}
  setAttribute(){}
}
test('center filters across projects, safely renders text and scopes edits and export',async()=>{
  const els={},calls=[];
  for(const [,id] of fs.readFileSync('plugin/center.html','utf8').matchAll(/id="(\w+)"/g))els[id]=new Element();
  const notes=['C:/A','C:/B'].map((project,i)=>({
    id:'a',project,text:'发布 窗口 '+i,ready:true,kind:'workflow',status:'approved',importance:70+i
  }));
  const scope=vm.createContext({navigator:{language:'zh-CN'},crypto:require('node:crypto').webcrypto,
    document:{getElementById:id=>els[id],createElement:()=>new Element()},Option:Element,
    setInterval,clearInterval,setTimeout,clearTimeout,fetch:async()=>({ok:true}),
    BroadcastChannel:class{
      addEventListener(_,cb){this.listen=cb}
      removeEventListener(){}
      postMessage(msg){
        calls.push(msg);
        this.listen({data:{reply:msg.request,ok:true,state:{notes},bytes:100,clean:true,count:1}});
      }
    }});
  await vm.runInContext(fs.readFileSync('plugin/center.js','utf8'),scope);
  assert.equal(els.list.children.length,2);
  assert.equal(els.stats.children[0].children[0].textContent,2);
  els.sort.value='score';els.sort.onchange();
  assert.equal(els.list.children[0].children[1].value,'发布 窗口 1');
  els.query.value='c:/a 窗口';els.query.oninput();
  assert.equal(els.list.children.length,1);
  els.stats.children[1].onclick();
  assert.equal(els.list.children.length,0);
  els.project.value='C:/A';els.project.onchange();
  assert.equal(els.scope.value,'project');
  await els.json.onclick();
  assert.equal(calls.at(-1).project,'C:/A');
  assert.equal(calls.at(-1).format,'json');
  const card=els.list.children[0];
  card.children[1].value='修改后';
  await card.children[3].children[0].onclick();
  const save=calls.find(c=>c.kind==='save');
  assert.equal(save.project,'C:/A');
  assert.equal(save.text,'修改后');
  assert.equal(save.approve,false);
});
