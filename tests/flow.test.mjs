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
function cozeSse(answer){const events=[
 ['conversation.message.delta',{id:'reply',role:'assistant',type:'answer',content_type:'text',content:'部分内容'}],
 ['conversation.message.completed',{id:'reply',role:'assistant',type:'answer',content_type:'text',content:answer}],
 ['conversation.message.completed',{id:'verbose',role:'assistant',type:'verbose',content_type:'text',content:'不展示'}],
 ['conversation.chat.completed',{status:'completed'}]
 ];return new Response(events.map(([e,d])=>'event: '+e+'\n'+'data: '+JSON.stringify(d)+'\n\n').join('')+'event: done\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});}

async function req(path,data,token,status=200){const r=await dispatch({url:'/express'+path,method:data===undefined?'GET':'POST',headers:{...(token?{Authorization:'Bearer '+token}:{}),'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)},env,store);assert.equal(r.status,status,`${path}: expected ${status}, got ${r.status}`);const type=r.headers.get('content-type')||'';return type.includes('json')?r.json():r.text();}
async function login(id){return req('/api/login',{id});}
async function explore(token){return req('/api/exploration',{category:'plants',categoryTitle:'植物世界',item:'seed',itemTitle:'种子发芽',topic:'不同光照会影响绿豆发芽吗？',knowledge:'种子需要水分和空气。'},token);}
const makeQuestions=text=>({'预见性研究':text,'不可预测性研究':'哪些变化可能无法预测？'});
const finalQuestion=(token,text,status=200)=>req('/api/task/W/final',{questions:makeQuestions(text)},token,status);
async function initial(token,key,text,state){
 if(key==='K'||key==='L'){
  const pending=await req('/api/task/'+key+'/summary',{text,revision:state?.revision},token);
  return req('/api/task/'+key+'/confirm-summary',{reviewId:pending.tasks.find(t=>t.key===key).pendingReview.id},token);
 }
 return req('/api/task/'+key+'/initial',{...(key==='W'?{questions:makeQuestions(text)}:{text}),revision:state?.revision},token);}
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
 await finalQuestion(x.token,'初步最终问题',403);
 s=await chat(x.token,'W','请帮我检查这个问题是否清楚');assert.ok(s.tasks[0].messages.length===2);
 await unlock(x,'W');s=await finalQuestion(x.token,'光照强度会影响绿豆幼苗的生长速度吗？');assert.equal(s.current,'D');
 s=await initial(x.token,'D','我想比较有光和无光环境下绿豆幼苗的生长。',s);await chat(x.token,'D','怎样控制其他条件？');await unlock(x,'D');
 s=await req('/api/task/D/final',{text:'准备两组相同绿豆，分别放在有光和无光处，每天浇相同水量并测量高度。'},x.token);assert.equal(s.current,null);
 const data=await req('/api/admin/data',undefined,'test-secret');assert.equal(data.students.length,26);assert.equal(data.students.find(a=>a.id==='N02').tasks[0].finalQuestions['预见性研究'],'光照强度会影响绿豆幼苗的生长速度吗？');
});
test('experimental group preserves K-W-D-L and revisions are versioned',async()=>{
 const x=await login('N13');let s=x.state;assert.deepEqual(s.tasks.map(t=>t.key),['K','W','D','L']);assert.equal(s.tasks[0].letter,'K');
 s=await explore(x.token);s=await initial(x.token,'K','我知道植物需要阳光、水和空气。',s);assert.equal(s.current,'W');
 s=await initial(x.token,'W','不同光照下绿豆会长得一样吗？',s);await chat(x.token,'W','我怎样让问题更具体？');await unlock(x,'W');s=await finalQuestion(x.token,'不同光照强度会影响绿豆幼苗两周内的高度变化吗？');assert.equal(s.current,'D');
 s=await req('/api/task/W/revise',{},x.token);assert.equal(s.current,'W');assert.equal(s.tasks[1].finalDraftQuestions['预见性研究'],'不同光照强度会影响绿豆幼苗两周内的高度变化吗？');
 await finalQuestion(x.token,'不同光照强度会影响绿豆幼苗两周内的高度变化吗？',403);assert.ok(Date.parse(s.tasks[1].unlockAt)>Date.now());await unlock(x,'W');s=await finalQuestion(x.token,'不同光照强度会影响绿豆幼苗两周内的高度变化吗？');assert.equal(s.current,'D');assert.equal(s.tasks[1].versions.length,1);
 s=await initial(x.token,'D','我会准备两组绿豆，改变光照条件。',s);await chat(x.token,'D','怎样记录生长情况？');await unlock(x,'D');s=await req('/api/task/D/final',{text:'控制种子和水量，每天测量两组幼苗高度。'},x.token);assert.equal(s.current,'L');
 s=await initial(x.token,'L','我学会了公平比较和持续记录。',s);assert.equal(s.current,null);
 const data=await req('/api/admin/data',undefined,'test-secret'),student=data.students.find(a=>a.id==='N13');assert.equal(student.tasks[0].initial,'我知道植物需要阳光、水和空气。');assert.equal(student.tasks[1].initialQuestions['预见性研究'],'不同光照下绿豆会长得一样吗？');assert.ok(student.tasks[1].finalAnswer);assert.ok(student.tasks[2].initial);assert.ok(student.tasks[3].initial);
});
test('only teacher test A and B remain active; legacy zzz is disabled without deleting records',async()=>{
 const x=await req('/api/admin/test',{id:'TEST_A',reset:false},'test-secret');assert.equal(x.state.student.name,'教师测试 A');assert.equal(x.state.student.test,true);
 await req('/api/admin/test',{id:'TEST_ZZZ',reset:false},'test-secret',400);
 const data=await req('/api/admin/data',undefined,'test-secret');assert.deepEqual(data.students.filter(s=>s.test).map(s=>s.id),['TEST_A','TEST_B']);
 await req('/api/admin/clear',{scope:'tests',confirm:'wrong'},'test-secret',400);
 await req('/api/admin/clear',{scope:'tests',confirm:'CLEAR TEST DATA'},'test-secret');const after=await req('/api/admin/data',undefined,'test-secret');assert.equal(after.students.find(s=>s.id==='TEST_A').current,'EXPLORE');assert.equal(after.students.find(s=>s.id==='N13').tasks[0].initial,'我知道植物需要阳光、水和空气。');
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
   return cozeSse('请说明如何记录观察结果。');
  }
  if(url.endsWith('/chat/completions'))return Response.json({choices:[{message:{content:JSON.stringify({text:'已经观察到绿豆在湿纸巾上发芽。'})}}]});
  throw Error('Unexpected model call');
 });
 Object.assign(env,{AI_MODE:'coze',COZE_TOKEN:'stub',COZE_BOT_EXPLORER:'explorer',COZE_BOT_QUESTION:'question',COZE_BOT_DESIGN:'design',SUMMARY_API_KEY:'stub',SUMMARY_API_BASE:'https://summary.example/v1',SUMMARY_MODEL:'general-model'});
 t.after(()=>{env.AI_MODE='mock';});
 const student=await login('N14'),other=await login('N04');
 const token=student.token;
 await req('/api/exploration/chat',{text:'种子需要什么？'},token);
 await explore(token);
 await initial(token,'K','我观察到湿纸巾上的种子会发芽。');
 await initial(token,'W','初步问题');
 await chat(token,'W','请帮我完善问题。');
 assert.doesNotMatch(JSON.stringify(calls.at(-1).additional_messages),/初步问题/);
 assert.match(JSON.stringify(calls.at(-1).additional_messages),/不提供参考示例/);

 await unlock(student,'W');
 await finalQuestion(token,'旧版研究问题？');
 await initial(token,'D','准备绿豆并记录变化。');
 await chat(token,'D','旧问题的实验对话');
 assert.match(calls.at(-1).additional_messages[0].content,/旧版研究问题/);
 await req('/api/task/W/revise',{},token);
 await req('/api/task/D/chat',{text:'尝试使用未确认的问题'},token,409);

 await finalQuestion(token,'水量会影响绿豆的发芽率吗？',403);await unlock(student,'W');await finalQuestion(token,'水量会影响绿豆的发芽率吗？');
 const updated=await chat(token,'D','如何记录发芽率？');
 const design=calls.at(-1);
 const context=design.additional_messages[0].content;
 for(const value of ['水量会影响绿豆的发芽率吗？','种子发芽','种子需要水分和空气','已经观察到绿豆在湿纸巾上发芽']){
  assert.ok(context.includes(value),value);
 }
 assert.doesNotMatch(JSON.stringify(design.additional_messages),/旧版研究问题|旧问题的实验对话|初步问题|准备绿豆并记录变化/);
 assert.equal(updated.tasks.find(task=>task.key==='D').versions.at(-1).messages[0].content,'旧问题的实验对话');
 assert.equal(design.auto_save_history,false);assert.equal(design.stream,true);
 assert.deepEqual(calls.map(call=>call.bot_id),['explorer','question','design','design']);
 assert.ok(calls.every(call=>call.user_id==='N14'));
 const otherState=await req('/api/state',undefined,other.token);
 assert.equal(otherState.current,'EXPLORE');
 assert.ok(otherState.tasks.every(task=>task.messages.length===0));
});

// Exercise the actual student app's rendering from the saved API state.
let renderNumber=0;
async function renderResumedStudent(t,token,override,interact){
 const elements=new Map();let markup='';
 const root={get innerHTML(){return markup;},set innerHTML(value){markup=value;elements.clear();},addEventListener(type,fn){this.clickHandler=fn;},querySelectorAll(selector){
  const attr=selector.slice(1,-1),matches=[...markup.matchAll(new RegExp(attr+'="([^"]+)"','g'))];
  return matches.map(match=>{const key=attr+':'+match[1];if(!elements.has(key))elements.set(key,{dataset:{[attr.slice(5)]:match[1]}});return elements.get(key);});
 },querySelector(selector){
  if(selector==='.final-pane'&&markup.includes('class="panel pane final-pane"')){
   if(!elements.has(selector))elements.set(selector,{querySelectorAll:()=>[],set innerHTML(value){markup=markup.replace(/(<article class="panel pane final-pane">)[\s\S]*?(<\/article>)/,(_,start,end)=>start+value+end);}});
   return elements.get(selector);
  }
  if(markup.includes('id="'+selector.slice(1)+'"')){
   if(!elements.has(selector))elements.set(selector,{value:'',querySelector:()=>({})});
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
  if(interact)await interact(root,()=>interval.mock.calls.at(-1).arguments[0]());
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
 assert.doesNotMatch(panel,/研究对象|研究方向|种子发芽/);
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

  await unlock(student,'W');
  await finalQuestion(token,'已确认的旧问题？');
  const before=await renderResumedStudent(t,token);
  assertResearchPanel(before,'已确认的旧问题？','预见性研究');assert.match(before,/id="methods-toggle"/);assert.match(before,/id="methods-content" hidden/);
  await initial(token,'D','实验初稿');
  const during=await renderResumedStudent(t,token);
  assertResearchPanel(during,'已确认的旧问题？','预见性研究');assert.match(during,/id="methods-toggle"/);
  await req('/api/task/W/revise',{},token);
  const revising=await renderResumedStudent(t,token);
  assert.doesNotMatch(revising,/class="panel research-question"/);assert.match(revising,/最终成果暂时锁定/);for(let i=0;i<2;i++)assert.match(revising,new RegExp('id="locked-final-'+i+'"[^>]*disabled'));

  await finalQuestion(token,'新的问题 < 光照？',403);await unlock(student,'W');await finalQuestion(token,'新的问题 < 光照？');
  await unlock(student,'D');
  const resumed=await login(id);
  assert.equal(resumed.state.current,'D');
  const panel=assertResearchPanel(await renderResumedStudent(t,resumed.token),'新的问题 &lt; 光照？','不可预测性研究');
  assert.doesNotMatch(panel,/已确认的旧问题|未确认的初步问题/);
  const missing=await renderResumedStudent(t,resumed.token,s=>{
   const w=s.tasks.find(x=>x.key==='W');w.finalAnswer=null;w.finalDraft='不能显示的草稿';return s;
  });
  const fallback=missing.match(/<section class="panel research-question"[\s\S]*?<\/section>/)?.[0];
  assert.match(fallback,/请先完成上一阶段并确认最终研究问题/);
  assert.doesNotMatch(fallback,/不能显示的草稿|研究对象|研究方向|种子发芽/);
 });
}

test('both question fields are mandatory; drafts, revision and design context survive resume',async t=>{
 const x=await login('N06'),token=x.token;
 let s=await explore(token);
 const draft={'预见性研究':'能否预测蚯蚓出现？','不可预测性研究':''};
 await req('/api/task/W/initial',{questions:draft},token,400);
 await req('/api/task/W/draft',{field:'initial',questions:draft},token);
 s=(await login('N06')).state;assert.deepEqual(s.tasks[0].initialDraftQuestions,draft);
 const questions={...draft,'不可预测性研究':'哪些活动难预测？'};
 s=await req('/api/task/W/initial',{questions},token);
 assert.deepEqual(s.tasks[0].initialQuestions,questions);
 await req('/api/task/W/direction',{direction:'预见性研究'},token,409);
 await unlock(x,'W');
 await req('/api/task/W/final',{questions:draft},token,400);
 await req('/api/task/W/draft',{field:'final',questions},token);
 const html=await renderResumedStudent(t,token);
 for(let i=0;i<2;i++)assert.match(html,new RegExp('id="final-input-'+i+'"'));
 assert.doesNotMatch(html,/选择研究方向|data-direction/);
 s=await req('/api/task/W/final',{questions},token);
 assert.deepEqual(s.tasks[0].finalQuestions,questions);
 const design=await renderResumedStudent(t,token);
 for(const question of Object.values(questions))assert.ok(design.includes(question));
 s=await req('/api/task/W/revise',{},token);
 assert.deepEqual(s.tasks[0].finalDraftQuestions,questions);
 await unlock(x,'W');await req('/api/task/W/final',{questions:{...questions}},token);
 const resumed=(await login('N06')).state;
 assert.deepEqual(Object.keys(resumed.tasks[0].finalQuestions),['预见性研究','不可预测性研究']);
});
test('returning to topic without changes preserves progress; a changed topic archives earlier work',async()=>{
 const x=await login('N07'),token=x.token;
 await explore(token);await initial(token,'W','旧主题问题');await unlock(x,'W');await finalQuestion(token,'旧主题确认问题');
 const before=await req('/api/state',undefined,token);
 const saved={category:before.exploration.category,categoryTitle:before.exploration.categoryTitle,item:before.exploration.item,itemTitle:before.exploration.itemTitle,topic:before.exploration.topic,knowledge:before.exploration.knowledge,revise:true};
 const same=await req('/api/exploration',saved,token);assert.equal(same.current,'D');assert.equal(same.revision,before.revision);
 const changed=await req('/api/exploration',{...saved,topic:'蚯蚓',category:'animals',categoryTitle:'动物世界',item:'earthworm',itemTitle:'蚯蚓'},token);
 assert.equal(changed.current,'W');assert.equal(changed.tasks[0].finalAnswer,null);
 assert.equal(changed.tasks[0].versions.at(-1).finalQuestions['预见性研究'],'旧主题确认问题');
 assert.equal(changed.exploration.versions.at(-1).topic,before.exploration.topic);
 assert.equal((await login('N07')).state.exploration.topic,'蚯蚓');
});
test('AI provider failure is saved, exposed, and a later retry can receive a genuine answer',async t=>{
 const x=await login('N08'),token=x.token;
 Object.assign(env,{AI_MODE:'coze',COZE_TOKEN:'stub',COZE_BOT_EXPLORER:'explorer',COZE_BOT_QUESTION:'question',COZE_BOT_DESIGN:'design',SUMMARY_API_KEY:'stub',SUMMARY_API_BASE:'https://summary.example/v1',SUMMARY_MODEL:'general-model'});
 t.after(()=>{env.AI_MODE='mock';});
 let failing=true;
 t.mock.method(globalThis,'fetch',async (url)=>{
  if(failing)return Response.json({code:401},{status:401});
  if(url.endsWith('/v3/chat'))return cozeSse('真实测试回复');
  return Response.json({data:[{role:'assistant',type:'answer',content_type:'text',content:'真实测试回复'}]});
 });
 const first=await req('/api/exploration/chat',{text:'蚯蚓在哪里生活？'},token);
 assert.match(first.chatError,/401/);assert.equal(first.state.exploration.messages[0].status,'failed');
 failing=false;const retry=await req('/api/exploration/chat',{text:'蚯蚓在哪里生活？'},token);
 assert.equal(retry.answer,'真实测试回复');
 await explore(token);await initial(token,'W','蚯蚓活动规律');
 failing=true;const stage=await chat(token,'W','请检查我的问题');
 assert.match(stage.chatError,/401/);assert.equal(stage.tasks[0].messages.at(-1).status,'failed');
 failing=false;const answer=await chat(token,'W','请检查我的问题');
 assert.equal(answer.tasks[0].messages.at(-1).content,'真实测试回复');
});
test('every catalogue category has at least six distinct, corresponding local illustrations',async()=>{
 const {natureCatalog}=await import('../public/nature-content.js');
 assert.ok(natureCatalog.find(c=>c.id==='animals').items.length>=10);
 for(const category of natureCatalog){assert.ok(category.items.length>=({'food-science':3,'light-science':2}[category.id]??6));assert.equal(new Set(category.items.map(i=>i.id)).size,category.items.length);for(const item of category.items){assert.match(item.image,/^data:image\/svg\+xml/);assert.ok(decodeURIComponent(item.image).includes(item.title));assert.ok(item.facts.length>=3);assert.ok(item.observation);}}
});
test('teacher can check the three bots without writing student records',async t=>{
 const before=objects.size;
 await req('/api/admin/ai-check',{},'wrong',401);
 Object.assign(env,{AI_MODE:'coze',COZE_TOKEN:'stub',COZE_BOT_EXPLORER:'explorer',COZE_BOT_QUESTION:'question',COZE_BOT_DESIGN:'design',SUMMARY_API_KEY:'stub',SUMMARY_API_BASE:'https://summary.example/v1',SUMMARY_MODEL:'general-model'});
 t.after(()=>{env.AI_MODE='mock';});
 const calls=[];
 t.mock.method(globalThis,'fetch',async (url,options)=>{const b=JSON.parse(options.body);calls.push(b);return cozeSse('测试回复');});
 const diagnostic=await req('/api/admin/ai-check',{},'test-secret');
 assert.equal(diagnostic.mode,'live');assert.deepEqual(diagnostic.results.map(r=>r.ok),[true,true,true]);
 assert.ok(calls.every(c=>c.stream&&c.auto_save_history===false&&c.user_id==='teacher-diagnostic'));
 assert.deepEqual(calls.map(c=>c.bot_id),['explorer','question','design']);
 assert.equal(objects.size,before);
});
test('return to theme permits navigating different categories and preserves the saved study stage',async t=>{
 const x=await login('N09');await explore(x.token);const before=await req('/api/state',undefined,x.token);
 await renderResumedStudent(t,x.token,undefined,root=>{
  const delegate=selector=>root.clickHandler({target:{closest:q=>q===selector?{}:null}});
  delegate('[data-topic]');
  assert.match(root.innerHTML,/返回当前探究阶段/);
  assert.ok(root.querySelector('#back-items').onclick,'return to category is wired after rendering');
  root.querySelector('#back-items').onclick();
  assert.ok(root.querySelector('#back-cats').onclick,'return to all themes is wired');
  root.querySelector('#back-cats').onclick();
  assert.match(root.innerHTML,/category-grid/);
  const animal=root.querySelectorAll('[data-cat]').find(e=>e.dataset.cat==='animals');assert.equal(typeof animal.onclick,'function');animal.onclick();
  assert.match(root.innerHTML,/动物世界/);const other=root.querySelectorAll('[data-item]').find(e=>e.dataset.item==='other');assert.ok(other);other.onclick();assert.match(root.innerHTML,/custom-topic/);assert.match(root.innerHTML,/id="topic"/);assert.match(root.innerHTML,/id="explorer-chat-form"/);assert.doesNotMatch(root.innerHTML,/有趣的科学知识|观察小任务/);root.querySelector('#back-items').onclick();
  const worm=root.querySelectorAll('[data-item]').find(e=>e.dataset.item==='earthworm');assert.equal(typeof worm.onclick,'function');worm.onclick();
  assert.match(root.innerHTML,/蚯蚓/);assert.match(root.innerHTML,/观察小任务/);
  root.querySelector('#back-cats').onclick();
  assert.match(root.innerHTML,/category-grid/);
  delegate('[data-topic-return]');
  assert.match(root.innerHTML,/我的探究手册/);
 });
 const after=await req('/api/state',undefined,x.token);assert.equal(after.revision,before.revision);assert.equal(after.current,'W');assert.equal(after.exploration.topic,before.exploration.topic);
});
test('teacher current-stage labels follow group A Chinese stage names and group B KWDL stages',async()=>{
 const a=await login('N10'),b=await login('N20');
 assert.equal(a.state.currentStageLabel,'自然主题探索');assert.equal(b.state.currentStageLabel,'自然主题探索');
 let s=await explore(a.token);assert.equal(s.currentStageLabel,'提出研究问题');await initial(a.token,'W','初步问题');await unlock(a,'W');s=await finalQuestion(a.token,'最终问题');assert.equal(s.currentStageLabel,'设计实验方案');
 s=await explore(b.token);assert.equal(s.currentStageLabel,'K');s=await initial(b.token,'K','已有知识');assert.equal(s.currentStageLabel,'W');await initial(b.token,'W','问题');await unlock(b,'W');s=await finalQuestion(b.token,'最终问题');assert.equal(s.currentStageLabel,'D');await initial(b.token,'D','实验初稿');await unlock(b,'D');s=await req('/api/task/D/final',{text:'方案'},b.token);assert.equal(s.currentStageLabel,'L');s=await initial(b.token,'L','总结');assert.equal(s.currentStageLabel,'已完成');
 const data=await req('/api/admin/data',undefined,'test-secret');assert.equal(data.students.find(x=>x.id==='N10').currentStageLabel,'设计实验方案');assert.equal(data.students.find(x=>x.id==='N20').currentStageLabel,'已完成');
});
test('custom topic is saved without invented encyclopedia and resumes on return',async t=>{
 const x=await login('N11'),token=x.token;
 const custom=await req('/api/exploration',{category:'animals',categoryTitle:'动物世界',item:'other',itemTitle:'仓鼠',topic:'仓鼠',knowledge:''},token);
 assert.equal(custom.exploration.knowledge ,'');assert.equal(custom.exploration.itemTitle,'仓鼠');
 const resumed=await login('N11');assert.equal(resumed.state.exploration.item,'other');
 await renderResumedStudent(t,resumed.token,undefined,root=>{
  root.clickHandler({target:{closest:q=>q==='[data-topic]'?{}:null}});
  assert.match(root.innerHTML,/custom-topic/);assert.match(root.innerHTML,/仓鼠<\/textarea>/);assert.doesNotMatch(root.innerHTML,/有趣的科学知识/);
 });
});
test('experiment methods open and close without discarding the initial design input',async t=>{
 const x=await login('N12'),token=x.token;await explore(token);await initial(token,'W','初步问题');await unlock(x,'W');await finalQuestion(token,'确认问题');
 await renderResumedStudent(t,token,undefined,root=>{
  const click=(selector,value={})=>root.clickHandler({target:{closest:q=>q===selector?value:null}});
  const input=root.querySelector('#stage-initial');input.value='尚未提交的设计';
  click('#methods-toggle');assert.equal(root.querySelector('#methods-content').hidden,false);
  click('[data-method]',{dataset:{method:'control'}});assert.match(root.querySelector('#method-detail').innerHTML,/举个例子/);
  click('#methods-close');assert.equal(root.querySelector('#methods-content').hidden,true);assert.equal(root.querySelector('#stage-initial').value,'尚未提交的设计');
 });
});
test('voice input is continuous, resumes after silence and stops on user click',async t=>{
 const x=await login('N16');await explore(x.token);
 await renderResumedStudent(t,x.token,undefined,root=>{
  let rec;window.SpeechRecognition=class{constructor(){rec=this;this.starts=0;this.stops=0;}start(){this.starts++;}stop(){this.stops++;}};
  const button=root.querySelectorAll('[data-voice]')[0],input=root.querySelector('#'+button.dataset.voice);
  input.value='';input.dispatchEvent=()=>{};
  button.onclick();assert.equal(rec.continuous,true);assert.equal(rec.starts,1);assert.match(button.textContent,/结束语音/);
  rec.onerror({error:'no-speech'});rec.onend();assert.equal(rec.starts,2);
  rec.onresult({resultIndex:0,results:[[{transcript:'观察'}],[{transcript:'植物'}]]});assert.equal(input.value,'观察植物');
  button.onclick();assert.equal(rec.stops,1);rec.onend();assert.equal(rec.starts,2);assert.match(button.textContent,/语音输入/);
 });
});
test('both groups resume the final portfolio with confirmed summaries for every stage',async t=>{
 const calls=[];t.mock.method(globalThis,'fetch',async (url,options)=>{const req=JSON.parse(options.body);calls.push({url,...req});const prompt=req.messages[0].content;
 const result=prompt.includes('两个研究问题逐项')?{questions:makeQuestions('整理后的研究问题？')}:{text:
  prompt.includes('探究前已经知道')?'整理后的已知内容':prompt.includes('对探究过程的回顾')?'整理后的学习反思':'整理后的实验步骤'};return Response.json({choices:[{message:{content:JSON.stringify(result)}}]});});
 Object.assign(env,{AI_MODE:'coze',COZE_TOKEN:'stub',COZE_BOT_QUESTION:'question',COZE_BOT_DESIGN:'design',SUMMARY_API_KEY:'stub',SUMMARY_API_BASE:'https://summary.example/v1',SUMMARY_MODEL:'general-model'});t.after(()=>env.AI_MODE='mock');
 for(const [id,group] of [['N17','B'],['TEST_A','A']]){
  const x=id==='TEST_A'?await req('/api/admin/test',{id,reset:false},'test-secret'):await login(id),token=x.token;await explore(token);if(group==='B'){
   await req('/api/task/K/initial',{text:'知道的知识'},token,409);
   let pending=await req('/api/task/K/summary',{text:'知道的知识'},token);
   assert.equal(pending.current,'K');
   assert.match(await renderResumedStudent(t,token),/整理后的已知内容/);
   await req('/api/task/K/summary-edit',{},token);
   assert.match(await renderResumedStudent(t,token),/知道的知识/);
   await initial(token,'K','修订后的知识原文');
   const revised=await req('/api/task/K/revise',{},token);
   assert.equal(revised.tasks[0].initialDraft,'修订后的知识原文');
   assert.equal(revised.tasks[0].finalAnswer,null);
   await initial(token,'K','重新确认的知识原文');
  }
  const initialW=await initial(token,'W','初步问题');
  const editedW=await req('/api/task/W/initial-edit',{questions:makeQuestions('修改后的初步问题')},token);
  assert.equal(editedW.tasks.find(v=>v.key==='W').unlockAt,initialW.tasks.find(v=>v.key==='W').unlockAt);
  assert.match(await renderResumedStudent(t,token),/修改后的初步问题/);
  if(id==='TEST_A'){
   assert.match(await renderResumedStudent(t,token),/测试账号 · 最终成果已解锁/);
  }else{
   await req('/api/task/W/summary',{questions:makeQuestions('嗯我就是想研究这个')},token,403);
   await unlock(x,'W');
  }
  let s=await req('/api/task/W/summary',{questions:makeQuestions('嗯我就是想研究这个')},token);
  assert.equal(s.current,'W');let w=s.tasks.find(v=>v.key==='W');assert.equal(w.pendingReview.status,'ready');assert.equal(w.finalAnswer,null);
  assert.equal(w.pendingReview.original.questions['预见性研究'],'嗯我就是想研究这个');
  await req('/api/task/W/confirm-summary',{reviewId:'bad'},token,409);
  const resumed=await req('/api/state',undefined,token);assert.equal(resumed.tasks.find(v=>v.key==='W').pendingReview.id,w.pendingReview.id);
  const html=await renderResumedStudent(t,token);assert.match(html,/学生填写的最终答案/);assert.match(html,/整理后的研究问题/);assert.match(html,/重新总结/);
  s=await req('/api/task/W/confirm-summary',{reviewId:w.pendingReview.id},token);w=s.tasks.find(v=>v.key==='W');assert.equal(s.current,'D');assert.equal(w.finalQuestions['预见性研究'],'整理后的研究问题？');assert.ok(w.finalReview.confirmedAt);
  const initialD=await initial(token,'D','初步实验设计');
  const editedD=await req('/api/task/D/initial-edit',{text:'修改后的实验设计'},token);
  assert.equal(editedD.tasks.find(v=>v.key==='D').unlockAt,initialD.tasks.find(v=>v.key==='D').unlockAt);
  assert.match(await renderResumedStudent(t,token),/修改后的实验设计/);
  if(id!=='TEST_A'){
   const locked=await renderResumedStudent(t,token);
   assert.match(locked,/和自然小问号聊一聊/);
   assert.match(locked,/<textarea id="final-input"[^>]*disabled/);
   assert.match(locked,/<textarea id="design-records"[^>]*disabled/);
   assert.match(locked,/实验辅助材料（选填）/);
   assert.match(locked,/<button[^>]*locked-image-add[^>]*disabled/);
   assert.doesNotMatch(locked,/<input id="design-image"/);
   await unlock(x,'D');
  }
  const attachment={overview:'就是先观察然后记下来',records:'观察时间和数量',image:'data:image/jpeg;base64,/9j/2Q==',note:'纸上表格备注'};
  s=await req('/api/task/D/summary',attachment,token);let d=s.tasks.find(v=>v.key==='D');assert.equal(s.current,'D');assert.equal(d.pendingReview.summary.text,'整理后的实验步骤');const first=d.pendingReview.id;s=await req('/api/task/D/summary',d.pendingReview.original,token);d=s.tasks.find(v=>v.key==='D');assert.notEqual(d.pendingReview.id,first);assert.equal(d.reviewAttempts.length,2);await req('/api/task/D/confirm-summary',{reviewId:first},token,409);
  assert.doesNotMatch(await renderResumedStudent(t,token),/data:image\/jpeg|纸上表格备注/);
  s=await req('/api/task/D/confirm-summary',{reviewId:d.pendingReview.id},token);d=s.tasks.find(v=>v.key==='D');assert.equal(d.finalAnswer,'整理后的实验步骤');assert.equal(d.finalReview.original.overview,attachment.overview);assert.equal(d.finalReview.original.image,attachment.image);assert.equal(d.finalReview.original.note,attachment.note);assert.ok(calls.every(call=>!JSON.stringify(call).includes(attachment.image)));assert.equal(s.current,group==='A'?null:'L');
  if(group==='B'){
   const pending=await req('/api/task/L/summary',{text:'学习反思原文'},token);
   assert.equal(pending.current,'L');
   assert.match(await renderResumedStudent(t,token),/整理后的学习反思/);
   s=await req('/api/task/L/confirm-summary',{reviewId:pending.tasks.at(-1).pendingReview.id},token);
   assert.equal(s.tasks.at(-1).finalReview.original.text,'学习反思原文');
  }
  assert.equal(s.current,null);
  const finished=await renderResumedStudent(t,token);
  assert.match(finished,/我的探究成果/);
  assert.match(finished,/整理后的研究问题/);
  assert.match(finished,/整理后的实验步骤/);
  assert.match(finished,/<details class="portfolio-attachment"><summary>实验辅助材料（点击查看）<\/summary>/);
  assert.ok(finished.includes(attachment.image));
  assert.doesNotMatch(finished,/就是先观察然后记下来|学习反思原文|早期记录/);
  if(group==='B'){
   assert.match(finished,/整理后的已知内容/);
   assert.match(finished,/整理后的学习反思/);
  }else{
   assert.doesNotMatch(finished,/我已经知道什么|我学到了什么/);
  }
 }
 assert.ok(calls.every(c=>c.url==='https://summary.example/v1/chat/completions'&&c.model==='general-model'&&!c.bot_id));assert.ok(calls.some(c=>c.messages[0].content.includes('不得改写为研究问题列表')&&c.messages[0].content.includes('将后面补充的内容归入相应段落')&&c.messages[0].content.includes('段落间用空行分隔')&&c.messages[0].content.includes('不擅自确定顺序')));
 const exported=await req('/api/admin/export.json',undefined,'test-secret');assert.ok(exported.students.find(s=>s.id==='N17').tasks.every(v=>v.finalReview.confirmedAt));
 const csv=await req('/api/admin/tasks.csv',undefined,'test-secret');assert.match(csv,/学生最终原文/);assert.match(csv,/整理后的实验步骤/);
});
test('independent model rejects research-question output for experiment design and never falls back to Coze',async t=>{
 const {summarizeFinal}=await import('../lib/ai.mjs');
 let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;return Response.json({choices:[{message:{content:JSON.stringify({text:'研究问题：瓢虫的分布和环境有什么关系？'})}}]});});
 const config={AI_MODE:'coze',COZE_TOKEN:'existing-coze-token',COZE_BOT_DESIGN:'existing-bot'};
 await assert.rejects(summarizeFinal({env:config,stage:'D',original:{text:'观察环境并记录瓢虫数量'}}),/尚未配置/);assert.equal(calls,0);
 await assert.rejects(summarizeFinal({env:{...config,SUMMARY_API_KEY:'stub',SUMMARY_API_BASE:'https://summary.example/v1',SUMMARY_MODEL:'general'},stage:'D',original:{text:'观察环境并记录瓢虫数量'}}),/不是实验设计/);assert.equal(calls,1);
});

test('countdown unlocks the final form without replacing unfinished input',async t=>{
 objects.clear();
 const {token}=await login('N11');
 await explore(token);
 await initial(token,'W','初步问题');
 let currentTime=10000;
 const date=t.mock.method(Date,'now',()=>currentTime);
 try{
  await renderResumedStudent(t,token,state=>{
   state.tasks.find(task=>task.key==='W').unlockAt=new Date(10500).toISOString();
   return state;
  },(root,tick)=>{
   const draft=root.querySelector('#edit-initial-0');
   draft.value='尚未保存的修改';
   assert.equal(root.querySelector('#timer').textContent,'00:01');
   assert.equal(root.querySelector('#final-form'),null);
   currentTime=10500;
   tick();
   assert.equal(root.querySelector('#timer').textContent,'已解锁');
   assert.equal(root.querySelector('#edit-initial-0').value,'尚未保存的修改');
   assert.ok(root.querySelector('#final-form'));
  });
 }finally{date.mock.restore();}
});

