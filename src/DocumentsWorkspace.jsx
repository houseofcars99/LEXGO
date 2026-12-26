import React, { useEffect, useMemo, useState } from 'react';
import { FilePlus2, FileText, FileDown, FolderClosed, AlertTriangle, ShieldCheck, LoaderCircle, RefreshCcw, CalendarClock, Pencil, Sparkles } from 'lucide-react';
import './documents.css';
import { uploadResumableFile } from './uploadResumable.js';
import { analyzeDeadlineNotice } from './documentDeadlineAdvisor.mjs';

const BUCKET = 'lexgo-case-documents';
const STANDARD_UPLOAD_THRESHOLD = 6 * 1024 * 1024;
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const ALLOWED = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
};
const readableSize = bytes => bytes < 1024 * 1024
  ? Math.ceil(bytes / 1024) + ' KB'
  : (bytes / (1024 * 1024)).toFixed(2) + ' MB';

const emptyReaction=()=>({enabled:false,title:'',due_on:'',received_on:'',note:''});
export default function DocumentsWorkspace({db,orgId,cases,userId,admin=false,focusCaseId='',focusDocumentId=''}) {
  const [caseId,setCaseId] = useState('');
  const [documents,setDocuments] = useState([]);
  const [loading,setLoading] = useState(false);
  const [busy,setBusy] = useState(false);
  const [uploadProgress,setUploadProgress] = useState(null);
  const [ready,setReady] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [reaction,setReaction]=useState(emptyReaction);
  const [noticeText,setNoticeText]=useState('');
  const [suggestion,setSuggestion]=useState(null);
  const [editingAction,setEditingAction]=useState(null);
  const currentCase = useMemo(()=>cases.find(c=>c.id===caseId),[cases,caseId]);

  useEffect(()=>{
    setCaseId(existing => focusCaseId&&cases.some(c=>c.id===focusCaseId)?focusCaseId:cases.some(c=>c.id===existing) ? existing : (cases[0]?.id || ''));
  },[orgId,cases,focusCaseId]);

  useEffect(()=>{
    let active=true;
    setDocuments([]);
    setReady(false);
    if(!orgId||!caseId)return;
    setLoading(true);
    db.from('case_documents')
      .select('id,file_name,mime_type,size_bytes,status,created_by,created_at,storage_path,action_title,action_due_on,action_received_on,action_note,action_review_status')
      .eq('organization_id',orgId).eq('case_id',caseId)
      .order('created_at',{ascending:false})
      .then(({data,error:queryError})=>{
        if(!active)return;
        if(queryError){
          setError(queryError.code==='PGRST205'
            ? 'Moduł Dokumenty wymaga instalacji tabeli case_documents w Supabase.'
            : queryError.message);
          return;
        }
        setReady(true);
        setError('');
        setDocuments(data||[]);
      }).catch(e=>{if(active)setError(e.message||'Nie udało się pobrać dokumentów.')})
        .finally(()=>{if(active)setLoading(false)});
    return()=>{active=false};
  },[db,orgId,caseId]);

  async function reload(){
    if(!orgId||!caseId)return;
    const response=await db.from('case_documents')
      .select('id,file_name,mime_type,size_bytes,status,created_by,created_at,storage_path,action_title,action_due_on,action_received_on,action_note,action_review_status')
      .eq('organization_id',orgId).eq('case_id',caseId)
      .order('created_at',{ascending:false});
    if(response.error)throw response.error;
    setDocuments(response.data||[]);
  }

  async function upload(event) {
    event.preventDefault();
    const formElement=event.currentTarget;
    setError('');setNotice('');
    if(!ready||!currentCase||busy)return;
    const form=new FormData(formElement);
    const file=form.get('file');
    if(!(file instanceof File)||!file.name){setError('Wybierz plik PDF lub DOCX.');return;}
    const extension=file.name.toLowerCase().split('.').pop();
    const mimeType=ALLOWED[extension];
    if(!mimeType){setError('Obsługiwane są wyłącznie pliki PDF i DOCX.');return;}
    if(file.size<1){setError('Nie można przesłać pustego pliku.');return;}
    if(file.name.length>180){setError('Nazwa pliku nie może przekraczać 180 znaków.');return;}
    // Minimal client-side PDF signature check, not malware scanning or content validation.
    if(extension==='pdf'){
      const header=new Uint8Array(await file.slice(0,5).arrayBuffer());
      if(String.fromCharCode(...header)!=='%PDF-'){
        setError('Plik nie ma prawidłowego nagłówka PDF.');return;
      }
    }
    if(reaction.enabled){
      if(!reaction.due_on||reaction.title.trim().length<3){
        setError('Wpisz czynność i datę wymaganej reakcji na dokument.');return;
      }
      if(reaction.title.length>180||reaction.note.length>1500){
        setError('Czynność lub uzasadnienie są zbyt długie.');return;
      }
    }
    setBusy(true);
    setUploadProgress(0);
    try{
      const created=await db.from('case_documents')
        .insert({
          organization_id:orgId,
          case_id:currentCase.id,
          file_name:file.name,
          mime_type:mimeType,
          size_bytes:file.size,
          created_by:userId,
          action_title:reaction.enabled?reaction.title.trim():null,
          action_due_on:reaction.enabled?reaction.due_on:null,
          action_received_on:reaction.enabled?(reaction.received_on||null):null,
          action_note:reaction.enabled?reaction.note.trim():''

        }).select('id,storage_path').single();
      if(created.error)throw created.error;
      const item=created.data;
      if (file.size > STANDARD_UPLOAD_THRESHOLD) {
        await uploadResumableFile({
          db, supabaseUrl:SUPABASE_URL, bucket:BUCKET,
          objectName:item.storage_path, file, mimeType,
          onProgress:setUploadProgress
        });
      } else {
        const stored=await db.storage.from(BUCKET).upload(item.storage_path,file,{
          upsert:false,contentType:mimeType,cacheControl:'0'
        });
        if(stored.error)throw stored.error;
        setUploadProgress(100);
      }
      const finished=await db.from('case_documents')
        .update({status:'ready'}).eq('id',item.id).eq('organization_id',orgId)
        .select('id').single();
      if(finished.error)throw finished.error;
      await reload();
      formElement.reset();setReaction(emptyReaction());setNoticeText('');setSuggestion(null);
      setNotice(reaction.enabled
        ?'Plik zapisano. Termin reakcji dodano do kalendarza kancelarii jako wymagający weryfikacji.'
        :'Plik zapisano prywatnie w przypisanej sprawie.');
    }catch(e){
      setError('Przesyłanie nie zostało ukończone. '+(e.message||'Spróbuj ponownie.'));
      try{await reload();}catch(_){}
    }finally{setBusy(false);setUploadProgress(null);}
  }

  function suggestDate(){
    const result=analyzeDeadlineNotice(noticeText,reaction.received_on);
    setSuggestion(result);
    if(result.suggestedDate){
      setReaction(old=>({...old,enabled:true,due_on:result.suggestedDate,
       title:old.title||result.actionTitle}));
    }
  }
  function beginEditAction(item){
    setError('');setNotice('');
    setEditingAction({
      id:item.id,file_name:item.file_name,
      title:item.action_title||'',due_on:item.action_due_on||'',
      received_on:item.action_received_on||'',note:item.action_note||''
    });
  }
  async function saveAction(e){
    e.preventDefault();
    if(!editingAction||busy)return;
    const title=editingAction.title.trim(),due=editingAction.due_on||null;
    if(due&&title.length<3){setError('Wpisz nazwę czynności wymagającej reakcji.');return;}
    setBusy(true);setError('');setNotice('');
    try{
      const payload={
        action_title:due?title:null,action_due_on:due,
        action_received_on:editingAction.received_on||null,
        action_note:editingAction.note.trim(),action_review_status:'needs_review'
      };
      const result=await db.from('case_documents').update(payload)
        .eq('organization_id',orgId).eq('id',editingAction.id).eq('status','ready')
        .select('id').single();
      if(result.error)throw result.error;
      await reload();setEditingAction(null);
      setNotice(due?'Zaktualizowano termin reakcji oraz kalendarz.':'Usunięto termin reakcji z kalendarza.');
    }catch(error){setError(error.message||'Nie można zapisać reakcji.');}
    finally{setBusy(false);}
  }
  async function download(item){
    setError('');setNotice('');
    if(busy||item.status!=='ready')return;
    setBusy(true);
    try{
      const response=await db.storage.from(BUCKET)
        .download(item.storage_path,{download:item.file_name});
      if(response.error)throw response.error;
      const url=URL.createObjectURL(response.data);
      const anchor=document.createElement('a');
      anchor.href=url;
      anchor.download=item.file_name;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(()=>URL.revokeObjectURL(url),60_000);
    }catch(e){setError(e.message||'Nie udało się pobrać pliku.');}
    finally{setBusy(false);}
  }

  return <div className="doc-workspace">
    <div className="doc-warning"><AlertTriangle size={17}/>
      <span><b>Tryb Alpha — wyłącznie dokumenty testowe.</b> Przed danymi klientów potrzebujemy audytu dostępu do plików, kopii zapasowej Storage, skanowania antywirusowego i procedury retencji.</span>
    </div>
    <section className="doc-pane">
      <div className="doc-heading"><div><span className="lx-overline">BEZPIECZNE AKTA</span><h2>Dokumenty spraw</h2><p>Wspólne dokumenty kancelarii: każdy członek zespołu może przeglądać, pobierać i dodawać pliki PDF/DOCX do spraw.</p></div><ShieldCheck size={24}/></div>
      <label className="doc-case-select">Wybierz sprawę
        <select value={caseId} onChange={e=>{setCaseId(e.target.value);setError('');setNotice('');}}>
          {!cases.length&&<option value="">Brak dostępnych spraw</option>}
          {cases.map(c=><option key={c.id} value={c.id}>{c.case_number||c.title} · {c.title}</option>)}
        </select>
      </label>
      {!!currentCase&&<div className="doc-current"><FolderClosed size={18}/><div><b>{currentCase.title}</b><small>{currentCase.case_number||'Bez sygnatury'}</small></div></div>}
    </section>
    {!!error&&<div className="lx-error" role="alert">{error}</div>}
    {!!notice&&<div className="lx-success" role="status">{notice}</div>}
    {currentCase&&<>
      <section className="doc-pane">
        <div className="doc-heading"><h2>Dodaj dokument</h2><FilePlus2 size={21}/></div>
        <form className="doc-form" onSubmit={upload}>
          <input name="file" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required disabled={!ready||busy}/>
          <button className="lx-btn primary" disabled={!ready||busy}>{busy?<LoaderCircle size={16}/>:<FilePlus2 size={16}/>} {busy?'Przesyłanie '+(uploadProgress??0)+'%…':'Dodaj do sprawy'}</button>
        </form>
        {busy&&uploadProgress!==null&&<progress aria-label="Postęp przesyłania" max="100" value={uploadProgress} style={{width:'100%',marginTop:10}} />}
        <p className="doc-note">PDF/DOCX, bez limitu wielkości po stronie LEXGO. Obowiązuje globalny limit Twojego planu Supabase Storage. Duże pliki przesyłane są w częściach.</p>
      </section>
      <section className="doc-pane">
        <div className="doc-heading"><div><h2>Pliki w sprawie</h2><p>{documents.filter(x=>x.status==='ready').length} gotowych dokumentów</p></div>
          <button className="lx-btn" onClick={()=>reload().catch(e=>setError(e.message))} disabled={!ready||loading||busy}><RefreshCcw size={15}/> Odśwież</button>
        </div>
        {loading&&<div className="doc-empty">Wczytywanie dokumentów…</div>}
        {!loading&&documents.map(item=><div className="doc-row" key={item.id}>
          <div className="doc-file-icon"><FileText size={19}/></div>
          <div className="doc-info"><b>{item.file_name}</b><small>{readableSize(item.size_bytes)} · {new Date(item.created_at).toLocaleDateString('pl-PL')}{item.status==='pending'?' · przesyłanie nieukończone':''}</small></div>
          {item.status==='ready'&&<button className="lx-btn" disabled={busy} onClick={()=>download(item)}><FileDown size={16}/> Pobierz</button>}
        </div>)}
        {!loading&&!documents.length&&<div className="doc-empty">Brak dokumentów. Dodaj pierwszy fikcyjny plik testowy.</div>}
      </section>
    </>}
  </div>;
}
