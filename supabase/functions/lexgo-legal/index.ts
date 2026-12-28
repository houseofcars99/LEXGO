import {createClient} from "npm:@supabase/supabase-js@2.57.0";
/* Authenticated, tenant-scoped verification of existence/metadata of legal sources.
   Never represent a search hit as proof of the proposition asserted in a pleading. */
const URL=Deno.env.get("SUPABASE_URL")||"";
const ANON=Deno.env.get("SUPABASE_ANON_KEY")||"";
const SERVER=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
const ORIGINS=["https://lexgo-ecru-nu.vercel.app","http://localhost:5173"];
const uuid=x=>typeof x==="string"&&/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(x);
function response(body,status,origin){
 return new Response(JSON.stringify(body),{status,headers:{
 "Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin",
 "Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info",
 "Access-Control-Allow-Methods":"POST, OPTIONS"}});
}
const err=(code,origin,status=400)=>response({ok:false,error:code},status,origin);
async function readJson(url){
 const abort=new AbortController();const timeout=setTimeout(()=>abort.abort(),9000);
 try{
  const result=await fetch(url,{headers:{"Accept":"application/json","User-Agent":"LEXGO-Legal-Research/1.0 (legal research integration)"},
    signal:abort.signal,redirect:"error"});
  if(result.status===404)return null;
  if(!result.ok)throw Error("SOURCE_HTTP_"+result.status);
  const size=Number(result.headers.get("content-length")||0);
  if(size>3500000)throw Error("SOURCE_TOO_LARGE");
  const raw=await result.text();if(raw.length>3500000)throw Error("SOURCE_TOO_LARGE");
  return JSON.parse(raw);
 }finally{clearTimeout(timeout)}
}
function norm(x){return String(x||"").replace(/\s+/g," ").trim().toUpperCase()}
function snip(x,n=320){return String(x||"").replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim().slice(0,n)}
function asSaos(item){
 const number=(item.courtCases||[]).map(c=>c.caseNumber).filter(Boolean).join("; ");
 const id=Number(item.id);
 if(!Number.isSafeInteger(id)||id<1)return null;
 return {kind:"saos",verified:"metadata",source:"SAOS",id,
   title:[number,item.judgmentDate,item.division?.court?.name||item.courtType].filter(Boolean).join(" · ").slice(0,320),
   identifier:number,date:item.judgmentDate||null,
   snippet:snip(item.textContent||item.summary||""),url:"https://www.saos.org.pl/judgments/"+id};
}
async function saosSearch(query,exact){
 const q=new URL("https://www.saos.org.pl/api/search/judgments");
 q.searchParams.set("pageSize","10");q.searchParams.set("pageNumber","0");
 q.searchParams.set(exact?"caseNumber":"all",query);
 const result=await readJson(q.toString());
 const items=(result?.items||[]).map(asSaos).filter(Boolean);
 return exact?items.filter(i=>norm(i.identifier).split("; ").includes(norm(query))):items;
}
async function eliLookup(publisher,year,position){
 const pub=String(publisher||"DU").toUpperCase();
 const y=Number(year),p=Number(position);
 if(!["DU","MP"].includes(pub)||!Number.isInteger(y)||y<1918||y>2100||!Number.isInteger(p)||p<1||p>99999)
  throw Error("INVALID_ELI_ID");
 const result=await readJson("https://api.sejm.gov.pl/eli/acts/"+pub+"/"+y+"/"+p);
 if(!result)return null;
 const id=pub+"/"+y+"/"+p;
 return {kind:"eli",verified:"metadata",source:"ELI / Kancelaria Sejmu",id,
  title:String(result.title||id).slice(0,420),
  identifier:(pub==="DU"?"Dz.U.":"M.P.")+" "+y+" poz. "+p,
  date:result.promulgation||result.announcementDate||null,
  status:result.status||null,inForce:result.inForce||null,
  url:"https://eli.gov.pl/eli/"+id+"/ogl",
  snippet:result.status?"Status w metadanych: "+String(result.status).slice(0,120):""};
}
/** Persist metadata from authenticated source lookups in a shared public-law index.
 * Only public official records. No client cases or copyrighted commentary.
 */
async function cachePublicSources(items){
 if(!SERVER||!Array.isArray(items)||!items.length)return;
 const admin=createClient(URL,SERVER,{auth:{persistSession:false,autoRefreshToken:false}});
 const rows=items.filter(Boolean).slice(0,20).map(item=>({
  id:(item.kind==="eli"?"ELI:":"SAOS:")+String(item.id),
  source:item.kind==="eli"?"ELI":"SAOS",
  title:String(item.title||item.identifier||"").slice(0,600),
  identifier:String(item.identifier||"").slice(0,150),
  public_url:String(item.url||"").slice(0,1200),
  published_date:/^\\d{4}-\\d{2}-\\d{2}$/.test(String(item.date||""))?item.date:null,
  metadata:{status:item.status||null,inForce:item.inForce||null},
  last_checked_at:new Date().toISOString()
 })).filter(x=>x.title&&x.public_url);
 if(rows.length){
  const {error}=await admin.from("legal_source_index").upsert(rows,{onConflict:"id"});
  if(error)console.error("Legal metadata cache failed:",error.code);
 }
}

function eliCitations(text){
 const results=[];const re=/\b(?:Dz\.?\s*U\.?|Dz\.U\.)\s*(?:z\s*)?(\d{4})\s*(?:r\.?\s*)?(?:(?:Nr|nr)\s*\d+\s*,?\s*)?poz\.?\s*(\d{1,5})/gi;
 for(const m of text.matchAll(re)){const key=m[1]+"/"+m[2];if(!results.some(x=>x.key===key))results.push({key,raw:m[0],year:Number(m[1]),position:Number(m[2])});if(results.length>=8)break;}
 return results;
}
function signatures(text){
 const out=[]; const re=/\b(?:[IVX]{1,6}\s+)?(?:CZP|CSK|CZ|PK|KZP|ACa|AGa|APa|C|K|Co|Ns|GC|Ga|GZ|SA|OSK|FSK|GSK)\s+\d{1,6}\s*\/\s*\d{2,4}\b/gi;
 for(const m of text.matchAll(re)){const val=m[0].replace(/\s+/g," ").trim();if(!out.some(x=>norm(x)===norm(val)))out.push(val);if(out.length>=8)break;}
 return out;
}
Deno.serve(async req=>{
 const origin=req.headers.get("Origin")||"";
 if(!ORIGINS.includes(origin))return err("ORIGIN_FORBIDDEN","null",403);
 if(req.method==="OPTIONS")return response({ok:true},200,origin);
 if(req.method!=="POST")return err("METHOD_NOT_ALLOWED",origin,405);
 if(!URL||!ANON)return err("NOT_CONFIGURED",origin,503);
 let body;
 try{const raw=await req.text();if(raw.length>32000)throw Error();body=JSON.parse(raw);}catch{return err("BAD_REQUEST",origin);}
 const bearer=req.headers.get("authorization")||"";
 if(!bearer.startsWith("Bearer "))return err("AUTH_REQUIRED",origin,401);
 const db=createClient(URL,ANON,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:bearer}}});
 const auth=await db.auth.getUser(bearer.slice(7));
 const user=auth.data?.user;
 if(auth.error||!user)return err("AUTH_REQUIRED",origin,401);
 if(!uuid(body.organization_id))return err("BAD_ORGANIZATION",origin);
 const {data:member,error:memberError}=await db.from("memberships").select("organization_id")
  .eq("organization_id",body.organization_id).eq("user_id",user.id).maybeSingle();
 if(memberError||!member)return err("NOT_FOUND_OR_FORBIDDEN",origin,403);
 try{
  if(body.action==="search"){
   if(body.kind==="saos"){
    const query=String(body.query||"").trim().slice(0,150);
    if(query.length<3)return err("QUERY_TOO_SHORT",origin);
    const items=await saosSearch(query,Boolean(body.exact));
    await cachePublicSources(items);
    return response({ok:true,items,source:"SAOS",checkedAt:new Date().toISOString()},200,origin);
   }
   if(body.kind==="eli"){
    const item=await eliLookup(body.publisher,body.year,body.position);
    if(item)await cachePublicSources([item]);
    return response({ok:true,items:item?[item]:[],source:"ELI",checkedAt:new Date().toISOString()},200,origin);
   }
   return err("UNKNOWN_SOURCE",origin);
  }
  if(body.action==="verify"){
   const txt=String(body.text||"").slice(0,18000);
   const eli=eliCitations(txt).slice(0,5);
   const cases=signatures(txt).slice(0,5);
   if(!eli.length&&!cases.length)return response({ok:true,results:[],notice:"Brak rozpoznanych numerów publikacyjnych Dz.U. lub sygnatur w podanym tekście."},200,origin);
   const matches=await Promise.allSettled([
    ...eli.map(async x=>({citation:x.raw,kind:"eli",found:await eliLookup("DU",x.year,x.position)})),
    ...cases.map(async x=>({citation:x,kind:"saos",found:(await saosSearch(x,true))[0]||null}))
   ]);
   await cachePublicSources(matches.filter(r=>r.status==="fulfilled").map(r=>r.value.found).filter(Boolean));
   const results=matches.map((r,i)=>{
     const citation=i<eli.length?eli[i].raw:cases[i-eli.length];
     if(r.status==="rejected")return {citation,status:"unavailable",note:"Źródło chwilowo niedostępne — brak weryfikacji."};
     if(!r.value.found)return {citation,status:"not_found",note:"Nie potwierdzono publikacji w przeszukanym źródle; brak wyniku nie przesądza o nieistnieniu."};
     return {citation,status:"matched",item:r.value.found,
       note:"Potwierdzono istnienie identyfikatora i metadane, NIE treść tezy ani aktualność wykładni."};
   });
   return response({ok:true,results,checkedAt:new Date().toISOString(),scope:"only-source-metadata"},200,origin);
  }
  return err("BAD_ACTION",origin);
 }catch(e){return response({ok:false,error:"SOURCE_UNAVAILABLE",detail:String(e?.message||"").slice(0,120)},503,origin);}
});
