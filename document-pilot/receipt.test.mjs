import {receiver,sendBatch,packageBatch,confirmedReceipt} from "./receipt.mjs";
const origin="https://kite.innovarc.uk",url="https://converter.example.test/receive";
const pdf=new Blob([Uint8Array.of(37,80,68,70,45,10)]),jpg=new Blob([Uint8Array.of(255,216,255,1)]);
const key={id:"a".repeat(32),key:"b".repeat(64)};
const assert=(v,s)=>{if(!v)throw Error(s);console.log("PASS "+s);};
let ready=true,busy=false,accepted=0,uploads=[],permit,releaseCount=0;
const route=receiver({allowedOrigin:origin,isReady:()=>ready,admit:()=>busy?null:()=>{releaseCount++;},receiveBatch:async files=>{
 uploads=files.map(x=>x.byteLength);accepted++;if(permit)await permit;return key;
}});
const post=(body,options={})=>new Request(url,{method:"POST",headers:{Origin:origin,"Content-Type":"application/octet-stream",...options.headers},body,signal:options.signal});
const batch=packageBatch([pdf,jpg]);
assert(batch.body.size===22,"wire has exact count, lengths and bytes");
assert((await route(post(batch.body,{headers:{Origin:"https://other.example.test"}}))).status===403,"other browser origin blocked");
ready=false;
assert((await route(post(batch.body))).status===503,"offline converter fails closed");
ready=true;busy=true;
assert((await route(post(batch.body))).status===429,"busy converter refuses before receipt");
busy=false;
assert((await route(post(batch.body.slice(0,-1)))).status===400&&accepted===0,"partial batch never acknowledged");
assert((await route(post(new Blob([batch.body,Uint8Array.of(1)])))).status===400,"extra bytes never acknowledged");
assert((await route(post(batch.body,{headers:{"Content-Length":"30000000"}}))).status===413,"oversize request rejected before read");
const control=new AbortController();control.abort();
assert((await route(post(batch.body,{signal:control.signal}))).status===400&&accepted===0,"interrupted transfer not passed to converter");
const before=releaseCount;let finish;permit=new Promise(r=>{finish=r;});
let phases=[];
const pending=sendBatch(url,[pdf,jpg],{fetcher:(_,init)=>route(post(init.body)),report:phase=>phases.push(phase)});
while(!accepted)await new Promise(r=>setTimeout(r,0));
assert(phases.join()==="receiving"&&uploads.join()==="6,4","page waits while converter has not confirmed");
finish();
assert((await pending).id===key.id&&phases.join()==="receiving,received","valid converter receipt changes status");
assert(releaseCount===before+1,"admission slot released");
assert(!confirmedReceipt({protocol:"kite-upload-receipt-v1",received:true,sizes:[6],...key},[6,4]),"one-of-two receipt rejected");
phases=[];
try{await sendBatch(url,[pdf,jpg],{fetcher:async()=>Response.json({received:true},{status:201}),report:p=>phases.push(p)});}catch{}
assert(phases.join()==="receiving,unconfirmed","false or incomplete acknowledgement is never rendered as success");

