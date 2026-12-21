import { getUser, issueToken, json } from './_auth.mjs';
import { emailConfigured, sendEmail, resetPasswordMessage } from './_email.mjs';
export const config={path:'/v1/auth/password-reset/request'};
export default async(req)=>{
 if(req.method!=='POST')return json({error:'method_not_allowed'},405);
 const b=await req.json().catch(()=>null);
 const email=String(b?.email??'').trim().toLowerCase();
 const user=await getUser(email);
 let sent=false;
 if(user){const token=await issueToken('reset',email,3600*1000);sent=(await sendEmail({to:email,...resetPasswordMessage(user.locale,token)})).sent;}
 return json({message:'ok',emailSent:sent,emailConfigured:emailConfigured()},202);
};
