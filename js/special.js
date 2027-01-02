"use strict";
(function(){
const COMPANY={KMB:"九巴／龍運",CTB:"城巴",NLB:"嶼巴",GMB:"專線小巴"};
const $=id=>document.getElementById(id);
const search=$("specialSearch"),list=$("specialList"),status=$("specialStatus");
let events=[],items=[],eventId="",type="",company="",shownLimit=80;
const params=new URLSearchParams(location.search);
eventId=params.get("event")||"";type=params.get("type")||"";company=params.get("company")||"";search.value=params.get("q")||"";
function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n}
function currentEvent(){return events.find(e=>e.id===eventId)||events[0]}
function syncUrl(){const p=new URLSearchParams();if(eventId)p.set("event",eventId);if(search.value.trim())p.set("q",search.value.trim());if(type)p.set("type",type);if(company)p.set("company",company);history.replaceState(null,"",location.pathname+(p.toString()?"?"+p:""))}
function docLink(item){
 const refs=item.refs.join(" ");
 const m=refs.match(/[A-Z]{3}\d{4}---?\d{3}|[A-Z]{3}\d{4}-\d{3}/);
 if(item.company==="KMB"&&m){
  /* 通告編號寫 KBD2701-001，存檔檔名係 KBD2701---001；
     KBD2612 部分通告同樣三連字號，唔正規化會 404。 */
  const archived={"KBD2701-001":"KBD2701---001","KBD2701-002":"KBD2701---002",
   "KBD2612-051":"KBD2612---051","KBD2612-059":"KBD2612---059",
   "KBD2612-102":"KBD2612---102","KBD2612-104":"KBD2612---104",
   "KBD2612-111":"KBD2612---111"};
  return "assets/diversion-archive/2026-nye/kmb-notices/"+(archived[m[0]]||m[0])+".pdf";
 }
 if(item.company==="CTB"&&item.type==="特別線")return "assets/diversion-archive/2026-nye/citybus-nye-20261229.pdf";
 return "assets/diversion-archive/2026-nye/td-nye-2026-chi.pdf";
}
function filtered(ignore){
 const q=search.value.trim().toUpperCase();
 return items.filter(x=>x.eventId===(currentEvent()||{}).id&&
  (ignore==="type"||!type||x.type===type)&&
  (ignore==="company"||!company||x.company===company)&&
  (!q||x.search.includes(q)))
 .sort((a,b)=>{
   const ae=a.route.toUpperCase()===q?0:1,be=b.route.toUpperCase()===q?0:1;
   return ae-be||a.route.localeCompare(b.route,"en",{numeric:true})||a.company.localeCompare(b.company);
 });
}
function picker(root,options,value,onPick,cls){
 root.replaceChildren();
 for(const o of options){const b=el("button",cls,o.label);b.type="button";b.setAttribute("aria-pressed",String(o.value===value));if(o.value===value)b.classList.add("active");b.onclick=()=>onPick(o.value);root.append(b)}
}
function renderPickers(){
 picker($("specialEventPicker"),events.map(e=>({value:e.id,label:e.title})),currentEvent()?.id,v=>{eventId=v;shownLimit=80;render()},"special-chip");
 const ev=currentEvent();$("specialEventSummary").textContent=ev?`${ev.date}・${ev.summary||""}`:"";
 const tc=filtered("type"),cc=filtered("company");
 const count=(arr,fn)=>arr.filter(fn).length;
 picker($("specialTypePicker"),[{value:"",label:`全部 ${tc.length}`},{value:"特別線",label:`特別線 ${count(tc,x=>x.type==="特別線")}`},{value:"改道",label:`改道 ${count(tc,x=>x.type==="改道")}`}],type,v=>{type=v;shownLimit=80;render()},"special-seg");
 const comps=[...new Set(items.filter(x=>x.eventId===ev?.id).map(x=>x.company))];
 picker($("specialCompanyPicker"),[{value:"",label:`全部公司 ${cc.length}`},...comps.map(c=>({value:c,label:`${COMPANY[c]||c} ${count(cc,x=>x.company===c)}`}))],company,v=>{company=v;shownLimit=80;render()},"special-chip");
 for(const root of [$("specialDocs"),$("specialDocsMobile")]){
  root.replaceChildren();
  for(const d of ev?.documents||[]){const a=el("a","",d.title);a.href=d.file;a.target="_blank";a.rel="noopener";root.append(a)}
 }
}
function render(){
 if(!events.length)return;syncUrl();renderPickers();
 const rows=filtered();list.replaceChildren();
 for(const item of rows.slice(0,shownLimit)){
  const row=el("div","special-row");
  const a=el("a","special-row-main");
  a.href="routemap.html?"+new URLSearchParams({company:item.company,route:item.route,special:item.collectionId});
  const left=el("span","special-row-left");left.append(el("strong","special-route-no",item.route),el("span","special-route-meta",`${COMPANY[item.company]||item.company}・${item.type}`));
  const mid=el("span","special-row-mid");mid.append(el("span","special-route-name",item.names),el("span","special-route-notice",item.notice));
  a.append(left,mid);
  const doc=el("a","special-doc-link");doc.href=docLink(item);doc.target="_blank";doc.rel="noopener";doc.title="通告原文";doc.setAttribute("aria-label",item.route+" 通告原文");
  doc.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 2h8l4 4v16H6z" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M14 2v5h5M9 12h6M9 16h6" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
  row.append(a,doc);list.append(row);
 }
 if(rows.length>shownLimit){const more=el("button","special-more",`顯示更多（尚有 ${rows.length-shownLimit} 條）`);more.type="button";more.onclick=()=>{shownLimit+=80;render()};list.append(more)}
 status.textContent=rows.length?`顯示 ${Math.min(rows.length,shownLimit)}／${rows.length} 條；點按路線即入路線圖保存版。`:"沒有符合條件的保存路線。";
}
async function load(){
 try{
  const index=await fetch("assets/special-days.json?v=489").then(r=>{if(!r.ok)throw Error(r.status);return r.json()});
  events=index.events||[];if(!events.some(e=>e.id===eventId))eventId=events[0]?.id||"";
  items=[];
  for(const event of events)for(const c of event.collections){
   const data=await fetch(c.file+"?v=489").then(r=>{if(!r.ok)throw Error(r.status);return r.json()});
   for(const route of data.routes||[]){
    const dirs=route.directions||[];
    const names=[...new Set(dirs.map(d=>`${d.orig_tc||""} → ${d.dest_tc||""}`))].join("；");
    const refs=[...new Set(dirs.map(d=>d.notice?.ref).filter(Boolean))];
    const notice=[...new Set(dirs.map(d=>d.notice).filter(Boolean).map(n=>`${n.service}`+(n.fare!=null?`・全程 $${Number(n.fare).toFixed(1)}`:"")+(n.ref?`・來源 ${n.ref}`:"")))].join("；");
    const stops=dirs.flatMap(d=>(d.stops||[]).flatMap(s=>[s[1],s[2]])).join(" ");
    items.push({eventId:event.id,company:route.company,route:String(route.route),type:c.type,collectionId:c.id,names,notice,refs,
      search:`${route.route} ${COMPANY[route.company]||""} ${names} ${stops} ${refs.join(" ")}`.toUpperCase()});
   }
  }
  render();loadQuarantine();if(matchMedia("(min-width:901px)").matches)search.focus();
 }catch(e){status.textContent="未能載入特別日子紀錄，請稍後重新整理。";status.classList.add("status-error")}
}
async function loadQuarantine(){
 try{
  const st=await fetch("assets/auto-publish-status.json?v=489").then(r=>r.ok?r.json():null);
  const items=(st?.quarantine||[]).filter(x=>x.tier==="medium");
  const box=$("specialQuarantine");if(!items.length){box.hidden=true;return}
  box.hidden=false;box.replaceChildren(el("strong","","未核實（隔離，未入搜尋）"));
  for(const x of items.slice(0,20)){
   const row=el("div","special-quarantine-row",`${x.route||""} ${x.orig_tc||""} → ${x.dest_tc||""}・信心 ${x.score}・缺：${(x.gaps||[]).join("、")}`);
   if(x.source_url){const a=el("a","","官方原文");a.href=x.source_url;a.target="_blank";a.rel="noopener";row.append(" ",a)}
   box.append(row);
  }
 }catch(e){}
}
search.addEventListener("input",()=>{shownLimit=80;render()});
const dlg=$("specialDocsDialog");
$("specialDocsBtn").onclick=()=>{dlg.showModal();$("specialDocsBtn").setAttribute("aria-expanded","true")};
$("specialDocsClose").onclick=()=>dlg.close();
dlg.addEventListener("close",()=>$("specialDocsBtn").setAttribute("aria-expanded","false"));
load();
})();
