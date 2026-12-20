import type { WaitlistDemand } from '@papperdash/contracts';
export interface WaitlistEntry { email:string; locale:string; postcode?:string; interest?:string; frequency?:string; fulfilment?:string; city?:string; consentAt:string; createdAt:string; updatedAt:string }
const count=(es:WaitlistEntry[],k:keyof WaitlistEntry,vals:string[])=>Object.fromEntries(vals.map(v=>[v,es.filter(e=>e[k]===v).length]));
const top=(m:Map<string,number>)=>[...m].map(([city,count])=>({city,count})).sort((a,b)=>b.count-a.count).slice(0,20);
export function demandOf(es:WaitlistEntry[]):WaitlistDemand{
 const cities=new Map<string,number>(),areas=new Map<string,number>(),locales:Record<string,number>={},weeks=new Map<string,number>();
 for(const e of es){ if(e.city)cities.set(e.city,(cities.get(e.city)??0)+1); if(e.postcode)areas.set(e.postcode.slice(0,3),(areas.get(e.postcode.slice(0,3))??0)+1); locales[e.locale]=(locales[e.locale]??0)+1; const w=e.createdAt.slice(0,10); weeks.set(w,(weeks.get(w)??0)+1); }
 return { total:es.length, surveyed:es.filter(e=>e.interest||e.frequency||e.fulfilment||e.city).length,
  interest:count(es,'interest',['documents','photos','both']) as WaitlistDemand['interest'],
  frequency:count(es,'frequency',['weekly','monthly','occasionally']) as WaitlistDemand['frequency'],
  fulfilment:count(es,'fulfilment',['locker','delivery','either']) as WaitlistDemand['fulfilment'],
  cities:top(cities), postcodeAreas:top(areas).map(x=>({area:x.city,count:x.count})), locales,
  byWeek:[...weeks].map(([week,count])=>({week,count})).sort((a,b)=>a.week.localeCompare(b.week)) };
}
const esc=(v:unknown)=>`"${String(v??'').replaceAll('"','""')}"`;
export function entriesCsv(es:WaitlistEntry[]){const h=['email','locale','postcode','city','interest','frequency','fulfilment','consentAt','createdAt','updatedAt'];return '\uFEFF'+[h.join(','),...es.map(e=>h.map(k=>esc(e[k as keyof WaitlistEntry])).join(','))].join('\n');}
export function demandCsv(d:WaitlistDemand){const rows:[string,string,number][]=[['total','',d.total],['surveyed','',d.surveyed],
 ...Object.entries(d.interest).map(([k,v])=>['interest',k,v] as [string,string,number]),
 ...Object.entries(d.frequency).map(([k,v])=>['frequency',k,v] as [string,string,number]),
 ...Object.entries(d.fulfilment).map(([k,v])=>['fulfilment',k,v] as [string,string,number]),
 ...d.cities.map(c=>['city',c.city,c.count] as [string,string,number]),
 ...d.postcodeAreas.map(c=>['postcodeArea',c.area,c.count] as [string,string,number])];
 return '\uFEFFsection,key,count\n'+rows.map(r=>r.map(esc).join(',')).join('\n');}
