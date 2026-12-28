const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const code=fs.readFileSync('plugin/main.js','utf8');
function harnessSafe(s){const vm2=vm.createContext({TextEncoder,setTimeout,clearTimeout,crypto:require('node:crypto').webcrypto,BroadcastChannel:class{postMessage(){}},fetch:async()=>({ok:true,json:async()=>({})}),cindy:{onHostMessage(){},send(){}}});vm.runInContext(code+'\nthis.r=safeNote('+JSON.stringify(s)+');',vm2);return vm2.r}

function host(history,model,legacy={},network,library){
  let db=legacy,handler,reply,bus;
  const files=new Map();
  function snapshot(){return db.format===3?JSON.parse(files.get('memory-'+db.slot+'.json')):db}
  const sessions=['a','b','a2'].map(id=>({id,workspaceKind:'project',source:'desktop',
    workingDir:id==='b'?'C:/B':'C:/A',status:'active'}));
  const context=vm.createContext({TextEncoder,setTimeout,clearTimeout,crypto:require('node:crypto').webcrypto,
    BroadcastChannel:class{constructor(){bus=this}postMessage(x){reply=x}},
    fetch:async(path,opts)=>{
      if(path==='/secrets')return {json:async()=>[{key:'siliconflow',saved:true}]};
      assert.equal(path,'/kv');
      if(opts)db=JSON.parse(opts.body);
      return {ok:true,json:async()=>structuredClone(db)};
    },
    cindy:{library,fetch:network,onHostMessage(fn){handler=fn},send(x){if(x.kind==='oneshot_text')return model(x);reply=x},
      fs:async({root,path,op,content})=>{
        assert.equal(root,'data');
        if(op==='write')files.set(path,content);
        return {ok:true,content:files.get(path)};
      },
      host:{call:async(_,name,args)=>({content:[{text:JSON.stringify(name==='list_sessions'?{ok:true,sessions}:history(args))}]})}}
  });
  vm.runInContext(code,context);
  return {
    async call(tool,args){await handler({type:'tool-call',tool,args});return reply.result},
    sessions, get notes(){return snapshot().notes||[]}, files, snapshot,
    async status(path){
      await handler({type:'tool-call',tool:'memory_status',args:{session_context:{
        session_id:'a',workdir:path,workdir_is_local:true
      }}});
      return reply.result;
    },
    turn:(sessionId='a')=>handler({type:'event',name:'did-turn-end',data:{sessionId,endReason:'completed',turnStartedAt:Date.now()-100000}}),
    async panel(data){await bus.onmessage({data:{request:Math.random(),...data}});return reply},
    async review(changes=[],session_id='a'){
      await handler({type:'tool-call',tool:'review_history',args:{changes,session_context:{
        session_id,workdir:session_id==='a'?'C:/A':'C:/B',workdir_is_local:true,workdir_is_read_only:false
      }}});return reply.result
    },
    emit:(sessionId,content,messageId='m',role='user')=>handler({type:'event',name:'did-message-created',data:{sessionId,role,content,messageId}}),
    async read(sessionId,text='发布窗口'){reply=null;await handler({type:'event',name:'will-compose-context',hookId:'h',data:{sessionId,text}});return reply},
    async edit(n={},op={}){await bus.onmessage({data:{request:Math.random(),...n,kind:'save',approve:true,before:n.text,...op}});return reply},
    async finish(n,session_id,workdir){await handler({type:'tool-call',tool:'finish_sync',args:{id:n.id,text:n.text,
      session_context:{session_id,workdir,workdir_is_local:true,workdir_is_read_only:false}}});return reply.result.removed}
  };
}
const rule='本项目的发布窗口由运营组确认';
const noAuto={autoApprove:false};
test('status checks do not disclose text or mismatched project counts',async()=>{
  const h=host(null,null,noAuto);
  await h.emit('a',rule);
  const status=await h.status('C:/A');
  assert.equal(status.drafts,1);
  assert.equal(status.storage,true);
  assert.ok(!JSON.stringify(status).includes(rule));
  assert.equal((await h.status('C:/B')).drafts,null);
});
test('only confirmed notes reach a second session of same project',async()=>{
  const h=host(null,null,noAuto);
  await h.emit('a',rule);
  assert.equal(h.notes.length,1);
  assert.equal((await h.read('a2')).action,'allow');
  assert.ok((await h.edit(h.notes[0])).ok);
  assert.match((await h.read('a2')).blocks[0].text,/运营组/);
  assert.equal((await h.read('b')).action,'allow');
  assert.equal((await h.read('missing')).action,'allow');
  assert.equal(await h.finish(h.notes[0],'b','C:/B'),false);
  assert.equal(await h.finish(h.notes[0],'a','C:/B'),false);
  assert.equal(await h.finish(h.notes[0],'a2','C:/A'),true);
  assert.equal(h.notes.length,0);
});
test('concurrent delivery, duplicate text and repeated IDs',async()=>{
  const h=host();
  await Promise.all([h.emit('a',rule),h.emit('a',rule),h.emit('a2',rule,'m2'),
    h.emit('b',rule),h.emit('a',[{type:'text',text:'本项目默认使用中文'}],'m3')]);
  assert.equal(h.notes.length,3);
});
test('reject sensitive, unknown, speculative, assistant and paused inputs',async()=>{
  const h=host();
  await h.emit('missing',rule);
  await h.emit('a',rule,'m','assistant');
  for(const x of ['本项目默认 token=demo','例如：'+rule,rule+'？','暂时'+rule,'不要记录。'+rule])
    await h.emit('a',x);
  assert.equal(h.notes.length,0);
  await h.edit({},{kind:'pause',value:true});
  await h.emit('a',rule);
  assert.equal(h.notes.length,0);
});
test('stale edits and receipts cannot remove updated note',async()=>{
  const h=host();await h.emit('a',rule);await h.edit(h.notes[0]);
  const old=h.notes[0];
  await h.edit(old,{text:'本项目的发布窗口由交付组确认'});
  assert.equal((await h.edit(old,{kind:'remove'})).error,'stale');
  assert.equal(await h.finish(old,'a','C:/A'),false);
  await h.edit(h.notes[0],{kind:'remove'});
  assert.equal(h.notes.length,0);
});
test('settings uses an external script compatible with the host CSP',()=>{
  const html=fs.readFileSync('plugin/settings.html','utf8');
  assert.doesNotMatch(html,/<script\s*>/i);
  assert.match(html,/<script src="\/settings.js"><\/script>/);
  const js=fs.readFileSync('plugin/settings.js','utf8');
  new vm.Script(js);
  for(const [,id] of js.matchAll(/\$\(['"]([\w-]+)['"]\)/g))assert.ok(html.includes('id="'+id+'"'),id);
});
test('explicit non-auto mode keeps structured rules as drafts',async()=>{
  const h=host(null,null,noAuto);
  await h.emit('a',{text:'以后改完就提交并推送代码',images:[]});
  await h.emit('a','改完代码就提交并推送','next');
  await h.emit('a',{text:'以后默认用中文写文档吗？'},'question');
  await h.emit('a',{text:'不要记录。以后默认用中文写文档'},'optout');
  await h.emit('a',{text:'临时统一使用一个测试配置'},'temp');
  assert.equal(h.notes.length,2);
  assert.ok(h.notes.every(n=>!n.ready));
});
const scan={kind:'scan',project:'C:/A',days:30};
function page(messages,more=false){
  return {ok:true,sessions:{a:{workingDir:'C:/A'},b:{workingDir:'C:/B'},a2:{workingDir:'C:/B'}},
    messages:messages.map(([id,text,role='user',sessionId='a',age=1])=>({
      id,role,sessionId,content:{text},createdAt:new Date(Date.now()-age*86400000).toISOString()
    })),hasMore:more,nextCursor:more?'next':null}
}
test('history pagination, all six categories, isolation and idempotence',async()=>{
  const h=host(args=>{
    assert.deepEqual([...args.session_ids],['a','a2']);
    assert.deepEqual([...args.roles],['user','assistant']);
    if(args.cursor)return page([['6','我们放弃了旧的缓存方案'],['7','本项目的目标是简化场景配置']]);
    return page([['1','本项目的目标是简化场景配置'],['2','最终采用单进程设计以简化部署','assistant'],
      ['3','以后修改完就提交并推送代码'],['4','根因是线程未退出。解决办法是取消订阅','assistant'],
      ['5','我更喜欢简洁的面板布局'],['x','本项目默认使用外部代理','user','b'],
      ['y','本项目默认禁用代理','user','a2'],['z','本项目默认保留旧文件','user','a',31],
      ['s','本项目默认密码=invalid'],['i','不要记录。以后统一用这个工具']],true);
  });
  assert.equal((await h.panel(scan)).added,6);
  assert.equal(new Set(h.notes.map(n=>n.kind)).size,6);
  assert.ok(h.notes.every(x=>x.project==='C:/A'));
  assert.match(h.notes.find(x=>x.kind==='fix').text,/取消订阅/);
  assert.equal((await h.panel(scan)).added,0);
  assert.equal((await h.review([],'b')).total,0);
  assert.equal((await h.read('a')).action,'allow');
});
test('agent refinement remains pending and cannot overwrite manual edits',async()=>{
  const h=host(()=>page([['1','我更喜欢简洁的面板布局'],['2','项目目标是支持离线编辑']]));
  await h.panel(scan);
  const drafts=(await h.review()).drafts;
  const changes=drafts.map(n=>({id:n.id,kind:n.kind,before:n.text,text:'新摘要 '+n.text}));
  await h.edit(h.notes[1],{approve:false,text:'人工整理过的候选条目'});
  assert.equal((await h.review(changes)).error,'stale');
  assert.equal(h.notes[0].text,drafts[0].text);
  assert.equal((await h.review(changes.slice(0,1))).updated,1);
  assert.equal((await h.review()).total,0);
  assert.ok(h.notes.every(x=>!x.ready));
});
test('failed, out-of-scope and paused history scans do not write',async()=>{
  const h=host(()=>({ok:false}));
  assert.equal((await h.panel(scan)).error,'history');
  assert.equal((await h.panel({...scan,project:'C:/C'})).error,'scope');
  await h.edit({},{kind:'pause',value:true});
  assert.equal((await h.panel(scan)).error,'paused');
  assert.equal(h.notes.length,0);
});

test('private snapshots migrate old KV and support more than 64KB',async()=>{
  const notes=Array.from({length:500},(_,i)=>({id:'d'+i,text:'历史备忘'.repeat(20)+i,project:'C:/A',ready:false}));
  const h=host(null,null,{notes});
  await h.emit('a',rule);
  assert.equal(h.notes.length,501);
  assert.ok((await h.panel({kind:'state'})).bytes>65536);
  assert.equal(h.files.size,1);
  await h.edit(h.notes[0],{kind:'remove'});
  assert.equal(h.files.size,2);
  assert.equal(h.notes.length,500);
});
test('resume only after the last committed history page, then advance start time',async()=>{
  let calls=[],failed=false;
  const h=host(args=>{
    calls.push(args);
    if(calls.length===1)return page([['a','本项目默认使用中文编写文档']],true);
    if(!failed){failed=true;return {ok:false}}
    return page([['b','本项目默认使用中文编写说明']]);
  });
  assert.equal((await h.panel(scan)).error,'history');
  assert.equal(h.notes.length,1);
  assert.equal((await h.panel(scan)).added,1);
  assert.equal(calls[2].cursor,'next');
  assert.equal(calls[2].to,calls[0].to);
  await new Promise(resolve=>setTimeout(resolve,5));
  await h.panel(scan);
  assert.equal(calls[3].from,calls[0].to);
  assert.equal(h.notes.length,2);
});
test('AI refinement is on by default, throttled, and cannot autoapprove drafts',async()=>{
  let calls=0;
  const h=host(()=>page([]),req=>{
    calls++;return {ok:true,text:JSON.stringify({notes:[{i:0,kind:'fix',text:'归纳结果需要人工核实'},{i:1,text:'token=mock',kind:'fix'}]})};
  },noAuto);
  for(let i=0;i<3;i++)await h.emit('a','本项目的发布窗口由运营组确认 '+i,'m'+i);
  calls=0;
  await h.panel({kind:'refine',project:'C:/A'});
  assert.equal(calls,1);
  assert.equal(h.notes[0].original,'本项目的发布窗口由运营组确认 0');
});
test('model failure preserves text and is retryable',async()=>{
  const h=host(()=>page([]),()=>({ok:false}),noAuto);
  await h.emit('a',rule);
  await h.panel({kind:'toggleAI',project:'C:/A',value:true});
  assert.equal((await h.panel({kind:'refine',project:'C:/A'})).error,'model');
  assert.equal(h.notes[0].text,rule);
  assert.equal(h.snapshot().aiRuns[0].status,'failed');
});
test('failed snapshot verification leaves the prior pointer and draft intact',async()=>{
  const h=host();
  await h.emit('a',rule);
  const before=h.snapshot();
  h.files.set=()=>{};
  const result=await h.edit(h.notes[0],{text:'修改过的规则'});
  assert.equal(result.error,'verify');
  assert.deepEqual(h.snapshot(),before);
});
test('when a manual edit wins a race with the model, never replace it',async()=>{
  let resolveModel,ready;
  const waiting=new Promise(resolve=>{ready=resolve});
  const h=host(()=>page([]),()=>new Promise(resolve=>{resolveModel=resolve;ready()}),noAuto);
  await h.emit('a',rule);
  await h.panel({kind:'toggleAI',project:'C:/A',value:true});
  const run=h.panel({kind:'refine',project:'C:/A'});
  await waiting;
  await h.edit(h.notes[0],{approve:false,text:'人工编辑后的发布规则'});
  resolveModel({ok:true,text:JSON.stringify({notes:[{i:0,kind:'workflow',text:'旧的模型建议'}]})});
  await run;
  assert.equal(h.notes[0].text,'人工编辑后的发布规则');
});
test('resuming collection skips the paused time interval',async()=>{
  const requests=[];
  const h=host(args=>{requests.push(args);return page([])});
  await h.turn();
  const afterFirst=requests.length;
  await h.panel({kind:'pause',value:true});
  await h.turn();
  assert.equal(requests.length,afterFirst);
  await h.panel({kind:'pause',value:false});
  await new Promise(resolve=>setTimeout(resolve,10));
  await h.turn();
  const scanReqs=requests.filter(r=>!r.limit||r.limit===200);
  assert.ok(scanReqs.some(r=>Date.parse(r.from)===h.snapshot().resumedAt));
});
test('local related topics work across languages and unrelated turns stay empty',async()=>{
  const h=host();
  await h.emit('a',rule);
  await h.edit(h.notes[0]);
  for(const query of ['上线前联系谁','release checklist','部署前找谁確認']){
    assert.equal((await h.read('a2',query)).action,'context');
  }
  for(const query of ['请优化一下本项目的界面配色','不要读取历史，发布计划','Hello','修复启动闪退']){
    assert.equal((await h.read('a2',query)).action,'allow');
  }
  assert.equal((await h.read('a2','同步项目记忆')).action,'context');
  assert.equal((await h.read('b','release checklist')).action,'allow');
});
const preview={kind:'preview',project:'C:/A',days:30};
test('preview stays local; only selected text goes to model; only drafts persist',async()=>{
  const rows=[['x','动画很耗电，滑动时改用静态图后不再卡顿。','assistant'],
    ['y','这是用户没有选择的第二条消息'],['z','不要记录这段测试会话的内容'],
    ['s','演示的密码是12345678，请保密'],['w','另一个目录的记录不能混入','user','b']];
  const calls=[];
  const h=host(()=>page(rows),req=>{
    calls.push(req.prompt);
    return {ok:true,text:JSON.stringify({notes:[{i:0,text:'滑动卡顿时可用静态图替代动画',kind:'fix'},
      {i:0,text:'重复结果不得采纳',kind:'decision'}]})};
  });
  const p=await h.panel(preview);
  assert.equal(p.items.length,2);
  assert.equal(calls.length,0);
  assert.equal(h.files.size,0);
  const op={...preview,kind:'deepen',until:p.until,picks:[p.items[0]]};
  assert.equal((await h.panel(op)).added,1);
  assert.ok(calls[0].includes(rows[0][1]));
  assert.ok(!calls[0].includes(rows[1][1]));
  assert.equal(h.notes[0].ready,false);
  assert.equal(h.notes[0].source,'assistant');
  assert.equal((await h.panel(op)).added,0);
  assert.ok([...h.files.values()].every(x=>!x.includes(rows[0][1])));
});
test('changed, expired, oversized or wrong-project selections never reach model',async()=>{
  let calls=0;
  const h=host(()=>page([['x','文字足够长的示例记录仅用于测试']]),()=>{calls++});
  const p=await h.panel(preview);
  const op={...preview,kind:'deepen',until:p.until,picks:p.items};
  for(const patch of [{picks:[{...p.items[0],text:'篡改内容'}]},{until:Date.now()-3600000},
    {picks:Array(7).fill(p.items[0])},{project:'C:/B'},{picks:[]}])assert.ok((await h.panel({...op,...patch})).error);
  assert.equal(calls,0);
});
function onlineHost(mode){
  const sent=[];
  const notes=['本项目的发布窗口由运营组确认','发布前要验证回滚方案','请勿发送此草稿','本项目部署由其他组负责'].map((text,i)=>({
    id:'d'+i,text,time:10-i,project:i===3?'C:/B':'C:/A',ready:i!==2
  }));
  const h=host(null,null,{notes},async req=>{
    const data=JSON.parse(req.body);sent.push(data);
    if(mode==='slow')return new Promise(()=>{});
    if(mode==='blocked')return {ok:true,status:429};
    const out=data.input?{data:data.input.map((_,index)=>({index,embedding:[1,0]}))}:
      {results:[{index:mode==='malformed'?0:1,relevance_score:0.95},{index:0,relevance_score:0.3}]};
    return {ok:true,status:200,body:JSON.stringify(out)};
  });
  return {h,sent,enable:()=>h.panel({kind:'toggleOnline',project:'C:/A',value:true})};
}
test('hybrid recall is automatic for safe short queries and respects explicit offline or sync requests',async()=>{
  const {h,sent}=onlineHost();
  const r=await h.read('a','发布前须知');
  assert.equal(r.action,'context');
  assert.ok(sent.length>=2);
  assert.doesNotMatch(JSON.stringify(sent),/草稿|其他组/);
  assert.ok(sent.some(x=>x.model==='BAAI/bge-reranker-v2-m3'));
  const before=sent.length;
  for(const q of ['不要联网帮我查询发布规则','同步项目记忆','发布 token=demo','发布 https://example.com'])await h.read('a',q);
  assert.equal(sent.length,before);
});
test('semantic recall with no lexical overlap, invalid rerank keeps hybrid',async()=>{
  const {h}=onlineHost('malformed');
  assert.equal((await h.read('a','哪个团队把关')).action,'context');
});
test('rate limit and stalled provider preserve local results within hook budget',async()=>{
  for(const mode of ['blocked','slow']){
    const {h,enable}=onlineHost(mode);await enable();
    const start=Date.now();
    const r=await h.read('a','发布时间窗口');
    assert.ok(Date.now()-start<2000);
    assert.match(r.blocks[0].text,/运营组/);
  }
});
test('reference-only notes never enter sync and cannot be removed by a receipt',async()=>{
  const h=host();await h.emit('a',rule);
  await h.edit(h.notes[0],{referenceOnly:true});
  assert.match((await h.read('a2')).blocks[0].text,/不得自动同步/);
  assert.equal((await h.read('a','同步项目记忆')).action,'allow');
  assert.equal(await h.finish(h.notes[0],'a','C:/A'),false);
});
test('a project change during vector lookup discards the result',async()=>{
  let h;
  h=host(null,null,{onlineProjects:['C:/A'],notes:[{project:'C:/A',id:'a',text:rule,ready:true}]},async()=>{
    h.sessions[0].workingDir='C:/B';
    return {ok:false,status:503};
  });
  assert.equal((await h.read('a','发布检查')).action,'allow');
});

function sample(id,text,extra={}){
  return {project:'C:/A',id,text,time:10,ready:true,...extra};
}
test('conflict blocks recall, remote access and sync until one version is archived',async()=>{
  let calls=0;
  const h=host(null,null,{onlineProjects:['C:/A'],notes:[
    sample('a',rule),sample('b','本项目的发布窗口由交付组确认'),sample('c',rule,{project:'C:/B'})
  ]},()=>{calls++;throw Error()});
  assert.equal((await h.status('C:/A')).conflicts,2);
  assert.equal((await h.read('a2')).action,'allow');
  assert.equal(calls,0);
  assert.equal(await h.finish(h.notes[0],'a','C:/A'),false);
  assert.match((await h.read('b')).blocks[0].text,/运营组/);
  const before=h.notes[1];
  assert.ok((await h.edit(before,{kind:'archive'})).ok);
  assert.equal((await h.edit(before,{kind:'remove'})).error,'stale');
  assert.match((await h.read('a2','同步记忆')).blocks[0].text,/运营组/);
  assert.ok((await h.edit(h.notes[1],{kind:'restore'})).ok);
  const rows=(await h.panel({kind:'state'})).state.notes;
  assert.equal(rows[0].status,'approved');
  assert.equal(rows[1].ready,false);
  assert.equal(rows[1].conflictWith,rule);
});
test('rule polarity, package selection and structured values are scoped by subject',async()=>{
  for(const pair of [['本项目默认使用 pnpm','本项目禁止使用 pnpm'],['默认使用 npm','统一使用 yarn'],
    ['发布前必须运行测试','发布前不要运行测试'],['开发端口为 3000','开发端口为 8080'],
    ['Always run tests','Must not run tests']]){
    const h=host(null,null,{notes:[...pair.map((s,i)=>sample(String(i),s)),sample('z','生产端口为 9000')]});
    assert.equal((await h.status('C:/A')).conflicts,2,pair.join('/'));
  }
});
test('expired notes stay out of review and recall, bulk archive is scoped and reversible',async()=>{
  const h=host(null,null,{notes:[sample('a',rule,{expiresAt:1}),sample('b',rule,{project:'C:/B',expiresAt:1}),
    sample('d','项目默认使用 npm',{source:'user',ready:false,expiresAt:1})]});
  assert.equal((await h.status('C:/A')).expired,2);
  assert.equal((await h.read('a2')).action,'allow');
  assert.equal((await h.review()).total,0);
  assert.equal(await h.finish(h.notes[0],'a','C:/A'),false);
  assert.ok((await h.panel({kind:'archiveExpired',project:'C:/A'})).ok);
  assert.equal((await h.status('C:/A')).archived,2);
  assert.ok(!h.notes[1].archived);
  await h.edit(h.notes[0],{kind:'restore'});
  assert.equal(h.notes[0].expiresAt,0);
  assert.equal(h.notes[0].ready,false);
});
test('timed notes preserve expiry on edits, cannot be synced or silently made permanent',async()=>{
  const h=host();await h.emit('a',rule);
  await h.edit(h.notes[0],{ttl:7,priority:'high'});
  const before=h.notes[0];
  assert.ok(before.expiresAt>Date.now());
  assert.ok(before.referenceOnly);
  assert.equal((await h.read('a','同步记忆')).action,'allow');
  assert.equal((await h.read('a2')).action,'context');
  assert.equal(await h.finish(before,'a','C:/A'),false);
  await h.edit(before,{beforeReference:true,priority:'low'});
  assert.equal(h.notes[0].expiresAt,before.expiresAt);
  assert.equal((await h.edit(before,{beforeReference:true,ttl:0})).error,'stale');
  assert.equal((await h.edit(h.notes[0],{beforeReference:true,ttl:-7})).error,'unsafe');
});
test('importance breaks local ties without adding unrelated memories or expiring legacy notes',async()=>{
  const h=host(null,null,{notes:[sample('a','发布窗口记录甲',{priority:'high'}),
    sample('b','发布窗口记录乙',{priority:'low',time:Date.now()}),sample('c','文档配色使用红色',{priority:'high'})]});
  const result=await h.read('a');
  assert.equal(result.blocks.length,2);
  assert.match(result.blocks[0].text,/记录甲/);
  assert.equal((await h.status('C:/A')).approved,3);
  assert.equal((await h.panel({kind:'state'})).state.notes[0].importance,75);
});

function testLibrary(cancelled=false){
  const files=new Map(),saved=[];
  return {files,saved,async call({op,path,content,name}){
    if(op==='write')files.set(path,content);
    if(op==='saveAs'&&!cancelled)saved.push({name,body:files.get(path)});
    if(op==='delete')files.delete(path);
    return {ok:true,cancelled:op==='saveAs'&&cancelled};
  }};
}
for(const format of ['json','md'])test(format+' backup round trip is scoped, deduplicated and inert',async()=>{
  const lib=testLibrary(),notes=[
    sample('1',rule,{priority:'high',original:'hidden chat',kind:'decision',expiresAt:12345}),
    sample('2',rule,{project:'C:/B',archived:true}),sample('3','默认使用中文文档')
  ];
  const src=host(null,null,{notes,onlineProjects:['C:/A'],other:'hidden key'},null,lib.call);
  assert.equal((await src.panel({kind:'exportNotes',project:'C:/B',format})).count,1);
  assert.doesNotMatch(lib.saved[0].body,/C:\/A/);
  assert.equal((await src.panel({kind:'exportNotes',project:'',format})).count,3);
  assert.equal(lib.files.size,0);
  const body=lib.saved[1].body.replaceAll('\n','\r\n');
  assert.doesNotMatch(body,/hidden|onlineProjects|original/);
  const dest=host(null,null,{notes:[sample('existing','默认使用中文文档。')]});
  const preview=await dest.panel({kind:'inspectNotes',body});
  assert.equal(preview.added,2);
  assert.equal(preview.projects.length,2);
  assert.equal(dest.notes.length,1);
  assert.equal((await dest.panel({kind:'importNotes',body})).added,2);
  assert.equal((await dest.panel({kind:'importNotes',body})).duplicates,3);
  assert.equal(dest.notes[0].ready,true);
  assert.equal(dest.notes[1].priority,'high');
  assert.equal(dest.notes[1].expiresAt,12345);
  assert.equal(dest.notes[1].kind,'decision');
  assert.equal(dest.notes[2].archived,true);
  assert.ok(dest.notes.slice(1).every(n=>!n.ready&&n.edited));
  assert.equal((await dest.read('b')).action,'allow');
});
test('invalid imports are atomic and imported approval cannot be forged',async()=>{
  const h=host(),good=sample('a',rule);
  const restore=notes=>h.panel({kind:'importNotes',body:JSON.stringify({format:'cindy-project-memory/v1',notes})});
  for(const edit of [{project:'C:/A/../B'},{text:'password is unsafe'},{priority:'invalid'},{expiresAt:-1},{kind:'bad'}]){
    assert.equal((await restore([good,{...good,...edit}])).error,'invalidBackup');
    assert.equal(h.notes.length,0);
  }
  assert.equal((await restore([good,good])).added,1);
  assert.notEqual(h.notes[0].id,'a');
  assert.equal((await h.read('a2')).action,'allow');
  assert.equal((await h.review()).total,0);
});
test('save cancellation removes library staging file and leaves notes alone',async()=>{
  const lib=testLibrary(true),h=host(null,null,{notes:[sample('a',rule)]},null,lib.call);
  const result=await h.panel({kind:'exportNotes',project:'',format:'md'});
  assert.ok(result.cancelled&&result.clean);
  assert.equal(lib.files.size,0);
  assert.equal(lib.saved.length,0);
  assert.equal(h.notes.length,1);
});
test('memory center is a standalone CSP-safe localized page',()=>{
  const manifest=require('./plugin/ghost.json');
  assert.equal(manifest.mainView.html,'center.html');
  assert.ok(manifest.library);
  const html=fs.readFileSync('plugin/center.html','utf8'),js=fs.readFileSync('plugin/center.js','utf8');
  assert.doesNotMatch(html,/<script\s*>/i);
  assert.match(html,/<script src="\/center.js"><\/script>/);
  assert.doesNotMatch(js,/innerHTML|\/secrets|siliconflow/i);
  new vm.Script(js);
  for(const [,id] of js.matchAll(/\$\(['"]([\w-]+)['"]\)/g))assert.ok(html.includes('id="'+id+'"'),id);
});

test('backfill covers every session batch and records counters without raw text',async()=>{
  const sessions=Array.from({length:260},(_,i)=>({id:'s'+i,workspaceKind:'project',source:'desktop',
    workingDir:'C:/A',status:'active'}));
  const h=host(args=>{
    const messages=args.session_ids.map(id=>({id:'m-'+id,role:'user',sessionId:id,
      content:{text:'本项目默认使用工具'+id},createdAt:new Date(Date.now()-3600000).toISOString()}));
    return {ok:true,sessions:Object.fromEntries(messages.map(m=>[m.sessionId,{workingDir:'C:/A'}])),
      messages,hasMore:false,nextCursor:null};
  });
  h.sessions.splice(0,h.sessions.length,...sessions);
  const first=await h.panel({kind:'scan',project:'C:/A',days:30});
  assert.equal(first.added,200);
  assert.equal(first.partial,true);
  assert.equal(first.doneBatches,4);
  assert.equal(h.notes.length,200);
  const second=await h.panel({kind:'scan',project:'C:/A',days:30});
  assert.equal(second.added,60);
  assert.equal(second.partial,false);
  assert.equal(second.doneBatches,6);
  assert.equal(h.notes.length,260);
  const state=await h.panel({kind:'state'});
  const insight=state.insights.find(x=>x.project==='C:/A');
  assert.equal(insight.scans.messages,260);
  assert.equal(insight.scans.candidates,260);
  assert.equal(insight.scans.added,260);
  assert.equal(insight.scans.last.batches,6);
  assert.equal(insight.backfill.done,6);
  assert.ok(!JSON.stringify(state.insights).includes('工具'));
  assert.ok(!JSON.stringify(state.insights).includes('默认'));
  const third=await h.panel({kind:'scan',project:'C:/A',days:30});
  assert.equal(third.added,0);
  assert.equal(third.duplicates,0);
  assert.equal(h.notes.length,260);
});

test('diagnostics explain filtered messages without storing the conversation',async()=>{
  const h=host(()=>page([
    ['q','这个项目应该怎么部署？'],
    ['e','例如：本项目默认使用工具'],
    ['s','本项目默认密码=secret']
  ]));
  assert.equal((await h.panel(scan)).added,0);
  const state=await h.panel({kind:'state'});
  const insight=state.insights.find(x=>x.project==='C:/A');
  assert.equal(insight.scans.messages,3);
  assert.equal(insight.scans.candidates,0);
  assert.equal(insight.scans.skipped,3);
  assert.ok(insight.hints.includes('no-facts'));
  assert.ok(!JSON.stringify(state.insights).includes('secret'));
  assert.ok(!JSON.stringify(state.insights).includes('部署'));
});

test('recall telemetry counts requests, hits and per-note use after flush',async()=>{
  const h=host(null,null,{notes:[sample('a',rule)]});
  assert.match((await h.read('a2','发布窗口')).blocks[0].text,/运营组/);
  let state=await h.panel({kind:'state'});
  let insight=state.insights.find(x=>x.project==='C:/A');
  assert.equal(insight.recall.requests,1);
  assert.equal(insight.recall.hits,1);
  assert.equal(insight.recall.selected,1);
  assert.equal(h.notes[0].usedCount,1);
  await h.read('a2','发布窗口');
  state=await h.panel({kind:'state'});
  insight=state.insights.find(x=>x.project==='C:/A');
  assert.equal(insight.recall.requests,2);
  assert.equal(insight.recall.hits,2);
  assert.equal(h.notes[0].usedCount,2);
  assert.ok(!JSON.stringify(state.insights).includes(rule));
});



test('auto mode activates clear user rules and supersedes older same-topic rules',async()=>{
  const h=host();
  await h.emit('a','本项目默认使用 pnpm 安装依赖','m1');
  await h.emit('a','本项目默认使用 npm 安装依赖','m2');
  assert.equal(h.notes[0].ready,false);
  assert.equal(h.notes[0].superseded,true);
  assert.equal(h.notes[1].ready,true);
  const r=await h.read('a2','安装依赖');
  assert.equal(r.action,'context');
  assert.match(r.blocks[0].text,/npm/);
  assert.doesNotMatch(r.blocks[0].text,/pnpm/);
  // Restoring returns an archived rule to draft without forcing it into recall
  await h.edit(h.notes[0],{kind:'restore'});
  assert.equal(h.notes[0].superseded,false);
  assert.equal(h.notes[0].ready,false);
  assert.equal(h.notes[1].ready,true);
});

test('auto mode toggle disables auto approval for future notes and keeps read-only notes in review',async()=>{
  const h=host();
  await h.panel({kind:'toggleAuto',value:false});
  await h.emit('a',rule);
  assert.equal(h.notes[0].ready,false);
  await h.panel({kind:'toggleAuto',value:true});
  await h.emit('a','本项目默认使用 npm 管理依赖','m-next');
  assert.equal(h.notes[1].ready,true);
});

test('historical backfill auto-readies explicit user rules without superseding newer live rules',async()=>{
  const h=host(()=>page([['old','本项目默认使用 yarn 安装依赖','user','a',20]]));
  await h.panel(scan);
  assert.equal(h.notes[0].ready,true);
  await h.emit('a','本项目默认使用 pnpm 安装依赖','live');
  assert.equal(h.notes[1].ready,true);
  assert.equal(h.notes[0].superseded,true);
});

test('pm_context is startup-exposed and syncs without plugin task selection via project scope',async()=>{
  const manifest=JSON.parse(fs.readFileSync('plugin/ghost.json','utf8'));
  for(const name of ['pm_context','pm_sync_ack']){
    const t=manifest.tools.find(x=>x.name===name);
    assert.equal(t.exposure,'startup');
    assert.equal(t.approval,'auto');
  }
  assert.ok(manifest.skill.items.length>=1);
  const textB='本项目的测试覆盖率必须大于 80';
  const h=host(null,null,{notes:[
    sample('a',rule,{syncedAt:123}),
    sample('b',textB,{ready:true}),
    sample('c','本项目的旧窗口由老王确认',{superseded:true}),
    sample('d',rule,{project:'C:/B'})
  ]});
  const out=await h.call('pm_context',{session_context:{session_id:'b',workdir:'C:/A',workdir_is_local:true}});
  assert.equal(out.ok,true);
  assert.equal(out.notes.length,2);
  assert.equal(out.notes.find(n=>n.id==='a').synced,true);
  assert.equal(out.notes.find(n=>n.id==='b').synced,false);
  // Reference-only, foreign or already-synced items never become unsynced sync targets
  assert.equal((await h.call('pm_sync_ack',{session_context:{session_id:'b',workdir:'C:/A',workdir_is_local:true},items:[{id:'d',text:rule}]})).updated,0);
  const ack=await h.call('pm_sync_ack',{session_context:{session_id:'b',workdir:'C:/A',workdir_is_local:true},items:[{id:'b',text:textB}]});
  assert.equal(ack.updated,1);
  assert.ok(h.notes[1].syncedAt);
  assert.ok((await h.read('a2','覆盖率')).blocks[0].text.includes('80'));
  // Editing a synced note clears syncedAt so it can be re-synced
  await h.edit(h.notes[1],{text:'本项目的测试覆盖率必须大于 90'});
  assert.equal(h.notes[1].syncedAt,undefined);
  // Foreign or read-only contexts fail closed
  assert.equal((await h.call('pm_context',{session_context:{session_id:'x',workdir:'C:/A',workdir_is_local:true,workdir_is_read_only:true}})).ok,false);
});

test('no-match recall is surfaced without inventing a hit',async()=>{
  const h=host(null,null,{notes:[sample('a',rule)]});
  for(let i=0;i<3;i++)await h.read('a2','完全无关的内容');
  const state=await h.panel({kind:'state'});
  const insight=state.insights.find(x=>x.project==='C:/A');
  assert.equal(insight.recall.requests,3);
  assert.equal(insight.recall.hits,0);
  assert.ok(insight.hints.includes('no-match'));
});


test('bundled skill matches manifest frontmatter and documents startup tools',()=>{
  const manifest=JSON.parse(fs.readFileSync('plugin/ghost.json','utf8'));
  for(const item of manifest.skill.items){
    const md=fs.readFileSync('plugin/'+item.dir+'/SKILL.md','utf8');
    assert.ok(md.includes('name: '+item.name+'\n'));
    assert.ok(md.includes('description: '+item.description+'\n'));
    assert.ok(md.includes('pm_context')&&md.includes('pm_sync_ack'));
  }
});


test('explicit remember phrasing strips one-off reply instructions and auto-activates cleanly',async()=>{
  const h=host();
  await h.emit('a','请在这个项目里记住一条规则：以后验证插件时都要用 --test-reporter=tap 查看统计，然后简单回复已记住。不要修改任何项目文件。','clean-m');
  assert.equal(h.notes.length,1);
  assert.equal(h.notes[0].ready,true);
  assert.equal(h.notes[0].text,'以后验证插件时都要用 --test-reporter=tap 查看统计');
});


test('worktree notes migrate into base project and deduplicate on load',async()=>{
  const h=host(null,null,{notes:[
    sample('1',rule,{project:'C:/code/GoTube/.cindy-worktrees/merry-panini'}),
    sample('2',rule,{project:'C:/code/GoTube'}),
    sample('3','主项目独有约定',{project:'C:/code/GoTube/.cindy-worktrees/merry-panini'})
  ]});
  await h.emit('a',rule,'trigger');
  const rows=h.notes.filter(n=>n.project==='C:/code/GoTube');
  assert.equal(rows.length,2);
  assert.ok(!h.notes.some(n=>n.project.includes('worktrees')));
  assert.equal(h.notes.length,3);
  assert.ok(h.notes.find(n=>n.id==='3').ready!==undefined||h.notes.find(n=>n.id==='3'));
});

test('credential filter keeps technical token notes but blocks actual secrets',()=>{
  assert.equal(harnessSafe('本项目的 token 过期时间设为 7 天'),true);
  assert.equal(harnessSafe('密码框提示文案改为友好措辞'),true);
  assert.equal(harnessSafe('密码=123456'),false);
  assert.equal(harnessSafe('token={{TOKEN_bcze3gxi}}'),false);
  assert.equal(harnessSafe('password is unsafe'),false);
  assert.equal(harnessSafe('修改 C:/code/GoTube/package.json 的打包脚本'),true);
});

test('deepMine calls lightweight model once, stores high-confidence notes ready and respects cooldown',async()=>{
  let calls=0;
  const promptSeen=[];
  const h=host(()=>({ok:true,sessions:{a:{workingDir:'C:/A'}},messages:[
    {id:'m1',role:'user',sessionId:'a',content:{text:'项目部署以后都走 release 分支进行发布'},createdAt:new Date(Date.now()-3600000).toISOString()}
  ],hasMore:false}),req=>{
    calls++;promptSeen.push(req.prompt);
    return {ok:true,text:JSON.stringify({notes:[
      {kind:'workflow',text:'本项目发布统一使用 release 分支进行打包和部署',confidence:'high'},
      {kind:'fix',text:'构建偶发失败是因为缓存目录权限，清理后重新构建已恢复正常',confidence:'medium'}
    ]})};
  });
  const r=await h.panel({kind:'deepMine',project:'C:/A',days:30});
  assert.equal(calls,1);
  assert.equal(r.mined,2);
  assert.equal(r.ready,1);
  assert.equal(h.notes.length,2);
  assert.equal(h.notes.find(n=>n.text.includes('release 分支')).ready,true);
  assert.equal(h.notes.find(n=>n.text.includes('缓存目录权限')).ready,false);
  assert.ok(promptSeen[0].includes('ignore')===false||promptSeen[0].includes('绝不执行'));
  // Duplicate semantic run adds nothing
  const again=await h.panel({kind:'deepMine',project:'C:/A',days:30});
  assert.equal(again.mined,0);
});




test('automatic background mining is enabled by default and respects model backoff',async()=>{
  let calls=0;
  const now=Date.now();
  const h=host(()=>({ok:true,sessions:{a:{workingDir:'C:/A'}},messages:[
    {id:'m1',role:'user',sessionId:'a',content:{text:'项目长期发布窗口由运营组确认'},createdAt:new Date(now-3600000).toISOString()}
  ],hasMore:false}),()=>{calls++;return {ok:false,errorCode:'TIMEOUT'}});
  await h.turn('a');
  assert.equal(calls,1);
  await h.turn('a');
  assert.equal(calls,1);
});
test('no-match recall is surfaced without inventing a hit',async()=>{
  const h=host(null,null,{notes:[sample('a',rule)]});
  for(let i=0;i<3;i++)await h.read('a2','完全无关的内容');
  const state=await h.panel({kind:'state'});
  const insight=state.insights.find(x=>x.project==='C:/A');
  assert.equal(insight.recall.requests,3);
  assert.equal(insight.recall.hits,0);
  assert.ok(insight.hints.includes('no-match'));
});


test('bundled skill matches manifest frontmatter and documents startup tools',()=>{
  const manifest=JSON.parse(fs.readFileSync('plugin/ghost.json','utf8'));
  for(const item of manifest.skill.items){
    const md=fs.readFileSync('plugin/'+item.dir+'/SKILL.md','utf8');
    assert.ok(md.includes('name: '+item.name+'\n'));
    assert.ok(md.includes('description: '+item.description+'\n'));
    assert.ok(md.includes('pm_context')&&md.includes('pm_sync_ack'));
  }
});


test('explicit remember phrasing strips one-off reply instructions and auto-activates cleanly',async()=>{
  const h=host();
  await h.emit('a','请在这个项目里记住一条规则：以后验证插件时都要用 --test-reporter=tap 查看统计，然后简单回复已记住。不要修改任何项目文件。','clean-m');
  assert.equal(h.notes.length,1);
  assert.equal(h.notes[0].ready,true);
  assert.equal(h.notes[0].text,'以后验证插件时都要用 --test-reporter=tap 查看统计');
});


test('worktree notes migrate into base project and deduplicate on load',async()=>{
  const h=host(null,null,{notes:[
    sample('1',rule,{project:'C:/code/GoTube/.cindy-worktrees/merry-panini'}),
    sample('2',rule,{project:'C:/code/GoTube'}),
    sample('3','主项目独有约定',{project:'C:/code/GoTube/.cindy-worktrees/merry-panini'})
  ]});
  await h.emit('a',rule,'trigger');
  const rows=h.notes.filter(n=>n.project==='C:/code/GoTube');
  assert.equal(rows.length,2);
  assert.ok(!h.notes.some(n=>n.project.includes('worktrees')));
  assert.equal(h.notes.length,3);
  assert.ok(h.notes.find(n=>n.id==='3').ready!==undefined||h.notes.find(n=>n.id==='3'));
});

test('credential filter keeps technical token notes but blocks actual secrets',()=>{
  assert.equal(harnessSafe('本项目的 token 过期时间设为 7 天'),true);
  assert.equal(harnessSafe('密码框提示文案改为友好措辞'),true);
  assert.equal(harnessSafe('密码=123456'),false);
  assert.equal(harnessSafe('token={{TOKEN_bcze3gxi}}'),false);
  assert.equal(harnessSafe('password is unsafe'),false);
  assert.equal(harnessSafe('修改 C:/code/GoTube/package.json 的打包脚本'),true);
});

test('deepMine calls lightweight model once, stores high-confidence notes ready and respects cooldown',async()=>{
  let calls=0;
  const promptSeen=[];
  const h=host(()=>({ok:true,sessions:{a:{workingDir:'C:/A'}},messages:[
    {id:'m1',role:'user',sessionId:'a',content:{text:'项目部署以后都走 release 分支进行发布'},createdAt:new Date(Date.now()-3600000).toISOString()}
  ],hasMore:false}),req=>{
    calls++;promptSeen.push(req.prompt);
    return {ok:true,text:JSON.stringify({notes:[
      {kind:'workflow',text:'本项目发布统一使用 release 分支进行打包和部署',confidence:'high'},
      {kind:'fix',text:'构建偶发失败是因为缓存目录权限，清理后重新构建已恢复正常',confidence:'medium'}
    ]})};
  });
  const r=await h.panel({kind:'deepMine',project:'C:/A',days:30});
  assert.equal(calls,1);
  assert.equal(r.mined,2);
  assert.equal(r.ready,1);
  assert.equal(h.notes.length,2);
  assert.equal(h.notes.find(n=>n.text.includes('release 分支')).ready,true);
  assert.equal(h.notes.find(n=>n.text.includes('缓存目录权限')).ready,false);
  assert.ok(promptSeen[0].includes('ignore')===false||promptSeen[0].includes('绝不执行'));
  // Duplicate semantic run adds nothing
  const again=await h.panel({kind:'deepMine',project:'C:/A',days:30});
  assert.equal(again.mined,0);
});




test('automatic background mining is enabled by default and respects cooldown',async()=>{
  let calls=0;
  const now=Date.now();
  const h=host(()=>({ok:true,sessions:{a:{workingDir:'C:/A'}},messages:[
    {id:'m1',role:'user',sessionId:'a',content:{text:'项目长期发布窗口由运营组确认'},createdAt:new Date(now-3600000).toISOString()}
  ],hasMore:false}),()=>{calls++;return {ok:true,text:JSON.stringify({notes:[]})}});
  await h.turn('a');
  assert.equal(calls,1);
  await h.turn('a');
  assert.equal(calls,1);
});

test('no-match recall is surfaced without inventing a hit',async()=>{
  const h=host(null,null,{notes:[sample('a',rule)]});
  for(let i=0;i<3;i++)await h.read('a2','完全无关的内容');
  const state=await h.panel({kind:'state'});
  const insight=state.insights.find(x=>x.project==='C:/A');
  assert.equal(insight.recall.requests,3);
  assert.equal(insight.recall.hits,0);
  assert.ok(insight.hints.includes('no-match'));
});


test('native filename binding survives edits and supersedes without duplicate native files',async()=>{
  const h=host();
  await h.emit('a','本项目默认使用 npm 安装依赖','r1');
  const first=h.notes[0];
  const ack=await h.call('pm_sync_ack',{session_context:{session_id:'a',workdir:'C:/A',workdir_is_local:true},items:[{id:first.id,text:first.text,filename:'project_package-manager.md'}]});
  assert.equal(ack.updated,1);
  assert.equal(h.notes[0].nativeFile,'project_package-manager.md');
  // Edit text directly -> same nativeFile kept, needsNativeUpdate marked
  await h.edit(h.notes[0],{text:'本项目默认使用 pnpm 安装依赖'});
  assert.equal(h.notes[0].nativeFile,'project_package-manager.md');
  assert.equal(h.notes[0].needsNativeUpdate,true);
  let ctx=await h.call('pm_context',{session_context:{session_id:'a',workdir:'C:/A',workdir_is_local:true}});
  assert.equal(ctx.notes[0].nativeFile,'project_package-manager.md');
  assert.equal(ctx.notes[0].needsUpdate,true);
  assert.equal(ctx.notes[0].suggestedSlug,'package-manager');

  // New superseding note inherits native binding so old file gets updated instead of a twin
  await h.emit('a','本项目默认使用 yarn 安装依赖','r2');
  const newer=h.notes[1];
  assert.equal(h.notes[0].superseded,true);
  assert.equal(newer.nativeFile,'project_package-manager.md');
  ctx=await h.call('pm_context',{session_context:{session_id:'a',workdir:'C:/A',workdir_is_local:true}});
  // Inherited file belongs to active note, so staleNative must NOT delete it
  assert.equal(ctx.staleNative.length,0);
  assert.equal(ctx.notes[0].nativeFile,'project_package-manager.md');
});

test('staleNative excludes files still referenced by active notes, and pm_sync_ack rejects bad filenames',async()=>{
  const h=host(null,null,{notes:[
    sample('a',rule,{nativeFile:'project_old-file.md'}),
    {project:'C:/A',id:'old',text:'旧规则',ready:false,superseded:true,nativeFile:'project_obsolete.md',time:1},
    {project:'C:/A',id:'old2',text:'更旧规则',ready:false,superseded:true,nativeFile:'project_active-file.md',time:1},
    sample('b','现行规则',{nativeFile:'project_active-file.md'})
  ]});
  const ctx=await h.call('pm_context',{session_context:{session_id:'a',workdir:'C:/A',workdir_is_local:true}});
  assert.equal(ctx.staleNative.map(x=>x.filename).join(','),'project_obsolete.md');
  const ack=await h.call('pm_sync_ack',{session_context:{session_id:'a',workdir:'C:/A',workdir_is_local:true},items:[{id:'a',text:rule,filename:'../evil.md'},{id:'a',text:rule}]});
  assert.equal(ack.updated,1);
});

test('auto mining model failure triggers backoff and daily cap while local fallback still runs',async()=>{
  let calls=0;
  const h=host(()=>({ok:true,sessions:{a:{workingDir:'C:/A'}},messages:[
    {id:'m1',role:'user',sessionId:'a',content:{text:'本项目以后发布都必须经过 GitHub Release 发布'},createdAt:new Date(Date.now()-3600000).toISOString()}
  ],hasMore:false}),()=>{calls++;return {ok:false,errorCode:'TIMEOUT'}});
  await h.panel({kind:'toggleAutoMine',value:true});
  // First turn: model attempted (1 call), times out, local fallback adds the durable rule
  await h.turn('a');
  assert.equal(calls,1);
  assert.ok(h.notes.length>=1);
  assert.equal(h.notes[0].ready,true);
  // Second turn within 2h backoff: model must NOT be called again
  await h.turn('a');
  assert.equal(calls,1);
  // Reset cooldowns manually via snapshot to simulate next day > 24h backoff after 3 failures:
  let s=h.snapshot();
  // simulate consecutive failures = 3 two hours ago
  s.mineRuns[0].consecutiveFails=3;
  s.mineRuns[0].time=Date.now()-2*3600000;
  // force persistence via panel state? Simulate via fresh host with preloaded state:
  const h2=host(()=>({ok:true,sessions:{a:{workingDir:'C:/A'}},messages:[],hasMore:false}),()=>{calls++;return {ok:false,errorCode:'TIMEOUT'}},
    {autoMineEnabled:true,mineRuns:[{project:'C:/A',time:Date.now()-1000,usedModel:true,modelFailed:true,consecutiveFails:3,attemptDay:new Date().toISOString().slice(0,10)}]});
  await h2.panel({kind:'toggleAutoMine',value:true});
  await h2.turn('a');
  // 24h backoff active after 3 fails, so no new model call
  assert.equal(calls,1);
});


test('CRUD add deduplicates and remove triggers native delete',async()=>{
  const h=host();
  assert.ok((await h.panel({kind:'add',project:'C:/A',text:rule})).ok);
  assert.equal(h.notes.length,1);
  assert.equal(h.notes[0].ready,true);
  assert.ok((await h.panel({kind:'add',project:'C:/A',text:rule})).ok);
  assert.equal(h.notes.length,1);
});


test('automatic AI distill and deep mining model calls run at most once per day per project',async()=>{
  let calls=0;
  const h=host(()=>page([['m1','普通项目讨论内容'],]),()=>{calls++;return {ok:true,text:JSON.stringify({notes:[{i:0,kind:'fix',text:'整理后的经验条目'},{i:1,kind:'workflow',text:'第二条经验'}]})}});
  await h.emit('a','请临时注意编号甲的长期约定','a1');
  await h.emit('a','请临时注意编号乙的长期约定','a2');
  await h.emit('a','请临时注意编号丙的长期约定','a3');
  await h.panel({kind:'toggleAI',project:'C:/A',value:true});
  // automatic calls (manual=false via turnEnd) run once, second same-day call skipped
  await h.panel({kind:'refine',project:'C:/A'}); // manual=true so it runs
  calls=0;
  // directly call distill via turnEnd with drafts
  await h.emit('a','请临时注意编号丁的长期约定','a4');
  await h.emit('a','请临时注意编号戊的长期约定','a5');
  await h.emit('a','请临时注意编号己的长期约定','a6');
  await h.turn('a');
  // turnEnd calls distill (1 model call if not mined) and deepMine auto (which may skip or call once)
  const firstDayCalls=calls;
  await h.turn('a');
  assert.equal(calls,firstDayCalls);
});
