import { isDevMode, Injectable, inject } from '@angular/core';
import {
  isIosApp,
  isNativeApp,
  LanguageService,
  SupabaseClientProvider,
} from '@catalogohoy/core';
import {
  findCountryByCode,
  SUPPORTED_CURRENCIES,
  TenantCurrencyStore,
} from '@catalogohoy/ecommerce-config';
import { TenantMapper } from '@catalogohoy/tenant';
import { E } from '@shared/domain';
import { LocationService } from '@shared/infrastructure';
import { AuthApiError } from '@supabase/supabase-js';
import {
  BaseAuthenticationService,
  ForgottenPasswordCredentials,
  GoogleSignupCredentials,
  LoginCredentials,
  ResetPasswordCredentials,
  SignUpCredentials,
} from '../domain';
import { errorMapper } from './authentication-error';
import { authenticationTokenService } from './authentication-token.service';
import {
  GOOGLE_IOS_CLIENT_ID,
  GOOGLE_WEB_CLIENT_ID,
  NATIVE_APP_BUNDLE_ID,
} from './native-oauth.constants';

// Sentinel devuelto por `signup()` cuando Supabase exige confirmar el correo
// (no hay sesión todavía). El componente lo usa para mostrar "revisá tu correo"
// en vez de redirigir.
export const SIGNUP_CONFIRM_EMAIL = '__confirm_email__';

@Injectable({
  providedIn: 'root',
})
export class AuthenticationService implements BaseAuthenticationService {
  private readonly client = SupabaseClientProvider.getInstance();
  private readonly authenticationTokenService = authenticationTokenService;
  private readonly locationService = inject(LocationService);
  private readonly language = inject(LanguageService);
  private readonly tenantCurrency = inject(TenantCurrencyStore);

  /**
   * Setup tenant country + currency config right after signup. Fire-and-forget
   * — signup must succeed even if this fails.
   *
   *   1. If `explicitCountryCode` is provided (user picked at signup), use it
   *      and resolve the Spanish label from SUPPORTED_COUNTRIES.
   *   2. Otherwise fall back to geo-IP detection (Google OAuth path where we
   *      don't ask for country — though the signup form now always does).
   *
   * Writes:
   *   - `tenants.country` + `country_code`  (via update_tenant_country RPC)
   *   - `tenant_currency_config`            (upsert with country defaults)
   *   - `TenantCurrencyStore`               (localStorage cache seed)
   */
  private async setupTenantLocale(explicitCountryCode?: string): Promise<void> {
    try {
      let country: string | null = null;
      let countryCode: string | null = null;

      if (explicitCountryCode) {
        const found = findCountryByCode(explicitCountryCode);
        if (found) {
          country = found.label;
          countryCode = found.code;
        }
      }

      if (!countryCode) {
        // Geo-IP fallback (Google OAuth or missing explicit selection)
        if (!this.locationService.values) {
          await this.locationService.init();
        }
        const loc = this.locationService.values;
        if (loc?.country && loc?.countryCode) {
          country = loc.country;
          countryCode = loc.countryCode;
        }
      }

      if (!country || !countryCode) return;

      // 1. Persist tenant country
      await this.client.rpc('update_tenant_country', {
        p_country: country,
        p_country_code: countryCode,
      });

      // 2. Seed tenant_currency_config with country-appropriate defaults.
      //    VE: VES local + USD reference via BCV. Others: local currency only.
      const tenantId = await this.resolveMyTenantId();
      const defaults = this.buildCurrencyDefaults(countryCode);
      if (tenantId && defaults) {
        await this.client.from('tenant_currency_config').upsert(
          {
            tenant_id: tenantId,
            product_currency: defaults.productCurrency,
            display_currency: defaults.displayCurrency,
            exchange_rate_type: defaults.exchangeRateType,
            show_dual_currency: defaults.showDualCurrency,
            currency_symbol: defaults.currencySymbol,
            decimal_separator: defaults.decimalSeparator,
            thousand_separator: defaults.thousandSeparator,
          },
          { onConflict: 'tenant_id' }
        );

        // 3. Prime the localStorage cache so the next page renders instantly.
        this.tenantCurrency.setCurrency(tenantId, {
          localCode: defaults.productCurrency,
          localSymbol: defaults.currencySymbol,
          countryCode,
        });
      }
    } catch (err) {
      console.warn('setupTenantLocale failed:', err);
    }
  }

  private async resolveMyTenantId(): Promise<number | null> {
    const { data } = await this.client.rpc('get_my_tenant');
    const rows = data as { id?: number }[] | null;
    return rows?.[0]?.id ?? null;
  }

  private buildCurrencyDefaults(countryCode: string) {
    if (countryCode === 'VE') {
      return {
        productCurrency: 'VES',
        displayCurrency: 'USD',
        exchangeRateType: 'bcv_usd',
        showDualCurrency: true,
        currencySymbol: 'Bs.',
        decimalSeparator: ',',
        thousandSeparator: '.',
      };
    }
    const country = findCountryByCode(countryCode);
    if (!country) return null;
    const symbol =
      SUPPORTED_CURRENCIES.find((c) => c.code === country.defaultCurrency)
        ?.symbol ?? '$';
    return {
      productCurrency: country.defaultCurrency,
      displayCurrency: country.defaultCurrency,
      exchangeRateType: 'none',
      showDualCurrency: false,
      currencySymbol: symbol,
      decimalSeparator: country.decimalSeparator,
      thousandSeparator: country.thousandSeparator,
    };
  }

  public async login(
    credentials: LoginCredentials
  ): Promise<E.Either<Error, string>> {
    const { error } = await this.client.auth.signInWithPassword({
      email: credentials.email,
      password: credentials.password,
    });

    if (error) {
      return E.left(errorMapper(error as AuthApiError));
    }
    const tenantResult = await this._getMyTenant();
    if (tenantResult.isLeft()) return E.left(tenantResult.value);
    const tenant = tenantResult.value;
    return E.right(await this._authRedirectUrl(tenant.slug, tenant.customDomain));
  }

  public async signup(
    credentials: SignUpCredentials
  ): Promise<E.Either<Error, string>> {
    // Pass country in user_metadata so the `handle_new_user` DB hook
    // creates the tenant with the correct country_code from the start.
    // This prevents the Discord lead notification (triggered on
    // users_tenants INSERT) from firing with the stale 'VE' default.
    const selectedCountry = credentials.countryCode
      ? findCountryByCode(credentials.countryCode)
      : null;

    const { data, error } = await this.client.auth.signUp({
      email: credentials.email,
      password: credentials.password,
      phone: '',
      options: {
        // A dónde vuelve el usuario tras hacer clic en el link de verificación.
        emailRedirectTo: `${window.location.origin}/confirm-email`,
        data: {
          name: credentials.name,
          display_name: credentials.name,
          phone: '',
          // El wizard de onboarding pide el nombre de la tienda DESPUÉS del
          // signup, pero el hook handle_new_user de prod exige store_name para
          // crear el tenant (guard anti-huérfanos de OAuth). Centinela
          // "Mi tienda" → el hook crea el tenant con slug temporal mi-tienda-N,
          // que el wizard ya trata como provisional (TEMP_SLUG_PREFIXES) y
          // renombra al finalizar.
          store_name: credentials.storeName?.trim() || 'Mi tienda',
          store_country_code: selectedCountry?.code ?? null,
          store_country: selectedCountry?.label ?? null,
          // WhatsApp del vendedor (E.164) para notificaciones del catálogo.
          store_whatsapp: credentials.whatsapp ?? null,
          // Atribución del alta: la noti de leads (new-lead-slack) mapea
          // ios/android/web → "App iOS" / "App Android" / "Web".
          signup_platform: isNativeApp() ? (isIosApp() ? 'ios' : 'android') : 'web',
        },
      },
    });
    if (error) {
      return E.left(errorMapper(error as AuthApiError));
    }

    // Si la confirmación de correo está activada en Supabase, signUp NO devuelve
    // sesión: el usuario debe confirmar su email antes de entrar. El tenant ya lo
    // crea el hook `handle_new_user`, pero acá cortamos (no podemos llamar a
    // get_my_tenant sin sesión) y avisamos al componente con un sentinel para
    // que muestre la pantalla de "revisá tu correo".
    if (!data.session) {
      return E.right(SIGNUP_CONFIRM_EMAIL);
    }

    const tenantResult = await this._getMyTenant();
    if (tenantResult.isLeft()) return E.left(tenantResult.value);
    const tenant = tenantResult.value;
    await this.setupTenantLocale(credentials.countryCode);
    await this._tryRegisterReferral(Number(tenant.id), credentials.referralCode);
    // Confirmación de correo desactivada (hay sesión al toque): los signups
    // nuevos también van al wizard de onboarding, no directo al admin.
    return E.right(
      await this._authRedirectUrl(tenant.slug, tenant.customDomain, '/onboarding')
    );
  }

  /** Verifica el código OTP de 6 dígitos del correo de confirmación (paso 4 del
   *  signup por email). `verifyOtp` establece la sesión; el tenant ya lo creó
   *  `handle_new_user` en el signUp. Al confirmar, registramos el referral (que
   *  no pudo correr en el signup porque no había sesión) y mandamos al usuario
   *  al **wizard de onboarding**, no directo al admin. */
  public async verifySignupOtp(input: {
    email: string;
    token: string;
    countryCode?: string;
    referralCode?: string | null;
  }): Promise<E.Either<Error, string>> {
    const { error } = await this.client.auth.verifyOtp({
      email: input.email,
      token: input.token.trim(),
      type: 'signup',
    });
    if (error) {
      return E.left(errorMapper(error as AuthApiError));
    }
    const tenantResult = await this._getMyTenant();
    if (tenantResult.isLeft()) return E.left(tenantResult.value);
    const tenant = tenantResult.value;
    await this.setupTenantLocale(input.countryCode);
    await this._tryRegisterReferral(Number(tenant.id), input.referralCode);
    return E.right(
      await this._authRedirectUrl(tenant.slug, tenant.customDomain, '/onboarding')
    );
  }

  /** Reenvía el correo de confirmación (con el código OTP) al mismo email. */
  public async resendSignupOtp(email: string): Promise<E.Either<Error, void>> {
    const { error } = await this.client.auth.resend({ type: 'signup', email });
    if (error) {
      return E.left(errorMapper(error as AuthApiError));
    }
    return E.right(undefined);
  }

  /** Tenant del usuario recién autenticado. Justo después de signUp/verifyOtp
   *  el RPC a veces sale antes de que el cliente adjunte la sesión nueva y
   *  devuelve 0 filas (el tenant sí existe): reintentamos un par de veces en
   *  vez de reventar con "reading 'id'" y dejar al usuario sin registro. */
  private async _getMyTenant(): Promise<
    E.Either<Error, ReturnType<typeof TenantMapper.toDomain>>
  > {
    for (let attempt = 0; attempt < 4; attempt++) {
      if (attempt > 0) {
        await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
      }
      const { data, error } = await this.client.rpc('get_my_tenant');
      if (error) return E.left(new Error(error.message));
      if (data?.length) return E.right(TenantMapper.toDomain(data[0]));
    }
    return E.left(
      new Error('No pudimos cargar tu tienda. Inicia sesión para continuar.')
    );
  }

  /** Best-effort: si el usuario llegó por un link `?ref=` (o tipeó un código
   *  a mano), registramos el referral pending. Errores se silencian — el
   *  signup nunca falla por esto. */
  private async _tryRegisterReferral(
    referredTenantId: number,
    code: string | null | undefined
  ): Promise<void> {
    if (!code || !code.trim()) return;
    try {
      const { data, error } = await this.client.rpc('register_referral', {
        p_code: code.trim(),
        p_referred_tenant_id: referredTenantId,
      });
      if (error) {
        console.warn('register_referral failed:', error.message);
      }
    } catch (err) {
      console.warn('register_referral threw:', err);
    }
  }

  public async forgottenPassword(input: ForgottenPasswordCredentials) {
    // En la app nativa `window.location.origin` es `localhost` → el link del
    // email de reset sería inválido. Apuntamos siempre al reset-password web.
    const base = isNativeApp()
      ? 'https://auth.catalogohoy.com'
      : window.location.origin;
    const { error } = await this.client.auth.resetPasswordForEmail(
      input.email,
      { redirectTo: `${base}/reset-password` }
    );
    if (error) {
      return E.left(errorMapper(error as AuthApiError));
    } else {
      return E.right(undefined);
    }
  }

  /** Confirma el correo tras el clic en el link de verificación: establece la
   *  sesión con los tokens del fragment y devuelve la URL del admin del tenant
   *  (el tenant ya lo creó el hook handle_new_user en el signup). */
  public async confirmEmail(
    accessToken: string,
    refreshToken: string
  ): Promise<E.Either<Error, string>> {
    const { error: sessionError } = await this.client.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken || '',
    });
    if (sessionError) {
      return E.left(new Error(sessionError.message));
    }
    const tenantResult = await this._getMyTenant();
    if (tenantResult.isLeft()) return E.left(tenantResult.value);
    const tenant = tenantResult.value;
    // Confirmación de correo = completa un alta nueva → admin.
    // (La paywall /bienvenida quedó deshabilitada por ahora.)
    return E.right(await this._authRedirectUrl(tenant.slug, tenant.customDomain, '/admin'));
  }

  public async resetPassword(
    input: ResetPasswordCredentials
  ): Promise<E.Either<Error, void>> {
    const { error: sessionError } = await this.client.auth.setSession({
      access_token: input.accessToken,
      refresh_token: input.refreshToken || '',
    });

    if (sessionError) {
      return E.left(errorMapper(sessionError as AuthApiError));
    }

    const { error } = await this.client.auth.updateUser({
      password: input.password,
    });

    if (error) {
      return E.left(errorMapper(error as AuthApiError));
    } else {
      return E.right(undefined);
    }
  }
  public async loginWithGoogle(path: string): Promise<string | null> {
    const { data } = await this.client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/${path}`,
        skipBrowserRedirect: true,
      },
    });
    return data.url;
  }

  /** Init perezoso (y único) del plugin de login social nativo. */
  private socialLoginInit: Promise<void> | null = null;

  private initSocialLogin(): Promise<void> {
    this.socialLoginInit ??= import('@capgo/capacitor-social-login')
      .then(({ SocialLogin }) =>
        SocialLogin.initialize({
          google: {
            webClientId: GOOGLE_WEB_CLIENT_ID,
            iOSClientId: GOOGLE_IOS_CLIENT_ID,
            mode: 'online',
          },
          // Apple SOLO en iOS: en Android el plugin exige apple.redirectUrl y,
          // si falta, rechaza TODO el initialize (Google incluido). Por eso el
          // login con Google en Android nunca funcionó. En iOS el clientId no
          // llega al OS; solo le dice al plugin qué provider inicializar.
          ...(isIosApp() ? { apple: { clientId: NATIVE_APP_BUNDLE_ID } } : {}),
        })
      )
      .catch((e) => {
        // No cachear un init fallido: el próximo intento vuelve a probar.
        this.socialLoginInit = null;
        throw e;
      });
    return this.socialLoginInit;
  }

  /**
   * Login social NATIVO (Apple / Google) para la app iOS-Android: obtiene el
   * idToken con el SDK nativo y abre sesión en Supabase vía signInWithIdToken.
   * NO usa el flujo de redirects del navegador — Google bloquea OAuth dentro
   * de un WKWebView, por eso en nativo el camino es token-based.
   *
   * Devuelve el nombre del perfil si el provider lo entrega (Apple SOLO lo da
   * la PRIMERA vez que el usuario autoriza la app) para prefillear el alta del
   * catálogo cuando la cuenta todavía no tiene uno.
   */
  public async loginWithSocialNative(
    provider: 'apple' | 'google'
  ): Promise<E.Either<Error, { name: string | null }>> {
    try {
      await this.initSocialLogin();
      const { SocialLogin } = await import('@capgo/capacitor-social-login');
      // En Android el plugin RECHAZA cualquier `scopes` para Google si la
      // MainActivity no implementa ModifiedMainActivityForSocialLoginPlugin
      // ("You CANNOT use scopes without modifying the main activity"): por eso
      // el login con Google en Android nunca funcionó. email/profile/openid ya
      // vienen por defecto, así que en Android no mandamos scopes.
      const scopes =
        provider === 'apple'
          ? ['email', 'name']
          : isIosApp()
            ? ['email', 'profile']
            : undefined;
      const res = await SocialLogin.login({
        provider,
        options: scopes ? { scopes } : {},
      });
      const result = res.result as {
        idToken?: string | null;
        profile?: {
          givenName?: string | null;
          familyName?: string | null;
          name?: string | null;
        };
      };
      if (!result?.idToken) return E.left(new Error('social_cancelled'));

      const { data, error } = await this.client.auth.signInWithIdToken({
        provider,
        token: result.idToken,
      });
      if (error) {
        this.reportNativeSocialError(provider, 'signInWithIdToken', error.message);
        return E.left(new Error(error.message));
      }

      // Atribución del alta social en nativo: se setea UNA sola vez (si ya
      // viene en el user, es un login posterior y no se pisa). La noti de
      // leads lee user_metadata.signup_platform.
      if (!data.user?.user_metadata?.['signup_platform']) {
        try {
          await this.client.auth.updateUser({
            data: { signup_platform: isIosApp() ? 'ios' : 'android' },
          });
        } catch {
          /* best-effort: la atribución no bloquea el login */
        }
      }

      const name =
        [result.profile?.givenName, result.profile?.familyName]
          .filter(Boolean)
          .join(' ') ||
        result.profile?.name ||
        null;
      return E.right({ name });
    } catch (e) {
      // El usuario cerró la hoja nativa (cancel) u otro fallo del SDK.
      const msg = e instanceof Error ? e.message : String(e);
      if (/cancel|1001/i.test(msg)) return E.left(new Error('social_cancelled'));
      this.reportNativeSocialError(provider, 'sdk', msg);
      return E.left(new Error(msg));
    }
  }

  /**
   * Solo app iOS: abre "Iniciar sesión con Apple" y devuelve el idToken SIN
   * abrir sesión en Supabase. Lo usa Perfil → "Cambiar correo" para que quien
   * se registró con Apple (correo privado que no recibe nuestros correos)
   * confirme que es el dueño de la cuenta. null si cancela o falla.
   */
  public async getAppleIdToken(): Promise<string | null> {
    if (!isIosApp()) return null;
    try {
      await this.initSocialLogin();
      const { SocialLogin } = await import('@capgo/capacitor-social-login');
      const res = await SocialLogin.login({ provider: 'apple', options: { scopes: ['email'] } });
      const idToken = (res.result as { idToken?: string | null })?.idToken ?? null;
      return idToken || null;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!/cancel|1001/i.test(msg)) this.reportNativeSocialError('apple', 'sdk', msg);
      return null;
    }
  }

  /** Reporta a Sentry los fallos del login social NATIVO. Normalmente estos
   *  errores se tragan como E.left (se muestran como un toast genérico) y NO
   *  llegan a telemetría, así que el error REAL del dispositivo (p. ej. el
   *  `DEVELOPER_ERROR` de Google en Android, o "Unacceptable audience" de
   *  signInWithIdToken) queda invisible. Esto lo captura con tags buscables
   *  para diagnosticar sin depender de logs USB. Best-effort, solo en nativo. */
  private reportNativeSocialError(
    provider: 'apple' | 'google',
    stage: 'signInWithIdToken' | 'sdk',
    detail: string
  ): void {
    if (!isNativeApp()) return;
    void import('@sentry/angular')
      .then((Sentry) => {
        Sentry.captureException(
          new Error(`native_social_login_failed [${provider}/${stage}]: ${detail}`),
          {
            tags: {
              area: 'native-social-login',
              provider,
              stage,
              nativePlatform: isIosApp() ? 'ios' : 'android',
            },
            level: 'error',
          }
        );
      })
      .catch(() => {
        /* best-effort: la telemetría nunca bloquea el login */
      });
  }

  public onAuthStateChange(callback: (event: string) => void): () => void {
    const {
      data: { subscription },
    } = this.client.auth.onAuthStateChange((event) => callback(event));
    return () => subscription.unsubscribe();
  }

  public async getSession(): Promise<boolean> {
    const {
      data: { session },
    } = await this.client.auth.getSession();
    return !!session;
  }

  public async getLoginRedirectUrl(): Promise<E.Either<Error, string>> {
    const { data: tenantRows, error } = await this.client.rpc('get_my_tenant');
    if (error) return E.left(new Error(error.message));
    if (!tenantRows?.length) return E.left(new Error('no_tenant'));
    const tenant = TenantMapper.toDomain(tenantRows[0]);
    // Onboarding a medias (tenants.onboarding_step != null): el login retoma
    // el wizard en el paso guardado en vez de ir al admin. Best-effort: si el
    // RPC falla, el login sigue normal a /admin.
    const path = (await this._hasPendingOnboarding()) ? '/onboarding' : '/admin';
    return E.right(
      await this._authRedirectUrl(tenant.slug, tenant.customDomain, path)
    );
  }

  /** true si el tenant del usuario tiene el wizard de onboarding a medias. */
  private async _hasPendingOnboarding(): Promise<boolean> {
    try {
      const { data, error } = await this.client.rpc('get_my_onboarding_step');
      return !error && typeof data === 'number';
    } catch {
      return false;
    }
  }

  /**
   * Slug del tenant del usuario logueado, sin construir la URL de redirect.
   * Lo usa el flujo NATIVO: tras el login no navegamos a un subdominio, sino
   * que cacheamos el slug (setNativeSlug) y ruteamos in-app a /admin.
   */
  public async getMyTenantSlug(): Promise<E.Either<Error, string>> {
    const { data: tenantRows, error } = await this.client.rpc('get_my_tenant');
    if (error) return E.left(new Error(error.message));
    if (!tenantRows?.length) return E.left(new Error('no_tenant'));
    const tenant = TenantMapper.toDomain(tenantRows[0]);
    return E.right(tenant.slug);
  }

  public buildTenantAdminUrl(slug: string, customDomain?: string | null): string {
    return this._buildRedirectUrl(slug, customDomain);
  }

  /** Redirect post-login: ANTES de navegar (la navegación mata requests en
   *  vuelo) espera que el idioma elegido en el login viaje al perfil
   *  (user_metadata) para que el admin —otro origen— lo sincronice al abrir. */
  private async _authRedirectUrl(
    slug: string,
    customDomain?: string | null,
    path = '/admin'
  ): Promise<string> {
    await this.language.flushToProfile();
    return this._buildRedirectUrl(slug, customDomain, path);
  }

  /** `path` decide el destino tras autenticar: el login cae en `/admin`; las
   *  altas nuevas (signup email/Google/OTP) van al wizard de `/onboarding`. */
  private _buildRedirectUrl(
    slug: string,
    customDomain?: string | null,
    path = '/admin'
  ): string {
    const key = this.authenticationTokenService.AUTH_CONFIG_KEY;
    const value = encodeURIComponent(this.authenticationTokenService.authConfigValue ?? '');
    if (isDevMode()) {
      return `http://localhost:4200${path}?${key}=${value}`;
    }
    const host = customDomain ?? `${slug}.catalogohoy.com`;
    return `https://${host}${path}?${key}=${value}`;
  }

  public async completeGoogleSignup(
    credentials: GoogleSignupCredentials
  ): Promise<E.Either<Error, string>> {
    // Pass country directly into the RPC so the tenant is created with
    // the correct country_code, avoiding the Discord-lead race condition.
    const selectedCountry = credentials.countryCode
      ? findCountryByCode(credentials.countryCode)
      : null;

    const { error } = await this.client.rpc('complete_google_signup', {
      p_name: credentials.name,
      p_store_name: credentials.storeName,
      p_country_code: selectedCountry?.code ?? null,
      p_country: selectedCountry?.label ?? null,
    });
    if (error) {
      const MSG: Record<string, string> = {
        user_not_found: 'Usuario no encontrado',
        tenant_already_exists: 'Ya tienes un catálogo registrado',
        slug_taken: 'El nombre de la tienda ya está en uso, elige otro',
        invalid_store_name: 'El nombre de la tienda no es válido',
      };
      const key = Object.keys(MSG).find((k) => error.message.includes(k));
      return E.left(new Error(key ? MSG[key] : error.message));
    }
    await this.setupTenantLocale(credentials.countryCode);

    // WhatsApp del vendedor: en el alta social no pasa por signUp(), así que lo
    // guardamos en el metadata igual que el signup por email (store_whatsapp).
    // Best-effort: si falla, el onboarding lo vuelve a pedir en el Paso 1.
    const whatsapp = (credentials.whatsapp ?? '').trim();
    if (whatsapp) {
      await this.client.auth
        .updateUser({ data: { store_whatsapp: whatsapp } })
        .catch(() => undefined);
    }

    // Tras crear el tenant vía complete_google_signup, podemos registrar el
    // referral. getLoginRedirectUrl ya hace get_my_tenant — lo replicamos
    // aquí porque necesitamos el id del tenant, no solo el slug.
    const { data: tenantRows } = await this.client.rpc('get_my_tenant');
    if (tenantRows?.length) {
      const tenant = TenantMapper.toDomain(tenantRows[0]);
      await this._tryRegisterReferral(Number(tenant.id), credentials.referralCode);
      // Nuevos signups (también Google) van al wizard de onboarding.
      return E.right(
        await this._authRedirectUrl(tenant.slug, tenant.customDomain, '/onboarding')
      );
    }

    return this.getLoginRedirectUrl();
  }

  public async checkEmailExists(email: string): Promise<boolean> {
    const { data } = await this.client.rpc('check_email_exists', {
      p_email: email,
    });
    return data === true;
  }

  public async checkUserHasStore(): Promise<boolean> {
    const { data } = await this.client.rpc('check_user_has_store');
    return data === true;
  }

  public async logout(): Promise<E.Either<Error, void>> {
    const { error } = await this.client.auth.signOut();
    if (error) {
      return E.left(new Error(error.message));
    }
    // Clear any per-tenant currency caches left in localStorage so the next
    // session (potentially different user/tenant) doesn't see stale data.
    try {
      Object.keys(localStorage)
        .filter((k) => k.startsWith('tenant_currency_'))
        .forEach((k) => localStorage.removeItem(k));
    } catch {
      /* storage not available — nothing to clean */
    }
    return E.right(undefined);
  }

  public async validateInviteToken(
    token: string
  ): Promise<E.Either<Error, { email: string; tenantName: string; isRegistered: boolean }>> {
    const { data, error } = await this.client.functions.invoke<{
      email: string;
      tenantName: string;
      isRegistered: boolean;
    }>('accept-team-invite', {
      body: { action: 'check', token },
    });

    if (error) return E.left(new Error(error.message));
    if (!data) return E.left(new Error('Respuesta inválida del servidor'));
    return E.right(data);
  }

  public async acceptInvite(token: string): Promise<E.Either<Error, void>> {
    const { error } = await this.client.functions.invoke('accept-team-invite', {
      body: { token },
    });

    if (error) return E.left(new Error(error.message));
    return E.right(undefined);
  }

  public async signupInvitee(credentials: {
    email: string;
    password: string;
    name: string;
    inviteToken: string;
  }): Promise<E.Either<Error, string | void>> {
    // `is_invitee` + `invite_token` let the `handle_new_user` DB trigger skip
    // auto-creating a tenant for this user (they will be linked to the
    // inviter's tenant via `accept-team-invite`). Without this flag, the
    // trigger seeds an orphan tenant named after the email prefix, which
    // shows up in the tenant switcher and confuses the invitee.
    const { data, error } = await this.client.auth.signUp({
      email: credentials.email,
      password: credentials.password,
      options: {
        // El token viaja en el link de verificación: si el correo se abre en
        // OTRO navegador, /confirm-email igual puede aceptar la invitación.
        emailRedirectTo: `${window.location.origin}/confirm-email?invite_token=${encodeURIComponent(credentials.inviteToken)}`,
        data: {
          name: credentials.name,
          display_name: credentials.name,
          is_invitee: true,
          invite_token: credentials.inviteToken,
        },
      },
    });

    if (error) return E.left(errorMapper(error as AuthApiError));
    // Confirmación de correo activa → signUp no devuelve sesión. Sin esto,
    // el flujo seguía como si hubiera login y el accept fallaba en silencio
    // (bug 7-oct: el invitado quedaba plantado sin poder crear la cuenta).
    if (!data.session) {
      return E.right(SIGNUP_CONFIRM_EMAIL);
    }
    return E.right(undefined);
  }
}
