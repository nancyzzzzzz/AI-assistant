import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,readFileSync,existsSync} from 'node:fs';
import {dirname,resolve,extname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {roster,sequence,taskInfo,parseSummary} from './model.mjs';
import {reply} from './ai.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const env=process.env, dbPath=resolve(env.DB_PATH||join(root,'data','nature.sqlite'));
mkdirSync(dirname(dbPath),{recursive:true});
const db=new DatabaseSync(dbPath);db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, student TEXT NOT NULL, created TEXT NOT NULL); CREATE TABLE IF NOT EXISTS progress(student TEXT NOT NULL, task TEXT NOT NULL, initial TEXT, initial_at TEXT, draft TEXT, summary_draft TEXT, summary_source TEXT, summary TEXT, completed_at TEXT, PRIMARY KEY(student,task)); CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY, student TEXT NOT NULL, task TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, created TEXT NOT NULL, request_id TEXT, status TEXT NOT NULL DEFAULT 'ok'); CREATE INDEX IF NOT EXISTS message_order ON messages(student,task,created);`);
const now=()=>new Date().toISOString(), token=()=>randomBytes(32).toString('hex');
const students=new Map(roster.map(s=>[s.id,s]));
const lock=new Set();
const err=(status,message)=>Object.assign(new Error(message),{status});
function safeEq(a,b){const x=Buffer.from(String(a||'')),y=Buffer.from(String(b||''));return x.length===y.length&&timingSafeEqual(x,y);}
function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
async function body(req){let raw='';for await(const c of req){raw+=c;if(Buffer.byteLength(raw)>256000)throw err(413,'内容太长');}try{return JSON.parse(raw||'{}')}catch{throw err(400,'请求格式不正确')}}
function auth(req){const t=(req.headers.authorization||'').replace(/^Bearer /,'');const row=db.prepare('SELECT student FROM sessions WHERE token=?').get(t);const s=students.get(row?.student);if(!s)throw err(401,'请重新选择姓名');return s;}
function teacher(req){if(!env.ADMIN_PASSWORD)throw err(503,'请先在后端设置 ADMIN_PASSWORD');const pass=(req.headers.authorization||'').replace(/^Bearer /,'');if(!safeEq(pass,env.ADMIN_PASSWORD))throw err(401,'教师密码不正确');}
const getProgress=(id,key)=>db.prepare('SELECT * FROM progress WHERE student=? AND task=?').get(id,key);
const getMessages=(id,key)=>db.prepare('SELECT id,role,content,created,request_id,status FROM messages WHERE student=? AND task=? ORDER BY rowid').all(id,key);
const decode=x=>x?JSON.parse(x):null;
function state(s){const order=sequence(s.group);return {student:{id:s.id,name:s.name},tasks:order.map(key=>{const p=getProgress(s.id,key);return {...taskInfo(s.group,key),initial:p?.initial??null,initialAt:p?.initial_at??null,draft:p?.draft??'',summaryDraft:decode(p?.summary_draft),summarySource:decode(p?.summary_source),summary:decode(p?.summary),completedAt:p?.completed_at??null,messages:getMessages(s.id,key)};}),current:order.find(k=>!getProgress(s.id,k)?.completed_at)||null};}
function active(s,key){const st=state(s);if(st.current!==key)throw err(409,'请按顺序完成当前任务');return st.tasks.find(t=>t.key===key);}
function ensure(s,k){db.prepare('INSERT OR IGNORE INTO progress(student,task) VALUES(?,?)').run(s.id,k);}
function writeText(x,max=8000){if(typeof x!=='string'||!x.trim()||x.length>max)throw err(400,'请填写有效内容（不要留空或过长）');return x.trim();}
function fields(x){if(!x||typeof x!=='object')throw err(400,'请填写三项总结');return Object.fromEntries(['past','present','future'].map(k=>[k,writeText(x[k],4000)]));}
function append(s,k,role,content,reqid,status='ok'){const id=token(),created=now();db.prepare('INSERT INTO messages(id,student,task,role,content,created,request_id,status) VALUES(?,?,?,?,?,?,?,?)').run(id,s.id,k,role,content,created,reqid,status);return {id,role,content,created,request_id:reqid,status};}
const csvCell=v=>{let x=typeof v==='object'&&v!==null?JSON.stringify(v):String(v??'');if(/^[\s]*[=+\-@]/.test(x))x="'"+x;return '"'+x.replaceAll('"','""')+'"';};
const csv=(headers,rows)=>'\ufeff'+[headers,...rows].map(r=>r.map(csvCell).join(',')).join('\r\n');
function allData(){return roster.map(s=>({...s,...state(s)}));}
function download(res,name,content,type){res.writeHead(200,{'Content-Type':type,'Content-Disposition':`attachment; filename="${name}"`,'Cache-Control':'no-store'});res.end(content);}
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml'};
const port=Number(env.PORT||3000);
const server=http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');
  const origin=req.headers.origin,allowed=(env.ALLOWED_ORIGINS||'').split(',').map(x=>x.trim()).filter(Boolean);
  if(origin&&allowed.includes(origin)){res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type');res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');}
  if(req.method==='OPTIONS'){res.writeHead(204);return res.end();}
  try{
    const u=new URL(req.url,'http://localhost'),p=u.pathname,m=req.method;
    if(p==='/api/health'&&m==='GET')return json(res,200,{ok:true,mode:env.AI_MODE==='mock'?'mock':'live'});
    if(p==='/api/roster'&&m==='GET')return json(res,200,{students:roster.map(({id,name})=>({id,name})),classCodeRequired:Boolean(env.CLASS_CODE)});
    if(p==='/api/login'&&m==='POST'){const b=await body(req);const s=students.get(b.id);if(!s)throw err(400,'请选择姓名');if(env.CLASS_CODE&&!safeEq(b.classCode,env.CLASS_CODE))throw err(403,'课堂口令不正确');const t=token();db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(t,s.id,now());return json(res,200,{token:t,state:state(s)});}
    if(p.startsWith('/api/admin/')){
      teacher(req);if(m!=='GET')throw err(405,'不支持此操作');const data=allData();
      if(p==='/api/admin/data')return json(res,200,{students:data});
      if(p==='/api/admin/export.json')return download(res,'nature-research.json',JSON.stringify({exportedAt:now(),students:data},null,2),'application/json; charset=utf-8');
      if(p==='/api/admin/tasks.csv')return download(res,'nature-tasks.csv',csv(['学生编号','姓名','组别','任务','原始答案','原始提交时间','总结解锁AI消息ID','AI总结原文','学生总结-过去','学生总结-现在','学生总结-未来','完成时间','未提交原稿','未提交总结草稿','学生消息数','AI回复数'],data.flatMap(s=>s.tasks.map(t=>[s.id,s.name,s.group,t.key,t.initial,t.initialAt,t.summarySource?.messageId,t.summarySource?.content,t.summary?.past,t.summary?.present,t.summary?.future,t.completedAt,t.draft,t.summaryDraft,t.messages.filter(x=>x.role==='user').length,t.messages.filter(x=>x.role==='assistant').length]))),'text/csv; charset=utf-8');
      if(p==='/api/admin/messages.csv')return download(res,'nature-dialogues.csv',csv(['学生编号','姓名','组别','任务','消息编号','角色','内容','时间','请求编号','状态'],data.flatMap(s=>s.tasks.flatMap(t=>t.messages.map(x=>[s.id,s.name,s.group,t.key,x.id,x.role,x.content,x.created,x.request_id,x.status])))),'text/csv; charset=utf-8');
      throw err(404,'未找到接口');
    }
    if(p==='/api/state'&&m==='GET')return json(res,200,state(auth(req)));
    if(p.startsWith('/api/task/')&&m==='POST'){
      const s=auth(req),b=await body(req),[, , ,k,action]=p.split('/');const t=active(s,k);
      if(lock.has(s.id))throw err(409,'正在处理上一条消息，请稍候');ensure(s,k);
      if(action==='draft'){
        if(t.initial===null){if(typeof b.text!=='string'||b.text.length>8000)throw err(400,'内容不正确');db.prepare('UPDATE progress SET draft=? WHERE student=? AND task=?').run(b.text,s.id,k);}
        else if(t.summarySource){const x=Object.fromEntries(['past','present','future'].map(key=>[key,typeof b.summary?.[key]==='string'?b.summary[key].slice(0,4000):'']));db.prepare('UPDATE progress SET summary_draft=? WHERE student=? AND task=?').run(JSON.stringify(x),s.id,k);}
        return json(res,200,{ok:true});
      }
      if(action==='initial'){
        if(t.initial!==null)throw err(409,'原始答案已经提交，不可修改');const v=writeText(b.text);
        db.prepare('UPDATE progress SET initial=?,initial_at=?,draft=NULL,completed_at=? WHERE student=? AND task=?').run(v,now(),t.chat?null:now(),s.id,k);
        return json(res,200,state(s));
      }
      if(t.initial===null||!t.chat)throw err(409,'请先提交原始答案');
      if(action==='chat'){
        const msg=writeText(b.text,4000),rid=typeof b.requestId==='string'&&/^[a-zA-Z0-9-]{8,80}$/.test(b.requestId)?b.requestId:token();
        const existing=t.messages.filter(x=>x.request_id===rid);if(existing.some(x=>x.role==='assistant'))return json(res,200,state(s));if(existing.length&&existing[0].content!==msg)throw err(409,'请求编号已使用');
        lock.add(s.id);
        try{
          let user=existing.find(x=>x.role==='user');if(!user)user=append(s,k,'user',msg,rid,'pending');else db.prepare("UPDATE messages SET status='pending' WHERE id=?").run(user.id);
          const history=getMessages(s.id,k).filter(x=>x.id!==user.id&&x.status==='ok').map(x=>({role:x.role,content:x.content}));
          const prior=state(s).tasks.filter(x=>x.completedAt).map(x=>({task:x.key,initial:x.initial,summary:x.summary}));
          let answer;try{answer=await reply({group:s.group,studentId:s.id,task:t,initial:t.initial,history,userText:msg,prior});}catch(e){db.prepare("UPDATE messages SET status='failed' WHERE id=?").run(user.id);throw err(502,e.message||'AI 暂时无法回复');}
          const ai=append(s,k,'assistant',answer,rid);db.prepare("UPDATE messages SET status='ok' WHERE id=?").run(user.id);
          const parsed=parseSummary(answer);if(parsed){const source={messageId:ai.id,content:answer,parsed,detectedAt:now()};db.prepare('UPDATE progress SET summary_source=? WHERE student=? AND task=?').run(JSON.stringify(source),s.id,k);}
          return json(res,200,state(s));
        }finally{lock.delete(s.id);}
      }
      if(action==='complete'){
        if(!t.summarySource)throw err(409,'请先和智能体交流，等它给出完整总结');const v=fields(b.summary);
        db.prepare('UPDATE progress SET summary=?,summary_draft=NULL,completed_at=? WHERE student=? AND task=?').run(JSON.stringify(v),now(),s.id,k);return json(res,200,state(s));
      }
      throw err(404,'未找到操作');
    }
    if(p.startsWith('/api/'))throw err(404,'未找到接口');
    if(m!=='GET'&&m!=='HEAD')throw err(405,'不支持此操作');
    const file=p==='/'?'index.html':p==='/admin'?'admin.html':p.slice(1);
    if(!['index.html','admin.html','app.js','admin.js','style.css','config.js','api.js','icon.svg'].includes(file))throw err(404,'页面不存在');
    const content=readFileSync(join(root,'public',file));res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(m==='HEAD'?undefined:content);
  }catch(e){if(!e.status)console.error(e);if(!res.headersSent)json(res,e.status||500,{error:e.status?e.message:'服务器暂时出错，请联系老师'});}
});
server.listen(port,env.HOST||'0.0.0.0',()=>console.log(`自然小问号 http://localhost:${port} | 数据 ${dbPath} | ${env.AI_MODE==='mock'?'测试模式':'正式接口模式'}`));
