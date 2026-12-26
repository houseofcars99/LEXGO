import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, CalendarDays, Bell, Plus, Pencil, Trash2, FileText } from 'lucide-react';
import './calendar.css';
import {DEFAULT_COLORS,fetchCalendarColors,statusColor} from './CalendarColorSettings.jsx';

const pad = n => String(n).padStart(2,'0');
const iso = d => [d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-');
const dateOnly = value => new Date(value+'T12:00:00');
const today = () => iso(new Date());
const daysUntil = date => Math.round((dateOnly(date)-dateOnly(today()))/86400000);
const reminderOffsets = [14,7,3,1,0];
export default function CalendarWorkspace({db,orgId,cases,onError,userId,admin=false,onNewDeadline,onOpenDocument,onConfirmDeadline}) {
 const [month,setMonth]=useState(()=>new Date(new Date().getFullYear(),new Date().getMonth(),1));
 const [items,setItems]=useState([]);
 const [colors,setColors]=useState(DEFAULT_COLORS);
 useEffect(()=>{let active=true;if(!orgId||!userId)return;
  fetchCalendarColors(db,orgId,userId).then(c=>{if(active)setColors(c)}).catch(e=>{if(active)onError?.(e.message)});
  return()=>{active=false};
 },[db,orgId,userId]);
 const [loading,setLoading]=useState(false);
 const [filter,setFilter]=useState('all');
 const [selected,setSelected]=useState(today());
 const [showAlerts,setShowAlerts]=useState(false);
 const [form,setForm]=useState(null);
 const [editing,setEditing]=useState(null);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const [reloadCounter,setReloadCounter]=useState(0);
 function newEvent(){setEditing(null);setForm({title:'',due_on:selected,event_type:'personal',case_id:'',notes:''});setMessage('');}
 function editEvent(event){
   setEditing(event);
   setForm({title:event.title,due_on:event.due_on,event_type:event.kind,
    case_id:event.case_id||'',notes:event.notes||''});
   setMessage('');
 }
 async function saveEvent(event){
   event.preventDefault();
   if(!form||busy)return;
   setBusy(true);setMessage('');
   try{
    const title=form.title.trim(),notes=form.notes.trim();
    if(title.length<3||title.length>180||notes.length>1500)throw Error('Niepoprawna nazwa wydarzenia lub uwagi.');
    const payload={title,due_on:form.due_on,event_type:form.event_type,case_id:form.case_id||null,notes};
    const response=editing
      ?await db.from('calendar_events').update(payload).eq('id',editing.id).eq('organization_id',orgId)
      :await db.from('calendar_events').insert({...payload,organization_id:orgId,created_by:userId});
    if(response.error)throw response.error;
    setSelected(form.due_on);setMonth(new Date(form.due_on+'T12:00:00'));
    setEditing(null);setForm(null);setReloadCounter(k=>k+1);
    setMessage('Zapisano wydarzenie.');
   }catch(e){onError?.(e.message||'Nie udało się zapisać wydarzenia.');}
   finally{setBusy(false);}
 }
 async function deleteEvent(item){
  if(!window.confirm('Usunąć to wydarzenie?'))return;
  setBusy(true);setMessage('');
  try{
    const response=await db.from('calendar_events').delete().eq('id',item.id).eq('organization_id',orgId);
    if(response.error)throw response.error;
    setReloadCounter(k=>k+1);setMessage('Usunięto wydarzenie.');
  }catch(e){onError?.(e.message||'Nie udało się usunąć wydarzenia.');}
  finally{setBusy(false);}
 }
 useEffect(()=>{
   let active=true;
   setItems([]);
   if(!orgId)return;
   setLoading(true);
   Promise.all([
    db.from('tasks').select('id,title,due_on,status,case_id,assignee_id').eq('organization_id',orgId).not('due_on','is',null),
    db.from('deadlines').select('id,title,due_on,review_status,case_id').eq('organization_id',orgId),
    db.from('calendar_events').select('id,title,due_on,received_on,review_status,case_id,created_by,event_type,source_document_id,notes')
       .eq('organization_id',orgId)
   ]).then(([t,d,e])=>{
    if(t.error)throw t.error;
    if(d.error)throw d.error;
    if(e.error)throw e.error;
    if(active)setItems([
      ...(t.data||[]).map(x=>({...x,kind:'task'})),
      ...(d.data||[]).map(x=>({...x,kind:'deadline'})),
      ...(e.data||[]).map(x=>({...x,kind:x.event_type}))
    ]);
   }).catch(e=>{if(active)onError(e.message)}).finally(()=>{if(active)setLoading(false)});
   return ()=>{active=false};
 },[db,orgId,reloadCounter]);
 const caseNames=useMemo(()=>Object.fromEntries(cases.map(c=>[c.id,c.case_number||c.title])),[cases]);
 const visible=useMemo(()=>items.filter(x=>filter==='all'||x.kind===filter||
   filter==='custom'&&['personal','team'].includes(x.kind)).sort((a,b)=>a.due_on.localeCompare(b.due_on)),[items,filter]);
 const alerts=useMemo(()=>items.filter(x=>{
  if(x.kind==='task'&&x.status==='done')return false;
  const days=daysUntil(x.due_on);
  return days<0||reminderOffsets.includes(days);
 }).sort((a,b)=>a.due_on.localeCompare(b.due_on)),[items]);
 const first=new Date(month.getFullYear(),month.getMonth(),1);
 const start=(first.getDay()+6)%7;
 const count=new Date(month.getFullYear(),month.getMonth()+1,0).getDate();
 const cells=Array.from({length:Math.ceil((start+count)/7)*7},(_,i)=>{
  const d=i-start+1;
  return d>=1&&d<=count?iso(new Date(month.getFullYear(),month.getMonth(),d)):null;
 });
 const chosen=visible.filter(x=>x.due_on===selected);
 return <section className="calendar-workspace">
  <div className="calendar-toolbar">
   <div><h2><CalendarDays size={21}/> Kalendarz kancelarii</h2><p>Terminy z zadań, dokumentów i spraw oraz własne wydarzenia.</p></div>
   <div className="calendar-top-actions">
    <button className="lx-btn" type="button" onClick={onNewDeadline} disabled={!cases.length}>Termin procesowy</button>
    <button className="lx-btn primary" type="button" onClick={newEvent}><Plus size={15}/> Dodaj wydarzenie</button>
    <button type="button" className="calendar-alert-button" onClick={()=>setShowAlerts(!showAlerts)} aria-expanded={showAlerts}><Bell size={17}/> Przypomnienia ({alerts.length})</button>
   </div>
  </div>
  {message&&<div className="lx-success">{message}</div>}
  {showAlerts&&<div className="calendar-alerts" role="region" aria-label="Przypomnienia">
   <strong>Terminy wymagające uwagi</strong>
   <p>Podgląd w aplikacji, obliczany po otwarciu widoku. E-mail i push wymagają osobnego uruchomienia usługi wysyłkowej.</p>
   {alerts.length?alerts.map(x=><div key={x.kind+x.id}><b>{x.due_on}</b> · {x.title} <small>({caseNames[x.case_id]||'Sprawa'})</small> {daysUntil(x.due_on)<0?'— po terminie':''}</div>):<p>Brak zbliżających się lub zaległych pozycji.</p>}
  </div>}
  <div className="calendar-controls">
   <div className="calendar-month"><button type="button" aria-label="Poprzedni miesiąc" onClick={()=>setMonth(new Date(month.getFullYear(),month.getMonth()-1,1))}><ChevronLeft size={19}/></button><strong>{new Intl.DateTimeFormat('pl-PL',{month:'long',year:'numeric'}).format(month)}</strong><button type="button" aria-label="Następny miesiąc" onClick={()=>setMonth(new Date(month.getFullYear(),month.getMonth()+1,1))}><ChevronRight size={19}/></button></div>
   <div><button type="button" onClick={()=>{setMonth(new Date(new Date().getFullYear(),new Date().getMonth(),1));setSelected(today())}}>Dzisiaj</button><select aria-label="Rodzaj wydarzeń" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">Wszystkie</option><option value="deadline">Terminy procesowe</option><option value="task">Zadania</option>
   <option value="document">Reakcje na dokumenty</option><option value="custom">Własne / zespół</option></select></div>
  </div>
  <div className="calendar-grid" role="grid" aria-label="Kalendarz miesięczny">
   {['Pon','Wt','Śr','Czw','Pt','Sob','Nd'].map(d=><div className="calendar-weekday" key={d}>{d}</div>)}
   {cells.map((date,i)=><div key={i} className={'calendar-cell'+(!date?' calendar-blank':'')+(date===today()?' calendar-today':'')+(date===selected?' calendar-selected':'')}>
    {date&&<button type="button" aria-label={'Dzień '+date} aria-pressed={date===selected} onClick={()=>setSelected(date)}><span>{Number(date.slice(-2))}</span>{visible.filter(x=>x.due_on===date).slice(0,3).map(x=><small key={x.kind+x.id} className={x.kind==='deadline'?'calendar-deadline':x.kind==='document'?'calendar-document':x.kind==='team'?'calendar-team':x.kind==='personal'?'calendar-personal':'calendar-task'} style={{backgroundColor:statusColor(x.due_on,x.status,colors),color:'#fff'}} title={x.title}>{x.title}</small>)}{visible.filter(x=>x.due_on===date).length>3&&<em>+ więcej</em>}</button>}
   </div>)}
  </div>
  <div className="calendar-day-detail"><div className="calendar-detail-head"><h3>{new Intl.DateTimeFormat('pl-PL',{dateStyle:'full'}).format(dateOnly(selected))}</h3><button className="lx-btn small" type="button" onClick={newEvent}><Plus size={15}/> Dodaj</button></div>
   {loading?<p>Wczytywanie…</p>:chosen.length?chosen.map(x=><div key={x.kind+x.id}>
    <span className={'calendar-type '+x.kind} style={{backgroundColor:statusColor(x.due_on,x.status,colors),color:'#fff'}}>{x.kind==='deadline'?'Termin procesowy':x.kind==='task'?'Zadanie':x.kind==='document'?'Reakcja na dokument':x.kind==='team'?'Termin zespołu':'Mój termin'}</span>
    <strong>{x.title}</strong><small>{caseNames[x.case_id]||'Bez przypisanej sprawy'}
    {['deadline','document'].includes(x.kind)&&x.review_status!=='confirmed'?' · wymaga weryfikacji':''}
    {x.received_on?' · doręczenie: '+x.received_on:''}</small>
    {x.notes&&<small>{x.notes}</small>}
    {['personal','team'].includes(x.kind)&&(x.created_by===userId||admin)&&
       <span className="calendar-item-actions">
         <button type="button" disabled={busy} onClick={()=>editEvent(x)}><Pencil size={14}/> Edytuj</button>
         <button type="button" disabled={busy} onClick={()=>deleteEvent(x)}><Trash2 size={14}/> Usuń</button>
       </span>}
    {x.kind==='deadline'&&x.review_status!=='confirmed'&&<button type="button" className="calendar-open-file" onClick={()=>onConfirmDeadline?.(x.id)}><CalendarDays size={14}/> Zatwierdź po weryfikacji</button>}
    {x.kind==='document'&&<button type="button" className="calendar-open-file" onClick={()=>onOpenDocument?.(x.case_id,x.source_document_id)}><FileText size={14}/> Otwórz dokumenty sprawy</button>}
   </div>):<p>Brak wydarzeń w wybranym dniu.</p>}</div>
  {form&&<div className="lx-backdrop" onClick={e=>{if(e.target===e.currentTarget)setForm(null);}}>
   <section className="lx-modal" role="dialog" aria-modal="true" aria-label="Wydarzenie kalendarza">
    <div className="lx-cardhead"><h2>{editing?'Edytuj wydarzenie':'Dodaj wydarzenie'}</h2>
      <button className="lx-btn" type="button" onClick={()=>setForm(null)}>Zamknij</button></div>
    <div className="lx-modalbody"><form className="lx-form" onSubmit={saveEvent}>
      <label className="lx-label">Tytuł<input required minLength={3} maxLength={180} value={form.title}
        onChange={e=>setForm(o=>({...o,title:e.target.value}))}/></label>
      <label className="lx-label">Data<input type="date" required value={form.due_on}
        onChange={e=>setForm(o=>({...o,due_on:e.target.value}))}/></label>
      <label className="lx-label">Widoczność
        <select value={form.event_type} disabled={Boolean(editing)} onChange={e=>setForm(o=>({...o,event_type:e.target.value}))}>
         <option value="personal">Mój termin — widoczny tylko dla mnie</option>
         <option value="team">Termin zespołu — widoczny w kancelarii</option>
        </select></label>
      <label className="lx-label">Sprawa (opcjonalnie)
        <select value={form.case_id} onChange={e=>setForm(o=>({...o,case_id:e.target.value}))}>
         <option value="">Bez przypisanej sprawy</option>
         {cases.map(c=><option key={c.id} value={c.id}>{c.case_number||c.title}</option>)}
        </select></label>
      <label className="lx-label">Uwagi<textarea maxLength={1500} rows={3} value={form.notes}
        onChange={e=>setForm(o=>({...o,notes:e.target.value}))}/></label>
      <p className="lx-muted">Terminy procesowe i reakcje na dokumenty wymagają weryfikacji prawnika.</p>
      <button className="lx-btn primary" disabled={busy}>{busy?'Zapisywanie…':'Zapisz w kalendarzu'}</button>
     </form></div>
   </section>
  </div>}
 </section>;
}
