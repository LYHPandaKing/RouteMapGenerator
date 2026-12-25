/* 隱藏報站生成：網站只作中介，三個指定克隆模型由用家裝置下載或由本機匯入。
   非克隆固定聲線／裝置內置聲線已停用。 */
(function(){
"use strict";
const $=id=>document.getElementById(id);
const CLONE_CACHE="announce-clone-models-v1";
const ENABLE_KEY="rmg-announce-enabled";
const CLONE_MODELS=[
{key:"yue",name:"廣東話 JyutVoice v14",size:"ONNX 子集約 451 MB；運行約需 1.5–2 GB RAM",source:"https://huggingface.co/hon9kon9ize/JyutVoice",licence:"自家權重只限研究用途，其他用途須聯絡作者",params:"v10 基準；分段及粵拼讀音覆寫；v14 後製 pitch×0.97、lowshelf 250Hz +1.75dB、highshelf 2.2kHz −1.75dB、loudnorm −16 LUFS",state:"已有 ONNX 圖，瀏覽器完整推理管線整合中；模型齊全後會自動排入預生成佇列，推理未就緒時如實顯示等候狀態。",files:["onnx_models/text_encoder.onnx","onnx_models/flow_duration_sampler.onnx","onnx_models/prosody_sampler.onnx","onnx_models/manifest.json","pretrained_models/campplus.onnx","pretrained_models/flow_decoder_estimator.onnx","pretrained_models/flow_spk_affine.onnx","pretrained_models/hift.onnx"].map(p=>({label:p,url:"https://huggingface.co/hon9kon9ize/JyutVoice/resolve/main/"+p}))},
{key:"en",name:"英文 Qwen3-TTS v3 基準",size:"官方權重約 2.52 GB",source:"https://huggingface.co/Qwen/Qwen3-TTS-12Hz-0.6B-Base",licence:"Apache-2.0",params:"整段一次生成；temperature 0.7；seed 20261225；atempo 0.90；pitch×1.06；loudnorm −16 LUFS",state:"官方為 safetensors，未有官方瀏覽器 ONNX/WebGPU 推理格式；模型可先下載或匯入本機保存，推理未就緒時如實顯示等候狀態。",files:["config.json","generation_config.json","merges.txt","model.safetensors","preprocessor_config.json","speech_tokenizer/config.json","speech_tokenizer/configuration.json","speech_tokenizer/model.safetensors","speech_tokenizer/preprocessor_config.json","tokenizer_config.json","vocab.json"].map(p=>({label:p,url:"https://huggingface.co/Qwen/Qwen3-TTS-12Hz-0.6B-Base/resolve/main/"+p}))},
{key:"zh",name:"普通話 ZipVoice Distill INT8",size:"模型約 109 MB＋vocos 約 54 MB",source:"https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models",licence:"按 sherpa-onnx 及 ZipVoice 發布條款",params:"num_steps 4；speed 1.0；v1 為基準，第三句連讀取 v3 做法；句間停頓 0.45 秒",state:"已有 ONNX 及 sherpa-onnx WASM 路線，瀏覽器整合驗證中；GitHub 官方下載未提供跨來源許可，可先經官方來源下載至手機，再用下方「讀取本機模型」匯入，之後不用每次下載。",files:[{label:"sherpa-onnx-zipvoice-distill-int8-zh-en-emilia.tar.bz2",url:"https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/sherpa-onnx-zipvoice-distill-int8-zh-en-emilia.tar.bz2"},{label:"vocos_24khz.onnx",url:"https://github.com/k2-fsa/sherpa-onnx/releases/download/vocoder-models/vocos_24khz.onnx"}]}];
let pregenerating=false;
function status(t){const e=$("voiceStatus");if(e)e.textContent=t;}
function fmt(b){if(!isFinite(b))return"未知";if(b>=1073741824)return(b/1073741824).toFixed(2)+" GB";return(b/1048576).toFixed(1)+" MB";}
function baseName(p){return String(p||"").split(/[\\/]/).pop();}
function enabled(){try{return localStorage.getItem(ENABLE_KEY)==="1";}catch(e){return false;}}
function setEnabled(v){try{localStorage.setItem(ENABLE_KEY,v?"1":"0");}catch(e){}}

/* ---------- 本機儲存：OPFS 優先，IndexedDB 保存匯入檔案，Cache API 保存下載 ---------- */
function idb(){return new Promise((res,rej)=>{const r=indexedDB.open("announce-voice-local",2);
 r.onupgradeneeded=()=>{const db=r.result;
  if(!db.objectStoreNames.contains("modelFiles"))db.createObjectStore("modelFiles");
  if(!db.objectStoreNames.contains("jobs"))db.createObjectStore("jobs");};
 r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});}
async function idbPut(store,key,val){const db=await idb();await new Promise((res,rej)=>{
 const tx=db.transaction(store,"readwrite");tx.objectStore(store).put(val,key);
 tx.oncomplete=res;tx.onerror=()=>rej(tx.error);});}
async function idbGet(store,key){const db=await idb();return new Promise((res,rej)=>{
 const rq=db.transaction(store).objectStore(store).get(key);
 rq.onsuccess=()=>res(rq.result||null);rq.onerror=()=>rej(rq.error);});}
async function idbDelete(store,key){const db=await idb();await new Promise((res,rej)=>{
 const tx=db.transaction(store,"readwrite");tx.objectStore(store).delete(key);
 tx.oncomplete=res;tx.onerror=()=>rej(tx.error);});}
function opfsName(m,f){return m.key+"__"+f.label.replace(/[^\w.-]+/g,"_");}
async function opfsDir(create){if(!navigator.storage||!navigator.storage.getDirectory)return null;
 try{const root=await navigator.storage.getDirectory();
  return await root.getDirectoryHandle("announce-models",{create:!!create});}catch(e){return null;}}
async function storedInfo(m,f){
 const dir=await opfsDir(false);
 if(dir){try{const h=await dir.getFileHandle(opfsName(m,f));const file=await h.getFile();
  if(file.size>0)return{source:"OPFS",size:file.size};}catch(e){}}
 const rec=await idbGet("modelFiles",m.key+"/"+f.label).catch(()=>null);
 if(rec&&rec.blob)return{source:"IndexedDB",size:rec.blob.size};
 try{const c=await caches.open(CLONE_CACHE);const hit=await c.match(f.url);
  if(hit)return{source:"Cache API",size:+hit.headers.get("content-length")||0};}catch(e){}
 return null;}
async function storedCount(m){let n=0,bytes=0;
 for(const f of m.files){const s=await storedInfo(m,f);if(s){n++;bytes+=s.size||0;}}
 return{n,bytes};}
async function saveStreamToOpfs(m,f,res,onProgress){
 const dir=await opfsDir(true);if(!dir)return false;
 const h=await dir.getFileHandle(opfsName(m,f),{create:true});
 const writable=await h.createWritable();
 const total=+res.headers.get("content-length")||0,reader=res.body.getReader();let got=0;
 try{for(;;){const{done,value}=await reader.read();if(done)break;
   await writable.write(value);got+=value.length;onProgress(got,total);}
  await writable.close();return true;}
 catch(e){try{await writable.abort();}catch(_){}throw e;}}
async function downloadClone(m,ui){
 if(!$("voiceConsent")||!$("voiceConsent").checked){status("請先勾選同意聲明。");return;}
 const cache=await caches.open(CLONE_CACHE);
 let fileIdx=0;
 for(const f of m.files){fileIdx++;
  const have=await storedInfo(m,f);
  if(have){ui.set(fileIdx,m.files.length,1,f.label+" 已在本機（"+have.source+"），略過下載");continue;}
  ui.set(fileIdx,m.files.length,0,"連接官方來源："+f.label);
  let res;try{res=await fetch(f.url);}catch(e){
   throw new Error(f.label+" 無法由瀏覽器直接下載。請經官方來源下載至手機，再用「讀取本機模型」匯入，之後不用每次下載。");}
  if(!res.ok)throw new Error(f.label+" 下載失敗 HTTP "+res.status);
  const started=Date.now();
  const onProgress=(got,total)=>{
   const secs=Math.max(0.1,(Date.now()-started)/1000),speed=got/secs;
   const pct=total?Math.round(got/total*100):null;
   const eta=total&&speed>0?Math.max(0,Math.round((total-got)/speed)):null;
   ui.set(fileIdx,m.files.length,total?got/total:0,
    "下載中 "+f.label+"："+fmt(got)+(total?" / "+fmt(total)+"（"+pct+"%）":"")+
    "，速度約 "+fmt(speed)+"/秒"+(eta!==null?"，預計尚餘 "+eta+" 秒":""));};
  const saved=await saveStreamToOpfs(m,f,res,onProgress).catch(()=>false);
  if(!saved){
   /* OPFS 不可用：串流寫入 Cache API，同時以 clone 讀取進度，不把整個模型載入記憶體 */
   const total=+res.headers.get("content-length")||0,clone=res.clone(),reader=res.body.getReader();
   let got=0;const put=cache.put(f.url,clone);
   for(;;){const{done,value}=await reader.read();if(done)break;got+=value.length;onProgress(got,total);}
   await put;}
  ui.set(fileIdx,m.files.length,1,f.label+" 已保存於本機");}
 ui.set(m.files.length,m.files.length,1,m.name+" 已齊全保存於本機，之後不用每次下載。");
 status(m.name+" 已保存於本機。"+m.state);renderCloneModels();}
async function importLocalFiles(m,fileList,ui){
 const files=Array.from(fileList||[]);if(!files.length)return;
 const byBase={};files.forEach(fl=>{byBase[baseName(fl.name||fl.webkitRelativePath)]=fl;});
 let done=0,missing=[];
 for(const f of m.files){done++;
  const fl=byBase[baseName(f.label)];
  if(!fl){missing.push(baseName(f.label));continue;}
  ui.set(done,m.files.length,0,"匯入本機檔案："+fl.name+"（"+fmt(fl.size)+"）");
  const dir=await opfsDir(true);let saved=false;
  if(dir){try{const h=await dir.getFileHandle(opfsName(m,f),{create:true});
    const w=await h.createWritable();await w.write(fl);await w.close();saved=true;}catch(e){}}
  if(!saved)await idbPut("modelFiles",m.key+"/"+f.label,
   {blob:fl,name:fl.name,size:fl.size,savedAt:Date.now()});
  ui.set(done,m.files.length,1,f.label+" 已匯入並保存於本機");}
 if(missing.length)status(m.name+" 尚欠檔案："+missing.join("、")+
  "。請按官方來源指示下載齊全後再讀取本機位置。");
 else status(m.name+" 已由本機位置匯入齊全，之後不用每次下載。");
 renderCloneModels();}
async function pickLocal(m,ui){
 /* Chromium：File System Access 可直接選資料夾；iOS Safari 不支援持久路徑存取，
    改用檔案選擇器匯入並複製到 OPFS／IndexedDB，之後由本機儲存讀取。 */
 if(window.showDirectoryPicker){
  try{const dir=await window.showDirectoryPicker();const files=[];
   async function walk(d){for await(const h of d.values()){
    if(h.kind==="file")files.push(await h.getFile());else if(h.kind==="directory")await walk(h);}}
   await walk(dir);await importLocalFiles(m,files,ui);return;}
  catch(e){if(e&&e.name==="AbortError")return;}}
 const input=document.createElement("input");input.type="file";input.multiple=true;
 input.setAttribute("webkitdirectory","");input.setAttribute("directory","");
 input.addEventListener("change",()=>importLocalFiles(m,input.files,ui)
  .catch(e=>status("失敗："+e.message)));
 input.click();}
async function clearModel(m){
 const dir=await opfsDir(false),cache=await caches.open(CLONE_CACHE);
 for(const f of m.files){
  if(dir)try{await dir.removeEntry(opfsName(m,f));}catch(e){}
  await idbDelete("modelFiles",m.key+"/"+f.label).catch(()=>{});
  await cache.delete(f.url);}
 status(m.name+" 本機模型已清除。");renderCloneModels();}

async function renderCloneModels(){const box=$("cloneModels");if(!box)return;box.textContent="";
 const info=document.createElement("p");info.className="hint";
 let storage="";try{const e=await navigator.storage.estimate();
  if(e.quota)storage="；瀏覽器儲存配額約 "+fmt(e.quota)+"，已用約 "+fmt(e.usage||0);}catch(e){}
 info.textContent="裝置檢查：WebGPU "+(navigator.gpu?"可用":"未偵測到")+
  (navigator.deviceMemory?"；裝置記憶體約 "+navigator.deviceMemory+" GB":"；瀏覽器未提供裝置記憶體數字")+storage+
  "。本機保存方式："+(navigator.storage&&navigator.storage.getDirectory?"OPFS（優先）／IndexedDB／Cache API":"IndexedDB／Cache API")+
  "。iOS Safari 不容許網頁長期讀取任意本機路徑，故首次以檔案選擇器匯入後會複製到網站本機儲存，之後不用每次下載或重新選擇。";
 box.appendChild(info);
 for(const m of CLONE_MODELS){const card=document.createElement("div");
  const h=document.createElement("h4");h.textContent=m.name;card.appendChild(h);
  const p=document.createElement("p");p.className="hint";
  const sc=await storedCount(m);
  p.textContent=m.size+"。授權："+m.licence+"。預調參數："+m.params+"。狀態："+m.state+
   " 本機已保存："+sc.n+" / "+m.files.length+" 個檔案"+(sc.bytes?"，約 "+fmt(sc.bytes):"")+"。";
  card.appendChild(p);
  const prog=document.createElement("progress");prog.max=100;prog.value=sc.n===m.files.length?100:0;
  prog.hidden=sc.n!==m.files.length;prog.style.width="100%";card.appendChild(prog);
  const progText=document.createElement("div");progText.className="status";
  progText.textContent=sc.n===m.files.length?"下載進度：已齊全（100%），之後由本機讀取。":"";
  card.appendChild(progText);
  const ui={set(idx,total,frac,text){prog.hidden=false;
   prog.value=Math.round(((idx-1)+Math.max(0,Math.min(1,frac)))/total*100);
   progText.textContent="進度：檔案 "+idx+" / "+total+"，整體 "+prog.value+"%。"+text;}};
  const row=document.createElement("div");row.className="row";
  const src=document.createElement("a");src.href=m.source;src.target="_blank";src.rel="noopener";
  src.textContent="官方來源";row.appendChild(src);
  const dl=document.createElement("button");dl.type="button";dl.textContent="下載至本機";
  dl.addEventListener("click",()=>{dl.disabled=true;
   downloadClone(m,ui).catch(e=>{status("失敗："+e.message);
    progText.textContent="下載未完成："+e.message;}).finally(()=>dl.disabled=false);});
  row.appendChild(dl);
  const local=document.createElement("button");local.type="button";local.textContent="讀取本機模型";
  local.addEventListener("click",()=>pickLocal(m,ui).catch(e=>status("失敗："+e.message)));
  row.appendChild(local);
  const clear=document.createElement("button");clear.type="button";clear.textContent="清除此模型";
  clear.addEventListener("click",()=>clearModel(m));row.appendChild(clear);
  card.appendChild(row);box.appendChild(card);}}
function exportPresets(){const data={version:2,architecture:"models downloaded or imported by user device; website provides presets only; fixed/device voices disabled",
 models:CLONE_MODELS.map(m=>({key:m.key,name:m.name,source:m.source,size:m.size,licence:m.licence,params:m.params,state:m.state,files:m.files}))};
 const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
 a.download="announce-voice-presets.json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}

/* ---------- 預生成佇列 ---------- */
function items(){return typeof window.__announceItems==="function"?window.__announceItems():[];}
async function pregenerate(reason){
 if(pregenerating)return;
 if(!enabled()){if(reason==="manual")status("請先啟用報站功能。");return;}
 pregenerating=true;
 try{
  const list=items();
  if(!list.length){status("未有報站文字可預生成，請先搜尋路線並開啟報站部分。");return;}
  const counts={};for(const m of CLONE_MODELS)counts[m.key]=await storedCount(m);
  const missing=CLONE_MODELS.filter(m=>counts[m.key].n<m.files.length);
  const jobs=[];
  list.forEach((it,idx)=>{for(const lang of["yue","en","zh"])
   jobs.push({idx,label:it.label,lang,text:it[lang]||"",state:"queued",queuedAt:Date.now()});});
  await idbPut("jobs","latest",{reason:reason||"manual",jobs,savedAt:Date.now()}).catch(()=>{});
  const p=$("voiceProgress");if(p){p.hidden=false;p.value=0;}
  if(missing.length){
   status("已自動排入預生成佇列（"+jobs.length+" 項），但模型未齊全："+
    missing.map(m=>m.name+" "+counts[m.key].n+"/"+m.files.length).join("；")+
    "。請先下載至本機或讀取本機模型，齊全後再開啟動態屏即會自動預生成。");
   return;}
  /* 三語克隆瀏覽器推理管線仍整合中：佇列已建立，不以固定／內置聲線冒充生成。 */
  status("模型已齊全，"+jobs.length+" 項報站已自動排入預生成佇列；三語克隆瀏覽器推理管線整合中，完成前不會以固定或內置聲線冒充生成。");
 }finally{pregenerating=false;}}
function renderPlayers(){const box=$("voicePlayers");if(!box)return;box.textContent="";
 items().forEach((it,idx)=>{const row=document.createElement("div");row.className="voice-row";
  const lab=document.createElement("span");lab.className="voice-stop";lab.textContent=(idx+1)+". "+it.label;row.appendChild(lab);
  for(const name of["廣東話","English","普通話"]){
   const b=document.createElement("button");b.type="button";b.textContent=name;b.disabled=true;
   b.title="克隆推理管線整合中";row.appendChild(b);}
  box.appendChild(row);});}
window.__announcePregenerate=()=>pregenerate("display");
window.__announceDisplayOpened=()=>pregenerate("display");

document.addEventListener("DOMContentLoaded",()=>{
 renderCloneModels();
 const pe=$("voicePresetExport");if(pe)pe.addEventListener("click",exportPresets);
 const en=$("voiceEnabled"),consent=$("voiceConsent");
 if(en){en.checked=enabled();
  en.addEventListener("change",()=>{
   if(en.checked&&consent&&!consent.checked){en.checked=false;
    status("請先勾選同意聲明，才可啟用報站功能。");return;}
   setEnabled(en.checked);
   status(en.checked?"報站功能已啟用：開啟動態顯示屏時會自動預生成報站聲。":"報站功能已停用。");
   if(en.checked)pregenerate("enable");});}
 const q=$("voiceQueue");
 if(q)q.addEventListener("click",()=>pregenerate("manual"));
 try{const ch=new BroadcastChannel("rmg-display");
  ch.onmessage=e=>{if(e.data&&e.data.type==="display-opened")pregenerate("display");};}catch(e){}
 const card=$("announceCard");
 if(card){const obs=new MutationObserver(()=>{if(!card.hidden)renderPlayers();});
  obs.observe(card,{attributes:true,attributeFilter:["hidden"]});}
});
})();
