import { checkPassword, getUser, issueSession, json, publicUser, saveUser, sessionCookie } from './_auth.mjs';
export const config={path:'/v1/auth/login'};
export default async(req)=>{
 if(req.method!=='POST')return json({error:'method_not_allowed'},405);
 const b=await req.json().catch(()=>null);
 const email=String(b?.email??'').trim().toLowerCase();
 const user=await getUser(email);
 const locked=user?.lockedUntil&&Date.parse(user.lockedUntil)>Date.now();
 if(locked)return json({error:'too_many_attempts',message:'Too many failed attempts.',retryAfterSec:Math.ceil((Date.parse(user.lockedUntil)-Date.now())/1000)},429);
 if(!user||!(await checkPassword(user,String(b?.password??'')))){
   if(user){user.failedLogins=(user.failedLogins??0)+1;if(user.failedLogins>=5){user.lockedUntil=new Date(Date.now()+15*60*1000).toISOString();user.failedLogins=0;}await saveUser(user);}
   return json({error:'invalid_credentials',message:'Wrong email or password.'},401);
 }
 user.failedLogins=0;user.lockedUntil=null;await saveUser(user);
 const session=await issueSession(user);
 return json({user:publicUser(user),expiresAt:session.expiresAt},200,{'set-cookie':sessionCookie(session.token)});
};
