import {api} from './api.js?v=2.0.0';
import {natureCatalog,experimentMethods} from './nature-content.js?v=2.4.2';
const root=document.querySelector('#app'),identity=document.querySelector('#identity'),toast=document.querySelector('#toast');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let token=sessionStorage.getItem('nature-token')||'',state=null,busy=false,selectedCategory=null,selectedItem=null,activeMethod=null,timerId=null,saveTimer=null,viewingExplorer=false;
const directions=['预见性研究','不可预测性研究'];
const post=(path,data)=>api(path,{method:'POST',data:{...data,...(state&&typeof state.revision==='number'?{revision:state.revision}:{})},token});
function notify(s){toast.textContent=s;toast.classList.add('visible');setTimeout(()=>toast.classList.remove('visible'),3800);}
const speech=globalThis.speechSynthesis;
const canRead=!!speech&&typeof globalThis.SpeechSynthesisUtterance==='function';
let autoRead=sessionStorage.getItem('nature-auto-read')==='on',reading=null;
function speechControls(){
 return canRead?`<div class="speech-controls"><button type="button" data-auto-read aria-pressed="${autoRead}">${autoRead?'🔊 自动播报：开':'🔇 自动播报：关'}</button><button type="button" data-stop-read ${reading?'':'hidden'}>停止朗读</button></div>`:'';
}
function syncSpeechControls(){
 const toggle=root.querySelector('[data-auto-read]'),stop=root.querySelector('[data-stop-read]');
 if(toggle){toggle.textContent=autoRead?'🔊 自动播报：开':'🔇 自动播报：关';toggle.setAttribute('aria-pressed',String(autoRead));}
 if(stop)stop.hidden=!reading;
}
function stopReading(){
 if(!reading)return;
 reading=null;
 speech.cancel();
 syncSpeechControls();
}
function readReply(text){
 if(!canRead||!text)return;
 const spokenText=text.replace(/[0-9#*]\uFE0F?\u20E3|[\p{Extended_Pictographic}\p{Emoji_Presentation}\p{Emoji_Modifier}\uFE0E\uFE0F\u200D\u{E0020}-\u{E007F}]/gu,'').trim();
 if(!spokenText||!/[\p{L}\p{N}]/u.test(spokenText))return;
 stopReading();
 const utterance=new SpeechSynthesisUtterance(spokenText);
 utterance.lang='zh-CN';
 const voices=speech.getVoices().filter(voice=>/^zh[-_]CN$/i.test(voice.lang));
 const naturalVoice=voices.find(voice=>/natural|neural|自然|晓晓|xiaoxiao/i.test(voice.name));
 if(naturalVoice)utterance.voice=naturalVoice;
 const finish=()=>{if(reading!==utterance)return;reading=null;syncSpeechControls();};
 utterance.onend=finish;
 utterance.onerror=event=>{if(reading!==utterance)return;finish();if(event.error!=='canceled'&&event.error!=='interrupted')notify('语音播放失败，请点击该条回复的朗读按钮重试。');};
 reading=utterance;
 syncSpeechControls();
 try{speech.speak(utterance);}catch{finish();notify('当前浏览器无法播放语音。');}
}
function replyReadButton(m){
 return canRead&&m.role==='assistant'&&m.status!=='failed'&&m.content?.trim()?'<button type="button" class="reply-read" data-read-reply>🔊 朗读这条回复</button>':'';
}
function voiceButton(id){return `<button type="button" class="voice-btn" data-voice="${id}" title="语音输入">🎙️ 语音输入</button>`;}
let activeVoice=null;
function stopVoice(){const session=activeVoice;if(!session)return;activeVoice=null;session.button.textContent='🎙️ 语音输入';session.button.setAttribute?.('aria-pressed','false');session.button.classList?.remove('recording');try{session.rec.stop();}catch{}}
function wireVoice(scope=root){scope.querySelectorAll('[data-voice]').forEach(button=>button.onclick=()=>{
 if(activeVoice?.button===button){stopVoice();return;}
 stopVoice();
 const Speech=window.SpeechRecognition||window.webkitSpeechRecognition;if(!Speech){notify('当前浏览器暂不支持语音输入，请使用 Chrome 或 Edge。');return;}
 const target=root.querySelector('#'+button.dataset.voice);if(!target||target.disabled)return;
 const rec=new Speech();rec.lang='zh-CN';rec.continuous=true;rec.interimResults=false;
 const session={button,rec,target};activeVoice=session;button.textContent='⏹ 结束语音';button.setAttribute?.('aria-pressed','true');button.classList?.add('recording');
 rec.onresult=e=>{if(target.isConnected===false)return;let added='';for(let i=e.resultIndex||0;i<e.results.length;i++)if(e.results[i].isFinal!==false)added+=e.results[i][0].transcript;if(added){target.value=(target.value+added).slice(0,target.maxLength>0?target.maxLength:Infinity);target.dispatchEvent(new Event('input',{bubbles:true}));}};
 rec.onerror=e=>{if(e.error==='no-speech')return;if(activeVoice===session){stopVoice();notify('语音识别未成功，请检查麦克风权限或网络后重试。');}};
 rec.onend=()=>{if(activeVoice!==session)return;if(target.isConnected===false){stopVoice();return;}try{rec.start();}catch{stopVoice();}};
 try{rec.start();}catch{stopVoice();notify('无法开始语音输入，请重试。');}
});}
function adopt(s){state=s;sessionStorage.setItem('nature-token',token);}
async function startLogin(){identity.innerHTML='<a class="teacher-entry" href="/admin.html">教师后台 ↗</a>';root.innerHTML='<div class="loading">正在加载学生名单…</div>';try{const r=await api('/api/roster');root.innerHTML=`<section class="welcome"><div class="welcome-art"><div class="orbit orbit-one"></div><div class="orbit orbit-two"></div><img src="icon.svg" alt=""><span class="spark">✦</span><span class="spark second">✧</span><div class="art-label">NATURE EXPLORER</div></div><div class="welcome-content"><div class="eyebrow">自然小侦探 · 科学探究</div><h1>发现自然的<br>奇妙秘密<span>。</span></h1><p>从观察开始，提出自己的问题，<br>一步一步寻找科学证据。</p><form id="login-form"><label for="student">请选择你的姓名</label><select id="student" required><option value="">请选择姓名</option>${r.students.slice().sort((a,b)=>a.name.localeCompare(b.name,'zh-CN')).map(s=>`<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select><button class="primary" type="submit">进入探究平台 →</button></form><p class="micro">再次登录时，平台会自动恢复你上次的学习进度。</p></div></section>`;root.querySelector('#login-form').onsubmit=async e=>{e.preventDefault();const btn=e.target.querySelector('button');btn.disabled=true;try{const x=await post('/api/login',{id:root.querySelector('#student').value});token=x.token;sessionStorage.setItem('nature-token',token);adopt(x.state);render();}catch(err){notify(err.message);btn.disabled=false;}};}catch(e){root.innerHTML=`<section class="panel error"><h2>平台暂时无法连接</h2><p>${esc(e.message)}</p><button class="primary" id="retry">重新连接</button></section>`;root.querySelector('#retry').onclick=startLogin;}}
async function logout(){stopReading();stopVoice();sessionStorage.removeItem('nature-token');token='';state=null;viewingExplorer=false;selectedCategory=null;selectedItem=null;startLogin();}
function header(){identity.innerHTML=`<span class="name-pill"><i></i>${esc(state.student.name)}</span><button class="subtle" id="logout">退出/切换</button>`;identity.querySelector('#logout').onclick=logout;}
function render(){if(!state)return;stopVoice();clearInterval(timerId);root.classList?.remove('study-page','explore-page');header();if(viewingExplorer||!state.exploration?.completedAt){renderExplorer();return;}const task=state.tasks.find(t=>t.key===state.current);if(!task){renderCompletion();return;}renderTask(task);}
function compactSummary(value){
 return (value||'').replace(/\r\n?/g,'\n')
  .replace(/(^|\n)([ \t]*\d+[.、][ \t]*[^\n。！？!?]{1,40})\n(?:[ \t]*\n)+(?=(?![ \t]*\d+[.、])[^\n]*\S)/g,'$1$2\n')
  .replace(/\n(?:[ \t]*\n){2,}/g,'\n\n');
}
function assistantMessage(content){
 return String(content||'').replace(/^[ \t]*#{1,6}[ \t]*/gm,'').replace(/\*{1,3}/g,'').replace(/^[ \t]*[-+][ \t]+/gm,'• ');
}
function designSummary(text){
 return compactSummary(text||'').split('\n').map(line=>{
  const match=line.match(/^\s*(?:#{1,6}\s*)?(?:\*{1,2})?(总体(?:实验|研究)设计|实验需要记录的内容)(?:\*{1,2})?\s*(?:[：:]\s*(.*))?\s*$/);
  return match?`<strong class="design-summary-heading">${esc(match[1])}</strong>${esc(match[2]||'')}`:esc(line);
 }).join('\n').replace(/(<\/strong>)\n+/g,'$1');
}
function initialDesignFields(id,overview,records){
 return [[id,'总体实验设计',overview,'先写下你打算怎么做…'],[id+'-records','实验需要记录的内容',records,'先想想要观察或记下什么…']].map(([key,label,value,placeholder])=>`<div class="initial-design-field"><div class="design-field-heading"><label for="${key}">${label}</label>${voiceButton(key)}</div><textarea id="${key}" rows="4" maxlength="8000" placeholder="${placeholder}">${esc(value||'')}</textarea></div>`).join('');
}
function renderCompletion(){
 const topic=state.exploration.topic||state.exploration.itemTitle;
 root.innerHTML=`<section class="completion-heading"><div><h1>我的探究成果</h1>${topic?`<p>研究主题：${esc(topic)}</p>`:''}</div><button class="subtle" data-topic>查看或修改研究主题</button></section><div class="completion-grid">${state.tasks.map(t=>{
  const summary=t.finalReview?.status==='confirmed'?t.finalReview.summary:null;
  const answer=t.key==='W'?questionList(summary?.questions||t.finalQuestions,summary?.text||t.finalAnswer):(t.key==='D'?designSummary:esc)(summary?compactSummary(summary.text):t.finalAnswer||(!t.chat?t.initial:'')||'');
  return `<article class="panel completion-card"><h2 class="tone-${t.key}">${t.letter?esc(t.letter)+' · ':''}${esc(t.title)}</h2><div class="completion-answer">${summary?'':'<p class="micro">早期记录 · 已保存的答案</p>'}${answer||'<p class="micro">暂无已保存的成果。</p>'}${designAttachment(t.finalReview?.original,true)}</div></article>`;
 }).join('')}</div>`;
}
function scrollMessages(){const box=root.querySelector('#messages')||root.querySelector('#explorer-messages');if(box)box.scrollTop=box.scrollHeight;}
function renderExplorer(){stopVoice();root.classList?.add('explore-page');const cat=natureCatalog.find(x=>x.id===selectedCategory),item=selectedItem==='other'&&cat?{id:'other',title:'其他',custom:true}:cat?.items.find(x=>x.id===selectedItem),explore=state.exploration; const article=item&&!item.custom?[item.intro,...item.facts].join("\n"):'';
 if(!cat){root.innerHTML=`<section class="intro"><div><span class="eyebrow">第一站 · 自然主题探索</span><h1>自然小侦探，出发！</h1><p class="micro">先选一个感兴趣的自然主题，像翻阅百科全书一样认识它。</p></div></section><div class="nature-grid category-grid">${natureCatalog.map(c=>`<button class="nature-card" data-cat="${c.id}"><span class="nature-emoji">${c.icon}</span><b>${esc(c.title)}</b><small>${esc(c.description)}</small></button>`).join('')}</div>`;}
 else if(!item){root.innerHTML=`<div class="crumb"><button class="subtle" id="back-cats">← 全部主题</button><span>/ ${esc(cat.title)}</span></div><section class="intro"><div><span class="eyebrow">自然主题探索</span><h1>${cat.icon} ${esc(cat.title)}</h1><p class="micro">${esc(cat.description)} 选择一个具体对象继续探索。</p></div></section><div class="nature-grid small-grid">${cat.items.map(x=>`<button class="nature-card" data-item="${x.id}"><img src="${esc(x.image)}" alt="" loading="lazy"><b>${esc(x.title)}</b><small>点击阅读知识</small></button>`).join('')}<button class="nature-card" data-item="other"><span class="nature-emoji">＋</span><b>其他</b><small>填写自己的研究主题</small></button></div>`;}
 else {root.innerHTML=`<div class="crumb"><button class="subtle" id="back-cats">← 全部主题</button><button class="subtle" id="back-items">${esc(cat.title)} / 返回分类</button><span>/ ${esc(item.title)}</span></div><div class="encyclopedia-layout"><article class="panel encyclopedia ${item.custom?'custom-topic':''}">${item.custom?'':`<div class="ency-body"><img class="ency-image" src="${esc(item.image)}" alt="${esc(item.title)}"><span class="eyebrow">自然百科 · ${esc(cat.title)}</span><h1>${esc(item.title)}</h1><p class="lead">${esc(item.intro)}</p>${item.videoUrl?`<a class="method-open encyclopedia-video" href="${esc(item.videoUrl)}" target="_blank" rel="noopener noreferrer">▶ 观看科普短片（新窗口）</a>`:''}<h3>🔎 有趣的科学知识</h3><ul>${item.facts.map(x=>`<li>${esc(x)}</li>`).join('')}</ul><h3>💡 小侦探思考</h3><ul>${item.questions.map(x=>`<li>${esc(x)}</li>`).join('')}</ul><div class="ency-observe"><h3>🌿 观察小任务</h3><p>${esc(item.observation||'观察并记录你发现的现象，不打扰自然环境。')}</p></div></div>`}<div class="topic-submit"><label for="topic">我想进一步研究的主题</label><textarea id="topic" maxlength="${item.custom?100:1000}" placeholder="${item.custom?'填写你想研究的主题，例如蒲公英':'例如：蚯蚓、绿豆、彩虹'}">${esc(viewingExplorer&&(explore.item!==item.id||explore.category!==cat.id)?'':explore.topic||'')}</textarea>${voiceButton('topic')}<p class="micro">写下一个你感兴趣的简单主题即可。</p><button class="primary" id="finish-explore"> ${viewingExplorer?'保存主题并返回探究':'完成探索，进入探究 →'}</button></div></article><aside class="panel explorer-chat"><div class="pane-head"><span class="pane-index">AI</span><div><h3>自然小侦探</h3><small>百科问答伙伴</small></div>${speechControls()}<span class="online"></span></div><div class="messages explorer-messages" id="explorer-messages">${(explore.messages||[]).map(m=>`<div class="message ${m.role==='user'?'user':'ai'}"><span class="message-label">${m.role==='user'?'我':'自然小侦探'}</span><div class="bubble">${esc(m.role==='user'?m.content:assistantMessage(m.content))}</div>${replyReadButton(m)}${m.status==='failed'?'<small class="chat-failed">未收到回复 · '+esc(m.error||'请重试')+'</small>':''}</div>`).join('')||'<div class="empty-chat"><p>你好！我可以帮你认识自然、解释科学现象。你想知道什么？</p></div>'}</div><form id="explorer-chat-form" class="chat-form"><textarea id="explorer-chat-input" rows="2" maxlength="4000" placeholder="向自然小侦探提问…" required></textarea>${voiceButton('explorer-chat-input')}<button class="primary send">发送</button></form></aside></div>`;}
 if(viewingExplorer)root.innerHTML='<div class="topic-return"><button class="subtle" data-topic-return>← 返回当前探究阶段（不修改主题）</button></div>'+root.innerHTML;
 if(root.querySelector('#back-cats'))root.querySelector('#back-cats').onclick=()=>{if(busy)return;selectedCategory=null;selectedItem=null;renderExplorer();};
 if(root.querySelector('#back-items'))root.querySelector('#back-items').onclick=()=>{if(busy)return;selectedItem=null;renderExplorer();};
 root.querySelectorAll('[data-cat]').forEach(b=>b.onclick=()=>{if(busy)return;selectedCategory=b.dataset.cat;selectedItem=null;renderExplorer();});
 root.querySelectorAll('[data-item]').forEach(b=>b.onclick=()=>{if(busy)return;selectedItem=b.dataset.item;renderExplorer();});

 const form=root.querySelector('#explorer-chat-form');if(form)form.onsubmit=async e=>{e.preventDefault();if(busy)return;const input=root.querySelector('#explorer-chat-input'),value=input.value.trim(),topic=root.querySelector('#topic')?.value||'';if(!value)return;const send=form.querySelector('.send');send.disabled=true;send.textContent='等待回复…';busy=true;try{const x=await post('/api/exploration/chat',{text:value,requestId:crypto.randomUUID(),categoryTitle:cat.title,itemTitle:item.custom?topic.trim():item.title,topic,currentArticle:article});adopt(x.state);renderExplorer();if(root.querySelector('#topic'))root.querySelector('#topic').value=topic;if(x.chatError){showChatError(x.chatError);root.querySelector('#explorer-chat-input').value=value;}else if(autoRead)readReply(x.answer);}catch(err){showChatError(err.message);}finally{busy=false;send.disabled=false;send.textContent='发送';}};
 const finish=root.querySelector('#finish-explore');if(finish)finish.onclick=async()=>{const topic=root.querySelector('#topic').value.trim();if(!topic)return notify('请先填写你想研究的主题');if(busy)return notify('请等待智能体回复');if(viewingExplorer&&(topic!==explore.topic||item.id!==explore.item||cat.id!==explore.category)&&!confirm('修改主题后将重新开始探究阶段，原来的学习记录会保存在历史版本中。确定修改吗？'))return;finish.disabled=true;try{const x=await post('/api/exploration',{revise:viewingExplorer,category:cat.id,categoryTitle:cat.title,item:item.id,itemTitle:item.custom?topic:item.title,topic,knowledge:article});adopt(x);viewingExplorer=false;render();notify('探索记录已保存，开始你的探究吧！');}catch(e){notify(e.message);finish.disabled=false;}};
 wireVoice();scrollMessages();
}
function stepper(){return `<nav class="steps">${state.tasks.map((t,i)=>`<div class="step ${t.completedAt?'done':state.current===t.key?'active':'locked'}"><div class="step-num">${t.completedAt?'✓':t.letter||String(i+1).padStart(2,'0')}</div><div><b>${esc(t.title)}</b><small>${t.completedAt?'已完成':state.current===t.key?'进行中':'待开始'}</small></div></div>`).join('')}</nav>`;}
function timerMarkup(t){if(state.student.test)return '<div class="timer-card"><b>测试账号 · 最终成果已解锁</b></div>';return `<div class="timer-card"><div><b>交流倒计时</b><small>满 15 分钟解锁最终成果</small></div><strong id="timer" data-unlock="${esc(t.unlockAt)}">15:00</strong></div>`;}
function showChatError(message){notify(message);const messages=root.querySelector('#messages')||root.querySelector('#explorer-messages');if(messages){messages.insertAdjacentHTML?.('beforeend','<div class="chat-failed" role="alert">智能体暂未回复：'+esc(message)+'。请重新发送或联系老师。</div>');messages.scrollTop=messages.scrollHeight;}}
function questionFields(prefix,values,locked=false){return '<div class="question-fields">'+directions.map((d,i)=>`<div class="question-field"><label for="${prefix}-${i}">${d}</label><textarea id="${prefix}-${i}" maxlength="2400" placeholder="${locked?'倒计时结束后可填写':'写下这个方面的问题…'}" ${locked?'disabled':'required'}>${esc(values?.[d]||'')}</textarea>${locked?'<span class="field-lock">🔒 未解锁</span>':voiceButton(prefix+'-'+i)}</div>`).join('')+'</div>';}
function questionList(questions,fallback){return questions?'<dl class="question-list">'+directions.map(d=>`<div><dt>${d}</dt><dd>${esc(questions[d]||'未填写')}</dd></div>`).join('')+'</dl>':esc(fallback||'');}
function researchQuestionPanel(showGuidance=true){
 const question=state.tasks.find(t=>t.key==='W');
 if(!question?.completedAt||!question.finalAnswer?.trim())return '<section class="panel research-question" aria-labelledby="research-question-title"><h2 id="research-question-title">我的研究问题</h2><p>请先完成上一阶段并确认最终研究问题，再围绕它设计实验。</p></section>';
 return `<section class="panel research-question" aria-labelledby="research-question-title"><h2 id="research-question-title">已确认的研究问题</h2><div class="research-question-text">${questionList(question.finalQuestions,question.finalAnswer)}</div>${showGuidance?`<p class="research-guidance">请围绕这个研究问题设计实验，收集证据回答两个方面。</p>`:''}</section>`;
}
function confirmedDesignPanel(){const d=state.tasks.find(x=>x.key==='D'&&x.completedAt);return d?.finalAnswer?`<section class="panel research-question"><h2>已确认的实验设计</h2><div class="research-question-text">${designSummary(d.finalAnswer)}</div></section>`:'';}
function wireInitialEditor(t){
 const form=root.querySelector('#edit-initial');
 const multi=t.key==='W';
 const read=()=>multi?{questions:Object.fromEntries(directions.map((label,i)=>[label,root.querySelector('#edit-initial-'+i).value.trim()]))}:{text:root.querySelector('#edit-initial-text').value.trim(),records:root.querySelector('#edit-initial-text-records').value.trim()};
 const status=form.querySelector('[role="status"]');
 let saved=JSON.stringify(read()),timer;
 const dirty=()=>JSON.stringify(read())!==saved;
 const save=async()=>{
  clearTimeout(timer);
  if(!dirty())return;
  const data=read();
  if((multi?Object.values(data.questions):[data.text]).some(value=>!value))throw Error('请填写完整的初步想法后再继续。');
  status.textContent='正在保存…';
  try{
   adopt(await post('/api/task/'+t.key+'/initial-edit',data));
   saved=JSON.stringify(data);
   status.textContent=dirty()?'有修改待保存':'已保存';
  }catch(error){status.textContent='保存失败，可重试。';throw error;}
 };
 form.oninput=()=>{
  status.textContent='有修改待保存';
  clearTimeout(timer);
  timer=setTimeout(()=>form.requestSubmit(),650);
 };
 form.onsubmit=async event=>{
  event.preventDefault();
  if(busy){if(dirty())timer=setTimeout(()=>form.requestSubmit(),650);return;}
  busy=true;
  try{await save();}catch(error){status.textContent=error.message;}finally{busy=false;}
 };
 return {save,dirty,lock:value=>{form.querySelector('fieldset').disabled=value;}};
}
function designAttachment(value,collapsed=false){
 if(!value)return '';
 const image=typeof value.image==='string'&&/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(value.image)?value.image:'';
 if(collapsed)return image||value.note?`<details class="portfolio-attachment"><summary>实验辅助材料（点击查看）</summary>${designAttachment(value)}</details>`:'';
 return image||value.note?`<div class="design-attachment">${image?`<img src="${esc(image)}" alt="学生上传的实验辅助材料">`:''}${value.note?`<p>${esc(value.note)}</p>`:''}</div>`:'';
}
function designFields(t,locked=false){
 const draft=t.designDraft||{};
 const fieldState=locked?'disabled placeholder="倒计时结束后可填写"':'required';
 const fieldAction=id=>locked?'<span class="field-lock">🔒 未解锁</span>':voiceButton(id);
 return `<div class="design-final-fields">
  <div class="design-field-heading"><label for="final-input">总体实验设计</label>${fieldAction('final-input')}</div>
  <textarea id="final-input" maxlength="3500" ${fieldState}>${esc(draft.overview??t.finalDraft??'')}</textarea>
  <div class="design-field-heading"><label for="design-records">实验需要记录的内容</label>${fieldAction('design-records')}</div>
  <textarea id="design-records" maxlength="3500" ${fieldState}>${esc(draft.records??'')}</textarea>
  ${locked?`<div class="design-materials"><strong>实验辅助材料（选填）</strong><p class="micro">倒计时结束后可添加图片。</p><button type="button" class="design-image-add locked-image-add" aria-label="添加实验辅助材料图片（未解锁）" disabled>＋</button></div>`:`<div class="design-materials">
   <label for="design-image"><strong>实验辅助材料（选填）</strong></label>
   <p id="design-image-help" class="micro">可添加手绘记录表、实验示意图或其他辅助材料的图片。</p>
   <div class="design-image-actions">
    <div id="design-image-preview">${designAttachment({image:draft.image})}</div>
    <label class="design-image-add"><span aria-hidden="true">＋</span><input id="design-image" type="file" accept="image/jpeg,image/png,image/webp" aria-label="添加或更换辅助材料图片" aria-describedby="design-image-help"></label>
    <button id="remove-design-image" type="button" class="subtle" ${draft.image?'':'hidden'}>移除图片</button>
   </div>
  </div>`}
 </div>`;
}
async function prepareDesignImage(file){
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>20*1024*1024)throw Error('请选择 20 MB 以内的 JPG、PNG 或 WebP 图片。');
 const bitmap=await createImageBitmap(file);
 try{
  const canvas=document.createElement('canvas'),scale=Math.min(1,1200/Math.max(bitmap.width,bitmap.height));
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));
  canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const context=canvas.getContext('2d');
  context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
  context.drawImage(bitmap,0,0,canvas.width,canvas.height);
  for(const quality of [0.8,0.6,0.4,0.25]){
   const result=canvas.toDataURL('image/jpeg',quality);
   if(result.length<=220000)return result;
  }
  throw Error('图片过于复杂，请裁剪后重试。');
 }finally{bitmap.close();}
}
function wireEntry(t,formSelector,field,prefix,editor){
 const form=root.querySelector(formSelector),multi=t.key==='W';if(!form)return;
 const inputs=multi?directions.map((_,i)=>root.querySelector('#'+prefix+'-'+i)):[root.querySelector('#'+prefix)];
 const design=field==='final'&&t.key==='D';
 const initialRecords=field==='initial'&&t.key==='D'?root.querySelector('#'+prefix+'-records'):null;
 if(initialRecords)inputs.push(initialRecords);
 let image=t.designDraft?.image||'',imagePending=false;
 if(design){
  const file=root.querySelector('#design-image'),preview=root.querySelector('#design-image-preview'),remove=root.querySelector('#remove-design-image');
  const refresh=()=>{preview.innerHTML=designAttachment({image});remove.hidden=!image;};
  file.onchange=async()=>{
   if(!file.files[0])return;
   imagePending=true;file.disabled=true;
   try{image=await prepareDesignImage(file.files[0]);refresh();}
   catch(error){notify(error.message||'无法读取所选图片。');}
   finally{imagePending=false;file.disabled=false;file.value='';}
  };
  remove.onclick=()=>{if(!imagePending){image='';refresh();}};
 }
 const get=()=>design?{overview:inputs[0].value,records:root.querySelector('#design-records').value,note:t.designDraft?.note||'',image}:multi?{questions:Object.fromEntries(directions.map((d,i)=>[d,inputs[i].value]))}:{text:inputs[0].value,...(initialRecords?{records:initialRecords.value}:{})};
 const draftKey=field+'Draft'+(multi?'Questions':'');
 for(const input of inputs)if(input&&!design)input.oninput=()=>{const d=get();t[draftKey]=multi?d.questions:d.text;if(initialRecords)t.initialDraftRecords=d.records;clearTimeout(saveTimer);saveTimer=setTimeout(()=>post('/api/task/'+t.key+'/draft',{field,...d}).catch(()=>{}),500);};
 form.onsubmit=async e=>{e.preventDefault();if(busy)return notify('请等待智能体回复');const d=get();if(imagePending)return notify('正在处理图片，请稍候。');if(design?!(d.overview.trim()&&d.records.trim()):multi?directions.some(x=>!d.questions[x].trim()):!d.text.trim())return notify(design?'请填写总体实验设计和实验需要记录的内容':multi?'请分别填写两个方面的研究问题':'请先填写内容');clearTimeout(saveTimer);try{if(field==='final'||!t.chat){busy=true;const button=form.querySelector('button.primary');if(button){button.disabled=true;button.textContent='正在整理表述…';}try{editor?.lock(true);await editor?.save();adopt(await post('/api/task/'+t.key+'/summary',d));}finally{editor?.lock(false);busy=false;if(button){button.disabled=false;button.textContent='提交并整理表述 →';}}render();}else{adopt(await post('/api/task/'+t.key+'/'+field,d));render();notify('学习记录已保存。');}}catch(err){notify(err.message);}};
 return design?{draft:get,imagePending:()=>imagePending}:null;
}
function renderReview(t){
 const titles={K:'确认已知内容',W:'确认研究问题成果',D:'确认实验设计成果',L:'确认学习回顾'};
 const r=t.pendingReview,ready=r.status==='ready'&&r.source==='general-model'&&r.stage===t.key,format=(value,organized=false)=>t.key==='W'?questionList(value?.questions,''):(t.key==='D'?designSummary:esc)(organized?compactSummary(value?.text):value?.text||'');
 root.innerHTML=`<section class="review-heading"><h1>${titles[t.key]}</h1><p>独立文字整理助手只整理你的文字表达，不替你增加研究内容。请认真比较左右两栏，确认符合自己的原意。</p></section><section class="review-grid"><article class="panel review-card"><h2>学生填写的最终答案 · 原文</h2><div class="review-body">${format(r.original)}</div></article><article class="panel review-card"><h2>独立文字整理助手 · 整理后的答案</h2><div class="review-body">${ready?format(r.summary,true):(r.status==='failed'?'<p class="chat-failed" role="alert">整理失败：'+esc(r.error||'请重新总结')+'</p><p class="micro">原文已保存，可点击重新总结。</p>':'<p class="micro">旧版或尚未完成的结果不可直接确认，请点击重新总结。</p>')}</div></article></section><div class="review-actions"><button id="review-edit" class="subtle">← 返回修改原文</button><div class="review-controls"><button id="review-retry" class="method-open">↻ 重新总结</button>${ready?'<button id="review-confirm" class="primary">确认整理后的答案，'+(state.tasks.at(-1)?.key===t.key?'查看探究成果':'进入下一阶段')+' →</button>':''}</div></div>`;
 const edit=root.querySelector('#review-edit'),confirm=root.querySelector('#review-confirm'),retry=root.querySelector('#review-retry');
 const run=async(action,data,button,label)=>{
  if(busy)return;
  busy=true;
  const buttons=[edit,confirm,retry].filter(Boolean),originalLabel=button.textContent;
  buttons.forEach(control=>control.disabled=true);
  button.textContent=label;
  try{adopt(await post('/api/task/'+t.key+'/'+action,data));render();}
  catch(e){notify(e.message);}
  finally{busy=false;buttons.forEach(control=>control.disabled=false);button.textContent=originalLabel;}
 };
 edit.onclick=()=>run('summary-edit',{},edit,'正在返回…');
 if(confirm)confirm.onclick=()=>run('confirm-summary',{reviewId:r.id},confirm,'正在确认…');
 retry.onclick=()=>run('summary',r.original,retry,'正在重新总结…');
}
function renderTask(t){
 root.classList?.add('study-page');
 if(t.pendingReview){renderReview(t);return;}
 const done=state.tasks.filter(x=>x.completedAt).length,idx=state.tasks.indexOf(t),prev=idx>0?state.tasks[idx-1]:null;
 const progress=`<section class="study-overview"><div class="study-topline"><div class="study-title"><h1>我的探究手册</h1><span class="topic-pill">研究主题：${esc(state.exploration.topic||state.exploration.itemTitle||'未填写')}</span></div><div class="study-nav">${t.key==='D'?'<button type="button" class="method-open" id="methods-toggle">📘 实验方法介绍</button>':''}<button class="subtle" data-topic>← 查看或修改研究主题</button>${prev&&prev.completedAt?'<button class="subtle" data-revise="'+prev.key+'">← 返回上一阶段修改</button>':''}</div></div><div class="study-progressline">${stepper()}<div class="progress"><div><b>学习进度</b><span>${done}/${state.tasks.length}</span></div><div class="track"><i style="width:${100*done/state.tasks.length}%"></i></div></div></div></section>${t.key==='D'?researchQuestionPanel():''}`;
 const heading=`<div class="task-head tone-${esc(t.key)}"><div class="task-icon">${t.letter|| (t.key==='W'?'?':'⌁')}</div><div><h2>${esc(t.title)}</h2><p>${esc(t.prompt)}</p></div></div>`;
 if(!t.chat||t.initial===null){
 const isW=t.key==='W',formId='initial-form',prefix='stage-initial';
 const entry=`<section class="panel solo">${heading}<form id="${formId}" class="solo-body ${t.key==='D'?'initial-design-entry':''}"><label>${esc(t.input)}</label>${isW?questionFields(prefix,t.initialDraftQuestions):t.key==='D'?initialDesignFields(prefix,t.initialDraft||t.initial,t.initialDraftRecords??t.initialRecords):`<textarea id="${prefix}" maxlength="8000" placeholder="先独立写下你的初步想法…">${esc(t.initialDraft||t.initial||'')}</textarea>${voiceButton(prefix)}`}<div class="submit-row"><span class="micro">${t.chat?(state.student.test?'提交后即可填写最终成果。':'提交后开始 15 分钟交流计时。'):'你的原始输入会被完整保存。'}</span><button class="primary">${t.chat?'提交初步想法并开始交流 →':'提交并整理表述 →'}</button></div></form></section>`+(t.key==='D'?methodsPanel():'');
 root.innerHTML=progress+(t.key==='L'?`<div class="reflection-layout"><div class="reflection-context">${researchQuestionPanel(false)}${confirmedDesignPanel()}</div>${entry}</div>`:entry);
 wireEntry(t,'#'+formId,'initial',prefix);wireVoice();return;
 }
 const isUnlocked=state.student.test||Date.now()>=Date.parse(t.unlockAt||'9999-01-01'),isW=t.key==='W';
 root.innerHTML=`${progress}<section class="task-toolbar"><div class="panel task-banner">${heading}</div>${timerMarkup(t)}</section><section class="workspace ${isW?'':'design-workspace'}"><article class="panel pane original"><div class="pane-head"><span class="pane-index">01</span><div><h3>${esc(t.input)}</h3><small>你的初步想法</small></div></div><form id="edit-initial" class="original-text"><fieldset>${isW?(!t.initialQuestions?`<p>原先填写的内容</p><p>${esc(t.initial)}</p>`:'')+questionFields('edit-initial',t.initialQuestions):initialDesignFields('edit-initial-text',t.initial,t.initialRecords)}</fieldset><div class="initial-edit-actions"><small role="status">修改后自动保存</small><button type="submit" class="method-open">保存修改</button></div></form><div class="note">接下来可以与自然小问号讨论，也可以继续修改初步想法。</div></article><article class="panel pane chat"><div class="pane-head"><span class="pane-index">02</span><div><h3>和自然小问号聊一聊</h3><small>${isW?'研究问题审核与提示':'实验设计审核与提示'}</small></div>${speechControls()}</div><div id="messages" class="messages">${(t.messages||[]).map(m=>`<div class="message ${m.role==='user'?'user':'ai'}"><span class="message-label">${m.role==='user'?'我':'自然小问号'}</span><div class="bubble">${esc(m.role==='user'?m.content:assistantMessage(m.content))}</div>${replyReadButton(m)}${m.status==='failed'?'<small class="chat-failed">未收到回复 · '+esc(m.error||'请重试')+'</small>':''}</div>`).join('')||'<div class="empty-chat">把你的想法告诉自然小问号，一起完善探究计划。</div>'}</div><form id="chat-form" class="chat-form"><textarea id="chat-input" rows="2" maxlength="4000" placeholder="输入你想说的话…" required></textarea>${voiceButton('chat-input')}<button class="primary send">发送 ↑</button></form></article><article class="panel pane final-pane">${finalPane(t,isW,isUnlocked)}</article></section>${t.key==='D'?methodsPanel():''}`;
 const editor=wireInitialEditor(t);
 let finalForm=wireEntry(t,'#final-form','final','final-input',editor);
 const cf=root.querySelector('#chat-form');cf.onsubmit=async e=>{
 e.preventDefault();if(busy)return;if(finalForm?.imagePending())return notify('正在处理图片，请稍候。');const input=root.querySelector('#chat-input'),value=input.value.trim();if(!value)return;const send=cf.querySelector('.send');busy=true;send.disabled=true;send.textContent='等待回复…';try{
 editor.lock(true);
 await editor.save();
 const requestId=crypto.randomUUID();
 const result=await post('/api/task/'+t.key+'/chat',{text:value,requestId});
 if(finalForm)result.tasks.find(task=>task.key===t.key).designDraft=finalForm.draft();
 adopt(result);busy=false;render();
 if(result.chatError){showChatError(result.chatError);const retry=root.querySelector('#chat-input');if(retry)retry.value=value;}else if(autoRead){
  const reply=result.tasks.find(task=>task.key===t.key)?.messages.find(message=>message.role==='assistant'&&message.request_id===requestId);
  readReply(reply?.content);
 }
 }catch(err){showChatError(err.message);}finally{editor.lock(false);busy=false;send.disabled=false;send.textContent='发送 ↑';}
 };
 startTimer(t,()=>{
  if(isUnlocked)return;
  const pane=root.querySelector('.final-pane');
  pane.innerHTML=finalPane(t,isW,true);
  finalForm=wireEntry(t,'#final-form','final','final-input',editor);
  wireVoice(pane);
 });wireVoice();scrollMessages();
}

function finalPane(t,isW,isUnlocked){return `<div class="pane-head"><span class="pane-index">03</span><div><h3>${esc(t.finalLabel)}</h3><small>${isUnlocked?'已解锁 · 请填写你的最终成果':'完成15分钟交流后解锁'}</small></div></div>${isUnlocked?`<form id="final-form" class="summary-form">${isW?(t.finalDraft&&!t.finalDraftQuestions?'<p class="micro">旧版已保存的答案：'+esc(t.finalDraft)+'</p>':'')+questionFields('final-input',t.finalDraftQuestions||t.finalQuestions):designFields(t)}<button class="primary">提交并整理表述 →</button></form>`:`<div class="locked-summary locked-questions ${isW?'':'locked-design'}"><h4>🔒 最终成果暂时锁定</h4><p>倒计时结束后自动解锁，即可填写。</p>${isW?questionFields('locked-final',t.finalDraftQuestions||t.finalQuestions,true):designFields(t,true)}</div>`}`;}
function startTimer(t,unlock){
 clearInterval(timerId);
 const el=root.querySelector('#timer');
 if(!el)return;
 const update=()=>{
  const seconds=Math.max(0,Math.ceil((Date.parse(t.unlockAt)-Date.now())/1000));
  if(seconds===0){
   el.textContent='已解锁';
   clearInterval(timerId);
   unlock();
   return;
  }
  const minutes=String(Math.floor(seconds/60)).padStart(2,'0');
  const remainder=String(seconds%60).padStart(2,'0');
  el.textContent=minutes+':'+remainder;
 };
 timerId=setInterval(update,1000);
 update();
}
function methodsPanel(){return `<section class="methods-fullscreen" id="methods-content" hidden role="dialog" aria-modal="true" aria-label="实验方法小百科"><div class="methods-header"><button type="button" class="subtle" id="methods-close">← 返回实验设计</button><h1>实验方法小百科</h1><p>选择一种方法，了解科学家怎样寻找答案。</p></div><div class="methods-inner"><div class="method-grid">${experimentMethods.map(m=>`<button type="button" class="method-card" data-method="${m.id}"><img src="${esc(m.image)}" alt="" loading="lazy"><b>${esc(m.title)}</b><small>${esc(m.tag)}</small></button>`).join('')}</div><div id="method-detail">${activeMethod?methodDetail(activeMethod):'<p class="micro">点击上方实验方法查看介绍、例子和步骤。</p>'}</div></div></section>`;}
function methodDetail(id){const m=experimentMethods.find(x=>x.id===id);if(!m)return '';return `<article class="method-detail"><img src="${esc(m.image)}" alt=""><div><h3>${esc(m.title)} · ${esc(m.tag)}</h3><p>${esc(m.summary)}</p><b>举个例子</b><p>${esc(m.example)}</p><b>可以怎样做？</b><ol>${m.steps.map(x=>`<li>${esc(x)}</li>`).join('')}</ol><p class="method-notice">小提醒：${esc(m.notice)}</p></div></article>`;}
root.addEventListener('click',e=>{
 if(e.target.closest('[data-auto-read]')){
  autoRead=!autoRead;
  sessionStorage.setItem('nature-auto-read',autoRead?'on':'off');
  if(!autoRead)stopReading();
  syncSpeechControls();
  return;
 }
 if(e.target.closest('[data-stop-read]')){stopReading();return;}
 const read=e.target.closest('[data-read-reply]');
 if(read){readReply(read.closest('.message')?.querySelector('.bubble')?.textContent);return;}
 if(busy)return;
 if(e.target.closest('[data-topic],[data-topic-return],[data-revise],#back-cats,#back-items,[data-cat],[data-item],#finish-explore'))stopReading();
if(e.target.closest('[data-topic]')){viewingExplorer=true;selectedCategory=state.exploration.category;selectedItem=state.exploration.item;render();return;}if(e.target.closest('[data-topic-return]')){viewingExplorer=false;render();return;}const revise=e.target.closest('[data-revise]');if(revise){post('/api/task/'+revise.dataset.revise+'/revise',{}).then(s=>{adopt(s);render();}).catch(err=>notify(err.message));return;}if(e.target.closest('#methods-toggle')){const x=root.querySelector('#methods-content');if(x){x.hidden=false;root.querySelector('#methods-close')?.focus?.();}return;}if(e.target.closest('#methods-close')){const x=root.querySelector('#methods-content');if(x)x.hidden=true;root.querySelector('#methods-toggle')?.focus?.();return;}const b=e.target.closest('[data-method]');if(b){activeMethod=b.dataset.method;const d=root.querySelector('#method-detail');d.innerHTML=methodDetail(activeMethod);}});
export const studentAppReady=(async()=>{if(token){try{adopt(await api('/api/state',{token}));render();return;}catch(e){if(e.status===401){sessionStorage.removeItem('nature-token');token='';}else{root.innerHTML='<section class="panel error"><h2>学习记录暂未同步</h2><p>请检查网络后重试，不要重复提交。</p><button class="primary" id="reconnect">重新连接</button></section>';root.querySelector('#reconnect').onclick=()=>location.reload();return;}}}startLogin();})();
