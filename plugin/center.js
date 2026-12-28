'use strict';
const $=id=>document.getElementById(id);
const t=(cn,en)=>navigator.language.startsWith('zh')?cn:en;
const bus=new BroadcastChannel('project-memory-panel-v2');
let rows=[],limit=40,body='',generation=0;

function node(tag,text,cls){const el=document.createElement(tag);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el}
function button(text,fn,cls){const b=node('button',text,cls);b.onclick=fn;return b}
function notice(msg){$('notice').textContent=msg}

async function request(kind,data={}){
  const request=crypto.randomUUID();
  if(!(await fetch('/wake')).ok)throw Error();
  return new Promise((resolve,reject)=>{
    const send=()=>bus.postMessage({...data,kind,request});
    const retry=setInterval(send,kind==='state'?600:1500);
    const stop=()=>{clearInterval(retry);clearTimeout(timer);bus.removeEventListener('message',listen)};
    function listen({data:r}){if(r.reply!==request)return;stop();if(r.ok)resolve(r);else reject(Error(r.error))}
    const timer=setTimeout(()=>{stop();reject(Error())},kind==='exportNotes'?300000:30000);
    bus.addEventListener('message',listen);send();
  });
}

function fail(e){
  const map={
    unsafe:t('内容为空、过长或含敏感凭据信息。','Empty, too long, or contains sensitive credentials.'),
    duplicate:t('当前项目已有相同记忆。','An identical note already exists in this project.'),
    stale:t('这条记忆已被修改或删除，正在为你刷新。','This note changed. Refreshing.'),
    scope:t('请选择一个有效的项目目录。','Please choose a valid project folder.'),
    full:t('本地存储空间已满。','Storage is full.'),
    library:t('文件另存失败，请稍后重试。','Export failed. Please retry.'),
    invalidBackup:t('文件格式不正确，请选用本插件导出的备份。','Invalid backup format.'),
    empty:t('没有可导出的记忆。','Nothing to export.')
  };
  notice(map[e.message]||t('操作未确认，已刷新列表。','Action not confirmed. List refreshed.'));
  if(e.message==='stale')refresh().catch(()=>{});
}

async function refresh(){
  const r=await request('state');
  rows=r.state.notes||[];
  const prev=$('project').value;
  const paths=[...new Set(rows.map(n=>n.project))].sort();
  $('project').replaceChildren(new Option(t('全部项目','All projects'),''),...paths.map(p=>new Option(p,p)));
  if(paths.includes(prev))$('project').value=prev;
  draw();
}

async function run(kind,data){
  try{await request(kind,data);await refresh();notice(t('已保存','Saved'))}
  catch(e){fail(e)}
}

function card(n){
  const box=node('article'),meta=node('div',null,'meta'),area=node('textarea'),actions=node('div',null,'actions');
  meta.append(node('span',n.project),node('span',n.text===n.before?'':''));
  const date=n.editedAt||n.time;
  meta.lastChild.textContent=date?new Date(date).toLocaleDateString()+(n.superseded?' · '+t('已失效','Inactive'):''):'';
  area.rows=2;area.value=n.text;area.maxLength=240;area.setAttribute('aria-label',t('记忆内容','Memory'));
  area.oninput=()=>{if(area.value!==n.text&&!area.dataset.dirty){area.dataset.dirty='1';saveBtn.disabled=false}};
  const saveBtn=button(t('保存','Save'),()=>run('save',{kind:'save',id:n.id,before:n.text,project:n.project,ready:true,beforeReference:!!n.referenceOnly,revision:n.revision||0,text:area.value,approve:true}),'primary');
  saveBtn.disabled=true;
  const delBtn=button(t('删除','Delete'),async()=>{
    if(delBtn.dataset.confirm){await run('remove',{kind:'remove',id:n.id,before:n.text,project:n.project,ready:n.ready,beforeReference:!!n.referenceOnly,revision:n.revision||0});return}
    delBtn.dataset.confirm='1';delBtn.textContent=t('确认删除？','Confirm delete?');delBtn.classList.add('danger');
    setTimeout(()=>{if(delBtn.isConnected){delete delBtn.dataset.confirm;delBtn.textContent=t('删除','Delete');delBtn.classList.remove('danger')}},4000);
  });
  actions.append(node('span',null,'spacer'),delBtn,saveBtn);
  box.append(meta,area,actions);
  return box;
}

function draw(){
  const project=$('project').value,q=$('query').value.trim().toLowerCase();
  const matches=rows.filter(n=>!n.archived&&(!project||n.project===project)&&(!q||n.text.toLowerCase().includes(q)||n.project.toLowerCase().includes(q)))
    .sort((a,b)=>(b.editedAt||b.time||0)-(a.editedAt||a.time||0));
  $('count').textContent=matches.length+t(' 条记忆',' memories');
  const list=$('list');list.replaceChildren(...matches.slice(0,limit).map(card));
  if(matches.length>limit){
    const more=button(t('显示更多（剩余 '+(matches.length-limit)+' 条）','Show more'),()=>{limit+=40;draw()});
    more.style.margin='12px auto';more.style.display='block';list.append(more);
  }
  if(!matches.length)list.textContent=rows.length?t('没有匹配的记忆。','No matching memories.'):t('还没有记忆。点右上角「+ 新增」添加，或正常对话自动记录。','No memories yet. Click "+ New" or chat naturally.');
  const sc=$('scope');sc.replaceChildren(new Option(t('导出当前项目','Export current project'),'project'),new Option(t('导出全部项目','Export all projects'),'all'));
  sc.options[0].disabled=!project;if(!project)sc.value='all';
}

// Static labels
$('title').textContent=t('记忆中心','Memory Center');
$('refresh').textContent=t('刷新','Refresh');
$('addBtn').textContent=t('+ 新增','+ New');
$('addSave').textContent=t('保存','Save');
$('addCancel').textContent=t('取消','Cancel');
$('addText').placeholder=t('输入要长期记住的项目规则或经验…','Enter a rule or experience to remember…');
$('query').placeholder=t('搜索记忆内容或项目…','Search memories or projects…');
$('backupTitle').textContent=t('备份与恢复','Backup & restore');
$('apply').textContent=t('确认导入','Import');
$('project').setAttribute('aria-label',t('项目','Project'));

$('refresh').onclick=()=>{notice('');refresh().catch(fail)};
$('project').onchange=()=>{limit=40;draw()};
$('query').oninput=()=>{limit=40;draw()};
$('addBtn').onclick=()=>{const open=$('addBox').classList.toggle('open');if(open)$('addText').focus()};
$('addCancel').onclick=()=>{$('addBox').classList.remove('open');$('addText').value=''};
$('addSave').onclick=async()=>{
  const text=$('addText').value.trim();
  const project=$('project').value;
  if(!project){notice(t('请先在上方选择一个具体项目再新增。','Choose a specific project first.'));$('project').focus();return}
  if(!text)return;
  $('addSave').disabled=true;
  try{await request('add',{project,text});$('addText').value='';$('addBox').classList.remove('open');await refresh();notice(t('已添加并同步到原生记忆','Added and synced'))}
  catch(e){fail(e)}finally{$('addSave').disabled=false}
};

for(const format of ['json','md'])$(format).onclick=async()=>{
  try{
    const project=$('scope').value==='all'?'':$('project').value;
    if(!project&&$('scope').value!=='all')throw Error('empty');
    const r=await request('exportNotes',{project,format});
    notice(r.cancelled?t('已取消','Cancelled'):t('已导出 ','Exported ')+r.count+t(' 条',' notes'));
  }catch(e){fail(e)}
};
$('file').onchange=async()=>{
  const id=++generation,file=$('file').files[0];body='';$('apply').disabled=true;$('preview').textContent='';
  if(!file)return;
  try{
    if(file.size>8388608)throw Error('invalidBackup');
    const content=await file.text(),r=await request('inspectNotes',{body:content});
    if(id!==generation)return;
    $('preview').textContent=r.projects.map(p=>p.project+'  +'+p.added+' / '+t('重复 ','dup ')+p.duplicates).join('\n');
    body=content;$('apply').disabled=!r.added;
  }catch(e){fail(e)}
};
$('apply').onclick=async()=>{
  if(!body)return;
  try{
    const r=await request('importNotes',{body});
    body='';$('preview').textContent='';$('file').value='';
    await refresh();notice(t('已导入 ','Imported ')+r.added);
  }catch(e){fail(e)}
};
refresh().catch(fail);
