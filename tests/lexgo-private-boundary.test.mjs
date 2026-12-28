import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const file=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

test('external model cannot be enabled by legacy secrets; provider fails closed',()=>{
 const s=file('supabase/functions/lexgo-ai/index.ts');
 assert.match(s,/const ENABLED=false;/);
 assert.doesNotMatch(s,/api\.openai\.com|LEXGO_OPENAI_API_KEY/);
 assert.equal((s.match(/if\(!ENABLED\)return failure\("AI_PRIVATE_RUNTIME_REQUIRED"/g)||[]).length,2);
 assert.match(s,/async function providerCall[\s\S]*?throw Error\("AI_PRIVATE_RUNTIME_REQUIRED"\)/);
});
test('case-derived citation lookups are cache-only, not remote requests',()=>{
 const s=file('supabase/functions/lexgo-legal/index.ts');
 assert.doesNotMatch(s,/\bfetch\(|createClient\(URL,SERVER/);
 assert.match(s,/legal_search_index/);
 assert.match(s,/internal-index-only/);
});
test('browser loads no remote OCR worker and production egress is limited',()=>{
 const s=file('src/AiDocumentImporter.jsx');
 assert.doesNotMatch(s,/createWorker\(|import\('tesseract.js'\)/);
 const cfg=JSON.parse(file('vercel.json'));
 const csp=cfg.headers.flatMap(x=>x.headers).find(x=>x.key==='Content-Security-Policy').value;
 const connect=csp.split(';').map(x=>x.trim()).find(x=>x.startsWith('connect-src'));
 assert.equal(connect,"connect-src 'self' https://owuniutwaqevwbzjcqls.supabase.co https://owuniutwaqevwbzjcqls.storage.supabase.co wss://owuniutwaqevwbzjcqls.supabase.co");
 assert.doesNotMatch(file('src/style.css'),/fonts\.googleapis\.com/);
});
