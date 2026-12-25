import React,{useEffect,useMemo,useState} from 'react';
import { UsersRound,UserPlus,Copy,ShieldCheck,Check,Clock3,Edit3,X,Mail,RefreshCcw } from 'lucide-react';
import './team.css';

export const POSITIONS=[
 'Właściciel kancelarii','Partner','Radca prawny','Adwokat',
 'Aplikant radcowski','Aplikant adwokacki','Prawnik','Asystent prawny',
 'Paralegal','Sekretarka / sekretarz','Doradca podatkowy',
 'Doradca restrukturyzacyjny','Specjalista ds. administracji',
 'Księgowa / księgowy','Praktykant / stażysta','Inne stanowisko'
];
export const nameFor=(m,profiles=[])=>{
 const p=profiles.find(x=>x.user_id===m?.user_id);
 return p?.display_name || (m?.role==='admin'?'Administrator kancelarii':'Członek zespołu');
};
export default function TeamWorkspace({db,orgId,members,userId,admin,onReload,onError,onSuccess}){
 const [profiles,setProfiles]=useState([]);
 const [invites,setInvites]=useState([]);
 const [loading,setLoading]=useState(false);
 const [busy,setBusy]=useState(false);
 const [createdLink,setCreatedLink]=useState('');
 const [selected,setSelected]=useState('');
 const [name,setName]=useState('');
 const [position,setPosition]=useState('Aplikant radcowski');
 const [other,setOther]=useState('');
 const [inviteName,setInviteName]=useState('');
 const [inviteEmail,setInviteEmail]=useState('');
 const [invitePosition,setInvitePosition]=useState('Radca prawny');
 const [inviteOther,setInviteOther]=useState('');
 const [message,setMessage]=useState('');
 const [error,setError]=useState('');
 const team=useMemo(()=>members.map(m=>({...m,profile:profiles.find(p=>p.user_id===m.user_id)})),[members,profiles]);

 async function refresh(){
  if(!orgId)return;
  setLoading(true);
  try{
   const [p,i]=await Promise.all([
    db.from('team_profiles').select('organization_id,user_id,display_name,position,updated_at')
      .eq('organization_id',orgId).order('display_name'),
    admin?db.from('team_invitations').select('id,email,display_name,position,created_at,expires_at,accepted_at,revoked_at')
      .eq('organization_id',orgId).order('created_at',{ascending:false}).limit(30):Promise.resolve({data:[]})
   ]);
   if(p.error)throw p.error;
   if(i.error)throw i.error;
   setProfiles(p.data||[]);setInvites(i.data||[]);
  }catch(e){setError('Odczyt zespołu: '+e.message);onError?.(e.message);}
  finally{setLoading(false);}
 }
 useEffect(()=>{setProfiles([]);setInvites([]);setCreatedLink('');refresh();},[orgId,admin]);
 function edit(m){
  setSelected(m.user_id);
  setName(m.profile?.display_name||(m.role==='admin'?'Administrator kancelarii':'Członek zespołu'));
  setPosition(POSITIONS.includes(m.profile?.position)?m.profile.position:'Inne stanowisko');
  setOther(POSITIONS.includes(m.profile?.position)?'':(m.profile?.position||''));
  setMessage('');setError('');
 }
 async function saveProfile(e){
  e.preventDefault();if(!admin)return;
  setError('');setMessage('');setBusy(true);
  try{
   const title=position==='Inne stanowisko'?other.trim():position;
   const {error:e}=await db.from('team_profiles').upsert({
    organization_id:orgId,user_id:selected,display_name:name.trim(),
    position:title,updated_at:new Date().toISOString()
   },{onConflict:'organization_id,user_id'});
   if(e)throw e;
   setSelected('');setMessage('Zapisano nazwę i stanowisko pracownika.');
   await refresh();await onReload?.();
  }catch(e){setError(e.message);}
  finally{setBusy(false);}
 }
 async function invite(e){
  e.preventDefault();if(!admin)return;
  setError('');setMessage('');setCreatedLink('');setBusy(true);
  try{
   const title=invitePosition==='Inne stanowisko'?inviteOther.trim():invitePosition;
   const {data,error:e}=await db.rpc('create_team_invitation',{
    p_organization_id:orgId,p_email:inviteEmail.trim().toLowerCase(),
    p_name:inviteName.trim(),p_position:title
   });
   if(e)throw e;
   const token=Array.isArray(data)?data[0]?.invitation_token:null;
   if(!token)throw Error('Nie udało się utworzyć linku zaproszenia.');
   const link=window.location.origin+window.location.pathname+'?invite='+encodeURIComponent(token);
   setCreatedLink(link);
   setInviteEmail('');setInviteName('');
   setMessage('Zaproszenie gotowe. Skopiuj link i prześlij go wskazanej osobie. System nie wysyła automatycznie e-maila.');
   await refresh();
  }catch(e){setError(e.message);}
  finally{setBusy(false);}
 }
 async function removeMember(m){
  if(!admin||m.role==='admin'||m.user_id===userId||busy)return;
  if(!window.confirm('Usunąć '+nameFor(m,profiles)+' z zespołu? Osoba straci dostęp do kancelarii, a jej zadania staną się nieprzypisane.'))return;
  setBusy(true);setError('');setMessage('');
  try{
   const {error:e}=await db.rpc('remove_team_member',{
    p_organization_id:orgId,p_user_id:m.user_id
   });
   if(e)throw e;
   setMessage('Usunięto pracownika z kancelarii. Jego poprzednie zadania pozostały w rejestrze bez przydziału.');
   await onReload?.();await refresh();
  }catch(e){setError(e.message);}
  finally{setBusy(false);}
 }
 async function copyLink(){
  try{await navigator.clipboard.writeText(createdLink);setMessage('Skopiowano link zaproszenia.');}
  catch{setError('Przeglądarka zablokowała kopiowanie. Zaznacz link i skopiuj go ręcznie.');}
 }
 async function revoke(id){
  if(!admin||busy)return;
  setBusy(true);setError('');setMessage('');
  try{
   const {error:e}=await db.rpc('revoke_team_invitation',{p_invitation_id:id});
   if(e)throw e;
   setMessage('Unieważniono zaproszenie.');await refresh();
  }catch(e){setError(e.message);}
  finally{setBusy(false);}
 }
 return <div className="lx-team">
  <div className="team-intro"><div><h2><UsersRound size={21}/> Zespół kancelarii</h2>
   <p>Każdy pracownik korzysta z osobnego konta i widzi przypisane mu zadania. Tylko administrator zarządza zespołem, przydziałem pracy i rozliczeniami.</p></div>
   <button className="lx-btn" onClick={refresh} disabled={loading||busy}><RefreshCcw size={15}/> Odśwież</button>
  </div>
  {error&&<div className="lx-error" role="alert">{error}</div>}
  {message&&<div className="lx-success" role="status">{message}</div>}
  <div className="team-summary">
   <div><small>Członkowie zespołu</small><strong>{members.length}</strong></div>
   <div><small>Administratorzy</small><strong>{members.filter(m=>m.role==='admin').length}</strong></div>
   <div><small>Zaproszenia oczekujące</small><strong>{invites.filter(i=>!i.accepted_at&&!i.revoked_at&&new Date(i.expires_at)>new Date()).length}</strong></div>
  </div>
  <section className="lx-card">
   <div className="lx-cardhead"><h2>Osoby w kancelarii</h2><span className="lx-badge">{members.length} kont</span></div>
   {team.map(m=><div className="team-person" key={m.user_id}>
     <div className="team-avatar">{(m.profile?.display_name||'Z').slice(0,1).toUpperCase()}</div>
     <div className="team-persondata">
       <b>{nameFor(m,profiles)} {m.user_id===userId&&<small>· Ty</small>}</b>
       <small>{m.profile?.position||'Stanowisko nieuzupełnione'}</small>
     </div>
     {m.role==='admin'&&<span className="lx-badge green"><ShieldCheck size={12}/> Szef / administrator</span>}
     {admin&&<button className="lx-btn small" onClick={()=>edit(m)} disabled={busy}><Edit3 size={14}/> Edytuj</button>}
     {admin&&m.role!=='admin'&&<button className="lx-btn small" onClick={()=>removeMember(m)} disabled={busy}><X size={14}/> Usuń</button>}
   </div>)}
   {!members.length&&<p className="lx-empty">Brak osób przypisanych do kancelarii.</p>}
  </section>
  {admin&&<div className="team-columns">
   <section className="lx-card team-formcard">
    <h3><UserPlus size={19}/> Dodaj pracownika</h3>
    <p>Pracownik otrzyma dostęp po rejestracji lub zalogowaniu się i zaakceptowaniu linku. Dostęp jest zawsze przypisany do adresu e-mail z zaproszenia.</p>
    <form className="lx-form" onSubmit={invite}>
      <label className="lx-label">Imię i nazwisko<input minLength={2} maxLength={120} required value={inviteName} onChange={e=>setInviteName(e.target.value)} placeholder="Jan Kowalski"/></label>
      <label className="lx-label">Adres e-mail pracownika<input type="email" required value={inviteEmail} onChange={e=>setInviteEmail(e.target.value)} placeholder="pracownik@kancelaria.pl"/></label>
      <label className="lx-label">Stanowisko<select value={invitePosition} onChange={e=>setInvitePosition(e.target.value)}>{POSITIONS.map(p=><option key={p}>{p}</option>)}</select></label>
      {invitePosition==='Inne stanowisko'&&<label className="lx-label">Nazwa stanowiska<input maxLength={100} minLength={2} required value={inviteOther} onChange={e=>setInviteOther(e.target.value)}/></label>}
      <button className="lx-btn primary" disabled={busy||inviteName.trim().length<2}><Mail size={15}/> {busy?'Zapisywanie…':'Utwórz zaproszenie'}</button>
    </form>
    {createdLink&&<div className="team-invite-link">
      <b>Link jednorazowy · ważny 7 dni</b>
      <input readOnly aria-label="Link zaproszenia" value={createdLink} onFocus={e=>e.target.select()}/>
      <button className="lx-btn" onClick={copyLink}><Copy size={15}/> Kopiuj link</button>
    </div>}
   </section>
   <section className="lx-card team-formcard">
    <h3><Clock3 size={19}/> Zaproszenia</h3>
    {invites.map(i=><div className="team-invite-item" key={i.id}>
      <div><b>{i.display_name}</b><small>{i.email} · {i.position}</small>
        <small>{i.accepted_at?'Dołączono':i.revoked_at?'Unieważnione':new Date(i.expires_at)<new Date()?'Wygasło':'Oczekuje na dołączenie'}</small></div>
      {!i.accepted_at&&!i.revoked_at&&new Date(i.expires_at)>new Date()&&<button className="lx-btn small" disabled={busy} onClick={()=>revoke(i.id)}><X size={14}/> Cofnij</button>}
    </div>)}
    {!invites.length&&<p className="lx-empty">Nie wysłano jeszcze zaproszeń.</p>}
   </section>
  </div>}
  {admin&&selected&&<div className="lx-backdrop" onClick={e=>{if(e.target===e.currentTarget)setSelected('')}}><section className="lx-modal">
    <div className="lx-cardhead"><h2>Edytuj profil członka zespołu</h2><button className="lx-btn" onClick={()=>setSelected('')}>Zamknij</button></div>
    <div className="lx-modalbody"><form className="lx-form" onSubmit={saveProfile}>
      <label className="lx-label">Imię i nazwisko<input required minLength={2} maxLength={120} value={name} onChange={e=>setName(e.target.value)}/></label>
      <label className="lx-label">Stanowisko<select value={position} onChange={e=>setPosition(e.target.value)}>{POSITIONS.map(p=><option key={p}>{p}</option>)}</select></label>
      {position==='Inne stanowisko'&&<label className="lx-label">Nazwa stanowiska<input value={other} maxLength={100} minLength={2} required onChange={e=>setOther(e.target.value)}/></label>}
      <p className="lx-muted">Stanowisko jest opisowe. Uprawnienia do zadań i finansów wynikają wyłącznie z roli administratora lub pracownika.</p>
      <button className="lx-btn primary" disabled={busy}><Check size={15}/> Zapisz zmiany</button>
    </form></div>
   </section></div>}
 </div>;
}
