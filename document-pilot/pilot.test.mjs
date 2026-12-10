import {pilot,LIMITS} from "./pilot.mjs";
const assert=(value,label)=>{if(!value)throw new Error(label);console.log("PASS "+label);};
const denied=async(fn,code)=>{try{await fn();return false;}catch(e){return e.status===code;}};
const pdf=Uint8Array.from([37,80,68,70,45,10]),jpeg=Uint8Array.from([255,216,255,1]),docx=Uint8Array.from([80,75,3,4,1]);
const rows=new Map();
const store={
 get:async(id)=>rows.get(id),
 insert:async(r)=>{if(rows.has(r.id))throw Error("duplicate");rows.set(r.id,r);},
 mutate:async(id,fn)=>{const x=fn(rows.get(id));if(x.update){if(x.next)rows.set(id,x.next);else rows.delete(id);}return x.result;},
 expired:async(t)=>Array.from(rows.values()).filter(x=>x.expiresAt<=t).map(x=>x.id)
};
let seq=0,clock=0,renderCount=0,broken=false,release;
const app=pilot({store,now:()=>clock,randomHex:n=>(++seq).toString(16).padStart(n*2,"0"),
 digest:async x=>"fake-test-digest:"+x,render:async(files)=>{
  renderCount++;if(broken)throw Error("synthetic renderer failure");
  if(release)await release.promise;
  if(files.length!==2||files[0].type!=="pdf"||files[1].type!=="jpeg")throw Error("wrong batch");
  return {docx,pdf};
 }});
assert(await denied(()=>app.create([]),400),"empty upload rejected");
assert(await denied(()=>app.create([new Uint8Array([1,2])]),415),"unknown signature rejected");
const big=new Uint8Array(LIMITS.each+1);big.set(pdf);
assert(await denied(()=>app.create([big]),413),"single-file size capped");
const over=new Uint8Array(LIMITS.each);over.set(pdf);
assert(await denied(()=>app.create(Array(6).fill(over)),413),"group size capped");
const a=await app.create([pdf,jpeg]), b=await app.create([pdf,jpeg]);
assert(!Object.values(rows.get(a.id)).includes(a.key),"plaintext receipt is not persisted");
assert(await denied(()=>app.readStatus(a.id,b.key),404),"cross-job receipt rejected");
assert(await denied(()=>app.download(a.id,a.key,"pdf"),404),"pending job has no download");
release={};release.promise=new Promise(resolve=>release.resolve=resolve);
const run=app.process(a.id);
assert(await app.process(a.id)===false,"duplicate worker cannot claim same job");
release.resolve();
assert(await run&&renderCount===1,"two files processed together once");
release=null;
assert(rows.get(a.id).pages===null,"ready job removes inputs before returning");
assert((await app.readStatus(a.id,a.key)).files.length===2,"ready job offers Word and PDF");
assert((await app.download(a.id,a.key,"docx")).bytes[0]===80,"right receipt retrieves expected output");
assert(await denied(()=>app.download(a.id,a.key,"__proto__"),404),"unknown format rejected");
assert(await denied(()=>app.download(a.id,b.key,"pdf"),404),"wrong receipt cannot download");
broken=true;
assert(await app.process(b.id)===false&&(await app.readStatus(b.id,b.key)).status==="failed"&&rows.get(b.id).pages===null,"renderer failure releases originals");
clock=LIMITS.ready-1;
assert((await app.download(a.id,a.key,"pdf")).bytes.length===pdf.length,"output available before expiry");
clock++;
assert(await denied(()=>app.download(a.id,a.key,"pdf"),404),"download expires at 24 hours");
await app.purge();
assert(rows.size===0,"cleanup deletes expired records");

