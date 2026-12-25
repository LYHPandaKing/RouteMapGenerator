/* 隱藏報站生成：本地固定聲線（非克隆）。克隆模型權重未公開託管，
   參考錄音未公開，暫未能於瀏覽器運行，介面如實標示。 */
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
 const res=await fetch(f.url);if(!res.ok)throw new Error(f.label+"下載失敗 HTTP "+res.status);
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
document.addEventListener("DOMContentLoaded",()=>{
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
