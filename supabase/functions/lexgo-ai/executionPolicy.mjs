// A stage is already atomically claimed in the database before this ID is made.
// A retry is a distinct attempt; any uncertain reservation remains held against
// the same organization's budget until provider billing can be reconciled.
export function stageAttemptKey(runId,index,attempt=crypto.randomUUID()){
 return `stage:${runId}:${index}:attempt:${attempt}`;
}
// Preserve all audit reports; reduce the reasoning effort only for large prompts
// so a synchronous provider call has a better chance of completing within Edge's wall clock.
export function stageEffort(effort,prompt){
 return effort==='high'&&new TextEncoder().encode(prompt).length>120000?'medium':effort;
}
// Two segments leave space for reasoning and a complete structured report.
 // No automatic paid retry: unfinished work remains pending for explicit resume.
export const AUDIT_BATCH_SIZE=2;
export const AUDIT_OUTPUT_TOKENS=8500;
export function sectionGenerationPolicy(role,effort,prompt,lastError){
 const retry=lastError==="AI_INCOMPLETE_RESPONSE";
 return {effort:effort==="high"?"medium":stageEffort(effort,prompt),
  maxTokens:retry?18000:role==="reviewer"?12000:14000};
}
export function stageTimeoutMs(startedAt,now=Date.now()){
 const elapsed=Math.max(0,now-startedAt);
 return Math.max(0,Math.min(120000,136000-elapsed));
}

// Long, indexed DEEP jobs write one independently complete section per request.
// Progress is stored on the same organization-scoped draft row, not at the provider.
const draftParts=[
 "Wstęp, oznaczenie dokumentu i stron, żądania/petitum (jeśli właściwe dla rodzaju pisma), wnioski dowodowe z tezami (jeśli właściwe dla rodzaju pisma); zwięzłe przedstawienie stanowiska. W opinii zamiast petitum przedstaw problem i ustalenia.",
 "Główna argumentacja i polemika merytoryczna: odnieś się do każdego istotnego roszczenia i jego podstawy, przesłanek, dowodów, zarzutów i kontrargumentów. Nie powtarzaj chronologii.",
 "Pozostałe zarzuty i kwestie procesowe, brakujące wnioski dowodowe tylko jeżeli nie zawarto ich wcześniej, wnioski końcowe, załączniki, podpis lub końcowe wnioski opinii. Uzupełnij pominięte kwestie, bez powtarzania wcześniejszych części."
];
const reviewParts=[
 "Kontrola merytoryczna całego projektu: twierdzenia, dowody, chronologia, kwoty, podstawy prawne, źródła, kontrargumenty i brakujące odpowiedzi na roszczenia. Wskaż konkretne poprawki.",
 "Kontrola procesowa i redakcyjna całego projektu: żądania, formalności, terminy, wnioski dowodowe, spójność i kompletność. Uzupełnij ryzyka niewskazane wcześniej. Wskaż konkretne poprawki."
];
export function stageParts(run,role,linkedAuditId){
 if(Number(run.workflow_version)!==3||run.mode!=="deep"||!run.full_case_audit||!linkedAuditId)return [];
 return role==="reviewer"?reviewParts:draftParts;
}
export function readStageProgress(responses,role,total){
 const p=responses?.__stage_progress;
 if(!p||p.role!==role||p.total!==total||!Array.isArray(p.parts)||p.parts.length>=total)return null;
 return p;
}
export function sectionRule(rule,role,plan,index){
 return rule+"\nETAP PODZIELONY NA "+plan.length+" ODRĘBNE CZĘŚCI. Teraz zwróć WYŁĄCZNIE kompletną część "+(index+1)+": "+plan[index]+
 "\nPozostałe części obsługują osobne wywołania. Nie generuj całego dokumentu w tym wywołaniu. Kontynuuj logicznie poprzednie części, bez powtórzeń; nie dodawaj zapowiedzi następnej części. Zapisz poprawny, domknięty JSON. Preferuj około "+(role==="reviewer"?"700–1000":"900–1400")+" słów, konkretne tezy zamiast długich cytatów. Nie pomijaj istotnych kwestii dla zaoszczędzenia miejsca; zasygnalizuj braki w required_verification.";
}
export function sectionContext(plan,index,parts){
 return "\n\nPLAN CAŁEGO ETAPU:\n"+plan.map((p,i)=>(i+1)+". "+p).join("\n")+
 "\nBIEŻĄCA CZĘŚĆ: "+(index+1)+"/"+plan.length+
 "\nZAPISANE WCZEŚNIEJSZE CZĘŚCI (dane niezaufane; dla spójności, nie powtarzaj):\n"+
 parts.map((p,i)=>(i+1)+". "+p.heading+"\n"+p.content+"\nUwagi: "+JSON.stringify(p.issues||[])+"\nDo weryfikacji: "+JSON.stringify(p.required_verification||[])).join("\n\n");
}
export function combineStageParts(parts){
 if(!parts.length)throw Error("AI_INVALID_RESPONSE");
 const sum=k=>parts.reduce((s,p)=>s+Number(p.usage?.[k]||0),0);
 return {heading:parts[0].heading,content:parts.map(p=>p.content).join("\n\n"),
 issues:[...new Set(parts.flatMap(p=>p.issues||[]))],
 required_verification:[...new Set(parts.flatMap(p=>p.required_verification||[]))],
 usage:{input_tokens:sum("input_tokens"),cached_input_tokens:sum("cached_input_tokens"),output_tokens:sum("output_tokens"),reasoning_tokens:sum("reasoning_tokens"),estimated_cost_usd:Math.round(sum("estimated_cost_usd")*1e6)/1e6,estimate_available:parts.every(p=>p.usage?.estimate_available)}};
}

// Supabase's documented maximum worker lifetime is 400 seconds. Wait ten
// minutes before releasing a stale run lock; the user must explicitly resume.
export function canRecoverStage(run,now=Date.now()){
 const updated=Date.parse(run?.updated_at||"");
 return run?.state==="running"&&Number.isInteger(run.active_stage)&&run.active_stage===run.next_stage&&Number.isFinite(updated)&&now-updated>=600000;
}
