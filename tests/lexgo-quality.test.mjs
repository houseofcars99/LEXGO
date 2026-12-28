import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {publicPlan,collectPublicLaw} from '../supabase/functions/lexgo-ai/legalResearch.mjs';
import {documentExport,reviewExport} from '../src/aiWorkflow.mjs';
test('audit reveals legal issues missing from generic instructions; articles tied to their own acts',()=>{
 const plan=publicPlan({instructions:'Sporządź odpowiedź na pozew.'},'Ochrona dóbr osobistych. Pomiar od krawędzi drogi. Sprawowanie nadzoru autorskiego. Zwalczanie nieuczciwej konkurencji. Uchwała SN III CZP 53/04.');
 for(const [title,article] of [['Kodeks cywilny','448'],['o drogach publicznych','43'],['Prawo budowlane','20'],['o zwalczaniu nieuczciwej konkurencji','12']]){
   assert.ok(plan.titles.includes(title),title);
   assert.ok(plan.citations.some(x=>x.title===title&&x.article===article),article);
 }
 assert.ok(plan.signatures.includes('III CZP 53/04'));
});
test('opponent citation stays in local index; no raw client text or docket in remote search',async()=>{
 const original=globalThis.fetch,requests=[],local=[];
 globalThis.fetch=async url=>{requests.push(String(url));return Response.json({items:[]});};
 const db={rpc:async(_,q)=>{local.push(q.p_query);return {data:[]}},from:()=>({select(){return this},eq(){return this},ilike(){return this},order(){return this},async limit(){return {data:[]}}})};
 try{
  const result=await collectPublicLaw(db,{instructions:'Ochrona dóbr osobistych'},'Tajny Klient SUPERPRIVATE III CZP 12345/26','judgments');
  assert.deepEqual(local,['III CZP 12345/26']);
  assert.ok(requests.length>0);
  assert.ok(requests.every(x=>!decodeURIComponent(x).includes('12345')&&!x.includes('SUPERPRIVATE')));
  assert.ok(result.notes.some(x=>x.includes('12345/26')));
 }finally{globalThis.fetch=original;}
});
test('court draft excludes internal report; report retains warnings and full source details',()=>{
 const run={responses:{drafter:{content:'Pierwotna'},reviewer:{content:'Raport recenzenta',required_verification:['Potwierdź datę']},editor:{content:'Pismo końcowe',issues:['x'.repeat(800)],public_sources:[{title:'Akt',url:'https://eli.gov.pl',level:'text'}]}}};
 assert.equal(documentExport(run),'Pismo końcowe');
 assert.match(reviewExport(run),/Raport recenzenta/);
 assert.ok(reviewExport(run).includes('x'.repeat(800)));
 assert.match(reviewExport(run),/Potwierdź datę/);
});
test('research checkpoint is saved before provider call and decoding does not clip output',()=>{
 const s=readFileSync(new URL('../supabase/functions/lexgo-ai/index.ts',import.meta.url),'utf8');
 assert.match(s,/__research_checkpoint:\{stage:idx,cursor:cursor\+1,actCount:fresh.actCount,complete,research\}/);
 assert.ok(s.indexOf('research_in_progress:!complete')<s.indexOf('stageAttemptKey(run.id,idx)'));
 const decoder=s.slice(s.indexOf('function decode('),s.indexOf('async function providerCall'));
 assert.doesNotMatch(decoder,/\.slice\(/);
});
import {publicCatalogRows} from '../supabase/functions/lexgo-ai/legalResearch.mjs';
test('SAOS catalog accepts only public metadata; text and arbitrary incoming URL do not persist',()=>{
 const rows=publicCatalogRows([{id:42,courtCases:[{caseNumber:'III CZP 53/04'}],courtType:'SUPREME',judgmentDate:'2005-02-18',textContent:'PRIVATE',url:'https://example.com'},{id:'invalid',courtCases:[{caseNumber:'X'}]}]);
 assert.equal(rows.length,1);assert.equal(rows[0].public_url,'https://www.saos.org.pl/judgments/42');
 assert.equal(rows[0].identifier,'III CZP 53/04');assert.ok(!JSON.stringify(rows).includes('PRIVATE'));
});
