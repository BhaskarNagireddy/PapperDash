import { consumeToken, deleteAllSessions, getUser, json, setPassword } from './_auth.mjs';
export const config={path:'/v1/auth/password-reset/confirm'};
export default async(req)=>{
 if(req.method!=='POST')return json({error:'method_not_allowed'},405);
 const b=await req.json().catch(()=>null);
 if(String(b?.password??'').length<10)return json({error:'validation_failed',message:'Use at least 10 characters.',issues:[{path:'password',message:'too_short'}]},422);
 const email=await consumeToken('reset',b?.token);
 if(!email)return json({error:'link_expired',message:'This link has expired or was already used.'},410);
 const user=await getUser(email);if(!user)return json({error:'link_expired',message:'This link has expired or was already used.'},410);
 await setPassword(user,String(b.password));await deleteAllSessions(email);
 return new Response(null,{status:204});
};
