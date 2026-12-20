import { adminAuthorized, adminSetupNeeded, readEntries } from '@/lib/server-waitlist';
import { demandCsv, demandOf, entriesCsv } from '@/lib/waitlist-demand';
export const runtime='nodejs';
export async function GET(req:Request){
 if(adminSetupNeeded())return Response.json({error:'admin_setup_needed',message:'Set WAITLIST_ADMIN_TOKEN in Netlify to export.'},{status:503});
 if(!adminAuthorized(req))return Response.json({error:'forbidden',message:'Admin token required.'},{status:403});
 const format=new URL(req.url).searchParams.get('format'); const es=await readEntries();
 const demand=format==='demand'; const csv=demand?demandCsv(demandOf(es)):entriesCsv(es);
 return new Response(csv,{headers:{'content-type':'text/csv; charset=utf-8','content-disposition':`attachment; filename="papperdash-${demand?'demand':'waitlist'}.csv"`}});
}
