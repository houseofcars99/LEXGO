import test from 'node:test';
import assert from 'node:assert/strict';
import {lineAmounts,draftTotals,validateNip,prepareDraft,amountPLN} from '../src/invoiceDraft.mjs';
import {readFileSync} from 'node:fs';

const item=(changes={})=>({
 description:'Obsługa prawna',quantity:'1',unit_net:'100.00',vat:'23',vat_basis:'',...changes
});
test('PLN VAT computation for standard 23% invoice',()=>{
 const x=draftTotals([item()]);
 assert.deepEqual({net:x.netCents,vat:x.vatCents,gross:x.grossCents},{net:10000,vat:2300,gross:12300});
 assert.equal(x.groups[0].rate,'23');
});
test('mix 23% and 8% lines, per-line rounding, no float drift',()=>{
 const x=draftTotals([item(),item({quantity:'2',unit_net:'9.99',vat:'8'})]);
 assert.deepEqual({net:x.netCents,vat:x.vatCents,gross:x.grossCents},
  {net:11998,vat:2460,gross:14458});
 assert.deepEqual(x.groups.map(g=>g.rate),['23','8']);
});
test('quantity with three decimals and half-up per line',()=>{
 const x=lineAmounts(item({quantity:'1.234',unit_net:'1.99'}));
 assert.equal(x.netCents,246);
 assert.equal(x.vatCents,57);
 assert.equal(x.grossCents,303);
 const half=lineAmounts(item({quantity:'0.500',unit_net:'0.01',vat:'5'}));
 assert.equal(half.netCents,1);
});
test('zero or exempt VAT requires explicit legal basis',()=>{
 assert.throws(()=>lineAmounts(item({vat:'zw'})),/podstawę/);
 assert.equal(lineAmounts(item({vat:'zw',vat_basis:'Art. 43 ustawy VAT'})).vatCents,0);
 assert.equal(lineAmounts(item({vat:'0',vat_basis:'Podstawa do sprawdzenia'})).vatCents,0);
});
test('quantities, prices and rates are strictly bounded',()=>{
 assert.throws(()=>lineAmounts(item({quantity:'-1'})));
 assert.throws(()=>lineAmounts(item({quantity:'0'})));
 assert.throws(()=>lineAmounts(item({quantity:'1.2345'})));
 assert.throws(()=>lineAmounts(item({unit_net:'12.345'})));
 assert.throws(()=>lineAmounts(item({vat:'99'})));
 assert.throws(()=>draftTotals(Array(31).fill(item())),/1–30/);
});
test('correct seller/buyer NIP checksum and draft validation',()=>{
 assert.equal(validateNip('123-456-32-18'),'1234563218');
 assert.equal(validateNip('',{optional:true}),'');
 assert.throws(()=>validateNip('1234567890'),/cyfra/);
 const p=prepareDraft({buyer_name:'Spółka Testowa',buyer_address:'ul. Sztuczna 1, Wrocław',
  buyer_nip:'1234563218',issue_date:'2026-12-26',sale_date:'2026-12-26',due_on:'2026-12-30',
  payment_method:'przelew',notes:'',items:[item()]});
 assert.equal(p.buyer_nip,'1234563218');
});
test('drafts stay separate from issued invoices and the KSeF integration',()=>{
 const sql=readFileSync(new URL('../supabase/migrations/20261226103000_billing_invoice_draft_generator.sql',import.meta.url),'utf8');
 const component=readFileSync(new URL('../src/BillingWorkspace.jsx',import.meta.url),'utf8');
 assert.match(sql,/source_type in \('manual','draft'\)/);
 assert.match(sql,/v_number:='PROJ\/'/);
 assert.match(sql,/if auth\.uid\(\) is null or not public\.is_admin/);
 assert.match(component,/actuals=useMemo\(\(\)=>rows\.filter\(r=>r\.source_type!=='draft'\)/);
 assert.match(component,/PROJEKT — NIE JEST POTWIERDZENIEM WYSTAWIENIA FAKTURY VAT/);
 assert.match(component,/window\.print\(\)/);
});
