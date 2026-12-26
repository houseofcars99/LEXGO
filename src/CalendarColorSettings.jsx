import React,{useEffect,useState} from 'react';
export const DEFAULT_COLORS={overdue:'#DC3545',soon:'#FF6A00',upcoming:'#EAB308',later:'#3B82F6',done:'#16A34A'};
export const COLOR_LABELS={overdue:'Termin przekroczony lub dzisiaj',soon:'Pozostało 1–3 dni',upcoming:'Pozostało 4–7 dni',later:'Pozostało ponad 7 dni',done:'Czynność wykonana'};
export function statusColor(due,status,colors=DEFAULT_COLORS){
 if(status==='done'||status==='approved')return colors.done;
 if(!due)return colors.later;
 const now=new Date(),date=new Date(due+'T12:00:00'),today=new Date(now.getFullYear(),now.getMonth(),now.getDate(),12);
 const days=Math.round((date-today)/86400000);
 return days<=0?colors.overdue:days<=3?colors.soon:days<=7?colors.upcoming:colors.later;
}
export async function fetchCalendarColors(db,orgId,userId){
 const {data,error}=await db.from('calendar_preferences').select('colors').eq('organization_id',orgId).eq('user_id',userId).maybeSingle();
 if(error)throw error;
 return {...DEFAULT_COLORS,...(data?.colors||{})};
}
export default function CalendarColorSettings({db,orgId,userId,onError,onSuccess}){
 const [colors,setColors]=useState(DEFAULT_COLORS),[busy,setBusy]=useState(false);
 useEffect(()=>{let active=true;if(!orgId)return;
  fetchCalendarColors(db,orgId,userId).then(c=>{if(active)setColors(c)}).catch(e=>{if(active)onError(e.message)});
  return()=>{active=false};
 },[db,orgId,userId]);
 async function save(next){
  setBusy(true);
  try{
   const {error}=await db.from('calendar_preferences').upsert({organization_id:orgId,user_id:userId,colors:next,updated_at:new Date().toISOString()},{onConflict:'organization_id,user_id'});
   if(error)throw error;setColors(next);onSuccess('Zapisano kolory terminów.');
  }catch(e){onError(e.message)}finally{setBusy(false)}
 }
 return <section className="lx-card"><h2>Kolory terminów</h2><p className="lx-muted">Twoje ustawienia kolorów obowiązują w kalendarzu tej kancelarii. Domyślne wartości możesz przywrócić w każdej chwili.</p>
  {Object.entries(COLOR_LABELS).map(([key,label])=><label key={key} style={{display:'flex',alignItems:'center',gap:12,margin:'12px 0'}}>
   <input type="color" aria-label={label} value={colors[key]} disabled={busy} onChange={e=>setColors(c=>({...c,[key]:e.target.value.toUpperCase()}))} style={{width:50,height:36,border:0,background:'none'}}/>
   <span style={{flex:1}}>{label}</span><code>{colors[key]}</code></label>)}
  <div style={{display:'flex',gap:8,flexWrap:'wrap'}}><button className="lx-btn primary" disabled={busy} onClick={()=>save(colors)}>Zapisz kolory</button><button className="lx-btn" disabled={busy} onClick={()=>save({...DEFAULT_COLORS})}>Przywróć domyślne</button></div>
 </section>;
}
