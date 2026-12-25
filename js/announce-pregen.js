/* 後台預生成報站音檔：優先直接播放 repo 內已生成檔案，
   未有先交回本機模型生成。清單 assets/announce/manifest.json */
(function(){
"use strict";
var manifestP=null;
function norm(s){return String(s||"").replace(/\(/g,"（").replace(/\)/g,"）").replace(/\s+/g,"").trim();}
function routeNo(){
 try{if(window.APP&&APP.project&&APP.project.routeNo)return APP.project.routeNo;}catch(e){}
 try{var s=JSON.parse(localStorage.getItem("rmg-announce-items-v1")||"null");
  if(s&&s.routeNo)return s.routeNo;}catch(e){}
 return window.__announceRouteNo||"";
}
function manifest(){
 if(!manifestP)manifestP=fetch("assets/announce/manifest.json",{cache:"no-cache"})
  .then(function(r){return r.ok?r.json():null;}).catch(function(){return null;});
 return manifestP;
}
window.__pregenBlob=async function(lang,item){
 try{
  var m=await manifest();if(!m||!Array.isArray(m.entries))return null;
  var route=String(routeNo()||"").toUpperCase();
  var label=norm(item&&(item.label||item));
  var suffix={yue:"y",en:"e",zh:"p"}[lang];if(!suffix)return null;
  var e=m.entries.find(function(x){
   return String(x.route||"").toUpperCase()===route&&
    norm(x.label)===label&&x.lang===suffix;});
  if(!e||!e.file)return null;
  var r=await fetch(e.file);if(!r.ok)return null;
  return{blob:await r.blob(),cached:true,pregenerated:true};
 }catch(err){return null;}
};
})();
