import { getStore } from '@netlify/blobs';
import type { WaitlistEntry } from './waitlist-demand';
/** Live waitlist storage on Netlify Blobs until core backend is deployed. Core remains source once CORE_URL is set. */
export const blobsEnabled=()=>process.env.NETLIFY==='true'||process.env.WAITLIST_BLOBS==='1';
const store=()=>getStore({name:'papperdash-waitlist',consistency:'strong'});
export async function readEntries():Promise<WaitlistEntry[]>{const v=await store().get('entries.json',{type:'json'});return Array.isArray(v)?v as WaitlistEntry[]:[];}
export async function saveEntry(input:Omit<WaitlistEntry,'consentAt'|'createdAt'|'updatedAt'>){
 const now=new Date().toISOString(); const es=await readEntries(); const i=es.findIndex(e=>e.email===input.email);
 const entry:WaitlistEntry=i>=0?{...es[i]!, ...input, consentAt:es[i]!.consentAt, createdAt:es[i]!.createdAt, updatedAt:now}:{...input,consentAt:now,createdAt:now,updatedAt:now};
 if(i>=0)es[i]=entry;else es.push(entry); await store().setJSON('entries.json',es); return entry;
}
export function adminAuthorized(req:Request){const token=process.env.WAITLIST_ADMIN_TOKEN;return !!token&&req.headers.get('x-admin-token')===token;}
export const adminSetupNeeded=()=>!process.env.WAITLIST_ADMIN_TOKEN;
