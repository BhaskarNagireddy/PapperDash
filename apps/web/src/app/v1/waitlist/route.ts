import { JoinWaitlistInput } from '@papperdash/contracts';
import { blobsEnabled, saveEntry } from '@/lib/server-waitlist';
export const runtime='nodejs';
export async function POST(req:Request){
 if(!blobsEnabled()){ // local/CI/fullstack: proxy to core as before
   const core=(process.env.CORE_URL??'http://localhost:4000').replace(/\/$/,'');
   const r=await fetch(`${core}/v1/waitlist`,{method:'POST',headers:{'content-type':'application/json'},body:await req.text()});
   return new Response(await r.text(),{status:r.status,headers:{'content-type':r.headers.get('content-type')??'application/json'}});
 }
 const parsed=JoinWaitlistInput.safeParse(await req.json().catch(()=>null));
 if(!parsed.success)return Response.json({error:'validation_failed',message:'Check the highlighted fields.',issues:parsed.error.issues.map(i=>({path:i.path.join('.'),message:i.message}))},{status:422});
 const {email,locale,postcode,interest,frequency,fulfilment,city}=parsed.data; await saveEntry({email,locale,postcode,interest,frequency,fulfilment,city});
 return Response.json({message:'ok'},{status:202});
}
