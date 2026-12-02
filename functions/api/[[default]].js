import {handle} from '../../lib/handler.mjs';
export async function onRequest({request,env}) {
  // EdgeOne injects the bound KV namespace as a global, not context.env.
  const kv=typeof NATURE_KV !== 'undefined' ? NATURE_KV : env?.NATURE_KV;
  return handle(request,env||{},kv);
}
