import { describe, expect, it } from 'vitest';
import { loadConfig, UnsafeProductionConfigError } from './config.js';

const base = { DATABASE_URL: 'postgres://localhost/pd' };
const production = {
  ...base,
  NODE_ENV: 'production',
  PUBLIC_WEB_URL: 'https://www.papperdash.se',
  S3_BUCKET: 'papperdash-documents',
  S3_KMS_KEY_ID: 'arn:aws:kms:eu-north-1:123456789012:key/abc',
  EMAIL_FROM: 'PapperDash <no-reply@papperdash.se>',
  CORS_ORIGINS: 'https://papperdash.se, https://www.papperdash.se',
  MALWARE_SCANNER: 'clamav',
  CLAMD_HOST: 'clamd.internal',
};

describe('loadConfig', () => {
  it('uses safe defaults in development and switches optional integrations off', () => {
    const c = loadConfig(base);
    expect(c).toMatchObject({ port: 4000, cookieSecure: true, stripe: null, storage: null, email: null, stationKeys: {} });
    expect(c.oauthAudiences).toEqual({ google: [], apple: [] });
    expect(c.corsOrigins).toEqual(['http://localhost:3000']);
    expect(c.rateLimits.loginFailures).toEqual({ max: 5, windowMs: 15 * 60 * 1000 });
    // Ordering stays off until someone turns it on for the pilot station (ADR 0010).
    expect(c.orderingEnabled).toBe(false);
    // Development explicitly gets the pass-through scanner; production never does (below).
    expect(c.malwareScanner).toEqual({ mode: 'pass-through' });
  });

  it('switches integrations on only when all their settings are present', () => {
    const c = loadConfig({
      ...base,
      STRIPE_SECRET_KEY: 'rk_test_x',
      STRIPE_WEBHOOK_SECRET: 'whsec_x',
      GOOGLE_CLIENT_IDS: ' web.apps.googleusercontent.com , ios.apps.googleusercontent.com ',
      S3_BUCKET: 'b',
      EMAIL_FROM: 'a@b.se',
    });
    expect(c.stripe).toEqual({ secretKey: 'rk_test_x', webhookSecret: 'whsec_x', automaticTax: false });
    expect(c.oauthAudiences.google).toEqual(['web.apps.googleusercontent.com', 'ios.apps.googleusercontent.com']);
    expect(c.storage).toMatchObject({ bucket: 'b', region: 'eu-north-1' });
    expect(c.email).toEqual({ from: 'a@b.se', region: 'eu-north-1' });
    expect(loadConfig({ ...base, STRIPE_SECRET_KEY: 'rk_test_x' }).stripe).toBeNull();
  });

  it('uses the test checkout only outside production and only without Stripe', () => {
    expect(loadConfig(base).devPayments).toBe(true);
    expect(loadConfig({ ...base, STRIPE_SECRET_KEY: 'rk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_x' }).devPayments).toBe(false);
    expect(loadConfig(production).devPayments).toBe(false);
  });

  it('rejects malformed secrets and station keys', () => {
    expect(() => loadConfig({ ...base, STRIPE_SECRET_KEY: 'pk_test_publishable' })).toThrow(/secret \(sk_\) or restricted \(rk_\)/);
    expect(() => loadConfig({ ...base, STATION_KEYS: '{"lund-1":"short"}' })).toThrow(/STATION_KEYS/);
    expect(() => loadConfig({ ...base, STATION_KEYS: 'not json' })).toThrow(/STATION_KEYS/);
  });

  it('starts in production when every safety setting is present', () => {
    const c = loadConfig(production);
    expect(c.email).toMatchObject({ from: 'PapperDash <no-reply@papperdash.se>' });
    expect(c.corsOrigins).toEqual(['https://papperdash.se', 'https://www.papperdash.se']);
  });

  it.each([
    ['COOKIE_SECURE', { COOKIE_SECURE: 'false' }, /COOKIE_SECURE/],
    ['document storage', { S3_BUCKET: undefined }, /S3_BUCKET/],
    ['encryption key', { S3_KMS_KEY_ID: undefined }, /S3_KMS_KEY_ID/],
    ['email sender (else reset links would be logged)', { EMAIL_FROM: undefined }, /EMAIL_FROM/],
    ['https site', { PUBLIC_WEB_URL: 'http://www.papperdash.se' }, /https/],
    ['website origins for CORS', { CORS_ORIGINS: undefined }, /CORS_ORIGINS is required/],
    ['Stripe when ordering is open', { ORDERING_ENABLED: 'true' }, /ORDERING_ENABLED needs STRIPE/],
    ['a CORS wildcard', { CORS_ORIGINS: '*' }, /exact https origins/],
    ['plain-http CORS origins', { CORS_ORIGINS: 'http://papperdash.se' }, /exact https origins/],
    ['a malware scanner', { MALWARE_SCANNER: undefined }, /MALWARE_SCANNER=clamav is required/],
    ['scanning switched off (pass-through)', { MALWARE_SCANNER: 'pass-through' }, /MALWARE_SCANNER=clamav is required/],
    ['the clamd host', { CLAMD_HOST: undefined }, /CLAMD_HOST is required/],
    ['CORS origins with a path', { CORS_ORIGINS: 'https://papperdash.se/app' }, /exact https origins/],
  ])('refuses to start in production without %s', (_name, change, message) => {
    const env = { ...production, ...change };
    expect(() => loadConfig(env as NodeJS.ProcessEnv)).toThrow(UnsafeProductionConfigError);
    expect(() => loadConfig(env as NodeJS.ProcessEnv)).toThrow(message);
  });
});

describe('malware scanner config', () => {
  it('configures clamd when asked, in any environment', () => {
    expect(loadConfig({ ...base, MALWARE_SCANNER: 'clamav', CLAMD_HOST: 'clamd', CLAMD_PORT: '3311' }).malwareScanner).toEqual({
      mode: 'clamav',
      host: 'clamd',
      port: 3311,
    });
    expect(loadConfig(production).malwareScanner).toEqual({ mode: 'clamav', host: 'clamd.internal', port: 3310 });
  });

  it('never silently falls back to pass-through when clamav is asked for without a host', () => {
    expect(() => loadConfig({ ...base, MALWARE_SCANNER: 'clamav' })).toThrow(/CLAMD_HOST is required/);
  });
});
