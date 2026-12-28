import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const file=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

test('provider is limited to the MP pilot at status, audit, run, and metering boundaries',()=>{
 const s=file('supabase/functions/lexgo-ai/index.ts');
 assert.match(s,/const PILOT_ORG="858df80a-c814-4b27-99f6-fbce55d74451"/);
 assert.match(s,/const pilotEnabled=\(org\)=>ENABLED&&org===PILOT_ORG/);
 assert.match(s,/configured:permitted/);
 assert.match(s,/const permitted=pilotEnabled\(org\)/);
 assert.match(s,/if\(!pilotEnabled\(auditResult.data.organization_id\)\)return failure/);
 assert.match(s,/if\(!pilotEnabled\(run.organization_id\)\)return failure/);
 assert.match(s,/async function meteredCall[\s\S]*?if\(!pilotEnabled\(run.organization_id\)\)throw Error/);
 assert.match(s,/https:\/\/api.openai.com\/v1\/responses/);
 assert.match(s,/model,store:false/);
 assert.doesNotMatch(s,/background:true|tools:\s*\[/);
});
test('case-derived citation lookups are cache-only, not remote requests',()=>{
 const s=file('supabase/functions/lexgo-legal/index.ts');
 assert.doesNotMatch(s,/\bfetch\(|createClient\(URL,SERVER/);
 assert.match(s,/legal_search_index/);
 assert.match(s,/internal-index-only/);
});
test('browser loads no remote OCR worker and production egress is limited',()=>{
 const s=file('src/AiDocumentImporter.jsx');
 assert.match(s,/new URL\('\/assets\/ocr\/',window.location.origin\)/);
 assert.match(s,/workerPath:assetRoot\+'worker.min.js',corePath:assetRoot\+'core\/',langPath:assetRoot\+'lang\/',workerBlobURL:false/);
 assert.match(s,/cacheMethod:'none'/);
 assert.doesNotMatch(s,/https:\/\/.*(?:cdn|tessdata)/);
 const build=file('scripts/prepare-ocr-assets.mjs');
 assert.match(build,/node_modules\/@tesseract.js-data/);
 assert.match(build,/traineddata.gz/);
 const cfg=JSON.parse(file('vercel.json'));
 const csp=cfg.headers.flatMap(x=>x.headers).find(x=>x.key==='Content-Security-Policy').value;
 const connect=csp.split(';').map(x=>x.trim()).find(x=>x.startsWith('connect-src'));
 assert.equal(connect,"connect-src 'self' https://owuniutwaqevwbzjcqls.supabase.co https://owuniutwaqevwbzjcqls.storage.supabase.co wss://owuniutwaqevwbzjcqls.supabase.co");
 assert.doesNotMatch(file('src/style.css'),/fonts\.googleapis\.com/);
});

test('public research does not send inferred case signatures',()=>{
 const s=file('supabase/functions/lexgo-ai/legalResearch.mjs');
 assert.match(s,/plan.signatures=\[\]/);
});
