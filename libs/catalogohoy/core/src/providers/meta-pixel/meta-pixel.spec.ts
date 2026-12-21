import {
  hashAdvancedMatching,
  isOnboardingUrl,
  isPlatformUrl,
  normalizeAdvancedMatching,
} from './meta-pixel';

describe('isPlatformUrl (pixel propio solo en la plataforma)', () => {
  it.each([
    '/admin',
    '/admin/orders?order=12',
    '/pos',
    '/onboarding',
    '/bienvenida',
    '/login',
    '/signup',
    '/conectar/whatsapp?state=x',
    '/accept-invite?token=y',
  ])('plataforma: %s', (url) => {
    expect(isPlatformUrl(url)).toBe(true);
  });

  it.each([
    '/',
    '',
    '/?category=3',
    '/product/123',
    '/checkout',
    '/checkout?preview=true',
    '/v/juan',
    '/order/9/invoice',
    '/administrador', // no es /admin
    '/public/report',
  ])('catálogo del comercio (sin pixel propio): %s', (url) => {
    expect(isPlatformUrl(url)).toBe(false);
  });
});

describe('isOnboardingUrl (datos del navegador para el registro server-side)', () => {
  it.each(['/onboarding', '/onboarding/step-2?x=1', '/bienvenida'])('onboarding: %s', (url) => {
    expect(isOnboardingUrl(url)).toBe(true);
  });
  it.each(['/', '/admin', '/signup', '/onboardingx'])('no onboarding: %s', (url) => {
    expect(isOnboardingUrl(url)).toBe(false);
  });
});

describe('normalizeAdvancedMatching (datos del usuario para el pixel)', () => {
  it('normaliza como pide Meta', () => {
    expect(
      normalizeAdvancedMatching({
        email: '  Nico@CatalogoHoy.COM ',
        phone: '+58 414-489 3123',
        firstName: ' José Luis ',
        lastName: 'Pérez Gómez',
        country: 'VE',
        externalId: 'abc-123',
      })
    ).toEqual({
      em: 'nico@catalogohoy.com',
      ph: '584144893123',
      fn: 'josé',
      ln: 'pérez',
      country: 've',
      external_id: 'abc-123',
    });
  });

  it('descarta valores vacíos o inválidos', () => {
    expect(
      normalizeAdvancedMatching({ email: 'sin-arroba', phone: '123', country: 'Venezuela' })
    ).toEqual({});
  });
});

describe('hashAdvancedMatching', () => {
  it('hashea cada valor con SHA-256 hex', async () => {
    const { webcrypto } = await import('node:crypto');
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
    const out = await hashAdvancedMatching({ em: 'test@example.com' });
    expect(out).toEqual({
      em: '973dfe463ec85785f5f95af5ba3906eedb2d931c24e69824a89ea65dba4e813b',
    });
  });
});

describe('normalizeAdvancedMatching: apellido desde el nombre completo', () => {
  it('usa la última palabra del nombre si no hay last_name', () => {
    expect(normalizeAdvancedMatching({ firstName: 'Ana María Pérez' })).toEqual({
      fn: 'ana',
      ln: 'pérez',
    });
  });
});
