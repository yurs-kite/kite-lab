import {createServer} from "node:http";
import {Readable} from "node:stream";
import {access, constants, mkdir, mkdtemp, readFile, writeFile, rm} from "node:fs/promises";
import {join,isAbsolute} from "node:path";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {diskStore,digest,randomHex} from "./disk-store.mjs";
import {pilot} from "./pilot.mjs";
import {receiver} from "./receipt.mjs";

const run = promisify(execFile);
const port=Number(process.env.PORT||8787);
const origin=process.env.KITE_BROWSER_ORIGIN;
const storage=process.env.KITE_PRIVATE_DIR;
const renderer=process.env.KITE_RENDERER;
if(!origin||new URL(origin).origin!==origin||!storage||!renderer||!isAbsolute(renderer))
  throw Error("Set exact KITE_BROWSER_ORIGIN, private KITE_PRIVATE_DIR, and absolute KITE_RENDERER");
await access(renderer,constants.X_OK);
const store=await diskStore(join(storage,"jobs"));
const workRoot=join(storage,"work");await mkdir(workRoot,{recursive:true,mode:0o700});
const app=pilot({store,now:Date.now,randomHex,digest,render:async pages=>{
  const dir=await mkdtemp(join(workRoot,"run-"));
  try{
    const names=[];
    for(const [i,p] of pages.entries()){
      const name=String(i+1).padStart(2,"0")+"."+p.type;names.push(name);
      await writeFile(join(dir,name),p.bytes,{mode:0o600,flag:"wx"});
    }
    await run(renderer,[dir,...names],{cwd:dir,timeout:120000,maxBuffer:64*1024,
      env:{PATH:"/usr/local/bin:/usr/bin:/bin",HOME:dir,LANG:"C.UTF-8"}});
    return {docx:new Uint8Array(await readFile(join(dir,"result.docx"))),
      pdf:new Uint8Array(await readFile(join(dir,"result.pdf")))};
  }finally{await rm(dir,{recursive:true,force:true});}
}});
let handling=false;
let worker=null;
const upload=receiver({allowedOrigin:origin,isReady:async()=>{
 try{await access(renderer,constants.X_OK);return true;}catch{return false;}
},admit:()=>{
 if(worker||handling)return null;
 handling=true;return ()=>{handling=false;};
},receiveBatch:async files=>{
 const job=await app.create(files);
   worker=app.process(job.id).catch(()=>{}).finally(()=>{worker=null;});
 return job;
}});
const safe={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Vary":"Origin"};
const json=(data,status=200,headers=safe)=>Response.json(data,{status,headers});
async function http(req){
 const path=new URL(req.url).pathname;
 if(path==="/receive")return upload(req);
 if(path==="/health"&&req.method==="GET"){
  try{await access(renderer,constants.X_OK);return json({ready:true});}catch{return json({ready:false},503);}
 }
 if(req.headers.get("origin")!==origin)return json({error:"Origin not allowed"},403);
 const headers={...safe,"Access-Control-Allow-Origin":origin};
 const m=/^\/job\/([a-f0-9]{32})(?:\/(docx|pdf))?$/.exec(path);
 if(!m)return json({error:"Not found"},404,headers);
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:{...headers,"Access-Control-Allow-Methods":"GET","Access-Control-Allow-Headers":"Authorization"}});
 if(req.method!=="GET")return json({error:"Method not allowed"},405,headers);
 const key=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.get("authorization")??"")?.[1]??"";
 try{
  if(!m[2])return json(await app.readStatus(m[1],key),200,headers);
  const output=await app.download(m[1],key,m[2]);
  return new Response(output.bytes,{headers:{...headers,"Content-Type":output.mime,
     "Content-Disposition":'attachment; filename="kite-conversion.'+m[2]+'"'}});
 }catch{return json({error:"Not found"},404,headers);}
}
const server=createServer({requestTimeout:60000,headersTimeout:15000},async(req,res)=>{
 try{
   const direct=req.method==="GET"||req.method==="HEAD",abort=new AbortController();
   req.on("aborted",()=>abort.abort());
   const request=new Request("http://local.invalid"+req.url,{method:req.method,headers:req.headers,
    signal:abort.signal,...(direct?{}:{body:Readable.toWeb(req),duplex:"half"})});
   const out=await http(request);
   res.writeHead(out.status,Object.fromEntries(out.headers));
   if(out.body)Readable.fromWeb(out.body).on("error",()=>res.destroy()).pipe(res);else res.end();
 }catch{if(!res.headersSent)res.writeHead(500,safe);res.end();}
});
server.maxConnections=32;
server.listen(port,process.env.KITE_BIND||"127.0.0.1");
setInterval(()=>app.purge().catch(()=>{}),60000).unref();

