// All objects are isolated from the design-thinking research project.
export const ROOT='nature-question/v1/';
export const STORE_NAME='nature-question';
export function blobAdapter(store){
 const full=k=>{if(typeof k!=='string'||!/^[A-Za-z0-9_]+$/.test(k))throw new Error('Invalid storage key');return ROOT+k+'.json';};
 return {
  async get(k){return (await store.get(full(k),{type:'text',consistency:'strong'}))??null;},
  async put(k,v){await store.set(full(k),v);},
  async delete(k){if(typeof store.delete!=='function')throw new Error('Blob delete is not available');await store.delete(full(k));},
  async list({prefix='',cursor}={}){
   if(!/^[A-Za-z0-9_]*$/.test(prefix))throw new Error('Invalid storage prefix');
   const result=await store.list({prefix:ROOT+prefix,consistency:'strong',paginate:false,...(cursor?{cursor}:{})});
   if(!Array.isArray(result?.blobs))throw new Error('Invalid Blob list result');
   const keys=result.blobs.map(({key})=>{if(typeof key!=='string'||!key.startsWith(ROOT+prefix)||!key.endsWith('.json'))throw new Error('Unexpected Blob key');return {key:key.slice(ROOT.length,-5)};});
   return {keys,cursor:result.cursor||null,complete:!result.cursor};
  }
 };
}
export async function openBlob(env=process.env){
 const {getStore}=await import('@edgeone/pages-blob');
 // No local filesystem fallback: configuration failures must be visible.
 return blobAdapter(getStore({name:env.BLOB_STORE_NAME||STORE_NAME,consistency:'strong'}));
}
