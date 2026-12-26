import React,{useEffect,useMemo,useState} from 'react';
import {Archive,FolderOpen,Search,CheckCircle2,CalendarDays} from 'lucide-react';
import './caseTaskArchive.css';

export default function CaseTaskArchive({db,orgId,cases,memberName,onError,fixedCaseId=null}){
 const [records,setRecords]=useState([]),[loading,setLoading]=useState(true);
 const [caseFilter,setCaseFilter]=useState('all'),[query,setQuery]=useState('');
 useEffect(()=>{let active=true;setLoading(true);setRecords([]);
  if(!orgId)return;
  db.from('task_archive').select('task_id,case_id,case_label,task_title,assignee_id,submission_note,approval_note,approved_by,approved_at')
    .eq('organization_id',orgId).order('approved_at',{ascending:false})
    .then(({data,error})=>{if(error)throw error;if(active)setRecords(data||[])})
    .catch(e=>{if(active)onError(e.message||'Nie można otworzyć akt wykonanych zadań.')})
    .finally(()=>{if(active)setLoading(false)});
  return()=>{active=false};
 },[db,orgId]);
 const visible=useMemo(()=>records.filter(r=>{
  if(fixedCaseId&&r.case_id!==fixedCaseId)return false;
  if(!fixedCaseId&&caseFilter!=='all'&&r.case_id!==caseFilter)return false;
  const c=cases.find(x=>x.id===r.case_id);
  const search=[r.task_title,r.case_label,c?.case_number,c?.title,r.submission_note,r.approval_note].join(' ').toLowerCase();
  return search.includes(query.toLowerCase().trim());
 }),[records,cases,caseFilter,query,fixedCaseId]);
 return <section className="lx-card cta-workspace">
  <header className="cta-header"><div><span className="lx-overline">AKTA SPRAW</span><h2><Archive size={20}/> Archiwum wykonanych zadań</h2><p>Zaakceptowane zadania tej sprawy wraz z komentarzami i datami decyzji.</p></div><span className="cta-total">{records.length} w archiwum</span></header>
  <div className="cta-filters">
    {!fixedCaseId&&<label>Sprawa<select value={caseFilter} onChange={e=>setCaseFilter(e.target.value)}><option value="all">Wszystkie sprawy</option>{cases.map(c=><option key={c.id} value={c.id}>{c.case_number||c.title}</option>)}</select></label>}
    <label>Szukaj w aktach<div className="cta-search"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Zadanie, sygnatura, komentarz..."/></div></label>
  </div>
  <div className="cta-list">
   {loading&&<p className="lx-empty">Ładowanie zatwierdzonych zadań…</p>}
   {!loading&&visible.map(r=>{const c=cases.find(x=>x.id===r.case_id);return <article className="cta-record" key={r.task_id}>
    <div className="cta-record-head"><div className="cta-symbol"><CheckCircle2 size={21}/></div>
      <div><h3>{r.task_title}</h3><span><FolderOpen size={13}/> {r.case_label||c?.case_number||c?.title||'Sprawa'}</span></div>
      <span className="cta-date"><CalendarDays size={13}/>{new Date(r.approved_at).toLocaleDateString('pl-PL')}</span>
    </div>
    <p className="cta-meta">Pracownik: <b>{memberName(r.assignee_id)}</b> · Zaakceptował(a): <b>{memberName(r.approved_by)}</b></p>
    {r.submission_note&&<div className="cta-note"><b>Opis wykonania</b><p>{r.submission_note}</p></div>}
    {r.approval_note&&<div className="cta-note"><b>Uwagi przy akceptacji</b><p>{r.approval_note}</p></div>}
   </article>})}
   {!loading&&!visible.length&&<p className="lx-empty">Nie ma jeszcze zaakceptowanych zadań spełniających te kryteria.</p>}
  </div>
 </section>;
}
