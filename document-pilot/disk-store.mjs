import {mkdir,lstat,readFile,writeFile,rename,unlink,readdir,link} from "node:fs/promises";
import {join,resolve} from "node:path";
import {randomBytes,createHash} from "node:crypto";
export const randomHex=n=>randomBytes(n).toString("hex");
export const digest=key=>createHash("sha256").update(key).digest("hex");
// One Node instance with an exclusive private data volume. Do not serve this path.
export async function diskStore(root){
 if(!root)throw Error("private absolute storage directory required");
 if(root!==resolve(root))throw Error("private absolute storage directory required");
 await mkdir(root,{recursive:true,mode:0o700});
 const about=await lstat(root);
 if(!about.isDirectory()||(about.mode&0o077)!==0)throw Error("storage directory must be private");
 const locks=new Map();
 function path(id){
  if(!/^[0-9a-f]{32}$/.test(id))throw Error("invalid internal job key");
  return join(root,id+".json");
 }
 function lock(id,fn){
  const prev=locks.get(id)||Promise.resolve();
  const run=prev.catch(()=>{}).then(fn);
  locks.set(id,run);
  return run.finally(()=>{if(locks.get(id)===run)locks.delete(id);});
 }
 const enc=bytes=>Buffer.from(bytes).toString("base64");
 function pack(row){
  return JSON.stringify({...row,pages:row.pages?.map(p=>({...p,bytes:enc(p.bytes)}))??null,
    outputs:row.outputs?{docx:enc(row.outputs.docx),pdf:enc(row.outputs.pdf)}:null});
 }
 function unpack(src){
  const row=JSON.parse(src);
  const dec=s=>Buffer.from(s,"base64");
  return {...row,pages:row.pages?.map(p=>({...p,bytes:dec(p.bytes)}))??null,
    outputs:row.outputs?{docx:dec(row.outputs.docx),pdf:dec(row.outputs.pdf)}:null};
 }
 const get=async id=>{try{return unpack(await readFile(path(id),"utf8"));}catch(e){if(e.code==="ENOENT")return null;throw e;}};
 async function save(row,insert){
  const full=path(row.id),temp=join(root,"tmp-"+randomHex(16));
  try{
   await writeFile(temp,pack(row),{mode:0o600,flag:"wx"});
   if(insert)await link(temp,full);else await rename(temp,full);
  }finally{await unlink(temp).catch(e=>{if(e.code!=="ENOENT")throw e;});}
 }
 return {
  get,
  insert:row=>lock(row.id,()=>save(row,true)),
  mutate:(id,fn)=>lock(id,async()=>{
   const outcome=fn(await get(id));
   if(outcome.update){if(outcome.next){if(outcome.next.id!==id)throw Error("job key cannot change");await save(outcome.next,false);}
    else await unlink(path(id)).catch(e=>{if(e.code!=="ENOENT")throw e;});}
   return outcome.result;
  }),
  expired:async timestamp=>{
   const ids=[];
   for(const entry of await readdir(root)){
    if(/^tmp-[0-9a-f]{32}$/.test(entry)){const temp=join(root,entry);
      try{const st=await lstat(temp);if(st.isFile()&&st.mtimeMs<timestamp-60*60*1000)await unlink(temp);}
      catch(e){if(e.code!=="ENOENT")throw e;}continue;}
    if(!/^[0-9a-f]{32}\.json$/.test(entry))continue;
    const id=entry.slice(0,-5),row=await get(id);if(row&&row.expiresAt<=timestamp)ids.push(id);
   }
   return ids;
  }
 };
}
