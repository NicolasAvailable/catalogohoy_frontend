import { isOnboardingUrl, isPlatformUrl } from './meta-pixel';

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
