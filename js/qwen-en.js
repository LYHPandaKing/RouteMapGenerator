/* 英文 Qwen3-TTS-12Hz-0.6B-Base 瀏覽器克隆原型（隱藏報站）。
   模型：wavekat ONNX INT4 匯出（Apache-2.0）+ danyalmalik 量化 codec 解碼器。
   網站不託管權重：檔案由用家裝置向 Hugging Face 下載／本機匯入後讀取。
   基準參數（Lo 2026-12-25 定，v3）：整段一次、temperature 0.7、seed 20261225、
   atempo 0.90、pitch x1.06、loudnorm -16 LUFS。參考聲線 preset 已內置，
   不公開散布原錄音。 */
(function(){
"use strict";
const HF="https://huggingface.co/wavekat/Qwen3-TTS-0.6B-Base-ONNX/resolve/main/";
const DEC="https://huggingface.co/danyalmalik/Qwen3-TTS-Tokenizer-12Hz-ONNX-WebGPU/resolve/main/tok_decoder_q4c8.onnx";
const CFG={tts_pad:151671,tts_bos:151672,tts_eos:151673,codec_eos:2150,think:2154,think_bos:2156,think_eos:2157,codec_pad:2148,codec_bos:2149,lang_en:2050,H:1024,G:16,layers:28,cpLayers:5,kvHeads:8,headDim:128,vocab:3072};
/* 下載子集：talker prefill/decode 共用同一份 .data（externalData 對應），
   text_embedding 不全下載，生成時以 Range 逐行取所需 token（每行 8 KB）。 */
const FILES=[
 {label:"config.json",url:HF+"config.json"},
 {label:"speaker_encoder.onnx",url:HF+"speaker_encoder.onnx"},
 {label:"speaker_encoder.onnx.data",url:HF+"speaker_encoder.onnx.data"},
 {label:"tokenizer_encoder.onnx",url:HF+"tokenizer_encoder.onnx"},
 {label:"tokenizer_encoder.onnx.data",url:HF+"tokenizer_encoder.onnx.data"},
 {label:"talker_prefill.onnx",url:HF+"int4/talker_prefill.onnx"},
 {label:"talker_decode.onnx",url:HF+"int4/talker_decode.onnx"},
 {label:"talker.onnx.data",url:HF+"int4/talker_prefill.onnx.data"},
 {label:"code_predictor.onnx",url:HF+"int4/code_predictor.onnx"},
 {label:"code_predictor.onnx.data",url:HF+"int4/code_predictor.onnx.data"},
 {label:"tok_decoder_q4c8.onnx",url:DEC},
 {label:"talker_codec_embedding.npy",url:HF+"embeddings/talker_codec_embedding.npy"},
 {label:"text_projection_fc1_weight.npy",url:HF+"embeddings/text_projection_fc1_weight.npy"},
 {label:"text_projection_fc1_bias.npy",url:HF+"embeddings/text_projection_fc1_bias.npy"},
 {label:"text_projection_fc2_weight.npy",url:HF+"embeddings/text_projection_fc2_weight.npy"},
 {label:"text_projection_fc2_bias.npy",url:HF+"embeddings/text_projection_fc2_bias.npy"},
 {label:"tokenizer.json",url:HF+"tokenizer/tokenizer.json"},
 {label:"vocab.json",url:HF+"tokenizer/vocab.json"},
 {label:"merges.txt",url:HF+"tokenizer/merges.txt"},
 {label:"tokenizer_config.json",url:HF+"tokenizer/tokenizer_config.json"},
 {label:"added_tokens.json",url:HF+"tokenizer/added_tokens.json"},
 {label:"special_tokens_map.json",url:HF+"tokenizer/special_tokens_map.json"}];
for(let i=0;i<15;i++)FILES.push({label:"cp_codec_embedding_"+i+".npy",url:HF+"embeddings/cp_codec_embedding_"+i+".npy"});
const TEXT_EMB_URL=HF+"embeddings/text_embedding.npy";
let ort=null,tokenizer=null,sessions={},emb=null,preset=null;
function rng(seed){let a=seed>>>0;return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
async function loadOrt(){if(ort)return ort;ort=await window.OrtLoader.load();return ort;}
async function loadTokenizer(getFile){
 if(tokenizer)return tokenizer;
 const tf=await import("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js");
 const read=async label=>{const f=getFile?await getFile(label):null;
  if(f)return JSON.parse(await f.text());
  const r=await fetch(HF+"tokenizer/"+label);
  if(!r.ok)throw new Error("未能下載 "+label+"（HTTP "+r.status+"），請重新一鍵啟用下載英文模型。");
  return r.json();};
 const tokJson=await read("tokenizer.json"),tokCfg=await read("tokenizer_config.json");
 tokenizer=new tf.PreTrainedTokenizer(tokJson,tokCfg);
 return tokenizer;}
function parseNpy(buf){
 const v=new DataView(buf);const major=v.getUint8(6);
 const hlen=major===1?v.getUint16(8,true):v.getUint32(8,true);
 const off=(major===1?10:12)+hlen;
 /* 直接 view 原 buffer，唔 slice 複製成份嵌入表（合計約 165 MB） */
 if(off%4===0)return new Float32Array(buf,off,(buf.byteLength-off)/4);
 return new Float32Array(buf.slice(off));}
async function session(name,getFile,progress){
 if(sessions[name])return sessions[name];
 const o=await loadOrt();
 const model=await getFile(name+".onnx");
 if(!model)throw new Error("本機未有 "+name+".onnx，請先下載英文模型或匯入 zip。");
 /* 外部權重只交一份、路徑用模型內寫死嘅 <name>.onnx.data（已核實
    talker_prefill／decode／code_predictor 圖內 location）。
    舊版交兩份同名唔同路徑，talker 472 MB 即刻變 944 MB JS buffer，
    ORT 再複製入 WASM，係英文 reload 主因。 */
 const opts=o.__opts();
 const dataName=name.startsWith("talker_")?"talker.onnx.data":name+".onnx.data";
 const data=await getFile(dataName);
 if(data)opts.externalData=[{path:name+".onnx.data",
   data:new Uint8Array(await data.arrayBuffer())}];
 progress("載入 "+name+"（"+Math.round(model.size/1048576)+" MB）");
 sessions[name]=await o.InferenceSession.create(new Uint8Array(await model.arrayBuffer()),opts);
 return sessions[name];}
async function releaseOne(name){
 if(sessions[name]){try{await sessions[name].release();}catch(e){}
  delete sessions[name];}}
function disp(t){try{if(t&&t.dispose)t.dispose();}catch(e){}}
async function loadEmbeddings(getFile,progress){
 if(emb)return emb;
 const load=async n=>{const f=await getFile(n);if(!f)throw new Error("本機未有 "+n);
  return parseNpy(await f.arrayBuffer());};
 progress("載入嵌入表");
 emb={codec:await load("talker_codec_embedding.npy"),
  fc1w:await load("text_projection_fc1_weight.npy"),fc1b:await load("text_projection_fc1_bias.npy"),
  fc2w:await load("text_projection_fc2_weight.npy"),fc2b:await load("text_projection_fc2_bias.npy"),cp:[]};
 for(let i=0;i<15;i++)emb.cp.push(await load("cp_codec_embedding_"+i+".npy"));
 return emb;}
/* text_embedding 只取所需 token 行：本機有全檔就切片，否則 Range 下載每行 8 KB */
let textEmbHeader=null;
async function textRows(ids,getFile){
 const local=await getFile("text_embedding.npy");
 const rows=new Map();
 if(local){
  const head=new Uint8Array(await local.slice(0,128).arrayBuffer());
  const hlen=new DataView(head.buffer).getUint16(8,true),off=10+hlen;
  for(const id of ids){const b=await local.slice(off+id*8192,off+(id+1)*8192).arrayBuffer();
   rows.set(id,new Float32Array(b));}
  return rows;}
 if(textEmbHeader===null){
  const r=await fetch(TEXT_EMB_URL,{headers:{Range:"bytes=0-127"}});
  const head=new Uint8Array(await r.arrayBuffer());
  textEmbHeader=10+new DataView(head.buffer).getUint16(8,true);}
 const queue=[...ids];
 async function worker(){while(queue.length){const id=queue.shift();
  const start=textEmbHeader+id*8192;
  let buf=null;
  for(let attempt=0;attempt<5&&!buf;attempt++){
   try{const r=await fetch(TEXT_EMB_URL,{headers:{Range:"bytes="+start+"-"+(start+8191)}});
    if(r.ok||r.status===206){const b=await r.arrayBuffer();if(b.byteLength===8192)buf=b;}}
   catch(e){}}
  if(!buf)throw new Error("文字嵌入行下載失敗（token "+id+"），請檢查網絡後再試，或匯入含 text_embedding.npy 的 zip。");
  rows.set(id,new Float32Array(buf));}}
 await Promise.all(Array.from({length:8},worker));
 return rows;}
function projectRows(rows,ids){
 const out=new Float32Array(ids.length*CFG.H);
 ids.forEach((id,n)=>{const x=rows.get(id),hid=new Float32Array(2048);
  for(let i=0;i<2048;i++){let s=emb.fc1b[i];const w=i*2048;
   for(let j=0;j<2048;j++)s+=emb.fc1w[w+j]*x[j];
   hid[i]=s/(1+Math.exp(-s));}
  for(let i=0;i<CFG.H;i++){let s=emb.fc2b[i];const w=i*2048;
   for(let j=0;j<2048;j++)s+=emb.fc2w[w+j]*hid[j];
   out[n*CFG.H+i]=s;}});
 return out;}
/* ---- mel（librosa 參數：n_fft 1024、hop 256、128 mel、center=False、log） ---- */
function fft(re,im){const n=re.length;
 for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;
  if(i<j){[re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]];}}
 for(let len=2;len<=n;len<<=1){const ang=-2*Math.PI/len,wr=Math.cos(ang),wi=Math.sin(ang);
  for(let i=0;i<n;i+=len){let cwr=1,cwi=0;
   for(let j=0;j<len/2;j++){const ur=re[i+j],ui=im[i+j];
    const vr=re[i+j+len/2]*cwr-im[i+j+len/2]*cwi,vi=re[i+j+len/2]*cwi+im[i+j+len/2]*cwr;
    re[i+j]=ur+vr;im[i+j]=ui+vi;re[i+j+len/2]=ur-vr;im[i+j+len/2]=ui-vi;
    const nwr=cwr*wr-cwi*wi;cwi=cwr*wi+cwi*wr;cwr=nwr;}}}}
function melSpectrogram(audio){
 const N=1024,hop=256,nMels=128,sr=24000;
 const frames=Math.max(1,Math.floor((audio.length-N)/hop)+1);
 const hz2mel=f=>2595*Math.log10(1+f/700),mel2hz=m=>700*(Math.pow(10,m/2595)-1);
 const pts=[];for(let i=0;i<nMels+2;i++)pts.push(mel2hz(hz2mel(0)+(hz2mel(12000)-hz2mel(0))*i/(nMels+1)));
 const bin=pts.map(f=>Math.floor((N+1)*f/sr));
 const out=new Float32Array(frames*nMels);
 const win=new Float32Array(N);
 for(let i=0;i<N;i++)win[i]=0.5-0.5*Math.cos(2*Math.PI*i/N);
 for(let t=0;t<frames;t++){const re=new Float64Array(N),im=new Float64Array(N);
  for(let i=0;i<N;i++)re[i]=(audio[t*hop+i]||0)*win[i];
  fft(re,im);const power=new Float64Array(N/2+1);
  for(let i=0;i<=N/2;i++)power[i]=re[i]*re[i]+im[i]*im[i];
  for(let m=0;m<nMels;m++){let s=0;
   for(let k=bin[m];k<bin[m+2]&&k<=N/2;k++){
    const w=k<bin[m+1]?(k-bin[m])/Math.max(1,bin[m+1]-bin[m])
     :(bin[m+2]-k)/Math.max(1,bin[m+2]-bin[m+1]);
    s+=power[k]*w;}
   out[t*nMels+m]=Math.log(Math.max(s,1e-5));}}
 return{data:out,frames};}
async function decodeAudioFile(file){
 const ctx=new (window.AudioContext||window.webkitAudioContext)({sampleRate:24000});
 const buf=await ctx.decodeAudioData(await file.arrayBuffer());
 const ch=buf.getChannelData(0);
 if(buf.sampleRate===24000)return ch.slice();
 const ratio=buf.sampleRate/24000,out=new Float32Array(Math.floor(ch.length/ratio));
 for(let i=0;i<out.length;i++)out[i]=ch[Math.floor(i*ratio)];
 return out;}
async function makePreset(refFile,refText,getFile,progress){
 const o=await loadOrt();
 const audio=await decodeAudioFile(refFile);
 progress("編碼參考聲線（"+(audio.length/24000).toFixed(1)+" 秒）");
 const mel=melSpectrogram(audio);
 const spk=await session("speaker_encoder",getFile,progress);
 const spkOut=await spk.run({mels:new o.Tensor("float32",mel.data,[1,mel.frames,128])});
 const spkEmbed=Array.from(spkOut[Object.keys(spkOut)[0]].data);
 const tok=await session("tokenizer_encoder",getFile,progress);
 const padded=new Float32Array(240000);padded.set(audio.subarray(0,240000));
 const codesOut=await tok.run({waveform:new o.Tensor("float32",padded,[1,240000])});
 const codes=codesOut[Object.keys(codesOut)[0]];
 const frames=Math.ceil(Math.min(audio.length,240000)/1920);
 const refCodes=[];
 for(let f=0;f<frames;f++){const frame=[];
  for(let g=0;g<16;g++)frame.push(Number(codes.data[g*codes.dims[2]+f]));
  refCodes.push(frame);}
 preset={version:1,kind:"qwen-en-voice-preset",refText,spkEmbed,refCodes};
 return preset;}
function sample(logits,rand,seen,step){
 const temp=0.7,topK=50,topP=0.9;
 const idx=Array.from(logits.keys()).filter(i=>i<CFG.vocab-1024||i===CFG.codec_eos)
  .filter(i=>step>=2||i!==CFG.codec_eos);
 for(const i of idx){let v=logits[i]/temp;
  if(seen.has(i))v=v>0?v/1.05:v*1.05;logits[i]=v;}
 idx.sort((a,b)=>logits[b]-logits[a]);
 const top=idx.slice(0,topK);let sum=0;const probs=top.map(i=>{const p=Math.exp(logits[i]-logits[top[0]]);sum+=p;return p;});
 let cum=0,cut=top.length;
 for(let i=0;i<top.length;i++){cum+=probs[i]/sum;if(cum>=topP){cut=i+1;break;}}
 let r=rand()*probs.slice(0,cut).reduce((a,b)=>a+b,0);
 for(let i=0;i<cut;i++){r-=probs[i];if(r<=0)return top[i];}
 return top[0];}
function wsola(x,ratio){ /* ratio>1 拉長 */
 const win=1024,hop=Math.floor(win/4),outLen=Math.floor(x.length*ratio);
 const out=new Float32Array(outLen+win),norm=new Float32Array(outLen+win);
 const hann=new Float32Array(win);
 for(let i=0;i<win;i++)hann[i]=0.5-0.5*Math.cos(2*Math.PI*i/win);
 for(let pos=0;pos<outLen;pos+=hop){
  let src=Math.floor(pos/ratio),best=src,bestScore=-Infinity;
  if(pos>0){for(let d=-256;d<=256;d+=16){const cand=src+d;if(cand<0||cand+win>x.length)continue;
   let s=0;for(let i=0;i<256;i+=4)s+=out[pos+i]*x[cand+i];
   if(s>bestScore){bestScore=s;best=cand;}}}
  for(let i=0;i<win&&best+i<x.length;i++){out[pos+i]+=x[best+i]*hann[i];norm[pos+i]+=hann[i];}}
 for(let i=0;i<out.length;i++)if(norm[i]>0.01)out[i]/=norm[i];
 return out.subarray(0,outLen);}
function postProcess(x){
 let y=wsola(x,1/0.90); /* atempo 0.90 */
 const resampled=new Float32Array(Math.floor(y.length/1.06));
 for(let i=0;i<resampled.length;i++){const p=i*1.06,j=Math.floor(p),f=p-j;
  resampled[i]=y[j]*(1-f)+(y[j+1]||0)*f;}
 y=wsola(resampled,1.06); /* pitch x1.06，時長還原 */
 let rms=0;for(const v of y)rms+=v*v;rms=Math.sqrt(rms/y.length)||1;
 const gain=Math.pow(10,-16/20)/rms;
 for(let i=0;i<y.length;i++)y[i]=Math.max(-1,Math.min(1,y[i]*gain));
 return y;}
function wavBlob(x,sr){
 const buf=new ArrayBuffer(44+x.length*2),v=new DataView(buf);
 const wstr=(o,s)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i));};
 wstr(0,"RIFF");v.setUint32(4,36+x.length*2,true);wstr(8,"WAVEfmt ");
 v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);
 v.setUint32(24,sr,true);v.setUint32(28,sr*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);
 wstr(36,"data");v.setUint32(40,x.length*2,true);
 x.forEach((s,i)=>v.setInt16(44+i*2,Math.max(-32768,Math.min(32767,s*32767)),true));
 return new Blob([buf],{type:"audio/wav"});}
async function generate(text,getFile,progress){
 if(!preset)throw new Error("未有內置參考聲線 preset，請重新整理頁面再試。");
 const t0=performance.now(),o=await loadOrt();
 const tok=await loadTokenizer(getFile);
 const enc=s=>Array.from(tok.encode(s,{add_special_tokens:false}));
 const inputIds=enc("<|im_start|>assistant\n"+text+"<|im_end|>\n<|im_start|>assistant\n");
 const refIds=enc("<|im_start|>assistant\n"+preset.refText+"<|im_end|>\n");
 tokenizer=null; /* 詞表結構用完即放，唔同嵌入表同時佔記憶體 */
 await loadEmbeddings(getFile,progress);
 const combined=[...refIds.slice(3,-2),...inputIds.slice(3,-5)];
 const need=[...new Set([...inputIds.slice(0,3),...combined,CFG.tts_pad,CFG.tts_bos,CFG.tts_eos])];
 progress("取文字嵌入（"+need.length+" 行，分片載入）");
 const rows=await textRows(need,getFile);
 const proj=ids=>projectRows(rows,ids);
 const pad=proj([CFG.tts_pad]),bos=proj([CFG.tts_bos]),eos=proj([CFG.tts_eos]);
 const codecRow=id=>emb.codec.subarray(id*CFG.H,(id+1)*CFG.H);
 const seq=[];
 const push=(arr,off)=>seq.push(arr.subarray(off||0,(off||0)+CFG.H));
 const role=proj(inputIds.slice(0,3));
 for(let i=0;i<3;i++)push(role,i*CFG.H);
 for(const cid of[CFG.think,CFG.think_bos,CFG.lang_en,CFG.think_eos]){
  const e=new Float32Array(CFG.H),c=codecRow(cid);
  for(let i=0;i<CFG.H;i++)e[i]=pad[i]+c[i];seq.push(e);}
 {const e=new Float32Array(CFG.H);
  for(let i=0;i<CFG.H;i++)e[i]=pad[i]+preset.spkEmbed[i];seq.push(e);}
 {const e=new Float32Array(CFG.H),c=codecRow(CFG.codec_pad);
  for(let i=0;i<CFG.H;i++)e[i]=bos[i]+c[i];seq.push(e);}
 const textEmb=proj(combined),T1=combined.length+1;
 rows.clear();emb.fc1w=emb.fc1b=emb.fc2w=emb.fc2b=null; /* 投影權重用完即放 */
 for(let n=0;n<T1;n++){const e=new Float32Array(CFG.H),c=codecRow(CFG.codec_pad);
  const src=n<combined.length?textEmb.subarray(n*CFG.H,(n+1)*CFG.H):eos;
  for(let i=0;i<CFG.H;i++)e[i]=src[i]+c[i];seq.push(e);}
 const frameEmbed=frame=>{const e=new Float32Array(CFG.H),c0=codecRow(frame[0]);
  for(let i=0;i<CFG.H;i++)e[i]=c0[i];
  for(let g=0;g<15;g++){const t=emb.cp[g].subarray(frame[g+1]*CFG.H,(frame[g+1]+1)*CFG.H);
   for(let i=0;i<CFG.H;i++)e[i]+=t[i];}
  return e;};
 {const e=new Float32Array(CFG.H),c=codecRow(CFG.codec_bos);
  for(let i=0;i<CFG.H;i++)e[i]=pad[i]+c[i];seq.push(e);}
 for(const frame of preset.refCodes){const e=frameEmbed(frame);
  for(let i=0;i<CFG.H;i++)e[i]+=pad[i];seq.push(e);}
 emb.cp=null; /* cp 嵌入表 120 MB：prefill 參考幀用完即放，
    decode 階段 session 載入完先重新讀入，唔同權重 buffer 疊加 */
 const T=seq.length,prefill=new Float32Array(T*CFG.H);
 seq.forEach((e,i)=>prefill.set(e,i*CFG.H));
 const pos=new BigInt64Array(3*T);
 for(let r=0;r<3;r++)for(let i=0;i<T;i++)pos[r*T+i]=BigInt(i);
 progress("預填 "+T+" 個位置（WebGPU 優先，否則 WASM）");
 const pre=await session("talker_prefill",getFile,progress);
 const preIn={inputs_embeds:new o.Tensor("float32",prefill,[1,T,CFG.H]),
  attention_mask:new o.Tensor("int64",new BigInt64Array(T).fill(1n),[1,T]),
  position_ids:new o.Tensor("int64",pos,[3,1,T])};
 let out=await pre.run(preIn);
 Object.values(preIn).forEach(disp);seq.length=0;
 const names=Object.keys(out);
 let logits=out[names[0]],hidden=out[names[1]];
 let pastK=out[names[2]],pastV=out[names[3]];
 if(!pastK||pastK.dims.length!==5){ /* 逐層 KV 輸出時堆疊 */
  const stack=arr=>{const d=arr[0].dims,data=new Float32Array(arr.length*arr[0].data.length);
   arr.forEach((t,i)=>data.set(t.data,i*t.data.length));
   return new o.Tensor("float32",data,[arr.length,...d]);};
  const kv=names.slice(2).map(n=>out[n]);
  pastK=stack(kv.filter((_,i)=>i%2===0));pastV=stack(kv.filter((_,i)=>i%2===1));}
 /* prefill 用完即釋放，唔同 decode＋code_predictor 三個大 session 同時存在；
    KV 輸出複製成獨立 tensor 先放 session，避免引用已釋放記憶體 */
 pastK=new o.Tensor("float32",pastK.data.slice(),pastK.dims);
 pastV=new o.Tensor("float32",pastV.data.slice(),pastV.dims);
 logits=new o.Tensor("float32",logits.data.slice(),logits.dims);
 hidden=new o.Tensor("float32",hidden.data.slice(),hidden.dims);
 Object.values(out).forEach(disp);out=null;
 await releaseOne("talker_prefill");
 const dec=await session("talker_decode",getFile,progress);
 const cp=await session("code_predictor",getFile,progress);
 emb.cp=[];for(let i=0;i<15;i++){const cf=await getFile("cp_codec_embedding_"+i+".npy");
  if(!cf)throw new Error("本機未有 cp_codec_embedding_"+i+".npy");
  emb.cp.push(parseNpy(await cf.arrayBuffer()));}
 const rand=rng(20261225),seen=new Set(),allCodes=[];
 const maxFrames=Math.min(375,Math.ceil(text.length*1.2)+75);
 let cur=T;
 for(let step=0;step<maxFrames;step++){
  const last=Float32Array.from(logits.data.subarray(logits.data.length-CFG.vocab));
  const g0=sample(last,rand,seen,step);
  if(g0===CFG.codec_eos)break;
  seen.add(g0);
  const frame=[g0];
  const talkerHidden=hidden.data.subarray(hidden.data.length-CFG.H);
  let cpIn=new Float32Array(2*CFG.H);
  cpIn.set(talkerHidden,0);cpIn.set(codecRow(g0),CFG.H);
  let cpK=new o.Tensor("float32",new Float32Array(0),[CFG.cpLayers,1,CFG.kvHeads,0,CFG.headDim]);
  let cpV=new o.Tensor("float32",new Float32Array(0),[CFG.cpLayers,1,CFG.kvHeads,0,CFG.headDim]);
  for(let g=0;g<15;g++){
   const cpOut=await cp.run({inputs_embeds:new o.Tensor("float32",cpIn,[1,g===0?2:1,CFG.H]),
    generation_steps:new o.Tensor("int64",BigInt64Array.from([BigInt(g)]),[1]),
    past_keys:cpK,past_values:cpV});
   const cn=Object.keys(cpOut);
   const cpLogits=cpOut[cn[0]].data;
   const tokId=sample(Float32Array.from(cpLogits.subarray(cpLogits.length-2048)),rand,new Set(),2);
   frame.push(tokId);disp(cpK);disp(cpV);disp(cpOut[cn[0]]);
   cpK=cpOut[cn[1]];cpV=cpOut[cn[2]];
   cpIn=emb.cp[g].subarray(tokId*CFG.H,(tokId+1)*CFG.H).slice();}
  disp(cpK);disp(cpV);
  allCodes.push(frame);
  if(step%10===0)progress("生成中：第 "+(step+1)+" 幀（每幀 80 毫秒），已用 "+
   ((performance.now()-t0)/1000).toFixed(0)+" 秒");
  const next=frameEmbed(frame);
  for(let i=0;i<CFG.H;i++)next[i]+=pad[i];
  const dpos=new BigInt64Array(3).fill(BigInt(cur));
  const decIn={inputs_embeds:new o.Tensor("float32",next,[1,1,CFG.H]),
   attention_mask:new o.Tensor("int64",new BigInt64Array(cur+1).fill(1n),[1,cur+1]),
   position_ids:new o.Tensor("int64",dpos,[3,1,1]),past_keys:pastK,past_values:pastV};
  out=await dec.run(decIn);
  disp(decIn.inputs_embeds);disp(decIn.attention_mask);disp(decIn.position_ids);
  const dn=Object.keys(out);
  disp(logits);disp(hidden);disp(pastK);disp(pastV);
  logits=out[dn[0]];hidden=out[dn[1]];pastK=out[dn[2]];pastV=out[dn[3]];
  cur++;}
 if(!allCodes.length)throw new Error("未生成任何音訊幀。");
 disp(logits);disp(hidden);disp(pastK);disp(pastV);
 await releaseOne("talker_decode");await releaseOne("code_predictor");
 emb=null; /* 嵌入表放晒先載入 codec 解碼器 */
 progress("解碼音訊（"+allCodes.length+" 幀）");
 const decoder=await session("tok_decoder_q4c8",getFile,progress).catch(async()=>{
  const f=await getFile("tok_decoder_q4c8.onnx");
  return o.InferenceSession.create(new Uint8Array(await f.arrayBuffer()),
   o.__opts());});
 const total=preset.refCodes.length+allCodes.length;
 const codes=new BigInt64Array(16*total);
 [...preset.refCodes,...allCodes].forEach((frame,f)=>{
  for(let g=0;g<16;g++)codes[g*total+f]=BigInt(frame[g]);});
 const codesT=new o.Tensor("int64",codes,[1,16,total]);
 const decOut=await decoder.run({codes:codesT});disp(codesT);
 let wav=decOut[Object.keys(decOut)[0]].data.slice();
 Object.values(decOut).forEach(disp);
 await releaseOne("tok_decoder_q4c8");
 try{await decoder.release();}catch(e){}
 const cut=Math.floor(preset.refCodes.length/total*wav.length);
 wav=wav.subarray(cut);
 wav=postProcess(wav);
 const secs=(performance.now()-t0)/1000,dur=wav.length/24000;
 progress("完成：音訊 "+dur.toFixed(1)+" 秒，生成用時 "+secs.toFixed(0)+
  " 秒（RTF "+(secs/dur).toFixed(1)+"）");
 return{blob:wavBlob(wav,24000),duration:dur,seconds:secs,frames:allCodes.length};}
async function releaseSessions(){
 for(const k of Object.keys(sessions)){
  try{await sessions[k].release();}catch(e){}delete sessions[k];}
 emb=null;tokenizer=null;}
window.QwenEn={FILES,TEXT_EMB_URL,generate,makePreset,release:releaseSessions,
 setPreset:p=>{preset=p;},getPreset:()=>preset,
 params:"temperature 0.7；seed 20261225；top_k 50；top_p 0.9；repetition_penalty 1.05；atempo 0.90；pitch x1.06；loudnorm -16 LUFS",
 sizeNote:"ONNX INT4 子集約 1.34 GB（talker 472 MB 共用、code predictor 335 MB、codec 解碼器 130 MB、參考編碼器 227 MB、嵌入表約 165 MB）；text_embedding 1.24 GB 不全下載，逐行 Range 取用。分段載入後峰值約 1 GB（權重 buffer＋WASM＋嵌入表），iPhone Safari 仍可能被系統終止，桌面 Chrome WebGPU 較穩妥。"};
})();
