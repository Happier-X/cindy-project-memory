const test = require('node:test');
const assert = require('node:assert/strict'), fs = require('node:fs');
const vm = require('node:vm');
const source = require('node:fs').readFileSync('plugin/main.js','utf8');
const manifest = require('./plugin/ghost.json');

function session() {
  let handle, reply;
  vm.runInNewContext(source, {cindy:{
    onHostMessage(fn){handle = fn},
    send(msg){reply = structuredClone(msg)}
  }});
  return async args => {
    reply = null;
    await handle({type:'tool-call',tool:manifest.tools[0].name,callId:'test',args});
    assert.equal(reply.callId,'test');
    assert.equal(reply.ok,true);
    return reply.result;
  };
}
const base = {name:'release-owner',title:'发布窗口',description:'谁确认窗口',
  body:'运营组确认',confirmed:false,existing:[]};
const note = {scope:'project',filename:'project_release-owner.md',body:base.body};
const check = patch => session()({...base,...patch});
test('new sessions with two independent mock native project stores',async()=>{
  const a = new Map(), b = new Map();
  async function turn(store,body,confirmed=false) {
    const p = await check({...base,body,confirmed,existing:[...store.values()]});
    if (p.tool) {
      assert.equal(p.tool,'memory_write');
      assert.equal(p.args.scope,'project');
      assert.ok(!('project' in p.args));
      const key = p.args.type+'_'+p.args.name+'.md';
      assert.equal(p.args.mode,store.has(key)?'update':'create');
      store.set(key,{scope:p.args.scope,filename:key,body:p.args.body});
    }
    return p.action;
  }
  assert.equal(await turn(a,base.body),'create');
  assert.equal(await turn(a,base.body),'skip');
  assert.equal(await turn(b,'乙方确认'),'create');
  assert.equal(await turn(a,'甲方确认'),'review');
  assert.equal(await turn(a,'甲方确认',true),'update');
  assert.equal(a.size,1);
  assert.equal(a.get(note.filename).body,'甲方确认');
  assert.equal(b.get(note.filename).body,'乙方确认');
});
test('same body with different slug and line endings',async()=>{
  assert.equal((await check({name:'window',body:'A\nB',existing:[{...note,body:' A\r\nB '}]})).action,'skip');
});
test('ambiguous matches never overwrite',async()=>{
  for (const existing of [[note],[note,{...note,filename:'project_window.md'}]]) {
    const p = await check({name:'other',body:'新约定',confirmed:true,existing});
    assert.equal(p.action,'review');
    assert.ok(!p.args);
  }
});
test('invalid input, scope overrides and secret patterns fail closed',async()=>{
  for (const patch of [{scope:'user'},{project:'B'},{name:'../other'},{body:'token=TEST'},
    {description:'a\nb'},{body:' '},{existing:[{...note,scope:'user'}]},
    {existing:[{...note,project:'B'}]},{existing:[note,note]},{confirmed:'false'}]) {
    const p = await check(patch);
    assert.equal(p.action,'reject');
    assert.ok(!p.args);
  }
});
test('task-scoped native workflow and limited subscription',()=>{
  assert.deepEqual(manifest.subscribe,{topics:["message","turn"],hooks:["will-compose-context"]});
  const [rule] = manifest.systemPrompt;
  assert.equal(rule.scope,'selected-task');
  for (const name of ['memory_search','memory_read','plan_memory','memory_write'])
    assert.ok(rule.text.includes(name));
  assert.equal(manifest.fs,true);
  assert.equal(manifest.node.protocol,'json-rpc-stdio');
  assert.equal(manifest.node.lifecycle,'on-demand');
  assert.ok(fs.existsSync(require('path').join(__dirname,'plugin',manifest.node.entry)));
});

async function simulate(saved,response,query='上线') {
  let handle,result,calls=0;
  vm.runInNewContext(source,{fetch:async()=>({json:async()=>[{key:'siliconflow',saved}]}),cindy:{
    onHostMessage(fn){handle=fn},send(msg){result=msg.result},
    async fetch(req){
      calls++;
      assert.equal(req.url,'https://api.siliconflow.cn/v1/embeddings');
      assert.deepEqual(JSON.parse(req.body).input,[query,'发布窗口','测试人员']);
      return response;
    }
  }});
  await handle({type:'tool-call',tool:'rank_memory',callId:'id',args:{query,items:
    ['发布窗口','测试人员'].map((description,i)=>({description,scope:'project',filename:'project_x'+i+'.md'}))}});
  return {result,calls};
}
test('semantic candidate without lexical overlap, shuffled indices',async()=>{
  const data=[{index:2,embedding:[0,1]},{index:0,embedding:[1,0]},{index:1,embedding:[1,0]}];
  const {result,calls}=await simulate(true,{ok:true,status:200,body:JSON.stringify({data})});
  assert.equal(calls,1);
  assert.equal(result.mode,'hybrid');
  assert.equal(result.hits[0].filename,'project_x0.md');
  assert.equal(result.hits[0].lexical,0);
});
test('no network without opt-in or for suspected secret',async()=>{
  assert.equal((await simulate(false)).calls,0);
  assert.equal((await simulate(true,null,'token=example')).calls,0);
});
test('rate limit and invalid vector fallback',async()=>{
  for(const r of [{ok:true,status:429},{ok:true,status:200,body:JSON.stringify({data:[0,1,2].map(index=>({index,embedding:[0]}))})}]){
    const {result}=await simulate(true,r,'发布');
    assert.equal(result.mode,'local');
    assert.equal(result.hits[0].filename,'project_x0.md');
  }
});
test('vector cache survives reload and isolates projects and edits',async()=>{
  const files=new Map(),inputs=[];
  async function run(project,description){
    let handle,result;
    vm.runInNewContext(source,{crypto:require('node:crypto').webcrypto,TextEncoder,
      fetch:async()=>({json:async()=>[{key:'siliconflow',saved:true}]}),
      cindy:{onHostMessage(fn){handle=fn},send(m){result=m.result},
        fs:async({op,path,content})=>{
          assert.ok(path.split('/').every(piece=>piece.length<=64));
          if(op==='write')files.set(path,content);
          return {ok:files.has(path),content:files.get(path)};
        },
        fetch:async req=>{
          const {input}=JSON.parse(req.body);inputs.push(input);
          return {ok:true,status:200,body:JSON.stringify({data:input.map((_,index)=>({index,embedding:[1,2]}))})};
        }
      }});
    await handle({type:'tool-call',tool:'rank_memory',callId:'1',args:{
      session_context:{workdir:project,workdir_is_local:true},query:'上线',
      items:[{scope:'project',filename:'project_a.md',description},
        {scope:'project',filename:'project_b.md',description:'验收规范'}]}});
    return result;
  }
  assert.equal((await run('C:/A','发布要求')).cached,0);
  assert.equal((await run('C:/A','发布要求')).cached,2);
  assert.equal((await run('C:/A','发布约定')).cached,1);
  assert.equal((await run('C:/B','发布约定')).cached,0);
  assert.deepEqual(inputs.map(x=>x.length),[3,1,2,3]);
  assert.ok([...files.values()].every(s=>!s.includes('验收规范')&&!s.includes('上线')));
});
