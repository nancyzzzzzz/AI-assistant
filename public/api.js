async function once(path,{method='GET',data,token,checkpoint}={}){
 const r=await fetch((window.NATURE_API_BASE||'').replace(/\/$/,'')+path,{method,...(typeof AbortSignal.timeout==='function'?{signal:AbortSignal.timeout(65000)}:{}),cache:'no-store',headers:{...(checkpoint?{'X-Nature-Checkpoint':checkpoint}:{}),...(token?{Authorization:`Bearer ${token}`} :{}),...(data!==undefined?{'Content-Type':'application/json'}:{})},...(data!==undefined?{body:JSON.stringify(data)}:{})});
 let j;try{j=await r.json()}catch{throw new Error('平台暂时无法连接，请联系老师');}if(!r.ok){const e=new Error(j.error||'请求失败');e.status=r.status;throw e;}return j;
}

export async function api(path,options={}){try{return await once(path,options);}catch(e){if((options.method||'GET')!=='GET'||(e.status&&![409,502,503,504].includes(e.status)))throw e;await new Promise(r=>setTimeout(r,1000));return once(path,options);}}
