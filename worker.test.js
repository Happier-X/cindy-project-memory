const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawn}=require('node:child_process');

test('background worker writes native markdown, binds filename, updates in place and updates FTS when available',async()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'pm-w44-'));
  const appdata=path.join(tmp,'AppData','Roaming');
  fs.mkdirSync(path.join(appdata,'Cindy','owners','u1','maker-memory'),{recursive:true});
  const child=spawn(process.execPath,['plugin/node/worker.cjs'],{env:{...process.env,APPDATA:appdata},stdio:['pipe','pipe','pipe']});
  try{
    let buf='';const pending=new Map();let seq=0;
    child.stdout.on('data',d=>{buf+=d;const lines=buf.split('\n');buf=lines.pop();for(const l of lines){if(!l)continue;const m=JSON.parse(l);pending.get(m.id)?.(m);pending.delete(m.id)}});
    const call=params=>new Promise((res,rej)=>{const id=++seq;const t=setTimeout(()=>rej(Error('timeout')),5000);pending.set(id,m=>{clearTimeout(t);res(m.result)});child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method:'sync-native',params})+'\n')});
    const r1=await call({project:'C:\\code\\P1',notes:[{id:'1',text:'本项目发布前必须由张工确认'}]});
    assert.equal(r1.ok,true);
    assert.equal(r1.results.length,1);
    const fn=r1.results[0].filename;
    const r2=await call({project:'C:\\code\\P1',notes:[{id:'2',text:'本项目发布前必须由李工确认',nativeFile:fn}],staleFiles:[]});
    assert.equal(r2.results[0].filename,fn);
    const files=fs.readdirSync(path.dirname(path.join(r1.dir,fn))).filter(f=>f.endsWith('.md')&&f!=='MEMORY.md');
    assert.equal(files.length,1);
    const raw=fs.readFileSync(path.join(r1.dir,fn),'utf8');
    assert.ok(raw.includes('李工')&&!raw.includes('张工'));
    assert.ok(fs.readFileSync(path.join(r1.dir,'MEMORY.md'),'utf8').includes(fn));
    if(r1.ftsUpdated){
      const {DatabaseSync}=require('node:sqlite');
      const db=new DatabaseSync(path.join(r1.dir,'fts.db'),{readOnly:true});
      const rows=db.prepare('SELECT body FROM memory_fts WHERE filename=?').all(fn);
      db.close();
      assert.equal(rows.length,1);assert.ok(rows[0].body.includes('李工'));
    }
  }finally{
    child.kill();
    await new Promise(r=>child.once('exit',r));
    fs.rmSync(tmp,{recursive:true,force:true});
  }
});
