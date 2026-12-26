import React,{useEffect,useMemo,useRef,useState} from 'react';
import {FolderOpen,Search,Landmark,UserRound,Scale,FileText,CheckCircle2,Pencil,Save,X} from 'lucide-react';
import CaseTaskArchive from './CaseTaskArchive.jsx';
import DocumentsWorkspace from './DocumentsWorkspace.jsx';
import './caseFiles.css';

export const CASE_TYPES={
 civil:{label:'Cywilna',color:'#3868C9'},
 criminal:{label:'Karna',color:'#D94B57'},
 commercial:{label:'Gospodarcza',color:'#8253B9'},
 family:{label:'Rodzinna',color:'#D888B2'},
 labor:{label:'Prawo pracy',color:'#299989'},
 administrative:{label:'Administracyjna',color:'#D29A35'},
 enforcement:{label:'Egzekucyjna',color:'#E27B33'},
 other:{label:'Inna',color:'#64748B'}
};
const capType=type=>CASE_TYPES[type]||CASE_TYPES.other;

export default function CaseFilesWorkspace({db,orgId,cases,admin,userId,memberName,onError,onSuccess,onReload}){
 const [selectedId,setSelectedId]=useState(null),[query,setQuery]=useState(''),[typeFilter,setTypeFilter]=useState('all'),[editing,setEditing]=useState(false),[saving,setSaving]=useState(false),[form,setForm]=useState(null);
 const [transition,setTransition]=useState(null);
 const animationTimers=useRef([]);
 const clearAnimationTimers=()=>{animationTimers.current.forEach(clearTimeout);animationTimers.current=[];};
 useEffect(()=>()=>clearAnimationTimers(),[]);
 const schedule=(callback,delay)=>{animationTimers.current.push(setTimeout(callback,delay));};
 const prefersReducedMotion=()=>typeof window!=='undefined'&&window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
 function openCase(id){
   if(transition)return;
   clearAnimationTimers();
   if(prefersReducedMotion()){setSelectedId(id);return;}
   setTransition({id,direction:'open'});
   // Change the underlying view before the folder animation finishes,
   // so the last quarter can smoothly dissolve into the case contents.
   schedule(()=>setSelectedId(id),750);
   schedule(()=>{setTransition(null);animationTimers.current=[];},1120);
 }
 function closeCase(){
   if(transition||!selectedId)return;
   clearAnimationTimers();
   setEditing(false);
   if(prefersReducedMotion()){setSelectedId(null);return;}
   setTransition({id:selectedId,direction:'close'});
   schedule(()=>setSelectedId(null),785);
   schedule(()=>{setTransition(null);animationTimers.current=[];},1120);
 }
 useEffect(()=>{clearAnimationTimers();setTransition(null);},[orgId]);
 useEffect(()=>{setSelectedId(null);setEditing(false);},[orgId]);
 const visible=useMemo(()=>cases.filter(c=>{
   const text=[c.client_name,c.case_number,c.title,c.court_name,capType(c.case_type).label].join(' ').toLowerCase();
   return (typeFilter==='all'||(c.case_type||'civil')===typeFilter)&&text.includes(query.toLowerCase().trim());
 }),[cases,query,typeFilter]);
 const selected=cases.find(c=>c.id===selectedId);
 function editCover(){
  if(!selected)return;
  setForm({client_name:selected.client_name||'',case_number:selected.case_number||'',court_name:selected.court_name||'',title:selected.title||'',case_type:selected.case_type||'civil'});
  setEditing(true);
 }
 async function saveCover(e){
   e.preventDefault();if(!selected||!form||saving)return;
   setSaving(true);
   try{
    if(form.title.trim().length<2)throw Error('Przedmiot sprawy musi zawierać co najmniej 2 znaki.');
    const payload={client_name:form.client_name.trim(),case_number:form.case_number.trim(),court_name:form.court_name.trim(),title:form.title.trim(),case_type:form.case_type};
    const {data,error}=await db.from('cases').update(payload).eq('id',selected.id).eq('organization_id',orgId).select('id').single();
    if(error)throw error;
    if(!data)throw Error('Nie potwierdzono aktualizacji okładki.');
    await onReload();setEditing(false);onSuccess('Zapisano dane okładki akt.');
   }catch(error){onError(error.message||'Nie udało się zmienić okładki.');}
   finally{setSaving(false);}
 }
 return <div className="cf-workspace">
  <header className="cf-header"><div><span className="lx-overline">ELEKTRONICZNE AKTA KANCELARII</span><h2>{selected?'Teczka sprawy':'Akta spraw'}</h2><p>{selected?'Okładka i archiwum zaakceptowanych zadań':'Wybierz teczkę, aby otworzyć jej okładkę i zawartość.'}</p></div>
  {selected&&<button className="lx-btn" disabled={!!transition} onClick={closeCase}>← Zamknij akta</button>}</header>
  {!selected&&<>
   <div className="cf-filters"><label className="cf-search"><Search size={17}/><input aria-label="Szukaj w aktach" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Klient, sygnatura, sąd lub przedmiot…"/></label>
    <select aria-label="Typ sprawy" value={typeFilter} onChange={e=>setTypeFilter(e.target.value)}><option value="all">Wszystkie rodzaje spraw</option>{Object.entries(CASE_TYPES).map(([key,v])=><option key={key} value={key}>{v.label}</option>)}</select></div>
   <div className="cf-key">{Object.entries(CASE_TYPES).map(([key,v])=><span key={key}><i style={{backgroundColor:v.color}}/>{v.label}</span>)}</div>
   <div className="cf-grid">
    {visible.map(c=>{const type=capType(c.case_type);return <button type="button" className="cf-cover" key={c.id} onClick={()=>openCase(c.id)} disabled={!!transition} style={{'--case-color':type.color}}>
       <span className="cf-cover-top"><FolderOpen size={22}/><b>AKTA SPRAWY</b></span>
       <span className="cf-type">{type.label}</span>
       <span className="cf-cover-body">
        <small>Klient</small><strong>{c.client_name||'Nie wskazano klienta'}</strong>
        <small>Sygnatura</small><b>{c.case_number||'Brak sygnatury'}</b>
        <small>Sąd</small><b>{c.court_name||'Nie wskazano sądu'}</b>
        <small>Przedmiot sprawy</small><b>{c.title}</b>
       </span>
       <span className="cf-cover-bottom">Otwórz teczkę <span>→</span></span>
    </button>})}
   </div>
   {!visible.length&&<div className="lx-card lx-empty">Brak akt odpowiadających kryteriom wyszukiwania.</div>}
  </>}
  {selected&&<>
    <section className="cf-detail" style={{'--case-color':capType(selected.case_type).color}}>
      <div className="cf-detail-head"><div><span className="cf-detail-label"><Scale size={17}/> AKTA SPRAWY</span><span className="cf-detail-type">{capType(selected.case_type).label}</span></div>{admin&&!editing&&<button className="lx-btn" onClick={editCover}><Pencil size={15}/> Edytuj okładkę</button>}</div>
      {editing?<form className="cf-edit" onSubmit={saveCover}>
        <label>Nazwa klienta<input maxLength={200} value={form.client_name} onChange={e=>setForm(s=>({...s,client_name:e.target.value}))}/></label>
        <label>Sygnatura<input maxLength={200} value={form.case_number} onChange={e=>setForm(s=>({...s,case_number:e.target.value}))}/></label>
        <label>Sąd<input maxLength={240} value={form.court_name} onChange={e=>setForm(s=>({...s,court_name:e.target.value}))}/></label>
        <label>Przedmiot sprawy<input required minLength={2} maxLength={200} value={form.title} onChange={e=>setForm(s=>({...s,title:e.target.value}))}/></label>
        <label>Rodzaj sprawy<select value={form.case_type} onChange={e=>setForm(s=>({...s,case_type:e.target.value}))}>{Object.entries(CASE_TYPES).map(([key,v])=><option key={key} value={key}>{v.label}</option>)}</select></label>
        <div className="cf-edit-actions"><button type="button" className="lx-btn" onClick={()=>setEditing(false)}><X size={15}/> Anuluj</button><button className="lx-btn primary" disabled={saving}><Save size={15}/> {saving?'Zapisywanie…':'Zapisz okładkę'}</button></div>
      </form>:<div className="cf-detail-body">
        <div><small>Klient</small><strong>{selected.client_name||'Nie wskazano klienta'}</strong></div>
        <div><small>Sygnatura</small><strong>{selected.case_number||'Brak sygnatury'}</strong></div>
        <div><small>Sąd</small><strong>{selected.court_name||'Nie wskazano sądu'}</strong></div>
        <div className="cf-subject"><small>Przedmiot sprawy</small><strong>{selected.title}</strong></div>
       </div>}
    </section>
    <CaseTaskArchive db={db} orgId={orgId} cases={cases} fixedCaseId={selected.id} memberName={memberName} onError={onError}/>
    <div className="cf-documents"><DocumentsWorkspace key={selected.id} db={db} orgId={orgId} cases={[selected]} focusCaseId={selected.id} userId={userId} admin={admin}/></div>
  </>}

  {transition&&(()=>{
    const c=cases.find(x=>x.id===transition.id);
    if(!c)return null;
    const type=capType(c.case_type);
    return <div className={'cf-opening-overlay cf-opening-'+transition.direction} role="status" aria-live="polite" aria-label={transition.direction==='open'?'Otwieranie akt':'Zamykanie akt'}>
      <div className="cf-opening-scene" style={{'--case-color':type.color}}>
        <div className="cf-opening-folder">
          <div className="cf-opening-back"/>
          <div className="cf-opening-pages"><i/><i/><i/></div>
          <div className="cf-opening-front">
            <div className="cf-opening-mark"><FolderOpen size={23}/><b>AKTA SPRAWY</b></div>
            <div className="cf-opening-title">{c.client_name||'Klient nieustalony'}</div>
            <div className="cf-opening-sygn">{c.case_number||'Bez sygnatury'}</div>
            <div className="cf-opening-subject">{c.title}</div>
            <div className="cf-opening-stripe">{type.label}</div>
          </div>
        </div>
        <span className="cf-opening-caption">{transition.direction==='open'?'Otwieranie akt sprawy…':'Zamykanie akt sprawy…'}</span>
      </div>
    </div>;
  })()}
 </div>;
}
