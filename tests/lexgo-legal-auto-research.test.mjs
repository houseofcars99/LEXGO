import test from 'node:test';
import assert from 'node:assert/strict';
import {publicPlan,choosePublication,articleExcerpts,collectPublicLaw,evidencePrompt,citationWarnings} from '../supabase/functions/lexgo-ai/legalResearch.mjs';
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
 return Response.json({title:'Kodeks cywilny',publisher:'DU',year:2026,pos:795,textHTML:true,status:'obowiązujący'});};
 const db={from:()=>({select(){return this},eq(){return this},ilike(){return this},order(){return this},async limit(){return {data:[{id:'ELI:DU/2026/795',source:'ELI',title:'Obwieszczenie w sprawie ogłoszenia jednolitego tekstu ustawy - Kodeks cywilny',published_date:'2026-06-17'}]}}})};
 try{const res=await collectPublicLaw(db,{instructions:'Odpowiedzialność kontraktowa',responses:{}});assert.equal(res.records[0].level,'text');assert.equal(res.records[0].excerpts[0].article,'118');assert.ok(res.notes.some(n=>n.includes('niedostępne')));assert.match(evidencePrompt(res),/nie wynika|nie twierdź/i);assert.ok(calls.every(x=>x.startsWith('https://api.sejm.gov.pl/')||x.startsWith('https://www.saos.org.pl/')));}
 finally{globalThis.fetch=original;}
});

test('unmatched model citations are flagged after generation',()=>{
 const rs=[{kind:'ELI',id:'DU/2026/795',level:'text',excerpts:[{article:'118'}]}];
 const out=citationWarnings('Art. 118 k.c. i art. 999 k.c. oraz III CZP 123/26; Dz.U. 2025 poz. 555',rs);
 assert.match(out.join(' '),/999/);assert.match(out.join(' '),/III CZP 123\/26/);assert.match(out.join(' '),/DU\/2025\/555/);assert.doesNotMatch(out.join(' '),/art\. 118/);
});
