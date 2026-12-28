'use strict';
const $=id=>document.getElementById(id);
const t=(cn,en)=>navigator.language.startsWith('zh')?cn:en;
const phases={all:t('全部备忘','All notes'),draft:t('待确认','Drafts'),approved:t('可召回','Active'),
  conflict:t('疑似冲突','Conflicts'),expired:t('已过期','Expired'),archived:t('已归档','Archived')};
const categories={goal:t('目标','Goal'),decision:t('决策','Decision'),workflow:t('流程','Workflow'),
  fix:t('修复','Fix'),preference:t('偏好','Preference'),rejected:t('否决','Rejected')};
const bus=new BroadcastChannel('project-memory-panel-v2');
let rows=[],phase='all',limit=30,body='',generation=0,size=0,loading=0;
function node(tag,text,cls){
  const el=document.createElement(tag);
  if(text!=null)el.textContent=text;
  if(cls)el.className=cls;
  return el;
}
function choices(el,options,label){
  el.replaceChildren();
  for(const [key,title] of options)el.add(new Option(title,key));
  el.setAttribute('aria-label',label);
  return el;
}
function button(title,fn,cls){
  const b=node('button',title,cls);b.onclick=fn;return b;
}
function notice(text){$('notice').textContent=text}
async function request(kind,data={}){
  const request=crypto.randomUUID();
  if(!(await fetch('/wake')).ok)throw Error();
  return new Promise((resolve,reject)=>{
    const send=()=>bus.postMessage({...data,kind,request});
    const retry=setInterval(send,kind==='state'?700:3000);
    function stop(){clearInterval(retry);clearTimeout(timer);bus.removeEventListener('message',listen)}
    function listen({data:r}){
      if(r.reply!==request)return;
      stop();
      if(r.ok)resolve(r);else reject(Error(r.error));
    }
    const timer=setTimeout(()=>{stop();reject(Error())},kind==='exportNotes'?300000:30000);
    bus.addEventListener('message',listen);send();
  });
}
function failure(e){
  notice(({invalidBackup:t('文件格式错误或含不安全的内容。请选用本插件导出的文件。','Invalid or unsafe backup. Select a plugin export.'),
    full:t('空间不足，未写入。','Insufficient space. Nothing saved.'),
    empty:t('此范围没有可导出的备忘。','No notes to export.'),
    stale:t('备忘有变动，请刷新后重试。','Note changed. Refresh and retry.'),
    duplicate:t('项目已有相同备忘。','Duplicate note in project.'),
    unsafe:t('请检查敏感内容、长度和换行。','Check for sensitive content, length or line breaks.'),
    library:t('另存失败，请检查作品库权限或稍后再试。','Save failed. Check library permissions or retry.')
  })[e.message]||t('未收到确认，请刷新核对。','No confirmation. Refresh to check.'));
}
async function refresh(){
  const token=++loading;
  const result=await request('state');
  if(token!==loading)return;
  rows=result.state.notes;size=result.bytes;
  const paths=[...new Set(rows.map(n=>n.project))].sort(),prev=$('project').value;
  choices($('project'),[['',t('全部项目','All projects')],...paths.map(p=>[p,p])],t('项目','Project'));
  if(paths.includes(prev))$('project').value=prev;
  $('subtitle').textContent=paths.length+t(' 个项目 · ',' projects · ')+Math.ceil(size/1024)+' / 4096 KB · '+
    (result.state.paused?t('已暂停收集和召回','Collection and recall paused'):t('插件备忘 · 本地搜索','Plugin notes · Local search'));
  draw();
}
async function change(kind,data){
  try{await request(kind,data);await refresh();notice(t('已保存','Saved'))}catch(e){failure(e)}
}
function noteCard(n){
  const card=node('article'),head=node('div',null,'row'),controls=node('section'),actions=node('section');
  const area=node('textarea');area.value=n.text;area.rows=2;area.maxLength=240;area.readOnly=!!n.archived;
  area.setAttribute('aria-label',t('备忘','Note'));
  const meta=[phases[n.status],categories[n.kind],n.imported?t('导入','Imported'):n.source==='assistant'?t('AI 待核实','AI · verify'):'',
    n.ready&&!n.archived?(n.referenceOnly?t('仅供召回','Reference only'):t('待同步','Sync queue')):'',
    n.importance+'/100',n.time?new Date(n.time).toLocaleDateString():'',
    n.expiresAt?t('到期 ','Expires ')+new Date(n.expiresAt).toLocaleString():''];
  head.append(node('span',n.project,'path grow'),node('small',meta.filter(Boolean).join(' · ')));
  card.append(head);
  if(n.conflictWith)card.append(node('div',t('请核对另一条约定 · ','Compare with · ')+n.conflictWith,'warning'));
  card.append(area,controls,actions);
  const op={id:n.id,project:n.project,before:n.text,ready:n.ready,beforeReference:!!n.referenceOnly,revision:n.revision||0};
  if(n.archived){
    actions.append(button(t('恢复为草稿','Restore draft'),()=>change('restore',op)));return card;
  }
  const priority=choices(node('select'),[['auto',t('自动评分','Auto')],['high',t('高优先','High')],['low',t('低优先','Low')]],t('重要性','Priority'));
  priority.value=n.priority||'auto';
  const ttl=choices(node('select'),[...(n.expiresAt?[['keep',t('保留期限','Keep expiry')]]:[]),['0',t('长期有效','Permanent')],
    ...[7,30,90,180].map(d=>[d,d+t(' 天',' days')])],t('期限','Lifetime'));
  function save(approve,referenceOnly=false){
    return change('save',{...op,text:area.value,priority:priority.value,approve,referenceOnly,ttl:ttl.value==='keep'?undefined:Number(ttl.value)});
  }
  const sync=button(t('确认同步','Approve sync'),()=>save(true),'primary');
  ttl.onchange=()=>{sync.disabled=ttl.value!=='0'};ttl.onchange();
  controls.append(priority,ttl,button(t('归档','Archive'),()=>change('archive',op)));
  actions.append(button(t('存草稿','Save draft'),()=>save(false)),button(t('仅供召回','Reference only'),()=>save(true,true)),sync);
  return card;
}
function draw(){
  const project=$('project').value,category=$('category').value;
  const terms=$('query').value.normalize('NFKC').trim().toLowerCase().split(/\s+/);
  const group=rows.filter(n=>!project||n.project===project);
  const filtered=group.filter(n=>(!category||category===n.kind)&&terms.every(term=>
    (n.project+' '+n.text).normalize('NFKC').toLowerCase().includes(term)));
  const stats=$('stats');stats.replaceChildren();
  for(const [key,title] of Object.entries(phases)){
    const b=button(title,()=>{phase=key;limit=30;draw()},phase===key?'active':'');
    b.setAttribute('aria-pressed',String(phase===key));
    b.append(node('b',key==='all'?filtered.length:filtered.filter(n=>n.status===key).length));stats.append(b);
  }
  const matches=filtered.filter(n=>phase==='all'||phase===n.status).sort((a,b)=>
    ($('sort').value==='score'?b.importance-a.importance:0)||(b.editedAt||b.time)-(a.editedAt||a.time));
  $('count').textContent=matches.length+t(' 条匹配 · 点击上方数字筛选状态',' matches · Select a count to filter');
  $('list').replaceChildren(...matches.slice(0,limit).map(noteCard));
  if(!matches.length)$('list').textContent=rows.length?t('没有匹配的备忘。','No matching notes.'):
    t('还没有插件备忘。可以从备份导入，或在插件设置中回溯历史会话。','No notes yet. Import a backup or scan history in plugin settings.');
  $('more').hidden=matches.length<=limit;
  const expired=group.filter(n=>n.status==='expired').length;
  $('cleanup').hidden=!project||!expired;
  $('cleanup').textContent=t('归档本项目全部过期项','Archive all expired in project')+' ('+expired+')';
  $('scope').options[0].disabled=!project;
  if(!project)$('scope').value='all';
}
$('title').textContent=t('记忆中心','Memory Center');
$('query').placeholder=t('搜项目路径或备忘，空格分词','Search paths and notes');
$('refresh').textContent=t('刷新','Refresh');
$('more').textContent=t('显示更多','Show more');
$('transfer').textContent=t('备份与恢复','Backup and restore');
$('policy').textContent=t('明文导出包含路径和所选范围的全部插件备忘，不受搜索筛选影响。不含原生记忆、原始对话、密钥和向量缓存。请妥善保管。','Plain text includes paths and all plugin notes in scope, ignoring filters. Excludes native memories, raw chats, keys and vectors. Keep it private.');
$('hint').textContent=t('选择本插件导出的 JSON 或 Markdown（最多 8 MiB）。按原路径合并，保留归档和到期时间，其余恢复为草稿。重复项跳过，不覆盖已有备忘。','Select a plugin JSON or Markdown export (8 MiB max). Merge by original path as drafts, preserving archives and expiry. Duplicates are skipped.');
$('apply').textContent=t('确认导入','Import drafts');
choices($('category'),[['',t('全部类别','All categories')],...Object.entries(categories)],t('类别','Category'));
choices($('sort'),[['recent',t('最近更新','Recent')],['score',t('重要性','Importance')]],t('排序','Sort'));
choices($('scope'),[['project',t('导出当前项目','Export current project')],['all',t('导出所有项目','Export all projects')]],t('导出范围','Scope'));
$('project').onchange=()=>{phase='all';limit=30;$('scope').value=$('project').value?'project':'all';draw()};
$('query').oninput=$('category').onchange=$('sort').onchange=()=>{limit=30;draw()};
$('more').onclick=()=>{limit+=30;draw()};
$('refresh').onclick=()=>{notice('');refresh().catch(failure)};
$('cleanup').onclick=()=>change('archiveExpired',{project:$('project').value});
for(const format of ['json','md'])$(format).onclick=async()=>{
  $('json').disabled=$('md').disabled=true;
  try{
    const project=$('scope').value==='all'?'':$('project').value;
    if(!project&&$('scope').value!=='all')throw Error('empty');
    const r=await request('exportNotes',{project,format});
    notice((r.cancelled?t('已取消','Cancelled'):t('已导出 ','Exported ')+r.count)+
      (r.clean?'':t(' · 作品库临时文件未清理',' · Temporary file remains in library')));
  }catch(e){failure(e)}finally{$('json').disabled=$('md').disabled=false}
};
$('file').onchange=async()=>{
  const id=++generation,file=$('file').files[0];
  body='';$('apply').disabled=true;$('preview').textContent='';notice('');
  if(!file)return;
  try{
    if(file.size>8388608)throw Error('invalidBackup');
    const content=await file.text(),r=await request('inspectNotes',{body:content});
    if(id!==generation)return;
    $('preview').textContent=r.projects.map(p=>p.project+'   +'+p.added+t(' · 重复 ',' · duplicates ')+p.duplicates).join('\n');
    body=content;$('apply').disabled=!r.added;
  }catch(e){if(id===generation)failure(e)}
};
$('apply').onclick=async()=>{
  if(!body)return;
  $('apply').disabled=$('file').disabled=true;
  try{
    const r=await request('importNotes',{body});
    body='';$('preview').textContent='';$('file').value='';
    $('query').value=$('category').value=$('project').value='';phase='all';limit=30;
    await refresh();notice(t('已导入 ','Imported ')+r.added+t(' · 跳过重复 ',' · Skipped ')+r.duplicates);
  }catch(e){failure(e);$('apply').disabled=!body}finally{$('file').disabled=false}
};
refresh().catch(failure);
