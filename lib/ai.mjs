const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function request(url,token,body,deadline){
  const ms=deadline-Date.now();if(ms<=0)throw Error('智能体回复超时');const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),ms);try{
  const r=await fetch(url,{method:body===undefined?'GET':'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:controller.signal});
  const raw=await r.text();let json;try{json=JSON.parse(raw)}catch{throw new Error(`AI 返回非 JSON (${r.status})`)}
  if(!r.ok|| (json.code!==undefined&&json.code!==0))throw new Error(`AI 服务请求失败 (${r.status}/${json.code??'-'})`);
  return json;
  }catch(e){if(controller.signal.aborted)throw Error('智能体回复超时');throw e;}finally{clearTimeout(timer);}
}
const asText=x=>{if(typeof x==='string'){try{return asText(JSON.parse(x))||x}catch{return x}}if(!x||typeof x!=='object')return '';if(Array.isArray(x))return x.map(asText).filter(Boolean).join('\n');for(const k of ['answer','output','reply','text','content','response','result','data']){if(x[k]!=null){const t=asText(x[k]);if(t)return t;}}return '';};
export async function reply({env,group,studentId,task,initial,history,userText,prior}){
  const deadline=Date.now()+Math.min(45000,Math.max(1000,Number(env.AI_TIMEOUT_MS)||25000));
  const call=(url,token,body)=>request(url,token,body,deadline);
  const prefix=`探究主题：蚯蚓。当前任务：${task.title}。学生本任务提交的原始答案：${initial}\n此前已完成任务（如有）：${JSON.stringify(prior)}\n请按你既有的人设与工作流指导学生，用适合小学生的中文交流。仅当需要给出本任务的完整总结时，请将总结分成三个有实际内容的字段，分别以“过去：”“现在：”“将来：”开头。没有足够信息时继续对话，不要输出空模板。`;
  if(env.AI_MODE==='mock'){
    if(/总结|整理|完成/.test(userText)||history.filter(x=>x.role==='user').length>=2)return '【本地测试回复，不用于正式课堂】\n过去：你已经写下了自己的初步想法。\n现在：我们一起明确要观察的现象与条件。\n将来：继续记录观察结果并检验自己的想法。';
    return '【本地测试回复】你能说说你观察到了什么，或者打算怎么验证自己的想法吗？';
  }
  const mode=env[`AI_MODE_${group}`]||env.AI_MODE||'coze';
  const token=env[`AI_TOKEN_${group}`]||env.AI_TOKEN||env.COZE_TOKEN;
  if(!token)throw new Error('教师尚未配置 AI 密钥');
  if(mode==='workflow'){
    const url=env[`WORKFLOW_URL_${group}`];if(!url)throw new Error('教师尚未配置本组工作流地址');
    const data=await call(url,token,{student_id:studentId,task_stage:task.key,task_context:prefix,user_query:userText,conversation_context:JSON.stringify(history),initial_answer:initial});
    const answer=asText(data);if(!answer.trim())throw new Error('工作流未返回可识别的文本');return answer;
  }
  if(mode==='openai'){
    const url=env[`OPENAI_URL_${group}`]||env.OPENAI_URL||'https://api.openai.com/v1/chat/completions';
    const model=env[`OPENAI_MODEL_${group}`]||env.OPENAI_MODEL;if(!model)throw new Error('教师尚未配置模型');
    const extra=env[`AI_INSTRUCTIONS_${group}`]||'';
    const data=await call(url,token,{model,messages:[{role:'system',content:prefix+'\n'+extra},...history.map(x=>({role:x.role,content:x.content})),{role:'user',content:userText}]});
    const answer=data.choices?.[0]?.message?.content;if(typeof answer!=='string'||!answer.trim())throw new Error('AI 没有返回文本');return answer;
  }
  if(mode!=='coze')throw new Error('不支持的 AI_MODE');
  const bot=env[`COZE_BOT_${group}`];if(!bot)throw new Error('教师尚未配置本组智能体 ID');
  const base=(env.COZE_BASE||'https://api.coze.cn').replace(/\/$/,'');
  const data=await call(`${base}/v3/chat`,token,{bot_id:bot,user_id:studentId,stream:false,auto_save_history:true,additional_messages:[{role:'user',content_type:'text',content:prefix},...history.map(x=>({role:x.role,content_type:'text',content:x.content,...(x.role==='assistant'?{type:'answer'}:{})})),{role:'user',content_type:'text',content:userText}]});
  const id=data.data?.id,conv=data.data?.conversation_id;if(!id||!conv)throw new Error('智能体未返回会话标识');
  const qs=new URLSearchParams({conversation_id:conv,chat_id:id});
  let status=data.data.status;
  for(let i=0;i<45&&Date.now()<deadline&&status!=='completed';i++){
    if(['failed','canceled','requires_action','expired'].includes(status))throw new Error('智能体未完成回复');
    await pause(1000);status=(await call(`${base}/v3/chat/retrieve?${qs}`,token)).data?.status;
  }
  if(status!=='completed')throw new Error('智能体回复超时');
  const list=await call(`${base}/v3/chat/message/list?${qs}`,token);
  const answer=(list.data||[]).filter(m=>m.role==='assistant'&&m.type==='answer'&&m.content_type==='text').map(m=>m.content).join('\n');
  if(!answer.trim())throw new Error('智能体没有返回文本');return answer;
}
