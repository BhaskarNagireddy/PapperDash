import { getStore } from '@netlify/blobs';
export const store=()=>getStore({name:'papperdash-waitlist',consistency:'strong'});
export async function readEntries(){const v=await store().get('entries.json',{type:'json'});return Array.isArray(v)?v:[];}
export async function saveEntry(input){const now=new Date().toISOString();const es=await readEntries();const i=es.findIndex(e=>e.email===input.email);
 const entry=i>=0?{...es[i],...input,consentAt:es[i].consentAt,createdAt:es[i].createdAt,updatedAt:now}:{...input,consentAt:now,createdAt:now,updatedAt:now};
 if(i>=0)es[i]=entry;else es.push(entry);await store().setJSON('entries.json',es);return entry;}
export const json=(b,s=200)=>new Response(JSON.stringify(b),{status:s,headers:{'content-type':'application/json'}});
export function admin(req){if(!process.env.WAITLIST_ADMIN_TOKEN)return json({error:'admin_setup_needed',message:'Set WAITLIST_ADMIN_TOKEN in Netlify to view/export demand.'},503);
 if(req.headers.get('x-admin-token')!==process.env.WAITLIST_ADMIN_TOKEN)return json({error:'forbidden',message:'Admin token required.'},403);return null;}
const count=(es,k,vals)=>Object.fromEntries(vals.map(v=>[v,es.filter(e=>e[k]===v).length]));
export function demandOf(es){const cities=new Map(),areas=new Map(),locales={},weeks=new Map();
 for(const e of es){if(e.city)cities.set(e.city,(cities.get(e.city)??0)+1);if(e.postcode)areas.set(e.postcode.slice(0,3),(areas.get(e.postcode.slice(0,3))??0)+1);locales[e.locale]=(locales[e.locale]??0)+1;const w=e.createdAt.slice(0,10);weeks.set(w,(weeks.get(w)??0)+1);}
 const top=m=>[...m].map(([city,count])=>({city,count})).sort((a,b)=>b.count-a.count).slice(0,20);
 return{total:es.length,surveyed:es.filter(e=>e.interest||e.frequency||e.fulfilment||e.city).length,interest:count(es,'interest',['documents','photos','both']),frequency:count(es,'frequency',['weekly','monthly','occasionally']),fulfilment:count(es,'fulfilment',['locker','delivery','either']),cities:top(cities),postcodeAreas:top(areas).map(x=>({area:x.city,count:x.count})),locales,byWeek:[...weeks].map(([week,count])=>({week,count}))};}
const esc=v=>`"${String(v??'').replaceAll('"','""')}"`;
export function entriesCsv(es){const h=['email','locale','postcode','city','interest','frequency','fulfilment','consentAt','createdAt','updatedAt'];return '\uFEFF'+[h.join(','),...es.map(e=>h.map(k=>esc(e[k])).join(','))].join('\n');}
export function demandCsv(d){const rows=[['total','',d.total],['surveyed','',d.surveyed],...Object.entries(d.interest).map(([k,v])=>['interest',k,v]),...Object.entries(d.frequency).map(([k,v])=>['frequency',k,v]),...Object.entries(d.fulfilment).map(([k,v])=>['fulfilment',k,v]),...d.cities.map(c=>['city',c.city,c.count]),...d.postcodeAreas.map(c=>['postcodeArea',c.area,c.count])];
 return '\uFEFFsection,key,count\n'+rows.map(r=>r.map(esc).join(',')).join('\n');}
