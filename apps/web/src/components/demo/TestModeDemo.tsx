'use client';

import { useEffect, useRef, useState } from 'react';
import { PHOTO_SIZES, photoQuality, quotePhotoPrint, type PhotoSizeId } from '@papperdash/contracts';

type Lang = 'en' | 'sv';
type Kind = 'document' | 'photo';
type Fulfilment = 'locker' | 'delivery';

const copy = {
  en: {
    test: 'TEST MODE — no real payment, printing or delivery. Public ordering stays closed.',
    document: 'Document', photo: 'Photo print copy', uploadDoc: 'Upload document (PDF/image)',
    uploadPhoto: 'Upload photo', copies: 'Copies', colour: 'Colour', bw: 'Black & white',
    size: 'Photo size', finish: 'Finish', glossy: 'Glossy', matte: 'Matte', quantity: 'Quantity',
    cropX: 'Crop position ↔', cropY: 'Crop position ↕', zoom: 'Crop zoom',
    locker: 'Secure locker QR pickup', delivery: 'Home delivery (simulated courier)',
    pay: 'Pay in test mode', total: 'Total', low: 'Low resolution for this size — print may look soft.',
    steps: ['Uploaded & configured', 'Paid (test)', 'Simulated printing', 'Packed', 'Ready'],
    collect: 'Simulate QR collection', complete: 'Completed — thank you!',
    lockerReady: 'Packed in locker L-07. Show this QR payload at the station:',
    deliveryReady: 'Simulated courier delivered your parcel.',
    needFile: 'Choose a file first (it stays in your browser in this demo).',
  },
  sv: {
    test: 'TESTLÄGE — ingen riktig betalning, utskrift eller leverans. Beställning är fortfarande stängd.',
    document: 'Dokument', photo: 'Fotoutskrift (kopia)', uploadDoc: 'Ladda upp dokument (PDF/bild)',
    uploadPhoto: 'Ladda upp foto', copies: 'Kopior', colour: 'Färg', bw: 'Svartvitt',
    size: 'Fotostorlek', finish: 'Yta', glossy: 'Blank', matte: 'Matt', quantity: 'Antal',
    cropX: 'Beskärning ↔', cropY: 'Beskärning ↕', zoom: 'Beskärningszoom',
    locker: 'Säkert skåp med QR-kod', delivery: 'Hemleverans (simulerat bud)',
    pay: 'Betala i testläge', total: 'Totalt', low: 'Låg upplösning för storleken — utskriften kan bli mjuk.',
    steps: ['Uppladdad & inställd', 'Betald (test)', 'Simulerad utskrift', 'Packad', 'Klar'],
    collect: 'Simulera QR-hämtning', complete: 'Klart — tack!',
    lockerReady: 'Packad i skåp L-07. Visa denna QR-kod vid stationen:',
    deliveryReady: 'Det simulerade budet levererade ditt paket.',
    needFile: 'Välj en fil först (den stannar i din webbläsare i demon).',
  },
} as const;

export function TestModeDemo({ locale }: { locale: Lang }) {
  const t = copy[locale];
  const [kind, setKind] = useState<Kind>('document');
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState('');
  const [dims, setDims] = useState({ w: 0, h: 0 });
  const [copies, setCopies] = useState(1);
  const [colour, setColour] = useState(false);
  const [size, setSize] = useState<PhotoSizeId>('10x15');
  const [finish, setFinish] = useState<'glossy' | 'matte'>('glossy');
  const [quantity, setQuantity] = useState(5);
  const [crop, setCrop] = useState({ x: 50, y: 50, zoom: 1 });
  const [fulfilment, setFulfilment] = useState<Fulfilment>('locker');
  const [step, setStep] = useState(-1); // -1 configuring, 0..4 simulated flow, 5 completed
  const [error, setError] = useState('');
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const totalMinor = kind === 'photo'
    ? quotePhotoPrint({ size, quantity, fulfilment }).amountMinor
    : (colour ? 2500 : 1000) * copies + (fulfilment === 'delivery' ? 3900 : 0);
  const quality = kind === 'photo' && dims.w
    ? photoQuality(dims.w, dims.h, { x: 0, y: 0, width: 1 / crop.zoom, height: 1 / crop.zoom }, size)
    : null;

  function onFile(file: File | undefined) {
    if (!file) return;
    setFileName(file.name); setError(''); setStep(-1);
    if (file.type.startsWith('image/')) {
      const url = URL.createObjectURL(file);
      setPreview(url);
      const img = new Image();
      img.onload = () => setDims({ w: img.naturalWidth, h: img.naturalHeight });
      img.src = url;
    } else setPreview('');
  }

  function pay() {
    if (!fileName) { setError(t.needFile); return; }
    setStep(0);
    [1, 2, 3, 4].forEach((s, i) => timers.current.push(setTimeout(() => setStep(s), 700 * (i + 1))));
  }

  const field = { display: 'grid', gap: 4 } as const;
  return (
    <div style={{ display: 'grid', gap: 'var(--space-4)' }}>
      <p role="note" style={{ padding: 'var(--space-4)', border: '2px solid var(--color-dash)', borderRadius: 'var(--radius-md)' }}>{t.test}</p>
      <div role="tablist" aria-label="Product" style={{ display: 'flex', gap: 'var(--space-2)' }}>
        {(['document', 'photo'] as Kind[]).map((k) => (
          <button key={k} role="tab" aria-selected={kind === k} onClick={() => { setKind(k); setStep(-1); }}
            style={{ minHeight: 'var(--target-min)', padding: '0 var(--space-4)', fontWeight: kind === k ? 800 : 400 }}>
            {k === 'document' ? t.document : t.photo}
          </button>
        ))}
      </div>

      <label style={field}>{kind === 'document' ? t.uploadDoc : t.uploadPhoto}
        <input type="file" accept={kind === 'document' ? '.pdf,image/*,.docx' : 'image/*'} onChange={(e) => onFile(e.target.files?.[0])} />
      </label>
      {fileName && <p>{fileName}{dims.w ? ` · ${dims.w}×${dims.h}px` : ''}</p>}

      {kind === 'document' ? (
        <div style={{ display: 'flex', gap: 'var(--space-4)', flexWrap: 'wrap' }}>
          <label style={field}>{t.copies}
            <input type="number" min={1} max={100} value={copies} onChange={(e) => setCopies(Math.max(1, +e.target.value || 1))} /></label>
          <label style={field}>{t.colour}
            <select value={colour ? 'colour' : 'bw'} onChange={(e) => setColour(e.target.value === 'colour')}>
              <option value="bw">{t.bw}</option><option value="colour">{t.colour}</option>
            </select></label>
        </div>
      ) : (
        <>
          {preview && (
            <div style={{ width: 300, height: size === '15x15' ? 300 : 200, overflow: 'hidden', border: '1px solid var(--color-line)' }}>
              <img src={preview} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover',
                objectPosition: `${crop.x}% ${crop.y}%`, transform: `scale(${crop.zoom})` }} />
            </div>
          )}
          <div style={{ display: 'flex', gap: 'var(--space-4)', flexWrap: 'wrap' }}>
            <label style={field}>{t.size}
              <select value={size} onChange={(e) => setSize(e.target.value as PhotoSizeId)}>
                {PHOTO_SIZES.map((s) => <option key={s.id} value={s.id}>{s.widthCm}×{s.heightCm} cm</option>)}
              </select></label>
            <label style={field}>{t.finish}
              <select value={finish} onChange={(e) => setFinish(e.target.value as 'glossy' | 'matte')}>
                <option value="glossy">{t.glossy}</option><option value="matte">{t.matte}</option>
              </select></label>
            <label style={field}>{t.quantity}
              <input type="number" min={1} max={50} value={quantity} onChange={(e) => setQuantity(Math.max(1, +e.target.value || 1))} /></label>
          </div>
          {(['x', 'y'] as const).map((axis) => (
            <label key={axis} style={field}>{axis === 'x' ? t.cropX : t.cropY}
              <input type="range" min={0} max={100} value={crop[axis]} onChange={(e) => setCrop({ ...crop, [axis]: +e.target.value })} /></label>
          ))}
          <label style={field}>{t.zoom}
            <input type="range" min={1} max={3} step={0.1} value={crop.zoom} onChange={(e) => setCrop({ ...crop, zoom: +e.target.value })} /></label>
          {quality?.warning && <p role="alert">{t.low} ({quality.dpi} DPI)</p>}
        </>
      )}

      <fieldset style={{ display: 'grid', gap: 'var(--space-2)' }}>
        {(['locker', 'delivery'] as Fulfilment[]).map((f) => (
          <label key={f}><input type="radio" name="fulfilment" checked={fulfilment === f} onChange={() => setFulfilment(f)} />{' '}
            {f === 'locker' ? t.locker : t.delivery}</label>
        ))}
      </fieldset>

      <p><strong>{t.total}: {(totalMinor / 100).toFixed(2)} SEK</strong></p>
      {error && <p role="alert">{error}</p>}
      <button onClick={pay} disabled={step >= 0 && step < 5} style={{ minHeight: 'var(--target-min)', fontWeight: 800 }}>{t.pay}</button>

      {step >= 0 && (
        <ol aria-live="polite">
          {t.steps.map((label, i) => <li key={label} aria-current={step === i ? 'step' : undefined}>{step > i || step === 5 ? '✓ ' : ''}{label}</li>)}
        </ol>
      )}
      {step === 4 && fulfilment === 'locker' && (
        <div><p>{t.lockerReady}</p><code>papperdash://collect/demo-order/L-07</code>
          <p><button onClick={() => setStep(5)} style={{ minHeight: 'var(--target-min)' }}>{t.collect}</button></p></div>
      )}
      {step === 4 && fulfilment === 'delivery' && <p>{t.deliveryReady} <button onClick={() => setStep(5)}>{t.complete}</button></p>}
      {step === 5 && <p role="status"><strong>{t.complete}</strong></p>}
    </div>
  );
}
