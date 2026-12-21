import { currentUser, issueToken, json } from './_auth.mjs';
import { emailConfigured, sendEmail, verifyEmailMessage } from './_email.mjs';
export const config={path:'/v1/auth/verify-email/resend'};
export default async(req)=>{
 if(req.method!=='POST')return json({error:'method_not_allowed'},405);
 const user=await currentUser(req);if(!user)return json({error:'not_signed_in',message:'Not signed in.'},401);
 if(user.emailVerified)return json({message:'ok',emailSent:false,emailConfigured:emailConfigured()},202);
 const token=await issueToken('verify',user.email,24*3600*1000);
 const result=await sendEmail({to:user.email,...verifyEmailMessage(user.locale,token)});
 return json({message:'ok',emailSent:result.sent,emailConfigured:emailConfigured()},202);
};
