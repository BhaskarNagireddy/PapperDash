import { admin, demandCsv, demandOf, entriesCsv, readEntries } from './_waitlist.mjs';
export const config={path:'/v1/admin/waitlist/export'};
export default async(req)=>{const denied=admin(req);if(denied)return denied;
 const demand=new URL(req.url).searchParams.get('format')==='demand';const es=await readEntries();
 return new Response(demand?demandCsv(demandOf(es)):entriesCsv(es),{headers:{'content-type':'text/csv; charset=utf-8','content-disposition':`attachment; filename="papperdash-${demand?'demand':'waitlist'}.csv"`}});};
