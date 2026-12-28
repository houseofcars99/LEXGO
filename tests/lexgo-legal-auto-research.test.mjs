import test from 'node:test';
import assert from 'node:assert/strict';
import {publicPlan,choosePublication,articleExcerpts,collectPublicLaw,evidencePrompt,citationWarnings,articleCitations,normalizeArticle,pdfPageText,seekPdfArticles,rankJudgmentCandidates,judgmentPassages,legalDateRequest,selectHistoricalEdition,amendmentCandidates,inspectAmendmentText,mergeAmendmentEvidence} from '../supabase/functions/lexgo-ai/legalResearch.mjs';
test('public plan detects civil law, sources and articles; no private data search',()=>{
 const p=publicPlan({instructions:'Czym różni się odpowiedzialność kontraktowa od deliktowej? Jan Kowalski PESEL 12345678901',source_text:'tajne dane',responses:{}});
 assert.deepEqual(p.titles,['Kodeks cywilny']);assert.ok(p.articles.includes('442^1'));assert.ok(p.phrases.includes('odpowiedzialność kontraktowa deliktowa'));
 assert.doesNotMatch(JSON.stringify(p),/Kowalski|PESEL|12345678901|tajne/);
});
test('newest applicable consolidated publication, not amending act',()=>{
 const row=(id,title,date,status='obowiązujący')=>({id:'ELI:'+id,source:'ELI',title,published_date:date,metadata:{status}});
 const rows=[row('DU/2026/795','Obwieszczenie w sprawie ogłoszenia jednolitego tekstu ustawy - Kodeks cywilny','2026-06-17'),row('DU/2026/999','Ustawa o zmianie ustawy - Kodeks cywilny','2026-08-01'),row('DU/2025/1071','Obwieszczenie w sprawie ogłoszenia jednolitego tekstu ustawy - Kodeks cywilny','2025-08-01','wygaśnięcie aktu')];
 assert.equal(choosePublication(rows,'Kodeks cywilny').id,'ELI:DU/2026/795');
});
test('exact article boundaries and superscripts',()=>{
 const t='Art. 117. Niepotrzebny. Art. 118. Termin A. Art. 119. Termin B. Art. 442¹. Termin C. Art. 443. Termin D.';
 const out=articleExcerpts(t,['118','442^1']);assert.deepEqual(out.map(x=>x.article),['118','442^1']);assert.match(out[0].text,/Termin A/);assert.doesNotMatch(out[0].text,/Termin B/);
});
test('mocked ELI metadata/HTML verified; SAOS failure explicit; no fake references',async()=>{
 const original=globalThis.fetch;const calls=[];
 globalThis.fetch=async url=>{calls.push(String(url));if(String(url).includes('saos.org'))return new Response('',{status:503});if(String(url).endsWith('/text.html'))return new Response('<div>Art. 118. Przykład A. Art. 119. Przykład B.</div>');
 return Response.json({title:'Kodeks cywilny',publisher:'DU',year:2026,pos:795,promulgation:'2026-06-17',legalStatusDate:'2026-05-19',textHTML:true,status:'obowiązujący'});};
 const db={from:()=>({select(){return this},eq(){return this},ilike(){return this},order(){return this},async limit(){return {data:[{id:'ELI:DU/2026/795',source:'ELI',title:'Obwieszczenie w sprawie ogłoszenia jednolitego tekstu ustawy - Kodeks cywilny',published_date:'2026-06-17'}]}}})};
 try{const res=await collectPublicLaw(db,{instructions:'Odpowiedzialność kontraktowa',responses:{}});assert.equal(res.records[0].level,'text');assert.equal(res.records[0].excerpts[0].article,'118');assert.ok(res.notes.some(n=>n.includes('niedostępne')));assert.match(evidencePrompt(res),/nie wynika|nie twierdź/i);assert.ok(calls.every(x=>x.startsWith('https://api.sejm.gov.pl/')||x.startsWith('https://www.saos.org.pl/')));}
 finally{globalThis.fetch=original;}
});

test('unmatched model citations are flagged after generation',()=>{
 const rs=[{kind:'ELI',id:'DU/2026/795',title:'Kodeks cywilny',level:'text',excerpts:[{article:'118'}]}];
 const out=citationWarnings('Art. 118 k.c. i art. 999 k.c. oraz III CZP 123/26; Dz.U. 2025 poz. 555',rs);
 assert.match(out.join(' '),/999/);assert.match(out.join(' '),/III CZP 123\/26/);assert.match(out.join(' '),/DU\/2025\/555/);assert.doesNotMatch(out.join(' '),/art\. 118/);
});

test('superscript formats, grouped citations and distinct flat number',()=>{
 for(const t of ['442¹','442^1','442^{1}','442[1]','442(1)','442<sup>1</sup>','442&#185;','442 1'])assert.equal(normalizeArticle(t),'442^1');
 assert.equal(normalizeArticle('4421'),'4421');
 assert.deepEqual(articleCitations('art.118, 120 i 442¹ k.c.').map(x=>[x.article,x.title]),[['118','Kodeks cywilny'],['120','Kodeks cywilny'],['442^1','Kodeks cywilny']]);
 assert.equal(articleCitations('art. 730¹ § 1 k.p.c.')[0].title,'Kodeks postępowania cywilnego');
 assert.deepEqual(articleCitations('art. 471–473 k.c.').map(x=>x.article),['471','472','473']);
});
test('PDF glyph geometry and split articles, HTML superscripts',()=>{
 const glyph=(str,x,y,size,width)=>({str,transform:[size,0,0,size,x,y],width});
 const t=pdfPageText([glyph('Art. 442',0,10,11,45),glyph('1',45,15,7,3),glyph('.',48,10,11,3),glyph('Treść A.',52,10,11,30),glyph('Art. 443.',0,0,11,45)]);
 assert.match(t,/442\^1/);
 const ex=articleExcerpts('Art. 442 1 . Treść. Art. 443. Druga. Art. 730<sup>1</sup>. Trzecia. Art. 731. Koniec.',['442^1','730^1']);
 assert.deepEqual(ex.map(x=>x.article),['442^1','730^1']);assert.doesNotMatch(ex[0].text,/Druga/);
});
test('article numbers in different acts are not conflated',()=>{
 const r=[{kind:'ELI',id:'DU/2026/795',title:'Kodeks cywilny',level:'text',excerpts:[{article:'730^1'}]}];
 assert.match(citationWarnings('art. 730¹ k.p.c.',r).join(' '),/730\^1/);
});
test('SAOS ranking prefers relevant text and extracts reasoning beyond header',()=>{
 const plan=publicPlan({instructions:'Odpowiedzialność kontraktowa i deliktowa'});
 const relevant='Odpowiedzialność kontraktowa oraz deliktowa, zbieg podstaw z art. 443 k.c. i art. 471 k.c. wymaga oceny przesłanek.';
 const items=[{id:1,judgmentDate:'2025-01-01',textContent:'Sprawa o rozwód'},{id:2,judgmentDate:'2018-01-01',textContent:relevant}];
 assert.equal(rankJudgmentCandidates(items,plan)[0].id,2);
 const out=judgmentPassages('<p>'+'Nagłówek. '.repeat(700)+'</p><p>'+relevant+'</p>',plan);
 assert.ok(out.score>0);assert.match(out.excerpts[0].text,/art\. 443/);assert.doesNotMatch(out.excerpts[0].text,/Nagłówek/);
});
test('ELI amendment list is flagged without promising merged law',async()=>{
 const original=globalThis.fetch;
 globalThis.fetch=async url=>{
  if(String(url).includes('saos.org'))return Response.json({items:[]});
  if(String(url).endsWith('/text.html'))return new Response('Art. 442<sup>1</sup>. Treść. Art. 443. Następny.');
  if(String(url).endsWith('/1964/93'))return Response.json({references:{'Nowelizacje po tekście jednolitym':[{id:'DU/2026/999'}]}});
  return Response.json({title:'Kodeks cywilny',publisher:'DU',year:2026,pos:795,promulgation:'2026-06-17',legalStatusDate:'2026-05-19',textHTML:true,references:{'Tekst jednolity dla aktu':[{id:'DU/1964/93'}]}});
 };
 const db={from:()=>({select(){return this},eq(){return this},ilike(){return this},order(){return this},async limit(){return {data:[]}}})};
 try{const res=await collectPublicLaw(db,{instructions:'art. 442¹ k.c. Dz.U. 2026 poz. 795'});assert.equal(res.records[0].excerpts[0].article,'442^1');assert.equal(res.records[0].amendmentStatus,'listed');assert.equal(res.records[0].amendments[0].id,'DU/2026/999');assert.match(res.records[0].note,/Nie scalono/);}
 finally{globalThis.fetch=original;}
});

test('targeted PDF retrieval reaches late pages without sequential scanning',async()=>{
 const reads=[];
 const result=await seekPdfArticles(600,async page=>{reads.push(page);return 'Art. '+page*2+'. Treść podstawowa. Art. '+page*2+' [1] . § 1 [1] . Treść indeksowana. Art. '+(page*2+1)+'. Następny.';},['1000^1']);
 assert.equal(result[0].article,'1000^1');assert.equal(result[0].page,500);assert.match(result[0].text,/§ 1¹/);assert.ok(reads.length<40);
});
test('explicit KPC provision steers research and rejects irrelevant mentions',()=>{
 const plan=publicPlan({instructions:'Wyjaśnij przesłanki zabezpieczenia roszczenia z art. 730¹ k.p.c.',responses:{reviewer:{content:'Zarząd spółki, pracownicy, kodeks pracy'}}});
 assert.deepEqual(plan.titles,['Kodeks postępowania cywilnego']);assert.equal(plan.focus[0].article,'730^1');
 const unrelated='Przy zabezpieczeniu interesów pracowników rozpatrzono szereg innych roszczeń, bez związku z przepisami o zabezpieczeniu cywilnym.';
 const relevant='Zgodnie z art. 730 ( 1) § 2 k.p.c. interes prawny w udzieleniu zabezpieczenia istnieje w razie zagrożenia wykonania orzeczenia.';
 assert.equal(judgmentPassages(unrelated,plan).score,0);
 assert.ok(judgmentPassages(relevant,plan).score>0);
});
test('ELI reads amendment relations on consolidated publication itself',async()=>{
 const original=globalThis.fetch;
 globalThis.fetch=async url=>{
  if(String(url).includes('saos.org'))return Response.json({items:[]});
  if(String(url).endsWith('/text.html'))return new Response('Art. 730 [1] . § 2 [1] . Treść. Art. 731. Następny.');
  if(String(url).endsWith('/1964/296'))throw Error('original may be unavailable; direct relations must still be retained');
  return Response.json({title:'Kodeks postępowania cywilnego',publisher:'DU',year:2026,pos:468,promulgation:'2026-04-07',legalStatusDate:'2026-03-25',textHTML:true,references:{'Tekst jednolity dla aktu':[{id:'DU/1964/296'}],'Nowelizacje po tekście jednolitym':[{id:'DU/2026/830'}]}});
 };
 const db={from:()=>({select(){return this},eq(){return this},ilike(){return this},order(){return this},async limit(){return {data:[]}}})};
 try{const res=await collectPublicLaw(db,{instructions:'art. 730¹ k.p.c. Dz.U. 2026 poz. 468'});assert.equal(res.records[0].amendments[0].id,'DU/2026/830');assert.match(res.records[0].excerpts[0].text,/§ 2¹/);}
 finally{globalThis.fetch=original;}
});


test('legal-state date supports Polish dates, rejects conflicting and invalid dates, never assumes incident date',()=>{
 const today='2026-12-28';
 assert.equal(legalDateRequest('Stan prawny na dzień 1 stycznia 2025 r.',today).asOf,'2025-01-01');
 assert.equal(legalDateRequest('według stanu prawnego na dzień 31.12.2024',today).asOf,'2024-12-31');
 assert.equal(legalDateRequest('Stan prawny na dzień 2027-01-03',today).mode,'future');
 assert.equal(legalDateRequest('Umowę zawarto 10.02.2020',today).mode,'current');
 assert.equal(legalDateRequest('Stan prawny na dzień 31.02.2025',today).mode,'invalid');
 assert.equal(legalDateRequest('Stan prawny na dzień 2024-01-01; stan prawny na dzień 2025-01-01',today).mode,'ambiguous');
});
test('historical selection accepts expired announcement but not newer publication',()=>{
 const old={ELI:'DU/2024/1568',promulgation:'2024-10-23',legalStatusDate:'2024-10-09',status:'wygaśnięcie aktu'};
 const future={ELI:'DU/2026/468',promulgation:'2026-04-07',legalStatusDate:'2026-03-25'};
 assert.equal(selectHistoricalEdition([future,old],'2025-01-01').ELI,old.ELI);
 assert.equal(selectHistoricalEdition([future,old],'2024-10-10'),null);
});
test('original-act history includes an amendment missing from the consolidated list and distinguishes dates',()=>{
 const original={references:{'Akty zmieniające':[{id:'DU/2026/26',date:'2026-04-13'},{id:'DU/2026/1608',date:'2027-01-03'},{id:'DU/2025/100',date:'2025-01-01'}]}};
 const consolidated={references:{'Nowelizacje po tekście jednolitym':[{id:'DU/2026/830',date:'2026-05-29'}]}};
 const found=amendmentCandidates(consolidated,original,'2026-03-25');
 assert.equal(found.length,3);assert.deepEqual(found.find(x=>x.id==='DU/2026/26').relationDates,['2026-04-13']);
 assert.deepEqual(found.find(x=>x.id==='DU/2026/830').relationDates,[]);
});
test('amendment excerpts find index, transitional and entry-into-force clauses',()=>{
 const r=inspectAmendmentText('W ustawie Kodeks postępowania cywilnego w art. 730¹ § 2 otrzymuje brzmienie: „Treść”. Art. 3. Do spraw wszczętych przed dniem wejścia w życie stosuje się przepisy dotychczasowe. Art. 4. Ustawa wchodzi w życie po upływie 14 dni.',['730^1']);
 assert.equal(r.changes[0].article,'730^1');assert.equal(r.changes[0].operation,true);
 assert.match(r.transitions[0].text,/przepisy dotychczasowe/);assert.match(r.entryRules[0].text,/wchodzi w życie/);
});
test('historical research resolves original family and never returns a later publication as text',async()=>{
 const original=globalThis.fetch;
 const mk=(id,publication,legal,refs)=>({ELI:id,title:'Kodeks postępowania cywilnego',publisher:'DU',year:Number(id.split('/')[1]),pos:Number(id.split('/')[2]),promulgation:publication,legalStatusDate:legal,textHTML:true,references:refs});
 globalThis.fetch=async url=>{
  if(String(url).includes('saos.org'))return Response.json({items:[]});
  if(String(url).endsWith('/2024/1568/text.html'))return new Response('Art. 730¹. Historyczne brzmienie. Art. 731. Następny.');
  if(String(url).endsWith('/2026/468/text.html'))throw Error('later text forbidden');
  if(String(url).endsWith('/2026/468'))return Response.json(mk('DU/2026/468','2026-04-07','2026-03-25',{'Tekst jednolity dla aktu':[{id:'DU/1964/296'}]}));
  if(String(url).endsWith('/2024/1568'))return Response.json(mk('DU/2024/1568','2024-10-23','2024-10-09',{'Tekst jednolity dla aktu':[{id:'DU/1964/296'}]}));
  if(String(url).endsWith('/1964/296'))return Response.json(mk('DU/1964/296','1964-12-01',null,{'Inf. o tekście jednolitym':[{id:'DU/2026/468'},{id:'DU/2024/1568'}],'Akty zmieniające':[]}));
  return new Response('',{status:404});
 };
 const db={from:()=>({select(){return this},eq(){return this},ilike(){return this},order(){return this},async limit(){return {data:[]}}})};
 try{const res=await collectPublicLaw(db,{instructions:'art. 730¹ k.p.c. Dz.U. 2026 poz. 468. Stan prawny na dzień 2025-01-01'});assert.equal(res.records[0].id,'DU/2024/1568');assert.equal(res.records[0].asOf,'2025-01-01');assert.match(res.records[0].excerpts[0].text,/Historyczne brzmienie/);}
 finally{globalThis.fetch=original;}
});
test('full replacement candidate is explicit quote, not synthetic paragraph reconstruction',()=>{
 const full=inspectAmendmentText('W ustawie w art. 730¹ otrzymuje brzmienie: „Art. 730¹. Nowa treść.”; następny punkt.',['730^1']);
 assert.equal(full.changes[0].replacementText,'Art. 730¹. Nowa treść.');
 const part=inspectAmendmentText('w art. 730¹ § 2 otrzymuje brzmienie: „Nowy paragraf.”;',['730^1']);
 assert.equal(part.changes[0].replacementText,undefined);
});

test('incremental amendment scan preserves prior evidence and does not invent continuity across skipped pages',()=>{
 const first=mergeAmendmentEvidence(null,[{fromPage:1,toPage:1,text:'Art. 1. Do spraw wszczętych przed dniem wejścia w życie stosuje się przepisy dotychczasowe.'}],['730^1']);
 const next=mergeAmendmentEvidence(first,[{fromPage:5,toPage:5,text:'W art. 730¹ otrzymuje brzmienie: „Art. 730¹. Nowa treść.”;'}],['730^1']);
 assert.equal(next.transitions[0].fromPage,1);assert.equal(next.changes[0].fromPage,5);
 assert.equal(next.changes[0].replacementText,'Art. 730¹. Nowa treść.');
});

import {collectFollowupLaw} from '../supabase/functions/lexgo-ai/legalResearch.mjs';
test('long follow-up preserves extracted evidence and checks additional metadata locally without PDF or remote searches',async()=>{
 const original=globalThis.fetch;
 globalThis.fetch=async()=>{throw Error('NO_REMOTE_RESEARCH');};
 const row={id:'ELI:DU/2026/468',source:'ELI',title:'Obwieszczenie w sprawie ogłoszenia jednolitego tekstu ustawy - Kodeks postępowania cywilnego',published_date:'2026-04-07',last_checked_at:'2026-12-01'};
 const db={from:()=>({select(){return this},eq(){return this},ilike(){return this},order(){return this},async limit(){return {data:[row]}},async maybeSingle(){return {data:row}}})};
 const saved={kind:'ELI',id:'DU/2026/795',title:'Kodeks cywilny',level:'text',excerpts:[{article:'471',text:'Przykład testowy'}]};
 try{
  const result=await collectFollowupLaw(db,{instructions:'art. 471 k.c., art. 730¹ k.p.c.',responses:{drafter:{content:'art. 730¹ k.p.c.',public_sources:[saved]}}});
  assert.deepEqual(result.records[0],saved);
  assert.equal(result.records[1].level,'metadata');assert.deepEqual(result.records[1].excerpts,[]);
  assert.match(result.notes.join(' '),/Nie wykonywano ponownego pełnego odczytu/);
  assert.match(citationWarnings('art. 730¹ k.p.c.',result.records).join(' '),/730\^1/);
 }finally{globalThis.fetch=original;}
});
