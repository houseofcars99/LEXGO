import {createClient} from "npm:@supabase/supabase-js@2.57.0";
/* Authenticated, tenant-scoped verification of existence/metadata of legal sources.
   Never represent a search hit as proof of the proposition asserted in a pleading. */
const URL=Deno.env.get("SUPABASE_URL")||"";
const ANON=Deno.env.get("SUPABASE_ANON_KEY")||"";
const ORIGINS=["https://lexgo-ecru-nu.vercel.app","http://localhost:5173"];
const uuid=x=>typeof x==="string"&&/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(x);
function response(body,status,origin){
 return new Response(JSON.stringify(body),{status,headers:{
 "Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin",
 "Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info",
 "Access-Control-Allow-Methods":"POST, OPTIONS"}});
}
const err=(code,origin,status=400)=>response({ok:false,error:code},status,origin);
// No case-derived inputs may leave the lexGO database. The public index
// is populated separately from public-only scheduled import jobs.
function norm(x){return String(x||"").replace(/\s+/g," ").trim().toUpperCase()}
function asRecord(r){
 return {kind:"index",verified:"cached_metadata",source:r.source,id:r.id,title:r.title,
  identifier:r.identifier,date:r.published_date,last_checked_at:r.last_checked_at,url:r.public_url};
}
async function saosSearch(db,query,exact){
 const q=await db.rpc("legal_search_index",{p_query:query,p_max:30});
 if(q.error)throw Error("INDEX_READ_FAILED");
 return (q.data||[]).filter(r=>r.source==="SAOS"&&(!exact||norm(r.identifier).split("; ").includes(norm(query)))).map(asRecord);
}
async function eliLookup(db,publisher,year,position){
 const pub=String(publisher||"DU").toUpperCase(),y=Number(year),p=Number(position);
 if(!["DU","MP"].includes(pub)||!Number.isInteger(y)||y<1918||y>2100||!Number.isInteger(p)||p<1||p>99999)throw Error("INVALID_ELI_ID");
 const q=await db.from("legal_source_index").select("id,source,title,identifier,public_url,published_date,last_checked_at").eq("id","ELI:"+pub+"/"+y+"/"+p).maybeSingle();
 if(q.error)throw Error("INDEX_READ_FAILED");
 return q.data?asRecord(q.data):null;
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
    const items=await saosSearch(db,query,Boolean(body.exact));
    return response({ok:true,items,source:"SAOS",checkedAt:new Date().toISOString()},200,origin);
   }
   if(body.kind==="eli"){
    const item=await eliLookup(db,body.publisher,body.year,body.position);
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
    ...eli.map(async x=>({citation:x.raw,kind:"eli",found:await eliLookup(db,"DU",x.year,x.position)})),
    ...cases.map(async x=>({citation:x,kind:"saos",found:(await saosSearch(db,x,true))[0]||null}))
   ]);
   const results=matches.map((r,i)=>{
     const citation=i<eli.length?eli[i].raw:cases[i-eli.length];
     if(r.status==="rejected")return {citation,status:"unavailable",note:"Źródło chwilowo niedostępne — brak weryfikacji."};
     if(!r.value.found)return {citation,status:"not_found",note:"Nie potwierdzono publikacji w przeszukanym źródle; brak wyniku nie przesądza o nieistnieniu."};
     return {citation,status:"matched",item:r.value.found,
       note:"Identyfikator znaleziono w wewnętrznym indeksie; nie potwierdza to aktualności ani treści tezy."};
   });
   return response({ok:true,results,checkedAt:new Date().toISOString(),scope:"internal-index-only"},200,origin);
  }
  return err("BAD_ACTION",origin);
 }catch(e){return response({ok:false,error:"SOURCE_UNAVAILABLE",detail:"Nie można odczytać wewnętrznego indeksu."},503,origin);}
});

