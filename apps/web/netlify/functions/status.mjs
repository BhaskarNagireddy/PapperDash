import { json } from './_waitlist.mjs';
export const config={path:'/v1/status'};
export default async()=>json({ordering:false});
