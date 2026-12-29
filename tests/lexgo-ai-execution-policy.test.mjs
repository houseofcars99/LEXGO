import test from 'node:test';
import assert from 'node:assert/strict';
import {stageAttemptKey,stageEffort,stageTimeoutMs} from '../supabase/functions/lexgo-ai/executionPolicy.mjs';
import {readFileSync} from 'node:fs';
test('a resumed draft stage cannot collide with the old uncertain reservation',()=>{
 const old='stage:run-id:0',a=stageAttemptKey('run-id',0,'attempt-a'),b=stageAttemptKey('run-id',0,'attempt-b');
 assert.notEqual(a,old);assert.notEqual(a,b);assert.match(a,/^stage:run-id:0:attempt:/);
 assert.notEqual(stageAttemptKey('run-id',0),stageAttemptKey('run-id',0));
});
test('only long prompts use medium instead of high effort; content unchanged',()=>{
 const long='ą'.repeat(65000);assert.equal(stageEffort('high',long),'medium');
 assert.equal(stageEffort('high','short'),'high');assert.equal(stageEffort('low',long),'low');
 assert.equal(long.length,65000);
});
test('stage timeout is bounded by the Edge request budget',()=>{
 assert.equal(stageTimeoutMs(0,0),120000);assert.equal(stageTimeoutMs(0,30000),106000);
 assert.equal(stageTimeoutMs(0,130000),6000);assert.equal(stageTimeoutMs(0,150000),0);
});
test('stage claims before distinct reservation and keeps uncertain charges',()=>{
 const s=readFileSync(new URL('../supabase/functions/lexgo-ai/index.ts',import.meta.url),'utf8');
 const claim=s.indexOf('const claimed=await admin.from("ai_draft_runs")');
 assert.ok(claim>0&&s.indexOf('stageAttemptKey(run.id,idx)',claim)>claim);
 assert.match(s,/const action=definitelyUncharged\?"ai_budget_cancel":"ai_budget_mark_uncertain"/);
 assert.match(s,/if\(timeoutMs<15000\)throw Error\("AI_STAGE_DEADLINE"\)/);
 assert.match(s,/model,store:false/);
});

import {stageParts,readStageProgress,sectionRule,sectionContext,combineStageParts} from '../supabase/functions/lexgo-ai/executionPolicy.mjs';
import {runIntegratedWorkflow} from '../src/aiWorkflow.mjs';
test('only integrated indexed DEEP stages are sectioned; all three agents retained',()=>{
 const run={workflow_version:3,mode:'deep',full_case_audit:true};
 assert.equal(stageParts(run,'drafter','audit').length,3);
 assert.equal(stageParts(run,'reviewer','audit').length,2);
 assert.equal(stageParts(run,'editor','audit').length,3);
 assert.deepEqual(stageParts(run,'drafter',null),[]);
 assert.deepEqual(stageParts({...run,mode:'standard'},'drafter','audit'),[]);
});
test('checkpoint resumes next section, combines full contents and deduplicates warnings',()=>{
 const parts=[{heading:'Pismo',content:'A'.repeat(36000),issues:['x'],required_verification:['y'],usage:{output_tokens:10,estimated_cost_usd:0.1,estimate_available:true}},
 {heading:'Uzasadnienie',content:'B'.repeat(36000),issues:['x','z'],required_verification:['y'],usage:{output_tokens:20,estimated_cost_usd:0.2,estimate_available:true}}];
 const state={__stage_progress:{role:'drafter',total:3,parts}};
 assert.equal(readStageProgress(state,'drafter',3).parts.length,2);
 assert.equal(readStageProgress(state,'editor',3),null);
 const result=combineStageParts(parts);
 assert.equal(result.content.length,72002);assert.deepEqual(result.issues,['x','z']);
 assert.equal(result.usage.output_tokens,30);assert.equal(result.usage.estimated_cost_usd,0.3);
 const plan=stageParts({workflow_version:3,mode:'deep',full_case_audit:true},'drafter','audit');
 assert.match(sectionRule('rola','drafter',plan,2),/WYŁĄCZNIE kompletną część 3/);
 assert.ok(sectionContext(plan,2,parts).includes(parts[0].content));
});
test('integrated workflow advances only after all persisted sections, including after pause',async()=>{
 const progress=[{ok:true,phase:'draft',stage:'drafter',next_stage:0,state:'draft',part_done:1,part_total:3},
 {ok:true,phase:'draft',stage:'drafter',next_stage:0,state:'draft',part_done:2,part_total:3},
 {ok:true,phase:'draft',stage:'drafter',next_stage:1,state:'draft',part_done:3,part_total:3},
 {ok:true,phase:'draft',stage:'editor',next_stage:3,state:'complete',part_done:3,part_total:3}];
 let i=0;
 const invokeNext=async()=>progress[i++];
 assert.equal((await runIntegratedWorkflow({invokeNext,maxSteps:1})).state,'paused');
 assert.equal(i,1);
 assert.equal((await runIntegratedWorkflow({invokeNext})).state,'complete');
 assert.equal(i,4);
});
test('backend persists section atomically without advancing stage before final part',()=>{
 const s=readFileSync(new URL('../supabase/functions/lexgo-ai/index.ts',import.meta.url),'utf8');
 assert.match(s,/results\.__stage_progress=\{role:stage\.key,total:plan\.length,parts,research\}/);
 assert.match(s,/const next=pending\?idx:idx\+1/);
 assert.match(s,/responses:results,next_stage:next/);
 assert.match(s,/delete results\.__stage_progress/);
});

import {canRecoverStage} from '../supabase/functions/lexgo-ai/executionPolicy.mjs';
test('only a stale running stage can be unlocked; no financial operations',()=>{
 const run={state:'running',active_stage:1,next_stage:1,updated_at:new Date(1000).toISOString()};
 assert.equal(canRecoverStage(run,600999),false);
 assert.equal(canRecoverStage(run,601000),true);
 assert.equal(canRecoverStage({...run,state:'draft'},700000),false);
 assert.equal(canRecoverStage({...run,active_stage:0},700000),false);
 const s=readFileSync(new URL('../supabase/functions/lexgo-ai/index.ts',import.meta.url),'utf8');
 const branch=s.slice(s.indexOf('if(body.action==="recover-stage")'),s.indexOf('if(body.action==="revise")'));
 assert.match(branch,/eq\("updated_at",run.updated_at\)/);
 assert.match(branch,/eq\("organization_id",run.organization_id\)/);
 assert.doesNotMatch(branch,/meteredCall|ai_budget_|responses:/);
});

import {AUDIT_BATCH_SIZE,AUDIT_OUTPUT_TOKENS,sectionGenerationPolicy} from '../supabase/functions/lexgo-ai/executionPolicy.mjs';
test('audit uses smaller batches with enough generation headroom and does not advance on incomplete',()=>{
 assert.equal(AUDIT_BATCH_SIZE,2);
 assert.ok(AUDIT_OUTPUT_TOKENS>4300);
 const s=readFileSync(new URL('../supabase/functions/lexgo-ai/index.ts',import.meta.url),'utf8');
 const audit=s.slice(s.indexOf('async function processAuditBatch'),s.indexOf('Deno.serve'));
 assert.match(audit,/p_size:AUDIT_BATCH_SIZE/);
 assert.match(audit,/prompt,AUDIT_OUTPUT_TOKENS/);
 assert.ok(audit.indexOf('decode(outcome.response)')<audit.indexOf('ai_finish_full_case_audit_batch'));
 assert.match(audit,/ai_reset_full_case_audit_batch/);
 assert.match(audit,/AI_AUDIT_INCOMPLETE_RESPONSE/);
});
test('draft section reserves more output and explicit resume increases ceiling',()=>{
 assert.deepEqual(sectionGenerationPolicy('drafter','high','short',null),{effort:'medium',maxTokens:14000});
 assert.equal(sectionGenerationPolicy('reviewer','medium','short',null).maxTokens,12000);
 assert.equal(sectionGenerationPolicy('editor','high','short','AI_INCOMPLETE_RESPONSE').maxTokens,18000);
});
