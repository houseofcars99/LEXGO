import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const ui=readFileSync(new URL('../src/BillingWorkspace.jsx',import.meta.url),'utf8');
const sql=readFileSync(new URL('../supabase/migrations/20261226111500_billing_edit_audit.sql',import.meta.url),'utf8');

test('existing billing entries and drafts have separate edit actions',()=>{
 assert.match(ui,/function openManualEdit\(row\)/);
 assert.match(ui,/function openDraftEdit\(row\)/);
 assert.match(ui,/isDraft\?openDraftEdit\(r\):openManualEdit\(r\)/);
 assert.match(ui,/key=\{editingManual\?\.id\|\|"new-manual"\}/);
 assert.match(ui,/defaultValue=\{editingManual\?\.invoice_number\|\|""\}/);
 assert.match(ui,/editingDraft\?"Zapisz zmiany i pokaż PDF"/);
});
test('editing a draft calls authorized validation RPC and keeps its identity',()=>{
 assert.match(ui,/db\.rpc\('update_billing_invoice_draft'/);
 assert.match(ui,/p_invoice_id:editingDraft\.id/);
 assert.match(ui,/p_expected_updated_at:editingDraft\.updated_at/);
 assert.match(sql,/DRAFT_REFERENCE_IMMUTABLE/);
 assert.match(sql,/DRAFT_CHANGED_REFRESH_REQUIRED/);
 assert.match(sql,/source_type='draft'/);
 assert.match(sql,/v_amount:=v_amount\+v_net\+v_tax/);
 assert.match(sql,/document_status','draft_not_issued'/);
});
test('manual edits are restricted to ledger data and use optimistic concurrency',()=>{
 assert.match(ui,/\.eq\('source_type','manual'\)\.eq\('updated_at',editingManual\.updated_at\)/);
 assert.match(ui,/Nie zmienia to faktury wystawionej poza LEXGO/);
 assert.match(sql,/create policy billing_admin_update[\s\S]*?source_type='manual'/);
 assert.match(sql,/INVOICE_IDENTITY_IMMUTABLE/);
 assert.match(sql,/MANUAL_RECORD_CANNOT_BE_DRAFT/);
});
test('all record edits are audited and readable by administrators only',()=>{
 assert.match(sql,/create table public\.billing_invoice_change_log/);
 assert.match(sql,/create policy billing_change_log_admin_read[\s\S]*?public\.is_admin/);
 assert.match(sql,/revoke all on public\.billing_invoice_change_log from anon,authenticated/);
 assert.match(sql,/create trigger billing_invoice_audit/);
 assert.match(sql,/to_jsonb\(old\),to_jsonb\(new\)/);
 assert.match(ui,/db\.from\('billing_invoice_change_log'\)/);
 assert.match(ui,/Historia zmian:/);
});
test('draft edits remain draft-only, without KSeF issuance or altered receivables',()=>{
 assert.match(ui,/actuals=useMemo\(\(\)=>rows\.filter\(r=>r\.source_type!=='draft'\)/);
 assert.match(ui,/nie zmienia faktury już wystawionej poza LEXGO/);
 assert.match(ui,/nie został wystawiony ani wysłany do KSeF/i);
 assert.match(sql,/update public\.billing_invoices set[\s\S]*?draft_content=v_snapshot/);
});
