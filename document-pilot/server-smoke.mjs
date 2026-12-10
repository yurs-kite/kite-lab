import { spawn,execFile } from "node:child_process";
import { mkdtemp,writeFile,rm } from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {promisify} from "node:util";
import {sendBatch} from "./receipt.mjs";
const exec=promisify(execFile);
const tmp=await mkdtemp(join(tmpdir(),"kite-receiver-test-"));
const port=process.env.KITE_TEST_PORT??"18787";
const base="http://127.0.0.1:"+port;
const origin="https://kite.innovarc.uk";
const renderer=resolve("document-pilot/render-printed.py");
const script=spawn(process.execPath,["document-pilot/server.mjs"],{env:{...process.env,PORT:port,KITE_PRIVATE_DIR:tmp,KITE_BROWSER_ORIGIN:origin,KITE_RENDERER:renderer}});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const need=(ok,msg)=>{if(!ok)throw Error(msg);};
function sample(){
 const txt="BT /F1 15 Tf 40 740 Td (Kite synthetic receipt sample) Tj ET";
 const obj=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
 "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
 "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>","<< /Length "+txt.length+" >>\nstream\n"+txt+"\nendstream"];
 let file="%PDF-1.4\n";const offsets=[];
 for(let i=0;i<obj.length;i++){offsets.push(file.length);file+=(i+1)+" 0 obj\n"+obj[i]+"\nendobj\n";}
 const start=file.length;file+="xref\n0 "+(obj.length+1)+"\n0000000000 65535 f \n";
 for(const item of offsets)file+=String(item).padStart(10,"0")+" 00000 n \n";
 return file+"trailer\n<< /Root 1 0 R /Size "+(obj.length+1)+" >>\nstartxref\n"+start+"\n%%EOF\n";
}
try{
 let isReady=false;
 for(let i=0;i<30&&!isReady;i++){try{isReady=(await fetch(base+"/health")).ok;}catch{} if(!isReady)await pause(250);}
 need(isReady,"Loopback server failed to start");
 const image=join(tmp,"synthetic-scan.jpg");
 await exec("/usr/bin/python3",["-c", "from PIL import Image, ImageDraw, ImageFont; import sys; im=Image.new('RGB',(1500,340),'white');d=ImageDraw.Draw(im);f=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',76);d.text((65,85),'Printed scan testing',font=f,fill='black');im.save(sys.argv[1],quality=95)",image]);
 const {readFile}=await import("node:fs/promises");
 const phases=[];
 const auth=await sendBatch("https://local.test/receive",[new Blob([sample()]),new Blob([await readFile(image)])],{
   fetcher:(_,options)=>fetch(base+"/receive",{...options,headers:{...options.headers,Origin:origin}}),
   report:s=>phases.push(s)
 });
 need(phases.join()==="receiving,received","Confirmed receipt was not reported");
 const doGet=(tail="",key=auth.key)=>fetch(base+"/job/"+auth.id+tail,{headers:{Origin:origin,Authorization:"Bearer "+key}});
 need((await doGet("/pdf","0".repeat(64))).status===404,"Other receipt has access");
 let state;
 for(let i=0;i<90;i++){state=(await (await doGet()).json()).status;if(state==="ready"||state==="failed")break;await pause(500);}
 need(state==="ready","Real renderer did not finish");
 for(const ext of ["docx","pdf"]){
   const response=await doGet("/"+ext);need(response.ok,"Missing "+ext);
   await writeFile(join(tmp,"synthetic."+ext),new Uint8Array(await response.arrayBuffer()));
 }
 const check=await exec("pdftotext",[join(tmp,"synthetic.pdf"),"-"]);
 need(check.stdout.includes("Kite synthetic receipt sample")&&check.stdout.includes("Printed scan testing"),"Missing searchable text from PDF or OCR image");
 const word=await exec("unzip",["-p",join(tmp,"synthetic.docx"),"word/document.xml"]);
 need(word.stdout.includes("Kite synthetic receipt sample")&&word.stdout.includes("Printed scan testing"),"Missing editable Word text from PDF or OCR image");
 console.log("PASS: real grouped PDF and JPEG loopback upload receipt, cross-job denial, editable Word and searchable PDF");
}finally{
 script.kill();
 if(script.exitCode===null&&script.signalCode===null)await new Promise(r=>script.once("exit",r));
 await rm(tmp,{recursive:true,force:true});
}
