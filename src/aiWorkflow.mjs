export const LEGACY_STAGES=[
 {id:'analyst',label:'Analityk akt',description:'Fakty, chronologia i dowody'},
 {id:'researcher',label:'Researcher prawny',description:'Propozycje źródeł do sprawdzenia'},
 {id:'strategist',label:'Strateg procesowy',description:'Strategia, zarzuty i ryzyka'},
 {id:'drafter',label:'Redaktor prawny',description:'Roboczy projekt pisma'},
 {id:'reviewer',label:'Kontroler jakości',description:'Weryfikacja projektu'}
];
export const MODE_STAGES={
 fast:[{id:'drafter',label:'Legal Expert',description:'Projekt i checklista (1 wywołanie)'}],
 standard:[
  {id:'drafter',label:'Legal Expert',description:'Pełny projekt pisma'},
  {id:'reviewer',label:'Legal Reviewer',description:'Niezależna kontrola projektu'}
 ],
 deep:[
  {id:'drafter',label:'Legal Expert — DEEP',description:'Rozbudowana analiza i projekt'},
  {id:'reviewer',label:'Legal Reviewer — DEEP',description:'Rozszerzona kontrola argumentów i źródeł'}
 ]
};
const EDITOR_STAGE={id:'editor',label:'Legal Editor',description:'Spójny projekt po recenzji'};
export const V3_MODE_STAGES={fast:MODE_STAGES.fast,standard:[...MODE_STAGES.standard,EDITOR_STAGE],deep:[...MODE_STAGES.deep,EDITOR_STAGE]};
export function finalDraft(run){return String(run?.responses?.editor?.content||run?.responses?.drafter?.content||'');}
export const MODES=[
 {id:'fast',title:'FAST',subtitle:'Proste pisma · 1 agent + źródła'},
 {id:'standard',title:'STANDARD',subtitle:'Pisma procesowe · 3 agenty'},
 {id:'deep',title:'DEEP',subtitle:'Sprawy złożone · 3 agenty'}
];
export function stagesFor(run){
 return Number(run?.workflow_version||1)===1?LEGACY_STAGES:
  (Number(run?.workflow_version)===3?(V3_MODE_STAGES[run?.mode]||V3_MODE_STAGES.standard):(MODE_STAGES[run?.mode]||MODE_STAGES.standard));
}
export function summaryUsage(rows=[]){
 return rows.reduce((a,r)=>({
  count:a.count+1,
  input:a.input+Number(r.input_tokens||0),
  cached:a.cached+Number(r.cached_input_tokens||0),
  output:a.output+Number(r.output_tokens||0),
  usd:a.usd+Number(r.estimated_cost_usd||0),
  unknown:a.unknown+(!r.estimate_available?1:0)
 }),{count:0,input:0,cached:0,output:0,usd:0,unknown:0});
}
export function patchDraft(draft,revisions=[]){
 let text=String(draft||'');
 const applied=[];
 const skipped=[];
 for(const r of revisions){
  if(r.state!=='complete'||!r.replacement){skipped.push(r.id);continue;}
  const old=String(r.original_excerpt||'');
  if(!old||text.split(old).length!==2){skipped.push(r.id);continue;}
  text=text.replace(old,String(r.replacement));
  applied.push(r.id);
 }
 return {text,applied,skipped};
}
// Keep court-facing text and the internal quality report separate. Existing
// combined export remains available for compatibility with archived workflows.
export function documentExport(run,revisions=[]){
 return patchDraft(finalDraft(run),revisions).text;
}
export function reviewExport(run,revisions=[]){
 const stages=['drafter','reviewer','editor'].filter(key=>run?.responses?.[key]);
 const amended=patchDraft(finalDraft(run),revisions);
 return ['LEXGO AI — RAPORT WEWNĘTRZNY, NIE JEST CZĘŚCIĄ PISMA',
  ...stages.map(key=>{
   const r=run.responses[key];
   const notes=[...new Set([...(r.issues||[]),...(r.required_verification||[]),...(r.research_notes||[])])];
   const sources=(r.public_sources||[]).map(x=>[x.title,x.url,x.level==='text'?'odczytane fragmenty':'metadane',x.note].filter(Boolean).join(' — '));
   return key.toUpperCase()+'\n'+(key==='reviewer'?String(r.content||'')+'\n':'')+[...notes,...sources].map(x=>'- '+x).join('\n');
  }),
  ...(amended.applied.length?['Po zmianie fragmentów wymagana ponowna kontrola.']:[]),
  'Projekt i źródła wymagają kontroli prawnika przed wykorzystaniem.'
 ].join('\n\n');
}
export function draftExport(run,revisions=[]){
 const base=finalDraft(run);
 const amended=patchDraft(base,revisions);
 let text='LEXGO AI — ROBOCZY PROJEKT DO WERYFIKACJI PRZEZ PRAWNIKA\n\n'+amended.text;
 const check=run?.responses?.reviewer;
 if(check){
  text+='\n\n=== RAPORT KONTROLI (DOTYCZY PIERWOTNEJ WERSJI) ===\n'+String(check.content||'');
  if(Array.isArray(check.required_verification))
    text+='\n\nDO WERYFIKACJI:\n'+check.required_verification.map(x=>'- '+x).join('\n');
 }
 const editor=run?.responses?.editor;
 if(editor?.required_verification?.length)text+='\n\n=== PO REDAKCJI — DO WERYFIKACJI ===\n'+editor.required_verification.map(x=>'- '+x).join('\n');
 if(amended.applied.length){
  text+='\n\n=== INFORMACJA O ZMIANACH ===\nZastosowano '+amended.applied.length+
   ' propozycji redakcji fragmentów. Po zmianach wymagany jest ponowny przegląd pisma przez prawnika.';
 }
 return text;
}


// Each request completes and persists exactly one batch/stage. A pause never
// cancels an already metered request; resumption asks the server for the next step.
export async function runIntegratedWorkflow({invokeNext,onStep=()=>{},shouldContinue=()=>true,maxSteps=120}){
 for(let i=0;i<maxSteps;i++){
  if(!shouldContinue())return {state:'paused',steps:i};
  const result=await invokeNext();
  if(!result?.ok||!['audit','draft'].includes(result.phase))throw Error('AI_INVALID_WORKFLOW_RESPONSE');
  await onStep(result);
  if(result.phase==='draft'&&result.state==='complete')return {state:'complete',steps:i+1};
 }
 return {state:'paused',steps:maxSteps};
}
