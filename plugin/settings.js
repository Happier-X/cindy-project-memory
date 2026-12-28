const $=id=>document.getElementById(id);
const t=(zh,en)=>navigator.language.startsWith('zh')?zh:en;
$('title').textContent=t('全自动运行，无需配置','Fully automatic, no setup needed');
$('desc').textContent=t('插件会在后台自动收集项目规则和经验、写入 Cindy 原生记忆，并在每次对话前用本地与向量混合检索自动召回最相关的记忆。平时去「记忆中心」增删改查即可，这里不需要任何开关。','Automatically collects rules and lessons into Cindy native memory and recalls the most relevant ones with hybrid search. Manage notes in Memory Center — no switches needed here.');
$('mode').textContent=t('✓ 本地规则提取 · ✓ 自动深挖与整理 · ✓ 后台自动写入原生记忆 · ✓ 本地+向量混合召回 · ✓ 语义重排序','✓ Local extraction · ✓ Auto mining & refinement · ✓ Native memory sync · ✓ Hybrid recall · ✓ Semantic reranking');
$('keyTitle').textContent=t('向量模型（硅基流动，可选但推荐）','Vector model (SiliconFlow, recommended)');
$('info').textContent=t('填入密钥后自动开启语义向量检索与重排序（使用 BGE-M3 和 bge-reranker-v2-m3）。未填密钥时自动使用本地匹配。密钥由 Cindy 加密保管。','With a key, semantic vector search and reranking run automatically. Without a key, local matching is used. Key is stored securely by Cindy.');
$('save').textContent=t('保存密钥','Save key');
$('clear').textContent=t('清除密钥','Clear key');
$('mineAll').textContent=t('立即整理全部项目的存量经验','Mine past conversations for all projects now');

async function run(method){
  $('save').disabled=$('clear').disabled=true;
  try{
    if(method){
      const value=$('key').value.trim();$('key').value='';
      if(method==='PUT'&&!value)throw Error();
      const r=await fetch('/secrets/siliconflow',{method,...(method==='PUT'?{body:JSON.stringify({value})}:{})});
      if(!r.ok)throw Error();
    }
    const keys=await(await fetch('/secrets')).json();
    $('status').textContent=keys.some(x=>x.key==='siliconflow'&&x.saved)?t('✓ 密钥已生效，向量模型和重排序已自动启用','✓ Key active. Vector search and reranking are enabled'):t('未配置密钥，当前使用本地检索','No key configured, using local search');
  }catch{$('status').textContent=t('密钥保存失败，请重试','Save failed. Please retry')}
  finally{$('save').disabled=$('clear').disabled=false}
}
$('save').onclick=()=>run('PUT');
$('clear').onclick=()=>run('DELETE');
run();

const bus=new BroadcastChannel('project-memory-panel-v2');
$('mineAll').onclick=async()=>{
  $('mineAll').disabled=true;$('mineOut').textContent=t('正在读取项目…','Loading projects…');
  try{
    const foldersRes=await request({kind:'folders'});
    const paths=(foldersRes?.paths||[]).slice(0,8);
    let mined=0;
    for(let i=0;i<paths.length;i++){
      $('mineOut').textContent=t('正在整理 ','Mining ')+(i+1)+'/'+paths.length+'…';
      try{const r=await request({kind:'deepMine',project:paths[i],days:30});mined+=r.mined||0}catch{}
    }
    $('mineOut').textContent=t('完成，共整理出 '+mined+' 条候选经验。','Done. '+mined+' notes extracted.');
  }catch{$('mineOut').textContent=t('操作未完成，请稍后重试','Could not finish. Retry later')}
  finally{$('mineAll').disabled=false}
};
async function request(op){
  const request=crypto.randomUUID();
  await fetch('/wake');
  return new Promise(resolve=>{
    const timer=setTimeout(()=>{bus.removeEventListener('message',l);resolve(null)},120000);
    function l(e){if(e.data.reply===request){clearTimeout(timer);bus.removeEventListener('message',l);resolve(e.data)}}
    bus.addEventListener('message',l);bus.postMessage({...op,request});
  });
}
