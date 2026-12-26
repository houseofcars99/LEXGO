// Pure decimal arithmetic shared by browser preview and regression tests.
// Drafts only: exact Polish PLN amounts, NOT KSeF-issued tax documents.

export const VAT_RATES=['23','8','5','0','zw'];

function parseParts(value,maxDecimals,name){
 const s=String(value??'').trim().replace(',','.');
 const re=new RegExp('^(\\d+)(?:\\.(\\d{1,'+maxDecimals+'}))?$');
 const m=s.match(re);
 if(!m)throw Error('Niepoprawna wartość: '+name);
 const scale=10n**BigInt(maxDecimals);
 const n=BigInt(m[1])*scale+BigInt((m[2]||'').padEnd(maxDecimals,'0'));
 return n;
}
export function lineAmounts(item){
 if(!VAT_RATES.includes(String(item.vat)))throw Error('Niepoprawna stawka VAT');
 if(['0','zw'].includes(String(item.vat))&&String(item.vat_basis||'').trim().length<5)
  throw Error('Podaj podstawę zastosowania stawki 0% lub zwolnienia VAT');
 if(String(item.description||'').trim().length<2||String(item.description).length>250)
  throw Error('Opis pozycji powinien mieć od 2 do 250 znaków');
 const quantityMilli=parseParts(item.quantity,3,'ilość');
 const unitNetCents=parseParts(item.unit_net,2,'cena netto');
 if(quantityMilli===0n||quantityMilli>100000000n||unitNetCents>1000000000n)
  throw Error('Ilość lub cena przekraczają dozwolony zakres');
 const netCents=(quantityMilli*unitNetCents+500n)/1000n;
 const rate=String(item.vat)==='zw'?0n:BigInt(item.vat);
 const vatCents=(netCents*rate+50n)/100n;
 const grossCents=netCents+vatCents;
 const safe=(n)=>{if(n>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Kwota zbyt duża');return Number(n)};
 return {netCents:safe(netCents),vatCents:safe(vatCents),grossCents:safe(grossCents),rate:String(item.vat)};
}
export function draftTotals(items){
 if(!Array.isArray(items)||items.length<1||items.length>30)throw Error('Wymagane 1–30 pozycji');
 const lines=items.map(lineAmounts);
 const group=new Map();
 for(const x of lines){
  const v=group.get(x.rate)||{rate:x.rate,netCents:0,vatCents:0,grossCents:0};
  v.netCents+=x.netCents;v.vatCents+=x.vatCents;v.grossCents+=x.grossCents;
  group.set(x.rate,v);
 }
 const sum=(key)=>lines.reduce((acc,l)=>acc+l[key],0);
 const netCents=sum('netCents'),vatCents=sum('vatCents'),grossCents=sum('grossCents');
 if(grossCents<=0||grossCents>99999999900)throw Error('Kwota brutto poza dopuszczalnym zakresem');
 return {lines,groups:[...group.values()],netCents,vatCents,grossCents};
}
export function amountPLN(cents){
 return new Intl.NumberFormat('pl-PL',{style:'currency',currency:'PLN'}).format(Number(cents||0)/100);
}
export function validateNip(nip,{optional=false}={}){
 const digits=String(nip||'').replace(/[-\s]/g,'');
 if(optional&&!digits)return '';
 if(!/^[0-9]{10}$/.test(digits))throw Error('NIP musi składać się z 10 cyfr');
 const weights=[6,5,7,2,3,4,5,6,7];
 const control=weights.reduce((sum,w,i)=>sum+w*Number(digits[i]),0)%11;
 if(control===10||control!==Number(digits[9]))throw Error('Nieprawidłowa cyfra kontrolna NIP');
 return digits;
}
export function optionalRegistryNumber(value,type){
 const digits=String(value??'').trim().replace(/[\s-]/g,'');
 if(!digits)return '';
 if(type==='krs'){
  if(!/^[0-9]{10}$/.test(digits))throw Error('KRS musi zawierać 10 cyfr.');
 }else if(type==='regon'){
  if(!/^([0-9]{9}|[0-9]{14})$/.test(digits))throw Error('REGON musi zawierać 9 albo 14 cyfr.');
 }else throw Error('Nieznany rodzaj identyfikatora.');
 return digits;
}

export function addressParts(record={},prefix=''){
 const val=(key)=>String(record[prefix+key]??'').trim();
 const street=val('street'),postal_code=val('postal_code'),city=val('city');
 if(street||postal_code||city)return {street,postal_code,city};
 const legacy=String(record[prefix+'address']||'').trim();
 if(!legacy)return {street:'',postal_code:'',city:''};
 // Recognize only common Polish address layouts; never invent missing postcodes.
 const full=legacy.match(/^(.+?)[,\n]\s*(\d{2}-\d{3})\s+([^,\n]+)$/);
 if(full)return {street:full[1].trim(),postal_code:full[2],city:full[3].trim()};
 const noPostal=legacy.match(/^(.+?)[,\n]\s*([^,\n]+)$/);
 if(noPostal)return {street:noPostal[1].trim(),postal_code:'',city:noPostal[2].trim()};
 return {street:legacy,postal_code:'',city:''};
}
export function normalizeAddress(street,postal_code,city,{required=false}={}){
 const result={
  street:String(street||'').trim(),
  postal_code:String(postal_code||'').trim(),
  city:String(city||'').trim()
 };
 if(result.street.length>250||result.city.length>120)
  throw Error('Ulica lub miejscowość ma zbyt wiele znaków.');
 if(result.postal_code&&!/^\d{2}-\d{3}$/.test(result.postal_code))
  throw Error('Kod pocztowy musi mieć format 00-000.');
 if(required&&(
  result.street.length<2||result.city.length<2||!result.postal_code
 ))throw Error('Uzupełnij ulicę, kod pocztowy (00-000) i miejscowość.');
 return result;
}
export function displayAddress({street='',postal_code='',city='',address=''}={}){
 const first=String(street||'').trim(),post=String(postal_code||'').trim(),town=String(city||'').trim();
 if(first||post||town)return [first,[post,town].filter(Boolean).join(' ')].filter(Boolean).join(', ');
 return String(address||'').trim();
}
export function changeEntityKind(entity,kind){
 if(!['person','company'].includes(kind))throw Error('Niepoprawny typ kontrahenta.');
 return {...entity,kind,krs:kind==='company'?String(entity.krs||''):'',regon:kind==='company'?String(entity.regon||''):''};
}

export function clientToInvoiceBuyer(client){
 if(!client)return {
  client_id:'',buyer_kind:'person',buyer_name:'',buyer_address:'',
  buyer_street:'',buyer_postal_code:'',buyer_city:'',
  buyer_nip:'',buyer_krs:'',buyer_regon:''
 };
 let nip='';
 try{nip=validateNip(client.tax_id,{optional:true});}catch{nip='';}
 const address=addressParts(client);
 const kind=client.kind==='company'?'company':'person';
 return {
  client_id:client.id||'',
  buyer_kind:kind,
  buyer_name:client.display_name||'',
  buyer_address:displayAddress({...address,address:client.address}),
  buyer_street:address.street,
  buyer_postal_code:address.postal_code,
  buyer_city:address.city,
  buyer_nip:nip,
  buyer_krs:kind==='company'?optionalRegistryNumber(client.krs,'krs'):'',
  buyer_regon:kind==='company'?optionalRegistryNumber(client.regon,'regon'):''
 };
}
export function prepareDraft(payload){
 const p={...payload,items:payload.items.map(i=>({...i}))};
 p.buyer_name=String(p.buyer_name||'').trim();
 p.buyer_address=String(p.buyer_address||'').trim();
 p.buyer_nip=validateNip(p.buyer_nip,{optional:true});
 const explicitKind=String(p.buyer_kind||'');
 p.buyer_kind=explicitKind||((p.buyer_krs||p.buyer_regon)?'company':'person');
 if(!['person','company'].includes(p.buyer_kind))throw Error('Wybierz prawidłowy typ nabywcy.');
 const parsed=addressParts({
  street:p.buyer_street,postal_code:p.buyer_postal_code,city:p.buyer_city,
  address:p.buyer_address
 });
 const normalized=normalizeAddress(parsed.street,parsed.postal_code,parsed.city);
 p.buyer_street=normalized.street;
 p.buyer_postal_code=normalized.postal_code;
 p.buyer_city=normalized.city;
 p.buyer_address=displayAddress({...normalized,address:p.buyer_address});
 if(p.buyer_kind==='person'&&(p.buyer_krs||p.buyer_regon))
  throw Error('KRS i REGON można podać tylko dla spółki / osoby prawnej.');
 p.buyer_krs=optionalRegistryNumber(p.buyer_krs,'krs');
 p.buyer_regon=optionalRegistryNumber(p.buyer_regon,'regon');
 p.client_id=String(p.client_id||'').trim();
 if(p.buyer_name.length<2||p.buyer_name.length>200||p.buyer_address.length<5||p.buyer_address.length>500)
  throw Error('Uzupełnij nazwę i adres nabywcy');
 if(!p.issue_date||!p.sale_date||!p.due_on)throw Error('Uzupełnij daty projektu');
 if(!['przelew','gotówka','karta'].includes(p.payment_method))throw Error('Niepoprawna metoda płatności');
 if(String(p.notes||'').length>1500)throw Error('Uwagi przekraczają dozwoloną długość');
 draftTotals(p.items);
 return p;
}


// Manual settlement: the entered amount is NET, and VAT/gross are calculated
// in integer currency subunits. No tax rate is selected automatically by law.
export function manualTaxTotals(netAmount,vatRate){
 const rate=String(vatRate);
 if(!VAT_RATES.includes(rate))throw Error('Wybierz prawidłową stawkę VAT.');
 const net=BigInt(parseParts(netAmount,2,'kwota netto'));
 if(net<=0n)throw Error('Kwota netto musi być większa od zera.');
 const percentage=rate==='zw'?0n:BigInt(rate);
 const vat=(net*percentage+50n)/100n;
 const gross=net+vat;
 if(gross>99999999900n)throw Error('Kwota brutto jest zbyt wysoka.');
 return {netCents:Number(net),vatCents:Number(vat),grossCents:Number(gross),vatRate:rate};
}
