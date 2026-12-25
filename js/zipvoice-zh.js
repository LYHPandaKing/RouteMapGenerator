/* 普通話 ZipVoice Distill INT8 瀏覽器生成（隱藏報站）。
   管線按 sherpa-onnx ZipVoice 實作以 ONNX Runtime Web 重現：
   lexicon 最長匹配分詞（拼音 token）→ encoder text_condition →
   flow-matching decoder Euler 4 步（t_shift 0.5、guidance 1.0）→
   vocos_24khz mel→mag/cos/sin → ISTFT。參考聲線用內置 preset 的
   mel 特徵（feat_scale 0.1），不公開原錄音。模型檔由用家裝置下載
   tar.bz2＋vocos 後於本機解壓讀取，網站不託管權重。
   基準（Lo 定）：num_steps 4、speed 1.0、v1 逐句生成、句間停頓
   0.45 秒；第三句「中途将有广播」連讀（v3 做法，去逗號連讀）。 */
(function(){
"use strict";
const HF="https://huggingface.co/bagusindrawanhardi/dreamwhisper-models/resolve/main/";
const FILES=[
 {label:"sherpa-onnx-zipvoice-distill-int8-zh-en-emilia.tar.bz2",
  url:HF+"sherpa-onnx-zipvoice-distill-int8-zh-en-emilia.tar.bz2",
  urls:[HF+"sherpa-onnx-zipvoice-distill-int8-zh-en-emilia.tar.bz2",
   "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/sherpa-onnx-zipvoice-distill-int8-zh-en-emilia.tar.bz2"]},
 {label:"vocos_24khz.onnx",url:HF+"vocos_24khz.onnx",
  urls:[HF+"vocos_24khz.onnx",
   "https://github.com/k2-fsa/sherpa-onnx/releases/download/vocoder-models/vocos_24khz.onnx"]}];
const PARAMS={numSteps:4,speed:1.0,tShift:0.5,guidanceScale:1.0,featScale:0.1,
 targetRms:0.1,sentenceGap:0.45,sampleRate:24000};
let ort=null,sessions=null,lexicon=null,token2id=null,maxPhrase=0,presetMel=null,loading=null;

async function loadOrt(){if(ort)return ort;ort=await window.OrtLoader.load();return ort;}
async function fetchFirst(file){
 let last=null;
 for(const u of (file.urls||[file.url])){
  try{const r=await fetch(u);if(!r.ok)throw new Error("HTTP "+r.status);
   return await r.blob();}catch(e){last=e;}}
 throw new Error("未能下載 "+file.label+"（"+(last?last.message:"")+"）");}
async function getBlob(label,getFile){
 if(getFile){const b=await getFile(label);if(b)return b;}
 const f=FILES.find(x=>x.label===label);
 if(f)return fetchFirst(f);
 throw new Error("本機未有 "+label+"，請先下載普通話模型或匯入 zip。");}
/* tar.bz2：以 seek-bzip（純 JS bzip2 解壓）解壓後解析 tar，只取所需四檔，
   espeak-ng-data 不需要（普通話用 lexicon 分詞，英文段以字母拼音近似）。 */
async function untarBz2(blob,progress){
 progress("解壓普通話模型 tar.bz2（約 109 MB，首次需時）");
 const buf=new Uint8Array(await blob.arrayBuffer());
 let Bunzip=null;
 for(const src of ["https://cdn.jsdelivr.net/npm/@openpgp/seek-bzip@1.0.5/+esm",
                   "https://cdn.jsdelivr.net/npm/seek-bzip@2.0.0/+esm"]){
  try{const mod=await import(src);Bunzip=mod.default||mod;
   if(Bunzip&&typeof Bunzip.decode==="function")break;Bunzip=null;}
  catch(e){Bunzip=null;}}
 if(!Bunzip)throw new Error("未能載入 bzip2 解壓元件，請檢查網絡後再試。");
 const tar=Bunzip.decode(buf);
 const want={"encoder.int8.onnx":1,"decoder.int8.onnx":1,"tokens.txt":1,"lexicon.txt":1};
 const out={};const dec=new TextDecoder();
 for(let off=0;off+512<=tar.length;){
  const name=dec.decode(tar.subarray(off,off+100)).replace(/\0.*$/,"");
  if(!name)break;
  const size=parseInt(dec.decode(tar.subarray(off+124,off+136)).replace(/[^0-7]/g,""),8)||0;
  const base=name.split("/").pop();
  if(want[base]&&size>0)out[base]=tar.slice(off+512,off+512+size);
  off+=512+Math.ceil(size/512)*512;}
 for(const k of Object.keys(want))
  if(!out[k])throw new Error("模型 tar 內欠缺 "+k+"，請重新下載普通話模型。");
 return out;}
function parseLexicon(lexText,tokText){
 lexicon=new Map();token2id=new Map();maxPhrase=0;
 for(const line of tokText.split(/\r?\n/)){
  const p=line.split("\t");if(p.length===2)token2id.set(p[0],+p[1]);}
 for(const line of lexText.split(/\r?\n/)){
  const p=line.trim().split(/\s+/);if(p.length<2)continue;
  lexicon.set(p[0],p.slice(1));if(p[0].length>maxPhrase)maxPhrase=p[0].length;}}
const PUNCT={"，":",","。":".","：":",","；":";","？":"?","！":"!","、":",",
 "“":'"',"”":'"',"‘":"'","’":"'","（":"(","）":")","…":".","·":","};
/* 路線字母後綴等英文段：以拼音近似讀字母名（無 espeak 時的後備）。 */
const LETTER={a:["y0","ei1"],b:["b0","i4"],c:["x0","i1"],d:["d0","i4"],e:["y0","i4"],
 f:["ai1","f0","u5"],g:["j0","i4"],h:["ai1","ch0","i5"],i:["ai1"],j:["j0","ei1"],
 k:["k0","ei1"],l:["ai1","l0","u5"],m:["ai1","m0","u5"],n:["en1"],o:["ou1"],
 p:["p0","i4"],q:["k0","iu1"],r:["a1"],s:["ai1","s0","i5"],t:["t0","i4"],
 u:["y0","u1"],v:["w0","ei1"],w:["d0","a4","b0","u5","l0","iu5"],x:["ai1","k0","s0","i5"],
 y:["w0","ai1"],z:["z0","ei1"]};
const DIGIT={"0":"零","1":"一","2":"二","3":"三","4":"四","5":"五","6":"六","7":"七","8":"八","9":"九"};
function tokenize(text){
 const ids=[];let i=0;const s=String(text||"");
 while(i<s.length){
  const c=s[i];
  if(PUNCT[c]){ids.push(token2id.get(PUNCT[c]));i++;continue;}
  if(/\s/.test(c)){i++;continue;}
  if(/[0-9]/.test(c)){const t=lexicon.get(DIGIT[c]);
   if(t)for(const x of t)ids.push(token2id.get(x));i++;continue;}
  if(/[A-Za-z]/.test(c)){let j=i;while(j<s.length&&/[A-Za-z]/.test(s[j]))j++;
   for(const ch of s.slice(i,j).toLowerCase())
    for(const x of (LETTER[ch]||[]))if(token2id.has(x))ids.push(token2id.get(x));
   i=j;continue;}
  if(token2id.has(c)&&c.charCodeAt(0)<128){ids.push(token2id.get(c));i++;continue;}
  let matched=false;
  for(let L=Math.min(maxPhrase,s.length-i);L>0;L--){
   const w=s.slice(i,i+L),t=lexicon.get(w);
   if(t){for(const x of t)if(token2id.has(x))ids.push(token2id.get(x));
    i+=L;matched=true;break;}}
  if(!matched)i++;}
 return ids.filter(v=>v!==undefined);}
function presetFeatures(){
 if(presetMel)return presetMel;
 const p=window.ZipVoiceZhPreset;
 if(!p)throw new Error("內置普通話聲線 preset 未能載入，請重新整理頁面再試。");
 const bin=atob(p.melInt8Base64);const mel=new Float32Array(p.frames*p.featDim);
 for(let i=0;i<mel.length;i++){
  let v=bin.charCodeAt(i);if(v>127)v-=256;mel[i]=v*p.quantScale;}
 presetMel={mel,frames:p.frames,promptTokens:p.promptTokens,promptRms:p.promptRms};
 return presetMel;}
async function ensureLoaded(getFile,progress){
 if(sessions)return sessions;
 if(loading)return loading;
 loading=(async()=>{
  const o=await loadOrt();
  const tarBlob=await getBlob(FILES[0].label,getFile);
  const vocBlob=await getBlob(FILES[1].label,getFile);
  const parts=await untarBz2(tarBlob,progress);
  const dec=new TextDecoder();
  parseLexicon(dec.decode(parts["lexicon.txt"]),dec.decode(parts["tokens.txt"]));
  progress("載入 ZipVoice encoder／decoder／vocos（WASM）");
  const opts={executionProviders:o.__eps,graphOptimizationLevel:"all"};
  const enc=await o.InferenceSession.create(parts["encoder.int8.onnx"],opts);
  const decSess=await o.InferenceSession.create(parts["decoder.int8.onnx"],opts);
  const voc=await o.InferenceSession.create(
   new Uint8Array(await vocBlob.arrayBuffer()),opts);
  sessions={enc,dec:decSess,voc};
  return sessions;})().catch(e=>{loading=null;throw e;});
 return loading;}
function fft(re,im,inverse){
 const n=re.length;
 for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;
  if(i<j){[re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]];}}
 for(let len=2;len<=n;len<<=1){
  const ang=(inverse?2:-2)*Math.PI/len,wr=Math.cos(ang),wi=Math.sin(ang);
  for(let i=0;i<n;i+=len){let cwr=1,cwi=0;
   for(let j=0;j<len/2;j++){const ur=re[i+j],ui=im[i+j];
    const vr=re[i+j+len/2]*cwr-im[i+j+len/2]*cwi;
    const vi=re[i+j+len/2]*cwi+im[i+j+len/2]*cwr;
    re[i+j]=ur+vr;im[i+j]=ui+vi;re[i+j+len/2]=ur-vr;im[i+j+len/2]=ui-vi;
    const nwr=cwr*wr-cwi*wi;cwi=cwr*wi+cwi*wr;cwr=nwr;}}}
 if(inverse)for(let i=0;i<n;i++){re[i]/=n;im[i]/=n;}}
/* vocos 輸出 mag／x(cos)／y(sin)（513×T）→ ISTFT（hann、center 裁剪） */
function istft(mag,x,y,frames){
 const N=1024,hop=256,bins=513;
 const win=new Float32Array(N);
 for(let i=0;i<N;i++)win[i]=0.5-0.5*Math.cos(2*Math.PI*i/N);
 const len=(frames-1)*hop+N,out=new Float32Array(len),norm=new Float32Array(len);
 for(let t=0;t<frames;t++){
  const re=new Float64Array(N),im=new Float64Array(N);
  for(let k=0;k<bins;k++){const m=mag[k*frames+t];
   re[k]=m*x[k*frames+t];im[k]=m*y[k*frames+t];
   if(k>0&&k<N/2){re[N-k]=re[k];im[N-k]=-im[k];}}
  fft(re,im,true);
  for(let i=0;i<N;i++){out[t*hop+i]+=re[i]*win[i];norm[t*hop+i]+=win[i]*win[i];}}
 for(let i=0;i<len;i++)if(norm[i]>1e-10)out[i]/=norm[i];
 return out.subarray(N/2,len-N/2);}
/* sherpa silence_scale 0.2 近似：壓縮過長靜音段，保留自然停頓。 */
function trimSilence(a,sr){
 const frame=Math.round(sr*0.01),n=Math.floor(a.length/frame);
 if(!n)return a;
 const rms=new Float32Array(n);
 for(let i=0;i<n;i++){let s=0;for(let j=0;j<frame;j++){const v=a[i*frame+j];s+=v*v;}
  rms[i]=Math.sqrt(s/frame);}
 const peak=Math.max(...rms);if(!peak)return a;
 const thr=Math.max(0.008,peak*0.04);
 const parts=[];let i=0;
 while(i<n){
  if(rms[i]>thr){let j=i;while(j<n&&rms[j]>thr)j++;
   parts.push(a.subarray(i*frame,j*frame));i=j;}
  else{let j=i;while(j<n&&rms[j]<=thr)j++;
   const keep=Math.min(j-i,Math.max(8,Math.round((j-i)*0.2)));
   const start=i+Math.floor(((j-i)-keep)/2);
   parts.push(a.subarray(start*frame,(start+keep)*frame));i=j;}}
 const total=parts.reduce((s,p)=>s+p.length,0),out=new Float32Array(total);
 let off=0;for(const p of parts){out.set(p,off);off+=p.length;}
 return out;}
let rngState=20261225;
function gauss(){ /* Box-Muller，固定種子方便重現 */
 let u=0,v=0;
 const rnd=()=>{rngState|=0;rngState=rngState+0x6D2B79F5|0;
  let t=Math.imul(rngState^rngState>>>15,1|rngState);
  t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
 while(!u)u=rnd();v=rnd();
 return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);}
async function generateSentence(text,progress){
 const o=ort,{enc,dec,voc}=sessions,pre=presetFeatures();
 const tokens=tokenize(text);
 if(!tokens.length)throw new Error("普通話文字未能轉換為拼音 token："+text);
 const tcOut=await enc.run({
  tokens:new o.Tensor("int64",BigInt64Array.from(tokens.map(BigInt)),[1,tokens.length]),
  prompt_tokens:new o.Tensor("int64",
   BigInt64Array.from(pre.promptTokens.map(BigInt)),[1,pre.promptTokens.length]),
  prompt_features_len:new o.Tensor("int64",BigInt64Array.from([BigInt(pre.frames)]),[]),
  speed:new o.Tensor("float32",Float32Array.from([PARAMS.speed]),[])});
 const tc=tcOut[Object.keys(tcOut)[0]];
 const frames=tc.dims[1],dim=100;
 const x=new Float32Array(frames*dim);
 for(let i=0;i<x.length;i++)x[i]=gauss();
 const speech=new Float32Array(frames*dim);
 speech.set(pre.mel.subarray(0,Math.min(pre.mel.length,frames*dim)));
 const steps=PARAMS.numSteps,ts=[];
 for(let i=0;i<=steps;i++){const t=i/steps;
  ts.push(PARAMS.tShift*t/(1+(PARAMS.tShift-1)*t));}
 for(let s=0;s<steps;s++){
  progress("普通話生成中（flow-matching 第 "+(s+1)+" / "+steps+" 步）");
  const out=await dec.run({
   t:new o.Tensor("float32",Float32Array.from([ts[s]]),[]),
   x:new o.Tensor("float32",x,[1,frames,dim]),
   text_condition:tc,
   speech_condition:new o.Tensor("float32",speech,[1,frames,dim]),
   guidance_scale:new o.Tensor("float32",Float32Array.from([PARAMS.guidanceScale]),[])});
  const v=out[Object.keys(out)[0]].data,dt=ts[s+1]-ts[s];
  for(let i=0;i<x.length;i++)x[i]+=v[i]*dt;}
 const keep=frames-pre.frames;
 if(keep<=0)throw new Error("普通話生成幀數不足，請縮短文字再試。");
 const mel=new Float32Array(dim*keep);
 for(let t=0;t<keep;t++)for(let c=0;c<dim;c++)
  mel[c*keep+t]=x[(pre.frames+t)*dim+c]/PARAMS.featScale;
 progress("普通話 vocos 解碼中");
 const vocOut=await voc.run({mels:new o.Tensor("float32",mel,[1,dim,keep])});
 const names=Object.keys(vocOut);
 let audio=istft(vocOut[names[0]].data,vocOut[names[1]].data,
  vocOut[names[2]].data,keep);
 if(pre.promptRms<PARAMS.targetRms&&pre.promptRms>0){
  const g=pre.promptRms/PARAMS.targetRms;
  audio=Float32Array.from(audio,v=>v*g);}
 return trimSilence(audio,PARAMS.sampleRate);}
function splitSentences(text){
 let s=String(text||"").trim();
 s=s.replace(/中途将有广播，/g,"中途将有广播")
    .replace(/中途將有廣播，/g,"中途將有廣播");
 const parts=s.match(/[^。！？!?]+[。！？!?]?/g)||[];
 const out=[];
 for(const p of parts){const t=p.trim();if(!t)continue;
  if(out.length&&t.replace(/[。！？!?]/g,"").length<5)out[out.length-1]+=t;
  else out.push(t);}
 return out.length?out:[s];}
function wavBlob(x,sr){
 const buf=new ArrayBuffer(44+x.length*2),v=new DataView(buf);
 const wstr=(o,s)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i));};
 wstr(0,"RIFF");v.setUint32(4,36+x.length*2,true);wstr(8,"WAVEfmt ");
 v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);
 v.setUint32(24,sr,true);v.setUint32(28,sr*2,true);v.setUint16(32,2,true);
 v.setUint16(34,16,true);wstr(36,"data");v.setUint32(40,x.length*2,true);
 x.forEach((s,i)=>v.setInt16(44+i*2,
  Math.max(-32768,Math.min(32767,Math.round(s*32767))),true));
 return new Blob([buf],{type:"audio/wav"});}
/* generate(text,onProgress[,getFile]) -> {blob,duration,seconds}
   getFile(label)->Blob 可選：由 announce-voice 傳入本機已保存模型；
   未傳入時直接向 FILES 來源下載。 */
async function generate(text,onProgress,getFile){
 const progress=typeof onProgress==="function"?onProgress:()=>{};
 const t0=performance.now();
 rngState=20261225;
 await ensureLoaded(getFile,progress);
 const sentences=splitSentences(text);
 const parts=[],gap=new Float32Array(Math.round(PARAMS.sampleRate*PARAMS.sentenceGap));
 for(let i=0;i<sentences.length;i++){
  progress("普通話逐句生成 "+(i+1)+" / "+sentences.length+"："+sentences[i]);
  parts.push(await generateSentence(sentences[i],progress));
  if(i<sentences.length-1)parts.push(gap);}
 const total=parts.reduce((s,p)=>s+p.length,0),audio=new Float32Array(total);
 let off=0;for(const p of parts){audio.set(p,off);off+=p.length;}
 const seconds=(performance.now()-t0)/1000,duration=audio.length/PARAMS.sampleRate;
 progress("普通話完成：音訊 "+duration.toFixed(1)+" 秒，生成用時 "+
  seconds.toFixed(0)+" 秒");
 return{blob:wavBlob(audio,PARAMS.sampleRate),duration,seconds};}
async function releaseSessions(){
 if(sessions){for(const k of Object.keys(sessions)){
  try{await sessions[k].release();}catch(e){}}sessions=null;}
 loading=null;}
window.ZipVoiceZh={FILES,generate,release:releaseSessions,
 params:"ZipVoice Distill INT8；num_steps 4；speed 1.0；t_shift 0.5；guidance_scale 1.0；feat_scale 0.1；v1 逐句生成、句間停頓 0.45 秒；第三句「中途将有广播」連讀（v3）；參考聲線 preset 已內置",
 PARAMS,splitSentences,
 setPreset:p=>{window.ZipVoiceZhPreset=p;presetMel=null;},
 getPreset:()=>window.ZipVoiceZhPreset||null,
 _tokenizeForTest:(lexText,tokText,text)=>{parseLexicon(lexText,tokText);return tokenize(text);}};
})();
