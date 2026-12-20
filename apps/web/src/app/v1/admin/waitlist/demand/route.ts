import { adminAuthorized, adminSetupNeeded, blobsEnabled, readEntries } from '@/lib/server-waitlist';
import { demandOf } from '@/lib/waitlist-demand';
export const runtime='nodejs';
export async function GET(req:Request){
 if(!blobsEnabled()){const core=(process.env.CORE_URL??'http://localhost:4000').replace(/\/$/,'');const r=await fetch(`${core}/v1/admin/waitlist/demand`,{headers:{cookie:req.headers.get('cookie')??''}});return new Response(await r.text(),{status:r.status,headers:{'content-type':'application/json'}});}
 if(adminSetupNeeded())return Response.json({error:'admin_setup_needed',message:'Set WAITLIST_ADMIN_TOKEN in Netlify to view demand.'},{status:503});
 if(!adminAuthorized(req))return Response.json({error:'forbidden',message:'Admin token required.'},{status:403});
 return Response.json(demandOf(await readEntries()));
}
