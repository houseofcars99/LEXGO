import React,{useEffect,useMemo,useRef,useState} from 'react';
import { BrainCircuit, FileSearch, BookOpenCheck, Scale, PenLine, ShieldCheck, RefreshCcw, Copy, FileDown, AlertTriangle, ChevronRight, CheckCircle2, LoaderCircle, DollarSign, Pencil, Save, Archive, RotateCcw } from 'lucide-react';
import {stagesFor,MODES,summaryUsage,patchDraft,documentExport,reviewExport,finalDraft,runIntegratedWorkflow} from './aiWorkflow.mjs';
import './lexgoAI.css';
import AiDraftEditor from './AiDraftEditor.jsx';
import AiDocumentImporter from './AiDocumentImporter.jsx';
import AiFullCaseAudit from './AiFullCaseAudit.jsx';
import LegalResearchPanel from './LegalResearchPanel.jsx';

const AGENTS=[
  {id:'analyst',label:'Analityk akt',icon:FileSearch,description:'Fakty, chronologia, dowody, sprzeczności'},
  {id:'researcher',label:'Researcher prawny',icon:BookOpenCheck,description:'Przepisy i orzecznictwo do weryfikacji'},
  {id:'strategist',label:'Strateg procesowy',icon:Scale,description:'Żądania, zarzuty, warianty i ryzyka'},
  {id:'drafter',label:'Redaktor prawny',icon:PenLine,description:'Roboczy projekt pisma procesowego'},
  {id:'reviewer',label:'Kontroler jakości',icon:ShieldCheck,description:'Kontrola tez, dowodów, dat, kwot i źródeł'}
];
const TYPES=[
  ['pozew','Pozew'],['odpowiedz_na_pozew','Odpowiedź na pozew'],
  ['apelacja','Apelacja'],['zazalenie','Zażalenie'],
  ['wniosek','Wniosek'],['pismo_procesowe','Pismo procesowe'],['opinia','Opinia prawna']
];
const ISSUES={
  CASE_INDEX_INCOMPLETE:'Nie wszystkie dokumenty są poprawnie zaindeksowane. Uzupełnij indeks przed analizą.',
  CASE_INDEX_CHANGED:'Akta zmieniły się od rozpoczęcia audytu. Utwórz nowe opracowanie, aby uniknąć użycia starych ustaleń.',
  AI_FULL_AUDIT_CONTEXT_TOO_LARGE:'Raporty przekraczają pojemność jednego kontekstu. Zapisany audyt nie został utracony, lecz redakcja jest wstrzymana.',
  AUDIT_COVERAGE_INCOMPLETE:'Nie potwierdzono analizy wszystkich segmentów w partii. Ponowienie może wiązać się z dodatkowym kosztem.',
  AUDIT_BUSY:'Inna partia audytu jest jeszcze wykonywana. Poczekaj i wznów.',
  AI_AUDIT_PROGRESS_FAILED:'Nie udało się potwierdzić postępu audytu. Wznów po odświeżeniu.',
  AI_PRIVATE_RUNTIME_REQUIRED:'Zewnętrzne API AI nie jest dostępne dla tej kancelarii.',
  AI_NOT_CONFIGURED:'Zespół AI nie został jeszcze aktywowany po stronie serwera.',
  AI_BUDGET_EXHAUSTED:'Brak aktywnego budżetu AI lub wyczerpano miesięczny limit kancelarii. Skontaktuj się z administratorem lexGO w sprawie aktywacji/doładowania.',
  AI_BUDGET_CHECK_FAILED:'Nie udało się zarezerwować środków na kolejny etap. Dotychczasowy audyt i wyniki są zapisane.',
  AI_RESERVATION_ACTIVE:'Rezerwacja tej próby jest jeszcze aktywna. Nie uruchomiono kolejnego wywołania.',
  AI_STAGE_DEADLINE:'Upłynął czas przygotowania materiału przed wywołaniem modelu. Żadna nowa próba nie została opłacona. Wznów etap.',
  AI_BUDGET_SETTLE_FAILED:'Odpowiedź AI otrzymano, ale rozliczenie wymaga sprawdzenia. Rezerwacja środków pozostała w systemie.',
  AI_BUDGET_RECONCILIATION_REQUIRED:'Rozliczenie rezerwacji wymaga sprawdzenia przez operatora lexGO.',
  AI_USAGE_UNVERIFIED:'Dostawca nie zwrócił informacji o zużyciu. Rezerwacja została wstrzymana do rozliczenia.',
  AI_PRICING_UNAVAILABLE:'Brak zatwierdzonego cennika dla wybranego modelu AI.',
  AI_INSUFFICIENT_QUOTA:'Brak środków na koncie OpenAI API — doładuj konto API.',
  AI_PROVIDER_BAD_REQUEST:'Dostawca odrzucił żądanie. Sprawdź model i uprawnienia.',
  AI_MODEL_UNAVAILABLE:'Wybrany model nie jest dostępny dla tego projektu API.',
  AI_AUDIT_INCOMPLETE_RESPONSE:'Audyt nie ukończył bieżącej partii. Ukończone segmenty są zapisane. Wznów audyt; ponowienie niedokończonej partii może być płatne.',
  AI_INCOMPLETE_RESPONSE:'Model nie ukończył bieżącej części w limicie tokenów. Zapisane wcześniejsze części i audyt pozostają dostępne. Wznów tylko niedokończoną część.',
  AI_USAGE_WRITE_FAILED:'Nie udało się zapisać danych o zużyciu tokenów.',
  REVISION_HOURLY_LIMIT:'Limit bezpieczeństwa: 10 poprawek fragmentów na godzinę.',
  INVALID_REVISION_REQUEST:'Wklej dokładny fragment oryginału (30–3000 znaków) i instrukcję poprawki.',
  AI_RATE_LIMIT:'Dostawca AI ograniczył liczbę wywołań. Spróbuj ponownie później.',
  HOURLY_LIMIT_REACHED:'Limit bezpieczeństwa: maksymalnie trzy rozpoczęte opracowania na godzinę.',
  AI_PROVIDER_AUTH:'Klucz API dostawcy jest nieprawidłowy lub nie ma dostępu do modelu.',
  AI_INVALID_RESPONSE:'Agent zwrócił nieprawidłową strukturę danych. Możesz ponowić ten etap.',
  AI_TIMEOUT:'Przekroczono limit czasu odpowiedzi OpenAI. Audyt pozostaje zapisany. Poprzednia próba może być płatna i jej rezerwacja pozostanie zablokowana do rozliczenia. Wznów etap, jeśli chcesz podjąć kolejną próbę.',
  NOT_FOUND_OR_FORBIDDEN:'Brak dostępu do wskazanego opracowania.',
  AI_WORKER_INTERRUPTED:'Serwer przerwał etap. Zapisane wyniki pozostają dostępne. Wznów pracę; ewentualna wcześniejsza rezerwacja pozostaje do rozliczenia.',
  AI_STAGE_RECOVERY_WAIT:'Etap może nadal działać. Blokadę można bezpiecznie zdjąć po 10 minutach od rozpoczęcia.',
  AI_STAGE_RECOVERY_CONFLICT:'Stan opracowania uległ zmianie. Odśwież i sprawdź postęp.',
  ALREADY_RUNNING:'Ten etap już jest wykonywany.',
  AUTH_REQUIRED:'Sesja wygasła. Zaloguj się ponownie.'
};
const names=(row,run)=>stagesFor(run)[row]?.label||'Agent';
const money=v=>'$'+Number(v||0).toFixed(4);
const plNum=v=>Number(v||0).toLocaleString('pl-PL');
async function invoke(db,body){
  const {data,error}=await db.functions.invoke('lexgo-ai',{body});
  if(error||!data?.ok){
    let code=data?.error;
    if(!code&&error?.context?.json){try{code=(await error.context.json()).error;}catch{}}
    const status=error?.context?.status;
    if(status===546)code='AI_WORKER_INTERRUPTED';
    throw Error(ISSUES[code]||code||error?.message||'Nie można połączyć się z serwerem AI.');
  }
  return data;
}
const validCase=(cases,id)=>cases.some(c=>c.id===id);
function exportText(text,filename){
  const blob=new Blob([text],{type:'text/plain;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  const link=document.createElement('a');
  link.href=url;link.download=filename;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),5000);
}
export default function LexgoAIWorkspace({db,orgId,cases,userId,canManage=false}){
  const [selectedCase,setSelectedCase]=useState('');
  const [kind,setKind]=useState('pismo_procesowe');
  const [mode,setMode]=useState('standard');
  const [instructions,setInstructions]=useState('');
  const [legalDate,setLegalDate]=useState('');
  const [source,setSource]=useState('');
  const [providedRefs,setProvidedRefs]=useState('');
  const [consent,setConsent]=useState(false);
  const [config,setConfig]=useState({loading:true,configured:false,model:null});
  const [runs,setRuns]=useState([]);
  const [archivedRuns,setArchivedRuns]=useState([]);
  const [showArchive,setShowArchive]=useState(false);
  const [active,setActive]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [detail,setDetail]=useState('drafter');
  const [usage,setUsage]=useState([]);
  const [contextText,setContextText]=useState('');
  const [contextSources,setContextSources]=useState('');
  const [contextReady,setContextReady]=useState(false);
  const [revisions,setRevisions]=useState([]);
  const [approved,setApproved]=useState([]);
  const [excerpt,setExcerpt]=useState('');
  const [editNote,setEditNote]=useState('');
  const [fetching,setFetching]=useState(false);
  const [importNotice,setImportNotice]=useState('');
  const [importPending,setImportPending]=useState(false);
  const [indexedCount,setIndexedCount]=useState(0);
  const [audit,setAudit]=useState(null);
  const [flowRunning,setFlowRunning]=useState(false);
  const flowContinue=useRef(false);
  useEffect(()=>()=>{flowContinue.current=false;},[orgId,selectedCase]);

  const current=useMemo(()=>runs.find(r=>r.id===active),[runs,active]);
  const chosenCase=cases.find(c=>c.id===selectedCase);
  const stages=stagesFor(current);
  const monthly=useMemo(()=>summaryUsage(usage),[usage]);
  const budgetReady=Boolean(config.budget?.enabled&&Number(config.budget.available_micro_usd)>0);
  const budgetUSD=value=>"$"+(Number(value||0)/1000000).toFixed(2);
  const thisRunUsage=useMemo(()=>summaryUsage(usage.filter(u=>u.run_id===active)),[usage,active]);
  const applied=useMemo(()=>revisions.filter(r=>approved.includes(r.id)),[revisions,approved]);
  const revisionPreview=useMemo(()=>patchDraft(finalDraft(current),applied),[current?.responses?.drafter?.content,current?.responses?.editor?.content,applied]);

  useEffect(()=>{
    setSelectedCase(old=>validCase(cases,old)?old:(cases[0]?.id||''));
  },[orgId,cases]);
  useEffect(()=>{
    if(!orgId)return;
    let valid=true;
    setConfig({loading:true,configured:false,model:null,budget:null});
    invoke(db,{action:'status',organization_id:orgId})
      .then(data=>{
        if(!valid)return;
        setConfig({loading:false,configured:Boolean(data.configured),model:data.model||null,models:data.models||null,budget:data.budget||null});
      })
      .catch(()=>{if(valid)setConfig({loading:false,configured:false,model:null,budget:null});});
    return()=>{valid=false};
  },[db,orgId]);
  async function refreshBudget(){
    if(!orgId)return;
    try{
      const data=await invoke(db,{action:'status',organization_id:orgId});
      setConfig(old=>({...old,configured:Boolean(data.configured),model:data.model||null,models:data.models||null,budget:data.budget||null}));
    }catch{setConfig(old=>({...old,budget:null}));}
  }

  async function reload(){
    if(!selectedCase||!orgId){setRuns([]);setArchivedRuns([]);setActive('');return;}
    setFetching(true);
    try{
      const res=await db.from('ai_draft_runs').select(
        'id,organization_id,case_id,created_by,document_type,instructions,mode,workflow_version,full_case_audit,created_at,updated_at,state,next_stage,active_stage,responses,last_error_code'
      ).eq('organization_id',orgId).eq('case_id',selectedCase).is('archived_at',null)
        .order('created_at',{ascending:false}).limit(50);
      if(res.error)throw res.error;
      const archived=await db.from('ai_draft_runs').select('id,document_type,mode,workflow_version,created_at,archived_at').eq('organization_id',orgId).eq('case_id',selectedCase).not('archived_at','is',null).order('archived_at',{ascending:false}).limit(100);
      if(archived.error)throw archived.error;
      setArchivedRuns(archived.data||[]);
      setRuns(res.data||[]);
      setActive(old=>(res.data||[]).some(r=>r.id===old)?old:(res.data?.[0]?.id||''));
    }catch(e){
      setError('Błąd odczytu projektów: '+(e.message||''));
    }finally{setFetching(false);}
  }
  async function refreshUsage(){
    if(!orgId)return;
    const d=new Date();const month=new Date(Date.UTC(d.getFullYear(),d.getMonth(),1)).toISOString();
    const {data,error:e}=await db.from('ai_usage_events').select('id,run_id,stage_key,model,input_tokens,cached_input_tokens,output_tokens,reasoning_tokens,estimated_cost_usd,estimate_available').eq('organization_id',orgId).gte('created_at',month).order('created_at',{ascending:false}).limit(1000);
    if(e){setError('Nie można odczytać zużycia AI: '+e.message);return;}
    setUsage(data||[]);
  }
  async function refreshRevisions(runId=active){
    if(!runId){setRevisions([]);return;}
    const {data,error:e}=await db.from('ai_draft_revisions').select('id,original_excerpt,instruction,replacement,state,created_at').eq('run_id',runId).order('created_at',{ascending:false}).limit(40);
    if(e){setError('Nie można odczytać poprawek: '+e.message);return;}
    setRevisions(data||[]);
  }
  useEffect(()=>{
    let valid=true;setIndexedCount(0);
    if(orgId&&selectedCase)db.from('ai_case_source_documents').select('id',{count:'exact',head:true})
      .eq('organization_id',orgId).eq('case_id',selectedCase).eq('state','ready')
      .then(({count,error:e})=>{if(valid&&!e)setIndexedCount(count||0)});
    return()=>{valid=false};
  },[db,orgId,selectedCase]);
  useEffect(()=>{setError('');setMessage('');setRuns([]);setArchivedRuns([]);setShowArchive(false);setActive('');setContextText('');setContextSources('');setContextReady(false);reload();refreshUsage();
    let valid=true;
    if(orgId&&selectedCase)db.from('ai_case_context').select('context_text,cited_sources').eq('organization_id',orgId).eq('case_id',selectedCase).maybeSingle().then(({data})=>{if(valid){setContextText(data?.context_text||'');setContextSources(data?.cited_sources||'');setContextReady(!!data);}});
    return()=>{valid=false};
  },[orgId,selectedCase]);
  useEffect(()=>{setApproved([]);setExcerpt('');setEditNote('');refreshRevisions(active);},[active]);
  async function reloadAudit(runId){
    if(!runId)return;
    const job=await db.from('ai_case_audit_jobs').select('id,state,total_pages').eq('draft_run_id',runId).maybeSingle();
    if(job.error||!job.data)return;
    const [done,batches]=await Promise.all([
      db.from('ai_case_audit_entries').select('job_id',{count:'exact',head:true}).eq('job_id',job.data.id).eq('status','complete'),
      db.from('ai_case_audit_batches').select('estimated_cost_usd').eq('job_id',job.data.id)
    ]);
    if(!done.error&&!batches.error)setAudit({runId,id:job.data.id,total:job.data.total_pages,done:done.count||0,complete:job.data.state==='complete',cost:(batches.data||[]).reduce((n,b)=>n+Number(b.estimated_cost_usd||0),0)});
  }
  useEffect(()=>{setAudit(null);if(active)reloadAudit(active);},[active]);
  async function start(e){
    e.preventDefault();
    setError('');setMessage('');
    if(!chosenCase||!config.configured||!budgetReady||busy||importPending)return;
    if(!consent){setError('Potwierdź warunki testowego przetwarzania danych przez OpenAI.');return;}
    if(instructions.trim().length<10){
      setError('Podaj instrukcję (min. 10 znaków).');return;
    }
    const datedInstructions=legalDate?'Stan prawny na dzień '+legalDate+'.\n'+instructions.trim():instructions.trim();
    if(datedInstructions.length>3000){setError('Instrukcja wraz z datą stanu prawnego może mieć maks. 3000 znaków.');return;}
    setBusy(true);
    try{
      const sourceContent=source.trim().length>=30?source.trim():
        [source.trim(),indexedCount>0?'W sprawie znajdują się zaindeksowane dokumenty. Przeanalizuj wszystkie strony akt w partiach przed redakcją.':'Brak dodatkowego materiału faktycznego. Nie wymyślaj faktów; opracuj zagadnienie z polecenia.'].filter(Boolean).join('\n');
      const res=await db.from('ai_draft_runs').insert({
        organization_id:orgId,case_id:selectedCase,created_by:userId,
        workflow_version:3,full_case_audit:true,mode,document_type:kind,instructions:datedInstructions,source_text:sourceContent,
        verified_sources:providedRefs.trim(),external_processing_consent:true
      }).select('id').single();
      if(res.error)throw res.error;
      await reload();
      setActive(res.data.id);
      setDetail('drafter');
      setMessage('Nowe opracowanie zapisane. Uruchom analizę i przygotowanie pisma.');
    }catch(e){setError(e.message||'Nie udało się utworzyć opracowania.');}
    finally{setBusy(false);}
  }
  async function next(){
    if(!current||busy||importPending||!config.configured||!budgetReady)return;
    setError('');setMessage('');setBusy(true);
    const idx=current.next_stage;
    try{
      if(current.full_case_audit){
        flowContinue.current=true;setFlowRunning(true);
        const result=await runIntegratedWorkflow({
          invokeNext:()=>invoke(db,{action:'run-stage',id:current.id}),
          shouldContinue:()=>flowContinue.current,
          onStep:async response=>{
            if(response.phase==='audit'){
              if(response.audit){setAudit({...response.audit,runId:current.id});setMessage('Audyt akt: '+response.audit.done+'/'+response.audit.total+' segmentów. Koszt zapisanych partii: '+money(response.audit.cost));}
            }else{
              setDetail(response.stage||'drafter');
              const label=stages.find(s=>s.id===response.stage)?.label||response.stage;
              setMessage(response.research_in_progress?'Kwerenda publicznych źródeł — '+label+'.':response.research_ready?'Zapisano kwerendę źródeł — '+label+'.':response.part_done<response.part_total?label+' — zapisano część '+response.part_done+'/'+response.part_total+'.': 'Zakończono etap: '+label+'.');
              await reload();await refreshUsage();
            }
            await refreshBudget();
          }
        });
        setMessage(result.state==='complete'?'Analiza i przygotowanie pisma zakończone. Sprawdź projekt i źródła.':'Praca wstrzymana. Wznów to opracowanie od zapisanego etapu.');
        await reloadAudit(current.id);
        await reload();await refreshUsage();await refreshBudget();
        return;
      }
      const response=await invoke(db,{action:'run-stage',id:current.id});
      await reload();await refreshUsage();await refreshBudget();
      setDetail(stages[idx]?.id||'drafter');
      setMessage(names(idx,current)+' zakończył pracę. Szacunkowy koszt etapu: '+money(response.usage?.estimated_cost_usd)+'.');
    }catch(e){setError(e.message||'Nie udało się uruchomić agenta.');await reload();await refreshUsage();await refreshBudget();}
    finally{flowContinue.current=false;setFlowRunning(false);setBusy(false);}
  }
  async function recoverStage(){
    if(!current||busy)return;
    setBusy(true);setError('');setMessage('');
    try{await invoke(db,{action:'recover-stage',id:current.id});setMessage('Odblokowano przerwany etap. Zapisane wyniki są dostępne. Wznów analizę ręcznie.');}
    catch(e){setError(e.message||'Nie udało się odblokować etapu.');}
    finally{await reload();await refreshBudget();setBusy(false);}
  }
  async function setArchived(id,archive){
    if(!id||busy)return;
    if(archive&&!window.confirm('Przenieść opracowanie do archiwum? Zniknie z listy aktywnych. Możesz je przywrócić; historia kosztów i dokumenty pozostaną bez zmian.'))return;
    setError('');setMessage('');setBusy(true);
    try{
      const res=await db.from('ai_draft_runs').update({archived_at:archive?new Date().toISOString():null})
        .eq('id',id).eq('organization_id',orgId).eq('case_id',selectedCase).eq('created_by',userId)
        .neq('state','running').select('id').maybeSingle();
      if(res.error)throw res.error;
      if(!res.data)throw Error('Nie można zmienić opracowania. Sprawdź uprawnienia lub poczekaj na zakończenie pracy agenta.');
      if(archive)setActive('');
      await reload();setDetail('drafter');
      if(!archive)setActive(id);
      setMessage(archive?'Opracowanie przeniesione do archiwum.':'Opracowanie przywrócone.');
    }catch(e){setError(e.message||'Nie udało się zmienić archiwum.');}
    finally{setBusy(false);}
  }
  async function copyText(){
    if(!current)return;
    try{await navigator.clipboard.writeText(documentExport(current,applied));setMessage('Projekt skopiowano do schowka.');}
    catch{setError('Nie udało się skopiować. Skorzystaj z eksportu TXT.');}
  }
  const stageResults=current?.responses||{};
  const stageProgress=stageResults.__stage_progress;
  const nextIdx=current?.next_stage??0;
  async function saveContext(){
    if(!canManage||busy||!selectedCase)return;
    setError('');setBusy(true);
    try{
      const {error:e}=await db.from('ai_case_context').upsert({case_id:selectedCase,organization_id:orgId,context_text:contextText.trim(),cited_sources:contextSources.trim(),updated_by:userId,updated_at:new Date().toISOString()},{onConflict:'case_id'});
      if(e)throw e;setContextReady(true);setMessage('Zapisano opis sprawy do ponownego użycia. Nic nie wysłano do AI.');
    }catch(e){setError(e.message||'Nie udało się zapisać opisu sprawy.');}
    finally{setBusy(false);}
  }
  async function revise(e){
    e.preventDefault();if(!current||busy)return;
    setError('');setMessage('');setBusy(true);
    try{
      const result=await invoke(db,{action:'revise',id:current.id,excerpt,instruction:editNote});
      await refreshRevisions(current.id);await refreshUsage();await refreshBudget();setEditNote('');
      setMessage('Zapisano propozycję poprawki. Szacunkowy koszt: '+money(result.usage?.estimated_cost_usd)+'. Zaznacz poprawkę do podglądu.');
    }catch(e){setError(e.message||'Nie udało się poprawić fragmentu.');await refreshRevisions(current.id);await refreshUsage();await refreshBudget();}
    finally{setBusy(false);}
  }
  function selectDraftText(){
    const txt=String(window.getSelection?.()?.toString()||'').trim();
    if(txt.length>=30&&txt.length<=3000&&finalDraft(current).includes(txt)){setExcerpt(txt);setMessage('Wstawiono zaznaczenie do formularza poprawki.');}
    else setError('Zaznacz 30–3000 znaków w projekcie lub wklej fragment ręcznie.');
  }
  return <div className="ai-root">
    <div className="ai-hero">
      <div><span className="lx-overline">LEXGO LEGAL WRITER 2.0</span><h2>Analiza akt i przygotowanie pisma</h2>
        <p>Research ELI/SAOS z publicznych identyfikatorów i ogólnych zagadnień, bez wysyłania treści akt do wyszukiwarki. FAST: jeden agent · STANDARD i DEEP: Expert, Reviewer, Editor. Stare projekty pozostają dostępne.</p></div>
      <BrainCircuit size={33}/>
    </div>
    <div className="ai-warning"><AlertTriangle size={19}/>
      <div><b>{config.configured?'Pilotaż OpenAI — ZDR i region UE niepotwierdzone':'Tryb prywatny — zewnętrzne API AI niedostępne'}</b>
        <div>{config.configured?'Uruchomienie analizy przesyła treść akt i generowane raporty do OpenAI (store:false nie oznacza zerowej retencji). Możliwa retencja do 30 dni lub dłużej w wyjątkowych sytuacjach. Testuj na materiale fikcyjnym lub skutecznie zanonimizowanym; nie przesyłaj danych, których nie możesz ujawnić dostawcy. OCR działa lokalnie.':'Indeks akt i opracowania pozostają w organizacji. Analiza zewnętrzna nie jest dostępna dla tej kancelarii.'}</div>
      </div></div>
    <div className="ai-flow ai-flow-v2">
      <div className="ai-agent"><PenLine size={20}/><b>Legal Expert</b><small>Analiza prawna i przygotowanie projektu</small></div>
      <div className="ai-agent"><ShieldCheck size={20}/><b>Legal Reviewer</b><small>Niezależna kontrola w trybach STANDARD i DEEP</small></div>
      <div className="ai-agent"><PenLine size={20}/><b>Legal Editor</b><small>Spójna wersja po recenzji</small></div>
      <div className="ai-agent"><DollarSign size={20}/><b>Zużycie i koszty</b><small>Tokeny każdego etapu i szacunkowe USD</small></div>
    </div>
    <div className="ai-config">
      <div><b>LEXGO AI · dynamiczne modele</b><p>{config.loading?'Sprawdzanie dostępności…':config.configured?
      'Skonfigurowano. FAST: '+(config.models?.fast||'—')+' · STANDARD: '+(config.models?.standard||config.model)+' · DEEP: '+(config.models?.deep||'—'):
      'Zewnętrzne modele nie są dostępne dla tej kancelarii.'}</p></div>
      <span className={config.configured?'ai-dot good':'ai-dot'}>{config.configured?'Skonfigurowano':'Tryb prywatny'}</span>
    </div>
    <div className="ai-costline"><DollarSign size={17}/><div><b>Budżet kosztowy kancelarii: {budgetUSD(config.budget?.available_micro_usd)}</b>
      <small>Limit miesięczny: {budgetUSD(config.budget?.monthly_limit_micro_usd)} · {config.budget?.enabled?'Aktywny':'Nieaktywny'} · Wspólny dla zespołu. Każde wywołanie wymaga wcześniejszej rezerwacji na serwerze.</small>
      {!budgetReady&&<small>Brak aktywnych środków. Praca agentów jest zablokowana do czasu przyznania opłaconego budżetu przez operatora lexGO.</small>}
    </div><button className="lx-btn small" type="button" onClick={refreshBudget} disabled={busy}>Odśwież saldo</button></div>
    <div className="ai-costline"><DollarSign size={17}/><div><b>Szacunkowy koszt API w bieżącym miesiącu (widoczne sprawy): {money(monthly.usd)}</b><small>{plNum(monthly.input)} tokenów wejścia · {plNum(monthly.cached)} z cache · {plNum(monthly.output)} wyjścia · {monthly.count} wywołań. Raport orientacyjny; limity egzekwowane są na serwerze.</small></div></div>
    <div className="ai-columns">
      <section className="ai-panel">
        <h3>Nowe opracowanie</h3>
        <form className="ai-form" onSubmit={start}>
          <label>Sprawa<select value={selectedCase} disabled={busy||importPending} onChange={e=>{setSelectedCase(e.target.value);setDetail('drafter');}} required>
            {!cases.length&&<option value="">Brak przydzielonych spraw</option>}
            {cases.map(c=><option key={c.id} value={c.id}>{c.case_number||c.title} · {c.title}</option>)}
          </select></label>
          <label>Rodzaj pisma<select value={kind} onChange={e=>setKind(e.target.value)}>
            {TYPES.map(([key,label])=><option key={key} value={key}>{label}</option>)}
          </select></label>
          <div className="ai-modes">{MODES.map(m=><button type="button" className={"ai-mode "+(mode===m.id?"selected":"")} key={m.id} onClick={()=>setMode(m.id)}><b>{m.title}</b><small>{m.subtitle}</small></button>)}</div>
          <label>Stan prawny na dzień (opcjonalnie)<input type="date" value={legalDate} onChange={e=>setLegalDate(e.target.value)}/><small>Bez daty: stan prawny na dzień analizy. Nie jest to automatycznie data zdarzenia w sprawie.</small></label>
          <label>Cel i instrukcje<textarea rows={3} maxLength={legalDate?2960:3000} value={instructions} onChange={e=>setInstructions(e.target.value)}
            placeholder="Np. sporządź zażalenie na postanowienie o zabezpieczeniu, wskaż brak uprawdopodobnienia roszczenia…" required/></label>
          <label>Dodatkowe fakty i instrukcje (opcjonalnie)<textarea rows={7} maxLength={120000} value={source} onChange={e=>setSource(e.target.value)}
            placeholder="Wklej dodatkowe ustalenia, stanowisko klienta lub istotne informacje niewynikające z dokumentów. Akta indeksowane są oddzielnie poniżej."/></label>
          <AiDocumentImporter db={db} orgId={orgId} caseId={selectedCase}
            disabled={busy} onPendingChange={setImportPending} onIndexed={async()=>{
              const result=await db.from('ai_case_source_documents').select('id',{count:'exact',head:true})
                .eq('organization_id',orgId).eq('case_id',selectedCase).eq('state','ready');
              setIndexedCount(result.count||0);
              setImportNotice('Indeks akt zaktualizowany. Nowe opracowanie obejmie pełny audyt wszystkich stron.');
            }}/>
          {importPending&&<p className="ai-importer-note">Przed rozpoczęciem analizy zaindeksuj wszystkie pliki z kolejki.</p>}
          {importNotice&&<p className="ai-importer-note" role="status">{importNotice}</p>}
          <label>Dodatkowe źródła prawne (opcjonalne; research automatyczny)<textarea rows={2} maxLength={4000} value={providedRefs} onChange={e=>setProvidedRefs(e.target.value)}
            placeholder="Np. link do ELI, fragment przepisu lub sygnatura, którą prawnik sam zweryfikował."/></label>
          <p>Jedno opracowanie: pełny audyt zaindeksowanych akt, research prawny, a następnie redakcja i kontrola zgodnie z wybranym trybem.</p>
          <label className="ai-consent"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>
            <span>Rozumiem, że po uruchomieniu tego zadania tekst akt i raporty zostaną przekazane do OpenAI bez potwierdzonego ZDR i regionu UE; mam uprawnienie do takiego przetwarzania.</span></label>
          <button className="lx-btn primary" disabled={busy||importPending||!config.configured||!budgetReady||!cases.length||!consent}>
            {busy?'Zapisywanie…':'Utwórz projekt AI'}<ChevronRight size={16}/>
          </button>
        </form>
        <details><summary>Oddzielny audyt akt (opcjonalny)</summary><AiFullCaseAudit db={db} orgId={orgId} caseId={selectedCase}
          budgetReady={budgetReady&&config.configured&&!busy&&!importPending} onBudgetChange={refreshBudget}/></details>
        <LegalResearchPanel db={db} orgId={orgId} run={current} onAddSource={reference=>{
          setProvidedRefs(old=>old.includes(reference)?old:[old,reference].filter(Boolean).join('\n').slice(0,4000));
          setMessage('Dodano źródło do pola materiału referencyjnego. Zweryfikuj samodzielnie jego treść i aktualność.');
        }}/>
        <div className="ai-casebox"><h3><Save size={16}/> Opis sprawy do ponownego użycia</h3>
          <p>Ręcznie zatwierdzony materiał, przechowywany przy sprawie. Nie jest automatycznie wysyłany do AI.</p>
          {canManage?<>
            <textarea rows={5} maxLength={20000} value={contextText} onChange={e=>setContextText(e.target.value)} placeholder="Wspólny opis sprawy do wykorzystania w kolejnych pismach."/>
            <textarea rows={2} maxLength={4000} value={contextSources} onChange={e=>setContextSources(e.target.value)} placeholder="Źródła i dowody (do weryfikacji)"/>
            <button type="button" className="lx-btn" disabled={busy||contextText.trim().length<30} onClick={saveContext}><Save size={15}/> Zapisz opis</button>
          </>:<p>Opis sprawy może edytować administrator kancelarii.</p>}
          {contextReady&&<button type="button" className="lx-btn" onClick={()=>{setSource(contextText);setProvidedRefs(contextSources);setMessage("Wstawiono opis do formularza. Sprawdź go przed uruchomieniem AI.");}}><Copy size={15}/> Użyj w nowym projekcie</button>}
        </div>
      </section>
      <section className="ai-panel">
        <div className="ai-panelhead"><h3>Projekty i agenci</h3><button className="lx-btn" disabled={fetching||busy} onClick={reload}><RefreshCcw size={15}/></button></div>
        {!!error&&<p className="lx-error" role="alert">{error}</p>}
        {!!message&&<p className="lx-success" role="status">{message}</p>}
        {!!runs.length&&<label className="ai-run-label">Zapisane opracowania
          <select value={active} disabled={busy} onChange={e=>{setActive(e.target.value);setDetail('drafter');}}>
            {runs.map(r=><option key={r.id} value={r.id}>{Number(r.workflow_version||1)===1?'LEGACY · ':((r.mode||'standard').toUpperCase()+' · ')}{TYPES.find(t=>t[0]===r.document_type)?.[1]||r.document_type} · {new Date(r.created_at).toLocaleString('pl-PL')}</option>)}
          </select></label>}
        <div className="ai-export">
          {current&&<button type="button" className="lx-btn" disabled={busy||fetching||current.state==='running'} onClick={()=>setArchived(current.id,true)}><Archive size={16}/> Usuń z listy (archiwizuj)</button>}
          <button type="button" className="lx-btn" disabled={busy||fetching} onClick={()=>setShowArchive(v=>!v)}><Archive size={15}/> {showArchive?'Ukryj archiwum':'Archiwum'} ({archivedRuns.length})</button>
        </div>
        {showArchive&&<div className="ai-issues">
          <b>Archiwum opracowań</b>
          {!archivedRuns.length&&<p>Brak zarchiwizowanych opracowań.</p>}
          {archivedRuns.map(r=><div className="ai-costrow" key={r.id}>
            <span>{TYPES.find(t=>t[0]===r.document_type)?.[1]||r.document_type} · {new Date(r.created_at).toLocaleString('pl-PL')}</span>
            <button type="button" className="lx-btn" disabled={busy} onClick={()=>setArchived(r.id,false)}><RotateCcw size={14}/> Przywróć</button>
          </div>)}
        </div>}
        {!current?<div className="ai-empty">Nie ma jeszcze opracowania w tej sprawie. Wypełnij formularz po lewej stronie.</div>:<>
          <div className="ai-runstate"><span>{current.state==='complete'?'Etapy ukończone ('+stages.length+'/'+stages.length+')':'Etap '+Math.min(nextIdx+1,stages.length)+'/'+stages.length}</span>
            <b>{current.state==='running'?'W trakcie':current.state==='error'?'Błąd etapu':current.state==='complete'?'Projekt do akceptacji':'Gotowy do uruchomienia'}</b></div>
          {current.full_case_audit&&<div className="ai-costline"><FileSearch size={17}/><div><b>Pełny audyt akt {audit?.runId===current.id?('· '+audit.done+'/'+audit.total+' segmentów'):''}</b><small>{audit?.runId===current.id?(audit.complete?'Zakończony — raporty wykorzystane przy redakcji.':'Wznawialny audyt wszystkich segmentów.'): 'Jeżeli sprawa zawiera zaindeksowane dokumenty, audyt poprzedzi redakcję.'}</small>{audit?.runId===current.id&&<small>Koszt zapisanych partii: {money(audit.cost)}</small>}</div></div>}
          <div className="ai-agentlist">{stages.map((a,i)=>{
            const finished=!!stageResults[a.id];
            return <button className={'ai-step '+(detail===a.id?'selected':'')} key={a.id}
              onClick={()=>setDetail(a.id)} disabled={i>nextIdx&&!finished}>
              <span className={finished?'ai-status done':'ai-status'}>{finished?<CheckCircle2 size={17}/>:i+1}</span>
              <span><b>{a.label}</b><small>{finished?'Gotowe — zobacz wynik':i===nextIdx?(stageProgress?.role===a.id?'Zapisano '+stageProgress.parts.length+'/'+stageProgress.total+' części':'Następny etap'):'Oczekuje'}</small></span>
            </button>;
          })}</div>
          {current.state!=='complete'&&<button className="lx-btn primary ai-runbutton" disabled={busy||importPending||!config.configured||!budgetReady||current.state==='running'} onClick={next}>
            {busy?<LoaderCircle size={17}/>:<BrainCircuit size={17}/>}
            {busy?'Praca w toku…':current.full_case_audit?(audit?.runId===current.id||nextIdx>0?'Wznów analizę i przygotowanie pisma':'Uruchom analizę i przygotowanie pisma'):current.state==='error'?'Ponów: '+names(nextIdx,current):'Uruchom: '+names(nextIdx,current)}
          </button>}
          {current.state==='running'&&!flowRunning&&!busy&&<button type="button" className="lx-btn" onClick={recoverStage}>Odblokuj przerwany etap (po 10 minutach)</button>}
          {flowRunning&&<button type="button" className="lx-btn" onClick={()=>{flowContinue.current=false;setMessage("Zatrzymanie po zakończeniu bieżącego wywołania…");}}>Wstrzymaj po obecnym etapie</button>}
          {current.last_error_code&&<p className="lx-error">{ISSUES[current.last_error_code]||current.last_error_code}</p>}
          <div className="ai-output">
            <h3>{stages.find(a=>a.id===detail)?.label||'Wynik'}</h3>
            {stageResults[detail]?<>
              <h4>{stageResults[detail].heading}</h4>
              <pre>{stageResults[detail].content}</pre>
              {Array.isArray(stageResults[detail].public_sources)&&<div className="ai-issues">
                <b>Automatycznie sprawdzone źródła · {stageResults[detail].public_sources.length}</b>
                {stageResults[detail].research_temporal?.asOf&&<p>Poszukiwany stan prawny: {stageResults[detail].research_temporal.asOf}</p>}
                {stageResults[detail].public_sources.map(r=><details key={r.kind+'-'+r.id} className="ai-legal-result">
                  <summary>{r.kind} · {r.title} · {r.level==='text'?'odczyt fragmentów':'metadane'}</summary>
                  <p>{r.note} {r.legalStatusDate?'Stan publikacji: '+r.legalStatusDate+'.':''}</p>
                  <a href={r.url} target="_blank" rel="noopener noreferrer">Otwórz publikację</a>
                  {r.textUrl&&<p><a href={r.textUrl} target="_blank" rel="noopener noreferrer">Tekst źródłowy</a></p>}
                  {r.asOf&&<p>Stan poszukiwany: {r.asOf}{r.editorialDate?' · tekst ujednolicony z '+r.editorialDate:''}{r.baselineDate?' · punkt wyjścia '+r.baselineDate:''}</p>}
                  {r.temporalReview&&<p>Historia zmian: {r.temporalReview.amendmentsListed??'brak danych'} · niepełny odczyt: {r.temporalReview.notFullyScanned??'brak danych'} · pominięte: {r.temporalReview.amendmentsOmitted??'brak danych'}. {r.temporalReview.status==='sources_reviewed'?'Źródła odczytane; zastosowanie czasowe wymaga oceny.':'Stan prawny wymaga dodatkowego sprawdzenia.'}</p>}
                  {r.temporalReview?.editorialCoverage==='no_later_effective_date_listed'&&<p>ELI nie wskazuje późniejszej daty wejścia zmiany w życie pomiędzy datą tekstu ujednoliconego a datą badania. Nie wyklucza to przepisów przejściowych.</p>}
                  {!!r.versionCandidates?.length&&<div>{r.versionCandidates.map((v,i)=><div key={i}><b>Potencjalne nowe brzmienie art. {v.article} · {v.date} — wymaga weryfikacji zakresu i przepisów przejściowych</b><p><a href={v.url} target="_blank" rel="noopener noreferrer">{v.amendmentId}</a></p><pre>{v.text}</pre></div>)}</div>}
                  {!!r.amendments?.length&&<div>{r.amendments.map(a=><details key={a.id} className="ai-legal-result">
                    <summary>{a.id} · {a.title||'akt zmieniający'}</summary>
                    <p>Ogłoszenie: {a.publishedDate||'nieustalone'} · data zmiany aktu: {a.actEffectiveDate||a.effectiveDates?.join(', ')||'nieustalona'} · ogólne wejście w życie: {a.generalEntryIntoForce||'nieustalone'}</p>
                    <p>{({effective_by_date:'Data zmiany nie późniejsza niż data badania',not_yet_effective:'Data zmiany późniejsza niż data badania',published_after_date:'Ogłoszony po dacie badania',multiple_effective_dates:'Kilka dat zmian',unknown:'Data zmiany nieustalona'})[a.timing]||'Do weryfikacji'} · {a.scanStatus==='full_text_scanned'?'odczyt wszystkich stron':a.scanStatus==='partial_text_scanned'?'odczyt części stron':'brak pełnego odczytu'}</p>
                    <a href={a.url} target="_blank" rel="noopener noreferrer">Otwórz nowelizację</a>
                    {a.textUrl&&<p><a href={a.textUrl} target="_blank" rel="noopener noreferrer">Tekst nowelizacji</a></p>}
                    {a.changes?.map((e,i)=><div key={'c'+i}><b>Wzmianka dotycząca art. {e.article}</b><pre>{e.text}</pre></div>)}
                    {a.transitions?.map((e,i)=><div key={'t'+i}><b>Przepis przejściowy — fragment</b><pre>{e.text}</pre></div>)}
                    {a.entryRules?.map((e,i)=><div key={'e'+i}><b>Wejście w życie — fragment</b><pre>{e.text}</pre></div>)}
                  </details>)}</div>}

                  {r.excerpts?.map((e,i)=><div key={i}><b>{e.article?'Art. '+e.article:'Fragment orzeczenia'}{e.partial?' · fragment':''}</b><pre>{e.text}</pre></div>)}
                  <small>Pobrano: {new Date(r.checkedAt).toLocaleString('pl-PL')}</small>
                </details>)}
                {stageResults[detail].research_notes?.map((n,i)=><p key={i}>• {n}</p>)}
                <p>Potwierdzenie publikacji lub odczyt fragmentu nie gwarantuje aktualności ani prawidłowej interpretacji.</p>
              </div>}
              {stageResults[detail].issues?.length>0&&<div className="ai-issues"><b>Uwagi i ryzyka</b>{stageResults[detail].issues.map((issue,i)=><p key={i}>• {issue}</p>)}</div>}
              {stageResults[detail].required_verification?.length>0&&<div className="ai-issues"><b>Do weryfikacji przez prawnika</b>{stageResults[detail].required_verification.map((issue,i)=><p key={i}>• {issue}</p>)}</div>}
            </>:stageProgress?.role===detail?<><p>Robocze części zapisane: {stageProgress.parts.length}/{stageProgress.total}. Etap nie jest jeszcze ukończony.</p>{stageProgress.parts.map((part,i)=><div key={i}><h4>Część {i+1} · {part.heading}</h4><pre>{part.content}</pre></div>)}</>:<p className="ai-empty">Brak zapisanego wyniku etapu.</p>}
          </div>
          <div className="ai-costbox">
            <b>Zużycie opracowania: {money(thisRunUsage.usd+(audit?.runId===current.id?audit.cost:0))}</b>
            <small>{plNum(thisRunUsage.input)} tokenów wejścia · {plNum(thisRunUsage.cached)} cache · {plNum(thisRunUsage.output)} wyjścia ({plNum(thisRunUsage.reasoning)} rozumowania).</small>
            {usage.filter(u=>u.run_id===current.id).map(u=><div className="ai-costrow" key={u.id}><span>{u.stage_key} · {u.model}</span><b>{money(u.estimated_cost_usd)}</b></div>)}
            <small>Szacunkowe koszty standardowego API, nie faktura. Wywołania sprzed aktualizacji nie mają pomiaru.</small>
          </div>
          {stageResults.drafter&&<>
            {current.state==='complete'&&<div className="ai-revision">
              <h3><Pencil size={16}/> Popraw tylko fragment projektu</h3>
              <p>Zaznacz tekst w projekcie powyżej albo wklej dokładny fragment. AI zmieni wyłącznie ten fragment, bez ponownego generowania całego pisma.</p>
              <button type="button" className="lx-btn" onClick={selectDraftText} disabled={busy}>Użyj zaznaczenia z projektu</button>
              <form className="ai-form" onSubmit={revise}>
                <label>Oryginalny fragment<textarea rows={4} maxLength={3000} value={excerpt} onChange={e=>setExcerpt(e.target.value)} required/></label>
                <label>Polecenie poprawki<textarea rows={3} maxLength={1500} value={editNote} onChange={e=>setEditNote(e.target.value)} placeholder="Np. rozwiń zarzut nieuprawdopodobnienia roszczenia bez dodawania nowych faktów." required/></label>
                <button type="submit" className="lx-btn primary" disabled={busy||!config.configured||!budgetReady||excerpt.trim().length<30||editNote.trim().length<10}><Pencil size={15}/> {busy?'Przetwarzanie…':'Zaproponuj zmianę fragmentu'}</button>
              </form>
              {revisions.filter(r=>r.state==='complete').map(r=><label className="ai-revisionitem" key={r.id}>
                <input type="checkbox" checked={approved.includes(r.id)} onChange={e=>setApproved(old=>e.target.checked?[...old,r.id]:old.filter(x=>x!==r.id))}/>
                <span><b>Uwzględnij w podglądzie: {r.instruction}</b><small>{r.replacement}</small></span>
              </label>)}
              {!!approved.length&&<div className="ai-issues">
                <b>Projekt po poprawkach: zastosowano {revisionPreview.applied.length}, pominięto {revisionPreview.skipped.length}</b>
                <pre>{revisionPreview.text}</pre>
                <p>Kontroler sprawdzał oryginalną wersję. Poprawiona wersja wymaga ponownego przeglądu przez prawnika.</p>
              </div>}
            </div>}
            <div className="ai-export">
              <button className="lx-btn" onClick={copyText}><Copy size={15}/> Kopiuj projekt</button>
              <button className="lx-btn" onClick={()=>exportText(documentExport(current,applied),'lexgo-projekt-pisma.txt')}><FileDown size={15}/> Eksport pisma TXT</button>
              <button className="lx-btn" onClick={()=>exportText(reviewExport(current,applied),'lexgo-raport-wewnetrzny.txt')}><FileDown size={15}/> Raport wewnętrzny TXT</button>
            </div>
          </>}
        </>}
      </section>
    </div>
    <AiDraftEditor db={db} orgId={orgId} userId={userId} run={current}/>
    <p className="ai-footnote">Zgodnie z zasadą human-in-the-loop żadna odpowiedź nie jest automatycznie podpisywana, publikowana ani wysyłana do sądu. Źródła i końcowy projekt wymagają niezależnej kontroli prawnika.</p>
  </div>;
}

