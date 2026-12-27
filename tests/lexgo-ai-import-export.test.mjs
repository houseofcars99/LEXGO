import test from 'node:test';
import assert from 'node:assert/strict';
import {Document,Paragraph,TextRun,Packer,HeadingLevel} from 'docx';
import mammoth from 'mammoth';
import {plainToHtml} from '../src/aiRichText.mjs';

test('plain text escapes HTML and retains line boundaries for the editor',()=>{
 const html=plainToHtml('Pozew <test>\n\nZarzut & odpowiedź');
 assert.match(html,/<p>Pozew &lt;test&gt;<\/p>/);
 assert.match(html,/<p><br><\/p>/);
 assert.match(html,/<p>Zarzut &amp; odpowiedź<\/p>/);
});
test('generates standards-based DOCX that Mammoth can re-import',async()=>{
 const file=new Document({
   numbering:{config:[{reference:'lexgo-list',levels:[{level:0,format:'decimal',text:'%1.',alignment:'start'}]}]},
   sections:[{properties:{page:{size:{width:11906,height:16838},margin:{top:1250,bottom:1250,left:1450,right:1250}}},
     children:[
       new Paragraph({heading:HeadingLevel.HEADING_2,children:[new TextRun({text:'Odpowiedź na pozew',bold:true})]}),
       new Paragraph({children:[new TextRun('Wnoszę o oddalenie powództwa.')]}),
       new Paragraph({numbering:{reference:'lexgo-list',level:0},children:[new TextRun('Wniosek dowodowy')]}),
     ]}]
 });
 const buffer=await Packer.toBuffer(file);
 assert.ok(buffer.length>1000);
 assert.equal(buffer.toString('hex',0,2),'504b');
 const extracted=await mammoth.extractRawText({buffer});
 assert.match(extracted.value,/Odpowiedź na pozew/);
 assert.match(extracted.value,/oddalenie powództwa/);
});
