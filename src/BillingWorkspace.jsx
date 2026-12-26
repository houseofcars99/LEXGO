import React,{useEffect,useMemo,useState} from 'react';
import {Receipt,Plus,RefreshCcw,Wallet,Printer,FilePlus2,Settings2,X,Save,Trash2,Pencil,History} from 'lucide-react';
import {amountPLN,draftTotals,prepareDraft,validateNip,VAT_RATES,manualTaxTotals,optionalRegistryNumber,clientToInvoiceBuyer,addressParts,normalizeAddress,displayAddress} from './invoiceDraft.mjs';
import './team.css';

const money=(v,curr='PLN')=>new Intl.NumberFormat('pl-PL',{style:'currency',currency:curr}).format(Number(v||0));
const localToday=()=>new Date().toLocaleDateString('sv-SE');
const defaultSeller={legal_name:'',address:'',street:'',postal_code:'',city:'',seller_kind:'person',nip:'',bank_account:'',krs:'',regon:''};
const emptyBuyer=()=>({client_id:'',buyer_kind:'person',buyer_name:'',buyer_address:'',buyer_street:'',buyer_postal_code:'',buyer_city:'',buyer_nip:'',buyer_krs:'',buyer_regon:''});
const initialDraft=()=>({
 ...emptyBuyer(),
 issue_date:localToday(),sale_date:localToday(),due_on:localToday(),
 payment_method:'przelew',notes:'',
 items:[{id:1,description:'Usługa prawna',quantity:'1',unit_net:'500.00',vat:'23',vat_basis:''}]
});
function documentCalc(row){
 try{return draftTotals(row?.draft_content?.items||[]);}catch{return null;}
}
function DraftPaper({row}){
 const data=row.draft_content||{};
 const calc=documentCalc(row);
 if(!calc)return <div id="invoice-print-sheet">Nie można wyświetlić projektu faktury — nieprawidłowe pozycje.</div>;
 const seller=data.seller||{};
 return <article id="invoice-print-sheet" className="invoice-paper">
   <div className="invoice-paper-top">
    <div><span className="invoice-paper-brand">LEXGO</span><h2>Projekt faktury</h2>
      <p>Dokument roboczy · nieprzesłany do KSeF</p></div>
    <div className="invoice-paper-number"><b>{row.invoice_number}</b><span>Numer referencyjny projektu, nie numer faktury wystawionej</span></div>
   </div>
   <div className="invoice-paper-dates">
    <div><small>Data przygotowania projektu</small><b>{row.issue_date}</b></div>
    <div><small>Data wykonania usługi</small><b>{data.sale_date}</b></div>
    <div><small>Termin zapłaty</small><b>{row.due_on}</b></div>
   </div>
   <div className="invoice-paper-parties">
    <div><small>SPRZEDAWCA</small><b>{seller.legal_name}</b><p>{displayAddress({...seller,...addressParts(seller)})}</p>
      <p>NIP: {seller.nip}</p>
      {seller.krs&&<p>KRS: {seller.krs}</p>}
      {seller.regon&&<p>REGON: {seller.regon}</p>}</div>
    <div><small>NABYWCA</small><b>{data.buyer_name}</b><p>{displayAddress(addressParts(data,'buyer_'))||data.buyer_address}</p>
      <p>{data.buyer_nip?'NIP: '+data.buyer_nip:'Brak podanego NIP'}</p>
      {data.buyer_krs&&<p>KRS: {data.buyer_krs}</p>}
      {data.buyer_regon&&<p>REGON: {data.buyer_regon}</p>}</div>
   </div>
   <table className="invoice-paper-items"><thead><tr>
    <th>Lp.</th><th>Nazwa usługi</th><th>Ilość</th><th>Cena netto</th><th>VAT</th><th>Netto</th><th>VAT kwota</th><th>Brutto</th>
   </tr></thead><tbody>
    {data.items.map((item,i)=><tr key={i}>
      <td>{i+1}</td><td>{item.description}{item.vat_basis&&<small>Podstawa stawki: {item.vat_basis}</small>}</td>
      <td>{item.quantity}</td><td>{money(item.unit_net)}</td>
      <td>{item.vat==='zw'?'zw.':item.vat+'%'}</td>
      <td>{amountPLN(calc.lines[i].netCents)}</td>
      <td>{amountPLN(calc.lines[i].vatCents)}</td>
      <td>{amountPLN(calc.lines[i].grossCents)}</td>
    </tr>)}
   </tbody></table>
   <div className="invoice-paper-summary">
    <table><thead><tr><th>Stawka VAT</th><th>Netto</th><th>Kwota VAT</th><th>Brutto</th></tr></thead>
    <tbody>{calc.groups.map(g=><tr key={g.rate}><td>{g.rate==='zw'?'zw.':g.rate+'%'}</td>
      <td>{amountPLN(g.netCents)}</td><td>{amountPLN(g.vatCents)}</td><td>{amountPLN(g.grossCents)}</td>
    </tr>)}</tbody></table>
    <div className="invoice-paper-total"><small>RAZEM DO ZAPŁATY (PROJEKT)</small><b>{amountPLN(calc.grossCents)}</b></div>
   </div>
   <div className="invoice-paper-payment">
    <div><small>Forma płatności</small><b>{({przelew:'Przelew',gotówka:'Gotówka',karta:'Karta'})[data.payment_method]||data.payment_method}</b></div>
    <div><small>Numer rachunku</small><b>{seller.bank_account||'Nie podano'}</b></div>
   </div>
   {data.notes&&<p className="invoice-paper-notes">Uwagi: {data.notes}</p>}
   <footer className="invoice-paper-warning">
    PROJEKT — NIE JEST POTWIERDZENIEM WYSTAWIENIA FAKTURY VAT.
    NIE WYSŁANO DO KSeF. Należy sprawdzić dane i zastosowanie właściwego trybu wystawienia faktury.
   </footer>
  </article>;
}
export default function BillingWorkspace({db,orgId,admin,userId}){
 const [rows,setRows]=useState([]),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false);
 const [clientRecords,setClientRecords]=useState([]);
 const [showForm,setShowForm]=useState(false),[showDraft,setShowDraft]=useState(false),[showSeller,setShowSeller]=useState(false);
 const [editingManual,setEditingManual]=useState(null),[editingDraft,setEditingDraft]=useState(null);
 const [manualData,setManualData]=useState({net:'',vat:'23',currency:'PLN'});
 const [manualBuyer,setManualBuyer]=useState(emptyBuyer);
 const [historyRow,setHistoryRow]=useState(null),[historyEntries,setHistoryEntries]=useState([]),[historyLoading,setHistoryLoading]=useState(false);
 const [seller,setSeller]=useState(defaultSeller),[sellerSaved,setSellerSaved]=useState(false);
 const [draft,setDraft]=useState(initialDraft);
 const [nextItemId,setNextItemId]=useState(2);
 const [printRow,setPrintRow]=useState(null),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [paidEdits,setPaidEdits]=useState({});
 async function refresh(){
  if(!admin||!orgId){setRows([]);setSellerSaved(false);setClientRecords([]);return;}
  setLoading(true);
  try{
   const [list,s,clientsResult]=await Promise.all([
    db.from('billing_invoices')
      .select('id,invoice_number,customer_name,issue_date,due_on,currency,net_amount,vat_rate,vat_amount,gross_amount,amount_paid,notes,source_type,draft_content,updated_at,client_id,buyer_kind,buyer_address,buyer_street,buyer_postal_code,buyer_city,buyer_nip,buyer_krs,buyer_regon')
      .eq('organization_id',orgId).order('issue_date',{ascending:false}).limit(150),
    db.from('billing_seller_profiles')
      .select('legal_name,address,street,postal_code,city,seller_kind,nip,bank_account,krs,regon').eq('organization_id',orgId).maybeSingle(),
    db.from('clients')
      .select('id,kind,display_name,tax_id,address,street,postal_code,city,krs,regon')
      .eq('organization_id',orgId).order('display_name').limit(1000)
   ]);
   if(list.error)throw list.error;
   if(s.error)throw s.error;
   if(clientsResult.error)throw clientsResult.error;
   setRows(list.data||[]);setSeller({...defaultSeller,...(s.data||{}),...addressParts(s.data||{})});setSellerSaved(Boolean(s.data));
   setClientRecords(clientsResult.data||[]);
  }catch(e){setError('Odczyt rejestru finansowego: '+e.message)}
  finally{setLoading(false);}
 }
 useEffect(()=>{setError('');setMessage('');setShowDraft(false);setShowSeller(false);setPrintRow(null);setShowForm(false);setEditingManual(null);setEditingDraft(null);setHistoryRow(null);refresh();},[orgId,admin]);
 const actuals=useMemo(()=>rows.filter(r=>r.source_type!=='draft'),[rows]);
 const drafts=useMemo(()=>rows.filter(r=>r.source_type==='draft'),[rows]);
 const totals=useMemo(()=>actuals.filter(r=>r.currency==='PLN').reduce((a,r)=>{
  a.total+=Number(r.gross_amount||0);a.paid+=Number(r.amount_paid||0);return a;
 },{total:0,paid:0}),[actuals]);
 const currencies=[...new Set(actuals.map(r=>r.currency))];
 const totalsDraft=useMemo(()=>{try{return draftTotals(draft.items);}catch{return null;}},[draft.items]);
 const manualTotals=useMemo(()=>{try{return manualTaxTotals(manualData.net,manualData.vat);}catch{return null;}},[manualData.net,manualData.vat]);
 const changeDraft=(key,value)=>setDraft(old=>({...old,[key]:value}));
 const changeItem=(id,key,value)=>setDraft(old=>({...old,items:old.items.map(i=>i.id===id?{...i,[key]:value}:i)}));
 function addLine(){
  if(draft.items.length>=30)return;
  setDraft(old=>({...old,items:[...old.items,{id:nextItemId,description:'Usługa prawna',quantity:'1',unit_net:'0.00',vat:'23',vat_basis:''}]}));
  setNextItemId(v=>v+1);
 }

 function changeDraftKind(kind){
   setDraft(old=>({...old,buyer_kind:kind,buyer_krs:kind==='company'?old.buyer_krs:'',buyer_regon:kind==='company'?old.buyer_regon:''}));
 }
 function changeManualKind(kind){
   setManualBuyer(old=>({...old,buyer_kind:kind,buyer_krs:kind==='company'?old.buyer_krs:'',buyer_regon:kind==='company'?old.buyer_regon:''}));
 }
 function changeSellerKind(kind){
   setSeller(old=>({...old,seller_kind:kind,krs:kind==='company'?old.krs:'',regon:kind==='company'?old.regon:''}));
 }
 function applyClientToDraft(id){
   const client=clientRecords.find(c=>c.id===id);
   if(!client){setDraft(old=>({...old,client_id:''}));return;}
   setDraft(old=>({...old,...clientToInvoiceBuyer(client)}));
 }
 function applyClientToManual(id){
   const client=clientRecords.find(c=>c.id===id);
   if(!client){setManualBuyer(old=>({...old,client_id:''}));return;}
   setManualBuyer(old=>({...old,...clientToInvoiceBuyer(client)}));
 }
 function openManualEdit(row){
  setError('');setMessage('');
  setManualData({
    net:row.net_amount==null?'':String(row.net_amount),
    vat:row.vat_rate||'23',
    currency:row.currency||'PLN'
  });
  setManualBuyer({
    client_id:row.client_id||'',
    buyer_kind:row.buyer_kind||((row.buyer_krs||row.buyer_regon)?'company':'person'),
    buyer_name:row.customer_name||'',
    buyer_address:row.buyer_address||'',
    ...Object.fromEntries(Object.entries(addressParts(row,'buyer_')).map(([k,v])=>['buyer_'+k,v])),
    buyer_nip:row.buyer_nip||'',
    buyer_krs:row.buyer_krs||'',
    buyer_regon:row.buyer_regon||''
  });
  setEditingManual(row);setShowForm(true);
 }
 function openNewManual(){
  setError('');setMessage('');
  setManualData({net:'',vat:'23',currency:'PLN'});
  setManualBuyer(emptyBuyer());
  setEditingManual(null);
  setShowForm(true);
 }
 function openDraftEdit(row){
  setError('');setMessage('');
  const d=row.draft_content||{};
  if(!Array.isArray(d.items)||!d.items.length){setError('Nie można edytować projektu — brakuje pozycji.');return;}
  const items=d.items.map((it,index)=>({
   id:index+1,description:String(it.description||''),
   quantity:String(it.quantity||'1'),
   unit_net:String(it.unit_net||'0.00'),vat:String(it.vat||'23'),
   vat_basis:String(it.vat_basis||'')
  }));
  setDraft({
   buyer_name:String(d.buyer_name||row.customer_name),
   buyer_address:String(d.buyer_address||''),
   buyer_nip:String(d.buyer_nip||''),
   buyer_krs:String(d.buyer_krs||''),
   buyer_regon:String(d.buyer_regon||''),
   buyer_kind:String(d.buyer_kind||row.buyer_kind||((d.buyer_krs||d.buyer_regon)?'company':'person')),
   buyer_street:addressParts(d,'buyer_').street,
   buyer_postal_code:addressParts(d,'buyer_').postal_code,
   buyer_city:addressParts(d,'buyer_').city,
   client_id:String(d.client_id||row.client_id||''),
   issue_date:String(d.issue_date||row.issue_date),
   sale_date:String(d.sale_date||row.issue_date),
   due_on:String(d.due_on||row.due_on||row.issue_date),
   payment_method:String(d.payment_method||'przelew'),
   notes:String(d.notes||''),
   items
  });
  setNextItemId(items.length+1);
  setEditingDraft(row);
  setShowDraft(true);
 }
 function openNewDraft(){
  setError('');setMessage('');
  if(!sellerSaved){setError('Przed utworzeniem projektu uzupełnij i zapisz dane sprzedawcy.');setShowSeller(true);return;}
  setEditingDraft(null);setDraft(initialDraft());setNextItemId(2);setShowDraft(true);
 }
 async function showHistory(row){
  if(!admin||!orgId)return;
  setHistoryLoading(true);setError('');setHistoryRow(row);setHistoryEntries([]);
  const {data,error:e}=await db.from('billing_invoice_change_log')
    .select('id,changed_at,previous_data,current_data,changed_by')
    .eq('organization_id',orgId).eq('invoice_id',row.id)
    .order('changed_at',{ascending:false}).limit(50);
  if(e){setError('Nie można odczytać historii zmian: '+e.message);setHistoryRow(null);}
  else setHistoryEntries(data||[]);
  setHistoryLoading(false);
 }
 function historyDiff(entry){
  const before=entry.previous_data||{},after=entry.current_data||{};
  const fields={
   invoice_number:'Numer w rejestrze',customer_name:'Kontrahent',
   client_id:'Wybrany klient',buyer_kind:'Typ nabywcy',buyer_address:'Adres nabywcy',
   buyer_street:'Ulica nabywcy',buyer_postal_code:'Kod pocztowy nabywcy',buyer_city:'Miejscowość nabywcy',
   buyer_nip:'NIP nabywcy',buyer_krs:'KRS nabywcy',buyer_regon:'REGON nabywcy',
   issue_date:'Data',due_on:'Termin płatności',currency:'Waluta',
   net_amount:'Kwota netto',vat_rate:'Stawka VAT',vat_amount:'Kwota VAT',
   gross_amount:'Kwota brutto',amount_paid:'Wpłacono',notes:'Uwagi'
  };
  const labels=Object.entries(fields)
   .filter(([k])=>JSON.stringify(before[k])!==JSON.stringify(after[k]))
   .map(([k,label])=>label);
  if(JSON.stringify(before.draft_content)!==JSON.stringify(after.draft_content))
   labels.push('Treść projektu: nabywca, usługi, VAT lub sprzedawca');
  return labels;
 }

 async function saveSeller(e){
  e.preventDefault();if(!admin)return;
  setBusy(true);setError('');setMessage('');
  try{
   const address=normalizeAddress(seller.street,seller.postal_code,seller.city,{required:true});
   const normalized={...seller,legal_name:seller.legal_name.trim(),
    ...address,address:displayAddress(address),seller_kind:seller.seller_kind,
    nip:validateNip(seller.nip),
    krs:seller.seller_kind==='company'?(optionalRegistryNumber(seller.krs,'krs')||null):null,
    regon:seller.seller_kind==='company'?(optionalRegistryNumber(seller.regon,'regon')||null):null,
    bank_account:String(seller.bank_account||'').trim()};
   if(normalized.legal_name.length<2||normalized.address.length<5)throw Error('Uzupełnij nazwę i adres sprzedawcy');
   const {error:e}=await db.from('billing_seller_profiles').upsert({
     organization_id:orgId,...normalized,updated_by:userId,updated_at:new Date().toISOString()
   },{onConflict:'organization_id'});
   if(e)throw e;setSellerSaved(true);setSeller(normalized);setShowSeller(false);
   setMessage('Zapisano dane sprzedawcy — będą kopiowane do każdego nowego projektu.');
  }catch(e){setError(e.message)}
  finally{setBusy(false);}
 }
 async function createDraft(e){
  e.preventDefault();if(!admin||busy)return;
  setBusy(true);setError('');setMessage('');
  try{
   if(!sellerSaved)throw Error('Najpierw zapisz dane sprzedawcy.');
   const payload=prepareDraft(draft);
   const {data,error:e}=editingDraft
    ? await db.rpc('update_billing_invoice_draft',{p_organization_id:orgId,p_invoice_id:editingDraft.id,p_expected_updated_at:editingDraft.updated_at,p_payload:payload})
    : await db.rpc('create_billing_invoice_draft',{p_organization_id:orgId,p_payload:payload});
   if(e)throw e;
   const newId=editingDraft?data:(Array.isArray(data)?data[0]?.draft_id:null);
   if(!newId)throw Error('Nie udało się potwierdzić zapisu projektu w bazie.');
   const {data:record,error:readError}=await db.from('billing_invoices').select(
    'id,invoice_number,customer_name,issue_date,due_on,currency,gross_amount,amount_paid,notes,source_type,draft_content,updated_at,client_id,buyer_address,buyer_nip,buyer_krs,buyer_regon'
   ).eq('organization_id',orgId).eq('id',newId).single();
   if(readError)throw readError;
   setShowDraft(false);setDraft(initialDraft());setNextItemId(2);setEditingDraft(null);
   setPrintRow(record);
   setMessage((editingDraft?'Zapisano zmiany projektu ':'Utworzono projekt ')+record.invoice_number+'. Dokument nie został wystawiony ani wysłany do KSeF.');
   await refresh();
  }catch(e){setError('Nie zapisano projektu: '+e.message)}
  finally{setBusy(false);}
 }
 async function create(e){
  e.preventDefault();if(!admin)return;
  setBusy(true);setError('');setMessage('');
  const fd=new FormData(e.currentTarget);
  try{
   const calculated=manualTaxTotals(manualData.net,manualData.vat);
   const name=String(manualBuyer.buyer_name||'').trim();
   const structured=normalizeAddress(manualBuyer.buyer_street,manualBuyer.buyer_postal_code,manualBuyer.buyer_city);
   const address=displayAddress(structured);
   if(address.length>500)throw Error('Adres kontrahenta może mieć maksymalnie 500 znaków.');
   const nip=validateNip(manualBuyer.buyer_nip,{optional:true});
   const krs=manualBuyer.buyer_kind==='company'?optionalRegistryNumber(manualBuyer.buyer_krs,'krs'):'';
   const regon=manualBuyer.buyer_kind==='company'?optionalRegistryNumber(manualBuyer.buyer_regon,'regon'):'';
   const gross=calculated.grossCents/100;
   const paid=Number(fd.get('amount_paid')||0);
   if(!Number.isFinite(paid)||paid<0||paid>gross||Math.round(paid*100)/100!==paid)
    throw Error('Wpłata musi być nieujemną kwotą brutto w pełnych groszach, nie większą od kwoty rozliczenia.');
   const fields={
    invoice_number:String(fd.get('invoice_number')||'').trim(),
    customer_name:name,
    client_id:manualBuyer.client_id||null,buyer_kind:manualBuyer.buyer_kind,
    buyer_address:address||null,
    buyer_street:structured.street||null,buyer_postal_code:structured.postal_code||null,buyer_city:structured.city||null,
    buyer_nip:nip||null,buyer_krs:krs||null,buyer_regon:regon||null,
    issue_date:fd.get('issue_date'),due_on:fd.get('due_on')||null,
    currency:manualData.currency,net_amount:calculated.netCents/100,vat_rate:calculated.vatRate,gross_amount:gross,amount_paid:paid,
    notes:String(fd.get('notes')||'').trim()
   };
   if(!fields.invoice_number||fields.invoice_number.length>80||fields.customer_name.length<2||fields.customer_name.length>200)
    throw Error('Sprawdź numer dokumentu i nazwę kontrahenta.');
   if(!['PLN','EUR','USD'].includes(fields.currency))throw Error('Niepoprawna waluta.');
   if(fields.notes.length>1500)throw Error('Uwagi mogą mieć maksymalnie 1500 znaków.');
   if(editingManual){
    const {data:updated,error:e}=await db.from('billing_invoices')
     .update(fields)
     .eq('id',editingManual.id).eq('organization_id',orgId)
     .eq('source_type','manual').eq('updated_at',editingManual.updated_at)
     .select('id').maybeSingle();
    if(e)throw e;
    if(!updated)throw Error('Wpis został zmieniony w innej sesji. Odśwież rejestr i spróbuj ponownie.');
    setMessage('Zapisano zmiany w ewidencji '+fields.invoice_number+'. Nie zmienia to faktury wystawionej poza LEXGO.');
   }else{
    const {error:e}=await db.from('billing_invoices').insert({
      organization_id:orgId,...fields,created_by:userId,source_type:'manual'
    });
    if(e)throw e;
    setMessage('Dodano istniejącą fakturę do prywatnego rejestru rozliczeń.');
   }
   setShowForm(false);setEditingManual(null);await refresh();
  }catch(e){setError(e.message)}
  finally{setBusy(false);}
 }
 async function savePaid(row){
  setBusy(true);setError('');setMessage('');
  try{
   if(row.source_type==='draft')throw Error('Projekt nie jest należnością — nie rozliczaj go jako wystawionej faktury.');
   const value=Number(paidEdits[row.id]);
   if(!Number.isFinite(value)||value<0||value>Number(row.gross_amount))throw Error('Wpłata musi mieścić się między 0 a kwotą brutto.');
   const {data:updated,error:e}=await db.from('billing_invoices').update({amount_paid:value})
     .eq('id',row.id).eq('organization_id',orgId).eq('source_type','manual')
     .eq('updated_at',row.updated_at).select('id').maybeSingle();
   if(e)throw e;
   if(!updated)throw Error('Wpis został zmieniony w innej sesji — odśwież rejestr i spróbuj ponownie.');
   setMessage('Zaktualizowano odnotowaną wpłatę.');setPaidEdits(old=>({...old,[row.id]:undefined}));await refresh();
  }catch(e){setError(e.message)}
  finally{setBusy(false);}
 }
 if(!admin)return <section className="lx-card lx-feature"><h2>Brak dostępu do rozliczeń</h2><p>Moduł jest dostępny wyłącznie dla szefa / administratora kancelarii.</p></section>;
 return <div className="billing-workspace">
  <div className="team-intro"><div><h2><Receipt size={22}/> Faktury i rozliczenia</h2>
   <p>Rejestr wystawionych poza LEXGO faktur oraz generator projektów z obliczeniami VAT. Projekty nie są wystawiane w KSeF.</p></div>
   <div className="team-actions">
    <button className="lx-btn" onClick={refresh} disabled={loading||busy}><RefreshCcw size={15}/> Odśwież</button>
    <button className="lx-btn" onClick={()=>setShowSeller(true)}><Settings2 size={15}/> Dane sprzedawcy</button>
    <button className="lx-btn" onClick={openNewManual}><Plus size={15}/> Wpisz rozliczenie</button>
    <button className="lx-btn primary" onClick={openNewDraft}><FilePlus2 size={15}/> Nowy projekt faktury</button>
   </div>
  </div>
  {error&&<div className="lx-error" role="alert">{error}</div>}
  {message&&<div className="lx-success" role="status">{message}</div>}
  <div className="lx-alert invoice-caution">Możesz edytować projekty faktur i wpisy rejestru. <b>Zmiana wpisu w ewidencji nie zmienia faktury już wystawionej poza LEXGO.</b> Projekty nie są fakturami wystawionymi i nie trafiają do KSeF. Każda zmiana zostaje zapisana w historii.</div>
  <div className="team-summary">
   <div><small>Istniejące faktury w rejestrze</small><strong>{actuals.length}</strong></div>
   <div><small>Nieopłacone (PLN, bez projektów)</small><strong>{money(totals.total-totals.paid)}</strong></div>
   <div><small>Projekty faktur</small><strong>{drafts.length}</strong></div>
  </div>
  {currencies.some(c=>c!=='PLN')&&<p className="lx-muted">Zestawienie należności obejmuje tylko PLN; inne waluty bez nieudokumentowanego przeliczania kursów.</p>}
  <section className="lx-card">
   <div className="lx-cardhead"><h2>Rejestr faktur i projektów</h2><span className="lx-badge">Wyłącznie administrator</span></div>
   <div className="lx-table"><table><thead><tr><th>Numer</th><th>Kontrahent</th><th>Data / termin</th><th>Brutto</th><th>Wpłacono</th><th>Status</th><th>Działanie</th></tr></thead>
    <tbody>{rows.map(r=>{
     const isDraft=r.source_type==='draft';
     const done=!isDraft&&Number(r.amount_paid)>=Number(r.gross_amount);
     const pending=Number(r.gross_amount)-Number(r.amount_paid);
     const dirty=paidEdits[r.id]!==undefined;
     return <tr key={r.id}>
      <td><b>{r.invoice_number}</b></td>
      <td>{r.customer_name}
       {(r.buyer_krs||r.buyer_regon)&&<small className="team-billing-sub">
        {r.buyer_krs?'KRS '+r.buyer_krs:''}{r.buyer_krs&&r.buyer_regon?' · ':''}{r.buyer_regon?'REGON '+r.buyer_regon:''}
       </small>}</td>
      <td>{r.issue_date}<small className="team-billing-sub">Do {r.due_on||'—'}</small></td>
      <td><b>{money(r.gross_amount,r.currency)}</b>
       {!isDraft&&r.net_amount!=null&&
        <small className="team-billing-sub">Netto {money(r.net_amount,r.currency)} · VAT {r.vat_rate==='zw'?'zw.':r.vat_rate+'%'}</small>}
      </td>
      <td>{isDraft?'—':money(r.amount_paid,r.currency)}</td>
      <td><span className={'lx-badge '+(done?'green':'')}>{isDraft?'Projekt · nie wystawiono':done?'Opłacono':pending>0&&Number(r.amount_paid)>0?'Częściowa wpłata':'Nieopłacono'}</span></td>
      <td><div className="invoice-record-actions">
       {isDraft?<button type="button" className="lx-btn small" onClick={()=>setPrintRow(r)}><Printer size={15}/> Podgląd / PDF</button>:
        <div className="team-payment-editor"><input type="number" step="0.01" min="0" max={r.gross_amount}
        aria-label={'Wpłacono do faktury '+r.invoice_number} value={dirty?paidEdits[r.id]:r.amount_paid}
        onChange={e=>setPaidEdits(old=>({...old,[r.id]:e.target.value}))}/>
        <button className="lx-btn small" disabled={!dirty||busy} onClick={()=>savePaid(r)}>Wpłata</button></div>}
       <button className="lx-btn small" type="button" disabled={busy} onClick={()=>isDraft?openDraftEdit(r):openManualEdit(r)}><Pencil size={14}/> Edytuj</button>
       <button className="lx-btn small" type="button" onClick={()=>showHistory(r)}><History size={14}/> Historia</button>
      </div></td>
     </tr>})}</tbody>
   </table></div>
   {!rows.length&&<p className="lx-empty">Brak dokumentów. Utwórz pierwszy projekt lub zarejestruj istniejącą fakturę.</p>}
  </section>
  {showSeller&&<div className="lx-backdrop" onClick={e=>{if(e.target===e.currentTarget)setShowSeller(false)}}><section className="lx-modal">
   <div className="lx-cardhead"><h2>Dane sprzedawcy (kancelarii)</h2><button className="lx-btn" type="button" onClick={()=>setShowSeller(false)}>Zamknij</button></div>
   <div className="lx-modalbody"><form className="lx-form" onSubmit={saveSeller}>
    <label className="lx-label">Pełna nazwa prawna<input value={seller.legal_name} minLength={2} maxLength={200} required onChange={e=>setSeller(o=>({...o,legal_name:e.target.value}))}/></label>
    <label className="lx-label">Typ sprzedawcy
      <select value={seller.seller_kind||'person'} onChange={e=>changeSellerKind(e.target.value)}>
        <option value="person">Osoba fizyczna</option>
        <option value="company">Spółka / osoba prawna</option>
      </select>
    </label>
    <label className="lx-label">Ulica i numer
      <input required minLength={2} maxLength={250} value={seller.street||''}
        onChange={e=>setSeller(o=>({...o,street:e.target.value}))} placeholder="ul. Przykładowa 12/3"/>
    </label>
    <div className="invoice-form-grid">
      <label className="lx-label">Kod pocztowy
        <input required pattern="[0-9]{2}-[0-9]{3}" maxLength={6} value={seller.postal_code||''}
          onChange={e=>setSeller(o=>({...o,postal_code:e.target.value}))} placeholder="00-000"/>
      </label>
      <label className="lx-label">Miejscowość
        <input required minLength={2} maxLength={120} value={seller.city||''}
          onChange={e=>setSeller(o=>({...o,city:e.target.value}))} placeholder="Wrocław"/>
      </label>
    </div>
    <label className="lx-label">NIP (10 cyfr)<input value={seller.nip} required maxLength={15} onChange={e=>setSeller(o=>({...o,nip:e.target.value}))}/></label>
    <div className="invoice-form-grid">
      <label className="lx-label">KRS sprzedawcy (spółka / osoba prawna)
        <input inputMode="numeric" value={seller.krs||''} maxLength={13} placeholder="10 cyfr"
          disabled={seller.seller_kind!=='company'} onChange={e=>setSeller(o=>({...o,krs:e.target.value}))}/>
      </label>
      <label className="lx-label">REGON sprzedawcy (spółka / osoba prawna)
        <input inputMode="numeric" value={seller.regon||''} maxLength={18} placeholder="9 lub 14 cyfr"
          disabled={seller.seller_kind!=='company'} onChange={e=>setSeller(o=>({...o,regon:e.target.value}))}/>
      </label>
    </div>
    <label className="lx-label">Numer rachunku (opcjonalny)<input value={seller.bank_account||''} maxLength={80} onChange={e=>setSeller(o=>({...o,bank_account:e.target.value}))}/></label>
    <p className="lx-muted">Dane zostaną zapisane tylko w kancelarii i będą kopiowane do kolejnych projektów.</p>
    <button className="lx-btn primary" disabled={busy}><Save size={16}/> Zapisz dane sprzedawcy</button>
   </form></div>
  </section></div>}
  {showDraft&&<div className="lx-backdrop" onClick={e=>{if(e.target===e.currentTarget)setShowDraft(false)}}><section className="lx-modal invoice-editor-modal">
   <div className="lx-cardhead"><h2>{editingDraft?"Edytuj projekt "+editingDraft.invoice_number:"Nowy projekt faktury"}</h2><button className="lx-btn" type="button" onClick={()=>setShowDraft(false)}><X size={15}/> Zamknij</button></div>
   <div className="lx-modalbody">{error&&<p className="lx-error" role="alert">{error}</p>}<form className="lx-form" onSubmit={createDraft}>
    <p className="lx-muted">Sprzedawca: <b>{seller.legal_name}</b> · NIP {seller.nip}. {editingDraft?"Numer projektu pozostanie bez zmian. Przy zapisie zostanie zastosowany aktualny profil sprzedawcy i utworzony wpis w historii zmian.":"Numer PROJ/ROK/NNNNN zostanie nadany automatycznie."}</p>
    <label className="lx-label">Wybierz nabywcę z zakładki „Klienci”
      <select value={draft.client_id||''} onChange={e=>applyClientToDraft(e.target.value)}>
        <option value="">Wpisz ręcznie / bez powiązania z kartoteką</option>
        {clientRecords.map(c=><option key={c.id} value={c.id}>{c.display_name}{c.tax_id?' · '+c.tax_id:''}</option>)}
      </select>
    </label>
    <p className="lx-muted">Wybór klienta uzupełni nazwę, zapisany adres, KRS i REGON oraz NIP, o ile identyfikator w kartotece jest prawidłowym NIP. Pola można poprawić dla tego projektu bez zmieniania kartoteki.</p>
    <div className="invoice-form-grid">
      <label className="lx-label">Nabywca — nazwa / imię i nazwisko<input value={draft.buyer_name} required maxLength={200} onChange={e=>changeDraft('buyer_name',e.target.value)}/></label>
      <label className="lx-label">NIP nabywcy (opcjonalnie)<input value={draft.buyer_nip} maxLength={15} onChange={e=>changeDraft('buyer_nip',e.target.value)}/></label>
    </div>
    <label className="lx-label">Typ nabywcy
      <select value={draft.buyer_kind||'person'} onChange={e=>changeDraftKind(e.target.value)}>
        <option value="person">Osoba fizyczna</option>
        <option value="company">Spółka / osoba prawna</option>
      </select>
    </label>
    <div className="invoice-form-grid">
      <label className="lx-label">KRS nabywcy (spółka / osoba prawna)
        <input inputMode="numeric" value={draft.buyer_krs||''} maxLength={13} placeholder="10 cyfr"
          disabled={draft.buyer_kind!=='company'} onChange={e=>changeDraft('buyer_krs',e.target.value)}/>
      </label>
      <label className="lx-label">REGON nabywcy (spółka / osoba prawna)
        <input inputMode="numeric" value={draft.buyer_regon||''} maxLength={18} placeholder="9 lub 14 cyfr"
          disabled={draft.buyer_kind!=='company'} onChange={e=>changeDraft('buyer_regon',e.target.value)}/>
      </label>
    </div>
    <label className="lx-label">Ulica i numer nabywcy
      <input required minLength={2} maxLength={250} value={draft.buyer_street||''}
        onChange={e=>changeDraft('buyer_street',e.target.value)} placeholder="ul. Przykładowa 12/3"/>
    </label>
    <div className="invoice-form-grid">
      <label className="lx-label">Kod pocztowy
        <input required pattern="[0-9]{2}-[0-9]{3}" maxLength={6} value={draft.buyer_postal_code||''}
          onChange={e=>changeDraft('buyer_postal_code',e.target.value)} placeholder="00-000"/>
      </label>
      <label className="lx-label">Miejscowość
        <input required minLength={2} maxLength={120} value={draft.buyer_city||''}
          onChange={e=>changeDraft('buyer_city',e.target.value)} placeholder="Wrocław"/>
      </label>
    </div>
    <div className="invoice-form-grid thirds">
      <label className="lx-label">Data projektu<input type="date" required value={draft.issue_date} onChange={e=>changeDraft('issue_date',e.target.value)}/></label>
      <label className="lx-label">Data wykonania usługi<input type="date" required value={draft.sale_date} onChange={e=>changeDraft('sale_date',e.target.value)}/></label>
      <label className="lx-label">Termin zapłaty<input type="date" required value={draft.due_on} onChange={e=>changeDraft('due_on',e.target.value)}/></label>
    </div>
    <div className="invoice-line-title"><h3>Pozycje projektu</h3><button type="button" className="lx-btn small" disabled={draft.items.length>=30} onClick={addLine}><Plus size={14}/> Dodaj usługę</button></div>
    {draft.items.map((item,index)=><div className="invoice-line-editor" key={item.id}>
      <div className="invoice-line-head"><b>Pozycja {index+1}</b><button type="button" className="lx-btn small" disabled={draft.items.length===1} onClick={()=>setDraft(old=>({...old,items:old.items.filter(x=>x.id!==item.id)}))}><Trash2 size={14}/> Usuń</button></div>
      <label className="lx-label">Nazwa usługi<input required maxLength={250} minLength={2} value={item.description} onChange={e=>changeItem(item.id,'description',e.target.value)}/></label>
      <div className="invoice-form-grid thirds">
       <label className="lx-label">Ilość<input required inputMode="decimal" value={item.quantity} onChange={e=>changeItem(item.id,'quantity',e.target.value)}/></label>
       <label className="lx-label">Cena netto (PLN)<input required inputMode="decimal" value={item.unit_net} onChange={e=>changeItem(item.id,'unit_net',e.target.value)}/></label>
       <label className="lx-label">Stawka VAT<select value={item.vat} onChange={e=>changeItem(item.id,'vat',e.target.value)}>{VAT_RATES.map(rate=><option key={rate} value={rate}>{rate==='zw'?'Zwolnione':rate+'%'}</option>)}</select></label>
      </div>
      {['0','zw'].includes(item.vat)&&<label className="lx-label">Podstawa zastosowania stawki / zwolnienia<input minLength={5} maxLength={300} required value={item.vat_basis} onChange={e=>changeItem(item.id,'vat_basis',e.target.value)} placeholder="Przepis uzasadniający zastosowaną stawkę"/></label>}
    </div>)}
    <div className="invoice-preview-total">
      <span>Podgląd wyliczenia (kwoty brutto)</span>
      <strong>{totalsDraft?amountPLN(totalsDraft.grossCents):'Uzupełnij poprawnie pozycje'}</strong>
      {totalsDraft&&<small>Netto {amountPLN(totalsDraft.netCents)} · VAT {amountPLN(totalsDraft.vatCents)}</small>}
    </div>
    <div className="invoice-form-grid">
     <label className="lx-label">Sposób zapłaty<select value={draft.payment_method} onChange={e=>changeDraft('payment_method',e.target.value)}>
      <option value="przelew">Przelew</option><option value="gotówka">Gotówka</option><option value="karta">Karta</option>
     </select></label>
     <label className="lx-label">Waluta<input value="PLN (wersja testowa)" disabled/></label>
    </div>
    <label className="lx-label">Uwagi (opcjonalne)<textarea rows={2} maxLength={1500} value={draft.notes} onChange={e=>changeDraft('notes',e.target.value)}/></label>
    <p className="lx-muted">Zapisany projekt nie zwiększy należności kancelarii i nie zostanie przesłany do KSeF. Weryfikuj VAT, strony i daty przed wystawieniem faktury w uprawnionym systemie.</p>
    <button className="lx-btn primary" disabled={busy||!totalsDraft}><FilePlus2 size={16}/> {busy?"Zapisywanie…":editingDraft?"Zapisz zmiany i pokaż PDF":"Zapisz projekt i pokaż PDF"}</button>
   </form></div>
  </section></div>}
  {showForm&&<div className="lx-backdrop" onClick={e=>{if(e.target===e.currentTarget)setShowForm(false)}}><section className="lx-modal">
   <div className="lx-cardhead"><h2>{editingManual?"Edytuj rozliczenie "+editingManual.invoice_number:"Wpisz rozliczenie"}</h2><button className="lx-btn" type="button" onClick={()=>setShowForm(false)}>Zamknij</button></div>
   <div className="lx-modalbody">{error&&<p className="lx-error" role="alert">{error}</p>}<form key={editingManual?.id||"new-manual"} className="lx-form" onSubmit={create}>
    <label className="lx-label">Numer wystawionej faktury<input name="invoice_number" required maxLength={80} defaultValue={editingManual?.invoice_number||""}/></label>
    <label className="lx-label">Wybierz kontrahenta z zakładki „Klienci”
      <select value={manualBuyer.client_id||''} onChange={e=>applyClientToManual(e.target.value)}>
        <option value="">Wpisz ręcznie / bez powiązania z kartoteką</option>
        {clientRecords.map(c=><option key={c.id} value={c.id}>{c.display_name}{c.tax_id?' · '+c.tax_id:''}</option>)}
      </select>
    </label>
    <p className="lx-muted">Zapisany klient uzupełni dostępne dane, ale możesz poprawić je tylko dla tego rozliczenia.</p>
    <label className="lx-label">Kontrahent
      <input name="customer_name" required minLength={2} maxLength={200} value={manualBuyer.buyer_name}
        onChange={e=>setManualBuyer(old=>({...old,buyer_name:e.target.value}))}/>
    </label>
    <label className="lx-label">Typ kontrahenta
      <select value={manualBuyer.buyer_kind||'person'} onChange={e=>changeManualKind(e.target.value)}>
        <option value="person">Osoba fizyczna</option>
        <option value="company">Spółka / osoba prawna</option>
      </select>
    </label>
    <label className="lx-label">Ulica i numer nabywcy
      <input maxLength={250} value={manualBuyer.buyer_street||''}
        onChange={e=>setManualBuyer(old=>({...old,buyer_street:e.target.value}))} placeholder="ul. Przykładowa 12/3"/>
    </label>
    <div className="invoice-form-grid">
      <label className="lx-label">Kod pocztowy
        <input pattern="[0-9]{2}-[0-9]{3}" maxLength={6} value={manualBuyer.buyer_postal_code||''}
          onChange={e=>setManualBuyer(old=>({...old,buyer_postal_code:e.target.value}))} placeholder="00-000"/>
      </label>
      <label className="lx-label">Miejscowość
        <input maxLength={120} value={manualBuyer.buyer_city||''}
          onChange={e=>setManualBuyer(old=>({...old,buyer_city:e.target.value}))} placeholder="Wrocław"/>
      </label>
    </div>
    <div className="invoice-form-grid">
      <label className="lx-label">NIP nabywcy (opcjonalnie)
        <input value={manualBuyer.buyer_nip} maxLength={15} onChange={e=>setManualBuyer(old=>({...old,buyer_nip:e.target.value}))}/>
      </label>
      <label className="lx-label">KRS nabywcy (spółka / osoba prawna)
        <input inputMode="numeric" value={manualBuyer.buyer_krs} maxLength={13} placeholder="10 cyfr"
          disabled={manualBuyer.buyer_kind!=='company'}
          onChange={e=>setManualBuyer(old=>({...old,buyer_krs:e.target.value}))}/>
      </label>
      <label className="lx-label">REGON nabywcy (spółka / osoba prawna)
        <input inputMode="numeric" value={manualBuyer.buyer_regon} maxLength={18} placeholder="9 lub 14 cyfr"
          disabled={manualBuyer.buyer_kind!=='company'}
          onChange={e=>setManualBuyer(old=>({...old,buyer_regon:e.target.value}))}/>
      </label>
    </div>
    <label className="lx-label">Data wystawienia<input name="issue_date" type="date" defaultValue={editingManual?.issue_date||localToday()} required/></label>
    <label className="lx-label">Termin zapłaty<input name="due_on" type="date" defaultValue={editingManual?.due_on||""}/></label>
    <div className="invoice-form-grid">
      <label className="lx-label">Kwota netto
       <input name="net_amount" type="text" inputMode="decimal" placeholder="Np. 1000,00"
         required value={manualData.net}
         onChange={e=>setManualData(old=>({...old,net:e.target.value}))}/>
      </label>
      <label className="lx-label">Stawka VAT
       <select name="vat_rate" value={manualData.vat}
         onChange={e=>setManualData(old=>({...old,vat:e.target.value}))}>
         {VAT_RATES.map(rate=><option key={rate} value={rate}>{rate==='zw'?'Zwolnione z VAT':rate+'%'}</option>)}
       </select>
      </label>
    </div>
    <div className="invoice-form-grid">
      <label className="lx-label">Waluta
        <select name="currency" value={manualData.currency}
          onChange={e=>setManualData(old=>({...old,currency:e.target.value}))}>
          <option>PLN</option><option>EUR</option><option>USD</option>
        </select>
      </label>
      <label className="lx-label">Dotychczas wpłacono (kwota brutto)
        <input name="amount_paid" type="number" min="0" step="0.01" defaultValue={editingManual?.amount_paid??"0"}/>
      </label>
    </div>
    <div className="invoice-preview-total" aria-live="polite">
      <span>Automatyczne przeliczenie rozliczenia</span>
      {manualTotals?<>
        <small>Netto: {money(manualTotals.netCents/100,manualData.currency)}</small>
        <small>VAT {manualData.vat==='zw'?'(zw.)':'('+manualData.vat+'%)'}: {money(manualTotals.vatCents/100,manualData.currency)}</small>
        <span>Kwota brutto</span>
        <strong>{money(manualTotals.grossCents/100,manualData.currency)}</strong>
      </>:<strong className="invoice-preview-placeholder">Wpisz poprawną kwotę netto</strong>}
    </div>
    {editingManual&&editingManual.net_amount==null&&
      <p className="lx-muted">Ten historyczny wpis ma tylko kwotę brutto {money(editingManual.gross_amount,editingManual.currency)}.
        Wpisz właściwą kwotę netto i wybierz rzeczywistą stawkę VAT — nie zakładamy jej automatycznie.</p>}
    {['0','zw'].includes(manualData.vat)&&
      <p className="lx-muted">Zweryfikuj podstawę prawną zastosowania stawki 0% albo zwolnienia z VAT przed zapisaniem rozliczenia.</p>}
    <label className="lx-label">Uwagi<input name="notes" maxLength={1500} defaultValue={editingManual?.notes||""}/></label>
    <p className="lx-muted">{editingManual?"Poprawiasz wyłącznie dane rozliczenia w LEXGO. Nie zmieniasz faktury wystawionej poza aplikacją ani danych w KSeF. Zmiany zostaną zapisane w historii.":"Rozliczenie jest wpisem ewidencyjnym. Nie wystawia faktury VAT ani nie wysyła jej do KSeF."}</p>
    <button className="lx-btn primary" disabled={busy||!manualTotals}><Wallet size={16}/> {editingManual?"Zapisz zmiany rozliczenia":"Zapisz rozliczenie"}</button>
   </form></div>
  </section></div>}
  {historyRow&&<div className="lx-backdrop" onClick={e=>{if(e.target===e.currentTarget)setHistoryRow(null)}}>
   <section className="lx-modal invoice-history-modal" role="dialog" aria-modal="true" aria-label="Historia zmian rozliczenia">
    <div className="lx-cardhead"><h2>Historia zmian: {historyRow.invoice_number}</h2>
      <button className="lx-btn" type="button" onClick={()=>setHistoryRow(null)}><X size={15}/> Zamknij</button></div>
    <div className="lx-modalbody">
     {historyLoading?<p>Wczytuję historię zmian…</p>:!historyEntries.length?<p className="lx-muted">Ten wpis nie ma jeszcze zarejestrowanych zmian. Historia obejmuje edycje wykonane od wdrożenia tej funkcji.</p>:
     <div className="invoice-change-list">{historyEntries.map(change=><div className="invoice-change-item" key={change.id}>
       <b>{new Date(change.changed_at).toLocaleString('pl-PL')}</b>
       <small>Zmienił użytkownik: {change.changed_by||'Operacja systemowa'}</small>
       <p>Zmodyfikowane pola: {historyDiff(change).join(', ')||'Odświeżono zapis'}</p>
       <small>Brutto przed: {money(change.previous_data?.gross_amount,change.previous_data?.currency)} · po: {money(change.current_data?.gross_amount,change.current_data?.currency)}</small>
      </div>)}</div>}
    </div>
   </section>
  </div>}
  {printRow&&<div className="lx-backdrop invoice-print-overlay" onClick={e=>{if(e.target===e.currentTarget)setPrintRow(null)}}>
   <section className="invoice-preview-modal" role="dialog" aria-modal="true" aria-label="Podgląd projektu faktury">
    <header className="invoice-preview-toolbar">
     <div><b>Podgląd projektu: {printRow.invoice_number}</b><small>W oknie drukowania wybierz „Zapisz jako PDF”. Dokument nie został wystawiony.</small></div>
     <div><button className="lx-btn primary" type="button" onClick={()=>window.print()}><Printer size={16}/> Drukuj / Zapisz PDF</button>
       <button className="lx-btn" type="button" onClick={()=>setPrintRow(null)}><X size={16}/> Zamknij</button></div>
    </header>
    <div className="invoice-preview-scroll"><DraftPaper row={printRow}/></div>
   </section>
  </div>}
 </div>;
}
