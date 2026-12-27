import React,{useEffect,useMemo,useState} from 'react';
import { BrainCircuit, FileSearch, BookOpenCheck, Scale, PenLine, ShieldCheck, RefreshCcw, Copy, FileDown, AlertTriangle, ChevronRight, CheckCircle2, LoaderCircle, DollarSign, Pencil, Save } from 'lucide-react';
import {stagesFor,MODES,summaryUsage,patchDraft,draftExport} from './aiWorkflow.mjs';
import './lexgoAI.css';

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
  AI_NOT_CONFIGURED:'Zespół AI nie został jeszcze aktywowany po stronie serwera.',
  AI_BUDGET_EXHAUSTED:'Brak aktywnego budżetu AI lub wyczerpano miesięczny limit kancelarii. Skontaktuj się z administratorem lexGO w sprawie aktywacji/doładowania.',
  AI_BUDGET_CHECK_FAILED:'Nie udało się potwierdzić dostępności budżetu AI. Żaden agent nie został uruchomiony.',
  AI_BUDGET_SETTLE_FAILED:'Odpowiedź AI otrzymano, ale rozliczenie wymaga sprawdzenia. Rezerwacja środków pozostała w systemie.',
  AI_BUDGET_RECONCILIATION_REQUIRED:'Rozliczenie rezerwacji wymaga sprawdzenia przez operatora lexGO.',
  AI_USAGE_UNVERIFIED:'Dostawca nie zwrócił informacji o zużyciu. Rezerwacja została wstrzymana do rozliczenia.',
  AI_PRICING_UNAVAILABLE:'Brak zatwierdzonego cennika dla wybranego modelu AI.',
  AI_INSUFFICIENT_QUOTA:'Brak środków na koncie OpenAI API — doładuj konto API.',
  AI_PROVIDER_BAD_REQUEST:'Dostawca odrzucił żądanie. Sprawdź model i uprawnienia.',
  AI_MODEL_UNAVAILABLE:'Wybrany model nie jest dostępny dla tego projektu API.',
  AI_INCOMPLETE_RESPONSE:'Odpowiedź modelu nie została ukończona w limicie tokenów.',
  AI_USAGE_WRITE_FAILED:'Nie udało się zapisać danych o zużyciu tokenów.',
  REVISION_HOURLY_LIMIT:'Limit bezpieczeństwa: 10 poprawek fragmentów na godzinę.',
  INVALID_REVISION_REQUEST:'Wklej dokładny fragment oryginału (30–3000 znaków) i instrukcję poprawki.',
  AI_RATE_LIMIT:'Dostawca AI ograniczył liczbę wywołań. Spróbuj ponownie później.',
  HOURLY_LIMIT_REACHED:'Limit bezpieczeństwa: maksymalnie trzy rozpoczęte opracowania na godzinę.',
  AI_PROVIDER_AUTH:'Klucz API dostawcy jest nieprawidłowy lub nie ma dostępu do modelu.',
  AI_INVALID_RESPONSE:'Agent zwrócił nieprawidłową strukturę danych. Możesz ponowić ten etap.',
  AI_TIMEOUT:'Przekroczono limit czasu odpowiedzi. Spróbuj ponownie.',
  NOT_FOUND_OR_FORBIDDEN:'Brak dostępu do wskazanego opracowania.',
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
function plainText(run) {
  const header='LEXGO AI — PROJEKT ROBOCZY DO WERYFIKACJI PRZEZ PRAWNIKA\n\n';
  const main=run.responses?.drafter?.content||'Nie utworzono jeszcze projektu.';
  const check=run.responses?.reviewer;
  return header+main+(check?'\n\n=== KONTROLA JAKOŚCI ===\n'+check.content+
    '\n\nSPRAWY DO WERYFIKACJI:\n'+check.required_verification.map(x=>'- '+x).join('\n'):'');
}
export default function LexgoAIWorkspace({db,orgId,cases,userId,canManage=false}){
  const [selectedCase,setSelectedCase]=useState('');
  const [kind,setKind]=useState('pismo_procesowe');
  const [mode,setMode]=useState('standard');
  const [instructions,setInstructions]=useState('');
  const [source,setSource]=useState('');
  const [providedRefs,setProvidedRefs]=useState('');
  const [consent,setConsent]=useState(false);
  const [config,setConfig]=useState({loading:true,configured:false,model:null});
  const [runs,setRuns]=useState([]);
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
  const current=useMemo(()=>runs.find(r=>r.id===active),[runs,active]);
  const chosenCase=cases.find(c=>c.id===selectedCase);
  const stages=stagesFor(current);
  const monthly=useMemo(()=>summaryUsage(usage),[usage]);
  const budgetReady=Boolean(config.budget?.enabled&&Number(config.budget.available_micro_usd)>0);
  const budgetUSD=value=>'
  const thisRunUsage=useMemo(()=>summaryUsage(usage.filter(u=>u.run_id===active)),[usage,active]);
  const applied=useMemo(()=>revisions.filter(r=>approved.includes(r.id)),[revisions,approved]);
  const revisionPreview=useMemo(()=>patchDraft(current?.responses?.drafter?.content||'',applied),[current?.responses?.drafter?.content,applied]);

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
      setConfig(old=>({...old,budget:data.budget||null}));
    }catch{setConfig(old=>({...old,budget:null}));}
  }

  async function reload(){
    if(!selectedCase||!orgId){setRuns([]);setActive('');return;}
    setFetching(true);
    try{
      const res=await db.from('ai_draft_runs').select(
        'id,organization_id,case_id,created_by,document_type,instructions,mode,workflow_version,created_at,state,next_stage,active_stage,responses,last_error_code'
      ).eq('organization_id',orgId).eq('case_id',selectedCase)
        .order('created_at',{ascending:false}).limit(20);
      if(res.error)throw res.error;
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
  useEffect(()=>{setError('');setMessage('');setRuns([]);setActive('');setContextText('');setContextSources('');setContextReady(false);reload();refreshUsage();
    let valid=true;
    if(orgId&&selectedCase)db.from('ai_case_context').select('context_text,cited_sources').eq('organization_id',orgId).eq('case_id',selectedCase).maybeSingle().then(({data})=>{if(valid){setContextText(data?.context_text||'');setContextSources(data?.cited_sources||'');setContextReady(!!data);}});
    return()=>{valid=false};
  },[orgId,selectedCase]);
  useEffect(()=>{setApproved([]);setExcerpt('');setEditNote('');refreshRevisions(active);},[active]);
  async function start(e){
    e.preventDefault();
    setError('');setMessage('');
    if(!chosenCase||!config.configured||!budgetReady||busy)return;
    if(!consent){setError('Wymagana jest świadoma zgoda na przesłanie podanego materiału do zewnętrznego API.');return;}
    if(instructions.trim().length<10||source.trim().length<30){
      setError('Podaj instrukcję (min. 10 znaków) i opis materiału (min. 30 znaków).');return;
    }
    setBusy(true);
    try{
      const res=await db.from('ai_draft_runs').insert({
        organization_id:orgId,case_id:selectedCase,created_by:userId,
        workflow_version:2,mode,document_type:kind,instructions:instructions.trim(),source_text:source.trim(),
        verified_sources:providedRefs.trim(),external_processing_consent:true
      }).select('id').single();
      if(res.error)throw res.error;
      await reload();
      setActive(res.data.id);
      setDetail('drafter');
      setMessage('Nowe opracowanie zapisane. Uruchom Legal Expert.');
    }catch(e){setError(e.message||'Nie udało się utworzyć opracowania.');}
    finally{setBusy(false);}
  }
  async function next(){
    if(!current||busy||!config.configured||!budgetReady)return;
    setError('');setMessage('');setBusy(true);
    const idx=current.next_stage;
    try{
      const response=await invoke(db,{action:'run-stage',id:current.id});
      await reload();await refreshUsage();await refreshBudget();
      setDetail(stages[idx]?.id||'drafter');
      setMessage(names(idx,current)+' zakończył pracę. Szacunkowy koszt etapu: '+money(response.usage?.estimated_cost_usd)+'.');
    }catch(e){setError(e.message||'Nie udało się uruchomić agenta.');await reload();await refreshUsage();await refreshBudget();}
    finally{setBusy(false);}
  }
  async function copyText(){
    if(!current)return;
    try{await navigator.clipboard.writeText(draftExport(current,applied));setMessage('Projekt skopiowano do schowka.');}
    catch{setError('Nie udało się skopiować. Skorzystaj z eksportu TXT.');}
  }
  const stageResults=current?.responses||{};
  const nextIdx=current?.next_stage??0;
  async function saveContext(){
    if(!canManage||busy||!selectedCase)return;
    setError('');setBusy(true);
    try{
      const {error:e}=await db.from('ai_case_context').upsert({case_id:selectedCase,organization_id:orgId,context_text:contextText.trim(),cited_sources:contextSources.trim(),updated_by:userId,updated_at:new Date().toISOString()},{onConflict:'case_id'});
      if(e)throw e;setContextReady(true);setMessage('Zapisano fikcyjny opis sprawy do ponownego użycia. Nic nie wysłano do AI.');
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
    if(txt.length>=30&&txt.length<=3000&&current?.responses?.drafter?.content?.includes(txt)){setExcerpt(txt);setMessage('Wstawiono zaznaczenie do formularza poprawki.');}
    else setError('Zaznacz 30–3000 znaków w projekcie lub wklej fragment ręcznie.');
  }
  return <div className="ai-root">
    <div className="ai-hero">
      <div><span className="lx-overline">LEXGO LEGAL WRITER 2.0</span><h2>Dwa agenty. Trzy tryby. Kontrola kosztów.</h2>
        <p>FAST: jedno wywołanie · STANDARD: autor i recenzent · DEEP: pełniejsza analiza i recenzja. Stare projekty pozostają dostępne.</p></div>
      <BrainCircuit size={33}/>
    </div>
    <div className="ai-warning"><AlertTriangle size={19}/>
      <div><b>Wersja Alpha — wyłącznie fikcyjne kazusy.</b>
        <div>Nie umieszczaj rzeczywistych akt ani danych klientów. Dokumenty ze spraw nie są automatycznie przekazywane do AI. Research prawny nie jest jeszcze połączony z ELI, SAOS ani bazami orzeczeń; nie traktuj wygenerowanych źródeł jako zweryfikowanych.</div>
      </div></div>
    <div className="ai-flow ai-flow-v2">
      <div className="ai-agent"><PenLine size={20}/><b>Legal Expert</b><small>Analiza prawna i przygotowanie projektu</small></div>
      <div className="ai-agent"><ShieldCheck size={20}/><b>Legal Reviewer</b><small>Niezależna kontrola w trybach STANDARD i DEEP</small></div>
      <div className="ai-agent"><DollarSign size={20}/><b>Zużycie i koszty</b><small>Tokeny każdego etapu i szacunkowe USD</small></div>
    </div>
    <div className="ai-config">
      <div><b>LEXGO AI · dynamiczne modele</b><p>{config.loading?'Sprawdzanie dostępności…':config.configured?
      'Skonfigurowano. FAST: '+(config.models?.fast||'—')+' · STANDARD: '+(config.models?.standard||config.model)+' · DEEP: '+(config.models?.deep||'—'):
      'Zewnętrzny model nie został jeszcze włączony w ustawieniach serwera.'}</p></div>
      <span className={config.configured?'ai-dot good':'ai-dot'}>{config.configured?'Skonfigurowano':'Wymagana konfiguracja'}</span>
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
          <label>Sprawa<select value={selectedCase} onChange={e=>{setSelectedCase(e.target.value);setDetail('drafter');}} required>
            {!cases.length&&<option value="">Brak przydzielonych spraw</option>}
            {cases.map(c=><option key={c.id} value={c.id}>{c.case_number||c.title} · {c.title}</option>)}
          </select></label>
          <label>Rodzaj pisma<select value={kind} onChange={e=>setKind(e.target.value)}>
            {TYPES.map(([key,label])=><option key={key} value={key}>{label}</option>)}
          </select></label>
          <div className="ai-modes">{MODES.map(m=><button type="button" className={"ai-mode "+(mode===m.id?"selected":"")} key={m.id} onClick={()=>setMode(m.id)}><b>{m.title}</b><small>{m.subtitle}</small></button>)}</div>
          <label>Cel i instrukcje<textarea rows={3} maxLength={3000} value={instructions} onChange={e=>setInstructions(e.target.value)}
            placeholder="Np. sporządź zażalenie na postanowienie o zabezpieczeniu, wskaż brak uprawdopodobnienia roszczenia…" required/></label>
          <label>Stan faktyczny i materiał testowy<textarea rows={8} maxLength={20000} value={source} onChange={e=>setSource(e.target.value)}
            placeholder="Wklej wyłącznie fikcyjne fakty, opis dowodów, chronologię, żądania drugiej strony i znane ograniczenia." required/></label>
          <label>Podane źródła prawne (opcjonalnie; niezweryfikowane)<textarea rows={2} maxLength={4000} value={providedRefs} onChange={e=>setProvidedRefs(e.target.value)}
            placeholder="Np. link do ELI, fragment przepisu lub sygnatura, którą prawnik sam zweryfikował."/></label>
          <label className="ai-consent"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>
            <span>Potwierdzam, że materiał jest fikcyjny i świadomie wyrażam zgodę na jego przekazanie do zewnętrznego API w celu wygenerowania tego opracowania.</span></label>
          <button className="lx-btn primary" disabled={busy||!config.configured||!budgetReady||!cases.length||!consent}>
            {busy?'Zapisywanie…':'Utwórz projekt AI'}<ChevronRight size={16}/>
          </button>
        </form>
        <div className="ai-casebox"><h3><Save size={16}/> Opis sprawy do ponownego użycia</h3>
          <p>Ręcznie zatwierdzony materiał fikcyjny, przechowywany przy sprawie. Nie jest automatycznie wysyłany do AI.</p>
          {canManage?<>
            <textarea rows={5} maxLength={20000} value={contextText} onChange={e=>setContextText(e.target.value)} placeholder="Wspólny fikcyjny opis sprawy do wykorzystania w kolejnych pismach."/>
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
          <select value={active} onChange={e=>{setActive(e.target.value);setDetail('drafter');}}>
            {runs.map(r=><option key={r.id} value={r.id}>{Number(r.workflow_version||1)===1?'LEGACY · ':((r.mode||'standard').toUpperCase()+' · ')}{TYPES.find(t=>t[0]===r.document_type)?.[1]||r.document_type} · {new Date(r.created_at).toLocaleString('pl-PL')}</option>)}
          </select></label>}
        {!current?<div className="ai-empty">Nie ma jeszcze opracowania w tej sprawie. Wypełnij formularz po lewej stronie.</div>:<>
          <div className="ai-runstate"><span>{current.state==='complete'?'Etapy ukończone ('+stages.length+'/'+stages.length+')':'Etap '+Math.min(nextIdx+1,stages.length)+'/'+stages.length}</span>
            <b>{current.state==='running'?'W trakcie':current.state==='error'?'Błąd etapu':current.state==='complete'?'Projekt do akceptacji':'Gotowy do uruchomienia'}</b></div>
          <div className="ai-agentlist">{stages.map((a,i)=>{
            const finished=!!stageResults[a.id];
            return <button className={'ai-step '+(detail===a.id?'selected':'')} key={a.id}
              onClick={()=>setDetail(a.id)} disabled={i>nextIdx&&!finished}>
              <span className={finished?'ai-status done':'ai-status'}>{finished?<CheckCircle2 size={17}/>:i+1}</span>
              <span><b>{a.label}</b><small>{finished?'Gotowe — zobacz wynik':i===nextIdx?'Następny etap':'Oczekuje'}</small></span>
            </button>;
          })}</div>
          {current.state!=='complete'&&<button className="lx-btn primary ai-runbutton" disabled={busy||!config.configured||!budgetReady||current.state==='running'} onClick={next}>
            {busy?<LoaderCircle size={17}/>:<BrainCircuit size={17}/>}
            {busy?'Agent pracuje…':current.state==='error'?'Ponów: '+names(nextIdx,current):'Uruchom: '+names(nextIdx,current)}
          </button>}
          {current.last_error_code&&<p className="lx-error">{ISSUES[current.last_error_code]||current.last_error_code}</p>}
          <div className="ai-output">
            <h3>{stages.find(a=>a.id===detail)?.label||'Wynik'}</h3>
            {stageResults[detail]?<>
              <h4>{stageResults[detail].heading}</h4>
              <pre>{stageResults[detail].content}</pre>
              {stageResults[detail].issues?.length>0&&<div className="ai-issues"><b>Uwagi i ryzyka</b>{stageResults[detail].issues.map((issue,i)=><p key={i}>• {issue}</p>)}</div>}
              {stageResults[detail].required_verification?.length>0&&<div className="ai-issues"><b>Do weryfikacji przez prawnika</b>{stageResults[detail].required_verification.map((issue,i)=><p key={i}>• {issue}</p>)}</div>}
            </>:<p className="ai-empty">Agent nie został jeszcze uruchomiony.</p>}
          </div>
          <div className="ai-costbox">
            <b>Zużycie opracowania: {money(thisRunUsage.usd)}</b>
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
              <button className="lx-btn" onClick={()=>exportText(draftExport(current,applied),'lexgo-projekt-pisma.txt')}><FileDown size={15}/> Eksport TXT</button>
            </div>
          </>}
        </>}
      </section>
    </div>
    <p className="ai-footnote">Zgodnie z zasadą human-in-the-loop żadna odpowiedź nie jest automatycznie podpisywana, publikowana ani wysyłana do sądu. DOCX, bezpośrednia analiza załączników i live research ELI/SAOS są kolejnymi etapami.</p>
  </div>;
}
+(Number(value||0)/1000000).toFixed(2);
  const thisRunUsage=useMemo(()=>summaryUsage(usage.filter(u=>u.run_id===active)),[usage,active]);
  const applied=useMemo(()=>revisions.filter(r=>approved.includes(r.id)),[revisions,approved]);
  const revisionPreview=useMemo(()=>patchDraft(current?.responses?.drafter?.content||'',applied),[current?.responses?.drafter?.content,applied]);

  useEffect(()=>{
    setSelectedCase(old=>validCase(cases,old)?old:(cases[0]?.id||''));
  },[orgId,cases]);
  useEffect(()=>{
    let valid=true;
    setConfig({loading:true,configured:false,model:null});
    invoke(db,{action:'status'})
      .then(data=>{
        if(!valid)return;
        setConfig({loading:false,configured:Boolean(data.configured),model:data.model||null,models:data.models||null});
      })
      .catch(()=>{if(valid)setConfig({loading:false,configured:false,model:null});});
    return()=>{valid=false};
  },[db]);

  async function reload(){
    if(!selectedCase||!orgId){setRuns([]);setActive('');return;}
    setFetching(true);
    try{
      const res=await db.from('ai_draft_runs').select(
        'id,organization_id,case_id,created_by,document_type,instructions,mode,workflow_version,created_at,state,next_stage,active_stage,responses,last_error_code'
      ).eq('organization_id',orgId).eq('case_id',selectedCase)
        .order('created_at',{ascending:false}).limit(20);
      if(res.error)throw res.error;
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
  useEffect(()=>{setError('');setMessage('');setRuns([]);setActive('');setContextText('');setContextSources('');setContextReady(false);reload();refreshUsage();
    let valid=true;
    if(orgId&&selectedCase)db.from('ai_case_context').select('context_text,cited_sources').eq('organization_id',orgId).eq('case_id',selectedCase).maybeSingle().then(({data})=>{if(valid){setContextText(data?.context_text||'');setContextSources(data?.cited_sources||'');setContextReady(!!data);}});
    return()=>{valid=false};
  },[orgId,selectedCase]);
  useEffect(()=>{setApproved([]);setExcerpt('');setEditNote('');refreshRevisions(active);},[active]);
  async function start(e){
    e.preventDefault();
    setError('');setMessage('');
    if(!chosenCase||!config.configured||busy)return;
    if(!consent){setError('Wymagana jest świadoma zgoda na przesłanie podanego materiału do zewnętrznego API.');return;}
    if(instructions.trim().length<10||source.trim().length<30){
      setError('Podaj instrukcję (min. 10 znaków) i opis materiału (min. 30 znaków).');return;
    }
    setBusy(true);
    try{
      const res=await db.from('ai_draft_runs').insert({
        organization_id:orgId,case_id:selectedCase,created_by:userId,
        workflow_version:2,mode,document_type:kind,instructions:instructions.trim(),source_text:source.trim(),
        verified_sources:providedRefs.trim(),external_processing_consent:true
      }).select('id').single();
      if(res.error)throw res.error;
      await reload();
      setActive(res.data.id);
      setDetail('drafter');
      setMessage('Nowe opracowanie zapisane. Uruchom Legal Expert.');
    }catch(e){setError(e.message||'Nie udało się utworzyć opracowania.');}
    finally{setBusy(false);}
  }
  async function next(){
    if(!current||busy||!config.configured)return;
    setError('');setMessage('');setBusy(true);
    const idx=current.next_stage;
    try{
      const response=await invoke(db,{action:'run-stage',id:current.id});
      await reload();await refreshUsage();
      setDetail(stages[idx]?.id||'drafter');
      setMessage(names(idx,current)+' zakończył pracę. Szacunkowy koszt etapu: '+money(response.usage?.estimated_cost_usd)+'.');
    }catch(e){setError(e.message||'Nie udało się uruchomić agenta.');await reload();await refreshUsage();}
    finally{setBusy(false);}
  }
  async function copyText(){
    if(!current)return;
    try{await navigator.clipboard.writeText(draftExport(current,applied));setMessage('Projekt skopiowano do schowka.');}
    catch{setError('Nie udało się skopiować. Skorzystaj z eksportu TXT.');}
  }
  const stageResults=current?.responses||{};
  const nextIdx=current?.next_stage??0;
  async function saveContext(){
    if(!canManage||busy||!selectedCase)return;
    setError('');setBusy(true);
    try{
      const {error:e}=await db.from('ai_case_context').upsert({case_id:selectedCase,organization_id:orgId,context_text:contextText.trim(),cited_sources:contextSources.trim(),updated_by:userId,updated_at:new Date().toISOString()},{onConflict:'case_id'});
      if(e)throw e;setContextReady(true);setMessage('Zapisano fikcyjny opis sprawy do ponownego użycia. Nic nie wysłano do AI.');
    }catch(e){setError(e.message||'Nie udało się zapisać opisu sprawy.');}
    finally{setBusy(false);}
  }
  async function revise(e){
    e.preventDefault();if(!current||busy)return;
    setError('');setMessage('');setBusy(true);
    try{
      const result=await invoke(db,{action:'revise',id:current.id,excerpt,instruction:editNote});
      await refreshRevisions(current.id);await refreshUsage();setEditNote('');
      setMessage('Zapisano propozycję poprawki. Szacunkowy koszt: '+money(result.usage?.estimated_cost_usd)+'. Zaznacz poprawkę do podglądu.');
    }catch(e){setError(e.message||'Nie udało się poprawić fragmentu.');await refreshRevisions(current.id);await refreshUsage();}
    finally{setBusy(false);}
  }
  function selectDraftText(){
    const txt=String(window.getSelection?.()?.toString()||'').trim();
    if(txt.length>=30&&txt.length<=3000&&current?.responses?.drafter?.content?.includes(txt)){setExcerpt(txt);setMessage('Wstawiono zaznaczenie do formularza poprawki.');}
    else setError('Zaznacz 30–3000 znaków w projekcie lub wklej fragment ręcznie.');
  }
  return <div className="ai-root">
    <div className="ai-hero">
      <div><span className="lx-overline">LEXGO LEGAL WRITER 2.0</span><h2>Dwa agenty. Trzy tryby. Kontrola kosztów.</h2>
        <p>FAST: jedno wywołanie · STANDARD: autor i recenzent · DEEP: pełniejsza analiza i recenzja. Stare projekty pozostają dostępne.</p></div>
      <BrainCircuit size={33}/>
    </div>
    <div className="ai-warning"><AlertTriangle size={19}/>
      <div><b>Wersja Alpha — wyłącznie fikcyjne kazusy.</b>
        <div>Nie umieszczaj rzeczywistych akt ani danych klientów. Dokumenty ze spraw nie są automatycznie przekazywane do AI. Research prawny nie jest jeszcze połączony z ELI, SAOS ani bazami orzeczeń; nie traktuj wygenerowanych źródeł jako zweryfikowanych.</div>
      </div></div>
    <div className="ai-flow ai-flow-v2">
      <div className="ai-agent"><PenLine size={20}/><b>Legal Expert</b><small>Analiza prawna i przygotowanie projektu</small></div>
      <div className="ai-agent"><ShieldCheck size={20}/><b>Legal Reviewer</b><small>Niezależna kontrola w trybach STANDARD i DEEP</small></div>
      <div className="ai-agent"><DollarSign size={20}/><b>Zużycie i koszty</b><small>Tokeny każdego etapu i szacunkowe USD</small></div>
    </div>
    <div className="ai-config">
      <div><b>LEXGO AI · dynamiczne modele</b><p>{config.loading?'Sprawdzanie dostępności…':config.configured?
      'Skonfigurowano. FAST: '+(config.models?.fast||'—')+' · STANDARD: '+(config.models?.standard||config.model)+' · DEEP: '+(config.models?.deep||'—'):
      'Zewnętrzny model nie został jeszcze włączony w ustawieniach serwera.'}</p></div>
      <span className={config.configured?'ai-dot good':'ai-dot'}>{config.configured?'Skonfigurowano':'Wymagana konfiguracja'}</span>
    </div>
    <div className="ai-costline"><DollarSign size={17}/><div><b>Koszt API w bieżącym miesiącu (widoczne sprawy): {money(monthly.usd)}</b><small>{plNum(monthly.input)} tokenów wejścia · {plNum(monthly.cached)} z cache · {plNum(monthly.output)} wyjścia · {monthly.count} wywołań. Szacunek standardowego cennika API, nie faktura ani twardy limit.</small></div></div>
    <div className="ai-columns">
      <section className="ai-panel">
        <h3>Nowe opracowanie</h3>
        <form className="ai-form" onSubmit={start}>
          <label>Sprawa<select value={selectedCase} onChange={e=>{setSelectedCase(e.target.value);setDetail('drafter');}} required>
            {!cases.length&&<option value="">Brak przydzielonych spraw</option>}
            {cases.map(c=><option key={c.id} value={c.id}>{c.case_number||c.title} · {c.title}</option>)}
          </select></label>
          <label>Rodzaj pisma<select value={kind} onChange={e=>setKind(e.target.value)}>
            {TYPES.map(([key,label])=><option key={key} value={key}>{label}</option>)}
          </select></label>
          <div className="ai-modes">{MODES.map(m=><button type="button" className={"ai-mode "+(mode===m.id?"selected":"")} key={m.id} onClick={()=>setMode(m.id)}><b>{m.title}</b><small>{m.subtitle}</small></button>)}</div>
          <label>Cel i instrukcje<textarea rows={3} maxLength={3000} value={instructions} onChange={e=>setInstructions(e.target.value)}
            placeholder="Np. sporządź zażalenie na postanowienie o zabezpieczeniu, wskaż brak uprawdopodobnienia roszczenia…" required/></label>
          <label>Stan faktyczny i materiał testowy<textarea rows={8} maxLength={20000} value={source} onChange={e=>setSource(e.target.value)}
            placeholder="Wklej wyłącznie fikcyjne fakty, opis dowodów, chronologię, żądania drugiej strony i znane ograniczenia." required/></label>
          <label>Podane źródła prawne (opcjonalnie; niezweryfikowane)<textarea rows={2} maxLength={4000} value={providedRefs} onChange={e=>setProvidedRefs(e.target.value)}
            placeholder="Np. link do ELI, fragment przepisu lub sygnatura, którą prawnik sam zweryfikował."/></label>
          <label className="ai-consent"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>
            <span>Potwierdzam, że materiał jest fikcyjny i świadomie wyrażam zgodę na jego przekazanie do zewnętrznego API w celu wygenerowania tego opracowania.</span></label>
          <button className="lx-btn primary" disabled={busy||!config.configured||!cases.length||!consent}>
            {busy?'Zapisywanie…':'Utwórz projekt AI'}<ChevronRight size={16}/>
          </button>
        </form>
        <div className="ai-casebox"><h3><Save size={16}/> Opis sprawy do ponownego użycia</h3>
          <p>Ręcznie zatwierdzony materiał fikcyjny, przechowywany przy sprawie. Nie jest automatycznie wysyłany do AI.</p>
          {canManage?<>
            <textarea rows={5} maxLength={20000} value={contextText} onChange={e=>setContextText(e.target.value)} placeholder="Wspólny fikcyjny opis sprawy do wykorzystania w kolejnych pismach."/>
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
          <select value={active} onChange={e=>{setActive(e.target.value);setDetail('drafter');}}>
            {runs.map(r=><option key={r.id} value={r.id}>{Number(r.workflow_version||1)===1?'LEGACY · ':((r.mode||'standard').toUpperCase()+' · ')}{TYPES.find(t=>t[0]===r.document_type)?.[1]||r.document_type} · {new Date(r.created_at).toLocaleString('pl-PL')}</option>)}
          </select></label>}
        {!current?<div className="ai-empty">Nie ma jeszcze opracowania w tej sprawie. Wypełnij formularz po lewej stronie.</div>:<>
          <div className="ai-runstate"><span>{current.state==='complete'?'Etapy ukończone ('+stages.length+'/'+stages.length+')':'Etap '+Math.min(nextIdx+1,stages.length)+'/'+stages.length}</span>
            <b>{current.state==='running'?'W trakcie':current.state==='error'?'Błąd etapu':current.state==='complete'?'Projekt do akceptacji':'Gotowy do uruchomienia'}</b></div>
          <div className="ai-agentlist">{stages.map((a,i)=>{
            const finished=!!stageResults[a.id];
            return <button className={'ai-step '+(detail===a.id?'selected':'')} key={a.id}
              onClick={()=>setDetail(a.id)} disabled={i>nextIdx&&!finished}>
              <span className={finished?'ai-status done':'ai-status'}>{finished?<CheckCircle2 size={17}/>:i+1}</span>
              <span><b>{a.label}</b><small>{finished?'Gotowe — zobacz wynik':i===nextIdx?'Następny etap':'Oczekuje'}</small></span>
            </button>;
          })}</div>
          {current.state!=='complete'&&<button className="lx-btn primary ai-runbutton" disabled={busy||!config.configured||current.state==='running'} onClick={next}>
            {busy?<LoaderCircle size={17}/>:<BrainCircuit size={17}/>}
            {busy?'Agent pracuje…':current.state==='error'?'Ponów: '+names(nextIdx,current):'Uruchom: '+names(nextIdx,current)}
          </button>}
          {current.last_error_code&&<p className="lx-error">{ISSUES[current.last_error_code]||current.last_error_code}</p>}
          <div className="ai-output">
            <h3>{stages.find(a=>a.id===detail)?.label||'Wynik'}</h3>
            {stageResults[detail]?<>
              <h4>{stageResults[detail].heading}</h4>
              <pre>{stageResults[detail].content}</pre>
              {stageResults[detail].issues?.length>0&&<div className="ai-issues"><b>Uwagi i ryzyka</b>{stageResults[detail].issues.map((issue,i)=><p key={i}>• {issue}</p>)}</div>}
              {stageResults[detail].required_verification?.length>0&&<div className="ai-issues"><b>Do weryfikacji przez prawnika</b>{stageResults[detail].required_verification.map((issue,i)=><p key={i}>• {issue}</p>)}</div>}
            </>:<p className="ai-empty">Agent nie został jeszcze uruchomiony.</p>}
          </div>
          <div className="ai-costbox">
            <b>Zużycie opracowania: {money(thisRunUsage.usd)}</b>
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
                <button type="submit" className="lx-btn primary" disabled={busy||!config.configured||excerpt.trim().length<30||editNote.trim().length<10}><Pencil size={15}/> {busy?'Przetwarzanie…':'Zaproponuj zmianę fragmentu'}</button>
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
              <button className="lx-btn" onClick={()=>exportText(draftExport(current,applied),'lexgo-projekt-pisma.txt')}><FileDown size={15}/> Eksport TXT</button>
            </div>
          </>}
        </>}
      </section>
    </div>
    <p className="ai-footnote">Zgodnie z zasadą human-in-the-loop żadna odpowiedź nie jest automatycznie podpisywana, publikowana ani wysyłana do sądu. DOCX, bezpośrednia analiza załączników i live research ELI/SAOS są kolejnymi etapami.</p>
  </div>;
}
