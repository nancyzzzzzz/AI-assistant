const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function request(url,token,body,deadline){
 const ms=deadline-Date.now();if(ms<=0)throw Error('智能体回复超时');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),ms);
 try{const r=await fetch(url,{method:body===undefined?'GET':'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:controller.signal});const raw=await r.text();let j;try{j=JSON.parse(raw)}catch{throw Error(`AI 返回非 JSON (${r.status})`)}if(!r.ok||(j.code!==undefined&&j.code!==0))throw Error(`AI 服务请求失败 (${r.status}/${j.code??'-'})`);return j;}
 catch(e){if(controller.signal.aborted)throw Error('智能体回复超时');throw e;}finally{clearTimeout(timer);}
}
export async function reply({env,studentId,stage,task,initial,history=[],prior=[],research,exploration={},userText}){
 const deadline=Date.now()+Math.min(45000,Math.max(1000,Number(env.AI_TIMEOUT_MS)||25000));
 if(env.AI_MODE==='mock')return stage==='explorer'?'你好！我是自然小侦探。你可以告诉我你观察到的自然现象，我们一起寻找线索。':'这是一个很好的探究方向！你能再说说自己准备观察什么、怎样收集证据吗？';
 const token=env.COZE_TOKEN||env.AI_TOKEN||env.AI_TOKEN_A;
 if(!token)throw Error('教师尚未配置 COZE_TOKEN');
 const bot={explorer:env.COZE_BOT_EXPLORER,W:env.COZE_BOT_QUESTION,D:env.COZE_BOT_DESIGN}[stage];
 if(!bot)throw Error(stage==='explorer'?'尚未配置自然小侦探 Bot ID':stage==='W'?'尚未配置研究问题审核 Bot ID':stage==='D'?'尚未配置实验设计审核 Bot ID':'尚未配置 Coze Bot ID');
 const context=[
  '你是一名适合小学三至五年级学生的科学探究助手，请使用儿童能理解的中文。',
  `当前阶段：${stage==='explorer'?'自然百科探索':stage==='W'?'研究问题审核与提示':stage==='D'?'实验设计审核与提示':stage}。`,
  `学生选择的自然主题：${exploration.topic||'尚未确定'}；分类：${exploration.categoryTitle||''}；具体对象：${exploration.itemTitle||''}。当前百科内容：${exploration.currentArticle||''}。`,
  `学生本阶段初步想法：${initial||'尚未填写'}。`,
  task?.direction?`本阶段所选研究方向：${task.direction}。`:'',
  research?`【学生已确认的研究问题与学习背景】\n${JSON.stringify(research)}\n请以此处的最终研究问题为依据检查实验设计。`:'',
  stage==='W'?`此前学习记录：${JSON.stringify(prior)}。`:'',
  stage==='W'?'请帮助学生判断研究问题是否清楚、聚焦、可探究，指出可以改进之处，并通过苏格拉底式问题引导学生自己修改。不要替学生直接写出最终答案。':'',
  stage==='D'?'请帮助学生检查实验设计是否能回答研究问题，关注研究方法、变量/观察项目、材料、步骤、记录方式和安全性。通过提问引导学生完善，不要替学生直接完成。':'',
  stage==='explorer'?'请像自然百科小侦探一样解释知识、回答儿童问题并启发观察；不要直接替学生确定研究主题。':'',
  '平台会保留学生的初步答案和最终确认答案。不要把尚未确认的建议说成学生已经确定的成果。'
 ].filter(Boolean).join('\n');
 const messages=[{role:'user',content_type:'text',content:`【平台提供的学习背景】\n${context}`},...history.slice(-16).map(x=>({role:x.role,content_type:'text',content:x.content,...(x.role==='assistant'?{type:'answer'}:{})})),{role:'user',content_type:'text',content:userText}];
 const base=(env.COZE_BASE||'https://api.coze.cn').replace(/\/$/,'');
 const call=(url,b)=>request(url,token,b,deadline);
 const data=await call(`${base}/v3/chat`,{bot_id:bot,user_id:studentId,stream:false,auto_save_history:false,additional_messages:messages});
 const id=data.data?.id,conv=data.data?.conversation_id;if(!id||!conv)throw Error('智能体未返回会话标识');
 const qs=new URLSearchParams({conversation_id:conv,chat_id:id});let status=data.data.status;
 for(let i=0;i<45&&Date.now()<deadline&&status!=='completed';i++){if(['failed','canceled','requires_action','expired'].includes(status))throw Error('智能体未完成回复');await pause(800);status=(await call(`${base}/v3/chat/retrieve?${qs}`,undefined)).data?.status;}
 if(status!=='completed')throw Error('智能体回复超时');
 const list=await call(`${base}/v3/chat/message/list?${qs}`,undefined);
 const answer=(list.data||[]).filter(m=>m.role==='assistant'&&m.type==='answer'&&m.content_type==='text').map(m=>m.content).join('\n');
 if(!answer.trim())throw Error('智能体没有返回文本');return answer;
}
