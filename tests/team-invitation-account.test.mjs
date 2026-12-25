import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const app=readFileSync(new URL('../src/saasEntry.jsx',import.meta.url),'utf8');
const sql=readFileSync(new URL('../supabase/migrations/20261225234500_invite_account_mismatch.sql',import.meta.url),'utf8');

test('invitation distinguishes wrong account from expired token without revealing target email',()=>{
 assert.match(sql,/INVITATION_OTHER_EMAIL/);
 assert.match(sql,/INVITATION_NOT_FOUND_OR_EXPIRED/);
 assert.match(sql,/v_target_email is distinct from v_email/);
 assert.match(sql,/email_confirmed_at is not null/);
 assert.match(sql,/grant execute on function public\.accept_team_invitation\(text\) to authenticated/);
});
test('failed invitation has explicit sign-out and return-to-firm actions',()=>{
 assert.match(app,/code==='INVITATION_OTHER_EMAIL'/);
 assert.match(app,/Wyloguj i przejdź do konta pracownika/);
 assert.match(app,/Wróć do mojego pulpitu/);
 assert.match(app,/window\.location\.assign\(window\.location\.pathname\)/);
});
test('the invitation stays in URL through sign-up confirmation',()=>{
 assert.match(app,/emailRedirectTo:window\.location\.origin\+window\.location\.pathname\+window\.location\.search/);
 assert.match(app,/function Auth\(\{db,inviteMode=false\}\)/);
});
test('invitation view prevents accidentally creating a new firm',()=>{
 assert.ok(app.indexOf("if(inviteToken){") < app.indexOf("const panels={"));
 assert.match(app,/Otworzyłeś zaproszenie do zespołu/);
});
