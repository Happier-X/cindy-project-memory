const $=id=>document.getElementById(id);
const t=(zh,en)=>navigator.language.startsWith('zh')?zh:en;
$('info').textContent=t('保存即授权所有使用本插件的项目向硅基流动发送精简查询和最多 24 条记忆摘要。密钥由 Cindy 保管。清除后恢复本地匹配。','Saving enables sending a query and up to 24 summaries to SiliconFlow for all projects using this plugin. Cindy stores the key. Clear it for local search.');
$('save').textContent=t('保存并启用','Save & enable');
$('clear').textContent=t('清除并停用','Clear & disable');
async function run(method){
  $('save').disabled=$('clear').disabled=true;
  try{
    if(method){
      const value=$('key').value.trim();
      $('key').value='';
      if(method==='PUT'&&!value) throw Error();
      const r=await fetch('/secrets/siliconflow',{method,...(method==='PUT'?{body:JSON.stringify({value})}:{})});
      if(!r.ok) throw Error();
    }
    const keys=await (await fetch('/secrets')).json();
    $('status').textContent=keys.some(x=>x.key==='siliconflow'&&x.saved)?t('密钥已保存，语义检索已启用','Key saved, semantic search enabled'):t('仅本地匹配','Local only');
  }catch{$('status').textContent=t('请检查凭据状态后重试','Check credential status and retry')}
  finally{$('save').disabled=$('clear').disabled=false}
}
$('save').onclick=()=>run('PUT');
$('clear').onclick=()=>run('DELETE');
run();


const bus=new BroadcastChannel('project-memory-panel-v2');
$('testAI').textContent=t('测试轻量模型（使用样例，消耗额度）','Test AI with sample data (uses quota)');
$('testAI').onclick=async()=>{
  $('testAI').disabled=true;
  $('tested').textContent=t('测试中…','Testing…');
  const result=await send({kind:'testAI'});
  $('tested').textContent=result?.tested?t('样例归纳通过','Sample passed'):t('样例验证未通过','Test failed')+' '+(result?.code||'');
  if(result?.code==='NO_CANDIDATE')$('tested').textContent=t('没有可用的轻量模型，请在「模型与任务」检查模型或凭据。','No model available. Check the plugin model and credentials.');
  $('testAI').disabled=false;
};
let state={notes:[]};
$('title').textContent=t('项目备忘','Project inbox');
$('refresh').textContent=t('刷新','Refresh');
$('search').placeholder=t('搜索当前项目','Search this project');
$('vector').textContent=t('语义检索 · 硅基流动','Semantic search · SiliconFlow');
$('hint').textContent=t('自动收集本机项目约定并同步到 Cindy 原生记忆，所有任务自动召回，无需勾选本插件。可在左侧「记忆中心」查看和管理。','Automatically collects local project rules and syncs them to Cindy native memory for recall in every task. No plugin selection needed. Manage in Memory Center.');
function drawAutoApproveOnly(){
  $('autoApproveLabel').textContent=t('自动就绪用户明确规则和已验证修复（关闭后新条目进入待确认）','Auto-activate clear rules and verified fixes (off sends new notes to review)');
  $('autoApprove').checked=state.autoApprove!==false;
  $('autoMineLabel').textContent=t('自动深挖存量对话，提炼高价值历史经验（使用轻量模型，默认每 30 分钟最多一次）','Automatically mine older conversations into durable notes (lightweight model, at most once per 30 min)');
  $('autoMine').checked=state.autoMineEnabled!==false;
}
$('autoMine').onchange=async()=>{
  $('autoMine').disabled=true;
  if(!await send({kind:'toggleAutoMine',value:$('autoMine').checked}))$('autoMine').checked=state.autoMineEnabled!==false;
  $('autoMine').disabled=false;
};
$('autoApprove').onchange=async()=>{
  $('autoApprove').disabled=true;
  if(!await send({kind:'toggleAuto',value:$('autoApprove').checked}))drawAutoApproveOnly();
  $('autoApprove').disabled=false;
};
const labels={goal:t('项目目标','Goal'),decision:t('技术决策','Decision'),workflow:t('开发规范','Workflow'),fix:t('问题经验','Fix'),preference:t('偏好','Preference'),rejected:t('已否决方案','Rejected')};
$('archiveTitle').textContent=t('回溯历史会话','Review earlier conversations');
$('archiveHint').textContent=t('仅读取所选目录的问答，在本机生成草稿。不会直接写入原生记忆。需要归纳时，在同目录任务中说「整理本项目的历史草稿」。','Scan questions and answers locally in one folder. Only drafts are saved. Ask a task in this folder to refine the history drafts.');
$('scan').textContent=t('提取草稿','Extract drafts');
$('loadFolders').textContent=t('刷新目录','Reload folders');
for(const d of [7,30,90])$('days').add(new Option(t('近 '+d+' 天',d+' days'),d,false,d===30));
async function loadFolders(){
  $('scan').disabled=true;
  const data=await send({kind:'folders'});
  if(!data)return;
  $('folder').replaceChildren(new Option(t('请选择项目目录','Choose project folder'),''));
  for(const p of data.paths)$('folder').add(new Option(p,p));
  $('report').textContent=data.paths.length?'':t('没有可用的桌面项目','No desktop projects found');
}
$('archive').ontoggle=()=>{if($('archive').open&&!$('folder').options.length)loadFolders()};
$('loadFolders').onclick=loadFolders;
$('folder').onchange=()=>{$('scan').disabled=!$('folder').value;$('report').textContent=''};
$('scan').onclick=async()=>{
  const project=$('folder').value;
  if(!project)return;
  for(const id of ['scan','folder','days','loadFolders'])$(id).disabled=true;
  $('report').textContent=t('正在本地整理…','Scanning locally…');
  try{
    const data=await send({kind:'scan',project,days:Number($('days').value)});
    if(!data){$('report').textContent=t('请查看下方提示','Check the notice below');return}
    if([...$('project').options].some(o=>o.value===project)){$('project').value=project;$('phase').value='active';$('search').value='';draw()}
    $('report').textContent=t('已读 '+data.seen+' 条消息，新增 '+data.added+' 条草稿，跳过已有 '+data.duplicates+' 条。','Read '+data.seen+', added '+data.added+', already present '+data.duplicates+'. ')+(data.partial?t('已达扫描上限，仅覆盖部分历史。','Partial scan. '):'')+(data.full?t('达到数量或容量上限。','Draft or storage limit reached.'):'');
  }finally{for(const id of ['scan','folder','days','loadFolders'])$(id).disabled=false}
};
$('category').add(new Option(t('全部类别','All categories'),''));
for(const [value,title] of Object.entries(labels))$('category').add(new Option(title,value));
$('category').onchange=()=>draw();
const phases={active:t('未归档','Unarchived'),draft:t('待确认','Draft'),approved:t('可召回','Active'),conflict:t('疑似冲突','Conflict'),expired:t('已过期','Expired'),superseded:t('已替代','Superseded'),archived:t('已归档','Archived')};
for(const [key,title] of Object.entries(phases))$('phase').add(new Option(title,key));
$('phase').onchange=draw;
$('cleanup').onclick=()=>send({kind:'archiveExpired',project:$('project').value});
$('policy').textContent=t('重要性仅调整相关项顺序。限时备忘不同步原生记忆，仍遵循联网召回开关。冲突或过期时暂停召回，归档后可恢复为长期草稿。','Importance adjusts relevant matches. Timed notes skip native sync but follow online recall settings. Conflicts and expired notes are withheld. Restore archives as permanent drafts.');
$('autoTitle').textContent=t('项目自动整理与向量缓存','Project AI and vector cache');
$('onlineLabel').textContent=t('为当前目录启用联网混合召回','Enable online hybrid recall for this folder');
$('onlineHint').textContent=t('需要硅基流动密钥。选用本插件的任务会自动向硅基流动发送短查询（可能包含整条消息）和最多 24 条已确认备忘的摘要，最多 5 条候选正文用于重排序。「仅供召回」也包含在内。处理保密内容请保持关闭。','Requires a SiliconFlow key. Selected tasks automatically send short queries (possibly the entire message) and up to 24 approved excerpts. Up to 5 full candidates are sent for reranking, including reference-only notes. Keep off for confidential work.');
$('online').onchange=async()=>{
  const value=$('online').checked;
  $('online').disabled=true;
  if(!await send({kind:'toggleOnline',project:$('project').value,value}))draw();
  $('online').disabled=false;
};
$('aiLabel').textContent=t('为当前目录启用 AI 整理','Enable AI for this folder');
$('aiHint').textContent=t('启用后，每次向 Cindy 轻量模型提交最多 10 条草稿。模型可能在云端运行并消耗额度。积累 3 条后在回合结束时尝试，自动整理至少间隔 30 分钟。','Send up to 10 drafts to Cindy’s lightweight model. May use cloud services and quota. Runs after a turn with 3 drafts, at most every 30 minutes.');
$('refine').textContent=t('立即整理','Refine now');
$('purge').textContent=t('清除此目录向量缓存','Clear vector cache');
$('enabled').onchange=async()=>{
  const value=$('enabled').checked;
  $('enabled').disabled=true;
  if(!await send({kind:'toggleAI',project:$('project').value,value}))draw();
  $('enabled').disabled=false;
};
$('refine').onclick=async()=>{
  $('refine').disabled=true;
  const data=await send({kind:'refine',project:$('project').value});
  if(data)$('notice').textContent=t('本次整理 ','Refined ')+data.refined;
  $('refine').disabled=!$('enabled').checked;
};
$('purge').onclick=async()=>{
  if(await send({kind:'clearCache',project:$('project').value}))$('notice').textContent=t('缓存已清除','Cache cleared');
};
function draw(){
  const path=$('project').value;
  $('auto').hidden=!path;
  $('online').checked=!!state.onlineProjects?.includes(path);
  $('enabled').checked=!!state.aiProjects?.includes(path);
  $('refine').disabled=!$('enabled').checked||state.paused;
  const run=state.aiRuns?.find(r=>r.project===path);
  $('aiStatus').textContent=run?[new Date(run.time).toLocaleString(),({pending:t('已提交','Submitted'),done:t('已整理 ','Refined ')+(run.refined||0),failed:t('失败，原文已保留','Failed, originals kept')})[run.status]].join(' · '):'';
  const a=state.activity;
  $('recent').textContent=a&&path===a.project?t('最近扫描 ','Latest scan ')+new Date(a.at).toLocaleString()+t(' · 新增 ',' · Added ')+a.added+(a.partial?t(' · 部分历史',' · Partial'):''):'';
  const q=$('search').value.toLowerCase();
  const group=state.notes.filter(n=>n.project===path),phase=$('phase').value;
  const expired=group.filter(n=>n.status==='expired').length;
  $('cleanup').disabled=!expired;
  $('cleanup').textContent=t('归档本项目过期项','Archive expired in project')+' ('+expired+')';
  const notes=group.filter(n=>(phase==='active'?n.status!=='archived'&&n.status!=='superseded':n.status===phase) && (!$("category").value||n.kind===$("category").value) && n.text.toLowerCase().includes(q)).reverse();
  $('count').textContent=t('当前匹配 ','Matches ')+notes.length+' · '+t('本地占用 ','Local ')+Math.ceil(state.size/1024)+' / 4096 KB';
  const list=$('list');list.replaceChildren();
  if(!notes.length)list.textContent=t('暂无匹配。可以在项目对话中说“本项目的发布窗口由运营组确认”。','No matches. Try “This project requires release approval by Operations.”');
  for(const n of notes){
    const card=document.createElement('article'),area=document.createElement('textarea'),bar=document.createElement('div'),label=document.createElement('small');
    area.maxLength=240;area.rows=2;area.value=n.text;area.setAttribute('aria-label',t('备忘内容','Note'));
    bar.className='actions';
    label.textContent=n.referenceOnly?t('仅供召回','Reference only'):n.ready?t('待同步','Approved'):t('待确认','Review');
    if(n.status!=='approved')label.textContent=phases[n.status];
    if(n.syncedAt)label.textContent+=' · '+t('已同步','Synced');
    label.textContent+=t(' · 重要性 ',' · Importance ')+n.importance+'/100'+(n.expiresAt?t(' · 到期 ',' · Expires ')+new Date(n.expiresAt).toLocaleString():'');
    if(n.conflictWith){
      const warning=document.createElement('strong');
      warning.textContent=(n.ready?t('已暂停召回，请编辑或归档其中一条。另一条为 ','Withheld. Edit or archive one rule. Other rule — '):t('草稿待核对，另一条为 ','Draft to review against — '))+n.conflictWith;
      card.append(warning);
    }
    bar.append(label);
    const op={revision:n.revision||0,id:n.id,before:n.text,ready:n.ready,beforeReference:!!n.referenceOnly,project:path};
    function button(title,fn,primary=false){
      const b=document.createElement('button');b.textContent=title;b.onclick=fn;
      if(primary)b.className='primary';bar.append(b);return b;
    }
    const del=button(t('删除','Remove'),()=>{
      if(del.dataset.confirm)send({...op,kind:'remove'});
      else {del.dataset.confirm='1';del.textContent=t('确认删除','Confirm removal')}
    });
    if(n.archived||n.superseded){
      area.readOnly=true;
      button(t('恢复为草稿','Restore draft'),()=>send({...op,kind:'restore'}));
    }else{
    button(t('归档','Archive'),()=>send({...op,kind:'archive'}));
    const controls=document.createElement('div');controls.className='actions';
    const priority=document.createElement('select'),ttl=document.createElement('select');
    priority.setAttribute('aria-label',t('重要性','Importance'));
    ttl.setAttribute('aria-label',t('有效期','Lifetime'));
    for(const [key,title] of [['auto',t('自动评分','Auto')],['high',t('高优先','High')],['low',t('低优先','Low')]])priority.add(new Option(title,key));
    priority.value=n.priority||'auto';
    priority.onchange=()=>{op.priority=priority.value};
    if(n.expiresAt)ttl.add(new Option(t('保留到期时间','Keep expiry'),'keep'));
    ttl.add(new Option(t('长期有效','Permanent'),'0'));
    for(const days of [7,30,90,180])ttl.add(new Option(days+t(' 天内有效',' days'),String(days)));
    controls.append(priority,ttl);card.append(controls);
    button(t('存草稿','Save draft'),()=>send({...op,kind:'save',text:area.value}));
    button(t('仅供召回','Reference only'),()=>send({...op,kind:'save',text:area.value,approve:true,referenceOnly:true}));
    const sync=button(t('确认同步','Approve'),()=>send({...op,kind:'save',text:area.value,approve:true}),true);
    ttl.onchange=()=>{
      if(ttl.value==='keep')delete op.ttl;else op.ttl=Number(ttl.value);
      sync.disabled=ttl.value!=='0';
    };
    ttl.onchange();
    }
    if(n.source){
      const info=document.createElement('small');
      info.textContent=(n.deep?t('片段归纳 · ','Extract · '):'')+[labels[n.kind],n.source==='user'?t('用户','User'):t('AI · 待核实','AI · verify'),new Date(n.time).toLocaleDateString()].join(' · ');
      card.append(info);
    }
    if(n.original){
      const original=document.createElement('details'),title=document.createElement('summary');
      title.textContent=t('查看整理前原句','View original');
      original.append(title,document.createTextNode(n.original));card.append(original);
    }
    card.append(area,bar);list.append(card);
  }
}
async function refresh(){
  try{
    const r=await send({kind:'state'});if(!r)throw Error();
    state=r.state;state.size=r.bytes;
    const el=$('project'),prev=el.value;el.replaceChildren();
    for(const p of new Set([...state.notes.map(n=>n.project),...(state.aiProjects||[]),...(state.onlineProjects||[]),...(state.progressPaths||[])]))el.add(new Option(p,p));
    if([...el.options].some(n=>n.value===prev))el.value=prev;
    el.hidden=!el.options.length;
    drawAutoApproveOnly();
    $('pause').textContent=state.paused?t('恢复收集与召回','Resume'):t('暂停收集与召回','Pause');
    draw();
  }catch{$('notice').textContent=t('读取失败，请刷新','Read failed. Refresh to retry.')}
}
async function send(op){
  $('notice').textContent='';
  const request=crypto.randomUUID();
  try{
    const wake=await fetch('/wake');if(!wake.ok)throw Error();
    const result=await new Promise((resolve,reject)=>{
      const repeat=setInterval(()=>bus.postMessage({...op,request}),350);
      const timer=setTimeout(()=>{clearInterval(repeat);bus.removeEventListener('message',listener);reject()},['scan','refine','testAI','preview','deepen'].includes(op.kind)?120000:10000);
      function listener(e){if(e.data.reply===request){clearInterval(repeat);clearTimeout(timer);bus.removeEventListener('message',listener);resolve(e.data)}}
      bus.addEventListener('message',listener);bus.postMessage({...op,request});
    });
    if(result.ok){if(!['folders','state','preview'].includes(op.kind))await refresh();return result;}
    else $('notice').textContent=({model:t('模型暂不可用，原文保留','Model unavailable. Originals kept.'),paused:t('请先恢复收集','Resume collection first'),history:t('未能读取历史','History unavailable'),scope:t('项目目录不可用','Project unavailable'),unsafe:t('请检查敏感内容、长度和换行','Check sensitivity, length and line breaks'),duplicate:t('已有相同备忘','Duplicate note'),full:t('空间已满','Storage full')})[result.error]||t('内容已变化，请刷新','Content changed. Please refresh.');
  }catch{$('notice').textContent=t('未收到确认，请刷新核对','No confirmation. Refresh to verify.')}
}
$('pause').onclick=()=>send({kind:'pause',value:!state.paused});
$('refresh').onclick=refresh;$('project').onchange=draw;$('search').oninput=draw;refresh();
$('deepTitle').textContent=t('从历史片段提炼经验','Extract lessons from selected messages');
$('deepHint').textContent=t('沿用上方目录和时间范围。预览仅在本地进行，每页最多 30 条，部分敏感或过长内容会被过滤。请检查后勾选最多 6 条。点击提炼会把勾选的正文交给 Cindy 轻量模型，可能使用云端和模型额度。仅保存待确认摘要。','Uses the folder and period above. Local preview covers up to 30 messages per page and filters some sensitive or long text. Check up to six excerpts. Extraction sends checked text to the Cindy model, potentially using cloud processing and quota. Only drafts are saved.');
$('preview').textContent=t('本地预览','Preview locally');
$('older').textContent=t('更早记录','Older');
let batch=null,epoch=0;
function resetPreview(){
  ++epoch;batch=null;
  $('snippets').replaceChildren();
  $('progress').textContent='';
  $('older').disabled=true;
  selection();
}
function selection(){
  const chosen=[...$('snippets').querySelectorAll('input:checked')];
  $('deepen').textContent=t('发送并提炼','Send and extract')+' ('+chosen.length+'/6)';
  $('deepen').disabled=!chosen.length || chosen.length>6;
  return chosen.map(box=>batch.items[Number(box.value)]);
}
function busy(flag){
  for(const id of ['folder','days','loadFolders','preview','older','deepen','scan'])$(id).disabled=flag;
  if(!flag){
    $('older').disabled=!batch?.next;
    $('scan').disabled=!$('folder').value;
    selection();
  }
}
async function preview(older){
  const project=$('folder').value;
  if(!project){$('progress').textContent=t('请先选择项目目录','Choose a project first');return}
  const cursor=older?batch?.next:null,until=older?batch?.until:undefined;
  resetPreview();busy(true);
  const token=epoch,days=Number($('days').value);
  $('progress').textContent=t('读取中…','Reading…');
  try{
    const data=await send({kind:'preview',project,days,cursor,until});
    if(token!==epoch)return;
    if(!data){$('progress').textContent=t('读取失败，请重新预览','Could not read. Preview again.');return}
    batch={project,days,cursor,until:data.until,items:data.items,next:data.next};
    for(const [index,item] of data.items.entries()){
      const row=document.createElement('label'),box=document.createElement('input'),body=document.createElement('span');
      box.type='checkbox';box.value=index;box.onchange=selection;
      body.textContent=item.text;
      row.append(box,(item.role==='user'?t('用户','User'):'AI')+' · '+new Date(item.time).toLocaleString(),body);
      $('snippets').append(row);
    }
    $('progress').textContent=t('本页可选 ','Available ')+data.items.length;
  }finally{busy(false)}
}
$('preview').onclick=()=>preview(false);
$('older').onclick=()=>preview(true);
$('deepen').onclick=async()=>{
  const picks=selection();
  if(!batch||!picks.length||picks.length>6)return;
  const {project,days,cursor,until}=batch;
  busy(true);
  const token=epoch;
  $('progress').textContent=t('提炼中…','Extracting…');
  for(const el of $('snippets').querySelectorAll('input'))el.disabled=true;
  try{
    const r=await send({kind:'deepen',project,days,until,cursor,picks});
    if(token!==epoch)return;
    resetPreview();
    if(!r){$('progress').textContent=t('未确认完成，请刷新并重新预览。','Refresh and preview again.');return}
    if(r.added){$('project').value=project;$('phase').value='active';$('category').value='';$('search').value='';draw()}
    $('progress').textContent=t('新增待确认草稿 ','New drafts ')+r.added;
  }finally{busy(false)}
};
for(const id of ['folder','days'])$(id).addEventListener('change',resetPreview);
$('loadFolders').addEventListener('click',resetPreview);
for(const id of ['archive','deep'])$(id).addEventListener('toggle',()=>{if(!$(id).open)resetPreview()});
resetPreview();
