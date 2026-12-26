import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {optionalRegistryNumber,clientToInvoiceBuyer,prepareDraft} from '../src/invoiceDraft.mjs';

const billing=readFileSync(new URL('../src/BillingWorkspace.jsx',import.meta.url),'utf8');
const clients=readFileSync(new URL('../src/ClientsWorkspace.jsx',import.meta.url),'utf8');
const entry=readFileSync(new URL('../src/saasEntry.jsx',import.meta.url),'utf8');
const sql=readFileSync(new URL('../supabase/migrations/20261226121000_invoice_client_identity.sql',import.meta.url),'utf8');

test('KRS and REGON are optional, normalized and checked for expected lengths',()=>{
 assert.equal(optionalRegistryNumber('','krs'),'');
 assert.equal(optionalRegistryNumber(' 0000-123456 ','krs'),'0000123456');
 assert.equal(optionalRegistryNumber(' 123-456-789 ','regon'),'123456789');
 assert.equal(optionalRegistryNumber('12345678901234','regon'),'12345678901234');
 assert.throws(()=>optionalRegistryNumber('1234','krs'),/KRS/);
 assert.throws(()=>optionalRegistryNumber('1234567890','regon'),/REGON/);
 assert.throws(()=>optionalRegistryNumber('ABCDEFGHIJ','krs'),/KRS/);
});

test('saved office client fills invoice buyer data without treating non-NIP identifiers as valid NIP',()=>{
 const c={id:'11111111-1111-4111-8111-111111111111',kind:'company',display_name:'Firma testowa',
  tax_id:'1234563218',address:'ul. Testowa 4, Warszawa',krs:'0000123456',regon:'123456789'};
 assert.deepEqual(clientToInvoiceBuyer(c),{
  client_id:c.id,buyer_kind:'company',
  buyer_name:c.display_name,buyer_address:c.address,
  buyer_street:'ul. Testowa 4',buyer_postal_code:'',buyer_city:'Warszawa',
  buyer_nip:'1234563218',buyer_krs:'0000123456',buyer_regon:'123456789'
 });
 assert.equal(clientToInvoiceBuyer({...c,tax_id:'dowolne ID'}).buyer_nip,'');
});

test('draft payload normalizes buyer registry fields and preserves selected client association',()=>{
 const payload=prepareDraft({
  client_id:'11111111-1111-4111-8111-111111111111',
  buyer_name:'Firma testowa',buyer_address:'ul. Testowa 4, Warszawa',
  buyer_nip:'1234563218',buyer_krs:'0000-123456',buyer_regon:'123-456-789',
  issue_date:'2026-12-26',sale_date:'2026-12-26',due_on:'2026-12-30',
  payment_method:'przelew',notes:'',
  items:[{id:1,description:'Porada prawna',quantity:'1',unit_net:'100',vat:'23',vat_basis:''}]
 });
 assert.equal(payload.buyer_krs,'0000123456');
 assert.equal(payload.buyer_regon,'123456789');
 assert.equal(payload.client_id,'11111111-1111-4111-8111-111111111111');
});

test('client registry persists address, KRS and REGON and loads them after login',()=>{
 assert.match(clients,/name="street"/);
 assert.match(clients,/name="postal_code"/);
 assert.match(clients,/name="city"/);
 assert.match(clients,/name="krs"/);
 assert.match(clients,/name="regon"/);
 assert.match(clients,/optionalRegistryNumber\(form\.get\('krs'\)/);
 assert.match(clients,/optionalRegistryNumber\(form\.get\('regon'\)/);
 assert.match(entry,/select\('id,organization_id,kind,display_name,email,phone,tax_id,address,street,postal_code,city,krs,regon'\)/);
});
test('both invoice drafts and manual settlements allow choosing clients and editing copied buyer details',()=>{
 assert.match(billing,/function applyClientToDraft\(id\)/);
 assert.match(billing,/function applyClientToManual\(id\)/);
 assert.match(billing,/select\('id,kind,display_name,tax_id,address,street,postal_code,city,krs,regon'\)/);
 assert.match(billing,/Wybierz nabywcę z zakładki „Klienci”/);
 assert.match(billing,/Wybierz kontrahenta z zakładki „Klienci”/);
 assert.match(billing,/buyer_krs:.*\|\|null,buyer_regon:.*\|\|null/);
 assert.match(billing,/buyer_krs:String\(d\.buyer_krs/);
 assert.match(billing,/client_id:String\(d\.client_id/);
});

test('seller and buyer KRS/REGON appear in the printable invoice draft',()=>{
 assert.match(billing,/KRS sprzedawcy/);
 assert.match(billing,/REGON sprzedawcy/);
 assert.match(billing,/KRS nabywcy/);
 assert.match(billing,/REGON nabywcy/);
 assert.match(billing,/seller\.krs&&<p>KRS:/);
 assert.match(billing,/seller\.regon&&<p>REGON:/);
 assert.match(billing,/data\.buyer_krs&&<p>KRS:/);
 assert.match(billing,/data\.buyer_regon&&<p>REGON:/);
});
test('database enforces same-organization client links and preserves draft snapshots across edits',()=>{
 assert.match(sql,/create or replace function public\.billing_invoice_contractor_guard\(\)/);
 assert.match(sql,/c\.id=new\.client_id and c\.organization_id=new\.organization_id/);
 assert.match(sql,/CLIENT_NOT_IN_ORGANIZATION/);
 assert.match(sql,/new\.draft_content->>'client_id'/);
 assert.match(sql,/create or replace function public\.create_billing_invoice_draft/);
 assert.match(sql,/create or replace function public\.update_billing_invoice_draft/);
 assert.match(sql,/'buyer_krs',coalesce\(p_payload->>'buyer_krs',''\)/);
 assert.match(sql,/'krs',coalesce\(v_seller\.krs,''\)/);
 assert.match(sql,/'regon',coalesce\(v_seller\.regon,''\)/);
 assert.doesNotMatch(sql,/create policy billing_/);
});
