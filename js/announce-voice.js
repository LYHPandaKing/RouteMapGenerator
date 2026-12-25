/* 隱藏報站生成：網站只作中介，三個指定克隆模型由用家裝置下載或由本機匯入。
   非克隆固定聲線／裝置內置聲線已停用。 */
(function(){
"use strict";
const $=id=>document.getElementById(id);
const CLONE_CACHE="announce-clone-models-v1";
const ENABLE_KEY="rmg-announce-enabled";
const CLONE_MODELS=[
{key:"yue",name:"廣東話 JyutVoice v14",size:"約 451 MB；運行記憶體約 1.5–2 GB",source:"https://huggingface.co/hon9kon9ize/JyutVoice",licence:"自家權重只限研究用途，其他用途須聯絡作者",params:window.JyutVoiceYue?window.JyutVoiceYue.params:"v14 基準；句級分段；粵拼讀音覆寫；pitch×0.97、lowshelf 250Hz +1.75dB、highshelf 2.2kHz −1.75dB、loudnorm −16 LUFS",state:"瀏覽器生成管線已接通：下載 ONNX 子集後，可在本機生成廣東話報站；參考聲線 preset 已內置，毋須匯入。桌面 Chrome WebGPU 較穩妥，iPhone Safari 可能因記憶體被系統終止。",zipName:"announce-model-cantonese-jyutvoice.zip",files:["onnx_models/text_encoder.onnx","onnx_models/flow_duration_sampler.onnx","onnx_models/prosody_sampler.onnx","onnx_models/manifest.json","pretrained_models/campplus.onnx","pretrained_models/flow_decoder_estimator.onnx","pretrained_models/flow_spk_affine.onnx","pretrained_models/hift.onnx"].map(p=>({label:p,url:"https://huggingface.co/hon9kon9ize/JyutVoice/resolve/main/"+p}))},
{key:"en",name:"英文 Qwen3-TTS v3",size:"約 1.34 GB；運行記憶體約 1.5–2.5 GB",source:"https://huggingface.co/wavekat/Qwen3-TTS-0.6B-Base-ONNX",licence:"Apache-2.0（Qwen3-TTS 權重及 ONNX 匯出）",params:window.QwenEn?window.QwenEn.params:"temperature 0.7；seed 20261225",state:"瀏覽器生成原型已接通：下載 ONNX 子集後，可在本機生成英文報站；參考聲線 preset 已內置，毋須匯入。text_embedding 1.24 GB 不全下載，生成時逐行 Range 取用。",zipName:"announce-model-english-qwen3-tts.zip",files:window.QwenEn?window.QwenEn.FILES:[]},
{key:"zh",name:"普通話 ZipVoice Distill INT8",size:"約 163 MB",source:"https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models",licence:"按 sherpa-onnx 及 ZipVoice 發布條款",params:window.ZipVoiceZh?window.ZipVoiceZh.params:"num_steps 4；speed 1.0",state:"瀏覽器生成管線已接通：下載 tar.bz2＋vocos 後於本機解壓，以 ONNX Runtime Web 行 encoder／decoder／vocos 生成普通話；參考聲線 preset 已內置，毋須匯入。GitHub 官方下載未提供跨來源許可，網站改經 Hugging Face 鏡像下載，失敗時自動改試官方來源。",zipName:"announce-model-mandarin-zipvoice.zip",files:window.ZipVoiceZh?window.ZipVoiceZh.FILES:[]}];
let pregenerating=false,pregenerateAgain=false,pregenerateAgainReason=null;
/* 生成串行化：三模型唔同時載入爆記憶體；即時播放優先過預生成 */
const genQueue=[];let genRunning=false;
function serializeGen(priority,task){
 return new Promise((resolve,reject)=>{
  const entry={priority:priority==="low"?1:0,task,resolve,reject};
  if(entry.priority===0){
   const i=genQueue.findIndex(e=>e.priority===1);
   if(i<0)genQueue.push(entry);else genQueue.splice(i,0,entry);
  }else genQueue.push(entry);
  pumpGen();});}
async function releaseAllModels(){
 for(const m of[window.JyutVoiceYue,window.QwenEn,window.ZipVoiceZh]){
  if(m&&m.release)try{await m.release();}catch(e){}}}
async function pumpGen(){
 if(genRunning)return;genRunning=true;
 try{while(genQueue.length){const e=genQueue.shift();
  try{localStorage.setItem("rmg-announce-generating",String(Date.now()));}catch(_){}
  /* 生成前先放走其他語言殘留；Web Locks 跨分頁串行化，主頁同
     動態屏唔會同時載入兩套模型（舊版兩頁可同時生成，記憶體雙倍） */
  await releaseAllModels();
  try{
   if(navigator.locks&&navigator.locks.request)
    e.resolve(await navigator.locks.request("rmg-announce-generate",
     async()=>e.task()));
   else e.resolve(await e.task());
  }catch(err){e.reject(err);}
  await releaseAllModels();
  try{localStorage.removeItem("rmg-announce-generating");}catch(_){}
  await new Promise(r=>setTimeout(r,800));}}
 finally{genRunning=false;}}
let renderSeq=0;
function status(t){const e=$("voiceStatus");if(e)e.textContent=t;}
function consentPopup(message){
 const text=message||"你尚未勾選同意聲明，因此報站功能不會生效，模型亦不能下載。請先勾選同意聲明，或按「同意並一鍵啟用」。";
 status(text);
 const dialog=$("voiceConsentDialog"),body=$("voiceConsentDialogText");
 if(body)body.textContent=text;
 if(dialog&&typeof dialog.showModal==="function"){
  if(!dialog.open)dialog.showModal();
 }else if(dialog){
  dialog.setAttribute("open","");
 }else{
  window.alert(text);
 }
 const close=$("voiceConsentDialogClose");
 if(close)close.focus();
}
function fmt(b){if(!isFinite(b))return"未知";if(b>=1073741824)return(b/1073741824).toFixed(2)+" GB";return(b/1048576).toFixed(1)+" MB";}
function baseName(p){return String(p||"").split(/[\\/]/).pop();}
function enabled(){try{return localStorage.getItem(ENABLE_KEY)==="1";}catch(e){return false;}}
function setEnabled(v){try{localStorage.setItem(ENABLE_KEY,v?"1":"0");}catch(e){}}

/* ---------- 本機儲存：OPFS 優先，IndexedDB 保存匯入檔案，Cache API 保存下載 ---------- */
function idb(){return new Promise((res,rej)=>{const r=indexedDB.open("announce-voice-local",3);
 r.onupgradeneeded=()=>{const db=r.result;
  if(!db.objectStoreNames.contains("modelFiles"))db.createObjectStore("modelFiles");
  if(!db.objectStoreNames.contains("jobs"))db.createObjectStore("jobs");
  if(!db.objectStoreNames.contains("audio"))db.createObjectStore("audio");};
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
 try{const c=await caches.open(CLONE_CACHE);for(const u of (f.urls||[f.url])){const hit=await c.match(u);
  if(hit)return{source:"Cache API",size:+hit.headers.get("content-length")||0};}}catch(e){}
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
async function downloadClone(m,ui,opts){
 if(!$("voiceConsent")||!$("voiceConsent").checked){consentPopup("你尚未勾選同意聲明，因此報站功能不會生效，模型亦不能下載。請先勾選同意聲明，或按「同意並一鍵啟用」。");return{ok:false,failed:m.files.map(f=>f.label)};}
 const cache=await caches.open(CLONE_CACHE);const failed=[];
 let fileIdx=0;
 for(const f of m.files){fileIdx++;
  const have=await storedInfo(m,f);
  if(have){ui.set(fileIdx,m.files.length,1,f.label+" 已在本機，略過");continue;}
  ui.set(fileIdx,m.files.length,0,"連接下載來源："+f.label);
  const started=Date.now();let lastUi=0;
  const onProgress=(got,total)=>{const now=Date.now();
   if(now-lastUi<300&&(!total||got<total))return;lastUi=now;
   const secs=Math.max(.1,(now-started)/1000),speed=got/secs;
   ui.set(fileIdx,m.files.length,total?got/total:0,"下載中 "+f.label+"："+fmt(got)+(total?" / "+fmt(total)+"（"+Math.round(got/total*100)+"%）":"")+"，約 "+fmt(speed)+"/秒");};
  let done=false,lastErr=null;
  const urls=f.urls||[f.url];
  for(let attempt=0;attempt<urls.length&&!done;attempt++){
   const url=urls[attempt];
   try{const res=await fetch(url);if(!res.ok)throw new Error("HTTP "+res.status);
    done=await saveStreamToOpfs(m,f,res,onProgress);
    if(!done){ /* OPFS 不可用：重新 fetch，避免使用已消耗串流 */
     const res2=await fetch(url);
     if(!res2.ok)throw new Error("HTTP "+res2.status);
     const total=+res2.headers.get("content-length")||0,clone=res2.clone(),reader=res2.body.getReader();let got=0;
     const put=cache.put(url,clone);
     for(;;){const r=await reader.read();if(r.done)break;got+=r.value.length;onProgress(got,total);}
     await put;done=true;}}
   catch(e){lastErr=e;
    if(attempt+1<urls.length)ui.set(fileIdx,m.files.length,0,f.label+" 此來源未能下載，改試後備來源");}}
  if(done)ui.set(fileIdx,m.files.length,1,f.label+" 已保存於本機");
  else{failed.push(f.label);ui.set(fileIdx,m.files.length,0,f.label+" 未能直接下載（"+(lastErr?lastErr.message:"")+"），繼續其餘檔案");}}
 const sc=await storedCount(m);
 ui.set(m.files.length,m.files.length,failed.length?0:1,m.name+" 本機 "+sc.n+" / "+m.files.length+" 個檔案"+(failed.length?"；未完成："+failed.join("、")+"。可按直接下載連結下載後匯入":"，已齊全，之後不用每次下載。"));
 status(m.name+" 下載完成 "+sc.n+"/"+m.files.length+"。");if(!(opts&&opts.skipRender))renderCloneModels();
 return{ok:!failed.length,failed};}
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
 input.accept=".zip,application/zip";
 input.addEventListener("change",async()=>{
  try{const files=Array.from(input.files||[]);
   const zip=files.find(f=>/\.zip$/i.test(f.name));
   if(zip&&files.length===1)await importZip(m,zip,ui);
   else await importLocalFiles(m,files,ui);}
  catch(e){status("失敗："+e.message);}});
 input.click();}
async function clearModel(m){
 const dir=await opfsDir(false),cache=await caches.open(CLONE_CACHE);
 for(const f of m.files){
  if(dir)try{await dir.removeEntry(opfsName(m,f));}catch(e){}
  await idbDelete("modelFiles",m.key+"/"+f.label).catch(()=>{});
  for(const u of (f.urls||[f.url]))await cache.delete(u);}
 if(m.key==="zh"&&window.ZipVoiceZh&&window.ZipVoiceZh.clearCache)
  await window.ZipVoiceZh.clearCache().catch(()=>{});
 status(m.name+" 本機模型已清除。");renderCloneModels();}

async function storedBlob(m,f){
 const dir=await opfsDir(false);
 if(dir){try{const h=await dir.getFileHandle(opfsName(m,f));const file=await h.getFile();
  if(file.size>0)return file;}catch(e){}}
 const rec=await idbGet("modelFiles",m.key+"/"+f.label).catch(()=>null);
 if(rec&&rec.blob)return rec.blob;
 try{const c=await caches.open(CLONE_CACHE);for(const u of (f.urls||[f.url])){const hit=await c.match(u);
  if(hit)return await hit.blob();}}catch(e){}
 return null;}
async function downloadModelZip(m,ui){
 if(!$("voiceConsent")||!$("voiceConsent").checked){consentPopup("你尚未勾選同意聲明，因此報站功能不會生效，模型亦不能下載。請先勾選同意聲明，或按「同意並一鍵啟用」。");return;}
 const files=[];for(const f of m.files){const b=await storedBlob(m,f);
  files.push(b?{label:f.label,blob:b}:{label:f.label,url:f.url});}
 const r=await window.ModelZip.downloadZip(m.zipName,files,ui.set);
 ui.set(m.files.length,m.files.length,1,m.name+" zip 已打包下載（"+fmt(r.bytes)+"，"+r.files+" 個檔案）。之後可用「讀取本機模型」匯入此 zip，不用逐檔選擇。");
 status(m.name+" zip 下載完成。");}
async function importZip(m,file,ui){
 const entries=await window.ModelZip.readZipEntries(file);
 const byBase={};entries.forEach(e=>{byBase[baseName(e.name)]=e;});
 const blobs=[];let done=0;const missing=[];
 for(const f of m.files){done++;
  const e=byBase[baseName(f.label)];
  if(!e){missing.push(baseName(f.label));continue;}
  ui.set(done,m.files.length,0,"解壓 "+e.name+"（"+fmt(e.size)+"）");
  const blob=await window.ModelZip.entryBlob(file,e);
  blobs.push(new File([blob],baseName(f.label))); }
 if(blobs.length)await importLocalFiles(m,blobs,ui);
 if(missing.length)status(m.name+" zip 尚欠檔案："+missing.join("、")+"。");
 else status(m.name+" 已由 zip 匯入齊全，之後不用每次下載。");}

function audioKey(lang,text){let h=5381;const t=lang+"\n"+text;
 for(let i=0;i<t.length;i++)h=((h<<5)+h+t.charCodeAt(i))>>>0;
 return lang+"/"+h.toString(36)+"/"+text.length;}
async function englishBlob(text,onProgress,priority,item){
 if(window.__pregenBlob){const pg=await window.__pregenBlob("en",item);if(pg)return pg;}
 const key=audioKey("en",text);
 const cached=await idbGet("audio",key).catch(()=>null);
 if(cached&&cached.blob)return{blob:cached.blob,cached:true};
 const m=CLONE_MODELS.find(x=>x.key==="en");
 const sc=await storedCount(m);
 if(sc.n<m.files.length)throw new Error("英文模型未齊全（"+sc.n+"/"+m.files.length+"），請先一鍵啟用下載。");
 const getFile=async label=>{
  const f=m.files.find(x=>baseName(x.label)===label);
  if(f)return storedBlob(m,f);
  const rec=await idbGet("modelFiles","en/"+label).catch(()=>null);
  return rec&&rec.blob?rec.blob:null;};
 if(!window.QwenEn.getPreset()&&window.QwenEnPreset)window.QwenEn.setPreset(window.QwenEnPreset);
 if(!window.QwenEn.getPreset())throw new Error("內置英文聲線 preset 未能載入，請重新整理頁面再試。");
 return serializeGen(priority,async()=>{
  const again=await idbGet("audio",key).catch(()=>null);
  if(again&&again.blob)return{blob:again.blob,cached:true};
  const r=await window.QwenEn.generate(text,getFile,onProgress||(()=>{}));
  await idbPut("audio",key,{blob:r.blob,text,savedAt:Date.now()}).catch(()=>{});
  return{blob:r.blob,cached:false,duration:r.duration,seconds:r.seconds};});}

/* 播放解鎖：生成需時，播嗰陣已唔喺點按手勢入面，iOS Safari 會以
   NotAllowedError 擋住 play()（「The request is not allowed by the
   user agent or the platform...」），之前誤報成「生成未完成」。
   改為點按當刻同步用同一播放器播無聲片段解鎖，生成完再用
   同一播放器播真音檔；生成錯誤同播放錯誤分開顯示。 */
let playingAudio=null;
const SILENT_WAV="data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEA"+
 "EAgAEAAAEABAAEACAAAACAAAgAAgAAQAAAgAAABAAEAAQAAAgAA";
function ensureAudio(){
 if(!playingAudio){playingAudio=new Audio();playingAudio.preload="auto";
  try{playingAudio.playsInline=true;}catch(e){}}
 return playingAudio;}
function unlockAudio(){
 /* 必須喺點按處理器同步呼叫，唔可以等 await 之後 */
 const a=ensureAudio();
 if(!a.paused)return Promise.resolve();
 try{
  a.muted=true;a.src=SILENT_WAV;
  const done=()=>{a.muted=false;};
  const pr=a.play();
  if(pr&&pr.then)return Promise.race([
   pr.then(done).catch(done),
   new Promise(r=>setTimeout(()=>{done();r();},800))]);
  done();return Promise.resolve();
 }catch(e){try{a.muted=false;}catch(_){}return Promise.resolve();}}
function isNotAllowed(e){
 return !!(e&&(e.name==="NotAllowedError"||
  /not allowed by the user agent/i.test(e.message||"")));}
function friendlyError(e){
 if(isNotAllowed(e))return "瀏覽器未允許播放聲音，需要點按操作先可播放";
 return (e&&e.message)||String(e);}
async function playBlobNow(blob,waitEnd){
 const a=ensureAudio();
 try{a.pause();}catch(e){}
 const url=URL.createObjectURL(blob);
 a.muted=false;a.src=url;
 try{await a.play();}
 catch(e){URL.revokeObjectURL(url);throw e;}
 if(!waitEnd){a.onended=()=>URL.revokeObjectURL(url);return;}
 await new Promise(resolve=>{
  a.onended=()=>{URL.revokeObjectURL(url);resolve();};
  a.onerror=()=>{URL.revokeObjectURL(url);resolve();};});}
async function playOne(it,btn,langName,short,blobFn){
 const unlockP=unlockAudio();
 btn.disabled=true;const old=btn.textContent;btn.textContent="生成中";
 try{
  let r;
  try{r=await blobFn();}
  catch(e){status(langName+"生成未完成："+friendlyError(e));return;}
  try{
   await unlockP;
   await playBlobNow(r.blob,false);
   status(it.label+" "+langName+(r.cached?"已由本機快取播放。":"生成完成並播放，已保存於本機。"));
  }catch(e){
   if(isNotAllowed(e))
    status(it.label+" "+langName+"已生成並保存於本機，但瀏覽器未允許自動播放，請再按「"+short+"」播放。");
   else status(it.label+" "+langName+"播放未完成："+friendlyError(e));}
 }finally{btn.disabled=false;btn.textContent=old;}}

async function playEnglish(it,btn){
 return playOne(it,btn,"英文","英",
  ()=>englishBlob(it.en,t=>status(it.label+" 英文："+t),undefined,it));}
async function cantoneseBlob(text,onProgress,priority,item){
 if(window.__pregenBlob){const pg=await window.__pregenBlob("yue",item);if(pg)return pg;}
 const key=audioKey("yue",text);
 const cached=await idbGet("audio",key).catch(()=>null);
 if(cached&&cached.blob)return{blob:cached.blob,cached:true};
 const m=CLONE_MODELS.find(x=>x.key==="yue");
 const sc=await storedCount(m);
 if(sc.n<m.files.length)throw new Error("廣東話模型未齊全（"+sc.n+"/"+m.files.length+"），請先一鍵啟用下載。");
 if(!window.JyutVoiceYue)throw new Error("廣東話生成模組未能載入，請重新整理頁面再試。");
 const getFile=async label=>{
  const f=m.files.find(x=>baseName(x.label)===label);
  return f?storedBlob(m,f):null;};
 if(!window.JyutVoiceYue.getPreset()&&window.JyutVoiceYuePreset)
  window.JyutVoiceYue.setPreset(window.JyutVoiceYuePreset);
 return serializeGen(priority,async()=>{
  const again=await idbGet("audio",key).catch(()=>null);
  if(again&&again.blob)return{blob:again.blob,cached:true};
  const r=await window.JyutVoiceYue.generate(text,onProgress||(()=>{}),getFile);
  await idbPut("audio",key,{blob:r.blob,text,savedAt:Date.now()}).catch(()=>{});
  return{blob:r.blob,cached:false,duration:r.duration,seconds:r.seconds};});}
async function playCantonese(it,btn){
 return playOne(it,btn,"廣東話","廣",
  ()=>cantoneseBlob(it.yue,t=>status(it.label+" 廣東話："+t),undefined,it));}
async function mandarinBlob(text,onProgress,priority,item){
 if(window.__pregenBlob){const pg=await window.__pregenBlob("zh",item);if(pg)return pg;}
 const key=audioKey("zh",text);
 const cached=await idbGet("audio",key).catch(()=>null);
 if(cached&&cached.blob)return{blob:cached.blob,cached:true};
 const m=CLONE_MODELS.find(x=>x.key==="zh");
 const sc=await storedCount(m);
 if(sc.n<m.files.length)throw new Error("普通話模型未齊全（"+sc.n+"/"+m.files.length+"），請先一鍵啟用下載。");
 const getFile=async label=>{
  const f=m.files.find(x=>baseName(x.label)===label);
  if(f)return storedBlob(m,f);
  const rec=await idbGet("modelFiles","zh/"+label).catch(()=>null);
  return rec&&rec.blob?rec.blob:null;};
 if(!window.ZipVoiceZh)throw new Error("普通話生成模組未能載入，請重新整理頁面再試。");
 if(!window.ZipVoiceZh.getPreset()&&window.ZipVoiceZhPreset)
  window.ZipVoiceZh.setPreset(window.ZipVoiceZhPreset);
 if(!window.ZipVoiceZh.getPreset())
  throw new Error("內置普通話聲線 preset 未能載入，請重新整理頁面再試。");
 return serializeGen(priority,async()=>{
  const again=await idbGet("audio",key).catch(()=>null);
  if(again&&again.blob)return{blob:again.blob,cached:true};
  const r=await window.ZipVoiceZh.generate(text,onProgress||(()=>{}),getFile);
  await idbPut("audio",key,{blob:r.blob,text,savedAt:Date.now()}).catch(()=>{});
  return{blob:r.blob,cached:false,duration:r.duration,seconds:r.seconds};});}
async function playMandarin(it,btn){
 return playOne(it,btn,"普通話","普",
  ()=>mandarinBlob(it.zh,t=>status(it.label+" 普通話："+t),undefined,it));}
async function renderCloneModels(){const box=$("cloneModels");if(!box)return;const seq=++renderSeq;const fragment=document.createDocumentFragment();
 const info=document.createElement("p");info.className="hint";
 let storage="";try{const e=await navigator.storage.estimate();
  if(e.quota)storage="；瀏覽器儲存配額約 "+fmt(e.quota)+"，已用約 "+fmt(e.usage||0);}catch(e){}
 if(seq!==renderSeq)return;
 info.textContent="WebGPU "+(navigator.gpu?"可用":"未偵測到")+storage+"。匯入的模型會保存於本機，之後不用每次下載。";
 fragment.appendChild(info);
 for(const m of CLONE_MODELS){const card=document.createElement("div");
  const h=document.createElement("h4");h.textContent=m.name;card.appendChild(h);
  const p=document.createElement("p");p.className="hint";
  const sc=await storedCount(m);if(seq!==renderSeq)return;
  p.textContent=m.size+"。本機已保存："+sc.n+" / "+m.files.length+" 個檔案"+(sc.bytes?"，約 "+fmt(sc.bytes):"")+"。";
  card.appendChild(p);
  const det=document.createElement("details");det.className="announce-fold";
  const dsum=document.createElement("summary");dsum.textContent="詳情";det.appendChild(dsum);
  const dp=document.createElement("p");dp.className="hint";
  dp.textContent="授權："+m.licence+"。預調參數："+m.params+"。狀態："+m.state;
  det.appendChild(dp);
  const src=document.createElement("a");src.href=m.source;src.target="_blank";src.rel="noopener";
  src.textContent="官方來源";det.appendChild(src);card.appendChild(det);
  const prog=document.createElement("progress");prog.max=100;prog.value=sc.n===m.files.length?100:0;
  prog.className="clone-progress";card.appendChild(prog);
  const progText=document.createElement("div");progText.className="status clone-progress-text";
  progText.textContent=sc.n===m.files.length?"下載進度：已齊全（100%），之後由本機讀取。":"";
  card.appendChild(progText);
  const ui={set(idx,total,frac,text){
   prog.value=Math.round(((idx-1)+Math.max(0,Math.min(1,frac)))/total*100);
   progText.textContent="進度：檔案 "+idx+" / "+total+"，整體 "+prog.value+"%。"+text;}};
  const row=document.createElement("div");row.className="model-actions";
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
  const zipBtn=document.createElement("button");zipBtn.type="button";zipBtn.textContent="打包下載 zip";
  zipBtn.title="三語各自一個 zip，方便手機保存後匯入";
  zipBtn.addEventListener("click",()=>{zipBtn.disabled=true;
   downloadModelZip(m,ui).catch(e=>{status("失敗："+e.message);
    progText.textContent="zip 打包未完成："+e.message;}).finally(()=>zipBtn.disabled=false);});
  row.appendChild(zipBtn);
  card.appendChild(row);
  const dlBox=document.createElement("details");
  const sum=document.createElement("summary");sum.textContent="直接下載連結";
  dlBox.appendChild(sum);
  const note=document.createElement("p");note.className="hint";
  note.textContent="自行下載齊全後，按「讀取本機模型」匯入。";
  dlBox.appendChild(note);
  const ul=document.createElement("ul");
  for(const f of m.files){const li=document.createElement("li");
   const a=document.createElement("a");a.href=f.url;a.target="_blank";a.rel="noopener";
   a.setAttribute("download",baseName(f.label));a.textContent=f.label;
   li.appendChild(a);ul.appendChild(li);}
  dlBox.appendChild(ul);card.appendChild(dlBox);
  fragment.appendChild(card);}
 if(seq!==renderSeq)return;
 const scrollY=window.scrollY;
 box.replaceChildren(fragment);
 if(Math.abs(window.scrollY-scrollY)>1)window.scrollTo(0,scrollY);}
function exportPresets(){const data={version:2,architecture:"models downloaded or imported by user device; website provides presets only; fixed/device voices disabled",
 models:CLONE_MODELS.map(m=>({key:m.key,name:m.name,source:m.source,size:m.size,licence:m.licence,params:m.params,state:m.state,files:m.files}))};
 const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
 a.download="announce-voice-presets.json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}

/* ---------- 預生成佇列 ---------- */
function items(){
 if(Array.isArray(window.__announceItemsOverride)&&window.__announceItemsOverride.length)
  return window.__announceItemsOverride;
 if(typeof window.__announceItems==="function"){
  const list=window.__announceItems();if(list&&list.length)return list;}
 try{const snap=JSON.parse(localStorage.getItem("rmg-announce-items-v1")||"null");
  const dir=window.__announceDir||"outbound";
  if(snap&&snap.dirs&&Array.isArray(snap.dirs[dir]))return snap.dirs[dir];}catch(e){}
 return[];}
async function pregenerate(reason){
 if(pregenerating){pregenerateAgain=true;pregenerateAgainReason=reason;return;}
 /* 上次生成期間頁面被系統重載：唔自動再預生成，避免崩潰循環；
    已生成音檔喺快取，按「提前全部生成」可續跑未完成項目 */
 try{if(localStorage.getItem("rmg-announce-generating")&&reason!=="manual"){
  localStorage.removeItem("rmg-announce-generating");
  status("上次生成期間頁面被系統重載，已暫停自動預生成避免重複崩潰。已完成音檔已保存，按「提前全部生成」可續跑。");
  return;}}catch(e){}
 if(!enabled()){if(reason==="manual")status("請先啟用報站功能。");return;}
 pregenerating=true;
 try{
  /* 開動態屏／跟隨手勢觸發只預生成歡迎＋近站有限項
     （override 已按近站排），唔全程生成拖垮手機；
     手動「提前全部生成」先全程 */
  const list=reason==="display"?items().slice(0,4):items();
  if(!list.length){status("未有報站文字可預生成，請先搜尋路線並開啟報站部分。");return;}
  const counts={};for(const m of CLONE_MODELS)counts[m.key]=await storedCount(m);
  const missing=CLONE_MODELS.filter(m=>counts[m.key].n<m.files.length);
  const jobs=[];
  list.forEach((it,idx)=>{for(const lang of["yue","en","zh"])
   jobs.push({idx,label:it.label,lang,text:it[lang]||"",state:"queued",queuedAt:Date.now()});});
  await idbPut("jobs","latest",{reason:reason||"manual",jobs,savedAt:Date.now()}).catch(()=>{});
  const p=$("voiceProgress");if(p){p.hidden=false;p.value=0;p.max=100;}
  renderPlayers();
  /* 按行程次序逐項三語預生成：歡迎詞廣英普齊全先，
     再下一站三語，動態屏一開播就連貫，唔係生成晒
     全線廣東話先輪到英文 */
  const langInfo={yue:["廣東話",cantoneseBlob],en:["英文",englishBlob],zh:["普通話",mandarinBlob]};
  const stat={};for(const lang of["yue","en","zh"]){
   const model=CLONE_MODELS.find(m=>m.key===lang);
   stat[lang]={ready:counts[lang].n>=model.files.length,done:0,cached:0,failed:0};
   if(!stat[lang].ready&&window.__pregenBlob&&list.length&&await window.__pregenBlob(lang,list[0]))stat[lang].ready=true;}
  const total=list.length*3;let finished=0;
  for(let i=0;i<list.length;i++){
   const it=list[i];
   for(const lang of["yue","en","zh"]){
    const[name,fn]=langInfo[lang],st=stat[lang];
    finished++;
    if(p)p.value=Math.round(finished/total*100);
    if(!st.ready||st.failed)continue;
    while(document.hidden){status("預生成已暫停（頁面在背景），返回前景後繼續。");
     await new Promise(r=>setTimeout(r,1000));}
    status(name+"預生成 "+(i+1)+" / "+list.length+"："+it.label);
    try{const r=await fn(it[lang],t=>status(name+"預生成 "+(i+1)+" / "+list.length+" "+it.label+"："+t),"low",it);
     st.done++;if(r.cached)st.cached++;}
    catch(e){st.failed++;status(name+"預生成未完成（"+it.label+"）："+friendlyError(e));}
    await new Promise(r=>setTimeout(r,600));
   }
  }
  const summary=["yue","en","zh"].map(lang=>{
   const st=stat[lang],name=langInfo[lang][0];
   return name+(st.ready?("已預生成 "+st.done+" / "+list.length+" 項"+(st.cached?"（其中 "+st.cached+" 項用本機快取）":"")+(st.failed?"，其後項目因錯誤停止":"")):"模型未齊全，暫不能生成");});
  const missingText=missing.length?"模型未齊全："+missing.map(m=>m.name+" "+counts[m.key].n+"/"+m.files.length).join("；")+"。":"";
  status(missingText+summary.join("；")+"。輕觸站名可連續播放三語，亦可按「廣」／「英」／「普」分開播放。");
  renderPlayers();
 }finally{pregenerating=false;
  if(pregenerateAgain){const r=pregenerateAgainReason;
   pregenerateAgain=false;pregenerateAgainReason=null;
   pregenerate(r||"again");}}}
async function oneClick(){
 const btn=$("voiceOneClick"),prog=$("voiceOneClickProgress"),st=$("voiceOneClickStatus");
 const consent=$("voiceConsent"),en=$("voiceEnabled");
 if(consent)consent.checked=true; if(en)en.checked=true; setEnabled(true);updateStateBanner();
 if(btn)btn.disabled=true; if(prog){prog.hidden=false;prog.value=0;}
 const total=CLONE_MODELS.reduce((a,m)=>a+m.files.length,0);let base=0;const failed=[];
 try{for(const m of CLONE_MODELS){
   let lastUi=0;
   const ui={set(idx,tot,frac,text){const pct=Math.round((base+(idx-1)+Math.max(0,Math.min(1,frac)))/total*100);
    if(prog)prog.value=pct;
    const now=Date.now();if(now-lastUi>=300||pct>=100){lastUi=now;
     if(st)st.textContent="一鍵啟用進度 "+pct+"%："+m.name+" "+text;}}};
   const r=await downloadClone(m,ui,{skipRender:true}); if(r&&r.failed&&r.failed.length)failed.push(m.name+"（"+r.failed.length+" 檔）");
   base+=m.files.length;}
  if(prog)prog.value=100;
  if(st)st.textContent=failed.length?("已啟用；以下模型未齊全："+failed.join("；")+"。其餘已保存於本機，之後開啟動態屏會自動預生成。")
   :"已啟用，三語模型已保存於本機，之後開啟動態屏會自動預生成，不用再下載。";
  status(st?st.textContent:""); renderCloneModels(); await pregenerate("enable");}
 catch(e){if(st)st.textContent="一鍵啟用未完成："+e.message;status("失敗："+e.message);}
 finally{if(btn)btn.disabled=false;}}
let trilingualToken=0;
async function playTrilingual(it,btn){
 const unlockP=unlockAudio();
 const my=++trilingualToken;
 const old=btn.textContent;btn.disabled=true;btn.setAttribute("aria-busy","true");
 try{
  status(it.label+"：備妥廣東話、英文、普通話後連續播放");
  const parts=[["yue","廣東話",cantoneseBlob],["en","英文",englishBlob],["zh","普通話",mandarinBlob]];
  const blobs=[];
  for(const[lang,name,fn]of parts){
   const r=await fn(it[lang],t=>status(it.label+" "+name+"："+t),undefined,it);
   blobs.push(r.blob);}
  if(my!==trilingualToken)return;
  await unlockP;
  for(let i=0;i<blobs.length;i++){
   if(my!==trilingualToken)return;
   if(i)await new Promise(r=>setTimeout(r,350));
   status(it.label+"：連續播放"+parts[i][1]+"（"+(i+1)+" / 3）");
   await playBlobNow(blobs[i],true);}
  status(it.label+"：廣東話、英文、普通話連續播放完成。");
 }catch(e){
  if(isNotAllowed(e))
   status(it.label+"：三語已生成並保存於本機，但瀏覽器未允許自動播放，請輕觸站名再播。");
  else status(it.label+" 連續播放未完成："+friendlyError(e));}
 finally{if(my===trilingualToken){btn.disabled=false;
  btn.removeAttribute("aria-busy");btn.textContent=old;}}}
function renderPlayers(){const box=$("voicePlayers");if(!box)return;
 if(typeof window.__syncAnnounceDir==="function")window.__syncAnnounceDir();
 box.textContent="";
 const list=items();
 if(!list.length){const p=document.createElement("p");p.className="hint";
  p.textContent="未有逐站報站列表，請先搜尋路線。";box.appendChild(p);return;}
 const head=document.createElement("p");head.className="hint";
 head.textContent="逐站播放：廣東話、英文、普通話均可生成及播放（生成後保存於本機快取）。";
 box.appendChild(head);
 list.forEach((it,idx)=>{const row=document.createElement("div");row.className="voice-row";
  const lab=document.createElement("button");lab.type="button";
  lab.className="voice-stop voice-stop-play";
  lab.textContent=(idx+1)+". "+it.label;
  lab.title="輕觸站名連續播放廣東話、英文、普通話";
  lab.setAttribute("aria-label",it.label+"：連續播放廣東話、英文、普通話");
  lab.addEventListener("click",()=>playTrilingual(it,lab));
  row.appendChild(lab);
  for(const [lang,short,name] of[["yue","廣","廣東話"],["en","英","English"],["zh","普","普通話"]]){
   const b=document.createElement("button");b.type="button";b.textContent=short;
   b.setAttribute("aria-label",it.label+" "+name);
   if(lang==="en"){b.title="生成或播放英文報站";
    b.addEventListener("click",()=>playEnglish(it,b));}
   else if(lang==="yue"){b.title="生成或播放廣東話報站";
    b.addEventListener("click",()=>playCantonese(it,b));}
   else if(lang==="zh"){b.title="生成或播放普通話報站";
    b.addEventListener("click",()=>playMandarin(it,b));}
   row.appendChild(b);}
  box.appendChild(row);});}
window.__announceBlob=(lang,text,onProgress,priority,item)=>
 lang==="yue"?cantoneseBlob(text,onProgress,priority,item)
 :lang==="zh"?mandarinBlob(text,onProgress,priority,item)
 :englishBlob(text,onProgress,priority,item);
window.__announcePregenerate=()=>pregenerate("display");
window.__announceDisplayOpened=()=>pregenerate("display");

function updateStateBanner(){const b=$("announceState");if(b)b.hidden=!enabled();}
document.addEventListener("DOMContentLoaded",()=>{
 renderCloneModels();updateStateBanner();renderPlayers();
 const dirSel=$("announceDir"),dirOut=$("announceDirOut"),dirIn=$("announceDirIn");
 function syncDirBtns(){const layoutMode=$("layoutMode");
  const circular=(layoutMode&&layoutMode.value==="circular")||
   (typeof APP!=="undefined"&&APP.project&&APP.project.layout==="circular");
  const group=$("announceDirGroup");if(group)group.classList.toggle("circular",!!circular);
  if(circular&&dirSel&&dirSel.value!=="outbound"){dirSel.value="outbound";
   dirSel.dispatchEvent(new Event("change"));}
  const v=circular?"outbound":(dirSel?dirSel.value:"outbound");
  if(dirOut){dirOut.textContent=circular?"循環線":"去程";
   dirOut.classList.toggle("primary",v==="outbound");}
  if(dirIn){dirIn.hidden=!!circular;
   dirIn.classList.toggle("primary",v==="inbound");}}
 window.__syncAnnounceDir=syncDirBtns;
 function setDir(v){if(dirSel&&dirSel.value!==v){dirSel.value=v;
   dirSel.dispatchEvent(new Event("change"));}syncDirBtns();
  setTimeout(renderPlayers,50);}
 if(dirOut)dirOut.addEventListener("click",()=>setDir("outbound"));
 if(dirIn)dirIn.addEventListener("click",()=>setDir("inbound"));
 if(dirSel)dirSel.addEventListener("change",()=>{syncDirBtns();setTimeout(renderPlayers,50);});
 syncDirBtns();
 const layoutMode=$("layoutMode");
 if(layoutMode)layoutMode.addEventListener("change",()=>setTimeout(()=>{syncDirBtns();renderPlayers();},80));
 const pe=$("voicePresetExport");if(pe)pe.addEventListener("click",exportPresets);
 const en=$("voiceEnabled"),consent=$("voiceConsent");
 if(en){en.checked=enabled();
  en.addEventListener("change",()=>{
   if(en.checked&&consent&&!consent.checked){en.checked=false;
    consentPopup("你尚未勾選同意聲明，因此報站功能不會生效，模型亦不能下載。請先勾選同意聲明，或按「同意並一鍵啟用」。");return;}
   setEnabled(en.checked);updateStateBanner();
   status(en.checked?"報站功能已啟用：開啟動態顯示屏時會自動預生成報站聲。":"報站功能已停用。");
   if(en.checked)pregenerate("enable");});}
 const oc=$("voiceOneClick");if(oc)oc.addEventListener("click",oneClick);
 const consentDialog=$("voiceConsentDialog");
 const consentClose=$("voiceConsentDialogClose");
 if(consentClose)consentClose.addEventListener("click",()=>{
  if(consentDialog&&typeof consentDialog.close==="function")consentDialog.close();
  else if(consentDialog)consentDialog.removeAttribute("open");
  const consentBox=$("voiceConsent");if(consentBox)consentBox.focus();});
 const consentOneClick=$("voiceConsentDialogOneClick");
 if(consentOneClick)consentOneClick.addEventListener("click",()=>{
  if(consentDialog&&typeof consentDialog.close==="function")consentDialog.close();
  else if(consentDialog)consentDialog.removeAttribute("open");
  oneClick();});
 if(consentDialog)consentDialog.addEventListener("click",e=>{
  const r=consentDialog.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)
   consentDialog.close();});
 const q=$("voiceQueue");
 if(q)q.addEventListener("click",()=>pregenerate("manual"));
 try{const ch=new BroadcastChannel("rmg-display");
  ch.onmessage=e=>{if(e.data&&e.data.type==="display-opened")pregenerate("display");};}catch(e){}
 const card=$("announceCard");
 if(card){const obs=new MutationObserver(()=>renderPlayers());
  obs.observe(card,{attributes:true,attributeFilter:["hidden","class"]});
  card.addEventListener("click",()=>setTimeout(renderPlayers,50));}
 document.addEventListener("announce-items-changed",renderPlayers);
 setTimeout(renderPlayers,300);setTimeout(renderPlayers,1200);
});
})();
