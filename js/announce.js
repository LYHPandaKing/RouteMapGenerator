/* 專屬報站文字（隱藏部分）：只編輯朗讀文字，不生成聲音。
   入口：網址加上 #announce，或連續點按頁尾五次。 */
(function(){
"use strict";
const $=id=>document.getElementById(id);
const LANGS=[["yue","廣東話"],["en","English"],["zh","普通話"]];
const COMPANY={kmb:["九龍巴士公司","Kowloon Motor Bus Company","九龙巴士公司"],
lwb:["龍運巴士公司","Long Win Bus Company","龙运巴士公司"],
ctb:["城巴有限公司","Citybus Limited","城巴有限公司"],
nwfb:["新世界第一巴士服務有限公司","New World First Bus Services Limited","新世界第一巴士服务有限公司"],
nlb:["新大嶼山巴士有限公司","New Lantao Bus Company Limited","新大屿山巴士有限公司"],
mtr:["港鐵巴士","MTR Bus","港铁巴士"],kcr:["九廣鐵路巴士","Kowloon-Canton Railway Bus","九广铁路巴士"],
blank:["巴士公司","the bus company","巴士公司"]};
function numZh(s){const m=String(s||"").match(/^(\d+)([A-Za-z]*)$/);if(!m)return s;
const d="零一二三四五六七八九";let n=+m[1],r="";
if(n>=1000)r+=d[Math.floor(n/1000)]+"千",n%=1000;
if(n>=100)r+=d[Math.floor(n/100)]+"百",n%=100;
if(n>=10){const t=Math.floor(n/10);r+=(t>1?d[t]:"")+"十";n%=10;}
if(n)r+=d[n];return (r||"零")+m[2].toUpperCase();}
function simp(t){const m={"灣":"湾","藍":"蓝","廣":"广","邨":"邨","龍":"龙","鐵":"铁","車":"车","站":"站","轉":"转","場":"场","園":"园","門":"门","東":"东","區":"区","國":"国","際":"际","機":"机","樓":"楼","廈":"厦","廣":"广","慶":"庆","華":"华","榮":"荣","樂":"乐","興":"兴","觀":"观","塘":"塘","將":"将","軍":"军","澳":"澳","嶺":"岭","橋":"桥","隧":"隧","碼":"码","頭":"头","總":"总","線":"线","環":"环","灣":"湾","島":"岛","嶼":"屿","貝":"贝","雲":"云","鳳":"凤","凰":"凰","麗":"丽","晶":"晶","譽":"誉","港":"港","灣":"湾","櫸":"榉","樹":"树","街":"街","醫":"医","院":"院","衛":"卫","生":"生","署":"署","警":"警","處":"处","辦":"办","事":"事","務":"务","員":"员","會":"会","館":"馆","學":"学","校":"校","書":"书","銘":"铭","基":"基","德":"德","敬":"敬","康":"康","隆":"隆","福":"福","花":"花","興":"兴","田":"田","柏":"柏","景":"景","旺":"旺","角":"角","富":"富","豪":"豪","方":"方","酒":"酒","店":"店","九":"九","城":"城","太":"太","平":"平","道":"道","牛":"牛","下":"下","上":"上","中":"中","環":"环","尖":"尖","沙":"沙","咀":"咀","油":"油","麻":"麻","地":"地","佐":"佐","敦":"敦","深":"深","水":"水","埗":"埗","長":"长","荔":"荔","枝":"枝","葵":"葵","涌":"涌","荃":"荃","青":"青","衣":"衣","屯":"屯","元":"元","朗":"朗","天":"天","水":"水","圍":"围","粉":"粉","嶺":"岭","大":"大","埔":"埔","沙":"沙","田":"田","馬":"马","鞍":"鞍","山":"山","西":"西","貢":"贡","將":"将","軍":"军","澳":"澳","調":"调","景":"景","嶺":"岭","坑":"坑","口":"口","寶":"宝","琳":"琳","康":"康","城":"城","日":"日","出":"出","康":"康","樂":"乐","園":"园","杏":"杏","花":"花","邨":"邨","柴":"柴","灣":"湾","筲":"筲","箕":"箕","灣":"湾","西":"西","灣":"湾","河":"河","太":"太","古":"古","鰂":"鲗","魚":"鱼","涌":"涌","北":"北","角":"角","炮":"炮","台":"台","天":"天","后":"后","銅":"铜","鑼":"锣","灣":"湾","金":"金","鐘":"钟","中":"中","環":"环","上":"上","環":"环","西":"西","營":"营","盤":"盘","堅":"坚","尼":"尼","地":"地","香":"香","港":"港","仔":"仔","黃":"黄","竹":"竹","坑":"坑","鴨":"鸭","脷":"脷","洲":"洲","利":"利","東":"东","邨":"邨","海":"海","怡":"怡","半":"半","山":"山","薄":"薄","扶":"扶","林":"林","瑪":"玛","麗":"丽","醫":"医","院":"院","數":"数","碼":"码","港":"港","貝":"贝","沙":"沙","灣":"湾","華":"华","貴":"贵","邨":"邨","置":"置","富":"富","花":"花","園":"园","薄":"薄","扶":"扶","林":"林","道":"道"};
return String(t||"").split("").map(c=>m[c]||c).join("");}
function disp(e,hide){let tc=e.tc||"",en=e.en||"";
if(hide){tc=tc.split(/[,，]/)[0].trim();en=en.split(",")[0].trim();
if(e.type==="bbi"){const a=tc.match(/^.*?(?:轉車站|轉乘站)\s*-\s*(.+)$/);if(a)tc=a[1].trim();
const b=en.match(/^.*?BBI\s*-\s*(.+)$/i);if(b)en=b[1].trim();}}
return{tc,en};}
function stopsOf(p,dir){let list;
if(p.layout==="circular")list=(p.outbound||[]).concat(p.inbound||[]);
else list=dir==="inbound"?(p.inbound||[]):(p.outbound||[]);
const seen=new Set(),out=[];
list.forEach(e=>{if(!["stop","bbi","hospital","hotel","mtr","kcr"].includes(e.type||"stop"))return;
const d=disp(e,p.hideSupplement);if(!d.tc&&!d.en)return;
const k=d.tc+"|"+d.en;if(p.layout==="circular"&&seen.has(k))return;seen.add(k);out.push(d);});
return out;}
function termini(p,dir){const top=p.terminusTop||{},bot=p.terminusBottom||{};
return dir==="inbound"?{from:bot,to:top}:{from:top,to:bot};}
function generate(p,dir){const stops=stopsOf(p,dir),t=termini(p,dir);
const from={tc:t.from.tc||(stops[0]&&stops[0].tc)||"",en:t.from.en||(stops[0]&&stops[0].en)||""};
const to={tc:t.to.tc||(stops[stops.length-1]&&stops[stops.length-1].tc)||"",en:t.to.en||(stops[stops.length-1]&&stops[stops.length-1].en)||""};
const comp=COMPANY[p.companyPreset]||COMPANY.blank,route=p.routeNo||"",rz=numZh(route);
const items=[{label:"歡迎詞",yue:`各位乘客，歡迎乘搭${comp[0]}${rz}線。本班車將由${from.tc}開往${to.tc}。中途將有廣播，提示各位乘客落車。祝各位旅途愉快。`,
en:`Dear passengers, on behalf of ${comp[1]}, I would like to welcome you on board our route number ${route} to ${to.en}. Further announcements will be made as we approach various midway bus stops. It is our pleasure to have you on board and we wish you a pleasant journey.`,
zh:`各位乘客，欢迎乘坐${comp[2]}${rz}线。本班车将由${simp(from.tc)}开往${simp(to.tc)}。中途将有广播，提示各位乘客下车。祝各位旅途愉快。`}];
stops.forEach((s,i)=>{if(i===0)return;
if(i===stops.length-1)return;
items.push({label:s.tc||s.en,yue:`下一站係：${s.tc}。`,en:`The next stop is: ${s.en}.`,zh:`下一站是：${simp(s.tc)}。`});});
items.push({label:to.tc||to.en,yue:`下一站係：${to.tc}。`,en:`The next stop is: ${to.en}.`,zh:`下一站是：${simp(to.tc)}。`});
items.push({label:"到達總站",yue:`各位乘客，本班車已經到達${to.tc}，請各位乘客落車，多謝乘搭${rz}線。`,
en:`We have now arrived at ${to.en}. All passengers please alight here. Thank you for travelling on our route number ${route}.`,
zh:`各位乘客，本班车已经到达${simp(to.tc)}，请各位乘客下车，多谢乘坐${rz}线。`});
return items;}
let dir="outbound",mode="whole",items=[];
function saved(){try{return JSON.parse(APP.project.announceText||"{}");}catch(e){return{};}}
function snapshot(){try{const s=saved();s[dir]=items;
const dirs={};["outbound","inbound"].forEach(d=>{dirs[d]=Array.isArray(s[d])&&s[d].length?s[d]:generate(APP.project,d);});
localStorage.setItem("rmg-announce-items-v1",JSON.stringify({routeNo:APP.project.routeNo||"",companyPreset:APP.project.companyPreset||"",dirs,savedAt:Date.now()}));}catch(e){}}
function persist(){const s=saved();s[dir]=items;APP.project.announceText=JSON.stringify(s);snapshot();
if(typeof scheduleDraftSave==="function")scheduleDraftSave();}
function load(){if(typeof uiToProject==="function")uiToProject();
if(APP.project&&APP.project.layout==="circular")dir="outbound";
const s=saved();items=Array.isArray(s[dir])&&s[dir].length?s[dir]:generate(APP.project,dir);snapshot();render();
document.dispatchEvent(new CustomEvent("announce-items-changed"));}
function render(){const box=$("announceItems");if(!box)return;box.textContent="";
const circular=APP.project&&APP.project.layout==="circular",dirSel=$("announceDir");
if(circular){dir="outbound";if(dirSel.options.length!==1||dirSel.options[0].textContent!=="循環線")dirSel.innerHTML='<option value="outbound">循環線</option>';}
else if(dirSel.options.length!==2)dirSel.innerHTML='<option value="outbound">去程</option><option value="inbound">回程</option>';
dirSel.value=dir;
if(mode==="whole"){LANGS.forEach(([k,name])=>{const lab=document.createElement("label");
lab.className="field-label";lab.textContent=name;box.appendChild(lab);
const ta=document.createElement("textarea");ta.rows=14;ta.dataset.lang=k;
ta.value=items.map(i=>i[k]||"").join("\n\n");
ta.addEventListener("change",()=>{const parts=ta.value.split(/\n\s*\n/);
if(parts.length===items.length){items.forEach((it,i)=>it[k]=parts[i].trim());persist();}
else $("announceStatus").textContent="段落數目與項目不符，未有套用。";});
box.appendChild(ta);});return;}
items.forEach((it,idx)=>{const h=document.createElement("p");h.className="hint";
h.textContent=(idx+1)+". "+it.label;box.appendChild(h);
LANGS.forEach(([k,name])=>{const lab=document.createElement("label");
lab.className="field-label";lab.textContent=name;box.appendChild(lab);
const ta=document.createElement("textarea");ta.rows=k==="en"?3:2;ta.value=it[k]||"";
ta.addEventListener("input",()=>{it[k]=ta.value;persist();});box.appendChild(ta);});});}
const DISCOVERED_KEY="rmg-announce-discovered";
function discovered(){try{return localStorage.getItem(DISCOVERED_KEY)==="1";}catch(e){return false;}}
function show(open){const c=$("announceCard");if(!c)return;c.hidden=false;c.classList.add("collapsible");c.style.display="";
try{localStorage.setItem(DISCOVERED_KEY,"1");}catch(e){}
if(open){c.classList.add("open");load();
requestAnimationFrame(()=>c.scrollIntoView({behavior:"smooth",block:"start"}));}else{c.classList.remove("open");load();}}
function wanted(){return /(?:^|[#&?])announce(?:=1)?(?:$|[&#])/.test(location.hash+location.search)||location.hash.includes("announce");}
document.addEventListener("DOMContentLoaded",()=>{
if(!$("announceCard"))return;
$("announceDir").addEventListener("change",e=>{dir=e.target.value;load();});
const layoutMode=$("layoutMode");if(layoutMode)layoutMode.addEventListener("change",()=>setTimeout(load,50));
$("announceMode").addEventListener("change",e=>{mode=e.target.value;render();});
$("announceRegen").addEventListener("click",()=>{if(typeof uiToProject==="function")uiToProject();
items=generate(APP.project,dir);persist();render();document.dispatchEvent(new CustomEvent("announce-items-changed"));
$("announceStatus").textContent="已按現時站名重新生成。";});
let clicks=0,timer=null;const foot=document.querySelector("footer");
if(foot){foot.style.touchAction="manipulation";foot.style.padding="12px 4px";foot.style.cursor="pointer";
foot.addEventListener("pointerup",e=>{if(e.target.closest("a"))return;clicks++;clearTimeout(timer);
timer=setTimeout(()=>clicks=0,4000);if(clicks>=5){clicks=0;show(true);}});}
window.addEventListener("hashchange",()=>{if(wanted())show(true);});
if(wanted())show(true);else if(discovered())show(false);});
window.__announceGenerate=generate;
window.__announceItems=()=>items;
})();
