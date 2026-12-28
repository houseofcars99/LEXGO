import React,{useEffect,useRef,useState} from 'react';
import {Pencil,Save,BookOpen,FileDown,CheckCircle2,Bold,Italic,Underline,List,ListOrdered,AlignLeft,AlignCenter,AlignJustify,Heading2,Trash2,Plus,Copy} from 'lucide-react';
import {plainToHtml,safeHtml,htmlToText,exportLegalDocx,MAX_EDITOR_TEXT,MAX_EDITOR_HTML} from './aiRichText.mjs';

const initialStyle={style_rules:'',style_example:'',active:false};
export default function AiDraftEditor({db,orgId,userId,run}){
 const editor=useRef(null);
 const [style,setStyle]=useState(initialStyle);
 const [html,setHtml]=useState('');
 const [loadedRunId,setLoadedRunId]=useState('');
 const [dirty,setDirty]=useState(false);
 const [savingDraft,setSavingDraft]=useState(false);
 const [savingStyle,setSavingStyle]=useState(false);
 const [exporting,setExporting]=useState(false);
 const [samples,setSamples]=useState([]);
 const [sample,setSample]=useState('');
 const [consent,setConsent]=useState(false);
 const [savingSample,setSavingSample]=useState(false);
 const [notice,setNotice]=useState('');
 const [error,setError]=useState('');
 const draft=String(run?.responses?.editor?.content||run?.responses?.drafter?.content||'');
 const canEdit=Boolean(run?.id&&draft);
 function alertReset(){setNotice('');setError('');}
 useEffect(()=>{
   let live=true;
   setStyle(initialStyle);setSamples([]);alertReset();setSample('');setConsent(false);
   if(!orgId||!userId)return()=>{live=false};
   Promise.all([
     db.from('ai_writing_styles').select('style_rules,style_example,active')
       .eq('organization_id',orgId).eq('user_id',userId).maybeSingle(),
     db.from('ai_style_samples').select('id,sample_text,approved,active,created_at')
       .eq('organization_id',orgId).eq('user_id',userId).order('created_at',{ascending:false}).limit(30)
   ]).then(([profile,approved])=>{
     if(!live)return;
     if(profile.error||approved.error)setError('Nie można wczytać profilu stylu.');
     else{setStyle({...initialStyle,...(profile.data||{})});setSamples(approved.data||[]);}
   });
   return()=>{live=false};
 },[db,orgId,userId]);
 useEffect(()=>{
   let live=true;
   setDirty(false);setLoadedRunId('');alertReset();
   const base=plainToHtml(draft);
   setHtml(base);
   if(editor.current)editor.current.innerHTML=base;
   if(!run?.id||!orgId||!userId)return()=>{live=false};
   db.from('ai_edited_drafts').select('content,content_html')
     .eq('run_id',run.id).eq('organization_id',orgId).eq('user_id',userId).maybeSingle()
     .then(({data,error:e})=>{
       if(!live)return;
       if(e)setError('Nie można wczytać edytowanego pisma: '+e.message);
       const loaded=safeHtml(data?.content_html||plainToHtml(data?.content||draft));
       setHtml(loaded);if(editor.current)editor.current.innerHTML=loaded;
       setLoadedRunId(run.id);
     });
   return()=>{live=false};
 },[db,orgId,userId,run?.id,draft]);
 function snapshot(){
   const value=safeHtml(editor.current?.innerHTML||html);
   setHtml(value);setDirty(true);return value;
 }
 function toolbar(command,value){
   if(!editor.current||!loadedRunId||loadedRunId!==run.id)return;
   editor.current.focus();
   document.execCommand(command,false,value||null);
   snapshot();
 }
 async function saveDraft(){
   if(!canEdit||savingDraft||!loadedRunId||loadedRunId!==run.id)return;
   alertReset();const clean=snapshot();
   const content=htmlToText(clean);
   if(!content.trim()||content.length>MAX_EDITOR_TEXT||clean.length>MAX_EDITOR_HTML){
     setError('Pismo musi zawierać 1–60 000 znaków, a jego formatowanie nie może przekraczać 160 000 znaków.');return;
   }
   setSavingDraft(true);
   try{
     const {error:e}=await db.from('ai_edited_drafts').upsert({
       run_id:run.id,organization_id:orgId,user_id:userId,
       content,content_html:clean,updated_at:new Date().toISOString()
     },{onConflict:'run_id'});
     if(e)throw e;
     if(editor.current)editor.current.innerHTML=clean;
     setDirty(false);setNotice('Zapisano sformatowane pismo. Oryginał AI pozostał bez zmian.');
   }catch(e){setError(e.message||'Nie można zapisać pisma.');}
   finally{setSavingDraft(false)}
 }
 async function saveStyle(){
   if(savingStyle)return;alertReset();
   if(style.style_rules.length>3000||style.style_example.length>4000){setError('Przekroczono limit długości profilu stylu.');return;}
   if(style.active&&!style.style_rules.trim()&&!style.style_example.trim()&&!samples.some(x=>x.active)){
     setError('Aby aktywować styl, dodaj wskazówki lub zatwierdzony przykład.');return;
   }
   setSavingStyle(true);
   try{
     const {error:e}=await db.from('ai_writing_styles').upsert({
       organization_id:orgId,user_id:userId,style_rules:style.style_rules.trim(),
       style_example:style.style_example.trim(),active:style.active,updated_at:new Date().toISOString()
     },{onConflict:'organization_id,user_id'});
     if(e)throw e;
     setNotice(style.active?'Aktywowano profil. Następne pisma uwzględnią wskazówki i zatwierdzone przykłady.':'Profil zapisany, ale personalizacja jest wyłączona.');
   }catch(e){setError(e.message||'Nie można zapisać profilu stylu.');}
   finally{setSavingStyle(false);}
 }
 function selectedExcerpt(){
   const chosen=String(window.getSelection?.()?.toString()||'').trim();
   if(chosen.length<30||chosen.length>3000){setError('Zaznacz w edytowanym piśmie 30–3000 znaków i ponów.');return;}
   if(!htmlToText(editor.current?.innerHTML||'').includes(chosen)){
     setError('Zaznacz fragment tekstu w edytorze pisma.');return;
   }
   setSample(chosen);setConsent(false);setNotice('Przejrzyj fragment, usuń dane identyfikujące i zaakceptuj jego wykorzystanie.');
 }
 async function addSample(){
   if(!run?.id||run.state!=='complete'||!consent||savingSample)return;
   alertReset();const cleaned=sample.trim();
   if(cleaned.length<30||cleaned.length>3000){setError('Wzorzec musi zawierać od 30 do 3000 znaków.');return;}
   setSavingSample(true);
   try{
     const {data,error:e}=await db.from('ai_style_samples').insert({
       organization_id:orgId,user_id:userId,source_run_id:run.id,
       sample_text:cleaned,approved:true,active:true,approved_at:new Date().toISOString()
     }).select('id,sample_text,approved,active,created_at').single();
     if(e)throw e;
     setSamples(old=>[data,...old]);setSample('');setConsent(false);
     setNotice('Dodano zatwierdzony wzorzec. Jest wykorzystywany tylko gdy profil stylu jest aktywny.');
   }catch(e){setError(e.message||'Nie można zapisać wzorca.');}
   finally{setSavingSample(false);}
 }
 async function toggleSample(row){
   alertReset();
   const {error:e}=await db.from('ai_style_samples').update({active:!row.active})
     .eq('id',row.id).eq('organization_id',orgId).eq('user_id',userId);
   if(e)setError(e.message);else setSamples(old=>old.map(x=>x.id===row.id?{...x,active:!x.active}:x));
 }
 async function deleteSample(row){
   alertReset();
   const {error:e}=await db.from('ai_style_samples').delete()
     .eq('id',row.id).eq('organization_id',orgId).eq('user_id',userId);
   if(e)setError(e.message);else setSamples(old=>old.filter(x=>x.id!==row.id));
 }
 async function downloadDocx(){
   setExporting(true);alertReset();
   try{await exportLegalDocx(safeHtml(editor.current?.innerHTML||html),'lexgo-pismo-procesowe.docx');
     setNotice('Wyeksportowano edytowalne pismo Word (.docx).');}
   catch(e){setError('Nie można przygotować pliku DOCX: '+(e.message||'nieznany błąd'));}
   finally{setExporting(false);}
 }
 function downloadTxt(){
   const text=htmlToText(editor.current?.innerHTML||html);
   const blob=new Blob(['LEXGO AI — EDYTOWANY PROJEKT DO KONTROLI PRZEZ PRAWNIKA\n\n'+text],{type:'text/plain;charset=utf-8'});
   const url=URL.createObjectURL(blob),a=document.createElement('a');
   a.href=url;a.download='lexgo-pismo-edytowane.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
 }
 function pastePlain(e){
   e.preventDefault();
   const raw=e.clipboardData?.getData('text/plain')||'';
   document.execCommand('insertText',false,raw.slice(0,MAX_EDITOR_TEXT));
   snapshot();
 }
 return <div className="ai-personal-workspace">
   <section className="ai-style-editor">
     <h3><BookOpen size={18}/> Mój styl pisania</h3>
     <p>Indywidualny profil autora w wybranej kancelarii. AI korzysta z zaakceptowanych wzorców wyłącznie w przyszłych projektach; nie trenuje modelu na danych innych prawników.</p>
     <label className="ai-style-toggle"><input type="checkbox" checked={style.active} onChange={e=>setStyle(old=>({...old,active:e.target.checked}))}/> Uwzględniaj mój styl w przyszłych pismach</label>
     <label className="ai-style-field">Wskazówki dotyczące stylu
       <textarea value={style.style_rules} maxLength={3000} rows={4} onChange={e=>setStyle(old=>({...old,style_rules:e.target.value}))}
         placeholder="Np. argumentacja w tekście ciągłym, jasne petitum, rzeczowy i stanowczy ton, bez zbędnych ozdobników."/>
     </label>
     <label className="ai-style-field">Anonimowy przykład mojego stylu (opcjonalnie)
       <textarea value={style.style_example} maxLength={4000} rows={4} onChange={e=>setStyle(old=>({...old,style_example:e.target.value}))}
         placeholder="Wklej krótki anonimowy fragment własnej argumentacji, bez danych klientów, sygnatur i informacji poufnych."/>
     </label>
     <button type="button" className="lx-btn" disabled={savingStyle} onClick={saveStyle}><Save size={15}/>{savingStyle?'Zapisywanie…':'Zapisz profil stylu'}</button>
     <div className="ai-approved-samples">
       <h4>Zaakceptowane fragmenty jako wzorce ({samples.length})</h4>
       {samples.map(row=><div key={row.id} className="ai-approved-sample">
         <p>{row.sample_text.slice(0,320)}{row.sample_text.length>320?'…':''}</p>
         <div><button type="button" className="lx-btn" onClick={()=>toggleSample(row)}>{row.active?'Wyłącz wzorzec':'Włącz wzorzec'}</button>
         <button type="button" className="lx-btn" onClick={()=>deleteSample(row)}><Trash2 size={13}/> Usuń</button></div>
       </div>)}
       {!samples.length&&<p>Nie zapisano jeszcze zaakceptowanych fragmentów.</p>}
     </div>
     <p className="ai-style-note">Wzorce pozostają prywatne dla Twojego konta. Przed zatwierdzeniem usuń dane identyfikujące; w pilotażu zatwierdzone wzorce mogą być przesyłane do OpenAI przy redakcji pism. Nie zapisuj poufnych danych w przykładach.</p>
   </section>
   {canEdit&&run?.state==='complete'&&<section className="ai-draft-editor">
     <h3><Pencil size={18}/> Edytor pisma procesowego</h3>
     <p>Popraw i sformatuj treść jak w edytorze tekstu. Wynik Legal Expert i wcześniejsza opinia Legal Reviewer pozostają niezmienione.</p>
     <div className="ai-editor-toolbar" role="toolbar" aria-label="Formatowanie pisma">
       <button type="button" title="Pogrubienie" onMouseDown={e=>e.preventDefault()} onClick={()=>toolbar('bold')}><Bold size={16}/></button>
       <button type="button" title="Kursywa" onMouseDown={e=>e.preventDefault()} onClick={()=>toolbar('italic')}><Italic size={16}/></button>
       <button type="button" title="Podkreślenie" onMouseDown={e=>e.preventDefault()} onClick={()=>toolbar('underline')}><Underline size={16}/></button>
       <button type="button" title="Nagłówek" onMouseDown={e=>e.preventDefault()} onClick={()=>toolbar('formatBlock','h2')}><Heading2 size={16}/></button>
       <button type="button" title="Akapit" onMouseDown={e=>e.preventDefault()} onClick={()=>toolbar('formatBlock','p')}>¶</button>
       <button type="button" title="Lista punktowana" onMouseDown={e=>e.preventDefault()} onClick={()=>toolbar('insertUnorderedList')}><List size={16}/></button>
       <button type="button" title="Lista numerowana" onMouseDown={e=>e.preventDefault()} onClick={()=>toolbar('insertOrderedList')}><ListOrdered size={16}/></button>
       <button type="button" title="Wyrównaj do lewej" onMouseDown={e=>e.preventDefault()} onClick={()=>toolbar('justifyLeft')}><AlignLeft size={16}/></button>
       <button type="button" title="Wyśrodkuj" onMouseDown={e=>e.preventDefault()} onClick={()=>toolbar('justifyCenter')}><AlignCenter size={16}/></button>
       <button type="button" title="Wyjustuj" onMouseDown={e=>e.preventDefault()} onClick={()=>toolbar('justifyFull')}><AlignJustify size={16}/></button>
     </div>
     <div ref={editor} className="ai-rich-document" contentEditable={loadedRunId===run.id}
       role="textbox" aria-multiline="true" aria-label="Edytowalne pismo procesowe" suppressContentEditableWarning
       onInput={snapshot} onPaste={pastePlain}/>
     <div className="ai-editor-actions">
       <button className="lx-btn primary" type="button" disabled={!dirty||savingDraft||!loadedRunId} onClick={saveDraft}>
         <Save size={15}/>{savingDraft?'Zapisywanie…':'Zapisz pismo'}
       </button>
       <button className="lx-btn" type="button" disabled={!loadedRunId||exporting} onClick={downloadDocx}><FileDown size={15}/>{exporting?'Eksport…':'Eksport DOCX'}</button>
       <button className="lx-btn" type="button" disabled={!loadedRunId} onClick={downloadTxt}>TXT</button>
       {!dirty&&loadedRunId&&<span className="ai-editor-saved"><CheckCircle2 size={15}/> Pismo zapisane</span>}
       {dirty&&<span className="ai-style-note">Niezapisane zmiany</span>}
     </div>
     <div className="ai-learn-approved">
       <h4><BookOpen size={16}/> Udoskonalanie stylu po zaakceptowaniu zmian</h4>
       <p>Zaznacz anonimowy fragment poprawionego pisma, przejrzyj go, a następnie świadomie zaakceptuj jako wzorzec.</p>
       <button type="button" className="lx-btn" onMouseDown={e=>e.preventDefault()} onClick={selectedExcerpt}><Copy size={14}/> Pobierz zaznaczony fragment</button>
       <textarea rows={5} maxLength={3000} value={sample} onChange={e=>{setSample(e.target.value);setConsent(false)}} placeholder="Fragment własnego, zaakceptowanego tekstu bez danych klientów, adresów, nazw stron, dat i sygnatur."/>
       <label className="ai-style-toggle"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>
         Zatwierdzam, że fragment jest zanonimizowany i wyrażam zgodę na jego wykorzystanie przy moich przyszłych projektach AI.</label>
       <button className="lx-btn" type="button" disabled={!consent||sample.trim().length<30||savingSample} onClick={addSample}><Plus size={15}/>{savingSample?'Zapisywanie…':'Zapisz zaakceptowany wzorzec'}</button>
     </div>
     <p className="ai-style-note">Eksport DOCX jest przeznaczony do dalszej edycji w Wordzie. Nie przenosi automatycznie przypisów, pełnego układu akt, obrazów ani wcześniejszej kontroli do poprawionej wersji — przed złożeniem pisma konieczna jest kontrola prawnika.</p>
   </section>}
   {error&&<p className="lx-error" role="alert">{error}</p>}
   {notice&&<p className="lx-success" role="status">{notice}</p>}
 </div>;
}

