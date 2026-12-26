// Conservative date suggestion from a verbatim court instruction.
 // This is NOT a legal deadline engine, OCR, full PDF/DOCX reader or a verified legal opinion.
const POLISH_DAYS={jednego:1,jeden:1,dwóch:2,dwa:2,trzech:3,trzy:3,pięciu:5,pięć:5,
 siedmiu:7,siedem:7,czternastu:14,czternaście:14,czternaściego:14,
 trzydziestu:30,trzydzieści:30};
const DATE_RE=/^\d{4}-\d{2}-\d{2}$/;
const fromISO=s=>{
 if(!DATE_RE.test(s||''))return null;
 const d=new Date(s+'T12:00:00Z');
 return Number.isNaN(d.getTime())||d.toISOString().slice(0,10)!==s?null:d;
};
export function addCalendarDays(receivedOn,days){
 const start=fromISO(receivedOn);
 if(!start||!Number.isInteger(days)||days<1||days>365)return null;
 start.setUTCDate(start.getUTCDate()+days);
 return start.toISOString().slice(0,10);
}
const isWeekend=date=>{
 const d=fromISO(date);
 return d&&(d.getUTCDay()===0||d.getUTCDay()===6);
};
function excerpt(text,index,size=220){
 return String(text).slice(Math.max(0,index-75),Math.min(text.length,index+size)).replace(/\s+/g,' ').trim();
}
function termNumber(v){return /^\d+$/.test(v)?Number(v):POLISH_DAYS[v.toLowerCase()]||null;}
const DAYS=/\bw\s+terminie\s+(\d{1,3}|jednego|dwóch|trzech|pięciu|siedmiu|czternastu|trzydziestu)\s+dni?\s+od\s+(?:dnia\s+|daty\s+)?(?:doręczenia|otrzymania|odbioru|odebrania)\b/iu;
const WEEKS=/\bw\s+terminie\s+(\d{1,2}|jednego|dwóch|trzech)\s+tygodni?\s+od\s+(?:dnia\s+|daty\s+)?(?:doręczenia|otrzymania|odbioru|odebrania)\b/iu;
const EXPLICIT=/\b(?:najpóźniej\s+)?do\s+dnia\s+(\d{1,2})[./-](\d{1,2})[./-](20\d{2})\b/iu;

export function analyzeDeadlineNotice(text,receivedOn){
 const source=String(text||'').trim().slice(0,12000);
 const received=String(receivedOn||'');
 const actionTitle=/odpowiedź\s+na\s+pozew|odpowiedzi\s+na\s+pozew/iu.test(source)
  ?'Złożyć odpowiedź na pozew'
  :/sprzeciw\s+od\s+nakazu|sprzeciwu\s+od\s+nakazu/iu.test(source)
  ?'Zweryfikować termin sprzeciwu od nakazu zapłaty'
  :'Zweryfikować i wykonać czynność wskazaną w dokumencie';
 const warning='To wyłącznie propozycja na podstawie widocznego tekstu. Zweryfikuj właściwy tryb, bieg terminu, datę skutecznego doręczenia, dni wolne, zarządzenie sądu i przepisy szczególne. Nie zatwierdzaj automatycznie.';
 if(source.length<16)return {suggestedDate:null,actionTitle,evidence:'',reason:'Wklej fragment pouczenia lub zarządzenia z treścią terminu.',warning};
 const exact=EXPLICIT.exec(source);
 if(exact){
  const [,day,month,year]=exact;
  const candidate=year+'-'+month.padStart(2,'0')+'-'+day.padStart(2,'0');
  if(fromISO(candidate)){
   return {suggestedDate:candidate,actionTitle,evidence:excerpt(source,exact.index),
    reason:'W dokumencie wskazano datę końcową „do dnia …”. Sprawdź, czy dotyczy tej czynności.',
    warning:warning+(isWeekend(candidate)?' Podana data przypada w weekend.':'')};
  }
 }
 const match=DAYS.exec(source)||WEEKS.exec(source);
 if(!match)return {
  suggestedDate:null,actionTitle,evidence:'',
  reason:'Nie znaleziono jednoznacznego pouczenia typu „w terminie 14 dni od doręczenia”. Nie obliczam daty przez domysł.',
  warning
 };
 const value=termNumber(match[1]);
 const days=match[0].toLowerCase().includes('tygodni')?value*7:value;
 if(!Number.isInteger(days)||days<1||days>120)return {
  suggestedDate:null,actionTitle,evidence:excerpt(source,match.index),
  reason:'Nie można bezpiecznie obliczyć długości terminu. Zweryfikuj ręcznie.',
  warning
 };
 if(!fromISO(received))return {
  suggestedDate:null,actionTitle,evidence:excerpt(source,match.index),
  reason:'Wskaż datę rzeczywistego doręczenia dokumentu — bez niej termin nie jest obliczalny.',
  warning
 };
 const suggestedDate=addCalendarDays(received,days);
 return {suggestedDate,actionTitle,days,evidence:excerpt(source,match.index),
  reason:'Wstępnie: '+days+' dni kalendarzowych od deklarowanej daty doręczenia ('+received+').',
  warning:warning+(isWeekend(suggestedDate)
  ?' Wynik wypada w sobotę lub niedzielę — koniecznie zweryfikuj przesunięcie na dzień roboczy.':'')
 };
}
