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
export function stageTimeoutMs(startedAt,now=Date.now()){
 const elapsed=Math.max(0,now-startedAt);
 return Math.max(0,Math.min(120000,136000-elapsed));
}
