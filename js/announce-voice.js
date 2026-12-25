/* 隱藏報站生成：網站只作中介，三個指定克隆模型由用家裝置下載或由本機匯入。
   非克隆固定聲線／裝置內置聲線已停用。 */
(function(){
"use strict";
const $=id=>document.getElementById(id);
const CLONE_CACHE="announce-clone-models-v1";
const ENABLE_KEY="rmg-announce-enabled";
const CLONE_MODELS=[
{key:"yue",name:"廣東話 JyutVoice v14",size:"ONNX 子集約 451 MB；運行約需 1.5–2 GB RAM",source:"https://huggingface.co/hon9kon9ize/JyutVoice",licence:"自家權重只限研究用途，其他用途須聯絡作者",params:window.JyutVoiceYue?window.JyutVoiceYue.params:"v14 基準；句級分段；粵拼讀音覆寫；pitch×0.97、lowshelf 250Hz +1.75dB、highshelf 2.2kHz −1.75dB、loudnorm −16 LUFS",state:"瀏覽器生成管線已接通：下載 ONNX 子集後，可在本機生成廣東話報站；參考聲線 preset 已內置，毋須匯入。桌面 Chrome WebGPU 較穩妥，iPhone Safari 可能因記憶體被系統終止。",zipName:"announce-model-cantonese-jyutvoice.zip",files:["onnx_models/text_encoder.onnx","onnx_models/flow_duration_sampler.onnx","onnx_models/prosody_sampler.onnx","onnx_models/manifest.json","pretrained_models/campplus.onnx","pretrained_models/flow_decoder_estimator.onnx","pretrained_models/flow_spk_affine.onnx","pretrained_models/hift.onnx"].map(p=>({label:p,url:"https://huggingface.co/hon9kon9ize/JyutVoice/resolve/main/"+p}))},
{key:"en",name:"英文 Qwen3-TTS v3 基準（ONNX INT4 瀏覽器原型）",size:"ONNX 子集約 1.34 GB；運行記憶體估計 1.5–2.5 GB，iPhone Safari 可能被系統終止，桌面 Chrome WebGPU 較穩妥",source:"https://huggingface.co/wavekat/Qwen3-TTS-0.6B-Base-ONNX",licence:"Apache-2.0（Qwen3-TTS 權重及 ONNX 匯出）",params:window.QwenEn?window.QwenEn.params:"temperature 0.7；seed 20261225",state:"瀏覽器生成原型已接通：下載 ONNX 子集後，可在本機生成英文歡迎詞；參考聲線 preset 已內置，毋須匯入。text_embedding 1.24 GB 不全下載，生成時逐行 Range 取用。",zipName:"announce-model-english-qwen3-tts.zip",files:window.QwenEn?window.QwenEn.FILES:[]},
{key:"zh",name:"普通話 ZipVoice Distill INT8",size:"模型約 109 MB＋vocos 約 54 MB",source:"https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models",licence:"按 sherpa-onnx 及 ZipVoice 發布條款",params:window.ZipVoiceZh?window.ZipVoiceZh.params:"num_steps 4；speed 1.0",state:"瀏覽器生成管線已接通：下載 tar.bz2＋vocos 後於本機解壓，以 ONNX Runtime Web 行 encoder／decoder／vocos 生成普通話；參考聲線 preset 已內置，毋須匯入。GitHub 官方下載未提供跨來源許可，網站改經 Hugging Face 鏡像下載，失敗時自動改試官方來源。",zipName:"announce-model-mandarin-zipvoice.zip",files:window.ZipVoiceZh?window.ZipVoiceZh.FILES:[]}];
let pregenerating=false,pregenerateAgain=false;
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
  try{e.resolve(await e.task());}catch(err){e.reject(err);}
  /* 逐語釋放 session，避免三模型同時佔記憶體令 Safari reload */
  await releaseAllModels();
  try{localStorage.removeItem("rmg-announce-generating");}catch(_){}
  await new Promise(r=>setTimeout(r,400));}}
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
let ortPromise=null;
function loadOrt(){if(!ortPromise)ortPromise=window.OrtLoader.load();return ortPromise;}
/* 本機匯入後推理測試：廣東話／普通話以 ONNX Runtime Web 真正建立推理工作階段；
   英文官方 safetensors 未有瀏覽器推理格式，只驗證檔案完整性並如實標示。 */
async function testInference(m,ui){
 const sc=await storedCount(m);
 if(!sc.n)throw new Error("本機未有此模型檔案。請先用下方直接下載連結下載至手機，再按「讀取本機模型」匯入，或按「下載至本機」。");
 if(m.key==="en"){await generateEnglish(ui);return;}
 if(m.key==="yue"){await generateCantonese(ui);return;}
 if(m.key==="zh"){await generateMandarin(ui);return;}
 const target=m.key==="zh"?m.files.find(f=>/vocos.*\.onnx$/.test(f.label))
  :m.files.filter(f=>/\.onnx$/.test(f.label)).sort((a,b)=>a.label.length-b.label.length)[0];
 const blob=target?await storedBlob(m,target):null;
 if(!blob)throw new Error("本機未有可測試的 ONNX 檔案（"+(target?target.label:"")+"）。請先下載或匯入齊全。");
 ui.set(1,2,0,"讀取本機模型 "+target.label+"（"+fmt(blob.size)+"），載入推理引擎中");
 const ort=await loadOrt();
 const buf=new Uint8Array(await blob.arrayBuffer());
 ui.set(1,2,0.5,"建立推理工作階段中（"+target.label+"，"+fmt(blob.size)+"）");
 const t0=performance.now();
 const sess=await ort.InferenceSession.create(buf,{executionProviders:ort.__eps});
 const secs=((performance.now()-t0)/1000).toFixed(1);
 ui.set(2,2,1,"推理載入測試通過："+target.label+" 已在本機建立工作階段，用時 "+secs+
  " 秒；輸入 "+sess.inputNames.join("、")+"；輸出 "+sess.outputNames.join("、")+
  "。完整三語克隆生成仍需接通其餘子模型及參考聲線，現階段證明手機可讀取本機模型並運行推理引擎。");
 status(m.name+" 本機推理載入測試通過（"+secs+" 秒）。");
 try{await sess.release();}catch(e){}}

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
async function englishBlob(text,onProgress,priority){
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
let playingAudio=null;
async function playEnglish(it,btn){
 btn.disabled=true;const old=btn.textContent;btn.textContent="生成中";
 try{const r=await englishBlob(it.en,t=>status(it.label+" 英文："+t));
  if(playingAudio)playingAudio.pause();
  playingAudio=new Audio(URL.createObjectURL(r.blob));
  await playingAudio.play();
  status(it.label+" 英文"+(r.cached?"已由本機快取播放。":"生成完成並播放，已保存於本機。"));}
 catch(e){status("英文生成未完成："+e.message);}
 finally{btn.disabled=false;btn.textContent=old;}}
async function generateEnglish(ui){
 const getFile=async label=>{
  const f=CLONE_MODELS.find(x=>x.key==="en").files.find(x=>baseName(x.label)===label);
  if(f)return storedBlob(CLONE_MODELS.find(x=>x.key==="en"),f);
  const rec=await idbGet("modelFiles","en/"+label).catch(()=>null);
  return rec&&rec.blob?rec.blob:null;};
 if(!window.QwenEn.getPreset()&&window.QwenEnPreset)window.QwenEn.setPreset(window.QwenEnPreset);
 if(!window.QwenEn.getPreset())throw new Error("內置英文聲線 preset 未能載入，請重新整理頁面再試。");
 const textEl=$("enGenText");
 const text=textEl&&textEl.value.trim()?textEl.value.trim():
  "Dear passengers, on behalf of Kowloon Motor Bus Company, I would like to welcome you on board our route number 16 to Lam Tin, Kwong Tin Estate.";
 ui.set(1,2,0,"英文瀏覽器生成開始（WebGPU 優先，否則 WASM）");
 const r=await window.QwenEn.generate(text,getFile,t=>ui.set(1,2,0.5,t));
 const url=URL.createObjectURL(r.blob);
 const box=$("enGenResult");if(box){box.textContent="";
  const audio=document.createElement("audio");audio.controls=true;audio.src=url;box.appendChild(audio);
  const a=document.createElement("a");a.href=url;a.download="en-welcome-browser.wav";
  a.textContent="下載生成音檔";box.appendChild(a);}
 ui.set(2,2,1,"英文生成完成：音訊 "+r.duration.toFixed(1)+" 秒，用時 "+r.seconds.toFixed(0)+" 秒。");
 status("英文瀏覽器生成完成。");}
async function cantoneseBlob(text,onProgress,priority){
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
 btn.disabled=true;const old=btn.textContent;btn.textContent="生成中";
 try{const r=await cantoneseBlob(it.yue,t=>status(it.label+" 廣東話："+t));
  if(playingAudio)playingAudio.pause();
  playingAudio=new Audio(URL.createObjectURL(r.blob));
  await playingAudio.play();
  status(it.label+" 廣東話"+(r.cached?"已由本機快取播放。":"生成完成並播放，已保存於本機。"));}
 catch(e){status("廣東話生成未完成："+e.message);}
 finally{btn.disabled=false;btn.textContent=old;}}
async function generateCantonese(ui){
 const textEl=$("yueGenText");
 const text=textEl&&textEl.value.trim()?textEl.value.trim():
  "各位乘客，歡迎乘搭九龍巴士公司十六線。本班車將由旺角柏景灣開往藍田廣田邨。中途將有廣播，提示各位乘客落車。祝各位旅途愉快。";
 ui.set(1,2,0,"廣東話瀏覽器生成開始（WebGPU 優先，否則 WASM）");
 const r=await cantoneseBlob(text,t=>ui.set(1,2,0.5,t));
 const url=URL.createObjectURL(r.blob);
 const box=$("yueGenResult");if(box){box.textContent="";
  const audio=document.createElement("audio");audio.controls=true;audio.src=url;box.appendChild(audio);
  const a=document.createElement("a");a.href=url;a.download="yue-welcome-browser.wav";
  a.textContent="下載生成音檔";box.appendChild(a);}
 ui.set(2,2,1,"廣東話生成完成"+(r.cached?"（本機快取）":"")+
  (r.duration?"：音訊 "+r.duration.toFixed(1)+" 秒":"")+
  (r.seconds?"，用時 "+r.seconds.toFixed(0)+" 秒":"")+"。");
 status("廣東話瀏覽器生成完成。");}
async function mandarinBlob(text,onProgress,priority){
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
 btn.disabled=true;const old=btn.textContent;btn.textContent="生成中";
 try{const r=await mandarinBlob(it.zh,t=>status(it.label+" 普通話："+t));
  if(playingAudio)playingAudio.pause();
  playingAudio=new Audio(URL.createObjectURL(r.blob));
  await playingAudio.play();
  status(it.label+" 普通話"+(r.cached?"已由本機快取播放。":"生成完成並播放，已保存於本機。"));}
 catch(e){status("普通話生成未完成："+e.message);}
 finally{btn.disabled=false;btn.textContent=old;}}
async function generateMandarin(ui){
 const textEl=$("zhGenText");
 const text=textEl&&textEl.value.trim()?textEl.value.trim():
  "各位乘客，欢迎乘坐九龙巴士公司十六线。本班车将由旺角柏景湾开往蓝田广田邨。中途将有广播，提示各位乘客下车。祝各位旅途愉快。";
 ui.set(1,2,0,"普通話瀏覽器生成開始（ONNX Runtime Web WASM）");
 const r=await mandarinBlob(text,t=>ui.set(1,2,0.5,t));
 const url=URL.createObjectURL(r.blob);
 const box=$("zhGenResult");if(box){box.textContent="";
  const audio=document.createElement("audio");audio.controls=true;audio.src=url;box.appendChild(audio);
  const a=document.createElement("a");a.href=url;a.download="zh-welcome-browser.wav";
  a.textContent="下載生成音檔";box.appendChild(a);}
 ui.set(2,2,1,"普通話生成完成：音訊 "+(r.duration?r.duration.toFixed(1):"?")+" 秒"+(r.cached?"（本機快取）":"，用時 "+r.seconds.toFixed(0)+" 秒")+"。");
 status("普通話瀏覽器生成完成。");}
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
  det.appendChild(dp);card.appendChild(det);
  const prog=document.createElement("progress");prog.max=100;prog.value=sc.n===m.files.length?100:0;
  prog.className="clone-progress";card.appendChild(prog);
  const progText=document.createElement("div");progText.className="status clone-progress-text";
  progText.textContent=sc.n===m.files.length?"下載進度：已齊全（100%），之後由本機讀取。":"";
  card.appendChild(progText);
  const ui={set(idx,total,frac,text){
   prog.value=Math.round(((idx-1)+Math.max(0,Math.min(1,frac)))/total*100);
   progText.textContent="進度：檔案 "+idx+" / "+total+"，整體 "+prog.value+"%。"+text;}};
  const row=document.createElement("div");row.className="model-actions";
  const src=document.createElement("a");src.className="model-action-link";src.href=m.source;src.target="_blank";src.rel="noopener";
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
  const test=document.createElement("button");test.type="button";test.textContent=m.key==="en"?"生成英文歡迎詞":m.key==="yue"?"生成廣東話歡迎詞":m.key==="zh"?"生成普通話歡迎詞":"測試本機推理";
  test.addEventListener("click",()=>{test.disabled=true;
   testInference(m,ui).catch(e=>{status("失敗："+e.message);
    progText.textContent="推理測試未完成："+e.message;}).finally(()=>test.disabled=false);});
  row.appendChild(test);
  const zipBtn=document.createElement("button");zipBtn.type="button";zipBtn.textContent="打包下載 zip";
  zipBtn.title="三語各自一個 zip，方便手機保存後匯入";
  zipBtn.addEventListener("click",()=>{zipBtn.disabled=true;
   downloadModelZip(m,ui).catch(e=>{status("失敗："+e.message);
    progText.textContent="zip 打包未完成："+e.message;}).finally(()=>zipBtn.disabled=false);});
  row.appendChild(zipBtn);
  card.appendChild(row);
  if(m.key==="en"){
   const genBox=document.createElement("div");
   const ta=document.createElement("textarea");ta.id="enGenText";ta.rows=3;ta.style.width="100%";
   ta.value="Dear passengers, on behalf of Kowloon Motor Bus Company, I would like to welcome you on board our route number 16 to Lam Tin, Kwong Tin Estate.";
   genBox.appendChild(ta);
   const grow=document.createElement("div");grow.className="model-actions";
   const genBtn=document.createElement("button");genBtn.type="button";genBtn.textContent="生成英文歡迎詞";
   genBtn.addEventListener("click",()=>{genBtn.disabled=true;
    generateEnglish(ui).catch(e=>{status("失敗："+e.message);
     progText.textContent="英文生成未完成："+e.message;}).finally(()=>genBtn.disabled=false);});
   grow.appendChild(genBtn);
   genBox.appendChild(grow);
   const result=document.createElement("div");result.id="enGenResult";genBox.appendChild(result);
   card.appendChild(genBox);}
  if(m.key==="yue"){
   const genBox=document.createElement("div");
   const ta=document.createElement("textarea");ta.id="yueGenText";ta.rows=3;ta.style.width="100%";
   ta.value="各位乘客，歡迎乘搭九龍巴士公司十六線。本班車將由旺角柏景灣開往藍田廣田邨。中途將有廣播，提示各位乘客落車。祝各位旅途愉快。";
   genBox.appendChild(ta);
   const grow=document.createElement("div");grow.className="model-actions";
   const genBtn=document.createElement("button");genBtn.type="button";genBtn.textContent="生成廣東話歡迎詞";
   genBtn.addEventListener("click",()=>{genBtn.disabled=true;
    generateCantonese(ui).catch(e=>{status("失敗："+e.message);
     progText.textContent="廣東話生成未完成："+e.message;}).finally(()=>genBtn.disabled=false);});
   grow.appendChild(genBtn);
   genBox.appendChild(grow);
   const result=document.createElement("div");result.id="yueGenResult";genBox.appendChild(result);
   card.appendChild(genBox);}
  if(m.key==="zh"){
   const genBox=document.createElement("div");
   const ta=document.createElement("textarea");ta.id="zhGenText";ta.rows=3;ta.style.width="100%";
   ta.value="各位乘客，欢迎乘坐九龙巴士公司十六线。本班车将由旺角柏景湾开往蓝田广田邨。中途将有广播，提示各位乘客下车。祝各位旅途愉快。";
   genBox.appendChild(ta);
   const grow=document.createElement("div");grow.className="model-actions";
   const genBtn=document.createElement("button");genBtn.type="button";genBtn.textContent="生成普通話歡迎詞";
   genBtn.addEventListener("click",()=>{genBtn.disabled=true;
    generateMandarin(ui).catch(e=>{status("失敗："+e.message);
     progText.textContent="普通話生成未完成："+e.message;}).finally(()=>genBtn.disabled=false);});
   grow.appendChild(genBtn);genBox.appendChild(grow);
   const result=document.createElement("div");result.id="zhGenResult";genBox.appendChild(result);
   card.appendChild(genBox);}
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
 if(pregenerating){pregenerateAgain=true;return;}
 /* 上次生成期間頁面被系統重載：唔自動再預生成，避免崩潰循環；
    已生成音檔喺快取，按「提前全部生成」可續跑未完成項目 */
 try{if(localStorage.getItem("rmg-announce-generating")&&reason!=="manual"){
  localStorage.removeItem("rmg-announce-generating");
  status("上次生成期間頁面被系統重載，已暫停自動預生成避免重複崩潰。已完成音檔已保存，按「提前全部生成」可續跑。");
  return;}}catch(e){}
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
  const p=$("voiceProgress");if(p){p.hidden=false;p.value=0;p.max=100;}
  renderPlayers();
  /* 按行程次序逐項三語預生成：歡迎詞廣英普齊全先，
     再下一站三語，動態屏一開播就連貫，唔係生成晒
     全線廣東話先輪到英文 */
  const langInfo={yue:["廣東話",cantoneseBlob],en:["英文",englishBlob],zh:["普通話",mandarinBlob]};
  const stat={};for(const lang of["yue","en","zh"]){
   const model=CLONE_MODELS.find(m=>m.key===lang);
   stat[lang]={ready:counts[lang].n>=model.files.length,done:0,cached:0,failed:0};}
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
    try{const r=await fn(it[lang],t=>status(name+"預生成 "+(i+1)+" / "+list.length+" "+it.label+"："+t),"low");
     st.done++;if(r.cached)st.cached++;}
    catch(e){st.failed++;status(name+"預生成未完成（"+it.label+"）："+e.message);}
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
  if(pregenerateAgain){pregenerateAgain=false;pregenerate("again");}}}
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
 const my=++trilingualToken;
 const old=btn.textContent;btn.disabled=true;btn.setAttribute("aria-busy","true");
 try{
  status(it.label+"：備妥廣東話、英文、普通話後連續播放");
  const parts=[["yue","廣東話",cantoneseBlob],["en","英文",englishBlob],["zh","普通話",mandarinBlob]];
  const blobs=[];
  for(const[lang,name,fn]of parts){
   const r=await fn(it[lang],t=>status(it.label+" "+name+"："+t));
   blobs.push(r.blob);}
  if(my!==trilingualToken)return;
  if(!playingAudio){playingAudio=new Audio();try{playingAudio.playsInline=true;}catch(e){}}
  for(let i=0;i<blobs.length;i++){
   if(my!==trilingualToken)return;
   if(i)await new Promise(r=>setTimeout(r,350));
   const url=URL.createObjectURL(blobs[i]);
   playingAudio.src=url;
   status(it.label+"：連續播放"+parts[i][1]+"（"+(i+1)+" / 3）");
   await new Promise((resolve,reject)=>{
    playingAudio.onended=()=>{URL.revokeObjectURL(url);resolve();};
    playingAudio.onerror=()=>{URL.revokeObjectURL(url);resolve();};
    const pr=playingAudio.play();
    if(pr&&pr.catch)pr.catch(reject);});}
  status(it.label+"：廣東話、英文、普通話連續播放完成。");
 }catch(e){status(it.label+" 連續播放未完成："+e.message);}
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
window.__announceBlob=(lang,text,onProgress,priority)=>
 lang==="yue"?cantoneseBlob(text,onProgress,priority)
 :lang==="zh"?mandarinBlob(text,onProgress,priority)
 :englishBlob(text,onProgress,priority);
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
