import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {manualTaxTotals} from '../src/invoiceDraft.mjs';

const ui=readFileSync(new URL('../src/BillingWorkspace.jsx',import.meta.url),'utf8');
const sql=readFileSync(new URL('../supabase/migrations/20261226115000_billing_manual_net_vat.sql',import.meta.url),'utf8');

test('manual settlement: net 1000,00 + 23% VAT = gross 1230,00',()=>{
 const r=manualTaxTotals('1000,00','23');
 assert.deepEqual(r,{netCents:100000,vatCents:23000,grossCents:123000,vatRate:'23'});
});
test('manual settlement: 8%, 5%, 0% and zwolnienie, rounded exactly',()=>{
 assert.deepEqual(manualTaxTotals('19.99','8'),{netCents:1999,vatCents:160,grossCents:2159,vatRate:'8'});
 assert.deepEqual(manualTaxTotals('0.10','5'),{netCents:10,vatCents:1,grossCents:11,vatRate:'5'});
 assert.equal(manualTaxTotals('100.00','0').grossCents,10000);
 assert.equal(manualTaxTotals('100.00','zw').vatCents,0);
 assert.equal(manualTaxTotals('0.01','23').vatCents,0);
});
test('manual settlement rejects invalid net, VAT and fractions of grosz',()=>{
 assert.throws(()=>manualTaxTotals('','23'));
 assert.throws(()=>manualTaxTotals('0','23'));
 assert.throws(()=>manualTaxTotals('-2','23'));
 assert.throws(()=>manualTaxTotals('100.001','23'));
 assert.throws(()=>manualTaxTotals('500','99'));
 assert.throws(()=>manualTaxTotals('1000000000','23'));
});
test('manual form is net-based, with VAT selector and live gross preview',()=>{
 assert.match(ui,/Wpisz rozliczenie/);
 assert.doesNotMatch(ui,/Wpisz istniejącą/);
 assert.match(ui,/name="net_amount"/);
 assert.match(ui,/name="vat_rate"/);
 assert.match(ui,/Kwota brutto/);
 assert.match(ui,/manualTaxTotals\(manualData\.net,manualData\.vat\)/);
 assert.match(ui,/manualTotals\.grossCents/);
 assert.doesNotMatch(ui,/name="gross_amount"/);
});
test('manual settlement stores both net and VAT while server recomputes gross',()=>{
 assert.match(sql,/add column if not exists net_amount/);
 assert.match(sql,/add column if not exists vat_rate/);
 assert.match(sql,/add column if not exists vat_amount/);
 assert.match(sql,/new\.gross_amount:=new\.net_amount\+new\.vat_amount/);
 assert.match(sql,/before insert or update on public\.billing_invoices/);
 assert.match(ui,/net_amount:calculated\.netCents\/100,vat_rate:calculated\.vatRate/);
});
test('old gross-only records are not silently backfilled with made-up VAT',()=>{
 assert.match(sql,/net_amount is null and vat_rate is null and vat_amount is null/);
 assert.match(ui,/Ten historyczny wpis ma tylko kwotę brutto/);
 assert.match(ui,/nie zakładamy jej automatycznie/);
});
