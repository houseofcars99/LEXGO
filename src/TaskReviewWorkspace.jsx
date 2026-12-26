import React,{useEffect,useMemo,useState} from 'react';
import {CheckCircle2,Send,RotateCcw,MessageSquare,History,CalendarClock,FolderClosed,ClipboardList,ChevronDown,ChevronUp,AlertTriangle} from 'lucide-react';
import './taskReviews.css';

const reviewNames={pending:'Do akceptacji',changes_requested:'Do poprawy',approved:'Zaakceptowane'};
const dateLabel=date=>date?new Date(date+'T12:00:00').toLocaleDateString('pl-PL'):'Bez terminu';
const dayDiff=date=>date?Math.round((new Date(date+'T12:00:00')-new Date(new Date().toDateString()))/86400000):null;

export default function TaskReviewWorkspace({db,orgId,tasks,cases,members,userId,admin,busy,onAssign,onNew,onReload,onError,onSuccess,memberName}){
 const [reviews,setReviews]=useState([]),[events,setEvents]=useState([]);
 const [notes,setNotes]=useState({}),[archiveLabels,setArchiveLabels]=useState({});
 const [sending,setSending]=useState(''),[expanded,setExpanded]=useState({});
 async function load(){
   const [r,e]=await Promise.all([
     db.from('task_reviews').select('task_id,review_status,submission_note,feedback,submitted_at,reviewed_at,reviewed_by,revision').eq('organization_id',orgId),
     db.from('task_review_events').select('id,task_id,actor_id,action,note,occurred_at').order('occurred_at',{ascending:false}).limit(400)
   ]);
   if(r.error)throw r.error;
   if(e.error)throw e.error;
   return {reviews:r.data||[],events:e.data||[]};
 }
 useEffect(()=>{let active=true;setReviews([]);setEvents([]);
   if(!orgId)return;
   load().then(result=>{if(active){setReviews(result.reviews);setEvents(result.events);}})
     .catch(err=>{if(active)onError(err.message)});
   return()=>{active=false};
 },[db,orgId,tasks]);
 const indexed=useMemo(()=>new Map(reviews.map(r=>[r.task_id,r])),[reviews]);
 // Finished work lives in the case file, not the current task queue.
 const visible=tasks.filter(t=>(admin||t.assignee_id===userId)&&t.status!=='done'&&indexed.get(t.id)?.review_status!=='approved');
 const rank=t=>indexed.get(t.id)?.review_status==='pending'?0:indexed.get(t.id)?.review_status==='changes_requested'?1:2;
 const ordered=[...visible].sort((a,b)=>rank(a)-rank(b)||(a.due_on||'9999').localeCompare(b.due_on||'9999'));
 const caseName=id=>{const c=cases.find(x=>x.id===id);return c?.case_number||c?.title||'Sprawa'};
 const pendingCount=visible.filter(t=>indexed.get(t.id)?.review_status==='pending').length;
 const overdueCount=visible.filter(t=>dayDiff(t.due_on)<0).length;
 async function action(task,decision){
  if(sending)return;
  const note=(notes[task.id]||'').trim();
  if(decision==='changes_requested'&&note.length<3){onError('Podaj konkretne uwagi do poprawy (minimum 3 znaki).');return;}
  setSending(task.id);onError('');
  try{
   const response=decision==='submitted'
     ?await db.rpc('submit_task_for_review',{p_task_id:task.id,p_note:note})
     :decision==='approved'
       ?await db.rpc('finalize_task_review',{p_task_id:task.id,p_feedback:note,p_archive_case_label:(archiveLabels[task.id]||'').trim()})
       :await db.rpc('review_submitted_task',{p_task_id:task.id,p_decision:'changes_requested',p_feedback:note});
   if(response.error)throw response.error;
   setNotes(s=>({...s,[task.id]:''}));
   setArchiveLabels(s=>({...s,[task.id]:''}));
   await onReload();
   // Load independently: the parent can still be waiting for its refresh.
   const result=await load();setReviews(result.reviews);setEvents(result.events);
   onSuccess(decision==='submitted'?'Zadanie przekazano szefowi do akceptacji.':decision==='approved'?'Zadanie zaakceptowano i przeniesiono do akt sprawy.':'Zadanie wróciło do pracownika z uwagami.');
  }catch(e){onError(e.message||'Nie udało się zapisać decyzji.');}
  finally{setSending('');}
 }
 return <section className="lx-card tr-workspace">
  <header className="tr-heading">
   <div><span className="lx-overline">OBIEG PRACY</span><h2>{admin?'Zadania kancelarii':'Moje zadania'}</h2><p>Pokazujemy wyłącznie zadania wymagające działania. Zaakceptowane znajdziesz w aktach sprawy.</p></div>
   {admin&&<button className="lx-btn primary" disabled={!cases.length||busy} onClick={onNew}>+ Nowe zadanie</button>}
  </header>
  <div className="tr-stats">
   <div><strong>{visible.length}</strong><span>Otwarte zadania</span></div>
   <div><strong>{pendingCount}</strong><span>Do akceptacji</span></div>
   <div><strong>{overdueCount}</strong><span>Po terminie</span></div>
  </div>
  <div className="tr-list">
  {ordered.map(t=>{
   const r=indexed.get(t.id),pending=r?.review_status==='pending',isAssignee=t.assignee_id===userId;
   const days=dayDiff(t.due_on);
   const badgeClass=pending?'pending':r?.review_status==='changes_requested'?'correction':days!==null&&days<0?'overdue':'todo';
   const caseLabel=caseName(t.case_id);
   return <article className="tr-card" key={t.id}>
    <div className="tr-card-head">
     <div className="tr-main">
      <div className="tr-tags"><span className={'tr-status '+badgeClass}>{pending?'Do akceptacji':r?reviewNames[r.review_status]:(days!==null&&days<0?'Po terminie':'Do wykonania')}</span><span className="tr-case"><FolderClosed size={14}/>{caseLabel}</span></div>
      <h3>{t.title}</h3>
      <div className="tr-meta"><span><CalendarClock size={15}/>{dateLabel(t.due_on)}{days!==null&&days<0?' · termin minął':''}</span><span>Odpowiedzialny: <b>{memberName(t.assignee_id)}</b></span></div>
     </div>
    </div>
    {r&&<div className="tr-review-notes">
      {r.submission_note&&<div><span>Opis oddanej pracy</span><p>{r.submission_note}</p></div>}
      {r.feedback&&<div className="tr-feedback"><span><MessageSquare size={15}/> Uwagi szefa</span><p>{r.feedback}</p></div>}
    </div>}
    {admin&&!pending&&<div className="tr-assignee"><label htmlFor={'assignee-'+t.id}>Przypisano do</label><select id={'assignee-'+t.id} value={t.assignee_id||''} disabled={busy||!!sending} onChange={e=>onAssign(t,e.target.value)}>{members.map(m=><option key={m.user_id} value={m.user_id}>{memberName(m.user_id)}</option>)}</select></div>}
    {((isAssignee&&!pending)||(admin&&pending))&&<div className="tr-comment">
       <label htmlFor={'comment-'+t.id}>{admin&&pending?'Uwagi do akceptacji lub poprawek':'Komentarz do oddawanego zadania'}</label>
       <textarea id={'comment-'+t.id} rows={5} maxLength={3000} placeholder={admin&&pending?'Wpisz uwagi dla pracownika. Przy zwrocie zadania są obowiązkowe.':'Opisz wykonane czynności, rezultat pracy lub dokument znajdujący się w sprawie…'} value={notes[t.id]||''} onChange={e=>setNotes(s=>({...s,[t.id]:e.target.value}))}/>
       <small>{(notes[t.id]||'').length}/3000 znaków</small>
    </div>}
    {admin&&pending&&<div className="tr-archive-target">
      <div className="tr-archive-title"><FolderClosed size={16}/> Docelowe akta sprawy po akceptacji</div>
      <div className="tr-archive-description">Powiązana sprawa: <strong>{caseLabel}</strong>. Możesz dodatkowo wpisać oznaczenie teczki lub podsprawy.</div>
      <input aria-label={'Dodatkowe oznaczenie akt dla '+t.title} maxLength={200} value={archiveLabels[t.id]||''} onChange={e=>setArchiveLabels(s=>({...s,[t.id]:e.target.value}))} placeholder="Opcjonalnie: inna sygnatura / oznaczenie akt"/>
    </div>}
    <div className="tr-actions">
      {isAssignee&&!pending&&<button className="lx-btn primary" disabled={!!sending||busy} onClick={()=>action(t,'submitted')}><Send size={16}/>{r?.review_status==='changes_requested'?'Oddaj ponownie do akceptacji':'Oddaj do akceptacji'}</button>}
      {admin&&pending&&<>
       <button className="lx-btn primary" disabled={!!sending||busy} onClick={()=>action(t,'approved')}><CheckCircle2 size={16}/>Akceptuj i przenieś do akt</button>
       <button className="lx-btn tr-return" disabled={!!sending||busy} onClick={()=>action(t,'changes_requested')}><RotateCcw size={16}/>Zwróć do poprawy</button>
      </>}
      <button className="lx-btn tr-history" aria-expanded={!!expanded[t.id]} onClick={()=>setExpanded(s=>({...s,[t.id]:!s[t.id]}))}><History size={15}/> Historia {expanded[t.id]?<ChevronUp size={14}/>:<ChevronDown size={14}/>}</button>
    </div>
    {expanded[t.id]&&<div className="tr-timeline">
       {events.filter(e=>e.task_id===t.id).map(e=><div className="tr-timeline-row" key={e.id}><span>{e.action==='submitted'?'Oddano do akceptacji':e.action==='approved'?'Zaakceptowano':'Zwrócono do poprawy'}</span><small>{memberName(e.actor_id)} · {new Date(e.occurred_at).toLocaleString('pl-PL')}</small>{e.note&&<p>{e.note}</p>}</div>)}
       {!events.some(e=>e.task_id===t.id)&&<p>Brak wcześniejszych decyzji.</p>}
    </div>}
   </article>;
  })}
  {!visible.length&&<div className="tr-empty"><CheckCircle2 size={32}/><h3>Wszystkie zadania obsłużone</h3><p>Nie ma aktualnie otwartych zadań. Zakończone i zaakceptowane są dostępne w aktach spraw.</p></div>}
  </div>
 </section>;
}
