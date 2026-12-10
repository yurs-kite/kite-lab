function supplier(input, fallback=""){
 const moneyCodes=['USD','EUR','GBP','INR','CAD','AUD','JPY','CHF','NZD','SGD','AED','CNY','MXN','ZAR','BRL','HKD','SEK','NOK','DKK','PLN','PHP','THB','IDR','KRW','VND','BDT','PKR','NGN','KES','ILS','SAR','TRY','RUB','TWD','MYR','COP','CLP','ARS','PEN','EGP','GHS','UGX','TZS','LKR','NPR','JOD','KWD','BHD','OMR','QAR','MAD','DZD','TND','BWP','XOF','XAF','USD'];const supported=new Set(moneyCodes);
 fallback=fallback.trim().toUpperCase();if(fallback&&!supported.has(fallback))throw Error("Choose a supported three-letter default currency, such as USD, EUR, or INR.");
 if(typeof input!=="string"||input.length>80000)throw Error("Paste at most 80,000 characters.");
 const text=s=>s.replace(/<br\s*\/?>/gi," ").replace(/<[^>]*>/g,"").replace(/&(?:nbsp|amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);/gi,m=>{const q=m.slice(1,-1).toLowerCase();const d={nbsp:" ",amp:"&",lt:"<",gt:">",quot:'"',apos:"'"};if(q in d)return d[q];const n=q[1]==="x"?parseInt(q.slice(2),16):Number(q.slice(1));return n>0&&n<=0x10ffff?String.fromCodePoint(n):m;}).trim();
 const key=s=>s.toLowerCase().trim().replace(/[_-]/g," ").replace(/\s+/g," ");
 const alias={sku:["sku","item code","product code","stock code","item number"],price:["price","unit price","pack price","cost","unit cost","wholesale price"],currency:["currency","ccy","price currency"],pack_size:["pack size","pack qty","units per pack","pack","pack quantity"]};
 const out={rows:[],issues:[],csv:"",source_rows:0};
 const issue=(line,code,source,sku)=>out.issues.push({line,code,source,...(sku?{sku}:{})});
 function split(line,d){let acc=[],s="",quoted=false,closed=false; for(let i=0;i<line.length;i++){let c=line[i];if(quoted){if(c==='"'&&line[i+1]==='"'){s+='"';i++;}else if(c==='"'){quoted=false;closed=true;}else s+=c;}else if(c===d){acc.push(s.trim());s="";closed=false;}else if(c==='"'&&!s.trim()&&!closed){s="";quoted=true;}else if(c==='"'||(closed&&!/\s/.test(c)))throw Error("unsupported quoting");else s+=c;}if(quoted)throw Error("unclosed quote");acc.push(s.trim());return acc;}
 let sections=[];
 const clean=input.replace(/<!--[\s\S]*?-->/g,m=>m.replace(/[^\n]/g," ")).replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,m=>m.replace(/[^\n]/g," "));
 if(/<table\b/i.test(clean)){
  for(const t of clean.matchAll(/<table\b[^>]*>[\s\S]*?<\/table\s*>/gi)){
   if(/<td\b[^>]*\b(?:rowspan|colspan)\s*=|<th\b[^>]*\b(?:rowspan|colspan)\s*=/i.test(t[0])){issue(clean.slice(0,t.index).split("\n").length,"merged_cells_not_supported",text(t[0]).slice(0,180));continue;}
   const records=[...t[0].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr\s*>/gi)].map(m=>{const line=clean.slice(0,t.index+m.index).split("\n").length;const cells=[...m[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]\s*>/gi)].map(c=>text(c[1]));return{line,cells,source:cells.join(" | ")};});
   sections.push(records);
  }
 }else{
  const lines=input.split(/\r\n|\n|\r/).map((r,i)=>({line:i+1,source:r.trim()})).filter(r=>r.source&&!/^[|:\-\s]+$/.test(r.source));let d;
  for(const row of lines.slice(0,20)){for(const cand of ["\t","|",",",";"]){try{const cells=split(row.source.replace(cand==="|"?/^\||\|$/g:/$^/g,""),cand);if(alias.sku.some(v=>cells.map(key).includes(v))&&alias.price.some(v=>cells.map(key).includes(v))){d=cand;break;}}catch{}}if(d)break;}
  if(d)sections.push(lines.map(r=>{try{return {...r,cells:split(r.source.replace(d==="|"?/^\||\|$/g:/$^/g,""),d)};}catch{return {...r,malformed:true,cells:[]};}}));
 }
 const variants=new Map();
 function number(s){if(!/^\d{1,12}(?:\.\d{1,6})?$/.test(s))return null;const [w,f=""]=s.split(".");const frac=f.replace(/0+$/,"");return w.replace(/^0+(?=\d)/,"")+(frac?"."+frac:"");}
 for(const rows of sections){
  let head=-1,H={},dup=false;for(let i=0;i<Math.min(20,rows.length);i++){const cells=rows[i].cells.map(key);const v={};for(const [k,a] of Object.entries(alias))v[k]=cells.map((x,j)=>a.includes(x)?j:-1).filter(j=>j>=0);if(v.sku.length&&v.price.length){head=i;H=Object.fromEntries(Object.entries(v).map(([k,j])=>[k,j[0]]));dup=Object.values(v).some(j=>j.length>1);break;}}
  if(head<0)continue;
  if(dup){issue(rows[head].line,"ambiguous_headers",rows[head].source);continue;}
  for(const r of rows.slice(head+1)){
   out.source_rows++;if(out.source_rows>1000)throw Error("Use at most 1,000 rows.");
   if(r.malformed||r.cells.length!==rows[head].cells.length){issue(r.line,"invalid_row",r.source);continue;}
   const sku=r.cells[H.sku]??"",pc=r.cells[H.price]??"",cc=(r.cells[H.currency]??"").toUpperCase(),pk=r.cells[H.pack_size]??"";
   if(!/^[A-Za-z0-9][A-Za-z0-9._:/ -]{0,79}$/.test(sku)){issue(r.line,"invalid_sku",r.source);continue;}
   let priceStr=pc.replace(/\u00a0/g," ").trim(), tags=[];
   priceStr=priceStr.replace(/^([A-Za-z]{3})\s+/,(m,c)=>{tags.push(c.toUpperCase());return "";}).replace(/\s+([A-Za-z]{3})$/,(m,c)=>{tags.push(c.toUpperCase());return "";});
   const symbol=priceStr.match(/^[€£₹$¥]/)?.[0];if(symbol){const sym={"€":"EUR","£":"GBP","₹":"INR"}[symbol];if(sym)tags.push(sym);priceStr=priceStr.slice(1).trim();}
   if(cc)tags.push(cc);
   if(tags.some(x=>!supported.has(x))||new Set(tags).size>1){issue(r.line,"invalid_or_conflicting_currency",r.source,sku);continue;}
   const currency=tags[0]||fallback;
   if(!currency||(symbol==="$"&&!["USD","CAD","AUD","NZD","SGD","HKD","MXN","COP","CLP","ARS"].includes(currency))||(symbol==="¥"&&!["JPY","CNY"].includes(currency))){issue(r.line,"missing_or_ambiguous_currency",r.source,sku);continue;}
   const price=number(priceStr);if(price===null){issue(r.line,"missing_or_ambiguous_price",r.source,sku);continue;}
   if(pk&&!/^[1-9]\d{0,7}$/.test(pk)){issue(r.line,"ambiguous_pack_size",r.source,sku);continue;}
   const row={sku,price,currency,pack_size:pk?Number(pk):null,source:[{line:r.line,text:r.source}]};
   const group=variants.get(sku)??[];group.push(row);variants.set(sku,group);
  }
 }
 if(!out.source_rows&&!out.issues.length)issue(1,"no_supported_rows","Use CSV, TSV, pipe-delimited text, or an HTML table with SKU and Price headers.");
 const flagged=new Set(out.issues.map(i=>i.sku).filter(Boolean));
 for(const [sku,group] of variants){const first=group[0];if(flagged.has(sku)||group.some(r=>r.price!==first.price||r.currency!==first.currency||r.pack_size!==first.pack_size)){for(const r of group)issue(r.source[0].line,"conflicting_sku",r.source[0].text,sku);continue;}out.rows.push({...first,source:group.flatMap(r=>r.source)});}
 const csvCell=s=>'"'+String(s??"").replace(/"/g,'""')+'"';
 out.csv=["sku,price,currency,pack_size",...out.rows.map(v=>[v.sku,v.price,v.currency,v.pack_size].map(csvCell).join(","))].join("\r\n");
 return out;
}
const by=id=>document.getElementById(id);let current=null;
by("sample").onclick=()=>{by("source").value="SKU,Price,Currency,Pack Size\n00024,3.25,USD,12\nBOX-6,4.50,USD,6\nBOX-6,4.75,USD,6\nTAPE-1,,USD,1";by("currency").value="";by("source").focus();};
by("form").onsubmit=e=>{e.preventDefault();by("result").hidden=false;try{current=supplier(by("source").value,by("currency").value);const n=current.issues.length;by("status").textContent=current.rows.length+" accepted SKU(s), "+n+" issue(s)."+(n?" CSV is partial. Resolve flagged rows before using it as a complete supplier list.":"");by("rows").textContent=current.rows.map(r=>r.sku+" | "+r.currency+" "+r.price+" | pack "+(r.pack_size??"not stated")+"\n"+r.source.map(s=>"Line "+s.line+": "+s.text).join("\n")).join("\n\n")||"No accepted rows.";by("issues").textContent=current.issues.map(v=>"Line "+v.line+" · "+v.code.replace(/_/g," ")+"\n"+v.source).join("\n\n")||"No issues found.";by("issuesBox").open=Boolean(n);by("csv").disabled=!current.rows.length;by("json").disabled=false;}catch(e){current=null;by("status").textContent=e.message;by("rows").textContent=by("issues").textContent="";by("csv").disabled=by("json").disabled=true;}};
function save(content,mime,name){const u=URL.createObjectURL(new Blob([content],{type:mime}));const a=document.createElement("a");a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),5000);}
by("csv").onclick=()=>current&&save(current.csv,"text/csv;charset=utf-8",current.issues.length?"supplier-prices-partial.csv":"supplier-prices.csv");by("json").onclick=()=>current&&save(JSON.stringify({rows:current.rows,issues:current.issues,partial:current.issues.length>0,source_rows:current.source_rows},null,2),"application/json","supplier-prices.json");