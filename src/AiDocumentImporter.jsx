import React,{useEffect,useRef,useState} from 'react';
import {FileText,Upload,AlertTriangle,CheckCircle2,LoaderCircle,Trash2} from 'lucide-react';

import {openPdfDocument,acceptedDocument,documentKey,mergeDocumentSelection} from './aiPdfImport.mjs';
const tidy=text=>String(text||'').replace(/\u0000/g,'').replace(/[ \t]+/g,' ').replace(/\n{4,}/g,'\n\n\n');
const errorText=e=>String(e?.message||e||'Nieznany błąd').slice(0,350);

/** OCR runs on rasterized pages in the user's browser; images never leave the browser.
 * All OCR worker, core and language assets are hosted on the lexGO origin.
 * A single worker is reused for every scanned page of the uploaded document.
 */
async function extractPdf(pdf,onProgress,onPages,{ocrEnabled=true}={}){
 let ocrWorker=null,ocrPages=0,unreadable=0,lowConfidence=0,ocrFailure=null;
 try{
  let batch=[];
  for(let page=1;page<=pdf.numPages;page++){
   const sheet=await pdf.getPage(page);
   try{
    const chunks=(await sheet.getTextContent()).items;
    const lines=[];let line='',previousY=null;
    for(const chunk of chunks){
     if(!('str' in chunk))continue;
     const y=chunk.transform?.[5]??null;
     if(previousY!==null&&y!==null&&Math.abs(previousY-y)>5&&line.trim()){
      lines.push(line.trim());line='';
     }
     line+=chunk.str+(chunk.hasEOL?'\n':' ');
     previousY=y;
    }
    if(line.trim())lines.push(line.trim());
    let content=tidy(lines.join('\n')).trim();
    let ocrMethod='text',confidence=null;
    if(content.length<80&&ocrEnabled&&!ocrFailure){
     try{
     onProgress?.(page,pdf.numPages,'OCR: odczyt skanu '+page+'/'+pdf.numPages);
     if(!ocrWorker){
      const ocr=await import('tesseract.js');
      const assetRoot=new URL('/assets/ocr/',window.location.origin).href;
      ocrWorker=await ocr.createWorker(['pol','eng'],1,{workerPath:assetRoot+'worker.min.js',corePath:assetRoot+'core/',langPath:assetRoot+'lang/',workerBlobURL:false,cacheMethod:'none',gzip:true});
     }
     const baseViewport=sheet.getViewport({scale:1});
     const scale=Math.min(2,Math.sqrt(10000000/(baseViewport.width*baseViewport.height)));
     const viewport=sheet.getViewport({scale});
     const canvas=document.createElement('canvas');
     canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
     const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
     if(!ctx)throw Error('Nie można uruchomić OCR: brak kontekstu canvas.');
     try{
      ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
      await sheet.render({canvas,canvasContext:ctx,viewport}).promise;
      const result=await ocrWorker.recognize(canvas);
      const recognized=tidy(result.data?.text||'').trim();
      confidence=Number.isFinite(result.data?.confidence)?result.data.confidence:null;
      if(recognized.length>content.length){content=recognized;ocrMethod='tesseract';ocrPages++;}
      if(confidence!==null&&confidence<65)lowConfidence++;
     }finally{canvas.width=0;canvas.height=0;}
     }catch(e){ocrFailure=String(e?.message||e||'OCR niedostępny').slice(0,200);}
    }
    if(content.length<30){unreadable++;ocrMethod='unreadable';}
    if(content.length>240000)throw Error('Strona '+page+' jest wyjątkowo obszerna; wymaga podziału na części.');
    batch.push({page_number:page,content:content||'[NIECZYTELNA STRONA — należy zweryfikować skan ręcznie]',
      ocr_method:ocrMethod,ocr_confidence:confidence});
    if(batch.length>=8){await onPages(batch);batch=[];}
    onProgress?.(page,pdf.numPages,'Zaindeksowano '+page+'/'+pdf.numPages+' stron');
   }finally{sheet.cleanup();}
  }
  if(batch.length)await onPages(batch);
  const warnings=[];
  if(ocrPages)warnings.push('Rozpoznano OCR '+ocrPages+' stron (polski i angielski); sprawdź nazwiska, kwoty i daty.');
  if(unreadable)warnings.push(unreadable+' stron nadal bez czytelnego tekstu — konieczna kontrola ręczna.');
  if(lowConfidence)warnings.push(lowConfidence+' stron OCR miało niską ocenę pewności odczytu.');
  if(ocrFailure)warnings.push('OCR przerwano z powodu błędu: '+ocrFailure+'. Resztę tekstu zaindeksowano, skany wymagają kontroli.');
  if(!ocrEnabled)warnings.push('OCR wyłączony: skany bez tekstu mogą być nieczytelne.');
  return {pages:pdf.numPages,warnings};
 }finally{if(ocrWorker)try{await ocrWorker.terminate();}catch{/* OCR cleanup must not invalidate saved pages. */}}
}
function splitDocx(text){
 const max=12000;
 const pages=[];let current='';
 const lines=tidy(text).split('\n');
 for(const line of lines){
  if(current.length+line.length+1>max&&current){
   pages.push(current);current='';
  }
  if(line.length>max){
   let remainder=line;
   while(remainder.length>max){pages.push(remainder.slice(0,max));remainder=remainder.slice(max);}
   current+=remainder+'\n';
  }else current+=line+'\n';
 }
 if(current.trim())pages.push(current.trim());
 return pages;
}
async function extractDocx(file,onPages){
 const mammoth=await import('mammoth/mammoth.browser');
 const parser=mammoth.default||mammoth;
 const parsed=await parser.extractRawText({arrayBuffer:await file.arrayBuffer()});
 const parts=splitDocx(parsed.value);
 if(!parts.length)throw Error('DOCX nie zawiera rozpoznawalnego tekstu.');
 for(let index=0;index<parts.length;index+=8){
  await onPages(parts.slice(index,index+8).map((text,j)=>({page_number:index+j+1,content:text})));
 }
 return {pages:parts.length,warnings:['DOCX podzielono na '+parts.length+' fragmentów tekstu (numer fragmentu nie oznacza numeru strony Word).',
  ...(parsed.messages||[]).filter(x=>x.type==='warning').map(x=>String(x.message).slice(0,170)).slice(0,4)]};
}
export default function AiDocumentImporter({db,orgId,caseId,disabled,onIndexed,onPendingChange}){
 const [rows,setRows]=useState([]);
 const [queue,setQueue]=useState([]);
 const [dragging,setDragging]=useState(false);
 const importLock=useRef(false);
 const [busy,setBusy]=useState(false);
 const [progress,setProgress]=useState('');
 const [ocrEnabled,setOcrEnabled]=useState(true);
 const [reports,setReports]=useState([]);
 const [error,setError]=useState('');
 async function reload(){
  if(!db||!orgId||!caseId){setRows([]);return;}
  const {data,error:e}=await db.from('ai_case_source_documents')
    .select('id,filename,source_type,page_count,indexed_count,state,created_at,uploaded_by')
    .eq('organization_id',orgId).eq('case_id',caseId)
    .order('created_at',{ascending:false}).limit(150);
  if(e)setError('Nie można odczytać indeksu akt: '+errorText(e));
  else setRows(data||[]);
 }
 useEffect(()=>{setRows([]);setQueue([]);setReports([]);setError('');reload();},[db,orgId,caseId]);
 useEffect(()=>{onPendingChange?.(busy||queue.length>0);},[busy,queue.length,onPendingChange]);
 async function removeDocument(doc){
  if(disabled||busy)return;
  setBusy(true);setError('');
  try{
   const {error:e}=await db.from('ai_case_source_documents')
    .delete().eq('id',doc.id).eq('organization_id',orgId).eq('case_id',caseId);
   if(e)throw e;
   await reload();onIndexed?.();
  }catch(e){setError('Nie można usunąć dokumentu: '+errorText(e));}
  finally{setBusy(false);}
 }
 function addFiles(files){
  if(disabled||busy||!caseId)return;
  const incoming=Array.from(files||[]);
  const rejected=incoming.filter(file=>!acceptedDocument(file));
  setError(rejected.length?'Pominięto '+rejected.length+' plików: obsługujemy PDF i DOCX.':'');
  setQueue(previous=>mergeDocumentSelection(previous,incoming));
 }
 function selectFiles(event){
  addFiles(event.target.files);
  event.target.value='';
 }
 async function importQueued(){
  if(disabled||busy||importLock.current||!queue.length||!caseId)return;
  importLock.current=true;
  const files=[...queue];
  setBusy(true);setError('');setReports([]);
  const results=[];
  const succeeded=new Set();
  try{
  for(const [index,file] of files.entries()){
   let docId=null,pdfHandle=null;
   const prefix='Plik '+(index+1)+'/'+files.length+' · ';
   try{
    if(!acceptedDocument(file))throw Error('Dozwolone są wyłącznie PDF i DOCX.');
    const type=/\.pdf$/i.test(file.name)?'pdf':'docx';
    setProgress(prefix+'Odczyt '+file.name+'…');
    // Determine PDF page count before creating document; DOCX chunk count after extraction.
    let docxParts=null,pageCount=0,docxWarnings=[];
    if(type==='pdf'){
     const pdfjs=await import('pdfjs-dist');
     const worker=(await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
     pdfjs.GlobalWorkerOptions.workerSrc=worker;
     pdfHandle=await openPdfDocument(pdfjs,new Uint8Array(await file.arrayBuffer()));
     pageCount=pdfHandle.pdf.numPages;
    }else{
     const mammoth=await import('mammoth/mammoth.browser');
     const parser=mammoth.default||mammoth;
     const parsed=await parser.extractRawText({arrayBuffer:await file.arrayBuffer()});
     docxParts=splitDocx(parsed.value);
     pageCount=docxParts.length;
     docxWarnings=(parsed.messages||[]).filter(x=>x.type==='warning').map(x=>String(x.message).slice(0,160));
    }
    if(!pageCount)throw Error('Dokument nie ma stron ani tekstu.');
    const session=await db.auth.getUser();
    const uploader=session.data?.user?.id;
    if(!uploader)throw Error('Zaloguj się ponownie.');
    const created=await db.from('ai_case_source_documents').insert({
      organization_id:orgId,case_id:caseId,uploaded_by:uploader,
      filename:file.name.slice(0,255),source_type:type,page_count:pageCount
    }).select('id').single();
    if(created.error)throw created.error;
    docId=created.data.id;
    let loaded=0;
    async function savePages(pages){
     const rows=pages.map(x=>({...x,document_id:docId,organization_id:orgId,case_id:caseId}));
     const {error:e}=await db.from('ai_case_source_pages').insert(rows);
     if(e)throw e;
     loaded+=rows.length;
     setProgress(prefix+file.name+' · zapisano '+loaded+'/'+pageCount+' stron/fragmentów');
    }
    let warnings=[];
    if(type==='pdf'){
     const res=await extractPdf(pdfHandle.pdf,(page,total,label)=>setProgress(prefix+file.name+' · '+(label||page+'/'+total+' stron')),savePages,{ocrEnabled});
     warnings=res.warnings;
    }else{
     for(let i=0;i<docxParts.length;i+=8){
      await savePages(docxParts.slice(i,i+8).map((text,j)=>({page_number:i+j+1,content:text})));
     }
     warnings=['DOCX: numery dotyczą fragmentów tekstu, nie stron oryginału.',...docxWarnings];
    }
    const completed=await db.rpc('ai_finalize_case_source',{p_document:docId,p_failed:false});
    if(completed.error)throw completed.error;
    results.push({name:file.name,ok:true,pages:pageCount,warnings});
    succeeded.add(documentKey(file));
   }catch(e){
    results.push({name:file.name,ok:false,error:errorText(e)});
    if(docId){try{await db.rpc('ai_finalize_case_source',{p_document:docId,p_failed:true});}catch{/* Existing failed import remains visible. */}}
   }finally{if(pdfHandle){const released=await pdfHandle.close();if(!released&&results.at(-1)?.ok)results.at(-1).warnings.push('Nie udało się potwierdzić zwolnienia zasobów PDF; zapisane strony pozostają w indeksie.');}}
   setReports([...results]);
   try{await reload();}catch(e){setError('Nie można odświeżyć indeksu: '+errorText(e));}
  }
  await onIndexed?.();
  }catch(e){setError('Nie można odświeżyć indeksu: '+errorText(e));}
  finally{importLock.current=false;setQueue(files.filter(file=>!succeeded.has(documentKey(file))));setProgress('');setBusy(false);}
 }
 const ready=rows.filter(x=>x.state==='ready'),count=ready.reduce((sum,x)=>sum+x.indexed_count,0);
 return <div className="ai-importer">
  <div className="ai-importer-head"><FileText size={17}/><b>Zaindeksuj akta PDF/DOCX bez limitu stron</b></div>
  <p>Wszystkie odczytywalne strony są zapisywane osobno, z nazwą dokumentu i numerem strony. AI wyszukuje istotne fragmenty. OCR działa lokalnie w przeglądarce. Tekst jest zapisywany w przestrzeni kancelarii. Przy uruchomieniu AI w pilotażu MP treść akt może trafić do OpenAI.</p>
  <label className="ai-style-toggle"><input type="checkbox" checked={ocrEnabled} disabled={busy}
     onChange={e=>setOcrEnabled(e.target.checked)}/> Rozpoznawaj tekst skanów (OCR polski + angielski w przeglądarce)</label>
  <label className={'ai-importer-drop'+(dragging?' ai-importer-dragging':'')}
    onDragOver={e=>{e.preventDefault();if(!disabled&&!busy&&caseId)setDragging(true);}}
    onDragLeave={()=>setDragging(false)} onDrop={e=>{e.preventDefault();setDragging(false);addFiles(e.dataTransfer.files);}}>
   <Upload size={19}/>
   <span>{busy?'Indeksowanie akt…':queue.length?'Dodaj kolejne pliki PDF lub DOCX':'Wybierz lub przeciągnij wiele plików PDF/DOCX'}</span>
   <small>Pozew i załączniki możesz wybrać razem albo w kilku turach</small>
   <input type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" multiple
    disabled={disabled||busy||!caseId} onChange={selectFiles}/>
  </label>
  {!!queue.length&&<div className="ai-importer-queue">
   <b>Do zaindeksowania: {queue.length} {queue.length===1?'plik':'plików'}</b>
   {!busy&&reports.some(r=>!r.ok)&&<p className="ai-importer-note">Nieukończone pliki pozostają w kolejce. Jeżeli w indeksie jest nieukończony wpis, usuń go przed ponowieniem. Możesz również usunąć plik z kolejki.</p>}
   {queue.map(file=><div className="ai-importer-result" key={documentKey(file)}><FileText size={15}/><span><b>{file.name}</b></span>
      <button type="button" className="lx-btn" title="Usuń z kolejki" aria-label={'Usuń z kolejki '+file.name} disabled={busy||disabled} onClick={()=>setQueue(previous=>previous.filter(x=>documentKey(x)!==documentKey(file)))}><Trash2 size={14}/></button></div>)}
   <div className="ai-editor-actions"><button type="button" className="lx-btn primary" disabled={busy||disabled||!caseId} onClick={importQueued}>{busy?'Indeksowanie…':'Zaindeksuj wszystkie pliki ('+queue.length+')'}</button>
   <button type="button" className="lx-btn" disabled={busy||disabled} onClick={()=>setQueue([])}>Wyczyść kolejkę</button></div>
  </div>}
  {busy&&<p role="status"><LoaderCircle size={14}/> {progress}</p>}
  {!!ready.length&&<p className="ai-importer-note"><b>Zaindeksowano {ready.length} dokumentów i {count.toLocaleString('pl-PL')} stron/fragmentów.</b> Źródła przypisane są do wybranej sprawy.</p>}
  {rows.map(x=><div className="ai-importer-result" key={x.id}>
    {x.state==='ready'?<CheckCircle2 size={16} color="#27846d"/>:<AlertTriangle size={16} color="#a86924"/>}
    <span><b>{x.filename}</b> · {x.indexed_count}/{x.page_count} {x.source_type==='pdf'?'stron':'fragmentów'}
     {x.state!=='ready'&&<small>Stan: {x.state==='failed'?'Import nieukończony — usuń i wczytaj ponownie.':'Indeksowanie trwa lub zostało przerwane.'}</small>}
    </span>
    <button type="button" className="lx-btn" title="Usuń dokument z indeksu" disabled={busy||disabled} onClick={()=>removeDocument(x)}><Trash2 size={14}/></button>
  </div>)}
  {reports.map((r,i)=><div className="ai-importer-result" key={r.name+i}>
   {r.ok?<CheckCircle2 size={16} color="#27846d"/>:<AlertTriangle size={16} color="#a86924"/>}
   <span><b>{r.name}</b>{r.ok?' · zapisano '+r.pages+' stron/fragmentów':' · '+r.error}
    {r.warnings?.map((w,j)=><small key={j}>{w}</small>)}
   </span>
  </div>)}
  {error&&<p className="lx-error">{error}</p>}
  <p className="ai-importer-note">Nie ma sztucznego obcięcia po 160 stronach ani 120 tys. znaków. Rzeczywista przepustowość zależy od pamięci urządzenia, rozmiaru pliku i infrastruktury. OCR rozpoznaje skany, ale wymaga sprawdzenia nazwisk, dat, kwot i jakości odczytu. Materiał do odpowiedzi AI jest wyszukiwany ze stron; nie oznacza to, że każdy fragment został automatycznie uwzględniony w każdym piśmie.</p>
 </div>;
}

