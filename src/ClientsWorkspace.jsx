import React, { useMemo, useState } from 'react';
import { Building2, Mail, Phone, Plus, Search, UserRound, X, Pencil, ShieldAlert } from 'lucide-react';
import './clients.css';
import {optionalRegistryNumber,addressParts,normalizeAddress,displayAddress} from './invoiceDraft.mjs';

const clean = value => String(value ?? '').trim();
const prettyType = kind => kind === 'company' ? 'Spółka / osoba prawna' : 'Osoba fizyczna';

export default function ClientsWorkspace({db, orgId, records, cases, canManage, crmReady, onReload, onError, onSuccess}) {
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const legacyNames = useMemo(() => Array.from(new Set(cases.map(c => clean(c.client_name)).filter(Boolean))).sort((a,b)=>a.localeCompare(b,'pl')), [cases]);
  const clients = useMemo(() => (records || []).filter(c =>
    [c.display_name,c.email,c.phone,c.tax_id,c.address,c.street,c.postal_code,c.city,c.krs,c.regon].join(' ').toLocaleLowerCase('pl').includes(query.toLocaleLowerCase('pl'))
  ).sort((a,b)=>a.display_name.localeCompare(b.display_name,'pl')), [records,query]);

  async function save(event) {
    event.preventDefault();
    if (!canManage || !crmReady || !orgId || saving) return;
    const form = new FormData(event.currentTarget);
    const displayName = clean(form.get('name'));
    const kind = form.get('kind');
    const email = clean(form.get('email'));
    const phone = clean(form.get('phone'));
    const taxId = clean(form.get('taxId'));
    let krs='',regon='',addressFields;
    try{
      addressFields=normalizeAddress(form.get('street'),form.get('postal_code'),form.get('city'));
      if(kind==='company'){
        krs=optionalRegistryNumber(form.get('krs'),'krs');
        regon=optionalRegistryNumber(form.get('regon'),'regon');
      }
    }catch(error){onError(error.message);return;}
    const address=displayAddress(addressFields);
    if (displayName.length < 2 || displayName.length > 200 ||
        !['person','company'].includes(kind) ||
        email.length > 254 || phone.length > 40 || taxId.length > 40 || address.length > 500) {
      onError('Sprawdź nazwę i długość wpisanych pól.');
      return;
    }
    const values = {display_name:displayName,kind,email:email||null,phone:phone||null,tax_id:taxId||null,address:address||null,
      street:addressFields.street||null,postal_code:addressFields.postal_code||null,city:addressFields.city||null,krs:krs||null,regon:regon||null};
    setSaving(true);
    try {
      const response = editing?.id
        ? await db.from('clients').update(values).eq('id',editing.id).eq('organization_id',orgId).select('id').single()
        : await db.from('clients').insert({...values,organization_id:orgId}).select('id').single();
      if (response.error) throw response.error;
      const wasEdit = Boolean(editing?.id);
      setEditing(null);
      await onReload();
      onSuccess(wasEdit ? 'Zaktualizowano kartotekę klienta.' : 'Dodano klienta do kartoteki.');
    } catch (error) {onError(error.message || 'Nie udało się zapisać kartoteki klienta.');}
    finally {setSaving(false);}
  }

  return <section className="crm-page">
    {!canManage && <div className="crm-alert"><ShieldAlert size={19}/>
      Pełna kartoteka klientów jest dostępna dla członków kancelarii. To konto nie ma obecnie odpowiednich uprawnień.
      Poniżej pokazujemy wyłącznie nazwy z dostępnych spraw.
    </div>}
    {canManage && !crmReady && <div className="crm-alert"><ShieldAlert size={19}/>
      Moduł kartotek wymaga instalacji schematu <code>supabase/sql/clients_crm.sql</code>
      w autoryzowanym projekcie Supabase. Do tego czasu nie można dodawać ani edytować kartotek.
      Istniejące sprawy pozostają bez zmian.
    </div>}
    <div className="crm-head">
      <div><h2>Kartoteka klientów</h2><p>Wspólna kartoteka kancelarii — wszyscy pracownicy mogą przeglądać, dodawać i aktualizować klientów.</p></div>
      {canManage && crmReady && <button className="crm-primary" onClick={() => setEditing({kind:'person'})}><Plus size={17}/> Nowy klient</button>}
    </div>
    {canManage && crmReady ? <>
      <div className="crm-search"><Search size={17}/>
        <input aria-label="Wyszukaj klienta" placeholder="Szukaj po nazwie, e-mailu, NIP, KRS lub REGON…" value={query} onChange={e=>setQuery(e.target.value)}/>
        <span>{clients.length} kartotek</span>
      </div>
      <div className="crm-list">
        {clients.map(client => <article className="crm-item" key={client.id}>
          <div className="crm-icon">{client.kind === 'company' ? <Building2 size={21}/> : <UserRound size={21}/>}</div>
          <div className="crm-details">
            <h3>{client.display_name}</h3>
            <small>{prettyType(client.kind)} · {cases.filter(c=>c.client_id === client.id).length} powiązanych spraw</small>
            <div className="crm-contact">
              {client.email && <span><Mail size={14}/>{client.email}</span>}
              {client.phone && <span><Phone size={14}/>{client.phone}</span>}
              {client.tax_id && <span>NIP / ID: {client.tax_id}</span>}
              {client.krs && <span>KRS: {client.krs}</span>}
              {client.regon && <span>REGON: {client.regon}</span>}
              {(client.street||client.city||client.address)&&<span>Adres: {displayAddress({...client,...addressParts(client)})}</span>}
            </div>
          </div>
          <button className="crm-edit" onClick={()=>setEditing(client)} aria-label={'Edytuj: '+client.display_name}><Pencil size={16}/> Edytuj</button>
        </article>)}
        {!clients.length && <div className="crm-empty">{records.length ? 'Nie znaleziono pasujących klientów.' : 'Brak kartotek. Dodaj pierwszego klienta testowego.'}</div>}
      </div>
    </> : <div className="crm-list">
      {legacyNames.map(name => <div className="crm-item" key={name}>
        <div className="crm-icon"><UserRound size={21}/></div>
        <div className="crm-details"><h3>{name}</h3><small>{cases.filter(c=>clean(c.client_name)===name).length} dostępnych spraw · lista ze starszego rejestru</small></div>
      </div>)}
      {!legacyNames.length && <div className="crm-empty">Nie ma klientów powiązanych z dostępnymi sprawami.</div>}
    </div>}
    {canManage && crmReady && legacyNames.some(name=>!(records||[]).some(c=>c.display_name===name)) &&
      <p className="crm-footnote">Część wcześniejszych spraw zawiera nazwy klientów wpisane tekstowo.
        Nie przenosimy ich automatycznie do kartotek, aby uniknąć błędnego przypisania osób.</p>}
    {editing && <div className="crm-overlay" onClick={e=>{if(e.target===e.currentTarget&&!saving)setEditing(null);}}>
      <div className="crm-dialog" role="dialog" aria-modal="true" aria-label={editing.id?'Edytuj klienta':'Nowy klient'}>
        <div className="crm-dialog-head"><h2>{editing.id?'Edytuj kartotekę':'Nowy klient'}</h2>
          <button type="button" onClick={()=>{if(!saving)setEditing(null)}} aria-label="Zamknij"><X size={20}/></button></div>
        <form onSubmit={save} className="crm-form">
          <label>Rodzaj klienta<select name="kind" value={editing.kind||'person'} required
            onChange={e=>setEditing(old=>({...old,kind:e.target.value,krs:e.target.value==='company'?old.krs:null,regon:e.target.value==='company'?old.regon:null}))}>
            <option value="person">Osoba fizyczna</option>
            <option value="company">Spółka / osoba prawna</option>
          </select></label>
          <label>Imię i nazwisko / nazwa<input name="name" required minLength={2} maxLength={200} defaultValue={editing.display_name||''} placeholder="Klient testowy"/></label>
          <label>E-mail<input name="email" type="email" maxLength={254} defaultValue={editing.email||''} placeholder="test@example.invalid"/></label>
          <div className="crm-fields"><label>Telefon<input name="phone" maxLength={40} defaultValue={editing.phone||''}/></label>
            <label>NIP / identyfikator<input name="taxId" maxLength={40} defaultValue={editing.tax_id||''}/></label></div>
          <label>Ulica i numer<input name="street" maxLength={250}
            defaultValue={addressParts(editing).street} placeholder="ul. Przykładowa 12/3"/></label>
          <div className="crm-fields">
            <label>Kod pocztowy<input name="postal_code" inputMode="text" maxLength={6}
              defaultValue={addressParts(editing).postal_code} placeholder="00-000" pattern="[0-9]{2}-[0-9]{3}"/></label>
            <label>Miejscowość<input name="city" maxLength={120}
              defaultValue={addressParts(editing).city} placeholder="Wrocław"/></label>
          </div>
          <div className="crm-fields">
            <label>KRS (tylko spółka / osoba prawna)<input name="krs" inputMode="numeric" maxLength={13}
              defaultValue={editing.krs||''} placeholder="10 cyfr" disabled={editing.kind!=='company'}/></label>
            <label>REGON (tylko spółka / osoba prawna)<input name="regon" inputMode="numeric" maxLength={18}
              defaultValue={editing.regon||''} placeholder="9 lub 14 cyfr" disabled={editing.kind!=='company'}/></label>
          </div>
          <p>Wersja testowa. Nie zapisuj rzeczywistych danych klientów.</p>
          <button className="crm-primary" disabled={saving}>{saving?'Zapisywanie…':'Zapisz klienta'}</button>
        </form>
      </div>
    </div>}
  </section>;
}
