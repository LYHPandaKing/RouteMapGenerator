/* 廣東話 JyutVoice 瀏覽器克隆生成（隱藏報站）。
   模型：hon9kon9ize/JyutVoice ONNX 子集（自家權重只限研究用途，其他用途須聯絡作者）。
   網站不託管權重：八個檔案由用家裝置向 Hugging Face 下載／本機匯入後讀取
   （OPFS／IndexedDB／Cache API，與 announce-voice.js 相同位置）。
   基準（Lo v14）：v12c 句級分段（長句改用 segmenter.py 詞組分段）、
   pronunciation.py 粵拼分組讀音覆寫、seed 777+k、length_scale 1.10、
   n_timesteps 10、dp_temperature 0.3、dp_pause_temperature 0.6、
   prosody_temperature 0.5、prosody_strength 1.0、max_pause_frames 12、
   max_edge_frames 5；段邊 trim（0.02、留 0.03/0.05 秒）＋35ms raised-cosine
   淡入淡出、句間停頓 0.48 秒、peak normalize 0.89；後製 pitch×0.97
   （formant 一併下移）、lowshelf 250Hz +1.75dB、highshelf 2.2kHz −1.75dB、
   loudnorm −16 LUFS（K 加權近似）。參考聲線 preset 已內置，不公開原錄音；
   preset 含 CAM++ spk embedding 及 flow_spk_affine 條件向量，運行時毋須
   再載入 campplus／affine 兩圖（仍在下載清單內，方便完整匯入匯出）。
   管線（與 JyutVoice onnx_synth／onnx_infer／onnx_backend 相同次序）：
   text_encoder → flow_duration_sampler（cumulative rounding）→ 對齊展開 →
   prosody_sampler → flow_decoder_estimator（cosine t_span、Euler 10 步、
   CFG 0.7、batch 2）→ hift（phase／noise 9 諧波、480 samples/frame、
   clamp 0.99）→ trim_pad_edges。隨機噪聲用本機種子 RNG，數值與
   numpy／torch 原生 RNG 不同，同一 seed 不保證與離線版逐 sample 相同。 */
(function(){
"use strict";
const root=typeof window!=="undefined"?window:globalThis;
const HF="https://huggingface.co/hon9kon9ize/JyutVoice/resolve/main/";
const FILES=["onnx_models/text_encoder.onnx","onnx_models/flow_duration_sampler.onnx",
 "onnx_models/prosody_sampler.onnx","onnx_models/manifest.json",
 "pretrained_models/campplus.onnx","pretrained_models/flow_decoder_estimator.onnx",
 "pretrained_models/flow_spk_affine.onnx","pretrained_models/hift.onnx"]
 .map(p=>({label:p,url:HF+p}));
const PARAMS={seedBase:777,lengthScale:1.10,nTimesteps:10,dpTemperature:0.3,
 dpPauseTemperature:0.6,prosodyTemperature:0.5,prosodyStrength:1.0,
 maxPauseFrames:12,maxEdgeFrames:5,sentencePause:0.48,peak:0.89,
 pitch:0.97,lowShelf:{freq:250,gainDb:1.75},highShelf:{freq:2200,gainDb:-1.75},
 loudnormLufs:-16,sampleRate:24000,hop:480,cfgRate:0.7};
const SYMBOLS=["_","SP","UNK","!","?","…",",",".","'","-","V","a","aa","ae","ah","ai","an","ang","ao","aw","ay","b","c","ch","d","dh","e","eh","ei","en","eng","eo","er","ey","f","g","gw","h","hh","i","ia","ian","iang","iao","ie","ih","in","ing","iong","iou","iu","iy","j","jh","k","kw","l","m","n","ng","o","oe","ong","ou","ow","oy","p","q","r","s","sh","t","th","u","ua","uai","uan","uang","ue","uei","uen","ueng","uh","ui","un","uo","uw","v","van","ve","vn","w","x","y","yu","z","zh"];
const SYMBOL_ID={};SYMBOLS.forEach((s,i)=>SYMBOL_ID[s]=i);
const PUNCT_IDS=new Set(["!","?","…",",",".","'","-"].map(p=>SYMBOL_ID[p]));
const PUNCT_MAP={"：":",","；":",","，":",","。":".","！":"!","？":"?","、":",","·":",","…":"…","（":"'","）":"'","(":"'",")":"'","「":"'","」":"'","—":"-","～":"-","~":"-"};
/* 粵拼韻母 -> [韻腹, 韻尾]（pycantonese parse_jyutping 對照） */
const FINALS={aa:["aa",""],aai:["aa","i"],aau:["aa","u"],aam:["aa","m"],aan:["aa","n"],aang:["aa","ng"],aap:["aa","p"],aat:["aa","t"],aak:["aa","k"],
 ai:["a","i"],au:["a","u"],am:["a","m"],an:["a","n"],ang:["a","ng"],ap:["a","p"],at:["a","t"],ak:["a","k"],
 e:["e",""],ei:["e","i"],eu:["e","u"],em:["e","m"],eng:["e","ng"],ep:["e","p"],ek:["e","k"],
 i:["i",""],iu:["i","u"],im:["i","m"],in:["i","n"],ing:["i","ng"],ip:["i","p"],it:["i","t"],ik:["i","k"],
 o:["o",""],oi:["o","i"],ou:["o","u"],on:["o","n"],ong:["o","ng"],ot:["o","t"],ok:["o","k"],
 u:["u",""],ui:["u","i"],un:["u","n"],ung:["u","ng"],ut:["u","t"],uk:["u","k"],
 oe:["oe",""],oeng:["oe","ng"],oek:["oe","k"],eoi:["eo","i"],eon:["eo","n"],eot:["eo","t"],
 yu:["yu",""],yun:["yu","n"],yut:["yu","t"],m:["m",""],ng:["ng",""]};
const INITIALS=["ng","gw","kw","b","p","m","f","d","t","n","l","g","k","h","w","z","c","s","j"];
function parseSyllable(syl){
 const m=/^([a-z]+)([1-6])$/.exec(syl);if(!m)return null;
 const body=m[1],tone=+m[2];
 if((body==="m"||body==="ng"))return{onset:"",nucleus:body,coda:"",tone};
 for(const ini of[""].concat(INITIALS)){
  if(ini&&!body.startsWith(ini))continue;
  const fin=body.slice(ini.length);
  if((fin==="m"||fin==="ng")&&(ini===""||ini==="h"))
   return{onset:ini,nucleus:fin,coda:"",tone};
  if(ini&&FINALS[fin]&&fin!=="m"&&fin!=="ng")
   return{onset:ini,nucleus:FINALS[fin][0],coda:FINALS[fin][1],tone};
  if(!ini&&FINALS[fin]&&fin!=="m"&&fin!=="ng")
   return{onset:"",nucleus:FINALS[fin][0],coda:FINALS[fin][1],tone};}
 return null;}

/* ---------- segmenter.py 移植（長句詞組分段） ---------- */
const PHRASES=["各位乘客","歡迎乘搭","歡迎乘坐","九龍巴士公司","巴士公司","本班車將由","本班車已到達","本班車已經到達",
 "中途將有","廣播","提示各位乘客","請各位乘客","祝各位旅途愉快","旅途愉快","下一站係","下一站是","下一站",
 "九龍巴士有限公司","城巴有限公司","龍運巴士有限公司","新大嶼山巴士有限公司","有限公司",
 "多謝乘搭","多謝乘坐","轉車站","巴士總站","公共運輸交匯處","運輸交匯處","鐵路站","地鐵站","輕鐵站",
 "醫院","學校","書院","商場","公園","圖書館","體育館","泳池","街市","郵政局","警署","消防局",
 "開往","前往","到達","落車","下車","上車","轉乘","請注意","請小心","車門","即將","已經"]
 .sort((a,b)=>b.length-a.length);
const SUFFIXES=["公共運輸交匯處","運輸交匯處","轉車站","總站","醫院","書院","商場","中心","廣場","大廈","屋苑",
 "邨","站","街","道","路","巷","里","灣","角","涌","塘","圍","村","樓","閣","苑","庭","軒","峰","臺","台","場","園","校","局","署","橋","隧道","碼頭","機場","口岸"];
const NUM_LINE=/^([零一二三四五六七八九十百千萬兩0-9A-Za-z]+線)/;
function splitSentence(s){
 const segs=[];let i=0;const n=s.length;
 while(i<n){
  const m=NUM_LINE.exec(s.slice(i));
  if(m&&m[1].length>=2){segs.push(m[1]);i+=m[1].length;continue;}
  const hit=PHRASES.find(p=>s.startsWith(p,i));
  if(hit){segs.push(hit);i+=hit.length;continue;}
  let best=null,bestCompound=null;
  for(let j=i+2;j<Math.min(n,i+8);j++)
   for(const suf of SUFFIXES)
    if(s.startsWith(suf,j)&&j+suf.length-i<=8){
     if(suf.length>=2)bestCompound=j+suf.length;
     else if(best===null)best=j+suf.length;}
  best=bestCompound||best;
  if(best){segs.push(s.slice(i,best));i=best;continue;}
  const take=n-i>7?5:n-i;segs.push(s.slice(i,i+take));i+=take;}
 const out=[];
 for(const seg of segs){
  if(out.length&&seg.length<3&&out[out.length-1].length<7&&
   !/^([零一二三四五六七八九十百千萬兩0-9A-Za-z]+線)$/.test(seg)&&
   !["開往","前往","到達"].includes(seg))out[out.length-1]+=seg;
  else if(out.length&&out[out.length-1].length<3&&
   !["開往","前往","到達"].includes(out[out.length-1]))out[out.length-1]+=seg;
  else out.push(seg);}
 const final=[];
 for(let seg of out){while(seg.length>8){final.push(seg.slice(0,6));seg=seg.slice(6);}
  if(seg)final.push(seg);}
 return final;}
function segment(text){
 const parts=String(text).split(/([，。；：！？])/);
 let result=[],buf="";
 for(const part of parts){
  if("，。；：！？".includes(part)&&part.length===1){
   if(buf){const segs=splitSentence(buf);
    segs.forEach((seg,k)=>{let pause="。！？".includes(part)?0.45:0.30;
     if(k<segs.length-1)pause=0.18;result.push([seg,pause]);});
    buf="";}}
  else buf+=part;}
 const merged=[];
 for(const[seg,pause]of result){
  if(merged.length&&merged[merged.length-1][1]===0.30&&
   merged[merged.length-1][0].length+seg.length<=8)
   merged[merged.length-1]=[merged[merged.length-1][0]+"，"+seg,pause];
  else merged.push([seg,pause]);}
 result=merged;
 if(buf){const segs=splitSentence(buf);
  segs.forEach((seg,k)=>result.push([seg,k<segs.length-1?0.18:0]));}
 return pauseRules(result);}
function pauseRules(segs){
 const out=[];let i=0;
 while(i<segs.length){const[seg,pause]=segs[i];
  if(seg.endsWith("將由")&&i+1<segs.length&&!["開往","前往"].includes(segs[i+1][0])){
   out.push([seg+segs[i+1][0],segs[i+1][1]]);i+=2;continue;}
  if(seg==="中途將有廣播"){out.push(["中途將有",0.10],["廣播",pause]);i++;continue;}
  out.push([seg,pause]);i++;}
 const res=out.map(([seg,pause],k)=>{
  const nxt=k+1<out.length?out[k+1][0]:"";let p;
  if(pause>=0.45)p=0.48;
  else if(pause===0.30||seg.includes("，")){p=pause===0.30?0.32:pause;if(pause<0.30)p=0.12;}
  else if(seg.endsWith("公司")||seg.endsWith("有限公司"))p=0.10;
  else if(["開往","前往"].includes(seg)||["開往","前往"].includes(nxt))p=0.10;
  else if(seg==="中途將有")p=0.10;
  else if(pause===0)p=0;
  else p=0.12;
  return[seg,p];});
 if(res.length)res[res.length-1]=[res[res.length-1][0],0];
 return res;}
/* v14 分段：句級為主（v12c）；單句過長先用 segmenter 詞組分段，避免韻律失控 */
function chunkText(text){
 const sentences=String(text||"").split(/[。！？\n]+/).map(s=>s.trim()).filter(Boolean);
 const chunks=[];
 for(const s of sentences){
  if(s.replace(/[，、；：\s]/g,"").length<=26)
   chunks.push({text:s,pause:PARAMS.sentencePause});
  else for(const[seg,pause]of segment(s+"。"))
   chunks.push({text:seg,pause});}
 if(chunks.length)chunks[chunks.length-1].pause=0;
 return chunks;}

/* ---------- pronunciation.py 移植（詞級讀音覆寫） ---------- */
const LEXICON={"各位乘客":"gok3 wai2 sing4 haak3","歡迎乘搭":"fun1 jing4 sing4 daap3",
 "乘搭":"sing4 daap3","乘客":"sing4 haak3","乘坐":"sing4 zo6",
 "九龍巴士公司":"gau2 lung4 baa1 si2 gung1 si1","巴士":"baa1 si2",
 "本班車將由":"bun2 baan1 ce1 zoeng1 jau4","中途將有廣播":"zung1 tou4 zoeng1 jau5 gwong2 bo3",
 "提示各位乘客落車":"tai4 si6 gok3 wai2 sing4 haak3 lok6 ce1",
 "祝各位旅途愉快":"zuk1 gok3 wai2 leoi5 tou4 jyu4 faai3","愉快":"jyu4 faai3",
 "下一站係":"haa6 jat1 zaam6 hai6","下一站":"haa6 jat1 zaam6",
 "多謝乘搭":"do1 ze6 sing4 daap3","請各位乘客落車":"cing2 gok3 wai2 sing4 haak3 lok6 ce1",
 "銀行":"ngan4 hong4","行街":"haang4 gaai1","行山":"haang4 saan1",
 "重嚟":"zung6 lai4","好重":"hou2 cung5","重要":"zung6 jiu3",
 "將軍":"zoeng1 gwan1","大將":"daai6 zoeng3","中途":"zung1 tou4","中獎":"zung3 zoeng2",
 "中國":"zung1 gwok3","長大":"zoeng2 daai6","好長":"hou2 coeng4","校長":"haau6 zoeng2",
 "音樂":"jam1 ngok6","快樂":"faai3 lok6","頭髮":"tau4 faat3","出發":"ceot1 faat3",
 "十六線":"sap6 luk6 sin3","六":"luk6","旺角柏景灣":"wong6 gok3 paak3 ging2 waan1",
 "藍田廣田邨":"laam4 tin4 gwong2 tin4 cyun1","開往":"hoi1 wong5",
 "轉車站":"zyun2 ce1 zaam6","總站":"zung2 zaam6"};
const LEX_WORDS=Object.keys(LEXICON).sort((a,b)=>b.length-a.length);
const DIGIT_JP={"0":"ling4","1":"jat1","2":"ji6","3":"saam1","4":"sei3","5":"ng5","6":"luk6","7":"cat1","8":"baat3","9":"gau2"};
/* 英文字母以英文音素讀（lang=2）；離線 pronunciation.py 會直接略過字母，此處保留讀出 */
const LETTER_PHONES={A:["ey"],B:["b","iy"],C:["s","iy"],D:["d","iy"],E:["iy"],F:["eh","f"],
 G:["jh","iy"],H:["ey","ch"],I:["ay"],J:["jh","ey"],K:["k","ey"],L:["eh","l"],M:["eh","m"],
 N:["eh","n"],O:["ow"],P:["p","iy"],Q:["k","y","uw"],R:["aa","r"],S:["eh","s"],T:["t","iy"],
 U:["y","uw"],V:["v","iy"],W:["d","ah","b","ah","l","y","uw"],X:["eh","k","s"],Y:["w","ay"],Z:["z","iy"]};
let toJyutpingFn=null;
async function loadToJyutping(){
 if(toJyutpingFn)return toJyutpingFn;
 if(root.ToJyutping&&root.ToJyutping.getJyutpingList){
  toJyutpingFn=root.ToJyutping.getJyutpingList;return toJyutpingFn;}
 try{
  const mod=await import("https://cdn.jsdelivr.net/npm/to-jyutping@3.1.1/+esm");
  toJyutpingFn=mod.getJyutpingList||(mod.default&&mod.default.getJyutpingList)||
   (typeof mod.default==="function"?mod.default:null);
 }catch(e){}
 if(!toJyutpingFn)throw new Error("未能載入粵拼標註工具（to-jyutping），請檢查網絡後再試。");
 return toJyutpingFn;}
/* 文字 -> 分組單位：{syllables:[粵拼]} | {punct} | {phones,lang:2} */
async function toGroups(text,skipped){
 const getList=await loadToJyutping();
 const groups=[];let i=0;
 while(i<text.length){
  const hit=LEX_WORDS.find(w=>text.startsWith(w,i));
  if(hit){groups.push({syllables:LEXICON[hit].split(" ")});i+=hit.length;continue;}
  const ch=text[i];
  if(PUNCT_MAP[ch]||"!?,.'-…".includes(ch)){groups.push({punct:PUNCT_MAP[ch]||ch});i++;continue;}
  if(/\s/.test(ch)){i++;continue;}
  if(DIGIT_JP[ch]){const syls=[];
   while(i<text.length&&DIGIT_JP[text[i]]){syls.push(DIGIT_JP[text[i]]);i++;}
   groups.push({syllables:syls});continue;}
  if(/[A-Za-z]/.test(ch)){const phones=[];
   while(i<text.length&&/[A-Za-z]/.test(text[i])){
    phones.push(...LETTER_PHONES[text[i].toUpperCase()]);i++;}
   groups.push({phones,lang:2});continue;}
  let jp=null;
  try{const r=getList(ch);if(r&&r[0])jp=r[0][1];}catch(e){}
  if(jp&&parseSyllable(jp))groups.push({syllables:[jp]});
  else if(skipped)skipped.push(ch);
  i++;}
 return groups;}
/* 分組單位 -> token 陣列（padding + add_blank intersperse，與 text_tokens 相同） */
function tokensFromGroups(groups){
 const phones=[],tones=[],wordPos=[],syllablePos=[],langIds=[];
 for(const g of groups){
  if(g.punct){phones.push(g.punct);tones.push(0);wordPos.push(1);
   syllablePos.push(0);langIds.push(0);continue;}
  if(g.phones){const labels=g.phones.length===1?[1]:
    g.phones.length===2?[1,3]:[1,...Array(g.phones.length-2).fill(2),3];
   g.phones.forEach((p,k)=>{phones.push(p);tones.push(0);
    wordPos.push(labels[k]);syllablePos.push(k+1);langIds.push(2);});
   continue;}
  const n=g.syllables.length;
  const labels=n===1?[1]:n===2?[1,3]:[1,...Array(n-2).fill(2),3];
  g.syllables.forEach((syl,si)=>{
   const p=parseSyllable(syl);
   if(!p)throw new Error("未能解析粵拼音節："+syl);
   const parts=[p.onset,p.nucleus,p.coda].filter(Boolean);
   parts.forEach((ph,k)=>{phones.push(ph);tones.push(p.tone);
    wordPos.push(labels[si]);syllablePos.push(k+1);langIds.push(0);});});}
 const pad=a=>[0,...a,0];
 const ids=pad(phones.map(p=>SYMBOL_ID[p]!==undefined?SYMBOL_ID[p]:SYMBOL_ID.UNK));
 const arr=v=>{const out=[];for(const t of v)out.push(0,t);out.push(0);return out;};
 return{x:arr(ids),lang:arr(pad(langIds)),tone:arr(pad(tones)),
  wordPos:arr(pad(wordPos)),syllablePos:arr(pad(syllablePos))};}

/* ---------- RNG（種子固定，可重現） ---------- */
function rng(seed){let a=seed>>>0;
 return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);
  t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
function gaussian(rand){let spare=null;
 return()=>{if(spare!==null){const v=spare;spare=null;return v;}
  let u=0,v=0,s=0;do{u=rand()*2-1;v=rand()*2-1;s=u*u+v*v;}while(s>=1||s===0);
  const mul=Math.sqrt(-2*Math.log(s)/s);spare=v*mul;return u*mul;};}
function randnArray(n,gauss,scale){const out=new Float32Array(n);
 for(let i=0;i<n;i++)out[i]=gauss()*(scale||1);return out;}

/* ---------- 本機模型讀取（與 announce-voice.js 相同位置） ---------- */
function baseName(p){return String(p||"").split(/[\\/]/).pop();}
async function defaultGetFile(label){
 const f=FILES.find(x=>baseName(x.label)===label||x.label===label);
 const rel=f?f.label:label;
 try{if(navigator.storage&&navigator.storage.getDirectory){
  const rootDir=await navigator.storage.getDirectory();
  const dir=await rootDir.getDirectoryHandle("announce-models");
  const h=await dir.getFileHandle("yue__"+rel.replace(/[^\w.-]+/g,"_"));
  const file=await h.getFile();if(file.size>0)return file;}}catch(e){}
 try{const rec=await new Promise((res,rej)=>{
   const rq=indexedDB.open("announce-voice-local",3);
   rq.onsuccess=()=>{const db=rq.result;
    const g=db.transaction("modelFiles").objectStore("modelFiles").get("yue/"+rel);
    g.onsuccess=()=>res(g.result||null);g.onerror=()=>rej(g.error);};
   rq.onerror=()=>rej(rq.error);});
  if(rec&&rec.blob)return rec.blob;}catch(e){}
 try{const c=await caches.open("announce-clone-models-v1");
  const hit=await c.match(HF+rel);if(hit)return await hit.blob();}catch(e){}
 return null;}

/* ---------- ONNX Runtime ---------- */
let ort=null;const sessions={};let preset=null;
async function loadOrt(){
 if(ort)return ort;
 if(root.__JyutVoiceOrt){ort=root.__JyutVoiceOrt;return ort;}
 ort=await import("https://cdn.jsdelivr.net/npm/onnxruntime-web@1.23.2/dist/ort.webgpu.min.mjs");
 ort.env.wasm.wasmPaths="https://cdn.jsdelivr.net/npm/onnxruntime-web@1.23.2/dist/";
 ort.env.wasm.numThreads=(typeof crossOriginIsolated!=="undefined"&&crossOriginIsolated)
  ?Math.min(4,(navigator.hardwareConcurrency||1)):1;
 return ort;}
async function session(name,fileLabel,getFile,progress){
 if(sessions[name])return sessions[name];
 const o=await loadOrt();
 const model=await getFile(fileLabel);
 if(!model)throw new Error("本機未有 "+fileLabel+"，請先下載廣東話模型或匯入 zip。");
 progress("載入 "+fileLabel+"（"+Math.round(model.size/1048576)+" MB）");
 const buf=new Uint8Array(await model.arrayBuffer());
 try{sessions[name]=await o.InferenceSession.create(buf,
   {executionProviders:["webgpu","wasm"],graphOptimizationLevel:"all"});}
 catch(e){sessions[name]=await o.InferenceSession.create(buf,
   {executionProviders:["wasm"],graphOptimizationLevel:"all"});}
 return sessions[name];}
async function releaseSessions(){
 for(const k of Object.keys(sessions)){
  try{await sessions[k].release();}catch(e){}delete sessions[k];}}

/* ---------- 聲學模型（encoder -> duration -> prosody） ---------- */
function expandFrames(feat,channels,counts){
 const T=counts.length,Tm=counts.reduce((a,b)=>a+b,0);
 const out=new Float32Array(channels*Tm);
 for(let c=0;c<channels;c++){let dst=c*Tm;
  for(let t=0;t<T;t++){const v=feat[c*T+t];
   for(let k=0;k<counts[t];k++)out[dst++]=v;}}
 return{data:out,frames:Tm};}
async function acousticChunk(tokens,spk,getFile,progress,seed){
 const o=await loadOrt();
 const T=tokens.x.length;
 if(T>1024)throw new Error("文字過長（"+T+" tokens，上限 1024），請分段生成。");
 const i64=a=>new o.Tensor("int64",BigInt64Array.from(a.map(BigInt)),[1,a.length]);
 const enc=await session("text_encoder","text_encoder.onnx",getFile,progress);
 const encOut=await enc.run({x:i64(tokens.x),
  x_lengths:new o.Tensor("int64",BigInt64Array.from([BigInt(T)]),[1]),
  lang:i64(tokens.lang),tone:i64(tokens.tone),word_pos:i64(tokens.wordPos),
  syllable_pos:i64(tokens.syllablePos),
  spk_embed:new o.Tensor("float32",Float32Array.from(spk),[1,192])});
 const encoderOutput=encOut.encoder_output,muX=encOut.mu_x,xMask=encOut.x_mask;
 const gauss=gaussian(rng(seed));
 const pauseMask=tokens.x.map((id,idx)=>PUNCT_IDS.has(id)||idx<3||idx>=T-3);
 const dpNoise=new Float32Array(T);
 for(let i=0;i<T;i++)dpNoise[i]=gauss()*
  (pauseMask[i]?PARAMS.dpPauseTemperature:PARAMS.dpTemperature)*xMask.data[i];
 const dp=await session("flow_duration_sampler","flow_duration_sampler.onnx",getFile,progress);
 const dpOut=await dp.run({encoder_output:encoderOutput,x_mask:xMask,
  spk_embed:new o.Tensor("float32",Float32Array.from(spk),[1,192]),
  noise:new o.Tensor("float32",dpNoise,[1,1,T])});
 const logw=dpOut.logw.data;
 /* cumulative rounding */
 const w=Array.from(logw,v=>Math.exp(v));
 const sum=w.reduce((a,b)=>a+b,0);
 const total=Math.max(Math.round(sum),1),scale=total/Math.max(sum,1e-6);
 let cum=0,prev=0;const dur=w.map(v=>{cum+=v*scale;
  const r=Math.round(cum),d=Math.max(r-prev,1);prev=r;return d;});
 /* frame_counts（ceil 後乘 length_scale） */
 const scaled=dur.map(d=>Math.ceil(d)*PARAMS.lengthScale);
 const yLen=Math.max(Math.trunc(scaled.reduce((a,b)=>a+b,0)),1);
 let c2=0,prevEnd=0;let counts=scaled.map(v=>{c2+=v;
  const end=Math.min(Math.max(Math.ceil(c2),0),yLen);
  const c=end-prevEnd;prevEnd=end;return c;});
 counts=counts.map((c,i)=>pauseMask[i]?Math.min(c,PARAMS.maxPauseFrames):c);
 const nz=tokens.x.map((id,i)=>id!==0?i:-1).filter(i=>i>=0);
 if(nz.length){const first=nz[0],last=nz[nz.length-1];
  counts=counts.map((c,i)=>(i<first||i>last)?Math.min(c,PARAMS.maxEdgeFrames):c);}
 const frames=counts.reduce((a,b)=>a+b,0);
 if(!frames)throw new Error("未能生成任何幀，請檢查文字。");
 const muY=expandFrames(muX.data,80,counts);
 const hTextY=expandFrames(encoderOutput.data,192,counts);
 const tau=new Float32Array(frames),durArr=new Float32Array(frames);
 let pos=0;counts.forEach(c=>{for(let k=0;k<c;k++){
  tau[pos]=Math.min(k/Math.max(c,1),1);durArr[pos]=Math.max(c,1);pos++;}});
 const prosody=await session("prosody_sampler","prosody_sampler.onnx",getFile,progress);
 const pOut=await prosody.run({
  mu_y:new o.Tensor("float32",muY.data,[1,80,frames]),
  h_text_y:new o.Tensor("float32",hTextY.data,[1,192,frames]),
  tau:new o.Tensor("float32",tau,[1,1,frames]),
  dur:new o.Tensor("float32",durArr,[1,1,frames]),
  y_mask:new o.Tensor("float32",new Float32Array(frames).fill(1),[1,1,frames]),
  spk_embed:new o.Tensor("float32",Float32Array.from(spk),[1,192]),
  noise:new o.Tensor("float32",
   randnArray(80*frames,gauss,PARAMS.prosodyTemperature),[1,80,frames])});
 return{mu:pOut.mu_y_out.data,frames,counts};}

/* ---------- flow decoder（Euler + CFG）及 HiFT ---------- */
async function decodeChunk(mu,frames,spkCond,counts,tokensX,getFile,progress,seed){
 const o=await loadOrt();
 const est=await session("flow_decoder_estimator","flow_decoder_estimator.onnx",getFile,progress);
 const gaussZ=gaussian(rng((seed^0x85ebca6b)>>>0));
 let x=randnArray(80*frames,gaussZ,1);
 const tSpan=[];for(let i=0;i<=PARAMS.nTimesteps;i++)
  tSpan.push(1-Math.cos(i/PARAMS.nTimesteps*0.5*Math.PI));
 const mask2=new Float32Array(2*frames).fill(1);
 const mu2=new Float32Array(2*80*frames);mu2.set(mu,0);
 const spks2=new Float32Array(160);spks2.set(spkCond,0);
 const cond2=new Float32Array(2*80*frames);
 let t=tSpan[0];
 for(let step=1;step<tSpan.length;step++){
  const dt=tSpan[step]-t;
  const x2=new Float32Array(2*80*frames);x2.set(x,0);x2.set(x,80*frames);
  const out=await est.run({
   x:new o.Tensor("float32",x2,[2,80,frames]),
   mask:new o.Tensor("float32",mask2,[2,1,frames]),
   mu:new o.Tensor("float32",mu2,[2,80,frames]),
   t:new o.Tensor("float32",Float32Array.from([t,t]),[2]),
   spks:new o.Tensor("float32",spks2,[2,80]),
   cond:new o.Tensor("float32",cond2,[2,80,frames])});
  const d=out[Object.keys(out)[0]].data,n=80*frames;
  const cfg=PARAMS.cfgRate;
  for(let i=0;i<n;i++)x[i]+=dt*((1+cfg)*d[i]-cfg*d[n+i]);
  t=tSpan[step];
  progress("解碼中：第 "+step+" / "+PARAMS.nTimesteps+" 步");}
 const mel=x;
 const hift=await session("hift","hift.onnx",getFile,progress);
 const samples=frames*PARAMS.hop,harmonics=9;
 const rand=rng(seed),gauss=gaussian(rand);
 const phase=new Float32Array(harmonics);
 for(let i=1;i<harmonics;i++)phase[i]=rand();
 const noise=randnArray(samples*harmonics,gauss,1);
 const hOut=await hift.run({
  mel:new o.Tensor("float32",mel,[1,80,frames]),
  phase:new o.Tensor("float32",phase,[1,harmonics]),
  noise:new o.Tensor("float32",noise,[1,samples,harmonics])});
 let wav=hOut[Object.keys(hOut)[0]].data.slice();
 for(let i=0;i<wav.length;i++)wav[i]=Math.max(-0.99,Math.min(0.99,wav[i]));
 wav=trimPadEdges(wav,counts,tokensX,frames);
 return wav;}
function trimPadEdges(wav,counts,x,frames){
 const hop=PARAMS.hop;
 if(wav.length!==frames*hop||!frames)return wav;
 const isPhone=counts.map((c,i)=>x[i]!==0&&!PUNCT_IDS.has(x[i])&&c>0);
 if(!isPhone.some(Boolean))return wav;
 const ends=[];let acc=0;counts.forEach(c=>{acc+=c;ends.push(acc);});
 const starts=ends.map((e,i)=>e-counts[i]);
 const first=starts[isPhone.indexOf(true)];
 const last=ends[isPhone.lastIndexOf(true)]-1;
 const level=new Float64Array(frames);
 for(let f=0;f<frames;f++){let s=0;
  for(let i=0;i<hop;i++){const v=wav[f*hop+i];s+=v*v;}
  level[f]=10*Math.log10(s/hop+1e-12);}
 const floor=Math.max(...level)-15;
 let keepEnd=last;for(let f=last+1;f<frames;f++)if(level[f]>=floor)keepEnd=f;
 let keepStart=first;for(let f=first-1;f>=0;f--)if(level[f]>=floor)keepStart=f;
 const out=Float32Array.from(wav);
 const tail=frames-1-keepEnd,lead=keepStart;
 if(tail>0){const cut=(keepEnd+1)*hop;
  const fade=Math.min(Math.floor(0.030*PARAMS.sampleRate),out.length-cut);
  for(let i=0;i<fade;i++)out[cut+i]*=0.5*(1+Math.cos(Math.PI*i/
   Math.floor(0.030*PARAMS.sampleRate)));
  out.fill(0,cut+fade);}
 if(lead>0){const edge=keepStart*hop;
  const fade=Math.min(Math.floor(0.010*PARAMS.sampleRate),edge);
  out.fill(0,0,edge-fade);
  for(let i=0;i<fade;i++)out[edge-fade+i]*=0.5*(1-Math.cos(Math.PI*i/fade));}
 return out;}

/* ---------- 後製（v14） ---------- */
function trimSilence(wav){
 const sr=PARAMS.sampleRate;let s=-1,e=-1;
 for(let i=0;i<wav.length;i++)if(Math.abs(wav[i])>0.02){s=i;break;}
 for(let i=wav.length-1;i>=0;i--)if(Math.abs(wav[i])>0.02){e=i;break;}
 if(s<0)return wav;
 return wav.subarray(Math.max(0,s-Math.floor(sr*0.03)),
  Math.min(wav.length,e+Math.floor(sr*0.05)));}
function edgeFade(wav,ms){
 const n=Math.floor(PARAMS.sampleRate*(ms||35)/1000);
 const out=Float32Array.from(wav);
 if(out.length>2*n)for(let i=0;i<n;i++){
  const r=0.5-0.5*Math.cos(Math.PI*i/n);out[i]*=r;out[out.length-1-i]*=r;}
 return out;}
function wsola(x,ratio){
 const win=1024,hop=Math.floor(win/4),outLen=Math.floor(x.length*ratio);
 const out=new Float32Array(outLen+win),norm=new Float32Array(outLen+win);
 const hann=new Float32Array(win);
 for(let i=0;i<win;i++)hann[i]=0.5-0.5*Math.cos(2*Math.PI*i/win);
 for(let pos=0;pos<outLen;pos+=hop){
  let src=Math.floor(pos/ratio),best=src,bestScore=-Infinity;
  if(pos>0)for(let d=-256;d<=256;d+=16){const cand=src+d;
   if(cand<0||cand+win>x.length)continue;
   let s=0;for(let i=0;i<256;i+=4)s+=out[pos+i]*x[cand+i];
   if(s>bestScore){bestScore=s;best=cand;}}
  for(let i=0;i<win&&best+i<x.length;i++){
   out[pos+i]+=x[best+i]*hann[i];norm[pos+i]+=hann[i];}}
 for(let i=0;i<out.length;i++)if(norm[i]>0.01)out[i]/=norm[i];
 return out.subarray(0,outLen);}
function pitchShift(x,factor){ /* formant 一併移動：重採樣後 WSOLA 還原時長 */
 const resampled=new Float32Array(Math.floor(x.length/factor));
 for(let i=0;i<resampled.length;i++){const p=i*factor,j=Math.floor(p),f=p-j;
  resampled[i]=x[j]*(1-f)+(x[j+1]||0)*f;}
 return wsola(resampled,factor);}
function biquad(x,type,freq,gainDb,sr){
 const A=Math.pow(10,gainDb/40),w=2*Math.PI*freq/sr;
 const alpha=Math.sin(w)/2*Math.SQRT2,cos=Math.cos(w);
 let b0,b1,b2,a0,a1,a2;
 if(type==="lowshelf"){
  b0=A*((A+1)-(A-1)*cos+2*Math.sqrt(A)*alpha);
  b1=2*A*((A-1)-(A+1)*cos);
  b2=A*((A+1)-(A-1)*cos-2*Math.sqrt(A)*alpha);
  a0=(A+1)+(A-1)*cos+2*Math.sqrt(A)*alpha;
  a1=-2*((A-1)+(A+1)*cos);
  a2=(A+1)+(A-1)*cos-2*Math.sqrt(A)*alpha;
 }else{
  b0=A*((A+1)+(A-1)*cos+2*Math.sqrt(A)*alpha);
  b1=-2*A*((A-1)+(A+1)*cos);
  b2=A*((A+1)+(A-1)*cos-2*Math.sqrt(A)*alpha);
  a0=(A+1)-(A-1)*cos+2*Math.sqrt(A)*alpha;
  a1=2*((A-1)-(A+1)*cos);
  a2=(A+1)-(A-1)*cos-2*Math.sqrt(A)*alpha;}
 const out=new Float32Array(x.length);
 let x1=0,x2=0,y1=0,y2=0;
 for(let i=0;i<x.length;i++){
  const y=(b0*x[i]+b1*x1+b2*x2-a1*y1-a2*y2)/a0;
  x2=x1;x1=x[i];y2=y1;y1=y;out[i]=y;}
 return out;}
function loudnorm(x,targetLufs,sr){
 /* K 加權（pre-filter + RLB，48k 係數按 24k 近似）積分響度，單聲道 */
 const pre={b:[1.53512485958697,-2.69169618940638,1.19839281085285],
  a:[1,-1.69065929318241,0.73248077421585]};
 const rlb={b:[1,-2,1],a:[1,-1.99004745483398,0.99007225036621]};
 const run=(inp,f)=>{const out=new Float64Array(inp.length);
  let x1=0,x2=0,y1=0,y2=0;
  for(let i=0;i<inp.length;i++){
   const y=f.b[0]*inp[i]+f.b[1]*x1+f.b[2]*x2-f.a[1]*y1-f.a[2]*y2;
   x2=x1;x1=inp[i];y2=y1;y1=y;out[i]=y;}
  return out;};
 const k=run(run(x,pre),rlb);
 let ms=0;for(const v of k)ms+=v*v;ms/=Math.max(1,k.length);
 const lufs=-0.691+10*Math.log10(ms||1e-12);
 const gain=Math.pow(10,(targetLufs-lufs)/20);
 const out=new Float32Array(x.length);
 for(let i=0;i<x.length;i++)out[i]=Math.max(-0.99,Math.min(0.99,x[i]*gain));
 return out;}
function postProcess(x){
 let y=pitchShift(x,PARAMS.pitch);
 y=biquad(y,"lowshelf",PARAMS.lowShelf.freq,PARAMS.lowShelf.gainDb,PARAMS.sampleRate);
 y=biquad(y,"highshelf",PARAMS.highShelf.freq,PARAMS.highShelf.gainDb,PARAMS.sampleRate);
 return loudnorm(y,PARAMS.loudnormLufs,PARAMS.sampleRate);}
function wavBlob(x,sr){
 const buf=new ArrayBuffer(44+x.length*2),v=new DataView(buf);
 const wstr=(o,s)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i));};
 wstr(0,"RIFF");v.setUint32(4,36+x.length*2,true);wstr(8,"WAVEfmt ");
 v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);
 v.setUint32(24,sr,true);v.setUint32(28,sr*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);
 wstr(36,"data");v.setUint32(40,x.length*2,true);
 x.forEach((s,i)=>v.setInt16(44+i*2,
  Math.max(-32768,Math.min(32767,Math.round(s*32767))),true));
 return new Blob([buf],{type:"audio/wav"});}

/* ---------- 主入口 ---------- */
async function generate(text,onProgress,getFile){
 const progress=typeof onProgress==="function"?onProgress:()=>{};
 const getter=typeof getFile==="function"?getFile:defaultGetFile;
 if(!preset&&root.JyutVoiceYuePreset)preset=root.JyutVoiceYuePreset;
 if(!preset||!preset.spkEmbed)throw new Error("內置廣東話聲線 preset 未能載入，請重新整理頁面再試。");
 const chunks=chunkText(text);
 if(!chunks.length)throw new Error("未有可生成的廣東話文字。");
 const t0=performance.now(),skipped=[],pieces=[];
 let spkCond=preset.spkCond;
 if(!spkCond){ /* preset 無條件向量時由 flow_spk_affine 即場計算 */
  const o=await loadOrt();
  const aff=await session("flow_spk_affine","flow_spk_affine.onnx",getter,progress);
  const out=await aff.run({spk_embed:new o.Tensor("float32",
   Float32Array.from(preset.spkEmbed),[1,192])});
  spkCond=Array.from(out[Object.keys(out)[0]].data);}
 for(let k=0;k<chunks.length;k++){
  const chunk=chunks[k],seed=PARAMS.seedBase+k;
  progress("廣東話生成 "+(k+1)+" / "+chunks.length+" 段："+chunk.text);
  const groups=await toGroups(chunk.text,skipped);
  if(!groups.some(g=>g.syllables||g.phones))
   throw new Error("此段未能轉成粵拼："+chunk.text);
  const tokens=tokensFromGroups(groups);
  const ac=await acousticChunk(tokens,preset.spkEmbed,getter,
   t=>progress("第 "+(k+1)+" 段："+t),seed);
  let wav=await decodeChunk(ac.mu,ac.frames,spkCond,ac.counts,tokens.x,getter,
   t=>progress("第 "+(k+1)+" 段"+t),seed);
  wav=edgeFade(trimSilence(wav),35);
  pieces.push(wav);
  if(chunk.pause>0)pieces.push(new Float32Array(
   Math.floor(PARAMS.sampleRate*chunk.pause)));}
 const totalLen=pieces.reduce((a,p)=>a+p.length,0);
 let out=new Float32Array(totalLen),off=0;
 for(const p of pieces){out.set(p,off);off+=p.length;}
 let peak=0;for(const v of out)peak=Math.max(peak,Math.abs(v));
 if(peak>0)for(let i=0;i<out.length;i++)out[i]*=PARAMS.peak/peak;
 progress("後製：pitch×0.97、頻譜調整、loudnorm −16 LUFS");
 out=postProcess(out);
 const secs=(performance.now()-t0)/1000,dur=out.length/PARAMS.sampleRate;
 progress("完成：音訊 "+dur.toFixed(1)+" 秒，生成用時 "+secs.toFixed(0)+
  " 秒（RTF "+(secs/Math.max(dur,0.1)).toFixed(1)+"）"+
  (skipped.length?"；未能標註讀音而略過："+[...new Set(skipped)].join(""):""));
 return{blob:wavBlob(out,PARAMS.sampleRate),duration:dur,seconds:secs,
  chunks:chunks.length,skipped:[...new Set(skipped)]};}
root.JyutVoiceYue={FILES,generate,release:releaseSessions,
 setPreset:p=>{preset=p;},getPreset:()=>preset||root.JyutVoiceYuePreset||null,
 params:"v14 基準：句級分段（長句詞組分段）；粵拼分組讀音覆寫；seed 777+k；length_scale 1.10；n_timesteps 10；dp_temperature 0.3；dp_pause_temperature 0.6；prosody_temperature 0.5；prosody_strength 1.0；max_pause_frames 12；max_edge_frames 5；句間停頓 0.48 秒；peak 0.89；pitch×0.97 formant shifted；lowshelf 250Hz +1.75dB；highshelf 2.2kHz −1.75dB；loudnorm −16 LUFS",
 _internals:{segment,chunkText,parseSyllable,tokensFromGroups,SYMBOLS,PARAMS}};
})();
