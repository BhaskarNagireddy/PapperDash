import { admin, demandOf, json, readEntries } from './_waitlist.mjs';
export const config={path:'/v1/admin/waitlist/demand'};
export default async(req)=>admin(req)??json(demandOf(await readEntries()));
