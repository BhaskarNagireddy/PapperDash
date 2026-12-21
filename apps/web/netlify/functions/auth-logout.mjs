import { clearSessionCookie, deleteSession, json } from './_auth.mjs';
export const config={path:'/v1/auth/logout'};
export default async(req)=>{if(req.method!=='POST')return json({error:'method_not_allowed'},405);await deleteSession(req);return new Response(null,{status:204,headers:{'set-cookie':clearSessionCookie()}});};
