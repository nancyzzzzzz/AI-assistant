import {roster,testRoster,sequence,taskInfo,directions,stageLabel} from './model.mjs';
import {reply,summarizeFinal} from './ai.mjs';
const allStudents=[...roster,...testRoster],students=new Map(allStudents.map(s=>[s.id,s]));
const now=()=>new Date().toISOString(),uid=()=>crypto.randomUUID().replaceAll('-','');
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const headers={'Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...headers,'Content-Type':'application/json; charset=utf-8'}});
const bearer=r=>(r.headers.get('authorization')||'').replace(/^Bearer /,'');
const enc=new TextEncoder();
function safeEq(a,b){if(typeof a!=='string'||typeof b!=='string')return false;let d=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)d|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return d===0;}
async function sign(s,env){const secret=env.SESSION_SECRET||env.ADMIN_PASSWORD;if(!secret)fail(503,'请先配置教师后台密码 ADMIN_PASSWORD');const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(s))),b=>b.toString(16).padStart(2,'0')).join('');}
const isTestStudent=s=>!!s.teacherOnly||s.id.startsWith('TEST_');
const waitingForFinal=(s,t)=>!isTestStudent(s)&&Date.now()<Date.parse(t.unlockAt||'9999-01-01');
async function issue(s,env){const p=`${s.id}.${Date.now()+7*86400000}.${uid()}${s.teacherOnly?'.teacher':''}`;return `${p}.${await sign(p,env)}`;}
async function auth(r,env){const p=bearer(r).split('.'),s=students.get(p[0]),testOnly=!!s?.teacherOnly;if(!s||p.length!==(testOnly?5:4)||(testOnly&&p[3]!=='teacher')||(!testOnly&&p[3]==='teacher')||!/^[0-9]{13}$/.test(p[1])||Number(p[1])<Date.now()||!safeEq(p.at(-1),await sign(p.slice(0,-1).join('.'),env)))fail(401,'请重新选择姓名');return s;}
function teacher(r,env){if(!env.ADMIN_PASSWORD)fail(503,'请先设置 ADMIN_PASSWORD');if(!safeEq(bearer(r),env.ADMIN_PASSWORD))fail(401,'教师密码不正确');}
const keyOf=id=>`nature_v2_student_${id}`,backupPrefix=id=>`nature_v2_backup_${id}_`;
const fresh=s=>({revision:0,student:{id:s.id,name:s.name,group:s.group,test:!!s.teacherOnly||s.id.startsWith('TEST_')},exploration:{category:null,categoryTitle:null,item:null,itemTitle:null,topic:'',knowledge:null,completedAt:null,messages:[]},tasks:sequence(s.group).map(k=>({...taskInfo(s.group,k),initial:null,initialAt:null,initialDraft:'',direction:null,finalAnswer:null,finalDraft:'',startedAt:null,unlockAt:null,completedAt:null,versions:[],messages:[]})),current: 'EXPLORE',currentStageLabel:'自然主题探索'});
async function get(store,k){const x=await store.get(k);return x==null?null:typeof x==='string'?JSON.parse(x):x;}
async function load(store,s){const st=await get(store,keyOf(s.id))||fresh(s);st.student={id:s.id,name:s.name,group:s.group,test:!!s.teacherOnly||s.id.startsWith('TEST_')};for(const t of st.tasks){const info=taskInfo(s.group,t.key);Object.assign(t,{title:info.title,prompt:info.prompt,input:info.input,finalLabel:info.finalLabel,chat:info.chat,letter:info.letter});t.versions??=[];t.messages??=[];}st.exploration??=fresh(s).exploration;st.current=st.exploration.completedAt?(st.tasks.find(t=>!t.completedAt)?.key||null):'EXPLORE';st.currentStageLabel=stageLabel(s.group,st.current);return st;}
async function commit(store,s,st,kind){st.current=st.exploration.completedAt?(st.tasks.find(t=>!t.completedAt)?.key||null):'EXPLORE';st.currentStageLabel=stageLabel(s.group,st.current);st.revision=(st.revision||0)+1;st.updatedAt=now();st.lastAction=kind;st.checkpoint=backupPrefix(s.id)+String(st.revision).padStart(7,'0')+'_'+uid();const raw=JSON.stringify(st);if(enc.encode(raw).length>20*1024*1024)fail(413,'记录过长，请联系老师导出');await store.put(st.checkpoint,raw);await store.put(keyOf(s.id),raw);return st;}
async function body(r){const raw=await r.text();if(enc.encode(raw).length>256000)fail(413,'内容太长');try{const x=JSON.parse(raw||'{}');if(!x||typeof x!=='object'||Array.isArray(x))throw Error();return x;}catch{fail(400,'请求格式不正确');}}
function text(x,max=8000){if(typeof x!=='string'||!x.trim()||x.length>max)fail(400,'请填写有效内容');return x.trim();}
function questionSet(value,required=true){
 if(!value||typeof value!=='object'||Array.isArray(value))fail(400,'请分别填写两个方面的研究问题');
 return Object.fromEntries(directions.map(d=>[d,required?text(value[d],2400):typeof value[d]==='string'?value[d].slice(0,2400):'']));
}
const questionText=q=>directions.map(d=>d+'：'+q[d]).join('\n');
const groupName=s=>s.group==='A'?'对照组':'实验组';
const csvCell=v=>{let x=typeof v==='object'&&v!==null?JSON.stringify(v):String(v??'');if(/^[\s]*[=+\-@]/.test(x))x="'"+x;return '"'+x.replaceAll('"','""')+'"';};
const csv=(h,rows)=>'\ufeff'+[h,...rows].map(r=>r.map(csvCell).join(',')).join('\r\n');
const dl=(name,content,type)=>new Response(content,{headers:{...headers,'Content-Type':type,'Content-Disposition':`attachment; filename="${name}"`}});
const append=(arr,role,content,rid)=>{const m={id:uid(),role,content,created:now(),request_id:rid,status:'ok'};arr.push(m);return m;};
function designOriginal(input){
 const overview=text(input.overview,3500),records=text(input.records,3500);
 const image=input.image??'';
 if(typeof image!=='string'||image.length>220000||(image&&!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(image)))fail(400,'请选择有效的记录表图片');
 const note=typeof input.note==='string'?input.note.trim().slice(0,500):'';
 return {overview,records,image,note,text:'总体实验设计\n'+overview+'\n\n实验需要记录的内容\n'+records};
}
function designResearch(st){
 const question=st.tasks.find(t=>t.key==='W');
 if(!question?.completedAt||!question.finalAnswer)fail(409,'请先确认最终研究问题');
 const knowledge=st.tasks.find(t=>t.key==='K'&&t.completedAt);
 const {itemTitle,categoryTitle,topic,knowledge:article}=st.exploration;
 const questions=question.finalQuestions?questionSet(question.finalQuestions,false):null;
 return {finalQuestion:questions?questionText(questions):question.finalAnswer,direction:questions?directions:directions.includes(question.direction)?question.direction:null,questions,object:itemTitle,
  category:categoryTitle,topic,encyclopediaKnowledge:article,studentKnowledge:knowledge?.finalAnswer??knowledge?.initial??null};
}
function archiveDesignConversation(st,question,value){
 const previous=question.versions.at(-1);
 const design=st.tasks.find(t=>t.key==='D');
 if(!previous||!design||design.initial===null)return;
 if(previous.finalAnswer===value&&(previous.direction??null)===(question.direction??null))return;
 design.versions.push({reason:'research_question_changed',updatedAt:now(),
  researchQuestion:previous.finalAnswer,researchDirection:previous.direction??null,researchQuestions:previous.finalQuestions??null,messages:design.messages});
 design.messages=[];design.startedAt=now();design.unlockAt=new Date(Date.now()+15*60*1000).toISOString();
}
function active(st,k){const t=st.tasks.find(x=>x.key===k);if(!t)fail(404,'未找到学习阶段');if(st.current!==k)fail(409,'请按学习顺序完成当前阶段');return t;}
async function allData(store,includeTests=true){const list=includeTests?allStudents:roster;return Promise.all(list.map(async s=>({...s,test:!!s.teacherOnly||s.id.startsWith('TEST_'),...await load(store,s)})));}
async function clearStudent(store,s){const st=fresh(s);await store.put(keyOf(s.id),JSON.stringify(st));if(typeof store.list==='function'&&typeof store.delete==='function'){let cursor;do{const page=await store.list({prefix:backupPrefix(s.id),limit:256,...(cursor?{cursor}:{})});for(const item of page.keys)await store.delete(item.key);if(page.complete||!page.cursor||page.cursor===cursor)break;cursor=page.cursor;}while(true);}return st;}
export async function handle(r,env,store){try{
 const p=new URL(r.url).pathname.replace(/\/$/,''),m=r.method,ready=!!store&&typeof store.get==='function'&&typeof store.put==='function';
 if(p==='/api/health'&&m==='GET'){let ok=false;if(ready){try{const probe='nature_v2_health';if(await store.get(probe)!=='ready'){await store.put(probe,'ready');}ok=(await store.get(probe))==='ready';}catch{}}return json({ok,version:'2.0.0',storageType:'blob',storage:ok?'ready':'blob_unavailable',adminConfigured:!!env.ADMIN_PASSWORD,cozeConfigured:!!((env.COZE_TOKEN||env.AI_TOKEN||env.AI_TOKEN_A)&&new Set([env.COZE_BOT_EXPLORER,env.COZE_BOT_QUESTION,env.COZE_BOT_DESIGN].filter(Boolean)).size===3),mode:env.AI_MODE==='mock'?'mock':'live'},ok?200:503);}
 if(p==='/api/roster'&&m==='GET')return json({students:roster.map(({id,name})=>({id,name}))});
 if(!ready)fail(503,'云端存储不可用，请教师检查部署配置');
 if(p==='/api/login'&&m==='POST'){const b=await body(r),s=students.get(b.id);if(!s||s.teacherOnly||s.id.startsWith('TEST_'))fail(400,'请选择学生名单中的姓名');return json({token:await issue(s,env),state:await load(store,s)});}
 if(p.startsWith('/api/admin/')){teacher(r,env);
  if(p==='/api/admin/summary-check'&&m==='POST'){
   teacher(r,env);
   const samples={K:{text:'嗯，我以前见过绿豆发芽。对了，是在湿纸巾上看到的。'},W:{questions:{'预见性研究':'我就是想看看瓢虫是不是在固定的地方更多。','不可预测性研究':'嗯，每次发现的瓢虫数量会不会不一样？'}},D:{text:'我最后要画个表格比较不同地点。嗯，我先查资料，然后去观察瓢虫所在的环境。还要记录，有瓢虫数量和蚜虫数量。对了，观察的时候我也要看有没有植物，测一下温度，再都写在表格里。'},L:{text:'我学会用表格记数量了。以前我只看哪个地方虫子多，现在知道还得记下温度。我还想看看下雨后会怎样。'}};
   const results=await Promise.all(Object.entries(samples).map(async ([stage,original])=>{try{const x=await summarizeFinal({env,stage,original});const summary=stage==='W'?{questions:questionSet(x.questions)}:{text:text(x.text)};return {stage,ok:true,original,summary};}catch(e){return {stage,ok:false,error:e.message||'整理失败'};}}));
   return json({mode:env.AI_MODE==='mock'?'mock':'live',model:env.SUMMARY_MODEL||null,results});
  }
  if(p==='/api/admin/ai-check'&&m==='POST'){
   const checks=[['explorer','蚯蚓生活在什么环境中？'],['W','请检查这两个研究问题是否清楚。'],['D','请提示我怎样设计公平的观察实验。']];
   const questions={'预见性研究':'能否预测蚯蚓出现的位置？','不可预测性研究':'蚯蚓出现的时间是否有不确定性？'};
   const results=await Promise.all(checks.map(async ([stage,userText])=>{try{
    const answer=await reply({env,studentId:'teacher-diagnostic',stage,task:stage==='W'?{initialQuestions:questions}:undefined,research:stage==='D'?{finalQuestion:questionText(questions),questions,object:'蚯蚓',direction:directions}:undefined,exploration:{topic:'蚯蚓',itemTitle:'蚯蚓'},userText});
    return {stage,ok:true,answer:answer.slice(0,120)};
   }catch(e){return {stage,ok:false,error:e.message||'智能体暂时无法回复'};}}));
   return json({mode:env.AI_MODE==='mock'?'mock':'live',results});
  }
  if(p==='/api/admin/test'&&m==='POST'){const b=await body(r),s=testRoster.find(x=>x.id===b.id);if(!s)fail(400,'无效测试账号');let st=await load(store,s);if(b.reset)st=await clearStudent(store,s);return json({token:await issue(s,env),state:st});}
  if(p==='/api/admin/clear'&&m==='POST'){const b=await body(r);if(b.scope==='tests'){if(b.confirm!=='CLEAR TEST DATA')fail(400,'确认文本不正确');for(const s of testRoster)await clearStudent(store,s);return json({ok:true,scope:'tests'});}if(b.scope==='all'){if(b.confirm!=='CLEAR ALL DATA')fail(400,'确认文本不正确');for(const s of allStudents)await clearStudent(store,s);return json({ok:true,scope:'all'});}fail(400,'请选择清除范围');}
  if(p==='/api/admin/data'&&m==='GET'){const data=await allData(store,true);return json({students:data});}
  if(p==='/api/admin/export.json'&&m==='GET'){const data=await allData(store,true);return dl('nature-research-v2.json',JSON.stringify({exportedAt:now(),students:data},null,2),'application/json; charset=utf-8');}
  if(p==='/api/admin/tasks.csv'&&m==='GET'){
   const data=await allData(store,true);
   const textAnswer=value=>value?.text||Object.entries(value?.questions||{}).map(([label,text])=>label+'：'+text).join('\n');
   const rows=data.flatMap(s=>s.tasks.map(t=>[
    s.id,s.name,groupName(s),s.exploration?.categoryTitle,s.exploration?.itemTitle,s.exploration?.topic,t.title,
    t.initial,t.initialRecords,textAnswer(t.finalReview?.original),t.finalAnswer||textAnswer(t.finalReview?.summary),
    t.finalReview?.original?.image?'有':'',t.finalReview?.original?.note,t.finalReview?.confirmedAt,t.completedAt
   ]));
   return dl('nature-research-v2.csv',enc.encode(csv(['学生编号','姓名','组别','探索分类','探索对象','研究主题','阶段','初步输入','初步实验记录构思','学生最终原文','整理后确认成果','实验辅助图片','辅助材料备注','确认时间','完成时间'],rows)),'text/csv; charset=utf-8');
  }
  if(p==='/api/admin/messages.csv'&&m==='GET'){
   const data=await allData(store,true);
   const rows=data.flatMap(s=>{
    const messages=(items,area,assistant)=>(items||[]).map(x=>[s.id,s.name,groupName(s),area,x.role==='user'?'学生':assistant,x.content,x.created]);
    return [...messages(s.exploration?.messages,'自然百科','自然小侦探'),...s.tasks.flatMap(t=>messages(t.messages,t.title,'自然小问号'))];
   });
   return dl('nature-dialogues-v2.csv',enc.encode(csv(['学生编号','姓名','组别','阶段','发言人','对话内容','时间'],rows)),'text/csv; charset=utf-8');
  }
  fail(404,'未找到教师接口');
 }
 if(p==='/api/state'&&m==='GET'){const s=await auth(r,env);return json(await load(store,s));}
 if(p==='/api/exploration'&&m==='POST'){const s=await auth(r,env),b=await body(r),st=await load(store,s);if(typeof b.revision==='number'&&b.revision!==st.revision)fail(409,'学习记录已在其他页面更新，请刷新后继续');const next={category:text(b.category,80),categoryTitle:text(b.categoryTitle,100),item:text(b.item,80),itemTitle:text(b.itemTitle,100),topic:text(b.topic,1000),knowledge:typeof b.knowledge==='string'?b.knowledge.slice(0,8000):''};
 if(st.exploration.completedAt){if(!b.revise)fail(409,'请通过返回主题入口修改');if(st.exploration.item===next.item&&st.exploration.category===next.category&&st.exploration.topic===next.topic)return json(st);
 const {versions=[],...previous}=st.exploration;
 const archived={...previous,updatedAt:now(),reason:'topic_revision'};
 st.exploration={...st.exploration,messages:[],versions:[...versions,archived]};
 st.tasks=fresh(s).tasks.map((t,i)=>({...t,versions:[...(st.tasks[i].versions||[]),{...st.tasks[i],versions:undefined,reason:'topic_revision',updatedAt:now(),previousTopic:previous.topic}]}));
 }st.exploration={...st.exploration,...next,completedAt:now()};return json(await commit(store,s,st,b.revise?'topic_revision':'exploration_complete'));}
 if(p==='/api/exploration/chat'&&m==='POST'){const s=await auth(r,env),b=await body(r),st=await load(store,s);if(typeof b.revision==='number'&&b.revision!==st.revision)fail(409,'学习记录已在其他页面更新，请刷新后继续');const msg=text(b.text,4000),rid=typeof b.requestId==='string'?b.requestId:uid();const prior=st.exploration.messages;const old=prior.find(x=>x.request_id===rid&&x.role==='assistant');if(old)return json({state:st,answer:old.content});const user=append(prior,'user',msg,rid);let answer;try{answer=await reply({env,studentId:s.id,stage:'explorer',history:prior.slice(0,-1).filter(x=>x.status!=='failed'),exploration:{...st.exploration,categoryTitle:b.categoryTitle||'',itemTitle:b.itemTitle||'',topic:b.topic||'',currentArticle:b.currentArticle||''},userText:msg,prior:[]});}catch(e){user.status='failed';user.error=e.message||'智能体暂时无法回复';await commit(store,s,st,'explorer_chat_failed');return json({state:st,chatError:user.error});}append(prior,'assistant',answer,rid);await commit(store,s,st,'explorer_chat');return json({state:st,answer});}
 if(p.startsWith('/api/task/')&&m==='POST'){const s=await auth(r,env),b=await body(r),parts=p.split('/'),k=parts[3],action=parts[4],st=await load(store,s);if(typeof b.revision==='number'&&b.revision!==st.revision)fail(409,'学习记录已在其他页面更新，请刷新后继续');if(!st.exploration.completedAt)fail(409,'请先完成自然主题探索');const t=st.tasks.find(x=>x.key===k);if(!t)fail(404,'未找到学习阶段');
  if(action==='revise'){const index=st.tasks.indexOf(t),currentIndex=st.tasks.findIndex(x=>!x.completedAt);if(!t.completedAt||index!==currentIndex-1)fail(409,'只能返回上一阶段修改');t.versions.push({initial:t.initial,finalAnswer:t.finalAnswer,initialQuestions:t.initialQuestions,finalQuestions:t.finalQuestions,finalReview:t.finalReview,reviewAttempts:t.reviewAttempts,direction:t.direction,updatedAt:now(),reason:'student_revision'});if(t.chat){t.finalDraft=t.finalReview?.original?.text||t.finalAnswer||t.finalDraft;t.finalDraftQuestions=t.finalReview?.original?.questions||t.finalQuestions||t.finalDraftQuestions;t.finalQuestions=null;t.finalAnswer=null;t.finalReview=null;if(k==='W'){t.startedAt=now();t.unlockAt=new Date(Date.now()+15*60*1000).toISOString();}}else{t.initialDraft=t.finalReview?.original?.text||t.initial||t.initialDraft;t.initial=null;t.initialAt=null;t.finalAnswer=null;t.finalReview=null;}t.pendingReview=null;t.reviewAttempts=[];t.completedAt=null;return json(await commit(store,s,st,'revise_previous'));}
  if(st.current!==k)fail(409,'请按学习顺序完成当前阶段');
  if(action==='draft'){const field=b.field==='final'?'finalDraft':'initialDraft';if(field==='finalDraft'&&waitingForFinal(s,t))fail(403,'15分钟对话时间尚未结束');if(k==='W'&&b.questions){t[field+'Questions']=questionSet(b.questions,false);}else t[field]=typeof b.text==='string'?b.text.slice(0,8000):'';if(k==='D'&&field==='initialDraft'&&typeof b.records==='string')t.initialDraftRecords=b.records.slice(0,8000);await store.put(keyOf(s.id),JSON.stringify(st));return json({ok:true});}
  if(action==='initial'){if(!t.chat)fail(409,'请先整理并确认本阶段成果');if(t.initial!==null)fail(409,'初步想法已经提交');if(k==='W'){t.initialQuestions=questionSet(b.questions);t.initial=questionText(t.initialQuestions);t.initialDraftQuestions=null;}else {t.initial=text(b.text);if(k==='D'){t.initialRecords=typeof b.records==='string'?b.records.trim().slice(0,8000):'';t.initialDraftRecords='';}}t.initialAt=now();t.startedAt=now();t.unlockAt=new Date(Date.now()+15*60*1000).toISOString();return json(await commit(store,s,st,'initial'));}
  if(action==='initial-edit'){
   if(!t.chat||t.initial===null||t.pendingReview)fail(409,'当前不能修改初步想法');
   const questions=k==='W'?questionSet(b.questions):null;
   const value=questions?questionText(questions):text(b.text);
   const records=k==='D'&&typeof b.records==='string'?b.records.trim().slice(0,8000):t.initialRecords;
   if(value===t.initial&&records===t.initialRecords)return json(st);
   t.versions.push({initial:t.initial,initialRecords:t.initialRecords,initialQuestions:t.initialQuestions,updatedAt:now(),reason:'initial_edit'});
   t.initial=value;
   if(k==='D')t.initialRecords=records;
   if(questions){t.initialQuestions=questions;t.direction=null;}
   return json(await commit(store,s,st,'initial_edit'));
  }
  if(action==='direction'){if(k==='W'&&t.initialQuestions)fail(409,'两个方面都需要研究，无需选择单一方向');if(!t.chat||t.initial===null)fail(409,'请先提交初步想法');if(!['预见性研究','不可预测性研究'].includes(b.direction))fail(400,'研究类型不正确');t.direction=b.direction;return json(await commit(store,s,st,'direction'));}
  if(action==='summary-edit'){if(!t.pendingReview)fail(409,'没有待确认的成果');t.pendingReview=null;return json(await commit(store,s,st,'summary_edit'));}
  if(action==='summary'){
   if(t.chat&&t.initial===null)fail(409,'请先完成本阶段学习');
   if(t.chat&&waitingForFinal(s,t))fail(403,'对话时间尚未达到15分钟');
   const original=k==='W'?{questions:questionSet(b.questions)}:k==='D'&&Object.hasOwn(b,'overview')?designOriginal(b):{text:text(b.text)};
   const review={id:uid(),original,status:'pending',source:'general-model',model:env.SUMMARY_MODEL||null,stage:k,createdAt:now()};
   t.reviewAttempts??=[];t.reviewAttempts.push(review);t.pendingReview=review;
   if(k==='W')t.finalDraftQuestions=original.questions;else if(t.chat){t.finalDraft=original.text;if(k==='D')t.designDraft=original;}else t.initialDraft=original.text;
   await commit(store,s,st,'summary_requested');
   let summary,error;
   try{const value=await summarizeFinal({env,studentId:s.id,stage:k,original:k==='D'?{text:original.text}:original});summary=k==='W'?{questions:questionSet(value.questions)}:{text:text(value.text)};}catch(e){const reason=String(e.message||'');const safe=/^(独立文字整理模型尚未配置|独立文字整理服务地址必须使用 HTTPS|独立文字整理服务请求失败（HTTP \d{3}(?: \/ [a-zA-Z0-9_.-]{1,80})?）|模型返回格式不正确|独立模型请求超时|独立模型网络连接失败|独立模型未返回文字|整理结果不是实验设计|请分别填写两个方面的研究问题|请填写有效内容)/.test(reason)?reason.slice(0,180):'模型未返回有效成果';error=s.teacherOnly||s.id.startsWith('TEST_')?safe:'成果整理暂未成功，请重试或联系老师。';}
   const latest=await load(store,s),task=active(latest,k);
   if(task.pendingReview?.id!==review.id)fail(409,'成果已更新，请刷新页面');
   const saved=task.reviewAttempts.find(x=>x.id===review.id);Object.assign(saved,{status:error?'failed':'ready',summary:summary??null,error:error??null,generatedAt:now()});task.pendingReview=saved;
   return json(await commit(store,s,latest,error?'summary_failed':'summary_ready'));
  }
  if(action==='confirm-summary'){
   const review=t.pendingReview;
   if(!review||review.source!=='general-model'||review.stage!==k||review.status!=='ready'||review.id!==b.reviewId)fail(409,'请先确认有效的整理结果');
   if(t.chat&&waitingForFinal(s,t))fail(403,'倒计时尚未结束');
   const questions=k==='W'?questionSet(review.summary.questions):null,value=questions?questionText(questions):text(review.summary.text);
   if(k==='W'){archiveDesignConversation(st,t,value);t.finalQuestions=questions;t.finalDraftQuestions=null;t.direction=null;}
   if(!t.chat){t.initial=review.original.text;t.initialAt=review.createdAt;t.initialDraft='';}
   t.finalAnswer=value;t.finalDraft='';t.completedAt=now();t.finalReview={...review,status:'confirmed',confirmedAt:t.completedAt};const attempt=t.reviewAttempts?.find(x=>x.id===review.id);if(attempt)Object.assign(attempt,{status:'confirmed',confirmedAt:t.completedAt});t.pendingReview=null;
   return json(await commit(store,s,st,'summary_confirmed'));
  }
  if(action==='final'){if(t.pendingReview)fail(409,'请先确认整理结果');if(!t.chat||t.initial===null)fail(409,'请先提交初步想法');if(waitingForFinal(s,t))fail(403,'对话时间尚未达到15分钟，暂不能提交最终成果');const questions=k==='W'?questionSet(b.questions):null;const value=questions?questionText(questions):text(b.text);if(k==='W')archiveDesignConversation(st,t,value);if(questions){t.finalQuestions=questions;t.finalDraftQuestions=null;t.direction=null;}if(t.finalAnswer!==null)t.versions.push({initial:t.initial,finalAnswer:t.finalAnswer,updatedAt:now(),reason:'replacement'});t.finalAnswer=value;t.finalDraft='';t.completedAt=now();return json(await commit(store,s,st,'final'));}
  if(action==='chat'){
   if(!t.chat||t.initial===null||t.completedAt)fail(409,'当前阶段暂不能继续对话');
   const research=k==='D'?designResearch(st):undefined;
   const msg=text(b.text,4000),rid=typeof b.requestId==='string'?b.requestId:uid();
   const existing=t.messages.find(x=>x.request_id===rid&&x.role==='assistant');
   if(existing)return json(st);
   const history=t.messages.filter(x=>x.status!=='failed');
   const prior=st.tasks.filter(x=>x.completedAt).map(x=>({stage:x.key,initial:x.chat?x.initial:(x.finalAnswer??x.initial),finalAnswer:x.finalAnswer}));
   let answer,chatError;
   try{answer=await reply({env,studentId:s.id,stage:k,task:t,history,prior,research,exploration:st.exploration,userText:msg});}
   catch(e){chatError=e.message||'智能体暂时无法回复';}
   const latest=await load(store,s);
   if(latest.revision!==st.revision||latest.current!==k)fail(409,'学习记录已在其他页面更新，请刷新后继续');
   const messages=active(latest,k).messages;
   const user=append(messages,'user',msg,rid);
   if(chatError){user.status='failed';user.error=chatError;return json({...await commit(store,s,latest,'chat_failed'),chatError});}
   append(messages,'assistant',answer,rid);
   return json(await commit(store,s,latest,'chat'));
  }
  fail(404,'未知操作');
 }
 fail(404,'未找到接口');
 }catch(e){if(!e.status)console.error('Nature API error:',e.name);return json({error:e.status?e.message:'云端数据服务暂时出错，请联系老师'},e.status||500);}}
