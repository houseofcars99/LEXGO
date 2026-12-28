import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {openPdfDocument,mergeDocumentSelection,documentKey} from '../src/aiPdfImport.mjs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

// A real, generated test PDF: no client material or external API calls.
function pdfFixture(count,label){
 const parts=['<< /Type /Catalog /Pages 2 0 R >>','', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
 const kids=[];
 for(let page=1;page<=count;page++){
  const p=parts.length+1, stream=p+1;
  kids.push(p+' 0 R');
  const content=`BT /F1 14 Tf 50 700 Td (${label} ${page}) Tj ET`;
  parts.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${stream} 0 R >>`,`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
 }
 parts[1]=`<< /Type /Pages /Count ${count} /Kids [${kids.join(' ')}] >>`;
 let pdf='%PDF-1.4\n';const offsets=[0];
 for(const [i,obj] of parts.entries()){offsets.push(pdf.length);pdf+=`${i+1} 0 obj\n${obj}\nendobj\n`;}
 const start=pdf.length;
 pdf+=`xref\n0 ${offsets.length}\n0000000000 65535 f \n`+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
 return new TextEncoder().encode(pdf);
}
test('PDF.js 6 opens and releases two real PDFs, 101 pages in total',async()=>{
 let total=0;
 for(const [count,label] of [[1,'Pozew'],[100,'Zalacznik']]){
  const handle=await openPdfDocument(pdfjs,pdfFixture(count,label));
  assert.equal(handle.pdf.numPages,count);
  assert.equal(typeof handle.pdf.destroy,'undefined');
  try{for(let p=1;p<=count;p++){
   const page=await handle.pdf.getPage(p);
   const text=(await page.getTextContent()).items.map(x=>x.str||'').join(' ');
   assert.match(text,new RegExp(`${label} ${p}\\b`));total++;page.cleanup();
  }}finally{assert.equal(await handle.close(),true);assert.equal(await handle.close(),true);}
 }
 assert.equal(total,101);
});
test('broken PDF releases loading task and does not invalidate next file',async()=>{
 await assert.rejects(openPdfDocument(pdfjs,new TextEncoder().encode('not a PDF')));
 const next=await openPdfDocument(pdfjs,pdfFixture(2,'Test'));
 assert.equal(next.pdf.numPages,2);assert.equal(await next.close(),true);
});
test('loading-task cleanup runs after rejection and does not mask original error',async()=>{
 let cleanup=0;const api={getDocument:()=>({promise:Promise.reject(Error('parse failed')),destroy:async()=>{cleanup++;throw Error('cleanup failed');}})};
 await assert.rejects(openPdfDocument(api,new Uint8Array()),/parse failed/);assert.equal(cleanup,1);
});
test('chooser and drag/drop selections accumulate; duplicate file and wrong type are ignored',()=>{
 const a={name:'pozew.pdf',size:10,lastModified:1},b={name:'zalaczniki.PDF',size:100,lastModified:2},c={name:'dodatkowy.docx',size:5,lastModified:3};
 const merged=mergeDocumentSelection(mergeDocumentSelection([],[a,b]),[c,{...a},{name:'invalid.exe'}]);
 assert.deepEqual(merged,[{...a},b,c]);assert.notEqual(documentKey(a),documentKey({...a,size:11}));
});
test('importer uses a single PDF loading task and keeps failed files queued',()=>{
 const importer=readFileSync(new URL('../src/AiDocumentImporter.jsx',import.meta.url),'utf8');
 assert.doesNotMatch(importer,/\b(?:pdf|doc)\.destroy\(/);
 assert.equal((importer.match(/openPdfDocument\(pdfjs,/g)||[]).length,1);
 assert.match(importer,/extractPdf\(pdfHandle.pdf,/);
 assert.match(importer,/files.filter\(file=>!succeeded.has\(documentKey\(file\)\)\)/);
 assert.match(importer,/multiple\s+disabled=/);
 assert.match(importer,/onDrop=/);
});
