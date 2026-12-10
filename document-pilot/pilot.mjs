export const LIMITS=Object.freeze({files:20,each:5*1024*1024,total:25*1024*1024,pending:30*60*1000,ready:24*60*60*1000,active:2});
const FORMATS=Object.freeze({docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",pdf:"application/pdf"});
const signatures=[[0x25,0x50,0x44,0x46,0x2d],[0xff,0xd8,0xff],[0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]];
const fail=(status,code)=>{throw Object.assign(new Error(code),{status});};
export function accept(files) {
  if(!Array.isArray(files)||!files.length||files.length>LIMITS.files)fail(400,"Choose between one and 20 files");
  let total=0;
  return files.map((bytes)=>{
    if(!(bytes instanceof Uint8Array)||!bytes.length)fail(400,"Empty or invalid file");
    total+=bytes.byteLength;
    if(bytes.byteLength>LIMITS.each||total>LIMITS.total)fail(413,"Upload size limit exceeded");
    const format=signatures.findIndex(prefix=>prefix.every((x,i)=>bytes[i]===x));
    if(format<0)fail(415,"Only PDF, JPEG and PNG are supported");
    return {bytes:bytes.slice(),type:["pdf","jpeg","png"][format]};
  });
}
// Atomic store: get(id), insert(record), mutate(id, synchronous fn),
// remove(id), expired(timestamp). All reads/writes are private.
export function pilot({store,now,randomHex,digest,render}){
  const view = row => ({status:row.status,expiresAt:row.expiresAt,
    files:row.status==="ready"?Object.keys(FORMATS):[]});
  async function read(id,key){
    if(!/^[0-9a-f]{32}$/.test(id)||!/^[0-9a-f]{64}$/.test(key))fail(404,"Job not found");
    const row=await store.get(id);
    if(!row||row.expiresAt<=now()||row.keyHash!==await digest(key))fail(404,"Job not found");
    return row;
  }
  async function create(files){
    const pages=accept(files),id=randomHex(16),key=randomHex(32);
    const row={id,keyHash:await digest(key),status:"queued",pages,outputs:null,expiresAt:now()+LIMITS.pending};
    await store.insert(row);
    return {id,key,...view(row)};
  }
  async function process(id){
    const work=await store.mutate(id,row=>{
      if(!row||row.status!=="queued"||row.expiresAt<=now())return {update:false};
      return {update:true,next:{...row,status:"working"},result:row.pages};
    });
    if(!work)return false;
    try{
      const out=await render(work);
      if(!out||Object.keys(FORMATS).some(f=>!(out[f] instanceof Uint8Array)||!out[f].length||out[f].length>LIMITS.total)
        ||!signatures[0].every((b,i)=>out.pdf[i]===b)
        ||![0x50,0x4b,0x03,0x04].every((b,i)=>out.docx[i]===b))throw new Error("invalid render");
      return Boolean(await store.mutate(id,row=>{
        if(!row||row.status!=="working"||row.expiresAt<=now())return {update:false};
        return {update:true,next:{...row,pages:null,outputs:{pdf:out.pdf,docx:out.docx},status:"ready",expiresAt:now()+LIMITS.ready},result:true};
      }));
    }catch{
      await store.mutate(id,row=>row&&row.status==="working"?{
        update:true,next:{...row,pages:null,status:"failed"},result:true
      }:{update:false});
      return false;
    }
  }
  async function download(id,key,format){
    const row=await read(id,key);
    if(!Object.hasOwn(FORMATS,format)||row.status!=="ready")fail(404,"File not found");
    return {bytes:row.outputs[format],mime:FORMATS[format]};
  }
  return {create,process,readStatus:async(id,key)=>view(await read(id,key)),download,
    purge:async()=>{for(const id of await store.expired(now())) await store.mutate(id,row=>
      row&&row.expiresAt<=now()?{update:true,next:null}:{update:false});}};
}
