'use client';

import {
  PHOTO_FINISHES,
  PHOTO_SIZES,
  type DocumentView,
  type Locale,
  type Money,
  type OrderView,
  type PhotoFinish,
  type PhotoOrderQuoteView,
  type PhotoSizeId,
  type PriceListView,
  type ServiceStatus,
  type StationView,
} from '@papperdash/contracts';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent } from 'react';
import { Notice } from '@/components/forms/Field';
import forms from '@/components/forms/forms.module.css';
import { SubmitButton } from '@/components/forms/SubmitButton';
import { useSubmit } from '@/components/forms/useSubmit';
import print from '@/components/print/print.module.css';
import { ButtonLink } from '@/components/ui/Button';
import ui from '@/components/ui/ui.module.css';
import type { Messages } from '@/i18n/en';
import { api, ApiError } from '@/lib/api';
import { goToCheckout } from '@/lib/checkout';
import { fill, toFormError, type FormError } from '@/lib/errors';
import { formatMoney } from '@/lib/money';
import { cropFromPosition, fallbackPhotoTotal, isQuoteUnavailable, photoOrderInput, photoPrintQuality, type PhotoChoices, type PhotoFulfilment } from '@/lib/photos';
import { useSession } from '@/lib/session';
import { contentTypeOf, uploadDocument } from '@/lib/upload';
import styles from './photos.module.css';

type T = Pick<Messages, 'photos' | 'rejections' | 'errors' | 'form'>;
type Phase = { kind: 'empty' } | { kind: 'uploading'; name: string; percent: number } | { kind: 'processing'; name: string } | { kind: 'error'; message: string };
type QuoteState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ready'; value: PhotoOrderQuoteView }
  | { kind: 'fallback'; total: Money }
  | { kind: 'error'; error: FormError };

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Upload → size/finish/quantity → crop → locker or delivery → live price → order, on one page.
 * The price is always core's quote for this exact photo order (POST /orders/photo/quote); the
 * labelled fallback from earlier pricing appears only if that API is unavailable, and ordering
 * stays disabled until a live quote succeeds. While ordering is closed the call to action is
 * "Notify me" (the waitlist), never checkout.
 */
export function PhotoFlow({ locale, t }: { locale: Locale; t: T }) {
  const router = useRouter();
  const session = useSession();
  const [status, setStatus] = useState<ServiceStatus | null>(null);
  const [stations, setStations] = useState<StationView[]>([]);
  const [maxFileMb, setMaxFileMb] = useState(50);
  const [doc, setDoc] = useState<DocumentView | null>(null);
  const [preview, setPreview] = useState('');
  const [dims, setDims] = useState({ w: 0, h: 0 });
  const [phase, setPhase] = useState<Phase>({ kind: 'empty' });
  const [draggingFile, setDraggingFile] = useState(false);
  const [choices, setChoices] = useState<PhotoChoices>({
    size: '10x15',
    finish: 'glossy',
    quantity: 5,
    positionX: 0.5,
    positionY: 0.5,
    zoom: 1,
    fulfilment: 'delivery',
    stationId: '',
  });
  const [quote, setQuote] = useState<QuoteState>({ kind: 'idle' });
  const [ordered, setOrdered] = useState<OrderView | null>(null);
  const [redirecting, setRedirecting] = useState(false);
  const placing = useSubmit(t.errors);
  const fileInput = useRef<HTMLInputElement>(null);
  const dragStart = useRef<{ x: number; y: number; positionX: number; positionY: number; width: number; height: number } | null>(null);

  useEffect(() => {
    if (session.status === 'signed-out' && status?.ordering) router.replace(`/${locale}/login?next=/${locale}/photos`);
  }, [session.status, status?.ordering, router, locale]);

  useEffect(() => {
    api<ServiceStatus>('/status').then(setStatus, () => setStatus({ ordering: false }));
    api<PriceListView>('/pricing').then(
      (prices) => setMaxFileMb(prices.maxFileMb),
      () => undefined,
    );
    api<{ stations: StationView[] }>('/stations').then(
      ({ stations: list }) => {
        setStations(list);
        const locker = list.find((s) => s.lockers);
        if (locker) setChoices((c) => ({ ...c, fulfilment: 'locker', stationId: locker.id }));
      },
      () => setStations([]),
    );
  }, []);

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  const crop = useMemo(
    () => cropFromPosition(dims.w, dims.h, choices.size, choices.positionX, choices.positionY, choices.zoom),
    [dims, choices.size, choices.positionX, choices.positionY, choices.zoom],
  );
  const input = useMemo(() => (doc?.status === 'ready' ? photoOrderInput(doc.id, crop, choices) : null), [doc, crop, choices]);
  const inputKey = input ? JSON.stringify(input) : '';
  const quality = dims.w && dims.h ? photoPrintQuality(dims.w, dims.h, crop, choices.size) : null;
  const lockerStations = stations.filter((s) => s.lockers);
  const set = (patch: Partial<PhotoChoices>) => setChoices((c) => ({ ...c, ...patch }));

  // Re-price shortly after the last change; an answer for older choices is ignored.
  const latest = useRef('');
  useEffect(() => {
    latest.current = inputKey;
    if (!input) return setQuote({ kind: 'idle' });
    setQuote({ kind: 'loading' });
    const timer = setTimeout(() => {
      api<PhotoOrderQuoteView>('/orders/photo/quote', { method: 'POST', body: JSON.stringify(input) }).then(
        (value) => latest.current === inputKey && setQuote({ kind: 'ready', value }),
        (err: unknown) => {
          if (latest.current !== inputKey) return;
          if (err instanceof ApiError && isQuoteUnavailable(err.status)) {
            setQuote({ kind: 'fallback', total: fallbackPhotoTotal(input.photo) });
          } else {
            setQuote({ kind: 'error', error: toFormError(err, t.errors) });
          }
        },
      );
    }, 300);
    return () => clearTimeout(timer);
    // inputKey stands for input: re-price only when the choices really change, not on every new object.
  }, [inputKey, t.errors]);

  async function start(file: File) {
    const contentType = contentTypeOf(file);
    if (contentType !== 'image/jpeg' && contentType !== 'image/png') return setPhase({ kind: 'error', message: t.photos.unsupported });
    if (file.size > maxFileMb * 1024 * 1024) return setPhase({ kind: 'error', message: fill(t.errors.tooLarge, { mb: String(maxFileMb) }) });
    if (file.size === 0) return setPhase({ kind: 'error', message: t.rejections.empty });
    if (doc) void api(`/documents/${doc.id}`, { method: 'DELETE' }).catch(() => undefined);
    setDoc(null);
    setDims({ w: 0, h: 0 });
    const url = URL.createObjectURL(file);
    setPreview(url);
    const img = new Image();
    img.onload = () => setDims({ w: img.naturalWidth, h: img.naturalHeight });
    img.src = url;
    setPhase({ kind: 'uploading', name: file.name, percent: 0 });
    try {
      const result = await uploadDocument(
        file,
        contentType,
        (f) => setPhase({ kind: 'uploading', name: file.name, percent: Math.round(f * 100) }),
        () => setPhase({ kind: 'processing', name: file.name }),
      );
      if (result.status === 'ready') {
        setPhase({ kind: 'empty' });
        setDoc(result);
      } else {
        setPhase({ kind: 'error', message: result.rejection ? t.rejections[result.rejection.reason] : t.errors.generic });
      }
    } catch (err) {
      setPhase({ kind: 'error', message: toFormError(err, t.errors).form ?? t.errors.generic });
    }
  }

  async function remove() {
    if (doc) await api(`/documents/${doc.id}`, { method: 'DELETE' }).catch(() => undefined);
    setDoc(null);
    setPreview('');
    setDims({ w: 0, h: 0 });
    setPhase({ kind: 'empty' });
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDraggingFile(false);
    const file = e.dataTransfer.files[0];
    if (file) void start(file);
  };

  const onPreviewPointer = (e: PointerEvent<HTMLDivElement>) => {
    if (e.type === 'pointerdown') {
      const rect = e.currentTarget.getBoundingClientRect();
      dragStart.current = { x: e.clientX, y: e.clientY, positionX: choices.positionX, positionY: choices.positionY, width: rect.width, height: rect.height };
      e.currentTarget.setPointerCapture(e.pointerId);
    } else if (e.type === 'pointermove' && dragStart.current) {
      const d = dragStart.current;
      set({
        positionX: clamp01(d.positionX - (e.clientX - d.x) / Math.max(1, d.width)),
        positionY: clamp01(d.positionY - (e.clientY - d.y) / Math.max(1, d.height)),
      });
    } else {
      dragStart.current = null;
    }
  };

  if (((status && !status.ordering) || session.status === 'error') && session.status !== 'signed-in') {
    return (
      <>
        <Notice tone="info">{t.photos.orderingClosed}</Notice>
        <div className={forms.actions}>
          <ButtonLink href={`/${locale}/waitlist`}>{t.photos.notifyMe}</ButtonLink>
        </div>
      </>
    );
  }
  if (session.status !== 'signed-in') return <p className="muted">{t.photos.loading}</p>;
  const user = session.user;
  const busy = phase.kind === 'uploading' || phase.kind === 'processing';
  const size = PHOTO_SIZES.find((s) => s.id === choices.size) ?? PHOTO_SIZES[0];

  if (ordered) {
    return (
      <>
        <Notice tone="info">
          <p className="heading">{fill(t.photos.orderedTitle, { reference: ordered.reference })}</p>
          <p>{t.photos.orderedBody}</p>
        </Notice>
        {placing.error.form ? <Notice tone="error">{placing.error.form}</Notice> : null}
        <div className={forms.actions}>
          <ButtonLink href={`/${locale}/orders/${ordered.id}`}>{t.photos.openOrder}</ButtonLink>
        </div>
      </>
    );
  }

  return (
    <div className={print.flow}>
      <section className={print.section} aria-labelledby="photo-file-title">
        <h2 id="photo-file-title" className="heading">
          {t.photos.uploadTitle}
        </h2>
        <div className={print.picker}>
          {doc ? (
            <div className={print.fileCard}>
              <p className={print.fileName}>
                {dims.w ? fill(t.photos.ready, { name: doc.fileName, width: String(dims.w), height: String(dims.h) }) : doc.fileName}
              </p>
            </div>
          ) : null}
          <div
            className={`${print.drop} ${draggingFile ? print.dropActive : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDraggingFile(true);
            }}
            onDragLeave={() => setDraggingFile(false)}
            onDrop={onDrop}
          >
            <input
              ref={fileInput}
              id="photo-file"
              type="file"
              accept="image/jpeg,image/png,.jpg,.jpeg,.png"
              className={print.fileInput}
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void start(file);
              }}
            />
            <label htmlFor="photo-file" className={`${ui.button} ${ui.secondary}`} aria-disabled={busy || undefined}>
              {doc ? t.photos.otherPhoto : t.photos.choosePhoto}
            </label>
            <p className="small muted">{fill(t.photos.dropHint, { mb: String(maxFileMb) })}</p>
          </div>
          <div aria-live="polite">
            {phase.kind === 'uploading' ? (
              <div className={print.progressRow}>
                <p>{fill(t.photos.uploading, { name: phase.name, percent: String(phase.percent) })}</p>
                <progress max={100} value={phase.percent} className={print.progress} aria-label={phase.name} />
              </div>
            ) : phase.kind === 'processing' ? (
              <p>{fill(t.photos.processing, { name: phase.name })}</p>
            ) : null}
          </div>
          {phase.kind === 'error' ? <Notice tone="error">{phase.message}</Notice> : null}
          {doc ? (
            <div className={forms.actions}>
              <button type="button" className={print.linkButton} onClick={() => void remove()}>
                {t.photos.removePhoto}
              </button>
            </div>
          ) : null}
        </div>
      </section>

      <fieldset className={print.section}>
        <legend className="heading">{t.photos.settingsTitle}</legend>
        <fieldset className={print.choices}>
          <legend className={forms.label}>{t.photos.size}</legend>
          <div className={styles.sizeGrid}>
            {PHOTO_SIZES.map((s) => (
              <label key={s.id} className={`${styles.sizeCard} ${choices.size === s.id ? styles.cardChecked : ''}`}>
                <input
                  type="radio"
                  name="photo-size"
                  value={s.id}
                  checked={choices.size === s.id}
                  onChange={() => set({ size: s.id as PhotoSizeId })}
                />
                <span className={styles.sizeShape} style={{ aspectRatio: `${s.widthCm} / ${s.heightCm}` }} aria-hidden="true" />
                <span className={styles.cardLabel}>{fill(t.photos.sizeCm, { width: String(s.widthCm), height: String(s.heightCm) })}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className={print.choices}>
          <legend className={forms.label}>{t.photos.finish}</legend>
          <div className={styles.finishGrid}>
            {PHOTO_FINISHES.map((finish: PhotoFinish) => (
              <label key={finish} className={`${styles.finishCard} ${choices.finish === finish ? styles.cardChecked : ''}`}>
                <input type="radio" name="photo-finish" value={finish} checked={choices.finish === finish} onChange={() => set({ finish })} />
                <span>
                  <span className={styles.cardLabel}>{t.photos[finish]}</span>
                  <span className="small muted">{finish === 'glossy' ? t.photos.glossyBody : t.photos.matteBody}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className={print.field}>
          <label htmlFor="photo-quantity" className={forms.label}>
            {t.photos.quantity}
          </label>
          <p id="photo-quantity-hint" className="small muted">
            {t.photos.quantityHint}
          </p>
          <div className={styles.stepper}>
            <button
              type="button"
              className={styles.stepButton}
              aria-label={`${t.photos.quantity} −`}
              disabled={choices.quantity <= 1}
              onClick={() => set({ quantity: Math.max(1, choices.quantity - 1) })}
            >
              −
            </button>
            <input
              id="photo-quantity"
              className={`${forms.input} ${styles.quantityInput}`}
              type="number"
              inputMode="numeric"
              min={1}
              max={50}
              value={choices.quantity}
              aria-describedby="photo-quantity-hint"
              onChange={(e) => set({ quantity: Math.max(1, Math.min(50, Math.trunc(Number(e.target.value)) || 1)) })}
            />
            <button
              type="button"
              className={styles.stepButton}
              aria-label={`${t.photos.quantity} +`}
              disabled={choices.quantity >= 50}
              onClick={() => set({ quantity: Math.min(50, choices.quantity + 1) })}
            >
              +
            </button>
          </div>
        </div>
      </fieldset>

      <fieldset className={print.section} disabled={!preview}>
        <legend className="heading">{t.photos.cropTitle}</legend>
        <p className="small muted">{t.photos.cropHint}</p>
        <div
          className={styles.previewFrame}
          style={{ aspectRatio: `${size.widthCm} / ${size.heightCm}` }}
          onPointerDown={preview ? onPreviewPointer : undefined}
          onPointerMove={preview ? onPreviewPointer : undefined}
          onPointerUp={preview ? onPreviewPointer : undefined}
          onPointerCancel={preview ? onPreviewPointer : undefined}
        >
          {preview ? (
            // Local object URL preview; next/image cannot optimise a blob the customer just chose.
            <img
              src={preview}
              alt={t.photos.previewAlt}
              draggable={false}
              className={styles.previewImage}
              style={
                dims.w
                  ? {
                      width: `${100 / crop.width}%`,
                      height: `${100 / crop.height}%`,
                      left: `${(-crop.x / crop.width) * 100}%`,
                      top: `${(-crop.y / crop.height) * 100}%`,
                    }
                  : { width: '100%', height: '100%', objectFit: 'cover', objectPosition: `${choices.positionX * 100}% ${choices.positionY * 100}%` }
              }
            />
          ) : (
            <span className={styles.previewEmpty}>{t.photos.choosePhoto}</span>
          )}
        </div>
        <div className={styles.sliders}>
          <Slider
            id="crop-x"
            label={t.photos.cropX}
            value={Math.round(choices.positionX * 100)}
            display={`${Math.round(choices.positionX * 100)} %`}
            onChange={(v) => set({ positionX: v / 100 })}
          />
          <Slider
            id="crop-y"
            label={t.photos.cropY}
            value={Math.round(choices.positionY * 100)}
            display={`${Math.round(choices.positionY * 100)} %`}
            onChange={(v) => set({ positionY: v / 100 })}
          />
          <Slider
            id="crop-zoom"
            label={t.photos.zoom}
            min={100}
            max={300}
            value={Math.round(choices.zoom * 100)}
            display={`${choices.zoom.toFixed(1)}×`}
            onChange={(v) => set({ zoom: v / 100 })}
          />
        </div>
        <div className={forms.actions}>
          <button type="button" className={print.linkButton} onClick={() => set({ positionX: 0.5, positionY: 0.5, zoom: 1 })}>
            {t.photos.resetCrop}
          </button>
        </div>
        <div aria-live="polite">
          {quality ? (
            quality.warning ? (
              <p className={styles.qualityWarning} role="alert">
                {fill(t.photos.qualityLow, { dpi: String(quality.dpi) })}
              </p>
            ) : (
              <p className="small muted">{fill(t.photos.qualityGood, { dpi: String(quality.dpi) })}</p>
            )
          ) : null}
        </div>
      </fieldset>

      <fieldset className={print.section}>
        <legend className="heading">{t.photos.fulfilmentTitle}</legend>
        <div className={print.choices}>
          <label className={`${print.radio} ${choices.fulfilment === 'locker' ? print.radioChecked : ''}`} aria-disabled={!lockerStations.length || undefined}>
            <input
              type="radio"
              name="photo-fulfilment"
              checked={choices.fulfilment === 'locker'}
              disabled={!lockerStations.length}
              onChange={() => set({ fulfilment: 'locker' as PhotoFulfilment, stationId: lockerStations[0]?.id ?? '' })}
            />
            <span>
              <span className={print.radioLabel}>{t.photos.locker}</span>
              <span className="small muted">{t.photos.lockerBody}</span>
            </span>
          </label>
          <label className={`${print.radio} ${choices.fulfilment === 'delivery' ? print.radioChecked : ''}`}>
            <input
              type="radio"
              name="photo-fulfilment"
              checked={choices.fulfilment === 'delivery'}
              onChange={() => set({ fulfilment: 'delivery' as PhotoFulfilment, stationId: '' })}
            />
            <span>
              <span className={print.radioLabel}>{t.photos.delivery}</span>
              <span className="small muted">{t.photos.deliveryBody}</span>
            </span>
          </label>
        </div>
        {!lockerStations.length ? <p className="small muted">{t.photos.noLockerStations}</p> : null}
        {choices.fulfilment === 'locker' && lockerStations.length ? (
          <div className={print.field}>
            <label htmlFor="photo-station" className={forms.label}>
              {t.photos.station}
            </label>
            <select id="photo-station" className={forms.input} value={choices.stationId} onChange={(e) => set({ stationId: e.target.value })}>
              {lockerStations.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}, {s.address}, {s.city}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </fieldset>

      <section className={print.section} aria-labelledby="photo-price-title">
        <h2 id="photo-price-title" className="heading">
          {t.photos.priceTitle}
        </h2>
        <p className="muted">
          {fill(t.photos.summary, {
            quantity: String(choices.quantity),
            size: fill(t.photos.sizeCm, { width: String(size.widthCm), height: String(size.heightCm) }),
            finish: t.photos[choices.finish],
          })}
        </p>
        <div aria-live="polite">
          <Price locale={locale} t={t} quote={quote} />
        </div>
        {status && !status.ordering ? (
          <>
            <Notice tone="info">{t.photos.orderingClosed}</Notice>
            <div className={forms.actions}>
              <ButtonLink href={`/${locale}/waitlist`}>{t.photos.notifyMe}</ButtonLink>
            </div>
          </>
        ) : status?.ordering && !user.emailVerified ? (
          <>
            <Notice tone="info">{t.photos.verifyFirst}</Notice>
            <div className={forms.actions}>
              <ButtonLink href={`/${locale}/account`}>{t.photos.toAccount}</ButtonLink>
            </div>
          </>
        ) : status?.ordering ? (
          <form
            className={forms.form}
            onSubmit={(e) => {
              e.preventDefault();
              if (!input || quote.kind !== 'ready') return;
              void placing.run(async () => {
                const order = await api<OrderView>('/orders/photo', { method: 'POST', body: JSON.stringify(input) });
                setRedirecting(true);
                try {
                  await goToCheckout(order.id);
                } catch (err) {
                  setRedirecting(false);
                  setOrdered(order);
                  throw err;
                }
              });
            }}
          >
            {placing.error.form ? <Notice tone="error">{placing.error.form}</Notice> : null}
            <div className={forms.actions}>
              <SubmitButton pending={placing.pending || redirecting || quote.kind !== 'ready'} label={t.photos.placeOrder} sending={redirecting ? t.photos.redirecting : t.form.sending} />
            </div>
          </form>
        ) : null}
      </section>
    </div>
  );
}

function Price({ locale, t, quote }: { locale: Locale; t: T; quote: QuoteState }) {
  switch (quote.kind) {
    case 'idle':
      return <p className="muted">{t.photos.priceWaiting}</p>;
    case 'loading':
      return <p className="muted">{t.photos.calculating}</p>;
    case 'error':
      return <Notice tone="error">{quote.error.form}</Notice>;
    case 'fallback':
      return (
        <div className={styles.priceBlock}>
          <p className={styles.fallbackBadge}>{t.photos.fallbackLabel}</p>
          <p className={print.total}>
            <span>{t.photos.total}</span> <strong data-testid="photo-price-fallback">{formatMoney(quote.total, locale)}</strong>
          </p>
          <p className="small muted">{t.photos.fallbackNote}</p>
        </div>
      );
    case 'ready': {
      const q = quote.value;
      return (
        <div className={styles.priceBlock}>
          <dl className={styles.lines}>
            {q.lines.map((line, i) => (
              <div key={`${line.kind}-${i}`} className={styles.line}>
                <dt>{line.kind === 'delivery' ? t.photos.lineDelivery : t.photos.linePrinting}</dt>
                <dd>{formatMoney(line.amount, locale)}</dd>
              </div>
            ))}
          </dl>
          <p className={print.total}>
            <span>{t.photos.total}</span> <strong data-testid="photo-price-total">{formatMoney(q.total, locale)}</strong>
          </p>
          <p className="small muted">{fill(t.photos.vatIncluded, { vat: formatMoney(q.vat, locale) })}</p>
        </div>
      );
    }
  }
}

function Slider({
  id,
  label,
  value,
  display,
  min = 0,
  max = 100,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  display: string;
  min?: number;
  max?: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className={styles.sliderRow}>
      <label htmlFor={id} className={forms.label}>
        {label}
      </label>
      <input id={id} type="range" min={min} max={max} step={1} value={value} className={styles.slider} onChange={(e) => onChange(Number(e.target.value))} />
      <output htmlFor={id} className={styles.sliderValue}>
        {display}
      </output>
    </div>
  );
}
