import React,{useEffect,useState} from 'react';
import {CheckCircle2,Send,RotateCcw,MessageSquare,History} from 'lucide-react';

const labels={pending:'Oczekuje na akceptację',changes_requested:'Do poprawy',approved:'Zaakceptowane'};
export default function TaskReviewWorkspace({db,orgId,tasks,cases,members,userId,admin,busy,onAssign,onNew,onReload,onError,onSuccess,memberName}) {
 const [reviews,setReviews]=useState([]),[events,setEvents]=useState([]),[notes,setNotes]=useState({}),[sending,setSending]=useState('');
 const [historyId,setHistoryId]=useState(null);
 async function reloadReviews(){
  const [r,e]=await Promise.all([
   db.from('task_reviews').select('task_id,review_status,submission_note,feedback,submitted_at,reviewed_at,reviewed_by,revision').eq('organization_id',orgId),
   db.from('task_review_events').select('id,task_id,actor_id,action,note,occurred_at').order('occurred_at',{ascending:false}).limit(400)
  ]);
  if(r.error)throw r.error;if(e.error)throw e.error;
  setReviews(r.data||[]);setEvents(e.data||[]);
 }
 useEffect(()=>{let active=true;setReviews([]);setEvents([]);
  if(!orgId)return;
  Promise.all([
   db.from('task_reviews').select('task_id,review_status,submission_note,feedback,submitted_at,reviewed_at,reviewed_by,revision').eq('organization_id',orgId),
   db.from('task_review_events').select('id,task_id,actor_id,action,note,occurred_at').order('occurred_at',{ascending:false}).limit(400)
  ]).then(([r,e])=>{if(r.error)throw r.error;if(e.error)throw e.error;if(active){setReviews(r.data||[]);setEvents(e.data||[]);}})
   .catch(err=>{if(active)onError(err.message)});return()=>{active=false};
 },[db,orgId,tasks]);
 const getReview=id=>reviews.find(r=>r.task_id===id);
 async function action(task,decision){
  if(sending)return;
  const note=(notes[task.id]||'').trim();
  if(decision==='changes_requested'&&note.length<3){onError('Podaj uwagi dla pracownika (minimum 3 znaki).');return;}
  setSending(task.id);onError('');
  try{
   const response=decision==='submitted'
    ?await db.rpc('submit_task_for_review',{p_task_id:task.id,p_note:note})
    :await db.rpc('review_submitted_task',{p_task_id:task.id,p_decision:decision,p_feedback:note});
   if(response.error)throw response.error;
   setNotes(s=>({...s,[task.id]:''}));
   await onReload();await reloadReviews();
   onSuccess(decision==='submitted'?'Przekazano zadanie do zatwierdzenia.':decision==='approved'?'Zadanie zaakceptowano.':'Odesłano zadanie z uwagami.');
  }catch(e){onError(e.message||'Nie udało się zmienić statusu zadania.');}finally{setSending('');}
 }
 const visible=tasks.filter(t=>admin||t.assignee_id===userId);
 const caseName=id=>cases.find(c=>c.id===id)?.case_number||cases.find(c=>c.id===id)?.title||'Sprawa';
 const ordered=[...visible].sort((a,b)=>Number(getReview(b.id)?.review_status==='pending')-Number(getReview(a.id)?.review_status==='pending'));
 return <section className="lx-card">
  <div className="lx-cardhead"><div><h2>{admin?'Zadania zespołu i akceptacje':'Moje zadania'}</h2><p className="lx-muted">Zadanie jest wykonane dopiero po akceptacji szefa kancelarii.</p></div>
    {admin&&<button className="lx-btn primary" disabled={!cases.length} onClick={onNew}>Przydziel zadanie</button>}</div>
  {admin&&<p className="lx-muted">Oczekujące na ocenę: <b>{visible.filter(t=>getReview(t.id)?.review_status==='pending').length}</b></p>}
  {ordered.map(t=>{const r=getReview(t.id);const pending=r?.review_status==='pending';const done=r?.review_status==='approved'||t.status==='done';const isAssignee=t.assignee_id===userId;
   return <div key={t.id} className="lx-task-review" style={{padding:'16px 0',borderBottom:'1px solid #e4e9ef'}}>
    <div style={{display:'flex',justifyContent:'space-between',gap:12,flexWrap:'wrap'}}>
     <div><b style={{textDecoration:done?'line-through':'none'}}>{t.title}</b><small style={{display:'block',marginTop:4}}>{caseName(t.case_id)} · {t.due_on||'Bez terminu'} · {memberName(t.assignee_id)}</small></div>
     <span className="lx-badge">{r?labels[r.review_status]:(done?'Wykonane':'Do wykonania')}</span>
    </div>
    {r&&<div style={{marginTop:10,fontSize:13}}>
      <div><b>Oddano:</b> {r.submission_note||'Bez komentarza'} <small> · {new Date(r.submitted_at).toLocaleString('pl-PL')}</small></div>
      {r.feedback&&<div style={{marginTop:6,color:'#ac4b17'}}><MessageSquare size={14} style={{verticalAlign:'middle'}}/> <b>Uwagi szefa:</b> {r.feedback}</div>}
    </div>}
    {admin&&!done&&<label className="lx-label" style={{marginTop:12}}>Osoba odpowiedzialna
      <select value={t.assignee_id||''} disabled={busy||!!sending||pending} onChange={e=>onAssign(t,e.target.value)}>{members.map(m=><option key={m.user_id} value={m.user_id}>{memberName(m.user_id)}</option>)}</select>
    </label>}
    {((isAssignee&&!pending&&!done)||(admin&&pending))&&<label className="lx-label" style={{marginTop:12}}>{admin&&pending?'Uwagi do decyzji':'Komentarz do oddawanego zadania'}
     <textarea maxLength={3000} rows={2} placeholder={admin&&pending?'Co należy poprawić?':'Opisz wykonane czynności lub wskaż dokument w sprawie'} value={notes[t.id]||''} onChange={e=>setNotes(s=>({...s,[t.id]:e.target.value}))}/>
    </label>}
    <div style={{display:'flex',gap:8,flexWrap:'wrap',marginTop:10}}>
     {isAssignee&&!pending&&!done&&<button className="lx-btn primary" disabled={!!sending||busy} onClick={()=>action(t,'submitted')}><Send size={14}/> {r?.review_status==='changes_requested'?'Oddaj ponownie':'Oddaj do akceptacji'}</button>}
     {admin&&pending&&<><button className="lx-btn primary" disabled={!!sending||busy} onClick={()=>action(t,'approved')}><CheckCircle2 size={14}/> Akceptuj</button>
       <button className="lx-btn" disabled={!!sending||busy} onClick={()=>action(t,'changes_requested')}><RotateCcw size={14}/> Zwróć z uwagami</button></>}
     <button className="lx-btn small" onClick={()=>setHistoryId(historyId===t.id?null:t.id)}><History size={14}/> Historia</button>
    </div>
    {historyId===t.id&&<div style={{marginTop:12,padding:12,background:'#f7f9fc',borderRadius:8}}>
      {events.filter(e=>e.task_id===t.id).map(e=><div key={e.id} style={{marginBottom:8,fontSize:13}}><b>{e.action==='submitted'?'Oddano':e.action==='approved'?'Zaakceptowano':'Zwrócono z uwagami'}</b> · {memberName(e.actor_id)} · {new Date(e.occurred_at).toLocaleString('pl-PL')}<div>{e.note}</div></div>)}
      {!events.some(e=>e.task_id===t.id)&&<small>Brak historii ocen.</small>}
    </div>}
   </div>})}
  {!visible.length&&<p className="lx-empty">Brak zadań do wyświetlenia.</p>}
 </section>;
}
