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
