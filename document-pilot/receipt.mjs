import { LIMITS, accept } from "./pilot.mjs";
const MAX_BODY=LIMITS.total+4*(LIMITS.files+1);
const REVISION="kite-upload-receipt-v1";
function prefix(n){const b=new Uint8Array(4);new DataView(b.buffer).setUint32(0,n);return b;}
export function packageBatch(files) {
  const sizes=Array.from(files,f=>f.size);
  if(!sizes.length||sizes.length>LIMITS.files||sizes.some(n=>!Number.isInteger(n)||n<=0||n>LIMITS.each)||sizes.reduce((a,b)=>a+b,0)>LIMITS.total)throw Error("Choose 1–20 supported files, up to 5 MiB each and 25 MiB total.");
  return {body:new Blob([prefix(sizes.length),...sizes.flatMap((n,i)=>[prefix(n),files[i]])]),sizes};
}
function unpack(buffer) {
  const fail=()=>{throw Object.assign(Error("Malformed or incomplete batch"),{status:400});};
  const sizes=[],files=[],view=new DataView(buffer.buffer,buffer.byteOffset,buffer.byteLength);
  let i=0;
  const read=()=>{if(i+4>view.byteLength)fail();const n=view.getUint32(i);i+=4;return n;};
  const count=read();
  if(count<1||count>LIMITS.files)fail();
  for(let j=0;j<count;j++){
    const n=read();if(!n||n>LIMITS.each||i+n>view.byteLength)fail();
    sizes.push(n);files.push(buffer.subarray(i,i+n));i+=n;
  }
  if(i!==view.byteLength)fail();
  return {files,sizes};
}
async function bodyBytes(req){
  const length=req.headers.get("content-length");
  if(length!==null&&(!/^\d+$/.test(length)||+length>MAX_BODY))throw Object.assign(Error("Batch too large"),{status:413});
  if(!req.body)throw Object.assign(Error("Missing batch"),{status:400});
  const r=req.body.getReader(),chunks=[];let bytes=0;
  try{
    for(;;){
      const {done,value}=await r.read();if(done)break;
      bytes+=value.byteLength;
      if(bytes>MAX_BODY){void r.cancel().catch(()=>{});throw Object.assign(Error("Batch too large"),{status:413});}
      chunks.push(value);
    }
  }finally{r.releaseLock();}
  const out=new Uint8Array(bytes);let n=0;
  for(const chunk of chunks){out.set(chunk,n);n+=chunk.byteLength;}
  return out;
}
// Resolve receiveBatch only when the real converter has accepted the whole batch.
// This handler intentionally fails closed unless the converter and upload gate are configured.
export function receiver({allowedOrigin,receiveBatch,admit,isReady}){
  if(new URL(allowedOrigin).origin!==allowedOrigin)throw Error("Exact origin required");
  return async req=>{
    const origin=req.headers.get("origin");
    const noCache={"Cache-Control":"no-store","Vary":"Origin","X-Content-Type-Options":"nosniff"};
    const json=(value,status,headers=noCache)=>Response.json(value,{status,headers});
    if(origin!==allowedOrigin)return json({error:"Origin not allowed"},403);
    const h={...noCache,"Access-Control-Allow-Origin":origin};
    if(req.method==="OPTIONS")return new Response(null,{status:204,headers:{...h,"Access-Control-Allow-Methods":"POST","Access-Control-Allow-Headers":"Content-Type"}});
    if(req.method!=="POST")return json({error:"Method not allowed"},405,h);
    if(typeof receiveBatch!=="function"||typeof admit!=="function"||typeof isReady!=="function"||!await isReady())
      return json({error:"Converter is unavailable. Your files weren't received."},503,h);
    if(req.headers.get("content-type")!=="application/octet-stream")return json({error:"Unsupported request"},415,h);
    const release=await admit(req);
    if(typeof release!=="function")return json({error:"The converter is busy. Try again shortly."},429,h);
    try{
      const {files,sizes}=unpack(await bodyBytes(req));
      accept(files);
      if(req.signal?.aborted)return json({error:"Transfer was interrupted."},400,h);
      const result=await receiveBatch(files,{signal:req.signal});
      if(!result||!/^[a-f0-9]{32}$/.test(result.id)||!/^[a-f0-9]{64}$/.test(result.key))
        return json({error:"The converter didn't confirm receipt."},502,h);
      return json({protocol:REVISION,received:true,sizes,id:result.id,key:result.key},201,h);
    }catch(e){return json({error:e.status===413?"Batch too large":e.status===415?"Unsupported file":e.status===400?"Incomplete or invalid upload":"The converter couldn't confirm receipt."},[400,413,415].includes(e.status)?e.status:502,h);}
    finally{await release();}
  };
}
export function confirmedReceipt(value,sizes){
  return Boolean(value&&value.protocol===REVISION&&value.received===true
    &&Array.isArray(value.sizes)&&value.sizes.length===sizes.length&&sizes.every((n,i)=>value.sizes[i]===n)
    &&/^[a-f0-9]{32}$/.test(value.id)&&/^[a-f0-9]{64}$/.test(value.key));
}
export async function sendBatch(url,files,{signal,fetcher=fetch,report=()=>{}}={}){
  const u=new URL(url);
  if(u.protocol!=="https:"||u.username||u.password||u.hash)throw Error("Configured HTTPS converter required");
  const {body,sizes}=packageBatch(Array.from(files));
  report("receiving","Keep this page open while we receive your files.");
  try{
    const response=await fetcher(u,{method:"POST",mode:"cors",credentials:"omit",redirect:"error",headers:{"Content-Type":"application/octet-stream"},body,signal});
    if(response.status!==201)throw Error("Receipt not confirmed");
    const value=await response.json();
    if(!confirmedReceipt(value,sizes))throw Error("Receipt not confirmed");
    report("received","Upload complete. Your files are ready for conversion.");
    return {id:value.id,key:value.key};
  }catch(e){
    report("unconfirmed","Upload not confirmed. Recheck before trying again.");
    throw e;
  }
}
