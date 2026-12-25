/* 隱藏報站生成：網站只作中介，三個指定模型由用家裝置向官方來源下載。 */
(function(){
"use strict";
const $=id=>document.getElementById(id);
const CACHE="announce-voice-v1";
const FILES=[
{key:"yueModel",label:"廣東話模型",url:"https://huggingface.co/csukuangfj/vits-cantonese-hf-xiaomaiiwn/resolve/main/vits-cantonese-hf-xiaomaiiwn.onnx"},
{key:"yueLexicon",label:"粵語詞典",url:"https://huggingface.co/csukuangfj/vits-cantonese-hf-xiaomaiiwn/resolve/main/lexicon.txt"},
{key:"yueTokens",label:"粵語音素表",url:"https://huggingface.co/csukuangfj/vits-cantonese-hf-xiaomaiiwn/resolve/main/tokens.txt"},
{key:"enModel",label:"英文模型",url:"https://huggingface.co/Xenova/mms-tts-eng/resolve/main/onnx/model_quantized.onnx"},
{key:"enVocab",label:"英文詞彙表",url:"https://huggingface.co/Xenova/mms-tts-eng/resolve/main/vocab.json"}];
const SUPP={"灣":["w","a","ː","n","˥"]};
let buffers={},sessions={},ready=false,queue=[],audio={};
function status(t){const e=$("voiceStatus");if(e)e.textContent=t;}
function fmt(b){return (b/1048576).toFixed(1)+" MB";}
async function fetchCached(f){
 const cache=await caches.open(CACHE);const hit=await cache.match(f.url);
 if(hit){status(f.label+"：使用快取");return await hit.arrayBuffer();}
 let res;try{res=await fetch(f.url);}catch(e){throw new Error(f.label+" 無法由瀏覽器直接下載，請經官方來源手動下載至本機。");}if(!res.ok)throw new Error(f.label+"下載失敗 HTTP "+res.status);
 const total=+res.headers.get("content-length")||0,reader=res.body.getReader(),chunks=[];let got=0;
 for(;;){const{done,value}=await reader.read();if(done)break;chunks.push(value);got+=value.length;
  status("下載"+f.label+"："+fmt(got)+(total?" / "+fmt(total):""));
  const p=$("voiceProgress");if(p&&total){p.hidden=false;p.value=Math.round(got/total*100);}}
 const buf=new Uint8Array(got);let o=0;for(const c of chunks){buf.set(c,o);o+=c.length;}
 await cache.put(f.url,new Response(buf.buffer));return buf.buffer;}
function loadScript(src){return new Promise((res,rej)=>{const s=document.createElement("script");
 s.src=src;s.onload=res;s.onerror=()=>rej(new Error("推理引擎載入失敗"));document.head.appendChild(s);});}
async function enable(){
 if(!$("voiceConsent").checked){status("請先勾選同意聲明。");return;}
 $("voiceEnable").disabled=true;
 try{
  if(!window.ort)await loadScript("https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/ort.min.js");
  for(const f of FILES)buffers[f.key]=await fetchCached(f);
  ort.env.wasm.wasmPaths="https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/";
  ort.env.wasm.numThreads=window.crossOriginIsolated?Math.min(4,navigator.hardwareConcurrency||1):1;
  for(const[k,b]of[["yue","yueModel"],["en","enModel"]]){
   try{sessions[k]=await ort.InferenceSession.create(buffers[b],{executionProviders:["webgpu"]});}
   catch(e){sessions[k]=await ort.InferenceSession.create(buffers[b],{executionProviders:["wasm"]});}}
  ready=true;$("voiceQueue").disabled=false;
  status("模型已就緒。廣東話及英文為本地固定聲線；普通話使用裝置內置聲線。三者均非克隆聲線。");
  renderPlayers();
 }catch(e){status("失敗："+e.message);$("voiceEnable").disabled=false;}}
function parseYue(){const tokens={},lex={};
 for(const line of new TextDecoder().decode(buffers.yueTokens).split("\n")){
  const i=line.lastIndexOf(" ");if(i>0)tokens[line.slice(0,i)]=+line.slice(i+1);}
 for(const line of new TextDecoder().decode(buffers.yueLexicon).split("\n")){
  const p=line.split(" ");if(p.length>1&&p[1])lex[p[0]]=p.slice(1);}
 Object.assign(lex,SUPP);return{tokens,lex};}
async function synthYue(text){const{tokens,lex}=parseYue(),ids=[],missing=[];
 for(const ch of text){if(lex[ch]){for(const t of lex[ch])if(t in tokens)ids.push(tokens[t]);}
  else if(ch in tokens)ids.push(tokens[ch]);
  else if(!"，。！？、；：「」『』（） ".includes(ch))missing.push(ch);}
 if(missing.length)status("詞典缺讀音，已略過："+missing.join("、"));
 const seq=[0];for(const id of ids)seq.push(id,0);
 const out=await sessions.yue.run({
  x:new ort.Tensor("int64",BigInt64Array.from(seq.map(BigInt)),[1,seq.length]),
  x_length:new ort.Tensor("int64",BigInt64Array.from([BigInt(seq.length)]),[1]),
  noise_scale:new ort.Tensor("float32",Float32Array.from([0.667]),[1]),
  length_scale:new ort.Tensor("float32",Float32Array.from([1.0]),[1]),
  noise_scale_w:new ort.Tensor("float32",Float32Array.from([0.8]),[1])});
 return{samples:out.y.data,sampleRate:22050};}
async function synthEn(text){const vocab=JSON.parse(new TextDecoder().decode(buffers.enVocab));
 const blank=vocab["_"],seq=[blank];
 for(const ch of text.toLowerCase())if(ch in vocab)seq.push(vocab[ch],blank);
 const out=await sessions.en.run({
  input_ids:new ort.Tensor("int64",BigInt64Array.from(seq.map(BigInt)),[1,seq.length]),
  attention_mask:new ort.Tensor("int64",BigInt64Array.from(seq.map(()=>1n)),[1,seq.length])});
 return{samples:out.waveform.data,sampleRate:16000};}
function wavUrl(part){const n=part.samples.length,buf=new ArrayBuffer(44+n*2),v=new DataView(buf);
 const ws=(o,s)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i));};
 ws(0,"RIFF");v.setUint32(4,36+n*2,true);ws(8,"WAVEfmt ");v.setUint32(16,16,true);
 v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,part.sampleRate,true);
 v.setUint32(28,part.sampleRate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);
 ws(36,"data");v.setUint32(40,n*2,true);
 for(let i=0;i<n;i++){const s=Math.max(-1,Math.min(1,part.samples[i]));
  v.setInt16(44+i*2,s<0?s*0x8000:s*0x7fff,true);}
 return URL.createObjectURL(new Blob([buf],{type:"audio/wav"}));}
function items(){return typeof window.__announceItems==="function"?window.__announceItems():[];}
async function generateOne(idx,lang){
 const it=items()[idx];if(!it)return;
 if(lang==="zh"){const u=new SpeechSynthesisUtterance(it.zh);u.lang="zh-CN";
  speechSynthesis.cancel();speechSynthesis.speak(u);return;}
 if(!ready){status("請先同意並下載模型。");return;}
 const key=idx+"-"+lang;
 if(!audio[key]){status("生成中："+it.label);
  audio[key]=wavUrl(lang==="yue"?await synthYue(it.yue):await synthEn(it.en));}
 const a=new Audio(audio[key]);a.play();status("播放："+it.label);}
async function queueAll(){
 if(!ready){status("請先同意並下載模型。");return;}
 $("voiceQueue").disabled=true;const list=items();let done=0,total=list.length*2;
 for(let i=0;i<list.length;i++)for(const lang of["yue","en"]){
  const key=i+"-"+lang;
  if(!audio[key])audio[key]=wavUrl(lang==="yue"?await synthYue(list[i].yue):await synthEn(list[i].en));
  done++;status("提前生成排隊："+done+" / "+total+"（廣東話及英文；普通話即時以裝置聲線播放）");
  const p=$("voiceProgress");if(p){p.hidden=false;p.value=Math.round(done/total*100);}}
 status("提前生成完成，可逐站播放。");$("voiceQueue").disabled=false;renderPlayers();}
function renderPlayers(){const box=$("voicePlayers");if(!box)return;box.textContent="";
 items().forEach((it,idx)=>{const row=document.createElement("div");row.className="row";
  const lab=document.createElement("span");lab.textContent=(idx+1)+". "+it.label;row.appendChild(lab);
  for(const[lang,name]of[["yue","廣東話"],["en","English"],["zh","普通話"]]){
   const b=document.createElement("button");b.type="button";b.textContent=name;
   b.addEventListener("click",()=>generateOne(idx,lang).catch(e=>status("失敗："+e.message)));
   row.appendChild(b);}
  box.appendChild(row);});}
const CLONE_CACHE="announce-clone-models-v1";
const CLONE_MODELS=[
{key:"yue",name:"廣東話 JyutVoice v14",size:"ONNX 子集約 451 MB；運行約需 1.5–2 GB RAM",source:"https://huggingface.co/hon9kon9ize/JyutVoice",licence:"自家權重只限研究用途，其他用途須聯絡作者",params:"v10 基準；分段及粵拼讀音覆寫；v14 後製 pitch×0.97、lowshelf 250Hz +1.75dB、highshelf 2.2kHz −1.75dB、loudnorm −16 LUFS",state:"已有 ONNX 圖，瀏覽器完整推理管線整合中；現時不會假裝可即時克隆生成。",files:["onnx_models/text_encoder.onnx","onnx_models/flow_duration_sampler.onnx","onnx_models/prosody_sampler.onnx","onnx_models/manifest.json","pretrained_models/campplus.onnx","pretrained_models/flow_decoder_estimator.onnx","pretrained_models/flow_spk_affine.onnx","pretrained_models/hift.onnx"].map(p=>({label:p,url:"https://huggingface.co/hon9kon9ize/JyutVoice/resolve/main/"+p}))},
{key:"en",name:"英文 Qwen3-TTS v3 基準",size:"官方權重約 2.52 GB",source:"https://huggingface.co/Qwen/Qwen3-TTS-12Hz-0.6B-Base",licence:"Apache-2.0",params:"整段一次生成；temperature 0.7；seed 20261225；atempo 0.90；pitch×1.06；loudnorm −16 LUFS",state:"官方為 safetensors，未有官方瀏覽器 ONNX/WebGPU 推理格式；第三方 ONNX 匯出未採用。下載供本機工具使用，手機瀏覽器暫不能直接運行。",files:["config.json","generation_config.json","merges.txt","model.safetensors","preprocessor_config.json","speech_tokenizer/config.json","speech_tokenizer/configuration.json","speech_tokenizer/model.safetensors","speech_tokenizer/preprocessor_config.json","tokenizer_config.json","vocab.json"].map(p=>({label:p,url:"https://huggingface.co/Qwen/Qwen3-TTS-12Hz-0.6B-Base/resolve/main/"+p}))},
{key:"zh",name:"普通話 ZipVoice Distill INT8",size:"模型約 109 MB＋vocos 約 54 MB",source:"https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models",licence:"按 sherpa-onnx 及 ZipVoice 發布條款",params:"num_steps 4；speed 1.0；v1 為基準，第三句連讀取 v3 做法；句間停頓 0.45 秒",state:"已有 ONNX 及 sherpa-onnx WASM 路線，瀏覽器整合及參考錄音前處理驗證中；GitHub 官方下載未提供跨來源許可，瀏覽器直接快取可能被阻，可經官方來源手動下載。現時不會假裝可即時克隆生成。",files:[{label:"sherpa-onnx-zipvoice-distill-int8-zh-en-emilia.tar.bz2",url:"https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/sherpa-onnx-zipvoice-distill-int8-zh-en-emilia.tar.bz2"},{label:"vocos_24khz.onnx",url:"https://github.com/k2-fsa/sherpa-onnx/releases/download/vocoder-models/vocos_24khz.onnx"}]}];
function cloneStatus(t){status(t);}
async function cachedCount(m){const c=await caches.open(CLONE_CACHE);let n=0;
 for(const f of m.files)if(await c.match(f.url))n++;return n;}
async function downloadClone(m){
 if(!$("voiceConsent").checked){cloneStatus("請先勾選同意聲明。");return;}
 const cache=await caches.open(CLONE_CACHE);
 for(const f of m.files){
  if(await cache.match(f.url)){cloneStatus(m.name+"：已快取 "+f.label);continue;}
  cloneStatus("由官方來源下載至本機："+f.label);
  let res;try{res=await fetch(f.url);}catch(e){throw new Error(f.label+" 無法由瀏覽器直接下載，請經官方來源手動下載至本機。");}if(!res.ok)throw new Error(f.label+" 下載失敗 HTTP "+res.status);
  const total=+res.headers.get("content-length")||0,clone=res.clone(),reader=res.body.getReader();let got=0;
  const put=cache.put(f.url,clone);
  for(;;){const{done,value}=await reader.read();if(done)break;got+=value.length;
   cloneStatus("下載 "+f.label+"："+fmt(got)+(total?" / "+fmt(total):""));
   const p=$("voiceProgress");if(p&&total){p.hidden=false;p.value=Math.round(got/total*100);}}
  await put;}
 cloneStatus(m.name+" 已下載並快取於本機。"+m.state);renderCloneModels();}
function idb(){return new Promise((res,rej)=>{const r=indexedDB.open("announce-voice-local",1);
 r.onupgradeneeded=()=>r.result.createObjectStore("refs");r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});}
async function saveRef(key,file,text){const db=await idb();await new Promise((res,rej)=>{
 const tx=db.transaction("refs","readwrite");tx.objectStore("refs").put({file,text},key);
 tx.oncomplete=res;tx.onerror=()=>rej(tx.error);});}
async function renderCloneModels(){const box=$("cloneModels");if(!box)return;box.textContent="";
 const info=document.createElement("p");info.className="hint";
 let storage="";try{const e=await navigator.storage.estimate();
  if(e.quota)storage="；瀏覽器儲存配額約 "+fmt(e.quota)+"，已用約 "+fmt(e.usage||0);}catch(e){}
 info.textContent="裝置檢查：WebGPU "+(navigator.gpu?"可用":"未偵測到")+
  (navigator.deviceMemory?"；裝置記憶體約 "+navigator.deviceMemory+" GB":"；瀏覽器未提供裝置記憶體數字")+storage+"。";
 box.appendChild(info);
 for(const m of CLONE_MODELS){const card=document.createElement("div");
  const h=document.createElement("h4");h.textContent=m.name;card.appendChild(h);
  const p=document.createElement("p");p.className="hint";
  const n=await cachedCount(m);
  p.textContent=m.size+"。授權："+m.licence+"。預調參數："+m.params+"。狀態："+m.state+
   " 本機快取："+n+" / "+m.files.length+" 個檔案。";card.appendChild(p);
  const row=document.createElement("div");row.className="row";
  const src=document.createElement("a");src.href=m.source;src.target="_blank";src.rel="noopener";
  src.textContent="官方來源";row.appendChild(src);
  const dl=document.createElement("button");dl.type="button";dl.textContent="下載至本機";
  dl.addEventListener("click",()=>downloadClone(m).catch(e=>cloneStatus("失敗："+e.message)));row.appendChild(dl);
  const clear=document.createElement("button");clear.type="button";clear.textContent="清除此模型";
  clear.addEventListener("click",async()=>{const c=await caches.open(CLONE_CACHE);
   for(const f of m.files)await c.delete(f.url);cloneStatus(m.name+" 本機快取已清除。");renderCloneModels();});
  row.appendChild(clear);card.appendChild(row);
  const ref=document.createElement("input");ref.type="file";ref.accept="audio/*";
  ref.setAttribute("aria-label",m.name+"參考錄音");card.appendChild(ref);
  const tx=document.createElement("input");tx.type="text";tx.placeholder="參考錄音文字稿（只存本機）";
  tx.setAttribute("aria-label",m.name+"參考文字稿");card.appendChild(tx);
  const save=document.createElement("button");save.type="button";save.textContent="保存參考至本機";
  save.addEventListener("click",async()=>{if(!ref.files[0]){cloneStatus("請先選擇參考錄音。");return;}
   await saveRef(m.key,ref.files[0],tx.value);cloneStatus(m.name+" 參考錄音已保存於本機，未有上傳。");});
  card.appendChild(save);box.appendChild(card);}}
function exportPresets(){const data={version:1,architecture:"models downloaded by user device from official sources; website provides presets only",
 models:CLONE_MODELS.map(m=>({key:m.key,name:m.name,source:m.source,size:m.size,licence:m.licence,params:m.params,state:m.state,files:m.files}))};
 const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
 a.download="announce-voice-presets.json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}
document.addEventListener("DOMContentLoaded",()=>{
 renderCloneModels();
 const pe=$("voicePresetExport");if(pe)pe.addEventListener("click",exportPresets);
 if(!$("voiceEnable"))return;
 $("voiceEnable").addEventListener("click",enable);
 $("voiceQueue").addEventListener("click",()=>queueAll().catch(e=>{status("失敗："+e.message);$("voiceQueue").disabled=false;}));
 $("voiceClear").addEventListener("click",async()=>{await caches.delete(CACHE);
  ready=false;sessions={};buffers={};audio={};$("voiceQueue").disabled=true;
  $("voiceEnable").disabled=false;status("模型快取已清除。");});
 const obs=new MutationObserver(()=>{if(!$("announceCard").hidden)renderPlayers();});
 obs.observe($("announceCard"),{attributes:true,attributeFilter:["hidden"]});
});
})();
