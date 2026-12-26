import React, { useEffect, useState } from 'react';
import { Save, X, Pencil } from 'lucide-react';
import { CASE_TYPES } from './CaseFilesWorkspace.jsx';
import './caseEdit.css';

export default function CaseEditModal({ db, orgId, item, clients, crmReady, onClose, onSaved, onError }) {
 const [form,setForm]=useState({
   title:item.title||'',case_number:item.case_number||'',court_name:item.court_name||'',
   case_type:item.case_type||'civil',client_name:item.client_name||'',client_id:item.client_id||''
 });
 const [busy,setBusy]=useState(false);
 const set=(field,value)=>setForm(previous=>({...previous,[field]:value}));
 async function save(e) {
  e.preventDefault();
  if(busy)return;
  const title=form.title.trim(),clientName=form.client_name.trim(),number=form.case_number.trim(),court=form.court_name.trim();
  if(title.length<2||title.length>200||clientName.length>200||number.length>200||court.length>240) {
   onError('Sprawdź długość wprowadzonych danych sprawy.');return;
  }
  setBusy(true);
  try {
   const payload={title,client_name:clientName,case_number:number,court_name:court,case_type:form.case_type};
   if(crmReady)payload.client_id=form.client_id||null;
   const response=await db.from('cases').update(payload).eq('id',item.id).eq('organization_id',orgId).select('id').single();
   if(response.error)throw response.error;
   if(!response.data)throw Error('Nie udało się potwierdzić zapisu zmian.');
   await onSaved();
   onClose();
  } catch(error){onError(error.message||'Nie można zapisać zmian w sprawie.');}
  finally{setBusy(false);}
 }
 return <div className="lx-backdrop ce-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)onClose();}}>
  <section className="lx-modal ce-modal" role="dialog" aria-modal="true" aria-labelledby="ce-title">
   <div className="lx-cardhead ce-head">
    <div><span className="lx-overline">REJESTR SPRAW</span><h2 id="ce-title"><Pencil size={18}/> Edytuj sprawę</h2><p>{item.case_number||item.title}</p></div>
    <button className="lx-btn" type="button" onClick={onClose} disabled={busy}><X size={15}/> Zamknij</button>
   </div>
   <div className="lx-modalbody ce-body">
    <form className="ce-form" onSubmit={save}>
      <label className="lx-label ce-span">Przedmiot sprawy
       <input required minLength={2} maxLength={200} value={form.title} onChange={e=>set('title',e.target.value)}/>
      </label>
      <label className="lx-label">Sygnatura
       <input maxLength={200} value={form.case_number} placeholder="np. I C 123/26" onChange={e=>set('case_number',e.target.value)}/>
      </label>
      <label className="lx-label">Sąd
       <input maxLength={240} value={form.court_name} placeholder="np. Sąd Rejonowy we Wrocławiu" onChange={e=>set('court_name',e.target.value)}/>
      </label>
      <label className="lx-label ce-span">Rodzaj sprawy
       <select value={form.case_type} onChange={e=>set('case_type',e.target.value)}>
        {Object.entries(CASE_TYPES).map(([key,v])=><option key={key} value={key}>{v.label}</option>)}
       </select>
      </label>
      {crmReady&&clients.length>0&&<label className="lx-label ce-span">Wybierz klienta z kartoteki (opcjonalnie)
       <select value={form.client_id} onChange={e=>{
        const id=e.target.value,selected=clients.find(c=>c.id===id);
        setForm(previous=>({...previous,client_id:id,client_name:selected?selected.display_name:previous.client_name}));
       }}>
        <option value="">Bez powiązania z kartoteką</option>
        {clients.map(c=><option key={c.id} value={c.id}>{c.display_name}</option>)}
       </select>
      </label>}
      <label className="lx-label ce-span">Nazwa klienta na okładce
       <input maxLength={200} value={form.client_name} placeholder="Imię i nazwisko lub nazwa firmy" onChange={e=>set('client_name',e.target.value)}/>
      </label>
      <div className="ce-hint ce-span">Zmiany będą widoczne w rejestrze spraw i na okładce akt. Dokumenty, zadania oraz historia sprawy pozostaną powiązane z tą samą sprawą.</div>
      <div className="ce-actions ce-span">
       <button className="lx-btn" type="button" disabled={busy} onClick={onClose}>Anuluj</button>
       <button className="lx-btn primary" type="submit" disabled={busy}><Save size={16}/> {busy?'Zapisywanie…':'Zapisz zmiany'}</button>
      </div>
    </form>
   </div>
  </section>
 </div>;
}
