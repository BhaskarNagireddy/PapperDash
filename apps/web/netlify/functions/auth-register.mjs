import { createUser, getUser, issueToken, json, publicUser, validEmail } from './_auth.mjs';
import { emailConfigured, sendEmail, verifyEmailMessage } from './_email.mjs';
export const config={path:'/v1/auth/register'};
export default async(req)=>{
 if(req.method!=='POST')return json({error:'method_not_allowed'},405);
 const b=await req.json().catch(()=>null);
 const email=String(b?.email??'').trim().toLowerCase();
 const password=String(b?.password??'');
 const locale=b?.locale==='en'?'en':'sv';
 if(!validEmail(email))return json({error:'validation_failed',message:'Check the highlighted fields.',issues:[{path:'email',message:'invalid'}]},422);
 if(password.length<10)return json({error:'validation_failed',message:'Check the highlighted fields.',issues:[{path:'password',message:'too_short'}]},422);
 if(await getUser(email))return json({error:'email_taken',message:'An account with this email already exists.'},409);
 const user=await createUser({email,password,locale});
 const token=await issueToken('verify',email,24*3600*1000);
 const result=await sendEmail({to:email,...verifyEmailMessage(locale,token)});
 return json({user:publicUser(user),next:'verify-email',emailSent:result.sent,emailConfigured:emailConfigured()},201);
};
