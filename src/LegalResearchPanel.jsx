import React,{useEffect,useState} from 'react';
import {Search,ShieldCheck,Scale,BookOpen,ExternalLink,AlertTriangle,CheckCircle2,LoaderCircle,Plus} from 'lucide-react';

async function legalRequest(db,body){
 const {data,error}=await db.functions.invoke('lexgo-legal',{body});
 if(error||!data?.ok)throw Error(data?.detail||data?.error||error?.message||'Nie można połączyć się z bazą prawa.');
 return data;
}
export default function LegalResearchPanel({db,orgId,onAddSource,run}){
 const [kind,setKind]=useState('index');
 const [query,setQuery]=useState('');
 const [exact,setExact]=useState(false);
 const [year,setYear]=useState('2023');
 const [position,setPosition]=useState('');
 const [publisher,setPublisher]=useState('DU');
 const [results,setResults]=useState([]);
 const [verification,setVerification]=useState([]);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [checkedAt,setCheckedAt]=useState('');
 useEffect(()=>{setResults([]);setVerification([]);setError('');},[orgId,run?.id]);
 async function lookup(e){
   e.preventDefault();setError('');setBusy(true);setResults([]);
   try{
     if(kind==='index'){
       const {data,error:e}=await db.rpc('legal_search_index',{p_query:query.trim(),p_max:30});
       if(e)throw e;
       setResults((data||[]).map(x=>({
         kind:'index',id:x.id,source:x.source,title:x.title,identifier:x.identifier,
         url:x.public_url,date:x.published_date,last_checked_at:x.last_checked_at
       })));
       setCheckedAt(new Date().toISOString());
     }else{
       const res=await legalRequest(db,{action:'search',organization_id:orgId,kind,
         ...(kind==='saos'?{query:query.trim(),exact}:{year:Number(year),position:Number(position),publisher})});
       setResults(res.items||[]);setCheckedAt(res.checkedAt||'');
     }
   }catch(e){setError(e.message||'Wyszukiwanie nie powiodło się.');}
   finally{setBusy(false);}
 }
 async function verify(){
   setError('');setBusy(true);setVerification([]);
   try{
     const draft=String(run?.responses?.editor?.content||run?.responses?.drafter?.content||'');
     const reviewer=String(run?.responses?.reviewer?.content||'');
     const res=await legalRequest(db,{action:'verify',organization_id:orgId,text:(draft+'\n'+reviewer).slice(0,18000)});
     setVerification(res.results||[]);setCheckedAt(res.checkedAt||'');
     if(!res.results?.length)setError(res.notice||'Nie rozpoznano cytowań.');
   }catch(e){setError(e.message||'Nie udało się zweryfikować cytowań.');}
   finally{setBusy(false);}
 }
 return <section className="ai-legal-research">
  <h3><Scale size={18}/> Źródła prawa i orzecznictwa</h3>
  <p>Wyszukiwanie wyłącznie w wewnętrznym indeksie publicznych metadanych lexGO. Zapytania ani fragmenty pism nie są przekazywane do ELI i SAOS. Wyszukanie źródła nie potwierdza prawdziwości przywoływanej tezy ani aktualnego brzmienia przepisu.</p>
  <form onSubmit={lookup} className="ai-legal-form">
   <div className="ai-legal-tabs">
     <button type="button" className={kind==='saos'?'selected':''} onClick={()=>{setKind('saos');setResults([])}}><Scale size={15}/> SAOS · lokalny indeks</button>
     <button type="button" className={kind==='eli'?'selected':''} onClick={()=>{setKind('eli');setResults([])}}><BookOpen size={15}/> ELI · lokalny indeks</button>
     <button type="button" className={kind==='index'?'selected':''} onClick={()=>{setKind('index');setResults([])}}><Search size={15}/> Indeks LEXGO</button>
   </div>
   {kind==='index'?<label>Przeszukaj zgromadzone źródła
      <input value={query} onChange={e=>setQuery(e.target.value)} minLength={3} maxLength={150}
        placeholder="np. postępowanie cywilne / odpowiedzialność odszkodowawcza" required/>
    </label>:kind==='saos'?<>
     <label>Fraza lub pełna sygnatura
       <input value={query} onChange={e=>setQuery(e.target.value)} minLength={3} maxLength={150} placeholder="np. bezpodstawne wzbogacenie / III CZP 89/17" required/>
     </label>
     <label className="ai-legal-check"><input type="checkbox" checked={exact} onChange={e=>setExact(e.target.checked)}/> Weryfikuj konkretną, pełną sygnaturę</label>
   </>:<div className="ai-legal-eli">
     <label>Dziennik<select value={publisher} onChange={e=>setPublisher(e.target.value)}><option value="DU">Dziennik Ustaw</option><option value="MP">Monitor Polski</option></select></label>
     <label>Rok<input inputMode="numeric" value={year} onChange={e=>setYear(e.target.value)} required/></label>
     <label>Pozycja<input inputMode="numeric" value={position} onChange={e=>setPosition(e.target.value)} placeholder="np. 1524" required/></label>
   </div>}
   <button type="submit" className="lx-btn" disabled={busy}><Search size={16}/> {busy?'Weryfikacja…':'Wyszukaj w indeksie'}</button>
  </form>
  {!!results.length&&<div className="ai-legal-results">
   {results.map((r,i)=><div className="ai-legal-result" key={r.kind+'-'+r.id+'-'+i}>
     <span className="ai-legal-source"><CheckCircle2 size={14}/> {r.source} · {r.kind==='index'?'w indeksie — sprawdź aktualność':'w indeksie — sprawdź aktualność'}</span>
     <strong>{r.title}</strong>
     {r.status&&<small>Status w metadanych: {r.status}</small>}
     {r.kind==='index'&&<small>Ostatnia aktualizacja rekordu: {r.last_checked_at?new Date(r.last_checked_at).toLocaleString('pl-PL'):'brak danych'}. Weryfikuj źródło przed cytowaniem.</small>}
     <div className="ai-legal-result-actions">
       <a href={r.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14}/> Otwórz źródło</a>
       <button className="lx-btn" type="button" onClick={()=>onAddSource?.([r.identifier||r.title,r.url,'(sprawdzono metadane w '+r.source+')'].join(' · '))}><Plus size={14}/> Dodaj do źródeł pisma</button>
     </div>
   </div>)}
  </div>}
  {(!busy&&checkedAt&&results.length===0&&!verification.length)&&<p className="ai-legal-empty">Nie znaleziono wyników w tym źródle. Sprawdź zapis identyfikatora i zakres bazy.</p>}
  {run?.responses?.drafter?.content&&<div className="ai-legal-verify">
    <button className="lx-btn" type="button" disabled={busy} onClick={verify}><ShieldCheck size={16}/> Sprawdź cytowania w wewnętrznym indeksie</button>
    <p>Weryfikacja sprawdza oznaczenia Dz.U. i rozpoznane sygnatury wyłącznie w zgromadzonym indeksie. Nie zastępuje czytania orzeczeń i sprawdzenia aktualnego brzmienia przepisów.</p>
    {verification.map((v,i)=><div className="ai-legal-verification" key={i}>
      {v.status==='matched'?<CheckCircle2 size={16} color="#27846d"/>:<AlertTriangle size={16} color="#a86924"/>}
      <span><b>{v.citation}</b> · {v.status==='matched'?'Znaleziono identyfikator w indeksie':v.status==='not_found'?'Nie znaleziono w indeksie':'Nie udało się sprawdzić'}
        <small>{v.note}</small>
        {v.item?.url&&<a href={v.item.url} target="_blank" rel="noopener noreferrer">Otwórz zweryfikowane metadane <ExternalLink size={12}/></a>}
      </span>
    </div>)}
  </div>}
  {error&&<p className="lx-error" role="alert">{error}</p>}
  {checkedAt&&<small>Ostatnie sprawdzenie: {new Date(checkedAt).toLocaleString('pl-PL')}</small>}
  <p className="ai-legal-note">Orzeczenia sądów administracyjnych: <a href="https://orzeczenia.nsa.gov.pl/" target="_blank" rel="noopener noreferrer">CBOSA – wyszukiwarka NSA/WSA</a>. Automatyczny import danych CBOSA nie jest w tym etapie uruchomiony; dane źródłowe należy sprawdzić bezpośrednio w bazie.</p>
 </section>;
}

