import React,{useEffect,useRef,useState} from 'react';
import {ScanText,ShieldCheck,Play,Square,RefreshCcw,FileText,CheckCircle2,AlertTriangle} from 'lucide-react';

async function invoke(db,body){
 const {data,error}=await db.functions.invoke('lexgo-ai',{body});
 if(error||!data?.ok)throw Error(data?.error||error?.message||'Nie można uruchomić analizy.');
 return data;
}
const errMessage=e=>{
 const m=String(e?.message||e||'Błąd');
 const codes={
  AI_BUDGET_EXHAUSTED:'Brak środków na kolejny etap. Dotychczasowy raport jest zapisany; możesz wznowić analizę po doładowaniu.',
  AI_AUDIT_INCOMPLETE_RESPONSE:'Nie ukończono bieżącej partii analizy. Zapisane segmenty pozostają dostępne; wznów tylko pozostałe.',
  AUDIT_BUSY:'Poprzedni etap jeszcze trwa. Spróbuj ponownie później.',
  AUDIT_EMPTY_BATCH:'Nie znaleziono następnej partii. Odśwież postęp analizy.',
  AI_TIMEOUT:'Dostawca AI nie odpowiedział na czas. Sprawdź saldo i ponów analizę.',
  AUDIT_SAVE_FAILED:'Nie udało się zapisać raportu. Sprawdź historię audytu przed ponowieniem.'
 };
 return codes[m]||m;
};
export default function AiFullCaseAudit({db,orgId,caseId,budgetReady,onBudgetChange}){
 const [jobs,setJobs]=useState([]);
 const [active,setActive]=useState('');
 const [entriesDone,setEntriesDone]=useState(0);
 const [reports,setReports]=useState([]);
 const [instruction,setInstruction]=useState('');
 const [consent,setConsent]=useState(false);
 const [running,setRunning]=useState(false);
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState('');
 const [error,setError]=useState('');
 const continueRef=useRef(false);
 useEffect(()=>{
  let live=true;
  continueRef.current=false;setJobs([]);setActive('');setReports([]);setEntriesDone(0);
  if(!db||!orgId||!caseId)return()=>{live=false};
  db.from('ai_case_audit_jobs').select('id,instruction,state,total_pages,created_at')
   .eq('organization_id',orgId).eq('case_id',caseId).is('draft_run_id',null)
   .order('created_at',{ascending:false}).limit(12)
   .then(({data,error:e})=>{
     if(!live)return;
     if(e)setError('Nie można odczytać audytów: '+e.message);
     else{setJobs(data||[]);setActive(data?.[0]?.id||'');}
   });
  return()=>{live=false;continueRef.current=false};
 },[db,orgId,caseId]);
 useEffect(()=>{
  if(!active)return;
  let live=true;
  Promise.all([
   db.from('ai_case_audit_entries').select('job_id',{head:true,count:'exact'}).eq('job_id',active).eq('status','complete'),
   db.from('ai_case_audit_batches').select('id,report,page_refs,model,estimated_cost_usd,created_at')
      .eq('job_id',active).order('created_at',{ascending:true}).limit(300)
  ]).then(([done,found])=>{
   if(!live)return;
   if(done.error||found.error){setError('Nie można odczytać postępu audytu.');return;}
   setEntriesDone(done.count||0);setReports(found.data||[]);
  });
  return()=>{live=false};
 },[active,db]);
 async function refresh(jobId=active){
  if(!jobId)return;
  const [list,done,found]=await Promise.all([
   db.from('ai_case_audit_jobs').select('id,instruction,state,total_pages,created_at')
    .eq('organization_id',orgId).eq('case_id',caseId).is('draft_run_id',null)
    .order('created_at',{ascending:false}).limit(12),
   db.from('ai_case_audit_entries').select('job_id',{head:true,count:'exact'}).eq('job_id',jobId).eq('status','complete'),
   db.from('ai_case_audit_batches').select('id,report,page_refs,model,estimated_cost_usd,created_at')
     .eq('job_id',jobId).order('created_at',{ascending:true}).limit(300)
  ]);
  if(list.error||done.error||found.error)throw Error('Nie można odświeżyć raportu audytu.');
  setJobs(list.data||[]);setEntriesDone(done.count||0);setReports(found.data||[]);
 }
 async function start(){
  if(!consent||instruction.trim().length<10||busy||running)return;
  setBusy(true);setError('');setNotice('');
  try{
   const {data,error:e}=await db.rpc('ai_begin_full_case_audit',{
     p_case:caseId,p_instruction:instruction.trim(),p_consent:true
   });
   if(e)throw e;
   setActive(data);await refresh(data);
   setNotice('Utworzono plan analizy wszystkich zaindeksowanych stron. Uruchom kolejne etapy.');
  }catch(e){setError(errMessage(e));}
  finally{setBusy(false);}
 }
 async function process(){
  if(running||busy||!budgetReady||!active)return;
  continueRef.current=true;setRunning(true);setError('');setNotice('');
  try{
   // Runs in the foreground. Stop after up to 60 batches to avoid unattended
   // long-running browser tasks; user can resume without repeating completed pages.
   for(let iteration=0;iteration<60&&continueRef.current;iteration++){
    const result=await invoke(db,{action:'audit-next',id:active});
    if(result.complete){setNotice('Analiza wszystkich stron zakończona. Odczytaj i zweryfikuj raporty.');break;}
    await refresh(active);await onBudgetChange?.();
    if(iteration===59)setNotice('Przetworzono 60 partii. Kliknij Wznów, aby przejść do kolejnych stron.');
   }
  }catch(e){setError(errMessage(e));try{await refresh(active);}catch{/* status available on retry */}await onBudgetChange?.();}
  finally{continueRef.current=false;setRunning(false);}
 }
 const current=jobs.find(j=>j.id===active);
 const count=Number(current?.total_pages||0);
 const completed=count>0&&entriesDone>=count;
 const percent=count?Math.min(100,entriesDone/count*100):0;
 return <section className="ai-audit-workspace">
  <h3><ScanText size={18}/> Pełny audyt wszystkich stron akt</h3>
  <p>Analiza etapami obejmuje wszystkie zaindeksowane strony. W pilotażu treść jest przesyłana do OpenAI. Proces jest zapisywany i można go wznowić. Nie zastępuje jednak weryfikacji dowodów przez prawnika.</p>
  <div className="ai-audit-form">
   <label>Zakres i cel analizy
    <textarea rows={3} value={instruction} maxLength={2500}
     placeholder="Np. zidentyfikuj wszystkie okoliczności i dowody istotne dla odpowiedzi na pozew; odnotuj kwoty, terminy i sprzeczności w zeznaniach."
     onChange={e=>setInstruction(e.target.value)}/>
   </label>
   <label className="ai-style-toggle">
    <input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>
    Rozumiem, że treść stron i raporty będą przesyłane do OpenAI; ZDR i region UE nie są potwierdzone. Mam uprawnienie do takiego przetwarzania.
   </label>
   <button className="lx-btn" type="button" disabled={busy||running||!budgetReady||!consent||instruction.trim().length<10}
    onClick={start}><FileText size={16}/> Utwórz audyt wszystkich stron</button>
  </div>
  {!!jobs.length&&<div className="ai-audit-jobs">
    <label>Wybierz audyt
     <select disabled={running} value={active} onChange={e=>setActive(e.target.value)}>
      {jobs.map(j=><option key={j.id} value={j.id}>{new Date(j.created_at).toLocaleString('pl-PL')} — {j.instruction.slice(0,72)}</option>)}
     </select>
    </label>
    <div className="ai-audit-progress">
      <strong>Przeanalizowano {entriesDone.toLocaleString('pl-PL')} / {count.toLocaleString('pl-PL')} stron lub fragmentów</strong>
      <span>{percent.toFixed(1)}%</span>
      <div className="ai-audit-track"><div style={{width:percent+'%'}}/></div>
      <small>{completed?'Wszystkie pozycje zostały przeanalizowane w partiach.':'Każda partia zawiera najwyżej 4 strony. Wznowienie kontynuuje od niezakończonych stron.'}</small>
    </div>
    <div className="ai-editor-actions">
      <button className="lx-btn primary" type="button" disabled={busy||running||completed||!budgetReady}
        onClick={process}><Play size={15}/> {entriesDone?'Wznów analizę':'Uruchom analizę etapami'}</button>
      {running&&<button type="button" className="lx-btn" onClick={()=>{continueRef.current=false;setNotice('Zatrzymanie po zakończeniu bieżącej partii.')}}><Square size={15}/> Zatrzymaj po tej partii</button>}
      <button type="button" className="lx-btn" disabled={busy||running} onClick={()=>refresh(active).catch(e=>setError(errMessage(e)))}><RefreshCcw size={14}/> Odśwież</button>
    </div>
  </div>}
  {!!reports.length&&<div className="ai-audit-reports">
   <h4>Raporty z poszczególnych partii ({reports.length})</h4>
   {reports.map((r,i)=><details key={r.id}>
     <summary>Partia {i+1} · {r.page_refs?.length||0} stron · {new Date(r.created_at).toLocaleString('pl-PL')}</summary>
     <pre>{r.report}</pre>
     <small>Koszt API: {Number(r.estimated_cost_usd||0).toFixed(4)} USD · model {r.model}</small>
   </details>)}
  </div>}
  {!!error&&<p className="lx-error" role="alert"><AlertTriangle size={15}/> {error}</p>}
  {!!notice&&<p className="lx-success" role="status"><CheckCircle2 size={15}/> {notice}</p>}
  <p className="ai-style-note">Pełny audyt oznacza sprawdzenie wszystkich zaindeksowanych stron, a nie gwarancję znalezienia wszystkich istotnych okoliczności. Nieczytelne skany wymagają kontroli ręcznej. Analiza nie uruchamia się bez środków w portfelu AI.</p>
 </section>;
}

