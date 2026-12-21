import { currentUser, json, publicUser } from './_auth.mjs';
export const config={path:'/v1/auth/me'};
export default async(req)=>{const user=await currentUser(req);return user?json({user:publicUser(user)}):json({error:'not_signed_in',message:'Not signed in.'},401);};
