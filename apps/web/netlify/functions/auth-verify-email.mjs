import { consumeToken, getUser, json, saveUser } from './_auth.mjs';
export const config={path:'/v1/auth/verify-email'};
export default async(req)=>{
 if(req.method!=='POST')return json({error:'method_not_allowed'},405);
 const b=await req.json().catch(()=>null);
 const email=await consumeToken('verify',b?.token);
 if(!email)return json({error:'link_expired',message:'This link has expired or was already used.'},410);
 const user=await getUser(email);if(user){user.emailVerified=true;await saveUser(user);}
 return new Response(null,{status:204});
};
