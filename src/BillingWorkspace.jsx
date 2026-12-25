import React,{useEffect,useMemo,useState} from 'react';
import {Receipt,Plus,RefreshCcw,Wallet,CheckCircle2,Clock3} from 'lucide-react';
import './team.css';

const format=(v,curr='PLN')=>new Intl.NumberFormat('pl-PL',{style:'currency',currency:curr}).format(Number(v||0));
export default function BillingWorkspace({db,orgId,admin,userId}){
 const [rows,setRows]=useState([]),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false);
 const [showForm,setShowForm]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [paidEdits,setPaidEdits]=useState({});
 async function refresh(){
  if(!admin||!orgId){setRows([]);return;}
  setLoading(true);
  try{
   const {data,error:e}=await db.from('billing_invoices')
    .select('id,invoice_number,customer_name,issue_date,due_on,currency,gross_amount,amount_paid,notes')
    .eq('organization_id',orgId).order('issue_date',{ascending:false}).limit(150);
   if(e)throw e;setRows(data||[]);
  }catch(e){setError('Odczyt rejestru finansowego: '+e.message)}
  finally{setLoading(false);}
 }
 useEffect(()=>{setError('');setMessage('');refresh();},[orgId,admin]);
 const totals=useMemo(()=>rows.filter(r=>r.currency==='PLN').reduce((a,r)=>{
  a.total+=Number(r.gross_amount||0);a.paid+=Number(r.amount_paid||0);return a;
 },{total:0,paid:0}),[rows]);
 const currencies=[...new Set(rows.map(r=>r.currency))];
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
    notes:String(fd.get('notes')||'').trim(),created_by:userId
   });
   if(e)throw e;
   setShowForm(false);setMessage('Dodano pozycję do prywatnego rejestru rozliczeń.');await refresh();
  }catch(e){setError(e.message)}
  finally{setBusy(false);}
 }
 async function savePaid(row){
  setBusy(true);setError('');setMessage('');
  try{
   const value=Number(paidEdits[row.id]);
   if(!Number.isFinite(value)||value<0||value>Number(row.gross_amount))throw Error('Wpłata musi mieścić się między 0 a kwotą brutto.');
   const {error:e}=await db.from('billing_invoices').update({amount_paid:value,updated_at:new Date().toISOString()}).eq('id',row.id).eq('organization_id',orgId);
   if(e)throw e;
   setMessage('Zaktualizowano odnotowaną wpłatę.');setPaidEdits(old=>({...old,[row.id]:undefined}));await refresh();
  }catch(e){setError(e.message)}
  finally{setBusy(false);}
 }
 if(!admin)return <section className="lx-card lx-feature"><h2>Brak dostępu do rozliczeń</h2><p>Moduł jest dostępny wyłącznie dla szefa / administratora kancelarii.</p></section>;
 return <div className="billing-workspace">
  <div className="team-intro"><div><h2><Receipt size={22}/> Faktury i rozliczenia</h2>
   <p>Prywatna ewidencja ręczna, widoczna wyłącznie dla administratorów kancelarii. Nie wystawia dokumentów księgowych i nie jest zintegrowana z KSeF.</p></div>
   <div className="team-actions">
    <button className="lx-btn" onClick={refresh} disabled={loading||busy}><RefreshCcw size={15}/> Odśwież</button>
    <button className="lx-btn primary" onClick={()=>setShowForm(true)}><Plus size={15}/> Dodaj pozycję</button>
   </div>
  </div>
  {error&&<div className="lx-error" role="alert">{error}</div>}
  {message&&<div className="lx-success" role="status">{message}</div>}
  <div className="team-summary">
   <div><small>Faktury w rejestrze</small><strong>{rows.length}</strong></div>
   <div><small>Łączna kwota (PLN)</small><strong>{format(totals.total)}</strong></div>
   <div><small>Pozostało do zapłaty (PLN)</small><strong>{format(totals.total-totals.paid)}</strong></div>
  </div>
  {currencies.some(c=>c!=='PLN')&&<p className="lx-muted">Zestawienie kwot obejmuje tylko PLN; inne waluty pokazujemy osobno, bez nieudokumentowanego przeliczania kursów.</p>}
  <section className="lx-card">
   <div className="lx-cardhead"><h2>Ewidencja faktur i wpłat</h2><span className="lx-badge">Dostęp administratora</span></div>
   <div className="lx-table"><table><thead><tr><th>Numer</th><th>Kontrahent</th><th>Wystawienie / termin</th><th>Brutto</th><th>Wpłacono</th><th>Status</th><th>Rozlicz</th></tr></thead>
    <tbody>{rows.map(r=>{
     const done=Number(r.amount_paid)>=Number(r.gross_amount);
     const pending=Number(r.gross_amount)-Number(r.amount_paid);
     const dirty=paidEdits[r.id]!==undefined;
     return <tr key={r.id}>
      <td><b>{r.invoice_number}</b></td><td>{r.customer_name}</td>
      <td>{r.issue_date}<small className="team-billing-sub">Do {r.due_on||'—'}</small></td>
      <td>{format(r.gross_amount,r.currency)}</td><td>{format(r.amount_paid,r.currency)}</td>
      <td><span className={'lx-badge '+(done?'green':'')}>{done?'Opłacono':pending>0&&Number(r.amount_paid)>0?'Częściowa wpłata':'Nieopłacono'}</span></td>
      <td><div className="team-payment-editor"><input type="number" step="0.01" min="0" max={r.gross_amount}
        aria-label={'Wpłacono do faktury '+r.invoice_number}
        value={dirty?paidEdits[r.id]:r.amount_paid}
        onChange={e=>setPaidEdits(old=>({...old,[r.id]:e.target.value}))}/>
        <button className="lx-btn small" disabled={!dirty||busy} onClick={()=>savePaid(r)}>Zapisz</button></div>
      </td>
     </tr>})}</tbody>
   </table></div>
   {!rows.length&&<p className="lx-empty">Brak pozycji. Dodaj fakturę do ewidencji, aby zobaczyć rozliczenia.</p>}
  </section>
  {showForm&&<div className="lx-backdrop" onClick={e=>{if(e.target===e.currentTarget)setShowForm(false)}}><section className="lx-modal">
   <div className="lx-cardhead"><h2>Nowa pozycja w rejestrze</h2><button className="lx-btn" type="button" onClick={()=>setShowForm(false)}>Zamknij</button></div>
   <div className="lx-modalbody"><form className="lx-form" onSubmit={create}>
    <label className="lx-label">Numer faktury<input name="invoice_number" required maxLength={80}/></label>
    <label className="lx-label">Kontrahent<input name="customer_name" required minLength={2} maxLength={200}/></label>
    <label className="lx-label">Data wystawienia<input name="issue_date" type="date" defaultValue={new Date().toISOString().slice(0,10)} required/></label>
    <label className="lx-label">Termin zapłaty<input name="due_on" type="date"/></label>
    <label className="lx-label">Waluta<select name="currency"><option>PLN</option><option>EUR</option><option>USD</option></select></label>
    <label className="lx-label">Kwota brutto<input name="gross_amount" type="number" min="0.01" step="0.01" required/></label>
    <label className="lx-label">Dotychczas wpłacono<input name="amount_paid" type="number" min="0" step="0.01" defaultValue="0"/></label>
    <label className="lx-label">Uwagi<input name="notes" maxLength={1500}/></label>
    <p className="lx-muted">Ten formularz zapisuje wyłącznie dane o fakturze już istniejącej poza LEXGO. Nie wystawia faktury VAT.</p>
    <button className="lx-btn primary" disabled={busy}><Wallet size={16}/> Zapisz w rejestrze</button>
   </form></div>
  </section></div>}
 </div>;
}
