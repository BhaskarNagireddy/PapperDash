'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { api, ApiError } from '@/lib/api';

export function Approval({ sv }: { sv: boolean }) {
  const token = useRef('');
  const [state, set] = useState<'loading' | 'ready' | 'busy' | 'done' | 'login' | 'invalid' | 'failed'>('loading');
  useEffect(() => {
    if (token.current) return;
    const value = window.location.hash.slice(2);
    const valid = window.location.hash.startsWith('#/') && /^[A-Za-z0-9_-]{40,128}$/.test(value);
    window.history.replaceState(window.history.state, '', window.location.pathname);
    if (valid) token.current = value;
    set(valid ? 'ready' : 'invalid');
  }, []);

  async function approve() {
    if (!token.current || state !== 'ready') return;
    const value = token.current;
    token.current = '';
    set('busy');
    try {
      await api('/auth/qr/approve', { method: 'POST', body: JSON.stringify({ token: value }) });
      set('done');
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 0;
      set(status === 401 ? 'login' : status === 410 ? 'invalid' : 'failed');
    }
  }

  return (
    <div aria-live="polite">
      {state === 'loading' && <p>{sv ? 'Läser koden…' : 'Reading code…'}</p>}
      {(state === 'ready' || state === 'busy') && <>
        <p>{sv ? 'Godkänn bara om du själv har skannat koden på stationens skärm. Stationen får tillgång till ditt konto.' : 'Only approve if you scanned the code on the station screen yourself. This gives the station access to your account.'}</p>
        <Button onClick={approve} disabled={state === 'busy'}>{state === 'busy' ? (sv ? 'Vänta…' : 'Please wait…') : (sv ? 'Godkänn inloggning' : 'Approve sign-in')}</Button>
      </>}
      {state === 'done' && <p>{sv ? 'Inloggningen är godkänd. Fortsätt på stationens skärm.' : 'Sign-in approved. Continue on the station screen.'}</p>}
      {state === 'login' && <><p>{sv ? 'Logga in på mobilen och skanna sedan en ny kod på stationen.' : 'Sign in on your phone, then scan a new code at the station.'}</p><Link href={sv ? '/sv/login' : '/en/login'}>{sv ? 'Logga in' : 'Sign in'}</Link></>}
      {state === 'invalid' && <p>{sv ? 'Koden är ogiltig eller har gått ut. Skanna en ny kod på stationen.' : 'This code is invalid or expired. Scan a new code at the station.'}</p>}
      {state === 'failed' && <p>{sv ? 'Kontrollera stationens skärm. Om du inte är inloggad, skanna en ny kod med mobilen.' : 'Check the station screen. If you are still signed out, scan a new code with your phone.'}</p>}
      {state !== 'busy' && <p><Link href={sv ? '/sv' : '/en'}>{sv ? 'Till startsidan' : 'Back to home'}</Link></p>}
    </div>
  );
}
