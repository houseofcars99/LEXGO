import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const app=readFileSync(new URL('../src/saasEntry.jsx',import.meta.url),'utf8');
const sql=readFileSync(new URL('../supabase/migrations/20261225191500_staff_clients_and_documents_access.sql',import.meta.url),'utf8');

test('client records load for every firm member, not only an administrator',()=>{
 assert.match(app,/const currentMember = values\[3\]\.some\(m => m\.user_id === session\?\.user\?\.id\)/);
 assert.match(app,/if \(currentMember\) \{/);
 assert.match(app,/canManage=\{isMember\} crmReady=\{data\.crmReady\}/);
});
test('client editing is limited to firm members, enforced by database membership',()=>{
 assert.match(sql,/create policy clients_team_read[\s\S]*?using \(public\.is_member\(organization_id\)\)/);
 assert.match(sql,/create policy clients_team_insert[\s\S]*?public\.is_member\(organization_id\) and created_by=\(select auth\.uid\(\)\)/);
 assert.match(sql,/create policy clients_team_update[\s\S]*?with check \(public\.is_member\(organization_id\)\)/);
});
test('staff may see all firm cases and their documents without touching assignment policies',()=>{
 assert.match(sql,/create policy case_read[\s\S]*?using \(public\.is_member\(organization_id\)\)/);
 assert.match(sql,/create policy case_documents_select[\s\S]*?public\.is_member\(organization_id\)/);
 assert.match(sql,/create policy case_documents_insert[\s\S]*?public\.is_member\(organization_id\)/);
 assert.match(sql,/create policy lexgo_case_documents_storage_select[\s\S]*?public\.is_member\(d\.organization_id\)/);
 assert.match(sql,/create policy lexgo_case_documents_storage_insert[\s\S]*?public\.is_member\(d\.organization_id\)/);
});
test('staff continue to have no billing navigation or billing workspace access',()=>{
 assert.match(app,/MENU\.filter\(\(\[key\]\)=>key!=="billing"\|\|admin\)/);
 assert.match(app,/tab==='billing'&&admin&&<BillingWorkspace/);
 assert.match(app,/tab==='billing'&&!admin&&/);
 assert.ok(!sql.includes('drop policy if exists billing_admin'));
 assert.ok(!sql.includes('create policy billing_'));
});
