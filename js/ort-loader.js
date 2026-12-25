/* ONNX Runtime Web 統一載入：有 WebGPU 用 webgpu(jsep) 版，否則（iOS Safari）
   用純 wasm 版。webgpu 版喺無 WebGPU 裝置會 initWasm 失敗，唔可作後備。 */
(function(){
"use strict";
const V="1.23.2",BASE="https://cdn.jsdelivr.net/npm/onnxruntime-web@"+V+"/dist/";
let promise=null;
window.OrtLoader={load(){
 if(promise)return promise;
 promise=(async()=>{
  let gpu=false;
  try{gpu=!!(navigator.gpu&&await navigator.gpu.requestAdapter());}catch(e){}
  const ort=await import(BASE+(gpu?"ort.webgpu.min.mjs":"ort.wasm.min.mjs"));
  const stem=gpu?"ort-wasm-simd-threaded.jsep":"ort-wasm-simd-threaded";
  ort.env.wasm.wasmPaths={mjs:BASE+stem+".mjs",wasm:BASE+stem+".wasm"};
  /* 單線程：多線程 WASM heap 同 arena 係 iPhone Safari reload 主因之一 */
  ort.env.wasm.numThreads=1;
  ort.env.wasm.proxy=false;
  /* import() 回傳 module namespace，屬性唯讀（iOS Safari 直接指派會拋
     "Attempted to assign to readonly property"）。複製成普通物件再加 __eps，
     env／InferenceSession 等仍指向原模組物件。 */
  const eps=gpu?["webgpu","wasm"]:["wasm"];
  /* 低記憶體 session 選項：關 CPU arena／mem pattern（兩者會預留同
     保留大塊 WASM heap 唔還），sequential 執行，單線程，圖優化 basic
     避免 "all" 喺載入時複製常數。extra 可覆寫 executionProviders。 */
  const opts=extra=>Object.assign({executionProviders:eps,
   graphOptimizationLevel:"basic",executionMode:"sequential",
   enableCpuMemArena:false,enableMemPattern:false,
   interOpNumThreads:1,intraOpNumThreads:1},extra||{});
  return Object.assign({},ort,{__eps:eps,__opts:opts});
  })().catch(e=>{promise=null;throw e;});
 return promise;}};
})();
