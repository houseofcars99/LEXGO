import test from 'node:test';
import assert from 'node:assert/strict';
import {stagesFor,summaryUsage,patchDraft,draftExport,finalDraft} from '../src/aiWorkflow.mjs';

test('legacy drafts remain five-stage regardless of mode',()=>{
 assert.deepEqual(stagesFor({workflow_version:1,mode:'premium'}).map(s=>s.id),
  ['analyst','researcher','strategist','drafter','reviewer']);
 assert.equal(stagesFor(null).length,5);
});
test('new FAST one stage, STANDARD and DEEP two stages',()=>{
 assert.deepEqual(stagesFor({workflow_version:2,mode:'fast'}).map(s=>s.id),['drafter']);
 for(const m of ['standard','deep'])assert.deepEqual(
  stagesFor({workflow_version:2,mode:m}).map(s=>s.id),['drafter','reviewer']);
});
test('token statistics sum exact server usage, not model estimates',()=>{
 const rows=[
  {input_tokens:1000,cached_input_tokens:300,output_tokens:500,estimated_cost_usd:'0.017501',estimate_available:true},
  {input_tokens:4000,cached_input_tokens:1000,output_tokens:200,estimated_cost_usd:'0.003002',estimate_available:true}
 ];
 assert.deepEqual(summaryUsage(rows),{count:2,input:5000,cached:1300,output:700,usd:0.020503,unknown:0});
});
test('missing usage is surfaced rather than invented',()=>{
 const x=summaryUsage([{input_tokens:0,output_tokens:0,estimated_cost_usd:0,estimate_available:false}]);
 assert.equal(x.unknown,1);
});
test('revision replaces only one exact excerpt',()=>{
 const a='Wniosek o zabezpieczenie. Uzasadnienie: brak roszczenia. Załącznik.';
 const r={id:'1',original_excerpt:'Uzasadnienie: brak roszczenia.',replacement:'Uzasadnienie: roszczenie nie zostało uprawdopodobnione.',state:'complete'};
 const result=patchDraft(a,[r]);
 assert.equal(result.text,'Wniosek o zabezpieczenie. Uzasadnienie: roszczenie nie zostało uprawdopodobnione. Załącznik.');
 assert.deepEqual(result.applied,['1']);assert.deepEqual(result.skipped,[]);
});
test('ambiguous excerpts are skipped, original is preserved',()=>{
 const x='zarzut zarzut';
 const res=patchDraft(x,[{id:'2',original_excerpt:'zarzut',replacement:'nowy',state:'complete'}]);
 assert.equal(res.text,x);assert.deepEqual(res.skipped,['2']);
});
test('export includes explicit review invalidation warning after modification',()=>{
 const run={responses:{drafter:{content:'Oryginalny fragment pisma procesowego.'},reviewer:{content:'Sprawdzono pierwotny projekt.',required_verification:['Potwierdź terminy']}}};
 const rev={id:'3',state:'complete',original_excerpt:'Oryginalny fragment pisma procesowego.',replacement:'Poprawiony fragment pisma procesowego.'};
 const text=draftExport(run,[rev]);
 assert.match(text,/Poprawiony fragment/);assert.match(text,/dotyczy pierwotnej wersji/i);
});

test('v3 preserves FAST and adds a distinct Editor stage to Standard/Deep',()=>{
 assert.deepEqual(stagesFor({workflow_version:3,mode:'fast'}).map(s=>s.id),['drafter']);
 for(const m of ['standard','deep'])assert.deepEqual(stagesFor({workflow_version:3,mode:m}).map(s=>s.id),['drafter','reviewer','editor']);
});
test('editor output is the final export base, original remains available',()=>{
 const run={responses:{drafter:{content:'Pierwotna wersja'},reviewer:{content:'Uwagi'},editor:{content:'Wersja po recenzji',required_verification:['Potwierdź datę']}}};
 assert.equal(finalDraft(run),'Wersja po recenzji');
 assert.match(draftExport(run),/Wersja po recenzji/);assert.match(draftExport(run),/Potwierdź datę/);
 assert.equal(run.responses.drafter.content,'Pierwotna wersja');
});


test('integrated workflow completes audit then all drafting stages without another task',async()=>{
 const {runIntegratedWorkflow}=await import('../src/aiWorkflow.mjs');
 const steps=[{ok:true,phase:'audit',complete:false},{ok:true,phase:'audit',complete:true},{ok:true,phase:'draft',state:'draft',stage:'drafter'},{ok:true,phase:'draft',state:'draft',stage:'reviewer'},{ok:true,phase:'draft',state:'complete',stage:'editor'}];
 const seen=[];
 const r=await runIntegratedWorkflow({invokeNext:async()=>steps.shift(),onStep:r=>seen.push(r.phase)});
 assert.equal(r.state,'complete');assert.equal(r.steps,5);assert.deepEqual(seen,['audit','audit','draft','draft','draft']);
});
test('integrated workflow pauses without another paid request',async()=>{
 const {runIntegratedWorkflow}=await import('../src/aiWorkflow.mjs');
 let calls=0;
 const r=await runIntegratedWorkflow({invokeNext:async()=>{calls++;return {ok:true,phase:'audit'}},shouldContinue:()=>calls===0});
 assert.equal(r.state,'paused');assert.equal(calls,1);
});
test('integrated workflow stops on a server error',async()=>{
 const {runIntegratedWorkflow}=await import('../src/aiWorkflow.mjs');
 let calls=0;
 await assert.rejects(runIntegratedWorkflow({invokeNext:async()=>{calls++;throw Error('AI_BUDGET_EXHAUSTED')}}),/AI_BUDGET_EXHAUSTED/);
 assert.equal(calls,1);
});
