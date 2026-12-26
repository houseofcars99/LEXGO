import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeDeadlineNotice,addCalendarDays} from '../src/documentDeadlineAdvisor.mjs';
import {readFileSync} from 'node:fs';

const calendar=readFileSync(new URL('../src/CalendarWorkspace.jsx',import.meta.url),'utf8');
const documents=readFileSync(new URL('../src/DocumentsWorkspace.jsx',import.meta.url),'utf8');
const entry=readFileSync(new URL('../src/saasEntry.jsx',import.meta.url),'utf8');
const sql=readFileSync(new URL('../supabase/migrations/20261226134500_calendar_document_actions.sql',import.meta.url),'utf8');

test('conservative day calculation from date of service (never treats PDF date as service date)',()=>{
 const result=analyzeDeadlineNotice('Sąd wzywa pozwanego do złożenia odpowiedzi na pozew w terminie 14 dni od doręczenia.', '2026-12-29');
 assert.equal(result.suggestedDate,'2027-01-12');
 assert.equal(result.days,14);
 assert.equal(result.actionTitle,'Złożyć odpowiedź na pozew');
 assert.match(result.evidence,/14 dni od doręczenia/);
 assert.match(result.warning,/weryfikuj/);
});
test('explicit fixed deadline date and service date ambiguity',()=>{
 const result=analyzeDeadlineNotice('Zarządza się złożenie pisma do dnia 15.01.2027 r. w sekretariacie.', '');
 assert.equal(result.suggestedDate,'2027-01-15');
 assert.equal(analyzeDeadlineNotice('Odpowiedź na pozew. W terminie 14 dni od doręczenia.','').suggestedDate,null);
 assert.equal(analyzeDeadlineNotice('Pozew skierowano do sądu wczoraj.','2026-12-26').suggestedDate,null);
});
test('weekends need explicit human verification and are not silently shifted',()=>{
 const result=analyzeDeadlineNotice('Złóż pismo w terminie 7 dni od doręczenia.', '2026-12-26');
 assert.equal(result.suggestedDate,'2027-01-02');
 assert.match(result.warning,/sobotę lub niedzielę/);
});
test('calendar date arithmetic supports years, month changes and rejects invalid service dates',()=>{
 assert.equal(addCalendarDays('2026-12-27',14),'2027-01-10');
 assert.equal(addCalendarDays('2027-02-28',2),'2027-03-02');
 assert.equal(addCalendarDays('2027-02-30',14),null);
});
test('calendar loads existing tasks deadlines and shared/personal document events',()=>{
 assert.match(calendar,/db\.from\('tasks'\)/);
 assert.match(calendar,/db\.from\('deadlines'\)/);
 assert.match(calendar,/db\.from\('calendar_events'\)/);
 assert.match(calendar,/Dodaj wydarzenie/);
 assert.match(calendar,/Termin zespołu/);
 assert.match(calendar,/Mój termin/);
 assert.match(calendar,/Reakcje na dokumenty/);
 assert.match(entry,/\['deadlines','Kalendarz',CalendarDays\]/);
 assert.match(entry,/<CalendarWorkspace/);
});
test('document action date is collected on upload, synchronized automatically, editable and confirmable',()=>{
 assert.match(documents,/Dokument wymaga reakcji \/ odpowiedzi/);
 assert.match(documents,/action_due_on:reaction\.enabled\?reaction\.due_on:null/);
 assert.match(documents,/setReaction\(emptyReaction\(\)\)/);
 assert.match(documents,/function suggestDate\(\)/);
 assert.match(documents,/analyzeDeadlineNotice\(noticeText,reaction\.received_on\)/);
 assert.match(documents,/async function saveAction\(e\)/);
 assert.match(documents,/async function confirmAction\(item\)/);
 assert.match(sql,/create trigger case_document_calendar_sync/);
 assert.match(sql,/on conflict \(source_document_id\) do update/);
});
test('RLS keeps personal events private, employees tasks scoped and source documents immutable',()=>{
 assert.match(sql,/event_type in \('team','document'\) or created_by=\(select auth\.uid\(\)\)/);
 assert.match(sql,/public\.is_member\(organization_id\)/);
 assert.match(sql,/source_document_id is null/);
 assert.match(sql,/DOCUMENT_CALENDAR_EVENT_IMMUTABLE/);
 assert.match(sql,/create policy case_documents_action_edit/);
 assert.match(calendar,/db\.from\('calendar_events'\)\.insert\(/);
});
