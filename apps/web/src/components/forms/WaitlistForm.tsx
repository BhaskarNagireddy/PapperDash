'use client';

import { JoinWaitlistInput, type Locale } from '@papperdash/contracts';
import { useState, type FormEvent } from 'react';
import type { Messages } from '@/i18n/en';
import { api } from '@/lib/api';
import { fill, validate } from '@/lib/errors';
import { Checkbox, Field, Notice, Select } from './Field';
import { SubmitButton } from './SubmitButton';
import styles from './forms.module.css';
import { useSubmit } from './useSubmit';

type T = Pick<Messages, 'waitlist' | 'form' | 'errors'>;

export function WaitlistForm({ locale, t }: { locale: Locale; t: T }) {
  const { pending, error, setError, run } = useSubmit(t.errors);
  const [joined, setJoined] = useState<{ email: string; emailSent: boolean } | null>(null);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const postcode = String(form.get('postcode') ?? '').trim();
    const pick = (name: string) => { const v = String(form.get(name) ?? '').trim(); return v || undefined; };
    const input = { email: form.get('email'), postcode: postcode || undefined, interest: pick('interest'), frequency: pick('frequency'), fulfilment: pick('fulfilment'), city: pick('city'), consent: form.get('consent') === 'on', locale };
    void run(async () => {
      const checked = validate(JoinWaitlistInput, input, t.errors);
      if (!checked.ok) {
        setError(checked.error);
        const first = Object.keys(checked.error.fields)[0];
        requestAnimationFrame(() => {
          const el = first ? document.querySelector<HTMLElement>(`[name="${first}"]`) : null;
          el?.focus({ preventScroll: false });
          el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        });
        return;
      }
      const res = await api<{ emailSent?: boolean }>('/waitlist', { method: 'POST', body: JSON.stringify(checked.data) });
      setJoined({ email: checked.data.email, emailSent: res.emailSent === true });
    });
  }

  if (joined) {
    return (
      <Notice tone="success">
        <p className="heading">{t.waitlist.doneTitle}</p>
        <p>{fill(joined.emailSent ? t.waitlist.doneBody : t.waitlist.doneBodyNoEmail, { email: joined.email })}</p>
      </Notice>
    );
  }
  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate>
      <Field label={t.form.email} name="email" type="email" autoComplete="email" inputMode="email" required error={error.fields.email} />
      <Field label={t.waitlist.postcode} note={t.form.optional} hint={t.waitlist.postcodeHint} name="postcode" autoComplete="postal-code" inputMode="numeric" error={error.fields.postcode} />
      <p className="small muted">{t.waitlist.surveyIntro}</p>
      <Select label={t.waitlist.interest} note={t.form.optional} name="interest" defaultValue="" options={[{ value: '', label: t.waitlist.notSaying }, { value: 'documents', label: t.waitlist.interestDocuments }, { value: 'photos', label: t.waitlist.interestPhotos }, { value: 'both', label: t.waitlist.interestBoth }]} error={error.fields.interest} />
      <Select label={t.waitlist.frequency} note={t.form.optional} name="frequency" defaultValue="" options={[{ value: '', label: t.waitlist.notSaying }, { value: 'weekly', label: t.waitlist.frequencyWeekly }, { value: 'monthly', label: t.waitlist.frequencyMonthly }, { value: 'occasionally', label: t.waitlist.frequencyOccasionally }]} error={error.fields.frequency} />
      <Select label={t.waitlist.fulfilment} note={t.form.optional} name="fulfilment" defaultValue="" options={[{ value: '', label: t.waitlist.notSaying }, { value: 'locker', label: t.waitlist.fulfilmentLocker }, { value: 'delivery', label: t.waitlist.fulfilmentDelivery }, { value: 'either', label: t.waitlist.fulfilmentEither }]} error={error.fields.fulfilment} />
      <Field label={t.waitlist.city} note={t.form.optional} hint={t.waitlist.cityHint} name="city" autoComplete="address-level2" maxLength={80} error={error.fields.city} />
      <Checkbox label={t.waitlist.consent} name="consent" required error={error.fields.consent} />
      {error.form ? <Notice tone="error">{error.form}</Notice> : null}
      <div className={styles.actions}>
        <SubmitButton pending={pending} label={t.waitlist.submit} sending={t.form.sending} />
      </div>
      <p className="small muted">{t.waitlist.privacy}</p>
    </form>
  );
}
