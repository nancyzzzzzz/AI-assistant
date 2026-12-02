export async function api(path,{method='GET',data,token}={}){
 const r=await fetch((window.NATURE_API_BASE||'').replace(/\/$/,'')+path,{method,headers:{...(token?{Authorization:`Bearer ${token}`} :{}),...(data!==undefined?{'Content-Type':'application/json'}:{})},...(data!==undefined?{body:JSON.stringify(data)}:{})});
 let j;try{j=await r.json()}catch{throw new Error('平台暂时无法连接，请联系老师');}if(!r.ok){const e=new Error(j.error||'请求失败');e.status=r.status;throw e;}return j;
}
