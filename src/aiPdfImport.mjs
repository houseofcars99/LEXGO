// The PDF.js 6 document proxy has no destroy(): its loading task owns the worker.
export async function openPdfDocument(pdfjs,data){
 const task=pdfjs.getDocument({data,useSystemFonts:true,isEvalSupported:false});
 let closed=false;
 async function close(){
  if(closed)return true;
  closed=true;
  try{await task.destroy();return true;}catch{return false;}
 }
 try{return {pdf:await task.promise,close};}
 catch(error){await close();throw error;}
}
export const acceptedDocument=file=>/\.(pdf|docx)$/i.test(file?.name||'');
export const documentKey=file=>JSON.stringify([file.name,file.size,file.lastModified]);
// Add selections without discarding files queued in earlier chooser operations.
export function mergeDocumentSelection(previous,incoming){
 const files=new Map(previous.map(file=>[documentKey(file),file]));
 for(const file of incoming)if(acceptedDocument(file))files.set(documentKey(file),file);
 return [...files.values()];
}
