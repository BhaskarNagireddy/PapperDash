import { deleteByLeaveToken, json } from './_waitlist.mjs';

export const config = { path: '/v1/waitlist/leave' };
export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const b = await req.json().catch(() => null);
  const deleted = await deleteByLeaveToken(b?.token);
  return deleted ? new Response(null, { status: 204 }) : json({ error: 'link_expired', message: 'This link was already used.' }, 410);
};
