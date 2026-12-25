import React,{useEffect,useMemo,useState} from 'react';
import {Receipt,Plus,RefreshCcw,Wallet,Printer,FilePlus2,Settings2,X,Save,Trash2} from 'lucide-react';
import {amountPLN,draftTotals,prepareDraft,validateNip,VAT_RATES} from './invoiceDraft.mjs';
import './team.css';

const money=(v,curr='PLN')=>new Intl.NumberFormat('pl-PL',{style:'currency',currency:curr}).format(Number(v||0));
const localToday=()=>new Date().toLocaleDateString('sv-SE');
const defaultSeller={legal_name:'',address:'',nip:'',bank_account:''};
const initialDraft=()=>({
 buyer_name:'',buyer_address:'',buyer_nip:'',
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
    <div><small>SPRZEDAWCA</small><b>{seller.legal_name}</b><p>{seller.address}</p><p>NIP: {seller.nip}</p></div>
    <div><small>NABYWCA</small><b>{data.buyer_name}</b><p>{data.buyer_address}</p><p>{data.buyer_nip?'NIP: '+data.buyer_nip:'Osoba fizyczna / brak NIP'}</p></div>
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
 const [showForm,setShowForm]=useState(false),[showDraft,setShowDraft]=useState(false),[showSeller,setShowSeller]=useState(false);
 const [seller,setSeller]=useState(defaultSeller),[sellerSaved,setSellerSaved]=useState(false);
 const [draft,setDraft]=useState(initialDraft);
 const [nextItemId,setNextItemId]=useState(2);
 const [printRow,setPrintRow]=useState(null),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [paidEdits,setPaidEdits]=useState({});
 async function refresh(){
  if(!admin||!orgId){setRows([]);setSellerSaved(false);return;}
  setLoading(true);
  try{
   const [list,s]=await Promise.all([
    db.from('billing_invoices')
      .select('id,invoice_number,customer_name,issue_date,due_on,currency,gross_amount,amount_paid,notes,source_type,draft_content')
      .eq('organization_id',orgId).order('issue_date',{ascending:false}).limit(150),
    db.from('billing_seller_profiles')
      .select('legal_name,address,nip,bank_account').eq('organization_id',orgId).maybeSingle()
   ]);
   if(list.error)throw list.error;
   if(s.error)throw s.error;
   setRows(list.data||[]);setSeller(s.data||defaultSeller);setSellerSaved(Boolean(s.data));
  }catch(e){setError('Odczyt rejestru finansowego: '+e.message)}
  finally{setLoading(false);}
 }
 useEffect(()=>{setError('');setMessage('');setShowDraft(false);setShowSeller(false);setPrintRow(null);refresh();},[orgId,admin]);
 const actuals=useMemo(()=>rows.filter(r=>r.source_type!=='draft'),[rows]);
 const drafts=useMemo(()=>rows.filter(r=>r.source_type==='draft'),[rows]);
 const totals=useMemo(()=>actuals.filter(r=>r.currency==='PLN').reduce((a,r)=>{
  a.total+=Number(r.gross_amount||0);a.paid+=Number(r.amount_paid||0);return a;
 },{total:0,paid:0}),[actuals]);
 const currencies=[...new Set(actuals.map(r=>r.currency))];
 const totalsDraft=useMemo(()=>{try{return draftTotals(draft.items);}catch{return null;}},[draft.items]);
 const changeDraft=(key,value)=>setDraft(old=>({...old,[key]:value}));
 const changeItem=(id,key,value)=>setDraft(old=>({...old,items:old.items.map(i=>i.id===id?{...i,[key]:value}:i)}));
 function addLine(){
  if(draft.items.length>=30)return;
  setDraft(old=>({...old,items:[...old.items,{id:nextItemId,description:'Usługa prawna',quantity:'1',unit_net:'0.00',vat:'23',vat_basis:''}]}));
  setNextItemId(v=>v+1);
 }
 async function saveSeller(e){
  e.preventDefault();if(!admin)return;
  setBusy(true);setError('');setMessage('');
  try{
   const normalized={...seller,legal_name:seller.legal_name.trim(),address:seller.address.trim(),nip:validateNip(seller.nip),bank_account:seller.bank_account.trim()};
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
   const {data,error:e}=await db.rpc('create_billing_invoice_draft',{p_organization_id:orgId,p_payload:payload});
   if(e)throw e;
   const newId=Array.isArray(data)?data[0]?.draft_id:null;
   if(!newId)throw Error('Nie udało się potwierdzić zapisu projektu w bazie.');
   const {data:record,error:readError}=await db.from('billing_invoices').select(
    'id,invoice_number,customer_name,issue_date,due_on,currency,gross_amount,amount_paid,notes,source_type,draft_content'
   ).eq('organization_id',orgId).eq('id',newId).single();
   if(readError)throw readError;
   setShowDraft(false);setDraft(initialDraft());setNextItemId(2);
   setPrintRow(record);
   setMessage('Utworzono projekt '+record.invoice_number+'. Nie został wystawiony ani wysłany do KSeF.');
   await refresh();
  }catch(e){setError('Nie zapisano projektu: '+e.message)}
  finally{setBusy(false);}
 }
 async function create(e){
  e.preventDefault();if(!admin)return;
  setBusy(true);setError('');setMessage('');
  const fd=new FormData(e.currentTarget);
  try{
   const gross=Number(fd.get('gross_amount'));
   const paid=Number(fd.get('amount_paid')||0);
   if(!Number.isFinite(gross)||gross<=0||!Number.isFinite(paid)||paid<0||paid>gross)throw Error('Sprawdź kwotę brutto oraz wysokość wpłaty.');
   const {error:e}=await db.from('billing_invoices').insert({
    organization_id:orgId,invoice_number:String(fd.get('invoice_number')||'').trim(),
    customer_name:String(fd.get('customer_name')||'').trim(),
    issue_date:fd.get('issue_date'),due_on:fd.get('due_on')||null,
    currency:fd.get('currency'),gross_amount:gross,amount_paid:paid,
    notes:String(fd.get('notes')||'').trim(),created_by:userId,source_type:'manual'
   });
   if(e)throw e;
   setShowForm(false);setMessage('Dodano istniejącą fakturę do prywatnego rejestru rozliczeń.');await refresh();
  }catch(e){setError(e.message)}
  finally{setBusy(false);}
 }
 async function savePaid(row){
  setBusy(true);setError('');setMessage('');
  try{
   if(row.source_type==='draft')throw Error('Projekt nie jest należnością — nie rozliczaj go jako wystawionej faktury.');
   const value=Number(paidEdits[row.id]);
   if(!Number.isFinite(value)||value<0||value>Number(row.gross_amount))throw Error('Wpłata musi mieścić się między 0 a kwotą brutto.');
   const {error:e}=await db.from('billing_invoices').update({amount_paid:value,updated_at:new Date().toISOString()}).eq('id',row.id).eq('organization_id',orgId).eq('source_type','manual');
   if(e)throw e;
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
    <button className="lx-btn" onClick={()=>setShowForm(true)}><Plus size={15}/> Wpisz istniejącą</button>
    <button className="lx-btn primary" onClick={()=>{if(!sellerSaved){setError('Przed utworzeniem projektu uzupełnij i zapisz dane sprzedawcy.');setShowSeller(true);}else{setError('');setShowDraft(true);}}}><FilePlus2 size={15}/> Nowy projekt faktury</button>
   </div>
  </div>
  {error&&<div className="lx-error" role="alert">{error}</div>}
  {message&&<div className="lx-success" role="status">{message}</div>}
  <div className="lx-alert invoice-caution">Projekty służą do przygotowania danych i podglądu PDF. <b>Nie są fakturami wystawionymi i nie trafiają do KSeF.</b> Do wystawiania faktur ustrukturyzowanych potrzebna jest integracja z KSeF.</div>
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
      <td><b>{r.invoice_number}</b></td><td>{r.customer_name}</td>
      <td>{r.issue_date}<small className="team-billing-sub">Do {r.due_on||'—'}</small></td>
      <td>{money(r.gross_amount,r.currency)}</td>
      <td>{isDraft?'—':money(r.amount_paid,r.currency)}</td>
      <td><span className={'lx-badge '+(done?'green':'')}>{isDraft?'Projekt · nie wystawiono':done?'Opłacono':pending>0&&Number(r.amount_paid)>0?'Częściowa wpłata':'Nieopłacono'}</span></td>
      <td>{isDraft?<button type="button" className="lx-btn small" onClick={()=>setPrintRow(r)}><Printer size={15}/> Podgląd / PDF</button>:
        <div className="team-payment-editor"><input type="number" step="0.01" min="0" max={r.gross_amount}
        aria-label={'Wpłacono do faktury '+r.invoice_number} value={dirty?paidEdits[r.id]:r.amount_paid}
        onChange={e=>setPaidEdits(old=>({...old,[r.id]:e.target.value}))}/>
        <button className="lx-btn small" disabled={!dirty||busy} onClick={()=>savePaid(r)}>Zapisz</button></div>}
      </td>
     </tr>})}</tbody>
   </table></div>
   {!rows.length&&<p className="lx-empty">Brak dokumentów. Utwórz pierwszy projekt lub zarejestruj istniejącą fakturę.</p>}
  </section>
  {showSeller&&<div className="lx-backdrop" onClick={e=>{if(e.target===e.currentTarget)setShowSeller(false)}}><section className="lx-modal">
   <div className="lx-cardhead"><h2>Dane sprzedawcy (kancelarii)</h2><button className="lx-btn" type="button" onClick={()=>setShowSeller(false)}>Zamknij</button></div>
   <div className="lx-modalbody"><form className="lx-form" onSubmit={saveSeller}>
    <label className="lx-label">Pełna nazwa prawna<input value={seller.legal_name} minLength={2} maxLength={200} required onChange={e=>setSeller(o=>({...o,legal_name:e.target.value}))}/></label>
    <label className="lx-label">Adres siedziby / działalności<textarea required rows={3} minLength={5} maxLength={500} value={seller.address} onChange={e=>setSeller(o=>({...o,address:e.target.value}))}/></label>
    <label className="lx-label">NIP (10 cyfr)<input value={seller.nip} required maxLength={15} onChange={e=>setSeller(o=>({...o,nip:e.target.value}))}/></label>
    <label className="lx-label">Numer rachunku (opcjonalny)<input value={seller.bank_account} maxLength={80} onChange={e=>setSeller(o=>({...o,bank_account:e.target.value}))}/></label>
    <p className="lx-muted">Dane zostaną zapisane tylko w kancelarii i będą kopiowane do kolejnych projektów.</p>
    <button className="lx-btn primary" disabled={busy}><Save size={16}/> Zapisz dane sprzedawcy</button>
   </form></div>
  </section></div>}
  {showDraft&&<div className="lx-backdrop" onClick={e=>{if(e.target===e.currentTarget)setShowDraft(false)}}><section className="lx-modal invoice-editor-modal">
   <div className="lx-cardhead"><h2>Nowy projekt faktury</h2><button className="lx-btn" type="button" onClick={()=>setShowDraft(false)}><X size={15}/> Zamknij</button></div>
   <div className="lx-modalbody"><form className="lx-form" onSubmit={createDraft}>
    <p className="lx-muted">Sprzedawca: <b>{seller.legal_name}</b> · NIP {seller.nip}. Numer PROJ/ROK/NNNNN zostanie nadany automatycznie.</p>
    <div className="invoice-form-grid">
      <label className="lx-label">Nabywca — nazwa / imię i nazwisko<input value={draft.buyer_name} required maxLength={200} onChange={e=>changeDraft('buyer_name',e.target.value)}/></label>
      <label className="lx-label">NIP nabywcy (opcjonalnie)<input value={draft.buyer_nip} maxLength={15} onChange={e=>changeDraft('buyer_nip',e.target.value)}/></label>
    </div>
    <label className="lx-label">Adres nabywcy<textarea required rows={2} maxLength={500} minLength={5} value={draft.buyer_address} onChange={e=>changeDraft('buyer_address',e.target.value)}/></label>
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
    <button className="lx-btn primary" disabled={busy||!totalsDraft}><FilePlus2 size={16}/> {busy?'Zapisywanie…':'Zapisz projekt i pokaż PDF'}</button>
   </form></div>
  </section></div>}
  {showForm&&<div className="lx-backdrop" onClick={e=>{if(e.target===e.currentTarget)setShowForm(false)}}><section className="lx-modal">
   <div className="lx-cardhead"><h2>Dodaj istniejącą fakturę do rejestru</h2><button className="lx-btn" type="button" onClick={()=>setShowForm(false)}>Zamknij</button></div>
   <div className="lx-modalbody"><form className="lx-form" onSubmit={create}>
    <label className="lx-label">Numer wystawionej faktury<input name="invoice_number" required maxLength={80}/></label>
    <label className="lx-label">Kontrahent<input name="customer_name" required minLength={2} maxLength={200}/></label>
    <label className="lx-label">Data wystawienia<input name="issue_date" type="date" defaultValue={localToday()} required/></label>
    <label className="lx-label">Termin zapłaty<input name="due_on" type="date"/></label>
    <label className="lx-label">Waluta<select name="currency"><option>PLN</option><option>EUR</option><option>USD</option></select></label>
    <label className="lx-label">Kwota brutto<input name="gross_amount" type="number" min="0.01" step="0.01" required/></label>
    <label className="lx-label">Dotychczas wpłacono<input name="amount_paid" type="number" min="0" step="0.01" defaultValue="0"/></label>
    <label className="lx-label">Uwagi<input name="notes" maxLength={1500}/></label>
    <p className="lx-muted">Ewidencjonujemy fakturę już wystawioną poza LEXGO. Sam wpis nie wystawia faktury.</p>
    <button className="lx-btn primary" disabled={busy}><Wallet size={16}/> Zapisz w rejestrze</button>
   </form></div>
  </section></div>}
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
