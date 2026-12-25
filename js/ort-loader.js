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
  ort.env.wasm.numThreads=(typeof crossOriginIsolated!=="undefined"&&crossOriginIsolated)
   ?Math.min(4,navigator.hardwareConcurrency||1):1;
  ort.env.wasm.proxy=false;
  /* import() 回傳 module namespace，屬性唯讀（iOS Safari 直接指派會拋
     "Attempted to assign to readonly property"）。複製成普通物件再加 __eps，
     env／InferenceSession 等仍指向原模組物件。 */
  return Object.assign({},ort,{__eps:gpu?["webgpu","wasm"]:["wasm"]});
  })().catch(e=>{promise=null;throw e;});
 return promise;}};
})();
