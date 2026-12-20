import { blobsEnabled } from '@/lib/server-waitlist';
export async function GET(){ if(blobsEnabled()&&!process.env.CORE_URL)return Response.json({ordering:false});
 const core=(process.env.CORE_URL??'http://localhost:4000').replace(/\/$/,'');
 try{const r=await fetch(`${core}/v1/status`);return new Response(await r.text(),{status:r.status,headers:{'content-type':'application/json'}});}catch{return Response.json({ordering:false});} }
