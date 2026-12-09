// RevenueCatService: el SDK nunca debe comprar en anónimo. Caso real
// 2026-12-08 (may-store): tras cerrar y abrir sesión el SDK quedó con
// `$RCAnonymousID`, Apple cobró y el webhook no supo a qué tienda dar el plan.

const mockState: { appUserID: string; authUserId: string | null } = {
  appUserID: '$RCAnonymousID:abc',
  authUserId: 'auth-uuid-1',
};
const mockSdk = {
  setLogLevel: jest.fn(async () => undefined),
  configure: jest.fn(async () => undefined),
  enableAdServicesAttributionTokenCollection: jest.fn(async () => undefined),
  getAppUserID: jest.fn(async (): Promise<{ appUserID: string }> => ({ appUserID: mockState.appUserID })),
  logIn: jest.fn(async ({ appUserID }: { appUserID: string }) => {
    mockState.appUserID = appUserID;
    return { customerInfo: {}, created: false };
  }),
  logOut: jest.fn(async () => {
    mockState.appUserID = '$RCAnonymousID:new';
  }),
  purchasePackage: jest.fn(async () => ({ customerInfo: { entitlements: { active: {} } } })),
  restorePurchases: jest.fn(async () => ({ customerInfo: {} })),
};

jest.mock('@revenuecat/purchases-capacitor', () => ({
  Purchases: mockSdk,
  LOG_LEVEL: { ERROR: 'ERROR' },
}));
jest.mock('@sentry/angular', () => ({ captureMessage: jest.fn() }));
jest.mock('../../constants/tenant.constant', () => ({
  isNativeApp: () => true,
  isIosApp: () => true,
  isAndroidApp: () => false,
}));

jest.mock('../supabase/supabase', () => ({
  SupabaseClientProvider: {
    getInstance: () => ({
      auth: { getUser: async () => ({ data: { user: mockState.authUserId ? { id: mockState.authUserId } : null } }) },
    }),
  },
}));

import { RevenueCatService } from './revenuecat.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const pkg = { product: { identifier: 'ch_basico_monthly' } } as any;

describe('RevenueCatService · identidad del comprador', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockState.appUserID = '$RCAnonymousID:abc';
    mockState.authUserId = 'auth-uuid-1';
  });

  it('si el SDK quedó anónimo (logout previo), hace logIn antes de comprar', async () => {
    const svc = new RevenueCatService();
    const out = await svc.purchase(pkg);
    expect(out.ok).toBe(true);
    expect(mockSdk.logIn).toHaveBeenCalledWith({ appUserID: 'auth-uuid-1' });
    // el logIn ocurre ANTES de la compra
    expect(mockSdk.logIn.mock.invocationCallOrder[0]).toBeLessThan(
      mockSdk.purchasePackage.mock.invocationCallOrder[0]
    );
  });

  it('cerrar sesión y entrar con otra cuenta en la misma carga: re-identifica', async () => {
    const svc = new RevenueCatService();
    await svc.init();
    expect(mockState.appUserID).toBe('auth-uuid-1');
    await svc.logOut();
    expect(mockState.appUserID).toMatch(/^\$RCAnonymousID/);
    mockState.authUserId = 'auth-uuid-2';
    await svc.init(); // configure ya estaba cacheado: antes no hacía nada
    expect(mockSdk.configure).toHaveBeenCalledTimes(1);
    expect(mockState.appUserID).toBe('auth-uuid-2');
  });

  it('configure va sin appUserID y la identidad se fija con logIn (traspasa compras anónimas)', async () => {
    const svc = new RevenueCatService();
    await svc.init();
    const args = (mockSdk.configure.mock.calls[0] as unknown[])[0] as Record<string, unknown>;
    expect(args['appUserID']).toBeUndefined();
    expect(mockSdk.logIn).toHaveBeenCalledWith({ appUserID: 'auth-uuid-1' });
    expect(mockState.appUserID).toBe('auth-uuid-1');
  });

  it('ya identificado con el usuario correcto: no repite logIn', async () => {
    mockState.appUserID = 'auth-uuid-1';
    const svc = new RevenueCatService();
    await svc.purchase(pkg);
    expect(mockSdk.logIn).not.toHaveBeenCalled();
    expect(mockSdk.purchasePackage).toHaveBeenCalledTimes(1);
  });

  it('sin sesión de Supabase: bloquea la compra (no compra en anónimo)', async () => {
    mockState.authUserId = null;
    const svc = new RevenueCatService();
    const out = await svc.purchase(pkg);
    expect(out).toEqual({ ok: false, cancelled: false, error: 'not_identified' });
    expect(mockSdk.purchasePackage).not.toHaveBeenCalled();
  });

  it('si logIn falla: bloquea la compra', async () => {
    // falla en init() y en el reintento previo a la compra
    mockSdk.logIn
      .mockRejectedValueOnce(new Error('network'))
      .mockRejectedValueOnce(new Error('network'));
    const svc = new RevenueCatService();
    const out = await svc.purchase(pkg);
    expect(out.error).toBe('not_identified');
    expect(mockSdk.purchasePackage).not.toHaveBeenCalled();
  });

  it('restaurar compras también se hace identificado', async () => {
    const svc = new RevenueCatService();
    await svc.restore();
    expect(mockSdk.logIn).toHaveBeenCalledWith({ appUserID: 'auth-uuid-1' });
    expect(mockSdk.restorePurchases).toHaveBeenCalled();
  });
});
