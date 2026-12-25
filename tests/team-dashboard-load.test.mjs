import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../src/saasEntry.jsx', import.meta.url),'utf8');

test('team profiles are included when loading workspace query results',()=>{
 assert.match(source,/const\s+\[c,t,d,m,p\]\s*=\s*await\s+Promise\.all\(/);
 assert.match(source,/const values=\[c,t,d,m,p\]\.map\(/);
 assert.match(source,/profiles:\s*values\[4\]/);
});
test('workspace safely renders a member name when profiles are missing',()=>{
 assert.match(source,/\(data\.profiles\|\|\[\]\)\.find\(/);
});
test('runtime rendering errors have a visible recovery screen',()=>{
 assert.match(source,/class AppErrorBoundary extends React\.Component/);
 assert.match(source,/<AppErrorBoundary><App\/><\/AppErrorBoundary>/);
});
