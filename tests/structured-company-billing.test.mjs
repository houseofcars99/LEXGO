import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
 addressParts,normalizeAddress,displayAddress,clientToInvoiceBuyer,prepareDraft
} from '../src/invoiceDraft.mjs';

const clients=readFileSync(new URL('../src/ClientsWorkspace.jsx',import.meta.url),'utf8');
const billing=readFileSync(new URL('../src/BillingWorkspace.jsx',import.meta.url),'utf8');
const migration=readFileSync(new URL('../supabase/migrations/20261226132500_structured_billing_addresses.sql',import.meta.url),'utf8');

test('client address copies all three separate parts to the invoice',()=>{
 const client={
  id:'11111111-1111-4111-8111-111111111111',kind:'company',
  display_name:'Spółka Próbna',street:'ul. Słoneczna 12/4',postal_code:'50-100',
  city:'Wrocław',tax_id:'1234563218',krs:'0000123456',regon:'123456789'
 };
 const buyer=clientToInvoiceBuyer(client);
 assert.deepEqual({
  buyer_kind:buyer.buyer_kind,buyer_street:buyer.buyer_street,
  buyer_postal_code:buyer.buyer_postal_code,buyer_city:buyer.buyer_city,
  buyer_krs:buyer.buyer_krs,buyer_regon:buyer.buyer_regon,
  buyer_address:buyer.buyer_address
 },{
  buyer_kind:'company',buyer_street:'ul. Słoneczna 12/4',
  buyer_postal_code:'50-100',buyer_city:'Wrocław',
  buyer_krs:'0000123456',buyer_regon:'123456789',
  buyer_address:'ul. Słoneczna 12/4, 50-100 Wrocław'
 });
});
test('private individual never inherits company registry numbers',()=>{
 const person=clientToInvoiceBuyer({id:'person',kind:'person',
  display_name:'Jan Testowy',street:'ul. Testowa 4',postal_code:'10-001',city:'Olsztyn',
  krs:'0000123456',regon:'123456789'});
 assert.equal(person.buyer_kind,'person');
 assert.equal(person.buyer_krs,'');
 assert.equal(person.buyer_regon,'');
});
test('older unstructured address is split conservatively without fabricating a postcode',()=>{
 assert.deepEqual(addressParts({address:'ul. Krótka 10, 50-100 Wrocław'}),
  {street:'ul. Krótka 10',postal_code:'50-100',city:'Wrocław'});
 assert.deepEqual(addressParts({address:'ul. Krótka 10, Wrocław'}),
  {street:'ul. Krótka 10',postal_code:'',city:'Wrocław'});
 assert.deepEqual(addressParts({address:'Adres nierozpoznawalny'}),
  {street:'Adres nierozpoznawalny',postal_code:'',city:''});
 assert.equal(displayAddress({street:'ul. Testowa 1',postal_code:'71-123',city:'Szczecin'}),
  'ul. Testowa 1, 71-123 Szczecin');
});
test('postcode validation and required address checks reject incomplete formats',()=>{
 assert.deepEqual(normalizeAddress('ul. Testowa 3','71-123','Szczecin',{required:true}),
  {street:'ul. Testowa 3',postal_code:'71-123',city:'Szczecin'});
 assert.throws(()=>normalizeAddress('ul. Testowa 3','71123','Szczecin'),/00-000/);
 assert.throws(()=>normalizeAddress('ul. Testowa 3','','Szczecin',{required:true}),/Uzupełnij/);
});
test('draft accepts structured address and refuses KRS/REGON for person',()=>{
 const base={
  buyer_kind:'company',buyer_name:'Spółka Testowa',
  buyer_street:'ul. Testowa 5',buyer_postal_code:'50-100',buyer_city:'Wrocław',
  buyer_krs:'0000123456',buyer_regon:'123456789',buyer_nip:'1234563218',
  issue_date:'2026-12-26',sale_date:'2026-12-26',due_on:'2026-12-30',
  payment_method:'przelew',notes:'',
  items:[{id:1,description:'Usługa testowa',quantity:'1',unit_net:'100',vat:'23',vat_basis:''}]
 };
 const valid=prepareDraft(base);
 assert.equal(valid.buyer_address,'ul. Testowa 5, 50-100 Wrocław');
 assert.equal(valid.buyer_krs,'0000123456');
 assert.throws(()=>prepareDraft({...base,buyer_kind:'person'}),/tylko dla spółki/);
});
test('client and invoice UI separates street postcode city and gates KRS REGON on type',()=>{
 assert.match(clients,/name="street"/);
 assert.match(clients,/name="postal_code"/);
 assert.match(clients,/name="city"/);
 assert.match(clients,/editing\.kind==='company'&&<div className="crm-fields">/);
 assert.match(billing,/seller\.seller_kind==='company'&&<div className="invoice-form-grid">/);
 assert.match(billing,/draft\.buyer_kind==='company'&&<div className="invoice-form-grid">/);
 assert.match(billing,/manualBuyer\.buyer_kind==='company'&&<>/);
 assert.match(billing,/function changeDraftKind\(kind\)/);
 assert.match(billing,/function changeManualKind\(kind\)/);
 assert.match(billing,/function changeSellerKind\(kind\)/);
 assert.match(billing,/buyer_postal_code:structured\.postal_code/);
 assert.match(billing,/displayAddress\(addressParts\(data,'buyer_'\)\)/);
});
test('server controls company-only identifiers and retains old freeform data',()=>{
 assert.match(migration,/add column if not exists street text/);
 assert.match(migration,/add column if not exists postal_code text/);
 assert.match(migration,/seller_kind='company' or \(krs is null and regon is null\)/);
 assert.match(migration,/buyer_kind='company' or \(buyer_krs is null and buyer_regon is null\)/);
 assert.match(migration,/REGISTRY_NUMBERS_COMPANY_ONLY/);
 assert.match(migration,/c\.id=new\.client_id and c\.organization_id=new\.organization_id/);
 assert.match(migration,/'buyer_street',coalesce\(p_payload->>'buyer_street',''\)/);
 assert.match(migration,/'postal_code',coalesce\(v_seller\.postal_code,''\)/);
});
