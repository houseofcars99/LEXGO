import React,{useState} from 'react';
import {FileText,Upload,AlertTriangle,CheckCircle2,LoaderCircle} from 'lucide-react';

const MAX_FILE_BYTES=25*1024*1024;
const MAX_INPUT_CHARS=110000;
const PAGE_CAP=160;
const allowed=file=>/\.(pdf|docx)$/i.test(file.name);
function compact(text){return String(text||'').replace(/\u0000/g,'').replace(/[ \t]+/g,' ').replace(/\n{4,}/g,'\n\n\n');}
async function pdfText(file,onPage){
 // Parse in browser: file bytes are not sent to any external service.
 const pdfjs=await import('pdfjs-dist');
 const worker=(await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
 pdfjs.GlobalWorkerOptions.workerSrc=worker;
 const raw=new Uint8Array(await file.arrayBuffer());
 const task=pdfjs.getDocument({data:raw,useSystemFonts:true});
 const pdf=await task.promise;
 try{
  const parts=[],blank=[];
  let size=0;
  const maxPages=Math.min(pdf.numPages,PAGE_CAP);
  for(let page=1;page<=maxPages;page++){
   const sheet=await pdf.getPage(page);
   const items=(await sheet.getTextContent()).items;
   let line='',prevY=null,arr=[];
   for(const chunk of items){
     if(!('str' in chunk))continue;
     const y=chunk.transform?.[5]??null;
     if(prevY!==null&&y!==null&&Math.abs(prevY-y)>5&&line.trim()){arr.push(line.trim());line='';}
     line+=chunk.str+(chunk.hasEOL?'\n':' ');
     prevY=y;
   }
   if(line.trim())arr.push(line.trim());
   const pageText=compact(arr.join('\n'));
   if(pageText.length<45)blank.push(page);
   parts.push('[Strona '+page+']\n'+pageText);
   size+=pageText.length;
   onPage?.(page,maxPages);
   if(size>MAX_INPUT_CHARS)break;
  }
  return {text:parts.join('\n\n'),pages:pdf.numPages,
    warnings:[...(blank.length?['Strony bez rozpoznawalnego tekstu (skan/obraz): '+blank.slice(0,20).join(', ')+'. OCR nie jest jeszcze dostępny.']:[]),
      ...(pdf.numPages>maxPages?['Wczytano maksymalnie '+maxPages+' stron z '+pdf.numPages+'.']:[]),
      ...(size>MAX_INPUT_CHARS?['Ograniczenie długości tekstu: pozostałe strony pominięto.']:[])]};
 }finally{await pdf.destroy();}
}
async function docxText(file){
 const mammoth=await import('mammoth/mammoth.browser');
 const parser=mammoth.default||mammoth;
 const parsed=await parser.extractRawText({arrayBuffer:await file.arrayBuffer()});
 const text=compact(parsed.value);
 return {text,pages:null,warnings:(parsed.messages||[]).filter(x=>x.type==='warning').map(x=>String(x.message).slice(0,170)).slice(0,5)};
}
export default function AiDocumentImporter({disabled,onExtract,existingLength=0}){
 const [rows,setRows]=useState([]);
 const [busy,setBusy]=useState(false);
 const [progress,setProgress]=useState('');
 async function selectFiles(e){
   const files=Array.from(e.target.files||[]).slice(0,8);
   e.target.value='';
   if(disabled||busy||!files.length)return;
   setBusy(true);setProgress('Wczytywanie plików…');
   let remaining=Math.max(0,120000-existingLength);
   let extracted=[];
   let reports=[];
   for(const file of files){
     try{
       if(!allowed(file))throw Error('Dozwolone są wyłącznie PDF i DOCX.');
       if(file.size>MAX_FILE_BYTES)throw Error('Plik ma ponad 25 MB.');
       if(!remaining)throw Error('Wykorzystano limit materiału wejściowego.');
       const info=/\.pdf$/i.test(file.name)
         ?await pdfText(file,(page,total)=>setProgress(file.name+' — '+page+'/'+total+' stron'))
         :await docxText(file);
       const label='=== '+file.name.replace(/[\r\n]/g,' ').slice(0,160)+' ===\n';
       const body=info.text.trim().slice(0,Math.max(0,remaining-label.length-4));
       if(body.length<30)throw Error('Nie znaleziono wystarczającego tekstu. To może być skan wymagający OCR.');
       const chunk=label+body;
       remaining-=chunk.length+3;
       extracted.push(chunk);
       reports.push({name:file.name,ok:true,chars:body.length,pages:info.pages,
         warnings:[...info.warnings,...(body.length<info.text.trim().length?['Tekst skrócono do dostępnego limitu.']:[])]});
     }catch(err){reports.push({name:file.name,ok:false,error:String(err.message||err)});}
   }
   setRows(reports);
   setProgress('');
   setBusy(false);
   if(extracted.length)onExtract?.(extracted.join('\n\n'));
 }
 return <div className="ai-importer">
  <div className="ai-importer-head"><FileText size={17}/><b>Wczytaj pozew i załączniki (PDF/DOCX)</b></div>
  <p>Tekst dokumentów jest odczytywany lokalnie w przeglądarce. Możesz go przejrzeć w polu materiału i dopiero potem zatwierdzić wysłanie do AI.</p>
  <label className="ai-importer-drop">
   <Upload size={19}/>
   <span>{busy?'Trwa odczyt…':'Wybierz do 8 plików PDF lub DOCX'}</span>
   <small>Do 25 MB na plik · 160 stron z jednego PDF · bez OCR</small>
   <input type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" multiple
    disabled={disabled||busy} onChange={selectFiles}/>
  </label>
  {busy&&<p role="status"><LoaderCircle size={14}/> {progress}</p>}
  {rows.map((r,i)=><div className="ai-importer-result" key={r.name+i}>
   {r.ok?<CheckCircle2 size={16} color="#27846d"/>:<AlertTriangle size={16} color="#a86924"/>}
   <span><b>{r.name}</b> {r.ok?('· '+r.chars.toLocaleString('pl-PL')+' znaków'+(r.pages?' · '+r.pages+' stron':'')):'· '+r.error}
   {r.warnings?.map((w,j)=><small key={j}>{w}</small>)}
   </span>
  </div>)}
  <p className="ai-importer-note">Wersja tekstowa: nie analizuje grafik, tabel jako obrazów ani skanów bez warstwy tekstowej. Materiał ograniczony do 120 000 znaków, a AI może pomijać część szczegółów — zawsze sprawdź kompletność załączników.</p>
 </div>;
}
