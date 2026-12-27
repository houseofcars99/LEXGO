import DOMPurify from 'dompurify';

export const MAX_EDITOR_TEXT=60000;
export const MAX_EDITOR_HTML=160000;
const ALLOWED=['p','div','br','strong','b','em','i','u','s','h1','h2','h3','ul','ol','li','blockquote','span'];
export function safeHtml(input){
 const clean=DOMPurify.sanitize(String(input||''),{
   ALLOWED_TAGS:ALLOWED,ALLOWED_ATTR:['style'],ALLOW_DATA_ATTR:false,ALLOW_ARIA_ATTR:false,
   FORBID_TAGS:['style','script','iframe','svg','math','form','img','table','video','audio'],
   KEEP_CONTENT:true
 });
 if(typeof document==='undefined')return clean;
 const host=document.createElement('div');host.innerHTML=clean;
 host.querySelectorAll('*').forEach(el=>{
   const style=el.getAttribute('style')||'';
   const align=style.match(/(?:^|;)\s*text-align:\s*(left|right|center|justify)\s*(?:;|$)/i);
   const htmlAlign=(el.getAttribute('align')||'').match(/^(left|right|center|justify)$/i);
   [...el.attributes].forEach(attr=>el.removeAttribute(attr.name));
   if(align||htmlAlign)el.style.textAlign=(align?.[1]||htmlAlign?.[1]).toLowerCase();
 });
 return host.innerHTML;
}
export function htmlToText(html){
 if(typeof document==='undefined')return String(html).replace(/<[^>]+>/g,' ');
 const root=document.createElement('div');root.innerHTML=safeHtml(html);
 const blocks=new Set(['DIV','P','LI','H1','H2','H3','BLOCKQUOTE','UL','OL']);
 function visit(node){
   if(node.nodeType===3)return node.nodeValue||'';
   if(node.nodeType!==1)return '';
   if(node.nodeName==='BR')return '\n';
   const inner=Array.from(node.childNodes).map(visit).join('');
   return blocks.has(node.nodeName)?inner+'\n':inner;
 }
 return visit(root).replace(/\u00a0/g,' ').replace(/\n{3,}/g,'\n\n').trim();
}
function esc(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')}
export function plainToHtml(text){
 return String(text||'').replace(/\r\n?/g,'\n').split(/\n/).map(line=>'<p>'+(line.trim()?esc(line):'<br>')+'</p>').join('');
}
function paragraphsFromHtml(html,docx){
 const {Paragraph,TextRun,HeadingLevel,AlignmentType}=docx;
 const root=document.createElement('div');root.innerHTML=safeHtml(html);
 const paragraphs=[];
 const styleOf=el=>{
   const value=el.style?.textAlign||'';
   return ({left:AlignmentType.LEFT,right:AlignmentType.RIGHT,center:AlignmentType.CENTER,justify:AlignmentType.JUSTIFIED})[value]||AlignmentType.JUSTIFIED;
 };
 function runs(node,mods={},output=[]){
   if(node.nodeType===3){if(node.textContent)output.push(new TextRun({text:node.textContent,bold:!!mods.bold,italics:!!mods.italic,
     underline:mods.underline?{}:undefined,strike:!!mods.strike}));return output;}
   if(node.nodeType!==1)return output;
   const tag=node.nodeName.toLowerCase();
   if(tag==='br'){output.push(new TextRun({text:'',break:1}));return output;}
   const style={...mods,bold:mods.bold||['strong','b'].includes(tag),
     italic:mods.italic||['em','i'].includes(tag),
     underline:mods.underline||tag==='u',strike:mods.strike||tag==='s'};
   for(const child of node.childNodes)runs(child,style,output);
   return output;
 }
 function add(el,opts={}){
   const tag=el.tagName?.toLowerCase()||'p';
   const children=runs(el);
   if(!children.length)children.push(new TextRun(''));
   const heading={h1:HeadingLevel.HEADING_1,h2:HeadingLevel.HEADING_2,h3:HeadingLevel.HEADING_3}[tag];
   const p={children,heading,alignment:styleOf(el),spacing:{after:160,line:320}};
   if(opts.bullet)p.bullet={level:0};
   if(opts.number)p.numbering={reference:'lexgo-list',level:0};
   if(tag==='blockquote')p.indent={left:700};
   paragraphs.push(new Paragraph(p));
 }
 function walk(el){
   if(!el)return;
   const tag=el.tagName?.toLowerCase();
   if(['ol','ul'].includes(tag)){
     for(const child of el.children)if(child.tagName?.toLowerCase()==='li')add(child,{number:tag==='ol',bullet:tag==='ul'});
   }else if(['p','div','h1','h2','h3','blockquote','li'].includes(tag)){add(el);}
   else if(el.nodeType===3&&el.textContent?.trim()){add(el.parentElement||root);}
   else for(const child of el.children||[])walk(child);
 }
 for(const child of root.children)walk(child);
 if(!paragraphs.length)paragraphs.push(new Paragraph({children:[new TextRun('')]}));
 return paragraphs;
}
export async function exportLegalDocx(html,fileName='lexgo-pismo.docx'){
 const docx=await import('docx');
 const {Document,Packer}=docx;
 const documentFile=new Document({
   creator:'LEXGO',title:'Projekt pisma procesowego',description:'Projekt do niezależnej kontroli przez prawnika',
   numbering:{config:[{reference:'lexgo-list',levels:[{level:0,format:'decimal',text:'%1.',alignment:'start'}]}]},
   sections:[{properties:{page:{size:{width:11906,height:16838},margin:{top:1250,bottom:1250,left:1450,right:1250}}},
     children:paragraphsFromHtml(html,docx)}]
 });
 const blob=await Packer.toBlob(documentFile);
 const url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download=fileName;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
 return blob;
}
