/* 三語模型各自一個 zip：網站串流打包下載（store，不壓縮已量化權重），
   匯入支援 zip 解壓（store／deflate）。大檔用 File System Access 串流寫入，
   不把整個 zip 載入記憶體；不支援的瀏覽器改逐檔下載並如實提示。 */
(function(){
"use strict";
const CRC=(()=>{const t=new Uint32Array(256);
 for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c;}
 return t;})();
function crcUpdate(crc,chunk){let c=crc^0xFFFFFFFF;
 for(let i=0;i<chunk.length;i++)c=CRC[(c^chunk[i])&0xFF]^(c>>>8);
 return c^0xFFFFFFFF;}
function dosTime(d){return{time:((d.getHours()&31)<<11)|((d.getMinutes()&63)<<5)|((d.getSeconds()>>1)&31),
 date:(((Math.max(1980,d.getFullYear())-1980)&127)<<9)|(((d.getMonth()+1)&15)<<5)|(d.getDate()&31)};}
async function downloadZip(zipName,files,progress){
 /* files: [{label,url}] 或 [{label,blob}] */
 let handle=null,opfsFile=null;
 if(window.showSaveFilePicker){
  handle=await window.showSaveFilePicker({suggestedName:zipName,
   types:[{description:"ZIP",accept:{"application/zip":[".zip"]}}]});}
 else if(navigator.storage&&navigator.storage.getDirectory){
  /* iPhone Safari：串流寫入 OPFS，再以檔案連結下載，不載入記憶體 */
  const root=await navigator.storage.getDirectory();
  const dir=await root.getDirectoryHandle("announce-zips",{create:true});
  handle=await dir.getFileHandle(zipName,{create:true});opfsFile=handle;}
 else throw new Error("此瀏覽器不支援串流儲存大檔案。請改用「下載至本機」逐檔下載快取。");
 const writable=await handle.createWritable();
 let offset=0;const central=[];const enc=new TextEncoder();
 const write=async chunk=>{await writable.write(chunk);offset+=chunk.length;};
 try{
  for(let idx=0;idx<files.length;idx++){const f=files[idx];
   progress(idx+1,files.length,0,"打包 "+f.label);
   const name=enc.encode(f.label),dt=dosTime(new Date());
   const localOffset=offset;
   const head=new DataView(new ArrayBuffer(30));
   head.setUint32(0,0x04034b50,true);head.setUint16(4,20,true);
   head.setUint16(6,0x0808,true); /* UTF-8 + data descriptor */
   head.setUint16(8,0,true);head.setUint16(10,dt.time,true);head.setUint16(12,dt.date,true);
   head.setUint16(26,name.length,true);
   await write(new Uint8Array(head.buffer));await write(name);
   let crc=0,size=0;
   const stream=f.blob?f.blob.stream():(await (async()=>{
     const r=await fetch(f.url);if(!r.ok)throw new Error(f.label+" 下載失敗 HTTP "+r.status);
     return r;})()).body;
   const reader=stream.getReader();
   for(;;){const{done,value}=await reader.read();if(done)break;
    crc=crcUpdate(crc,value);size+=value.length;await write(value);
    progress(idx+1,files.length,0,"打包 "+f.label+"："+Math.round(size/1048576)+" MB");}
   const desc=new DataView(new ArrayBuffer(16));
   desc.setUint32(0,0x08074b50,true);desc.setUint32(4,crc>>>0,true);
   desc.setUint32(8,size,true);desc.setUint32(12,size,true);
   await write(new Uint8Array(desc.buffer));
   central.push({name,crc:crc>>>0,size,localOffset,dt});
   progress(idx+1,files.length,1,f.label+" 已入 zip（"+Math.round(size/1048576)+" MB）");}
  const cdStart=offset;
  for(const e of central){
   const head=new DataView(new ArrayBuffer(46));
   head.setUint32(0,0x02014b50,true);head.setUint16(4,20,true);head.setUint16(6,20,true);
   head.setUint16(8,0x0808,true);head.setUint16(10,0,true);
   head.setUint16(12,e.dt.time,true);head.setUint16(14,e.dt.date,true);
   head.setUint32(16,e.crc,true);head.setUint32(20,e.size,true);head.setUint32(24,e.size,true);
   head.setUint16(28,e.name.length,true);head.setUint32(42,e.localOffset,true);
   await write(new Uint8Array(head.buffer));await write(e.name);}
  const end=new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true);
  end.setUint16(8,central.length,true);end.setUint16(10,central.length,true);
  end.setUint32(12,offset-cdStart,true);end.setUint32(16,cdStart,true);
  await write(new Uint8Array(end.buffer));
  await writable.close();
  if(opfsFile){const file=await opfsFile.getFile();
   const url=URL.createObjectURL(file);const a=document.createElement("a");
   a.href=url;a.download=zipName;document.body.appendChild(a);a.click();a.remove();
   setTimeout(()=>URL.revokeObjectURL(url),60000);}
  return{bytes:offset,files:central.length};}
 catch(e){try{await writable.abort();}catch(_){}throw e;}}
async function readZipEntries(file){
 const tailSize=Math.min(file.size,65557);
 const tail=new Uint8Array(await file.slice(file.size-tailSize).arrayBuffer());
 let eocd=-1;
 for(let i=tail.length-22;i>=0;i--)
  if(tail[i]===0x50&&tail[i+1]===0x4B&&tail[i+2]===0x05&&tail[i+3]===0x06){eocd=i;break;}
 if(eocd<0)throw new Error("不是有效的 zip 檔案。");
 const v=new DataView(tail.buffer,tail.byteOffset);
 const count=v.getUint16(eocd+10,true),cdSize=v.getUint32(eocd+12,true),cdOff=v.getUint32(eocd+16,true);
 const cd=new Uint8Array(await file.slice(cdOff,cdOff+cdSize).arrayBuffer());
 const cv=new DataView(cd.buffer,cd.byteOffset),dec=new TextDecoder();
 const entries=[];let p=0;
 for(let i=0;i<count;i++){
  if(cv.getUint32(p,true)!==0x02014b50)break;
  const method=cv.getUint16(p+10,true),compSize=cv.getUint32(p+20,true),
   size=cv.getUint32(p+24,true),nameLen=cv.getUint16(p+28,true),
   extraLen=cv.getUint16(p+30,true),commentLen=cv.getUint16(p+32,true),
   localOff=cv.getUint32(p+42,true);
  const name=dec.decode(cd.subarray(p+46,p+46+nameLen));
  entries.push({name,method,compSize,size,localOff});
  p+=46+nameLen+extraLen+commentLen;}
 return entries;}
async function entryBlob(file,entry){
 const head=new Uint8Array(await file.slice(entry.localOff,entry.localOff+30).arrayBuffer());
 const v=new DataView(head.buffer,head.byteOffset);
 const nameLen=v.getUint16(26,true),extraLen=v.getUint16(28,true);
 const start=entry.localOff+30+nameLen+extraLen;
 const raw=file.slice(start,start+entry.compSize);
 if(entry.method===0)return raw;
 if(entry.method===8){
  if(typeof DecompressionStream==="undefined")
   throw new Error("此瀏覽器不支援 zip deflate 解壓，請先在裝置解壓再匯入檔案。");
  const stream=raw.stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return await new Response(stream).blob();}
 throw new Error("zip 壓縮方法 "+entry.method+" 不支援。");}
window.ModelZip={downloadZip,readZipEntries,entryBlob};
})();
