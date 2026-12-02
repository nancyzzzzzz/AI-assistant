import {roster,testRoster,sequence,taskInfo,parseSummary} from './model.mjs';
import {reply} from './ai.mjs';
const students=new Map([...roster,...testRoster].map(s=>[s.id,s]));
const now=()=>new Date().toISOString();
const uid=()=>crypto.randomUUID().replaceAll('-','');
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const headers={'Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...headers,'Content-Type':'application/json; charset=utf-8'}});
const bearer=r=>(r.headers.get('authorization')||'').replace(/^Bearer /,'');
const enc=new TextEncoder();
function safeEq(a,b){if(typeof a!=='string'||typeof b!=='string')return false;let diff=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)diff|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return diff===0;}
async function sign(s,env){const secret=env.SESSION_SECRET||env.ADMIN_PASSWORD;if(!secret)fail(503,'请先配置教师后台密码 ADMIN_PASSWORD');const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(s))),b=>b.toString(16).padStart(2,'0')).join('');}
async function issue(s,env){const p=`${s.id}.${Date.now()+7*86400000}.${uid()}`;return `${p}.${await sign(p,env)}`;}
async function auth(r,env){const parts=bearer(r).split('.');if(parts.length!==4||!students.has(parts[0])||!/^\d{13}$/.test(parts[1])||Number(parts[1])<Date.now()||!safeEq(parts[3],await sign(parts.slice(0,3).join('.'),env)))fail(401,'请重新选择姓名');return students.get(parts[0]);}
const storageKey=id=>`nature_v11_student_${id}`;
const draftKey=(id,k)=>`nature_v11_draft_${id}_${k}`;
const backupPrefix=id=>`nature_v11_backup_${id}_`;
const fresh=s=>({revision:0,student:{id:s.id,name:s.name},tasks:sequence(s.group).map(k=>({...taskInfo(s.group,k),initial:null,initialAt:null,draft:'',summaryDraft:null,summarySource:null,summary:null,completedAt:null,messages:[]})),current:sequence(s.group)[0]});
async function get(kv,k){const raw=await kv.get(k);return raw==null?null:typeof raw==='string'?JSON.parse(raw):raw;}
async function load(kv,s,withDraft=true,checkpoint){let st=await get(kv,storageKey(s.id))||fresh(s);if(typeof checkpoint==='string'&&checkpoint.startsWith(backupPrefix(s.id))&&/^[a-zA-Z0-9_]+$/.test(checkpoint)&&st.checkpoint!==checkpoint){const saved=await get(kv,checkpoint);if(!saved)fail(409,'云端记录正在同步，请稍后重试（不要重复填写）');if(saved.student?.id!==s.id)fail(409,'记录不匹配');if(saved.revision>st.revision)st=saved;else if(saved.revision===st.revision&&st.checkpoint&&st.checkpoint!==checkpoint)fail(409,'发现不同设备的记录，请联系老师检查历史备份');} for(const t of st.tasks)t.summaryTitle=taskInfo(s.group,t.key).summaryTitle;if(withDraft&&st.current){const t=st.tasks.find(t=>t.key===st.current),d=await get(kv,draftKey(s.id,t.key));if(d?.revision===st.revision){if(t.initial===null)t.draft=d.text||'';else if(t.summarySource)t.summaryDraft=d.summary||null;}}return st;}
async function commit(kv,s,st,kind){st.current=st.tasks.find(t=>!t.completedAt)?.key||null;st.revision+=1;st.updatedAt=now();st.checkpoint=backupPrefix(s.id)+String(st.revision).padStart(7,'0')+'_'+uid();st.lastAction=kind;const raw=JSON.stringify(st);if(enc.encode(raw).length>20*1024*1024)fail(413,'记录过长，请联系老师导出');await kv.put(st.checkpoint,raw);await kv.put(storageKey(s.id),raw);return st;}
function text(x,max=8000){if(typeof x!=='string'||!x.trim()||x.length>max)fail(400,'请填写有效内容（不要留空或过长）');return x.trim();}
function summary(x,required){if(!x||typeof x!=='object'){if(required)fail(400,'请填写三项总结');x={};}return Object.fromEntries(['past','present','future'].map(k=>[k,required?text(x[k],4000):typeof x[k]==='string'?x[k].slice(0,4000):'']));}
async function body(r){const raw=await r.text();if(enc.encode(raw).length>256000)fail(413,'内容太长');try{const v=JSON.parse(raw||'{}');if(!v||typeof v!=='object'||Array.isArray(v))throw Error();return v;}catch{fail(400,'请求格式不正确');}}
const csvCell=v=>{let x=typeof v==='object'&&v!==null?JSON.stringify(v):String(v??'');if(/^[\s]*[=+\-@]/.test(x))x="'"+x;return '"'+x.replaceAll('"','""')+'"';};
const csv=(h,rows)=>'\ufeff'+[h,...rows].map(r=>r.map(csvCell).join(',')).join('\r\n');
const dl=(name,content,type)=>new Response(content,{headers:{...headers,'Content-Type':type,'Content-Disposition':`attachment; filename="${name}"`}});
const append=(t,role,content,rid,status='ok')=>{const m={id:uid(),role,content,created:now(),request_id:rid,status};t.messages.push(m);return m;};
export async function handle(r,env,kv){try{
 const p=new URL(r.url).pathname.replace(/\/$/,''),m=r.method;
 const ready=!!kv&&typeof kv.get==='function'&&typeof kv.put==='function';
 if(p==='/api/health'&&m==='GET'){let storage=false;if(ready){try{await kv.get('nature_v11_health');storage=true;}catch{}}return json({ok:storage,version:'1.2.0',classCodeConfigured:!!env.CLASS_CODE,historyAvailable:typeof kv?.list==='function',storage:storage?'ready':'not_bound_or_unavailable',adminConfigured:!!env.ADMIN_PASSWORD,mode:env.AI_MODE==='mock'?'mock':'live',cozeConfigured:!!(env.COZE_BOT_A&&env.COZE_BOT_B&&(env.COZE_TOKEN||env.AI_TOKEN||(env.AI_TOKEN_A&&env.AI_TOKEN_B)))},storage?200:503);}
 if(p==='/api/roster'&&m==='GET')return json({classCodeRequired:true,configured:!!env.CLASS_CODE});
 if(p==='/api/roster'&&m==='POST'){const b=await body(r);if(!env.CLASS_CODE)fail(503,'教师尚未配置课堂口令 CLASS_CODE');if(!safeEq(b.classCode,env.CLASS_CODE))fail(403,'课堂口令不正确');return json({students:roster.map(({id,name})=>({id,name}))});}
 if(!ready)fail(503,'教师尚未绑定云端存储 NATURE_KV，请联系老师');
 if(p==='/api/login'&&m==='POST'){const b=await body(r),s=students.get(b.id);if(!s||s.id.startsWith('TEST_'))fail(400,'请选择姓名');if(!env.CLASS_CODE)fail(503,'教师尚未配置课堂口令 CLASS_CODE');if(!safeEq(b.classCode,env.CLASS_CODE))fail(403,'课堂口令不正确');return json({token:await issue(s,env),state:await load(kv,s)});}
 if(p.startsWith('/api/admin/')){
   if(!env.ADMIN_PASSWORD)fail(503,'请先设置 ADMIN_PASSWORD');if(!safeEq(bearer(r),env.ADMIN_PASSWORD))fail(401,'教师密码不正确');if(p==='/api/admin/test'&&m==='POST'){const b=await body(r),s=testRoster.find(x=>x.id===b.id);if(!s)fail(400,'无效测试编号');let st=await load(kv,s);if(b.reset){const oldRevision=st.revision;st=fresh(s);st.revision=oldRevision;await commit(kv,s,st,'test_reset');}return json({token:await issue(s,env),state:st});}
   if(p==='/api/admin/history'&&m==='GET'){const id=new URL(r.url).searchParams.get('id');if(!students.has(id))fail(400,'学生编号不正确');if(typeof kv.list!=='function')fail(503,'当前存储不支持列出备份');let keys=[],cursor;do{const result=await kv.list({prefix:backupPrefix(id),limit:256,...(cursor?{cursor}:{})});keys.push(...result.keys.map(x=>x.key));if(result.complete||!result.cursor||result.cursor===cursor)break;cursor=result.cursor;}while(keys.length<10000);return json({keys:keys.sort().reverse(),truncated:keys.length>=10000});}
   if(p==='/api/admin/snapshot'&&m==='GET'){const key=new URL(r.url).searchParams.get('key');if(!/^nature_v11_backup_[A-Z0-9_]+_\d{7}_[a-zA-Z0-9]+$/.test(key||''))fail(400,'备份编号不正确');const snapshot=await get(kv,key);if(!snapshot)fail(404,'备份暂不可见');return json(snapshot);}
   if(p==='/api/admin/restore'&&m==='POST'){const b=await body(r),s=students.get(b.id);if(!s||typeof b.key!=='string'||!b.key.startsWith(backupPrefix(s.id)))fail(400,'备份不属于该学生');const old=await get(kv,b.key),current=await load(kv,s,false);if(!old||old.student.id!==s.id)fail(404,'找不到备份');if(b.revision!==current.revision)fail(409,'记录已更新，请刷新后再恢复');await commit(kv,s,current,'before_restore');old.revision=Math.max(current.revision,old.revision);return json(await commit(kv,s,old,'teacher_restore'));}
   if(m!=='GET')fail(405,'不支持此操作');
   const data=await Promise.all(roster.map(async s=>({...s,...await load(kv,s)})));
   if(p==='/api/admin/data')return json({students:data});
   if(p==='/api/admin/export.json')return dl('nature-research.json',JSON.stringify({exportedAt:now(),students:data},null,2),'application/json; charset=utf-8');
   if(p==='/api/admin/tasks.csv')return dl('nature-tasks.csv',csv(['学生编号','姓名','组别','任务','原始答案','原始提交时间','总结解锁AI消息ID','AI总结原文','学生总结-过去','学生总结-现在','学生总结-未来','完成时间','未提交原稿','未提交总结草稿','学生消息数','AI回复数'],data.flatMap(s=>s.tasks.map(t=>[s.id,s.name,s.group,t.key,t.initial,t.initialAt,t.summarySource?.messageId,t.summarySource?.content,t.summary?.past,t.summary?.present,t.summary?.future,t.completedAt,t.draft,t.summaryDraft,t.messages.filter(x=>x.role==='user').length,t.messages.filter(x=>x.role==='assistant').length]))),'text/csv; charset=utf-8');
   if(p==='/api/admin/messages.csv')return dl('nature-dialogues.csv',csv(['学生编号','姓名','组别','任务','消息编号','角色','内容','时间','请求编号','状态'],data.flatMap(s=>s.tasks.flatMap(t=>t.messages.map(x=>[s.id,s.name,s.group,t.key,x.id,x.role,x.content,x.created,x.request_id,x.status])))),'text/csv; charset=utf-8');
   fail(404,'未找到接口');
 }
 if(p==='/api/state'&&m==='GET')return json(await load(kv,await auth(r,env),true,r.headers.get('x-nature-checkpoint')));
 if(p.startsWith('/api/task/')&&m==='POST'){
   const s=await auth(r,env),b=await body(r),[, , ,k,action]=p.split('/'),st=await load(kv,s,true,b.checkpoint),t=st.tasks.find(t=>t.key===k);
   if(t&&action==='initial'&&t.initial!==null&&typeof b.text==='string'&&t.initial===b.text.trim())return json(st);
   if(t&&action==='complete'&&t.completedAt&&t.summary&&JSON.stringify(t.summary)===JSON.stringify(b.summary))return json(st);
   if(t&&action==='chat'&&t.messages.some(x=>x.request_id===b.requestId&&x.role==='assistant')&&t.messages.some(x=>x.request_id===b.requestId&&x.role==='user'&&x.content===String(b.text).trim()))return json(st);
   if(!t||st.current!==k)fail(409,'请按顺序完成当前任务，必要时重新登录');
   if(b.revision!==st.revision)fail(409,'学习记录正在同步或已更新，请稍后重试或重新登录');
   const pending=t.messages.find(x=>x.status==='pending'&&Date.now()-Date.parse(x.attemptAt||x.created)<90000);
   if(pending)fail(409,'正在处理上一条消息，请稍后重试');
   if(action==='draft'){
     let d={revision:st.revision};if(t.initial===null){if(typeof b.text!=='string'||b.text.length>8000)fail(400,'内容不正确');d.text=b.text;}else if(t.summarySource)d.summary=summary(b.summary,false);else fail(409,'总结尚未解锁');await kv.put(draftKey(s.id,k),JSON.stringify(d));return json({ok:true,revision:st.revision});
   }
   if(action==='initial'){
     if(t.initial!==null)fail(409,'原始答案已经提交，不可修改');t.initial=text(b.text);t.initialAt=now();t.draft='';if(!t.chat)t.completedAt=now();return json(await commit(kv,s,st,'initial'));
   }
   if(t.initial===null||!t.chat)fail(409,'请先提交原始答案');
   if(action==='complete'){if(!t.summarySource)fail(409,'请先和智能体交流，等它给出完整总结');t.summary=summary(b.summary,true);t.summaryDraft=null;t.completedAt=now();return json(await commit(kv,s,st,'complete'));}
   if(action==='chat'){
     const msg=text(b.text,4000),rid=typeof b.requestId==='string'&&/^[a-zA-Z0-9-]{8,80}$/.test(b.requestId)?b.requestId:uid();
     const existing=t.messages.filter(x=>x.request_id===rid);if(existing.some(x=>x.role==='assistant'))return json(st);if(existing.length&&existing[0].content!==msg)fail(409,'请求编号已使用');
     let u=existing.find(x=>x.role==='user');if(!u)u=append(t,'user',msg,rid,'pending');else {u.status='pending';u.attemptAt=now();}
     const history=t.messages.filter(x=>x.id!==u.id&&x.status==='ok').map(x=>({role:x.role,content:x.content}));const prior=st.tasks.filter(x=>x.completedAt).map(x=>({task:x.key,initial:x.initial,summary:x.summary}));
     await commit(kv,s,st,'chat_pending');
     let answer;try{answer=await reply({env,group:s.group,studentId:s.id,task:t,initial:t.initial,history,userText:msg,prior});}catch(e){u.status='failed';await commit(kv,s,st,'chat_failed');return json({...st,chatError:e.message||'AI 暂时无法回复'});}
     const a=append(t,'assistant',answer,rid);u.status='ok';const parsed=parseSummary(answer);if(parsed)t.summarySource={messageId:a.id,content:answer,parsed,detectedAt:now()};return json(await commit(kv,s,st,'chat_answer'));
   }
   fail(404,'未找到操作');
 }
 fail(404,'未找到接口');
 }catch(e){if(!e.status)console.error('Nature API error:',e.name);return json({error:e.status?e.message:'云端数据服务暂时出错，请联系老师'},e.status||500);}}
