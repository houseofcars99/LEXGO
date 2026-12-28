#!/usr/bin/env node
/**
 * Controlled, idempotent public legal metadata collection.
 *
 * Usage:
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/sync-legal-index.mjs eli DU 2026 0 10
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/sync-legal-index.mjs saos 0 10
 *
 * Run from an operator-only scheduled job, never in the browser or a client API.
 * Every execution advances at most the requested number of pages, persists in batches,
 * and prints progress for a future external scheduler to record its checkpoint.
 * Data is public official source metadata; do not ingest proprietary commentaries.
 */
import {createClient} from '@supabase/supabase-js';
const base=process.env.SUPABASE_URL;
const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
if(!base||!key){console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.');process.exit(2);}
const db=createClient(base,key,{auth:{persistSession:false,autoRefreshToken:false}});
const [type,a,b,c,d]=process.argv.slice(2);
const sleep=t=>new Promise(resolve=>setTimeout(resolve,t));
function int(v,fallback,min=0,max=20000000){
 const n=v===undefined?fallback:Number(v);
 if(!Number.isInteger(n)||n<min||n>max)throw Error('Invalid numeric argument: '+v);
 return n;
}
async function get(url){
 const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),30000);
 try{
  const res=await fetch(url,{headers:{Accept:'application/json','User-Agent':'LEXGO public law index 1.0'},signal:controller.signal});
  if(!res.ok)throw Error('Official source HTTP '+res.status+' for '+url);
  return await res.json();
 }finally{clearTimeout(timeout);}
}
function published(raw){return /^\d{4}-\d{2}-\d{2}$/.test(String(raw||''))?raw:null;}
async function save(rows){
 if(!rows.length)return;
 for(let i=0;i<rows.length;i+=75){
  const {error}=await db.from('legal_source_index').upsert(rows.slice(i,i+75),{onConflict:'id'});
  if(error)throw Error('Database metadata upsert failed: '+error.message);
 }
}
function eli(item){
 const pub=String(item.publisher||'DU').toUpperCase();
 const year=Number(item.year),position=Number(item.pos||item.position);
 if(!['DU','MP'].includes(pub)||!Number.isInteger(year)||!Number.isInteger(position)||position<1)return null;
 const id=pub+'/'+year+'/'+position;
 return {id:'ELI:'+id,source:'ELI',title:String(item.title||id).slice(0,600),
  identifier:String(item.displayAddress||id).slice(0,150),
  public_url:'https://eli.gov.pl/eli/'+id+'/ogl',
  published_date:published(item.promulgation||item.announcementDate),
  metadata:{status:item.status||null,changeDate:item.changeDate||null,inForce:item.inForce||null},
  last_checked_at:new Date().toISOString()};
}
function saos(item){
 const id=Number(item.id);if(!Number.isSafeInteger(id)||id<1)return null;
 const number=(item.courtCases||[]).map(x=>x.caseNumber).filter(Boolean).join(', ');
 return {id:'SAOS:'+id,source:'SAOS',
  title:[number,item.judgmentDate,item.courtType].filter(Boolean).join(' · ').slice(0,600)||'Orzeczenie '+id,
  identifier:number.slice(0,150),public_url:'https://www.saos.org.pl/judgments/'+id,
  published_date:published(item.judgmentDate),
  metadata:{courtType:item.courtType||null,judgmentType:item.judgmentType||null},
  last_checked_at:new Date().toISOString()};
}
let written=0;
if(type==='eli'){
 const publisher=String(a||'DU').toUpperCase();
 if(!['DU','MP'].includes(publisher))throw Error('Publisher DU or MP required.');
 const year=int(b,new Date().getUTCFullYear(),1918,2100);
 const offset=int(c,0);
 const pages=int(d,10,1,100);
 // The Sejm API exposes a publisher/year list at /eli/acts/DU/2026.
 // /eli/acts/search?publisher=... was not an official supported endpoint.
 const payload=await get('https://api.sejm.gov.pl/eli/acts/'+publisher+'/'+year);
 const items=Array.isArray(payload)?payload:(payload.items||[]);
 const selected=items.slice(offset,offset+pages*100);
 const rows=selected.map(eli).filter(Boolean);
 await save(rows);written+=rows.length;
 console.log(JSON.stringify({source:'ELI',year,publisher,totalAvailable:items.length,offset,
    count:rows.length,nextOffset:offset+selected.length,finished:offset+selected.length>=items.length}));
}else if(type==='saos'){
 const page=int(a,0),pages=int(b,10,1,100);
 for(let i=0;i<pages;i++){
  const current=page+i;
  const url='https://www.saos.org.pl/api/dump/judgments?pageSize=100&pageNumber='+current;
  const payload=await get(url);
  const items=Array.isArray(payload)?payload:(payload.items||[]);
  const rows=items.map(saos).filter(Boolean);
  await save(rows);written+=rows.length;
  console.log(JSON.stringify({source:'SAOS',page:current,count:rows.length,nextPage:current+1}));
  if(items.length<100)break;
  await sleep(350);
 }
}else{
 console.error('Usage: eli DU 2026 [offset] [pages] | saos [page] [pages]');
 process.exit(2);
}
console.log(JSON.stringify({finished:true,storedOrUpdated:written}));
