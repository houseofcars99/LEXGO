import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../src/saasEntry.jsx',import.meta.url),'utf8');

test('early loading/auth guards execute before rendering task form',()=>{
 const guard=source.indexOf('if(!session)return <Auth db={db}/>');
 const panels=source.indexOf('const panels={');
 assert.ok(guard>0&&panels>0,'Expected auth guard and task modal panel');
 assert.ok(guard<panels,'Auth guard must precede panels that reference session.user.id');
 const ready=source.indexOf('if(!authReady)return');
 assert.ok(ready>=0&&ready<panels,'Loading screen must precede panels');
});
test('task assignee selector safely handles a missing session',()=>{
 assert.ok(!source.includes('defaultValue={session.user.id}'));
 assert.match(source,/defaultValue=\{session\?\.user\?\.id\|\|""\}/);
});
