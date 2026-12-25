import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('../src/saasEntry.jsx',import.meta.url),'utf8');

test('org load is tracked before rendering a create-office onboarding form',()=>{
 assert.match(app,/const \[orgLoadState,setOrgLoadState\]=useState\('loading'\)/);
 assert.ok(app.indexOf("if(orgLoadState==='loading')return")<app.indexOf("const panels={"));
 assert.match(app,/if\(orgLoadState!=='empty'\)/);
 assert.match(app,/setOrgLoadState\(rows\?\.length\?'ready':'empty'\)/);
});
test('existing staff membership is checked before treating an account as new',()=>{
 assert.match(app,/db\.from\('memberships'\)\s*\.select\('organization_id'\)\.eq\('user_id',session\.user\.id\)/);
 assert.match(app,/Twoje konto ma przypisaną kancelarię/);
});
test('already-used invite opens the existing employee office instead of another signup',()=>{
 assert.match(app,/code==='INVITATION_NOT_FOUND_OR_EXPIRED'\|\|code==='ALREADY_MEMBER'/);
 assert.match(app,/Jesteś już członkiem kancelarii\. Otworzono Twój pulpit/);
 assert.match(app,/setOrgLoadState\('ready'\)/);
});
test('a successfully accepted invite opens the exact matching organization',()=>{
 assert.match(app,/!rows\?\.some\(o=>o\.id===acceptedOrg\)/);
 assert.match(app,/setOrgId\(acceptedOrg\)/);
});
