import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dispatch} from '../lib/bridge.mjs';
import {blobAdapter,ROOT} from '../lib/blob.mjs';
const objects=new Map();
const fake={
 async get(k){return objects.get(k)??null;},
 async set(k,v){objects.set(k,v);},
 async delete(k){objects.delete(k);},
 async list({prefix='',cursor}={}){const all=[...objects.keys()].filter(k=>k.startsWith(prefix)).sort();const start=cursor?Math.max(0,all.indexOf(cursor)+1):0;const keys=all.slice(start,start+200);return {blobs:keys.map(key=>({key})),cursor:all.length>start+200?keys.at(-1):null};}
};
const store=blobAdapter(fake);
const env={AI_MODE:'mock',ADMIN_PASSWORD:'test-secret',SESSION_SECRET:'test-session-secret'};
async function req(path,data,token,status=200){const r=await dispatch({url:'/express'+path,method:data===undefined?'GET':'POST',headers:{...(token?{Authorization:'Bearer '+token}:{}),'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)},env,store);assert.equal(r.status,status,`${path}: expected ${status}, got ${r.status}`);const type=r.headers.get('content-type')||'';return type.includes('json')?r.json():r.text();}
async function login(id){return req('/api/login',{id});}
async function explore(token){return req('/api/exploration',{category:'plants',categoryTitle:'植物世界',item:'seed',itemTitle:'种子发芽',topic:'不同光照会影响绿豆发芽吗？',knowledge:'种子需要水分和空气。'},token);}
async function initial(token,key,text,state){return req('/api/task/'+key+'/initial',{text,revision:state?.revision},token);}
async function chat(token,key,text){return req('/api/task/'+key+'/chat',{text,requestId:crypto.randomUUID()},token);}
async function unlock(token,key){const raw=objects.get(ROOT+'nature_v2_student_'+token.state.student.id+'.json');const s=JSON.parse(raw),t=s.tasks.find(x=>x.key===key);t.unlockAt=new Date(Date.now()-1000).toISOString();objects.set(ROOT+'nature_v2_student_'+token.state.student.id+'.json',JSON.stringify(s));}
test('student roster hides every teacher test identity and normal login resumes state',async()=>{
 const roster=await req('/api/roster');assert.equal(roster.students.length,24);assert.ok(roster.students.every(s=>!s.id.startsWith('TEST_')&&s.name!=='zzz'));
 await req('/api/login',{id:'TEST_ZZZ'},undefined,400);
 const x=await login('N01');assert.deepEqual(x.state.tasks.map(t=>t.key),['W','D']);assert.equal(x.state.current,'EXPLORE');
 const y=await explore(x.token);assert.equal(y.exploration.topic,'不同光照会影响绿豆发芽吗？');assert.equal(y.current,'W');
 const resumed=await req('/api/state',undefined,x.token);assert.equal(resumed.exploration.itemTitle,'种子发芽');assert.equal(resumed.current,'W');
});
test('control group flow uses two plain stages and enforces server-side 15 minute unlock',async()=>{
 const x=await login('N02');let s=await explore(x.token);
 s=await initial(x.token,'W','光照强度会影响绿豆幼苗的生长速度吗？',s);assert.ok(s.tasks[0].startedAt);assert.ok(Date.parse(s.tasks[0].unlockAt)>Date.now());
 await req('/api/task/W/final',{text:'初步最终问题'},x.token,403);
 s=await chat(x.token,'W','请帮我检查这个问题是否清楚');assert.ok(s.tasks[0].messages.length===2);
 await unlock(x,'W');s=await req('/api/task/W/final',{text:'光照强度会影响绿豆幼苗的生长速度吗？'},x.token);assert.equal(s.current,'D');
 s=await initial(x.token,'D','我想比较有光和无光环境下绿豆幼苗的生长。',s);await chat(x.token,'D','怎样控制其他条件？');await unlock(x,'D');
 s=await req('/api/task/D/final',{text:'准备两组相同绿豆，分别放在有光和无光处，每天浇相同水量并测量高度。'},x.token);assert.equal(s.current,null);
 const data=await req('/api/admin/data',undefined,'test-secret');assert.equal(data.students.length,27);assert.equal(data.students.find(a=>a.id==='N02').tasks[0].finalAnswer,'光照强度会影响绿豆幼苗的生长速度吗？');
});
test('experimental group preserves K-W-D-L and revisions are versioned',async()=>{
 const x=await login('N13');let s=x.state;assert.deepEqual(s.tasks.map(t=>t.key),['K','W','D','L']);assert.equal(s.tasks[0].letter,'K');
 s=await explore(x.token);s=await initial(x.token,'K','我知道植物需要阳光、水和空气。',s);assert.equal(s.current,'W');
 s=await initial(x.token,'W','不同光照下绿豆会长得一样吗？',s);await chat(x.token,'W','我怎样让问题更具体？');await unlock(x,'W');s=await req('/api/task/W/final',{text:'不同光照强度会影响绿豆幼苗两周内的高度变化吗？'},x.token);assert.equal(s.current,'D');
 s=await req('/api/task/W/revise',{},x.token);assert.equal(s.current,'W');assert.equal(s.tasks[1].finalDraft,'不同光照强度会影响绿豆幼苗两周内的高度变化吗？');
 s=await req('/api/task/W/final',{text:'不同光照强度会影响绿豆幼苗两周内的高度变化吗？'},x.token);assert.equal(s.current,'D');assert.equal(s.tasks[1].versions.length,1);
 s=await initial(x.token,'D','我会准备两组绿豆，改变光照条件。',s);await chat(x.token,'D','怎样记录生长情况？');await unlock(x,'D');s=await req('/api/task/D/final',{text:'控制种子和水量，每天测量两组幼苗高度。'},x.token);assert.equal(s.current,'L');
 s=await initial(x.token,'L','我学会了公平比较和持续记录。',s);assert.equal(s.current,null);
 const data=await req('/api/admin/data',undefined,'test-secret'),student=data.students.find(a=>a.id==='N13');assert.equal(student.tasks[0].initial,'我知道植物需要阳光、水和空气。');assert.equal(student.tasks[1].initial,'不同光照下绿豆会长得一样吗？');assert.ok(student.tasks[1].finalAnswer);assert.ok(student.tasks[2].initial);assert.ok(student.tasks[3].initial);
});
test('teacher-only zzz can enter test mode, never via student login; clearing tests is scoped',async()=>{
 const x=await req('/api/admin/test',{id:'TEST_ZZZ',reset:true},'test-secret');assert.equal(x.state.student.name,'zzz');assert.equal(x.state.student.test,true);const zstate=await req('/api/state',undefined,x.token);assert.equal(zstate.student.name,'zzz');
 const data=await req('/api/admin/data',undefined,'test-secret');const z=data.students.find(s=>s.id==='TEST_ZZZ');assert.ok(z);assert.equal(z.test,true);
 await req('/api/admin/clear',{scope:'tests',confirm:'wrong'},'test-secret',400);
 await req('/api/admin/clear',{scope:'tests',confirm:'CLEAR TEST DATA'},'test-secret');const after=await req('/api/admin/data',undefined,'test-secret');assert.equal(after.students.find(s=>s.id==='TEST_ZZZ').current,'EXPLORE');assert.equal(after.students.find(s=>s.id==='N13').tasks[0].initial,'我知道植物需要阳光、水和空气。');
 await req('/api/admin/clear',{scope:'all',confirm:'CLEAR ALL DATA'},'not-teacher',401);
});
test('encyclopedia chat is stored and teacher exports include raw records',async()=>{
 const x=await login('N03');const q=await req('/api/exploration/chat',{text:'种子发芽需要什么？',requestId:'explore123'},x.token);assert.ok(q.answer.includes('自然小侦探'));assert.equal(q.state.exploration.messages.length,2);
 const csv=await req('/api/admin/messages.csv',undefined,'test-secret');assert.ok(csv.includes('种子发芽需要什么？'));
 const json=await req('/api/admin/export.json',undefined,'test-secret');assert.ok(json.students.some(s=>s.id==='N03'&&s.exploration.messages.length===2));
});
test('Coze receives the latest confirmed question and only the current student context',async t=>{
 const calls=[];
 t.mock.method(globalThis,'fetch',async (url,options)=>{
  if(url.endsWith('/v3/chat')){
   calls.push(JSON.parse(options.body));
   return Response.json({data:{id:'chat',conversation_id:'conversation',status:'completed'}});
  }
  return Response.json({data:[{role:'assistant',type:'answer',content_type:'text',content:'请说明如何记录观察结果。'}]});
 });
 Object.assign(env,{AI_MODE:'coze',COZE_TOKEN:'stub',COZE_BOT_EXPLORER:'explorer',COZE_BOT_QUESTION:'question',COZE_BOT_DESIGN:'design'});
 t.after(()=>{env.AI_MODE='mock';});
 const student=await login('N14'),other=await login('N04');
 const token=student.token;
 await req('/api/exploration/chat',{text:'种子需要什么？'},token);
 await explore(token);
 await initial(token,'K','我观察到湿纸巾上的种子会发芽。');
 await initial(token,'W','初步问题');
 await chat(token,'W','请帮我完善问题。');
 await req('/api/task/W/direction',{direction:'预见性研究'},token);
 await unlock(student,'W');
 await req('/api/task/W/final',{text:'旧版研究问题？'},token);
 await initial(token,'D','准备绿豆并记录变化。');
 await chat(token,'D','旧问题的实验对话');
 assert.match(calls.at(-1).additional_messages[0].content,/旧版研究问题/);
 await req('/api/task/W/revise',{},token);
 await req('/api/task/D/chat',{text:'尝试使用未确认的问题'},token,409);
 await req('/api/task/W/direction',{direction:'两者关系研究'},token);
 await req('/api/task/W/final',{text:'水量会影响绿豆的发芽率吗？'},token);
 const updated=await chat(token,'D','如何记录发芽率？');
 const design=calls.at(-1);
 const context=design.additional_messages[0].content;
 for(const value of ['水量会影响绿豆的发芽率吗？','两者关系研究','种子发芽','种子需要水分和空气','我观察到湿纸巾上的种子会发芽']){
  assert.ok(context.includes(value),value);
 }
 assert.doesNotMatch(JSON.stringify(design.additional_messages),/旧版研究问题|旧问题的实验对话|初步问题/);
 assert.equal(updated.tasks.find(task=>task.key==='D').versions.at(-1).messages[0].content,'旧问题的实验对话');
 assert.equal(design.auto_save_history,false);
 assert.deepEqual(calls.map(call=>call.bot_id),['explorer','question','design','design']);
 assert.ok(calls.every(call=>call.user_id==='N14'));
 const otherState=await req('/api/state',undefined,other.token);
 assert.equal(otherState.current,'EXPLORE');
 assert.ok(otherState.tasks.every(task=>task.messages.length===0));
});

// Exercise the actual student app's rendering from the saved API state.
let renderNumber=0;
async function renderResumedStudent(t,token,override){
 const elements=new Map();
 const root={innerHTML:'',addEventListener(){},querySelectorAll(){return [];},querySelector(selector){
  if(this.innerHTML.includes('id="'+selector.slice(1)+'"')){
   if(!elements.has(selector))elements.set(selector,{});
   return elements.get(selector);
  }
  return null;
 }};
 const logoutButton={};
 const identity={innerHTML:'',querySelector(selector){return selector==='#logout'&&this.innerHTML.includes('id="logout"')?logoutButton:null;}};
 const saved={document:globalThis.document,window:globalThis.window,sessionStorage:globalThis.sessionStorage};
 Object.assign(globalThis,{document:{querySelector:id=>id==='#app'?root:id==='#identity'?identity:{}},window:{},sessionStorage:{getItem:()=>token,setItem(){}}});
 const fetch=t.mock.method(globalThis,'fetch',async (path,options)=>{
  assert.equal(path,'/api/state');
  const response=await dispatch({url:path,method:options.method,headers:options.headers},env,store);
  return override?Response.json(override(await response.json())):response;
 });
 const interval=t.mock.method(globalThis,'setInterval',()=>0);
 try{
  const app=await import('../public/app.js?render='+ ++renderNumber);
  await app.studentAppReady;
  assert.ok(root.innerHTML,'student app rendered');
  assert.equal(root.querySelector('#logout'),null);
  assert.equal(typeof logoutButton.onclick,'function','logout belongs to identity header');
  return root.innerHTML;
 }finally{
  fetch.mock.restore();interval.mock.restore();
  for(const [key,value] of Object.entries(saved)){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}
 }
}
function assertResearchPanel(html,question,direction){
 const panel=html.match(/<section class="panel research-question"[\s\S]*?<\/section>/)?.[0];
 assert.ok(panel,'research panel is rendered');
 assert.ok(panel.includes(question),panel);
 assert.ok(panel.includes('种子发芽'),panel);
 assert.ok(panel.includes(direction),panel);
 assert.match(panel,/请围绕这个研究问题设计实验/);
 assert.doesNotMatch(panel,/<(?:textarea|input|button)\b/);
 assert.match(html,/data-revise="W">← 返回上一阶段修改/);
 assert.ok(html.indexOf(panel)<html.indexOf('class="panel solo"')||html.indexOf(panel)<html.indexOf('class="panel task-banner"'));
 return panel;
}
for(const [id,group] of [['N05','A'],['N15','B']]){
 test('design research panel for group '+group+' follows confirmation, revision and login resume',async t=>{
  const student=await login(id),token=student.token;
  await explore(token);
  if(group==='B')await initial(token,'K','已有知识');
  await initial(token,'W','未确认的初步问题');
  await req('/api/task/W/direction',{direction:'预见性研究'},token);
  await unlock(student,'W');
  await req('/api/task/W/final',{text:'已确认的旧问题？'},token);
  const before=await renderResumedStudent(t,token);
  assertResearchPanel(before,'已确认的旧问题？','预见性研究');
  await initial(token,'D','实验初稿');
  const during=await renderResumedStudent(t,token);
  assertResearchPanel(during,'已确认的旧问题？','预见性研究');
  await req('/api/task/W/revise',{},token);
  const revising=await renderResumedStudent(t,token);
  assert.doesNotMatch(revising,/class="panel research-question"/);
  await req('/api/task/W/direction',{direction:'两者关系研究'},token);
  await req('/api/task/W/final',{text:'新的问题 < 光照？'},token);
  await unlock(student,'D');
  const resumed=await login(id);
  assert.equal(resumed.state.current,'D');
  const panel=assertResearchPanel(await renderResumedStudent(t,resumed.token),'新的问题 &lt; 光照？','两者关系研究');
  assert.doesNotMatch(panel,/已确认的旧问题|未确认的初步问题/);
  const missing=await renderResumedStudent(t,resumed.token,s=>{
   const w=s.tasks.find(x=>x.key==='W');w.finalAnswer=null;w.finalDraft='不能显示的草稿';return s;
  });
  const fallback=missing.match(/<section class="panel research-question"[\s\S]*?<\/section>/)?.[0];
  assert.match(fallback,/请先完成上一阶段并确认最终研究问题/);
  assert.doesNotMatch(fallback,/不能显示的草稿|研究对象|研究方向|种子发芽/);
 });
}
