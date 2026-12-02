import express from 'express';
import {openBlob} from '../../lib/blob.mjs';
import {dispatch} from '../../lib/bridge.mjs';
function configureApp(app,{env=process.env,storageFactory=()=>openBlob(env)}={}){
 app.disable('x-powered-by');
 app.use(express.raw({type:()=>true,limit:'256kb'}));
 app.use(async(req,res)=>{
  try{
   let storage;try{storage=await storageFactory();}catch(e){console.error('Blob initialization failed:',e.name);}
   const result=await dispatch({url:req.url,method:req.method,headers:req.headers,body:Buffer.isBuffer(req.body)?req.body.toString('utf8'):''},env,storage);
   result.headers.forEach((value,key)=>res.setHeader(key,value));
   res.status(result.status).send(Buffer.from(await result.arrayBuffer()));
  }catch(e){console.error('Nature route error:',e.name);res.status(500).set('Cache-Control','no-store').json({error:'云端接口暂时出错，请联系老师'});}
 });
 app.use((e,req,res,next)=>res.status(e.status===413?413:400).set('Cache-Control','no-store').json({error:'请求格式错误或内容过长'}));
 return app;
}
export function createApp(options){return configureApp(express(),options);}
const app = express();
configureApp(app);
export default app;
