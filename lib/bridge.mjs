import {handle} from './handler.mjs';
// Express /express is the Cloud Functions route prefix; handler uses /api internally.
export async function dispatch({url,method,headers,body},env,storage){
 const u=new URL(url,'https://nature.internal');
 if(u.pathname.startsWith('/express/'))u.pathname=u.pathname.slice('/express'.length);
 const h=new Headers();for(const [key,value] of Object.entries(headers||{})){if(value!==undefined)h.set(key,Array.isArray(value)?value.join(', '):String(value));}
 return handle(new Request('https://nature.internal'+u.pathname+u.search,{method,headers:h,...(['GET','HEAD'].includes(method)?{}:{body:body??''})}),env,storage);
}
