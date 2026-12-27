import React,{useEffect,useState} from 'react';
import {Pencil,Save,BookOpen,FileDown,CheckCircle2} from 'lucide-react';

const MAX_DRAFT=60000;
const initialStyle={style_rules:'',style_example:'',active:false};
export default function AiDraftEditor({db,orgId,userId,run}){
 const [style,setStyle]=useState(initialStyle);
 const [edited,setEdited]=useState('');
 const [loadedRunId,setLoadedRunId]=useState('');
 const [dirty,setDirty]=useState(false);
 const [savingDraft,setSavingDraft]=useState(false);
 const [savingStyle,setSavingStyle]=useState(false);
 const [notice,setNotice]=useState('');
 const [error,setError]=useState('');
 const draft=String(run?.responses?.drafter?.content||'');
 const canEdit=Boolean(run?.id&&draft);
 useEffect(()=>{
   let live=true;
   setStyle(initialStyle);setNotice('');setError('');
   if(!orgId||!userId)return()=>{live=false};
   db.from('ai_writing_styles').select('style_rules,style_example,active')
     .eq('organization_id',orgId).eq('user_id',userId).maybeSingle()
     .then(({data,error:e})=>{
       if(!live)return;
       if(e)setError('Nie można wczytać profilu stylu: '+e.message);
       else setStyle({...initialStyle,...(data||{})});
     });
   return()=>{live=false};
 },[db,orgId,userId]);
 useEffect(()=>{
   let live=true;
   setDirty(false);setLoadedRunId('');setNotice('');setError('');
   setEdited(draft);
   if(!run?.id||!orgId||!userId)return()=>{live=false};
   db.from('ai_edited_drafts').select('content')
     .eq('run_id',run.id).eq('organization_id',orgId).eq('user_id',userId).maybeSingle()
     .then(({data,error:e})=>{
       if(!live)return;
       if(e)setError('Nie można wczytać poprawionego pisma: '+e.message);
       else setEdited(data?.content||draft);
       setLoadedRunId(run.id);
     });
   return()=>{live=false};
 },[db,orgId,userId,run?.id,draft]);
 async function saveDraft(){
   if(!canEdit||savingDraft||!loadedRunId||loadedRunId!==run.id)return;
   if(!edited.trim()||edited.length>MAX_DRAFT){setError('Pismo musi zawierać od 1 do 60 000 znaków.');return;}
   setSavingDraft(true);setError('');setNotice('');
   try{
     const {error:e}=await db.from('ai_edited_drafts').upsert({
       run_id:run.id,organization_id:orgId,user_id:userId,
       content:edited,updated_at:new Date().toISOString()
     },{onConflict:'run_id'});
     if(e)throw e;
     setDirty(false);
     setNotice('Zapisano edytowane pismo. Oryginał wygenerowany przez AI pozostał bez zmian.');
   }catch(e){setError(e.message||'Nie można zapisać pisma.');}
   finally{setSavingDraft(false)}
 }
 async function saveStyle(){
   if(savingStyle)return;
   if(style.style_rules.length>3000||style.style_example.length>4000){setError('Przekroczono limit długości profilu stylu.');return;}
   if(style.active&&!style.style_rules.trim()&&!style.style_example.trim()){
     setError('Wpisz wskazówki lub anonimowy przykład, aby aktywować styl.');return;
   }
   setSavingStyle(true);setError('');setNotice('');
   try{
     const {error:e}=await db.from('ai_writing_styles').upsert({
       organization_id:orgId,user_id:userId,
       style_rules:style.style_rules.trim(),style_example:style.style_example.trim(),
       active:style.active,updated_at:new Date().toISOString()
     },{onConflict:'organization_id,user_id'});
     if(e)throw e;
     setNotice(style.active?'Zapisano aktywny profil. Następne pisma będą uwzględniały Twój styl.':'Zapisano profil. Personalizacja jest wyłączona.');
   }catch(e){setError(e.message||'Nie można zapisać profilu stylu.');}
   finally{setSavingStyle(false);}
 }
 function download(){
   const blob=new Blob(['LEXGO AI — EDYTOWANY PROJEKT DO KONTROLI PRZEZ PRAWNIKA\n\n'+edited],{type:'text/plain;charset=utf-8'});
   const url=URL.createObjectURL(blob);
   const a=document.createElement('a');a.href=url;a.download='lexgo-pismo-edytowane.txt';a.click();
   setTimeout(()=>URL.revokeObjectURL(url),5000);
 }
 return <div className="ai-personal-workspace">
   <section className="ai-style-editor">
     <h3><BookOpen size={18}/> Mój styl pisania</h3>
     <p>Indywidualny profil prawnika w tej kancelarii. AI będzie go uwzględniać w nowych projektach, ale nie będzie trenować osobnego modelu.</p>
     <label className="ai-style-toggle">
       <input type="checkbox" checked={style.active} onChange={e=>setStyle(old=>({...old,active:e.target.checked}))}/>
       Uwzględniaj mój styl w przyszłych pismach
     </label>
     <label className="ai-style-field">Wskazówki dotyczące stylu
       <textarea value={style.style_rules} maxLength={3000} rows={4} onChange={e=>setStyle(old=>({...old,style_rules:e.target.value}))}
         placeholder="Np. argumentacja w tekście ciągłym, jasne petitum, rzeczowy i stanowczy ton, bez zbędnych ozdobników. Rozróżniaj fakty od twierdzeń strony przeciwnej."/>
     </label>
     <label className="ai-style-field">Anonimowy przykład mojego stylu (opcjonalnie)
       <textarea value={style.style_example} maxLength={4000} rows={5} onChange={e=>setStyle(old=>({...old,style_example:e.target.value}))}
         placeholder="Wklej krótki, zanonimizowany przykład własnej argumentacji. Nie umieszczaj danych klientów, adresów, sygnatur ani informacji objętych tajemnicą zawodową."/>
     </label>
     <p className="ai-style-note">Przykład trafia do treści kolejnych zapytań API wyłącznie po aktywowaniu profilu. Może zawierać tylko materiał dopuszczony do zewnętrznego przetwarzania. Styl jest prywatny dla Twojego konta, a nie współdzielony z innymi kancelariami.</p>
     <button type="button" className="lx-btn" disabled={savingStyle} onClick={saveStyle}><Save size={15}/>{savingStyle?'Zapisywanie…':'Zapisz profil stylu'}</button>
   </section>
   {canEdit&&run?.state==='complete'&&<section className="ai-draft-editor">
     <h3><Pencil size={18}/> Edytuj gotowe pismo</h3>
     <p>Możesz swobodnie zmieniać treść projektu. Edycja nie nadpisuje oryginalnego wyniku Legal Expert ani oceny Legal Reviewer.</p>
     <textarea aria-label="Edytowalne pismo procesowe" rows={23} spellCheck value={edited}
       maxLength={MAX_DRAFT} disabled={!loadedRunId||loadedRunId!==run.id}
       onChange={e=>{setEdited(e.target.value);setDirty(true);}}/>
     <div className="ai-editor-actions">
       <button className="lx-btn primary" type="button" disabled={!dirty||savingDraft||!loadedRunId} onClick={saveDraft}>
         <Save size={15}/>{savingDraft?'Zapisywanie…':'Zapisz poprawione pismo'}
       </button>
       <button className="lx-btn" type="button" disabled={!edited} onClick={download}><FileDown size={15}/> Eksport TXT</button>
       {!dirty&&loadedRunId&&<span className="ai-editor-saved"><CheckCircle2 size={15}/> Zmiany zapisane</span>}
       {dirty&&<span className="ai-style-note">Niezapisane zmiany</span>}
     </div>
     <p className="ai-style-note">Aby AI naśladował Twój sposób formułowania argumentacji, przenieś wybrany anonimowy fragment do pola przykładu stylu i zapisz aktywny profil. Nie korzystamy automatycznie z treści akt innych spraw.</p>
   </section>}
   {error&&<p className="lx-error" role="alert">{error}</p>}
   {notice&&<p className="lx-success" role="status">{notice}</p>}
 </div>;
}
