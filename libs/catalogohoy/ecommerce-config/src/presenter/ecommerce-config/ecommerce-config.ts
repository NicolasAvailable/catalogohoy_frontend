import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { TranslocoPipe } from '@jsverse/transloco';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { DatePickerModule } from 'primeng/datepicker';
import { APP_LANGUAGES, isDevMode } from '@catalogohoy/core';
import { environment } from '@catalogohoy/env';
import { isCustomerToolsLocked, PlanStore } from '@catalogohoy/plan';
import { DomainShopComponent } from '@catalogohoy/profile';
import { TenantStore, getTenantSlugFromUrl, isCustomDomain } from '@catalogohoy/tenant';
import { TeamPermissionsStore } from '@catalogohoy/teams';
import {
  ButtonComponent,
  CardComponent,
  ColorPickerComponent,
  ConfirmDialogService,
  IconComponent,
  InputPhoneComponent,
  InputTextComponent,
  SelectComponent,
  SelectItemDirective,
  SelectSelectedItemDirective,
  TextareaComponent,
  ToggleComponent,
  UploaderComponent,
} from '@ui';
import { HtmlSanitizerService } from '@shared/infrastructure';
import { EditorModule } from 'primeng/editor';
import { translate } from '@jsverse/transloco';
import { toast as sonnerToast } from 'ngx-sonner';

// key-as-text: los mensajes son keys de transloco y ngx-sonner no traduce
// solo, así que este alias traduce antes de mostrar (mismo rol que ToastService).
const toast = {
  success: (msg: string) => sonnerToast.success(translate(msg)),
  error: (msg: string, params?: Record<string, unknown>) =>
    sonnerToast.error(translate(msg, params)),
  loading: (msg: string) => sonnerToast.loading(translate(msg)),
  dismiss: (id?: string | number) => sonnerToast.dismiss(id),
};
import { Observable } from 'rxjs';
import {
  DEFAULT_DESIGN_LOOK,
  DESIGN_FONTS,
  DESIGN_NAV,
  DESIGN_THEMES,
  DesignLook,
  isPremiumLookOption,
  stripNewPremiumOptions,
  DesignSectionId,
  DesignTheme,
  DESIGN_SUBS,
  DesignSubId,
  LEGACY_SECTION_TABS,
  LegacyTab,
  PREVIEW_TAB,
  TAB_TO_SECTION,
} from './design-editor.config';
import {
  DesignProductOption,
  DesignProductsService,
} from '../../infrastructure/design-products.service';
import {
  BusinessHoursWeek,
  CatalogTemplate,
  createDefaultShippingMethod,
  createDefaultShippingMethods,
  CustomerFieldsConfig,
  DAY_LABELS_ES,
  DEFAULT_BUSINESS_HOURS_WEEK,
  DEFAULT_CURRENCY_CONFIG,
  DEFAULT_CREDIT_MIN_PURCHASES,
  DEFAULT_CUSTOMER_FIELDS,
  DEFAULT_DELIVERY_BLOCKED_WEEKDAYS,
  DELIVERY_WEEKDAY_OPTIONS,
  DEFAULT_SOCIAL_LINKS,
  DEFAULT_WHATSAPP_ORDER_MESSAGE,
  EcommerceConfig,
  ExchangeRateType,
  NO_CURRENCY_SYMBOL,
  PreviewMessage,
  findCountryByCode,
  defaultTimezoneForCountry,
  timezonesForCountry,
  ShippingMethod,
  SHIPPING_METHOD_TYPE_OPTIONS,
  SocialLinks,
  SUPPORTED_COUNTRIES,
  SUPPORTED_CURRENCIES,
  TenantCurrencyConfig,
  THEME_COLORS,
  WHATSAPP_MESSAGE_MAX_LENGTH,
  WHATSAPP_MESSAGE_VARIABLES,
  WhatsappButton,
  PaymentFieldDef,
  PaymentMethodEntity,
  paymentMethodFields,
  customPaymentFields,
  withCustomPaymentFields,
  CustomPaymentField,
  detectPaymentMethodType,
  missingRequiredPaymentFields,
} from '../../domain';
import {
  EcommerceConfigService,
  EcommerceConfigStore,
  LocationApiService,
  TenantCurrencyStore,
} from '../../infrastructure';
import { PhoneMockupComponent, PHONE_MODELS } from '../components/phone-mockup/phone-mockup';
import { CustomerSignupTourComponent } from '../components/customer-signup-tour/customer-signup-tour';
import { TemplateSelectorComponent } from '../components/template-selector/template-selector';

export type TabId = 'general' | 'location' | 'shipping' | 'payments' | 'customers' | 'social' | 'notifications';
const VALID_TABS: TabId[] = ['general', 'location', 'shipping', 'payments', 'customers', 'social', 'notifications'];

/** Máximo de cambios de slug por ventana rodante de 30 días (lo aplica la
 *  RPC change_tenant_slug; acá solo se usa para la UI). */
const SLUG_CHANGES_PER_MONTH = 2;


/** Códigos de error de la RPC change_tenant_slug → mensaje para el usuario. */
const SLUG_ERROR_MESSAGES: Record<string, string> = {
  limit_reached: 'Ya usaste los 2 cambios de dirección de este mes. Vas a poder cambiarla de nuevo más adelante.',
  slug_taken: 'Esa dirección ya está en uso por otro catálogo.',
  invalid_slug: 'La dirección solo puede tener minúsculas, números y guiones (3 a 40 caracteres).',
  reserved_slug: 'Esa dirección está reservada por la plataforma.',
  same_slug: 'Esa ya es la dirección actual de tu catálogo.',
  not_authorized: 'Solo el dueño del catálogo puede cambiar la dirección.',
};

/** La pantalla de éxito de un dominio deja esta marca (la recarga puede perder
 *  los query params): al abrir Editar catálogo se muestra la tarjeta del dominio. */
const OPEN_DOMAIN_CARD_KEY = 'ch_open_domain_card';
function takeOpenDomainCardFlag(): boolean {
  try {
    const v = sessionStorage.getItem(OPEN_DOMAIN_CARD_KEY) === '1';
    if (v) sessionStorage.removeItem(OPEN_DOMAIN_CARD_KEY);
    return v;
  } catch {
    return false;
  }
}

@Component({
  selector: 'lib-ecommerce-config',
  imports: [
    DomainShopComponent,
    NgTemplateOutlet,
    FormsModule,
    RouterLink,
    ButtonComponent,
    InputTextComponent,
    InputPhoneComponent,
    ToggleComponent,
    IconComponent,
    CardComponent,
    UploaderComponent,
    EditorModule,
    ColorPickerComponent,
    SelectComponent,
    SelectItemDirective,
    SelectSelectedItemDirective,
    TextareaComponent,
    PhoneMockupComponent,
    CustomerSignupTourComponent,
    TemplateSelectorComponent,
    DatePickerModule,
    TranslocoPipe,
  ],
  templateUrl: './ecommerce-config.html',
  styleUrl: './ecommerce-config.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EcommerceConfigComponent implements OnInit {
  public readonly tenantStore = inject(TenantStore);
  public readonly configStore = inject(EcommerceConfigStore);
  private readonly tenantCurrency = inject(TenantCurrencyStore);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly htmlSanitizer = inject(HtmlSanitizerService);
  private readonly confirmDialogService = inject(ConfirmDialogService);
  private readonly permissions = inject(TeamPermissionsStore);
  protected readonly canEditCatalog = computed(() => this.permissions.isOwner() || this.permissions.can()('catalogo', 'edit'));
  private readonly planStore = inject(PlanStore);
  public readonly isWhatsappLocked = computed(() => this.planStore.currentPlan()?.isFree ?? false);
  /** El Píxel de Meta + Conversions API son función de planes pagos: el plan
   *  gratis ve el campo bloqueado con CTA a mejorar plan. */
  public readonly isPixelLocked = computed(() => this.planStore.currentPlan()?.isFree ?? false);

  /** Dominio personalizado del tenant actual (null si usa slug.catalogohoy.com).
   *  Con dominio propio vinculado, el cambio de dirección se deshabilita: la
   *  URL que difunde el cliente es su dominio y el mapeo se gestiona con soporte. */
  public readonly tenantCustomDomain = computed(() => {
    const id = this.tenantStore.tenantId();
    if (id === null) return null;
    const current = this.tenantStore.tenants().find((t) => t.id === id);
    return current?.customDomain ?? null;
  });

  public readonly themeColors = THEME_COLORS;
  public readonly supportedCountries = SUPPORTED_COUNTRIES;
  public readonly supportedCurrencies = SUPPORTED_CURRENCIES;
  private readonly locationApi = inject(LocationApiService);
  private readonly configService = inject(EcommerceConfigService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  /** Llega desde la compra de un dominio (?section=domain-card): carga ya la tarjeta. */
  public readonly openDomainCard =
    this.route.snapshot.queryParamMap.get('section') === 'domain-card' || takeOpenDomainCardFlag();

  // ── Tabs ──────────────────────────────────────────────────────────────
  public readonly tabs: { id: TabId; label: string; icon: string; badge?: string }[] = [
    { id: 'general', label: 'General', icon: 'store' },
    { id: 'location', label: 'Ubicación y Horario', icon: 'map-pin' },
    { id: 'payments', label: 'Pagos', icon: 'credit-card' },
    { id: 'shipping', label: 'Envío', icon: 'truck', badge: 'Nuevo' },
    { id: 'customers', label: 'Registro de clientes', icon: 'user-round', badge: 'Nuevo' },
    { id: 'social', label: 'Redes Sociales', icon: 'share2' },
    { id: 'notifications', label: 'Notificaciones', icon: 'mail' },
  ];
  public readonly activeTab = signal<TabId>('general');

  // ── Editor de diseño (CAT-103): /admin/catalog/edit ─────────────────
  /** true cuando el componente se monta en la ruta `design` (pantalla
   *  completa, menú lateral de secciones + vista previa móvil/escritorio). */
  public readonly designMode = signal(false);
  public readonly designSection = signal<DesignSectionId>('general');
  /** Teléfono: se ve el menú o la sección (pantallas en vez de columnas). */
  /** Teléfono/tablet: vista previa a pantalla completa. */
  public readonly previewOpen = signal(false);
  openPreview(): void {
    if (typeof window !== 'undefined' && window.innerWidth < 768) this.previewDevice.set('mobile');
    this.previewOpen.set(true);
  }
  /** Sub-pantalla abierta dentro de "Diseño" (null = lista de filas). */
  public readonly designSub = signal<DesignSubId | null>(null);
  public readonly designSubs = DESIGN_SUBS;
  public readonly previewDevice = signal<'mobile' | 'desktop'>('mobile');
  /** Modelo de teléfono de la vista previa (se recuerda en este navegador). */
  public readonly phoneModels = PHONE_MODELS;
  public readonly phoneModel = signal<string>(
    (() => { try { return localStorage.getItem('ch-preview-phone') || 'iphone17pro'; } catch { return 'iphone17pro'; } })()
  );
  setPhoneModel(id: string): void {
    this.phoneModel.set(id);
    try { localStorage.setItem('ch-preview-phone', id); } catch { /* sin storage */ }
  }
  public readonly designNav = DESIGN_NAV;
  /** Lo que se ve en el panel: la sub-pantalla de Diseño o la sección. */
  public readonly designView = computed<string>(() => this.designSub() ?? this.designSection());
  public readonly designSectionMeta = computed(() => {
    const sub = this.designSub();
    if (sub) return DESIGN_SUBS.find((i) => i.id === sub)!;
    return DESIGN_NAV.flatMap((g) => g.items).find((i) => i.id === this.designSection())!;
  });
  /** Valor actual que se muestra a la derecha de cada fila de Diseño. */
  designSubSummary(id: DesignSubId): string {
    const l = this.draftLook();
    switch (id) {
      case 'tema': return DESIGN_THEMES.find((t) => t.id === l.theme)?.name ?? 'Personalizado';
      case 'fondo': return ({ fill: 'Relleno', gradient: 'Degradado', blur: 'Desenfoque', pattern: 'Patrón', image: 'Imagen', video: 'Video' } as const)[l.bgType];
      case 'botones': return ({ solid: 'Relleno', outline: 'Borde', soft: 'Suave' } as const)[l.buttonStyle];
      case 'texto': return l.font;
      case 'colores': return this.draftThemeColor();
      case 'pie': return l.footerBrand ? 'Con marca' : 'Sin marca';
    }
  }
  /** Contenido de los tabs viejos visible en la sección actual. */
  isTabVisible(tab: LegacyTab): boolean {
    if (!this.designMode()) return this.activeTab() === tab;
    return (LEGACY_SECTION_TABS[this.designSection()] ?? []).includes(tab);
  }
  public readonly designThemes = DESIGN_THEMES;
  public readonly designFonts = DESIGN_FONTS;
  /** Opciones nuevas (fondo, botones, texto, productos, categorías, pie).
   *  Por ahora viven solo en el editor: falta persistirlas en `design` (jsonb)
   *  y que el storefront las renderice. */
  public readonly draftLook = signal<DesignLook>({ ...DEFAULT_DESIGN_LOOK });
  /** Último `design.look` guardado (dirty-check). */
  private readonly lastSyncedLook = signal<DesignLook>({ ...DEFAULT_DESIGN_LOOK });
  public readonly lookChanged = computed(
    () => JSON.stringify(this.draftLook()) !== JSON.stringify(this.lastSyncedLook())
  );
  // ── Opciones premium (planes pagos) ──────────────────────────────────
  /** Plan gratis: solo el diseño base. Las opciones premium llevan una
   *  corona; se pueden SELECCIONAR y probar en la vista previa, pero al
   *  guardar se pide mejorar el plan (mismo patrón que el límite de productos). */
  public readonly isFreePlan = computed(() => this.planStore.currentPlan()?.isFree ?? false);
  public readonly currentPlanName = computed(() => this.planStore.currentPlan()?.name ?? '');
  /** Aviso "función premium" al guardar. */
  public readonly premiumPromptOpen = signal(false);

  /** ¿Esta opción es de plan pago? (independiente del plan actual). */
  public isPremiumOption(key: string, value?: unknown): boolean {
    return isPremiumLookOption(key, value);
  }
  /** Muestra la corona: plan gratis + opción premium. */
  public isLocked(key: string, value?: unknown): boolean {
    return this.isFreePlan() && this.isPremiumOption(key, value);
  }
  /** Opciones premium que el diseño quiere guardar (para el aviso). */
  public readonly premiumRemoved = signal<string[]>([]);
  public readonly premiumSaving = signal(false);
  /** Aviso premium → "Guardar sin premium" / "Ver planes": guarda todo menos
   *  lo premium y, con `goToPlans`, lleva a la página de planes. */
  public async saveWithoutPremium(goToPlans = false): Promise<void> {
    this.premiumSaving.set(true);
    try {
      await this.saveAllChanges(true);
    } finally {
      this.premiumSaving.set(false);
      this.premiumPromptOpen.set(false);
    }
    if (goToPlans) void this.router.navigate(['/admin/plans']);
  }
  public goToPlansFromPrompt(): Promise<void> {
    return this.saveWithoutPremium(true);
  }

  setLook<K extends keyof DesignLook>(key: K, value: DesignLook[K]): void {
    this.draftLook.update((l) => ({ ...l, [key]: value }));
  }
  /** Texto propio del botón (máx. 20 caracteres). Vacío = vuelve al default. */
  setCustomButtonText(raw: string): void {
    const text = raw.trim().slice(0, 20);
    this.setLook('buttonText', text || DEFAULT_DESIGN_LOOK.buttonText);
  }
  public readonly buttonTextPresets = ['Agregar', 'Comprar', 'Lo quiero', 'Pedir'];
  public readonly customButtonText = computed(() => {
    const t = this.draftLook().buttonText;
    return this.buttonTextPresets.includes(t) ? '' : t;
  });
  public readonly bgUploading = signal(false);
  /** Sube imagen/video de fondo y lo deja en el look. Si el texto del tema es
   *  oscuro, pasa la paleta a texto claro + tarjetas de vidrio (se lee sobre
   *  una foto oscurecida). */
  async onBgFile(event: Event, kind: 'image' | 'video'): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.bgUploading.set(true);
    const res = await this.designProductsService.uploadBackground(file, kind);
    this.bgUploading.set(false);
    res
      .mapLeft((e) => toast.error(e.message))
      .mapRight((url) => {
        this.draftLook.update((l) => {
          const darkText = this.onColor(l.textColor || '#111111') === '#ffffff';
          const readable = darkText
            ? { textColor: '#ffffff', mutedColor: '#e5e7eb', surfaceColor: '#ffffff26', borderColor: '#ffffff4d', glassCards: true }
            : {};
          return { ...l, ...readable, bgType: kind, ...(kind === 'image' ? { bgImage: url } : { bgVideo: url }) };
        });
      });
  }
  toggleLook(key: keyof DesignLook): void {
    this.draftLook.update((l) => ({ ...l, [key]: !l[key] }));
  }
  /** Texto legible (blanco/negro) sobre un color, para las miniaturas de tema. */
  onColor(hex: string): string {
    const n = parseInt(hex.replace('#', '').slice(0, 6), 16);
    if (Number.isNaN(n)) return '#ffffff';
    const lum = 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
    return lum < 150 ? '#ffffff' : '#111111';
  }
  applyDesignTheme(theme: DesignTheme): void {
    this.selectThemeColor(theme.color);
    this.draftLook.update((l) => ({ ...l, ...theme.look, theme: theme.id }));
  }
  private readonly designProductsService = inject(DesignProductsService);
  public readonly designProducts = signal<DesignProductOption[]>([]);
  public readonly featuredCount = computed(() => this.draftLook().featuredIds.length);
  /** Buscador de destacados: muestra los elegidos + resultados (máx 6). */
  /** Precio de ejemplo en las mini tarjetas: usa la moneda del catálogo y,
   *  si muestra doble moneda (ej. Venezuela: $ + Bs), la segunda línea. */
  public readonly mockPrice = computed(() => {
    const dc = this.draftCurrency();
    const main = `${dc.currencySymbol || '$'}25`;
    if (!dc.showDualCurrency) return { main, sub: null as string | null };
    const other = dc.productCurrency === dc.displayCurrency ? 'VES' : dc.productCurrency;
    const sub = other === 'VES' ? 'Bs 1.000' : `${other} 25`;
    return { main, sub };
  });
  public readonly featQuery = signal('');
  public readonly featuredSelected = computed(() => {
    const ids = this.draftLook().featuredIds;
    const byId = new Map(this.designProducts().map((p) => [p.id, p]));
    return ids.map((id) => byId.get(id)).filter((p): p is DesignProductOption => !!p);
  });
  public readonly featuredResults = computed(() => {
    const ids = new Set(this.draftLook().featuredIds);
    const q = this.featQuery().trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const pool = this.designProducts().filter((p) => !ids.has(p.id));
    const hits = q
      ? pool.filter((p) => p.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(q))
      : pool;
    return hits.slice(0, q ? 8 : 4);
  });
  toggleFeatured(id: string): void {
    this.draftLook.update((l) => ({
      ...l,
      featuredIds: l.featuredIds.includes(id)
        ? l.featuredIds.filter((x) => x !== id)
        : [...l.featuredIds, id],
    }));
  }
  private async loadDesignProducts(): Promise<void> {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) return;
    (await this.designProductsService.getLook(Number(tenantId))).mapRight((saved) => {
      const look = { ...DEFAULT_DESIGN_LOOK, ...(saved ?? {}) } as DesignLook;
      // Solo se ofrecen 2 columnas o lista (3/4 se probaron y se descartaron).
      if (look.productLayout !== 'list') look.productLayout = 'grid2';
      this.draftLook.set(look);
      this.lastSyncedLook.set({ ...look });
    });
    (await this.designProductsService.listVisible(Number(tenantId))).mapRight((list) =>
      this.designProducts.set(list)
    );
  }
  /** URL pública del catálogo (para "Ver catálogo" y la barra del preview de
   *  escritorio). Dominio propio si lo tiene; si no, slug.catalogohoy.com. */
  public readonly catalogPublicUrl = computed<string>(() => {
    const custom = this.tenantCustomDomain();
    if (custom) return `https://${custom}`;
    const slug = this.previewSlug();
    return slug ? `https://${slug}.catalogohoy.com` : '';
  });
  public readonly isLegacySection = computed(
    () => !this.designSub() && !!LEGACY_SECTION_TABS[this.designSection()]
  );
  /** Cambia de sección; las de tienda sincronizan `activeTab` (el preview pasa
   *  al checkout en Pagos/Envío) y el resto vuelve al catálogo. */
  selectDesignSection(id: DesignSectionId): void {
    this.designSection.set(id);
    this.designSub.set(null);
    this.setActiveTab(PREVIEW_TAB[id] ?? 'general', id);
  }
  // Pestañas del teléfono: flechas ‹ › cuando hay más pestañas a ese lado.
  private readonly tabsEl = viewChild<ElementRef<HTMLElement>>('tabsEl');
  public readonly tabsCanLeft = signal(false);
  public readonly tabsCanRight = signal(false);
  updateTabsArrows(): void {
    const el = this.tabsEl()?.nativeElement;
    if (!el) return;
    this.tabsCanLeft.set(el.scrollLeft > 4);
    this.tabsCanRight.set(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }
  scrollDesignTabs(dir: 1 | -1): void {
    const el = this.tabsEl()?.nativeElement;
    el?.scrollBy({ left: dir * el.clientWidth * 0.7, behavior: 'smooth' });
  }
  /** Centra la pestaña activa en la barra (al entrar, al recargar y al cambiar). */
  private centerActiveTab(smooth: boolean): void {
    const el = this.tabsEl()?.nativeElement;
    const tab = el?.querySelector<HTMLElement>('.de-tab.is-active');
    if (!el || !tab || !el.clientWidth) return;
    el.scrollTo({ left: tab.offsetLeft - (el.clientWidth - tab.offsetWidth) / 2, behavior: smooth ? 'smooth' : 'auto' });
    this.updateTabsArrows();
  }
  private tabsCentered = false;
  private readonly activeTabWatcher = effect(() => {
    this.designSection();
    if (!this.tabsEl()) return;
    // Tras pintar la clase is-active. La primera vez va sin animación.
    setTimeout(() => {
      this.centerActiveTab(this.tabsCentered);
      this.tabsCentered = true;
    }, 0);
  });
  private readonly tabsArrowsWatcher = effect((onCleanup) => {
    const el = this.tabsEl()?.nativeElement;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => { this.centerActiveTab(false); this.updateTabsArrows(); });
    ro.observe(el);
    onCleanup(() => ro.disconnect());
  });
  /** Teléfono: pide al layout abrir el menú principal de la app. */
  openAppMenu(): void {
    window.dispatchEvent(new CustomEvent('ch-toggle-sidebar'));
  }
  exitDesignMode(): void {
    this.router.navigate(['/admin']);
  }

  setActiveTab(tab: TabId, seccion?: DesignSectionId): void {
    this.activeTab.set(tab);
    this.router.navigate([], {
      relativeTo: this.route,
      // `seccion` = sección del editor de diseño; así recargar no vuelve a General.
      queryParams: seccion ? { tab, seccion } : { tab },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    // Reset scroll to the top of the form column whenever the tab changes
    queueMicrotask(() => {
      this.mainColumn()?.nativeElement?.scrollTo?.({ top: 0, behavior: 'auto' });
    });
  }

  /** Scrollea (con reintentos cortos) hasta la card cuyo id llega por
   *  ?section=… — el contenido del tab se pinta después del init, así que el
   *  elemento puede no existir todavía en los primeros intentos. Al llegar,
   *  se limpia el param para que un cambio de tab no lo arrastre. */
  private scrollToSection(id: string, attempt = 0): void {
    setTimeout(() => {
      const el = document.getElementById(id);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        this.router.navigate([], {
          relativeTo: this.route,
          queryParams: { section: null },
          queryParamsHandling: 'merge',
          replaceUrl: true,
        });
      } else if (attempt < 25) {
        this.scrollToSection(id, attempt + 1);
      }
    }, attempt === 0 ? 150 : 200);
  }

  /** Recalcula si la barra de tabs puede scrollear a izquierda/derecha (para
   *  mostrar u ocultar las flechas). Se llama al montar, al scrollear y al
   *  cambiar el ancho. */
  updateTabScroll(): void {
    const el = this.tabsNav()?.nativeElement;
    if (!el) return;
    this.canScrollTabsLeft.set(el.scrollLeft > 2);
    this.canScrollTabsRight.set(
      Math.ceil(el.scrollLeft + el.clientWidth) < el.scrollWidth - 2
    );
  }

  /** Desplaza la barra de tabs (−1 izquierda, +1 derecha). */
  scrollTabs(direction: number): void {
    const el = this.tabsNav()?.nativeElement;
    if (!el) return;
    el.scrollBy({
      left: direction * Math.max(140, el.clientWidth * 0.6),
      behavior: 'smooth',
    });
  }

  /** Re-push the latest preview state after the iframe (re)loads — switching to
   *  the Envío tab swaps the frame to the public checkout, which boots fresh and
   *  must immediately reflect the current draft (shipping methods, fields…). */
  onPreviewIframeLoaded(): void {
    const msg = this.lastPreviewMessage;
    if (!msg) return;
    // The fresh frame wires its message listener on init; a tick avoids racing it.
    // Reintentos cortos: un frame recién montado (p.ej. al pasar a Escritorio)
    // puede tardar más en registrar su listener que los 250 ms originales.
    for (const delay of [250, 1000, 2500]) {
      setTimeout(() => {
        const latest = this.lastPreviewMessage ?? msg;
        this.phoneMockup()?.sendPreviewMessage(latest);
        this.phoneMockupOverlay()?.sendPreviewMessage(latest);
      }, delay);
    }
  }

  // Location cascade signals
  public readonly availableStates = signal<string[]>([]);
  public readonly availableCities = signal<string[]>([]);
  public readonly isLoadingStates = signal(false);
  public readonly isLoadingCities = signal(false);

  // New payment method form
  public readonly newMethodName = signal('');
  public readonly newMethodIcon = signal('wallet');
  /** Datos (titular, cuenta, instrucciones…) cargados al crear un método nuevo,
   *  para no tener que entrar a "Datos" después. Se resetean tras agregar. */
  public readonly newMethodDetails = signal<Record<string, string>>({});
  public readonly isAddingMethod = signal(false);

  public readonly iconOptions: { label: string; value: string }[] = [
    { label: 'Billetera', value: 'wallet' },
    { label: 'Billetes', value: 'banknote' },
    { label: 'Tarjeta', value: 'credit-card' },
    { label: 'Teléfono', value: 'smartphone' },
    { label: 'Banco', value: 'building' },
    { label: 'Dólar', value: 'dollar-sign' },
    { label: 'Rayo', value: 'zap' },
    { label: 'Monedas', value: 'coins' },
    { label: 'Candado', value: 'lock' },
    { label: 'Globo', value: 'globe' },
  ];

  // WhatsApp message template
  // El chip {totalBs} solo aplica a catálogos de Venezuela (fuera de VE renderiza
  // vacío), así que se oculta para el resto.
  public readonly whatsappMessageVariables = computed(() =>
    this.isVenezuela()
      ? WHATSAPP_MESSAGE_VARIABLES
      : WHATSAPP_MESSAGE_VARIABLES.filter((v) => v.key !== '{totalBs}')
  );
  public readonly defaultWhatsappMessage = DEFAULT_WHATSAPP_ORDER_MESSAGE;
  public readonly whatsappMaxLength = WHATSAPP_MESSAGE_MAX_LENGTH;
  public readonly whatsappMessageTextarea = viewChild<ElementRef>('whatsappMessageTextarea');

  // Draft signals
  public readonly draftName = signal('');
  public readonly draftDescription = signal('');
  public readonly draftWhatsappButtons = signal<WhatsappButton[]>([]);
  public readonly draftThemeColor = signal('#10b981');
  /** Texto legible sobre el color principal (muestras de botón relleno). */
  public readonly draftThemeOnColor = computed(() => {
    const m = /^#([0-9a-f]{6})/i.exec(this.draftThemeColor() ?? '');
    if (!m) return '#ffffff';
    const n = parseInt(m[1], 16);
    const l = 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
    return l > 170 ? '#111827' : '#ffffff';
  });
  public readonly draftCountryCode = signal<string | null>(null);
  public readonly draftState = signal<string | null>(null);
  public readonly draftCity = signal<string | null>(null);
  /** Zona horaria IANA del negocio — define el cálculo abierto/cerrado. */
  public readonly draftTimezone = signal<string | null>(null);
  /** Opciones del selector: solo las zonas del país del negocio. Si la zona
   *  guardada no estuviera en la lista del país (caso raro), se incluye igual
   *  para que el valor seleccionado siempre se renderice. */
  public readonly timezoneOptions = computed(() => {
    const opts = timezonesForCountry(this.draftCountryCode());
    const current = this.draftTimezone();
    if (current && !opts.some((o) => o.value === current)) {
      return [{ value: current, label: current.split('/').pop()?.replace(/_/g, ' ') ?? current, country: '' }, ...opts];
    }
    return opts;
  });
  public readonly draftShowDesignSection = signal(true);
  public readonly draftShowLocationSection = signal(true);
  public readonly draftShowPaymentMethodsSection = signal(true);
  public readonly draftShowCategoriesSection = signal(true);
  public readonly draftSocialLinks = signal<SocialLinks>({ ...DEFAULT_SOCIAL_LINKS });
  public readonly draftTemplate = signal<CatalogTemplate>('banner-centered');
  public readonly draftDefaultLanguage = signal<string>('es');
  /** Meta (Facebook) Pixel ID del comerciante (marketing). Solo planes pagos. */
  public readonly draftMetaPixelId = signal<string | null>(null);
  /** Token NUEVO de la Conversions API a setear ('' = no cambiar; el token real
   *  nunca vuelve al navegador). test_event_code opcional para probar sin data
   *  real. Snapshot de lo guardado para el dirty-check. */
  public readonly draftMetaCapiToken = signal<string>('');
  public readonly draftMetaCapiTestCode = signal<string | null>(null);
  private readonly lastSyncedMetaCapi = signal<{
    configured: boolean;
    testEventCode: string | null;
    enabled: boolean;
  }>({ configured: false, testEventCode: null, enabled: true });
  /** ¿Hay cambios sin guardar en la CAPI? Un token nuevo siempre cuenta; el
   *  test code solo cuando ya hay credencial (para no intentar crear la fila sin
   *  token, que la columna es NOT NULL). */
  public readonly metaCapiChanged = computed(() => {
    const snap = this.lastSyncedMetaCapi();
    const tokenDirty = !!this.draftMetaCapiToken().trim();
    const testDirty =
      snap.configured &&
      (this.draftMetaCapiTestCode()?.trim() || null) !== (snap.testEventCode ?? null);
    return tokenDirty || testDirty;
  });
  /** ¿Ya hay un token de CAPI guardado? (para el badge "Conectada" del form). */
  public readonly metaCapiConfigured = computed(
    () => this.lastSyncedMetaCapi().configured
  );
  public readonly appLanguages = [...APP_LANGUAGES];
  public readonly draftCurrencySymbol = signal('$');
  /** "Mostrar precios sin símbolo de moneda" — persiste el centinela
   *  NO_CURRENCY_SYMBOL en `currency_symbol`. Ver onToggleHideCurrencySymbol. */
  public readonly draftHideCurrencySymbol = signal(false);
  public readonly draftShowReferencePrice = signal(true);
  public readonly draftShowLocalCurrencyPrice = signal(true);
  public readonly draftWhatsappOrderMessage = signal<string | null>(null);
  public readonly draftNotifyNewOrders = signal<boolean>(true);
  public readonly draftNotifyWeeklyReport = signal<boolean>(true);

  // --- Shipping (Envío) tab drafts ---
  public readonly draftShippingMethods = signal<ShippingMethod[]>([]);
  public readonly draftShowShippingSection = signal<boolean>(false);
  public readonly draftCustomerFields = signal<CustomerFieldsConfig>({
    name: { ...DEFAULT_CUSTOMER_FIELDS.name },
    phone: { ...DEFAULT_CUSTOMER_FIELDS.phone },
    email: { ...DEFAULT_CUSTOMER_FIELDS.email },
  });
  public readonly shippingTypeOptions = SHIPPING_METHOD_TYPE_OPTIONS;

  // --- Delivery date (Envío tab) drafts ---
  /** Whether the checkout shows a delivery-date picker to the customer. */
  public readonly draftDeliveryDateEnabled = signal<boolean>(false);
  /** Weekdays with no delivery (JS: 0 = Sunday … 6 = Saturday). */
  public readonly draftDeliveryBlockedWeekdays = signal<number[]>([]);
  public readonly deliveryWeekdayOptions = DELIVERY_WEEKDAY_OPTIONS;

  // --- Contado y crédito (Pagos tab) drafts ---
  /** Apply per-method adjustments (__adjust*) in the public checkout. */
  public readonly draftApplyAdjustmentsInCheckout = signal<boolean>(false);
  /** Offer "Pago a crédito" in the public checkout. */
  public readonly draftCreditEnabled = signal<boolean>(false);
  /** Previous purchases required before credit unlocks (0 = no minimum). */
  public readonly draftCreditMinPurchases = signal<number>(
    DEFAULT_CREDIT_MIN_PURCHASES
  );
  /** Custom note under the credit option (null/'' = checkout default text). */
  public readonly draftCreditNote = signal<string | null>(null);
  /** Show units left ("Quedan N") in the public catalog (General tab). */
  public readonly draftShowStock = signal<boolean>(false);
  /** Hide products with no stock from the public catalog (General tab). */
  public readonly draftHideSoldOut = signal<boolean>(false);
  /** Registro de clientes en el catálogo público (sección "Registro de clientes"). */
  public readonly draftCustomerAccounts = signal<boolean>(false);
  /** El registro de clientes es de Pro y Avanzado. */
  public readonly customerAccountsLocked = computed(() =>
    isCustomerToolsLocked(this.planStore.currentPlan()?.id)
  );
  /** Lo que de verdad ve el catálogo: si bajó de plan, el ajuste queda guardado pero apagado. */
  public readonly customerAccountsOn = computed(
    () => this.draftCustomerAccounts() && !this.customerAccountsLocked()
  );
  /** Pedir código del correo al registrarse (por defecto sí). */
  public readonly draftCustomerEmailVerification = signal<boolean>(true);
  /** Registro de clientes: cédula / dirección obligatorias al crear la cuenta. */
  public readonly draftSignupRequireDocument = signal<boolean>(false);
  public readonly draftSignupRequireAddress = signal<boolean>(false);
  private readonly signupTour = viewChild<CustomerSignupTourComponent>('signupTour');
  /** La primera vez que se abre la sección con el registro apagado sale el paso a paso. */
  private signupTourAutoShown = false;
  private readonly signupTourWatcher = effect(() => {
    if (this.signupTourAutoShown || !this.configStore.config()) return;
    if (!this.isTabVisible('customers') || this.draftCustomerAccounts()) return;
    // Sin plan cargado no se sabe si puede activarlo; bloqueado, no se ofrece solo.
    if (!this.planStore.currentPlan() || this.customerAccountsLocked()) return;
    const tour = this.signupTour();
    if (!tour || CustomerSignupTourComponent.wasSeen()) return;
    this.signupTourAutoShown = true;
    untracked(() => tour.show());
  });

  /** "Activar registro" del paso a paso: prende el switch; se publica con Guardar. */
  activateCustomerAccounts(tour: CustomerSignupTourComponent): void {
    if (this.customerAccountsLocked()) {
      tour.hide();
      void this.router.navigate(['/admin/plans']);
      return;
    }
    this.draftCustomerAccounts.set(true);
    tour.hide();
    toast.success('Registro activado. Guarda los cambios para publicarlo en tu catálogo.');
  }
  /** List the public catalog A→Z instead of the manual order (General tab). */
  public readonly draftSortAlphabetically = signal<boolean>(false);

  // --- Impuesto/IVA (Pagos tab) drafts — CAT-84 ---
  /** % de impuesto incluido en los precios (null/0 = sin desglose). */
  public readonly draftTaxRate = signal<number | null>(null);
  /** Etiqueta del impuesto (IVA, ITBIS, IGV…). */
  public readonly draftTaxLabel = signal<string | null>(null);

  /** Métodos activos que tienen un ajuste configurado — chips informativos de
   *  la card "Contado y crédito" (el descuento se configura por método, en
   *  "Datos"; acá solo se decide si aplica también en el checkout). */
  public readonly methodsWithAdjustment = computed(() =>
    this.configStore
      .paymentMethodsList()
      .filter((m) => m.isActive)
      .map((m) => ({ name: m.name, badge: this.adjustBadge(m) }))
      .filter((m): m is { name: string; badge: { label: string; kind: 'good' | 'warn' } } => !!m.badge)
  );

  /** Sanea el input de compras mínimas: solo dígitos, piso 0. */
  setCreditMinPurchases(value: string): void {
    const n = parseInt(String(value).replace(/[^\d]/g, ''), 10);
    this.draftCreditMinPurchases.set(Number.isFinite(n) ? n : 0);
  }

  /** CAT-84: parsea el % de impuesto (acepta coma decimal). Vacío/0 → null. */
  setTaxRate(value: string): void {
    const n = parseFloat(String(value).replace(',', '.').replace(/[^\d.]/g, ''));
    this.draftTaxRate.set(Number.isFinite(n) && n > 0 ? Math.min(n, 100) : null);
  }

  /** Impuestos sugeridos según el país del catálogo (tasa estándar + reducida
   *  donde existe). Un click llena % y nombre; ambos siguen editables. El
   *  desglose queda APAGADO hasta que el comercio elige — nunca se activa solo. */
  public readonly taxPresets = computed(() => {
    const cc = (this.draftCountryCode() || this.configStore.config()?.countryCode || '')
      .toUpperCase();
    const map: Record<string, { name: string; rate: number }[]> = {
      VE: [{ name: 'IVA', rate: 16 }, { name: 'IVA', rate: 8 }],
      CO: [{ name: 'IVA', rate: 19 }, { name: 'IVA', rate: 5 }],
      AR: [{ name: 'IVA', rate: 21 }, { name: 'IVA', rate: 10.5 }],
      MX: [{ name: 'IVA', rate: 16 }, { name: 'IVA', rate: 8 }],
      CL: [{ name: 'IVA', rate: 19 }],
      PE: [{ name: 'IGV', rate: 18 }],
      EC: [{ name: 'IVA', rate: 15 }],
      BO: [{ name: 'IVA', rate: 13 }],
      PY: [{ name: 'IVA', rate: 10 }, { name: 'IVA', rate: 5 }],
      UY: [{ name: 'IVA', rate: 22 }, { name: 'IVA', rate: 10 }],
      GT: [{ name: 'IVA', rate: 12 }],
      DO: [{ name: 'ITBIS', rate: 18 }],
      CR: [{ name: 'IVA', rate: 13 }],
      PA: [{ name: 'ITBMS', rate: 7 }],
      HN: [{ name: 'ISV', rate: 15 }],
      SV: [{ name: 'IVA', rate: 13 }],
      NI: [{ name: 'IVA', rate: 15 }],
    };
    return map[cc] ?? [{ name: 'IVA', rate: 16 }];
  });

  /** ¿Este preset es el que está elegido ahora mismo? (para pintar el chip). */
  isTaxPresetActive(p: { name: string; rate: number }): boolean {
    return (
      this.draftTaxRate() === p.rate &&
      (this.draftTaxLabel()?.trim() || 'IVA') === p.name
    );
  }

  applyTaxPreset(p: { name: string; rate: number }): void {
    this.draftTaxRate.set(p.rate);
    this.draftTaxLabel.set(p.name);
  }

  /** Alterna un día entre "despacha" y "no despacha". Se almacena como lista de
   *  días BLOQUEADos (para no tocar el checkout ni migrar), pero la UI se expresa
   *  en positivo ("días en los que SÍ despachas"): togglear un día = agregarlo o
   *  quitarlo de la lista de bloqueados. */
  toggleDeliveryBlockedWeekday(day: number): void {
    const current = this.draftDeliveryBlockedWeekdays();
    this.draftDeliveryBlockedWeekdays.set(
      current.includes(day)
        ? current.filter((d) => d !== day)
        : [...current, day].sort((a, b) => a - b)
    );
  }

  /** True cuando el catálogo SÍ despacha ese día (no está en la lista de
   *  bloqueados). Es lo que la UI resalta. */
  isDeliveryWeekdayActive(day: number): boolean {
    return !this.draftDeliveryBlockedWeekdays().includes(day);
  }

  // WhatsApp notifications (tabla whatsapp_notification_settings). Se cargan
  // y guardan aparte del config del catálogo (otra tabla). El número
  // destinatario de `order_received` sale de los whatsappButtons del catálogo.
  // "Nueva orden recibida" arranca ACTIVA por defecto (UI nudge). El número
  // destinatario es standalone (no es un botón de vendedor del checkout).
  public readonly draftNotifyOrderReceived = signal<boolean>(true);
  public readonly draftNotifyOrderCompleted = signal<boolean>(false);
  /**
   * Kill-switch de las notificaciones por WhatsApp. Ponerlo en `true`
   * deshabilita la tarjeta y muestra un banner con el motivo (se usó del
   * 2026-08-11 al 2026-08-17 mientras Meta re-aprobaba el número emisor
   * en la WABA del portfolio verificado).
   */
  public readonly whatsappNotificationsPaused = signal<boolean>(false);
  public readonly draftWhatsappNotifyNumber = signal<string | null>(null);
  public readonly draftWhatsappNotifyNumber2 = signal<string | null>(null);
  /** Cuántos números puede configurar el tenant (tenants.
   *  whatsapp_notify_numbers_limit, default 1). Solo tenants habilitados a
   *  mano ven el bloque del 2º número. */
  public readonly whatsappNotifyMaxRecipients = signal<number>(1);
  /** Progressive disclosure: mostrar el input de número recién al hacer click
   *  en "Agregar número". */
  public readonly showRecipientNumberInput = signal<boolean>(false);
  public readonly showRecipientNumber2Input = signal<boolean>(false);
  public readonly isTestingWhatsapp = signal<boolean>(false);
  public readonly isTestingWhatsapp2 = signal<boolean>(false);
  private readonly lastSyncedWhatsappNotify = signal<{
    orderReceived: boolean;
    orderCompleted: boolean;
    recipientNumber: string | null;
    recipientNumber2: string | null;
  }>({
    orderReceived: true,
    orderCompleted: false,
    recipientNumber: null,
    recipientNumber2: null,
  });

  // Business hours editor (one row per day, Sunday → Saturday)
  public readonly dayLabels = DAY_LABELS_ES;
  public readonly draftBusinessHours = signal<BusinessHoursWeek>(
    DEFAULT_BUSINESS_HOURS_WEEK.map((d) => ({ ...d }))
  );
  /** Snapshot used to detect changes — set whenever we sync from the server.
   *  Must be a signal so `hasUnsavedHours` re-evaluates after a save updates
   *  it; a plain field would leave the unsaved banner sticky after persisting
   *  hours-only edits. */
  private readonly lastSyncedHours = signal<BusinessHoursWeek>(
    DEFAULT_BUSINESS_HOURS_WEEK.map((d) => ({ ...d }))
  );

  public readonly hasUnsavedHours = computed(() => {
    const a = JSON.stringify(this.draftBusinessHours());
    const b = JSON.stringify(this.lastSyncedHours());
    return a !== b;
  });

  /** Return the draft hours sorted Mon→Sun (Sunday last) for display, with
   *  precomputed `Date` instances for the time-only datepicker. Using a
   *  computed (instead of a method called from the template) keeps the Date
   *  references stable between signal updates — otherwise every CD cycle
   *  produces new Date objects and `[ngModel]` thinks the value changed,
   *  causing p-datepicker to write back, looping forever. */
  public readonly orderedDraftHours = computed(() => {
    const week = this.draftBusinessHours();
    return this.dayLabels
      .map((l) => {
        const day = week.find((d) => d.dayOfWeek === l.day);
        if (!day) return null;
        return {
          ...day,
          label: l.label,
          openDate: this.timeStringToDate(day.openTime),
          closeDate: this.timeStringToDate(day.closeTime),
        };
      })
      .filter((d): d is NonNullable<typeof d> => !!d);
  });

  updateDayIsOpen(dayOfWeek: number, isOpen: boolean): void {
    this.draftBusinessHours.update((week) =>
      week.map((d) => (d.dayOfWeek === dayOfWeek ? { ...d, isOpen } : d))
    );
  }

  updateDayOpenTime(dayOfWeek: number, openTime: string): void {
    this.draftBusinessHours.update((week) =>
      week.map((d) => (d.dayOfWeek === dayOfWeek ? { ...d, openTime } : d))
    );
  }

  updateDayCloseTime(dayOfWeek: number, closeTime: string): void {
    this.draftBusinessHours.update((week) =>
      week.map((d) => (d.dayOfWeek === dayOfWeek ? { ...d, closeTime } : d))
    );
  }

  /** PrimeNG's `p-datepicker [timeOnly]` works with Date objects. We store
   *  business hours as "HH:MM" strings, so convert at the binding edges. */
  timeStringToDate(time: string | null | undefined): Date | null {
    if (!time) return null;
    const [hStr, mStr] = time.split(':');
    const h = Number(hStr);
    const m = Number(mStr ?? '0');
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    const d = new Date();
    d.setHours(h, m, 0, 0);
    return d;
  }

  private dateToTimeString(d: Date | null | undefined): string | null {
    if (!d) return null;
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  setDayOpenDate(dayOfWeek: number, date: Date | null): void {
    const time = this.dateToTimeString(date);
    if (!time) return;
    // Guard: skip redundant updates so p-datepicker round-tripping its own
    // value can't push us into an infinite signal-update loop.
    const current = this.draftBusinessHours().find((d) => d.dayOfWeek === dayOfWeek);
    if (current?.openTime?.startsWith(time)) return;
    this.updateDayOpenTime(dayOfWeek, time);
  }

  setDayCloseDate(dayOfWeek: number, date: Date | null): void {
    const time = this.dateToTimeString(date);
    if (!time) return;
    const current = this.draftBusinessHours().find((d) => d.dayOfWeek === dayOfWeek);
    if (current?.closeTime?.startsWith(time)) return;
    this.updateDayCloseTime(dayOfWeek, time);
  }

  // --- Slug del catálogo (tenants.slug — define la URL pública y del admin) ---
  /** Slug actual confirmado en el servidor. Vacío hasta que carga el tenant. */
  public readonly currentSlug = signal('');
  public readonly draftSlug = signal('');
  /** Cambios de slug usados en los últimos 30 días. Null = aún no cargó. */
  public readonly slugChangesUsed = signal<number | null>(null);
  /** Límite del tenant (tenants.slug_change_limit, default 2). */
  public readonly slugChangeLimit = signal(SLUG_CHANGES_PER_MONTH);
  public readonly slugChangesRemaining = computed(() =>
    Math.max(0, this.slugChangeLimit() - (this.slugChangesUsed() ?? 0))
  );
  public readonly isSlugDirty = computed(
    () => this.currentSlug() !== '' && this.draftSlug() !== this.currentSlug()
  );
  public readonly slugFormatError = computed(() => {
    if (!this.isSlugDirty()) return false;
    const slug = this.draftSlug();
    return (
      !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) ||
      slug.length < 3 ||
      slug.length > 40
    );
  });
  public readonly isOwner = computed(() => this.permissions.isOwner());

  /** Normaliza mientras escribe: minúsculas y espacios → guiones. */
  public onSlugInput(value: string): void {
    this.draftSlug.set(value.toLowerCase().replace(/\s+/g, '-'));
  }

  // Currency config drafts — TenantCurrencyConfig shape
  public readonly draftCurrency = signal<TenantCurrencyConfig>({ ...DEFAULT_CURRENCY_CONFIG });
  public readonly isVenezuela = computed(
    () => this.draftCountryCode() === 'VE'
  );

  // Computed
  public readonly isCustomColor = computed(
    () => !this.themeColors.some((c) => c.value === this.draftThemeColor())
  );
  public readonly hasUnsavedChanges = computed(() => {
    const config = this.configStore.config();
    if (!config) return false;
    if (Object.keys(this.getChangedFields()).length > 0) return true;

    // Opciones nuevas de diseño (tenant_ecommerce_config.design.look, CAT-103)
    if (this.lookChanged()) return true;

    // Country (lives on tenants)
    if (this.draftCountryCode() !== (config.countryCode ?? null)) return true;

    // Business hours (lives on tenant_business_hours, one row per day)
    if (this.hasUnsavedHours()) return true;

    // WhatsApp notification settings (lives on whatsapp_notification_settings)
    const wn = this.lastSyncedWhatsappNotify();
    if (
      this.draftNotifyOrderReceived() !== wn.orderReceived ||
      this.draftNotifyOrderCompleted() !== wn.orderCompleted ||
      (this.draftWhatsappNotifyNumber() ?? null) !== (wn.recipientNumber ?? null) ||
      (this.draftWhatsappNotifyNumber2() ?? null) !== (wn.recipientNumber2 ?? null)
    ) {
      return true;
    }

    // Meta Conversions API token (lives on meta_capi_credentials)
    if (this.metaCapiChanged()) return true;

    // Currency config (lives on tenant_currency_config)
    const cc = this.configStore.currencyConfig();
    const dc = this.draftCurrency();
    const currencyKeys: (keyof TenantCurrencyConfig)[] = [
      'productCurrency', 'displayCurrency', 'exchangeRateType',
      'customRate', 'showDualCurrency', 'currencySymbol',
      'decimalSeparator', 'thousandSeparator',
    ];
    return currencyKeys.some((k) => dc[k] !== cc[k]);
  });

  // Responsive label for top save button
  public readonly saveButtonTopLabel = signal('Guardar cambios');

  // Mobile overlay
  public readonly isMockupOpen = signal(false);

  // iframe URL — points the preview at the public checkout while the user is on
  // the "Envío" or "Pagos" tabs (so they see how shipping/customer fields and
  // payment methods look at checkout), and at the catalog home otherwise. Only
  // the path crossing the checkout boundary changes the URL, so unrelated tab
  // switches don't reload it.
  private readonly previewSlug = signal<string>('');
  private readonly CHECKOUT_TABS: TabId[] = ['shipping', 'payments'];
  private readonly previewPath = computed(() =>
    this.CHECKOUT_TABS.includes(this.activeTab()) ? '/checkout' : '/'
  );
  /** Origen del catálogo público para el iframe de la vista previa: en la web
   *  es el mismo host del admin. */
  public readonly previewOrigin = computed<string>(() => window.location.origin);

  public readonly safeIframeUrl = computed<SafeResourceUrl | ''>(() => {
    // La vista previa muestra el MISMO catálogo que se está editando. En prod
    // coinciden (subdominio = tenant); en local el slug de la URL puede ser el
    // de demo mientras el admin tiene otro tenant activo.
    const slug = this.tenantStore.tenantSlug() || this.previewSlug();
    if (!slug) return '';
    const url = `${this.previewOrigin()}${this.previewPath()}?slug=${slug}&preview=true`;
    return this.sanitizer.bypassSecurityTrustResourceUrl(url);
  });

  /** Last preview message sent — re-sent when the iframe (re)loads so a fresh
   *  checkout/catalog frame immediately reflects the current draft. */
  private lastPreviewMessage: PreviewMessage | null = null;

  // Tracks the last config snapshot used to sync drafts
  private lastSyncedConfig: EcommerceConfig | null = null;

  // Save button visibility tracking
  private readonly topSaveAnchor = viewChild<ElementRef>('topSaveAnchor');
  private readonly bottomSaveAnchor = viewChild<ElementRef>('bottomSaveAnchor');
  private readonly mainColumn = viewChild<ElementRef>('mainColumn');
  // Scroll horizontal de los tabs: flechas cuando la barra desborda (mobile).
  private readonly tabsNav = viewChild<ElementRef<HTMLElement>>('tabsNav');
  public readonly canScrollTabsLeft = signal(false);
  public readonly canScrollTabsRight = signal(false);
  private readonly isTopSaveVisible = signal(true);
  private readonly isBottomSaveVisible = signal(false);
  public readonly showStickyBanner = computed(
    () => this.hasUnsavedChanges() && this.canEditCatalog() && !this.isTopSaveVisible() && !this.isBottomSaveVisible()
  );

  // Phone mockup refs
  public readonly phoneMockup = viewChild<PhoneMockupComponent>('phoneMockup');
  public readonly phoneMockupOverlay =
    viewChild<PhoneMockupComponent>('phoneMockupOverlay');

  private readonly destroyRef = inject(DestroyRef);
  /** El catálogo del iframe avisa PREVIEW_READY cuando ya escucha: se le
   *  reenvía el último diseño (evita que quede el de una sesión anterior). */
  private readonly onStorefrontReady = (event: MessageEvent) => {
    if (event.data?.source !== 'catalogohoy-storefront' || event.data?.type !== 'PREVIEW_READY') return;
    const latest = this.lastPreviewMessage;
    if (!latest) return;
    this.phoneMockup()?.sendPreviewMessage(latest);
    this.phoneMockupOverlay()?.sendPreviewMessage(latest);
  };
  private readonly readyListener = (() => {
    if (typeof window === 'undefined') return null;
    window.addEventListener('message', this.onStorefrontReady);
    inject(DestroyRef).onDestroy(() => window.removeEventListener('message', this.onStorefrontReady));
    return true;
  })();

  constructor() {
    // Responsive save button label
    const mq = window.matchMedia('(min-width: 640px)');
    const updateLabel = (matches: boolean) =>
      this.saveButtonTopLabel.set(matches ? 'Guardar cambios' : 'Guardar');
    updateLabel(mq.matches);
    const handler = (e: MediaQueryListEvent) => updateLabel(e.matches);
    mq.addEventListener('change', handler);
    this.destroyRef.onDestroy(() => mq.removeEventListener('change', handler));

    // Intersection observer for save button visibility
    effect((onCleanup) => {
      const topEl = this.topSaveAnchor()?.nativeElement;
      const bottomEl = this.bottomSaveAnchor()?.nativeElement;
      const scrollContainer = this.mainColumn()?.nativeElement;
      if (!scrollContainer) return;

      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.target === topEl) this.isTopSaveVisible.set(entry.isIntersecting);
            if (entry.target === bottomEl) this.isBottomSaveVisible.set(entry.isIntersecting);
          }
        },
        { root: scrollContainer, threshold: 0 }
      );

      if (topEl) observer.observe(topEl);
      if (bottomEl) observer.observe(bottomEl);
      onCleanup(() => observer.disconnect());
    });

    // Flechas de scroll de los tabs: recalcular al montar y cuando cambia el
    // ancho de la barra (ResizeObserver). El scroll manual dispara (scroll).
    effect((onCleanup) => {
      const nav = this.tabsNav()?.nativeElement;
      if (!nav) return;
      this.updateTabScroll();
      const ro = new ResizeObserver(() => this.updateTabScroll());
      ro.observe(nav);
      onCleanup(() => ro.disconnect());
    });

    // Sync drafts from server config (selective: preserves user-modified fields)
    // IMPORTANT: Draft signals are read with untracked() to avoid circular dependencies.
    // This effect must ONLY react to configStore.config() changes.
    effect(() => {
      const config = this.configStore.config();
      if (!config) return;

      const prev = this.lastSyncedConfig;
      const isFirstLoad = !prev;

      // Helper: only update a draft if user hasn't modified it since last sync
      // Uses untracked() to read drafts without registering them as dependencies
      const syncField = <T>(draft: { (): T; set: (v: T) => void }, prevVal: T, newVal: T) => {
        const currentVal = untracked(() => draft());
        if (isFirstLoad || currentVal === prevVal) {
          if (currentVal !== newVal) draft.set(newVal);
        }
      };

      const syncFieldJson = <T>(draft: { (): T; set: (v: T) => void }, prevVal: T, newVal: T) => {
        const currentVal = untracked(() => draft());
        const currentJson = JSON.stringify(currentVal);
        if (isFirstLoad || currentJson === JSON.stringify(prevVal)) {
          if (currentJson !== JSON.stringify(newVal)) draft.set(newVal);
        }
      };

      const prevButtons = prev?.whatsappButtons?.length
        ? prev.whatsappButtons
        : [{ name: '', number: '' }];
      const newButtons = config.whatsappButtons?.length
        ? config.whatsappButtons.map((b) => ({ ...b }))
        : [{ name: '', number: '' }];

      syncField(this.draftName, prev?.name ?? '', config.name ?? '');
      syncField(this.draftDescription, prev?.description ?? '', config.description ?? '');
      syncField(this.draftThemeColor, prev?.themeColor ?? '#10b981', config.themeColor ?? '#10b981');
      syncField(this.draftCountryCode, prev?.countryCode ?? null, config.countryCode ?? null);
      syncField(this.draftState, prev?.state ?? null, config.state ?? null);
      syncField(this.draftCity, prev?.city ?? null, config.city ?? null);
      syncField(this.draftTimezone, prev?.timezone ?? null, config.timezone ?? null);
      syncField(this.draftShowDesignSection, prev?.showDesignSection ?? true, config.showDesignSection ?? true);
      syncField(this.draftShowLocationSection, prev?.showLocationSection ?? true, config.showLocationSection ?? true);
      syncField(this.draftShowPaymentMethodsSection, prev?.showPaymentMethodsSection ?? true, config.showPaymentMethodsSection ?? true);
      syncField(this.draftShowCategoriesSection, prev?.showCategoriesSection ?? true, config.showCategoriesSection ?? true);
      syncField(this.draftTemplate, prev?.template ?? 'banner-centered' as CatalogTemplate, config.template ?? 'banner-centered' as CatalogTemplate);
      syncField(this.draftDefaultLanguage, prev?.defaultLanguage ?? 'es', config.defaultLanguage ?? 'es');
      syncField(this.draftCurrencySymbol, prev?.currencySymbol ?? '$', config.currencySymbol ?? '$');
      syncField(this.draftShowReferencePrice, prev?.showReferencePrice ?? true, config.showReferencePrice ?? true);
      syncField(this.draftShowLocalCurrencyPrice, prev?.showLocalCurrencyPrice ?? true, config.showLocalCurrencyPrice ?? true);
      syncField(this.draftWhatsappOrderMessage, prev?.whatsappOrderMessage ?? null, config.whatsappOrderMessage ?? null);
      syncField(this.draftNotifyNewOrders, prev?.notifyNewOrders ?? true, config.notifyNewOrders ?? true);
      syncField(this.draftNotifyWeeklyReport, prev?.notifyWeeklyReport ?? true, config.notifyWeeklyReport ?? true);
      syncFieldJson(this.draftWhatsappButtons, prevButtons, newButtons);
      syncFieldJson(this.draftSocialLinks, prev?.socialLinks ?? DEFAULT_SOCIAL_LINKS, config.socialLinks ?? { ...DEFAULT_SOCIAL_LINKS });
      syncField(this.draftShowShippingSection, prev?.showShippingSection ?? false, config.showShippingSection ?? false);
      // Seed two starter methods (pickup + national shipping) when none are
      // configured, so the list is never empty. Stable seed ids keep the JSON
      // comparison consistent; the merchant just hits Guardar to persist them.
      const prevMethods = prev?.shippingMethods?.length ? prev.shippingMethods : createDefaultShippingMethods();
      const newMethods = config.shippingMethods?.length ? config.shippingMethods : createDefaultShippingMethods();
      syncFieldJson(this.draftShippingMethods, prevMethods, newMethods);
      syncFieldJson(this.draftCustomerFields, prev?.customerFields ?? DEFAULT_CUSTOMER_FIELDS, config.customerFields ?? DEFAULT_CUSTOMER_FIELDS);
      syncField(this.draftDeliveryDateEnabled, prev?.deliveryDateEnabled ?? false, config.deliveryDateEnabled ?? false);
      syncFieldJson(this.draftDeliveryBlockedWeekdays, prev?.deliveryBlockedWeekdays ?? DEFAULT_DELIVERY_BLOCKED_WEEKDAYS, config.deliveryBlockedWeekdays ?? DEFAULT_DELIVERY_BLOCKED_WEEKDAYS);
      syncField(this.draftApplyAdjustmentsInCheckout, prev?.applyAdjustmentsInCheckout ?? false, config.applyAdjustmentsInCheckout ?? false);
      syncField(this.draftCreditEnabled, prev?.creditEnabled ?? false, config.creditEnabled ?? false);
      syncField(this.draftCreditMinPurchases, prev?.creditMinPurchases ?? DEFAULT_CREDIT_MIN_PURCHASES, config.creditMinPurchases ?? DEFAULT_CREDIT_MIN_PURCHASES);
      syncField(this.draftCreditNote, prev?.creditNote ?? null, config.creditNote ?? null);
      syncField(this.draftShowStock, prev?.showStock ?? false, config.showStock ?? false);
      syncField(this.draftHideSoldOut, prev?.hideSoldOut ?? false, config.hideSoldOut ?? false);
      syncField(this.draftCustomerAccounts, prev?.customerAccounts ?? false, config.customerAccounts ?? false);
      syncField(this.draftCustomerEmailVerification, prev?.customerEmailVerification ?? true, config.customerEmailVerification ?? true);
      syncField(this.draftSignupRequireDocument, prev?.customerSignupRequireDocument ?? false, config.customerSignupRequireDocument ?? false);
      syncField(this.draftSignupRequireAddress, prev?.customerSignupRequireAddress ?? false, config.customerSignupRequireAddress ?? false);
      syncField(this.draftSortAlphabetically, prev?.sortAlphabetically ?? false, config.sortAlphabetically ?? false);
      syncField(this.draftMetaPixelId, prev?.metaPixelId ?? null, config.metaPixelId ?? null);
      syncField(this.draftTaxRate, prev?.taxRate ?? null, config.taxRate ?? null);
      syncField(this.draftTaxLabel, prev?.taxLabel ?? null, config.taxLabel ?? null);

      this.lastSyncedConfig = { ...config };
    });

    // Send preview messages when drafts change
    effect(() => {
      // Guard: don't broadcast until the config has loaded. Otherwise the
      // first firings spread `logo: null`/`banner: null` into the iframe's
      // override map and clobber the values the iframe loaded itself from
      // the public RPC.
      const config = this.configStore.config();
      if (!config) return;

      const name = this.draftName();
      // Rich HTML — sent live so the preview reflects formatting as you type.
      const description = this.draftDescription();
      const themeColor = this.draftThemeColor();
      const look = this.designMode() ? this.draftLook() : null;
      const showDesignSection = this.draftShowDesignSection();
      const socialLinks = this.draftSocialLinks();
      const template = this.draftTemplate();
      const currencySymbol = this.draftCurrencySymbol();
      const showReferencePrice = this.draftShowReferencePrice();
      const showLocalCurrencyPrice = this.draftShowLocalCurrencyPrice();
      // Read draftCurrency so the effect re-fires when the user picks
      // a different reference currency (USD/EUR) via setReferenceCurrency.
      const currencyConfig = this.draftCurrency();
      // Location drafts — so the public footer updates live when the user
      // changes country/state/city in the editor.
      const countryCode = this.draftCountryCode();
      const country = findCountryByCode(countryCode)?.label ?? null;
      const state = this.draftState();
      const city = this.draftCity();
      const showLocationSection = this.draftShowLocationSection();
      const showCategoriesSection = this.draftShowCategoriesSection();
      // Idioma default del catálogo — la preview lo aplica en vivo.
      const defaultLanguage = this.draftDefaultLanguage();
      // Shipping drafts — so the checkout preview reflects them live.
      const shippingMethods = this.draftShippingMethods();
      const showShippingSection = this.draftShowShippingSection();
      const customerFields = this.draftCustomerFields();
      const deliveryDateEnabled = this.draftDeliveryDateEnabled();
      const deliveryBlockedWeekdays = this.draftDeliveryBlockedWeekdays();
      // Contado/crédito — la preview del checkout refleja el selector en vivo.
      const applyAdjustmentsInCheckout = this.draftApplyAdjustmentsInCheckout();
      const creditEnabled = this.draftCreditEnabled();
      const creditMinPurchases = this.draftCreditMinPurchases();
      const creditNote = this.draftCreditNote();
      const showStock = this.draftShowStock();
      const customerAccounts = this.customerAccountsOn();
      const sortAlphabetically = this.draftSortAlphabetically();
      // Métodos de pago activos (con sus datos) — para que la preview del
      // checkout refleje en vivo los datos al elegir un método, sin recargar.
      const paymentMethods = this.configStore
        .paymentMethodsList()
        .filter((m) => m.isActive);

      const message = {
        type: 'PREVIEW_UPDATE' as const,
        payload: {
          name,
          description,
          logo: config.logo,
          banner: config.banner,
          themeColor,
          look: look as unknown as Record<string, unknown> | null,
          showDesignSection,
          showCategoriesSection,
          socialLinks,
          template,
          currencySymbol,
          showReferencePrice,
          showLocalCurrencyPrice,
          currencyConfig,
          country,
          countryCode,
          state,
          city,
          showLocationSection,
          defaultLanguage,
          shippingMethods,
          showShippingSection,
          customerFields,
          deliveryDateEnabled,
          deliveryBlockedWeekdays,
          applyAdjustmentsInCheckout,
          creditEnabled,
          creditMinPurchases,
          creditNote,
          showStock,
          customerAccounts,
          sortAlphabetically,
          // Solo overrideamos si hay métodos activos cargados; si la lista aún
          // no cargó (vacía), la preview usa los del catálogo real.
          ...(paymentMethods.length ? { paymentMethods } : {}),
        },
        source: 'catalogohoy-admin' as const,
      };

      this.lastPreviewMessage = message;
      this.phoneMockup()?.sendPreviewMessage(message);
      this.phoneMockupOverlay()?.sendPreviewMessage(message);
    });

    // Load states whenever the country changes.
    effect(() => {
      const code = this.draftCountryCode();
      const country = findCountryByCode(code);
      if (!country) {
        this.availableStates.set([]);
        return;
      }
      this.isLoadingStates.set(true);
      this.locationApi.getStates(country.name).then((result) => {
        result.fold(
          () => this.availableStates.set([]),
          (states) => this.availableStates.set(states)
        );
        this.isLoadingStates.set(false);
      });
    });

    // Load cities whenever the state changes (only if country is resolved).
    effect(() => {
      const code = this.draftCountryCode();
      const state = this.draftState();
      const country = findCountryByCode(code);
      if (!country || !state) {
        this.availableCities.set([]);
        return;
      }
      this.isLoadingCities.set(true);
      this.locationApi.getCities(country.name, state).then((result) => {
        result.fold(
          () => this.availableCities.set([]),
          (cities) => this.availableCities.set(cities)
        );
        this.isLoadingCities.set(false);
      });
    });

    // Sync currency config from the store into the draft.
    // If no row exists in DB yet, seed the draft from the country's
    // default currency so VE users see VES/USD-ref out of the box.
    effect(() => {
      const cc = this.configStore.currencyConfig();
      const exists = this.configStore.currencyConfigExists();
      const countryCode = this.configStore.config()?.countryCode ?? null;
      untracked(() => {
        // Estado del toggle "sin símbolo": el centinela persistido es la fuente
        // de verdad. Sin fila (seed) => símbolo real por país => false.
        this.draftHideCurrencySymbol.set(
          cc.currencySymbol === NO_CURRENCY_SYMBOL
        );
        // Seed from country defaults when:
        // - No persisted row yet, OR
        // - VE tenant still has the old USD default that should be VES
        const needsVeSeed =
          countryCode === 'VE' &&
          cc.productCurrency === 'USD' &&
          cc.exchangeRateType === 'none';

        if ((!exists || needsVeSeed) && countryCode) {
          const seeded = this.buildCurrencyDefaultsForCountry(countryCode);
          if (seeded) {
            this.draftCurrency.set(seeded);
            // Sync the old currency_symbol field so the public catalog
            // shows the right symbol ($ for VE/USD reference, etc.)
            if (countryCode === 'VE') {
              const refSymbol = seeded.displayCurrency === 'EUR' ? '€' : '$';
              this.draftCurrencySymbol.set(refSymbol);
            }
            return;
          }
        }
        this.draftCurrency.set({ ...cc });
      });
    });
  }

  private buildCurrencyDefaultsForCountry(
    code: string
  ): TenantCurrencyConfig | null {
    const country = findCountryByCode(code);
    if (!country) return null;

    if (code === 'VE') {
      return {
        productCurrency: 'VES',
        displayCurrency: 'USD',
        exchangeRateType: 'bcv_usd',
        customRate: null,
        showDualCurrency: true,
        currencySymbol: 'Bs.',
        decimalSeparator: ',',
        thousandSeparator: '.',
      };
    }

    return {
      productCurrency: country.defaultCurrency,
      displayCurrency: country.defaultCurrency,
      exchangeRateType: 'none',
      customRate: null,
      showDualCurrency: false,
      currencySymbol: SUPPORTED_CURRENCIES.find((c) => c.code === country.defaultCurrency)?.symbol ?? '$',
      decimalSeparator: country.decimalSeparator,
      thousandSeparator: country.thousandSeparator,
    };
  }

  // Flag CDN — ISO2 lowercase, free, no auth. Used in country select templates.
  flagUrl(code: string | null | undefined): string {
    if (!code) return '';
    return `https://flagcdn.com/w40/${code.toLowerCase()}.png`;
  }

  // --- Location cascade handlers ---
  onCountryChange(code: string | null) {
    const prev = this.draftCountryCode();
    if (prev === code) return;
    this.draftCountryCode.set(code);
    // Reset state + city when country changes
    this.draftState.set(null);
    this.draftCity.set(null);
    // Al cambiar de país, la zona horaria anterior casi seguro ya no aplica:
    // la reseteamos al default del país nuevo (el dueño puede ajustarla).
    this.draftTimezone.set(code ? defaultTimezoneForCountry(code) : null);
    // Seed currency defaults from the new country (same helper as initial sync)
    if (code) {
      const seeded = this.buildCurrencyDefaultsForCountry(code);
      if (seeded) {
        this.draftCurrency.set(seeded);
        // Sync the old currency_symbol so preview + public catalog update.
        // VE: reference symbol ($, €). Others: local symbol.
        if (code === 'VE') {
          this.draftCurrencySymbol.set(seeded.displayCurrency === 'EUR' ? '€' : '$');
        } else {
          const sym = SUPPORTED_CURRENCIES.find((c) => c.code === seeded.productCurrency)?.symbol ?? '$';
          this.draftCurrencySymbol.set(sym);
        }
      }
    }
  }

  // Venezuela-only: quick-toggle between USD and EUR as the reference currency.
  // Mirrors the pre-internationalization UX (two buttons with symbol + name).
  // Also syncs `draftCurrencySymbol` — the old field in tenant_ecommerce_config
  // that the public catalog still reads for price rendering.
  //
  // Solo cambia el SÍMBOLO de la moneda de referencia (displayCurrency + symbol).
  // NO toca `exchangeRateType`: la TASA (dólar/euro/personalizada) se configura
  // aparte en el módulo "Tasas del día" y debe ser independiente del símbolo —
  // así podés, por ejemplo, cobrar a la tasa del euro pero mostrar el signo $.
  // (Antes seteaba exchangeRateType y, al guardar, pisaba la tasa elegida.)
  setReferenceCurrency(code: 'USD' | 'EUR') {
    const symbol = code === 'USD' ? '$' : '€';
    this.draftCurrency.set({
      ...this.draftCurrency(),
      displayCurrency: code,
      showDualCurrency: true,
    });
    this.draftCurrencySymbol.set(symbol);
  }

  onStateChange(state: string | null) {
    if (this.draftState() === state) return;
    this.draftState.set(state);
    this.draftCity.set(null);
  }

  onCityChange(city: string | null) {
    this.draftCity.set(city);
  }

  onTimezoneChange(tz: string | null) {
    this.draftTimezone.set(tz);
  }

  // --- Currency section handlers ---
  updateCurrencyField<K extends keyof TenantCurrencyConfig>(
    key: K,
    value: TenantCurrencyConfig[K]
  ) {
    this.draftCurrency.set({ ...this.draftCurrency(), [key]: value });
  }

  /**
   * Toggle "Mostrar precios sin símbolo de moneda". Al activarlo persiste el
   * centinela NO_CURRENCY_SYMBOL en `currency_symbol` de AMBAS tablas
   * (tenant_ecommerce_config vía draftCurrencySymbol, tenant_currency_config vía
   * draftCurrency) para que el catálogo público oculte el símbolo sea cual sea
   * el país. Al desactivarlo restaura el símbolo derivado del país.
   */
  onToggleHideCurrencySymbol(hide: boolean) {
    this.draftHideCurrencySymbol.set(hide);
    const symbol = hide ? NO_CURRENCY_SYMBOL : this.defaultCurrencySymbol();
    this.draftCurrencySymbol.set(symbol);
    this.updateCurrencyField('currencySymbol', symbol);
  }

  /** Símbolo por defecto según el país/moneda (para restaurar al desactivar
   *  "sin símbolo"). Misma lógica que el seed de país. */
  private defaultCurrencySymbol(): string {
    const cc = this.draftCurrency();
    if (this.draftCountryCode() === 'VE') {
      return cc.displayCurrency === 'EUR' ? '€' : '$';
    }
    return (
      SUPPORTED_CURRENCIES.find((c) => c.code === cc.productCurrency)?.symbol ??
      '$'
    );
  }

  async ngOnInit() {
    this.designMode.set(!!this.route.snapshot.data['designMode']);
    if (this.designMode()) void this.loadDesignProducts();
    // Las miniaturas de Tipografía muestran cada fuente de verdad (solo en el
    // editor; el catálogo carga únicamente la fuente elegida).
    if (this.designMode() && !document.getElementById('de-font-previews')) {
      const link = document.createElement('link');
      link.id = 'de-font-previews';
      link.rel = 'stylesheet';
      link.href = 'https://fonts.googleapis.com/css2?family=Poppins:wght@600&family=Playfair+Display:wght@600&family=Space+Grotesk:wght@600&family=DM+Serif+Display&family=Nunito:wght@700&display=swap';
      document.head.appendChild(link);
    }
    const slug = getTenantSlugFromUrl();
    if (slug) {
      this.previewSlug.set(slug);
    }

    // Restore active tab from query param (?tab=general|location|payments|social).
    // We treat the query param as one-way bootstrap — afterwards the signal is
    // the source of truth and setActiveTab keeps the URL in sync.
    const initialTab = this.route.snapshot.queryParamMap.get('tab') as TabId | null;
    if (initialTab && VALID_TABS.includes(initialTab)) {
      this.activeTab.set(initialTab);
    }
    if (this.designMode() && initialTab && initialTab !== 'general') {
      const section = TAB_TO_SECTION[initialTab as LegacyTab];
      if (section) this.designSection.set(section);
    }
    // ?seccion=<id> (lo escribe selectDesignSection) manda sobre ?tab=.
    const seccion = this.route.snapshot.queryParamMap.get('seccion') as DesignSectionId | null;
    if (this.designMode() && seccion && this.designNav.some((g) => g.items.some((i) => i.id === seccion))) {
      this.designSection.set(seccion);
    }

    // Deep link ?section=<id> (ej. el checklist del Inicio → whatsapp-sellers):
    // scrollea hasta esa card dentro del tab activo.
    const section = this.route.snapshot.queryParamMap.get('section') ?? (this.openDomainCard ? 'domain-card' : null);
    if (section) {
      this.scrollToSection(section);
    }

    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (tenantId) {
      this.configStore.reloadConfig(String(tenantId));
      this.configStore.loadPaymentMethods(String(tenantId));
      this.configStore.loadCurrencyConfig(String(tenantId));
      this.loadBusinessHours(String(tenantId));
      this.loadWhatsappNotifySettings(String(tenantId));
      this.loadMetaCapiStatus(String(tenantId));
      this.loadSlugChanges(String(tenantId));

      // El slug del store es el confirmado en DB (en dev el de la URL
      // puede ser el path del admin, no el slug real).
      const tenantSlug = this.tenantStore.tenantSlug();
      if (tenantSlug) {
        this.currentSlug.set(tenantSlug);
        this.draftSlug.set(tenantSlug);
      }
    }
  }

  private async loadSlugChanges(tenantId: string): Promise<void> {
    const result = await this.configService.getSlugChangeStatus(tenantId);
    result.mapRight(({ used, limit }) => {
      this.slugChangesUsed.set(used);
      this.slugChangeLimit.set(limit);
    });
  }

  private async loadMetaCapiStatus(tenantId: string): Promise<void> {
    const result = await this.configService.getMetaCapiStatus(tenantId);
    result.mapRight((s) => {
      this.lastSyncedMetaCapi.set(s);
      this.draftMetaCapiTestCode.set(s.testEventCode);
      this.draftMetaCapiToken.set('');
    });
  }

  /** Desconecta la Conversions API (borra el token guardado). El pixel del
   *  navegador sigue funcionando; solo se apaga el envío server-side. */
  public async disconnectMetaCapi(): Promise<void> {
    const tenantId = this.configStore.config()?.tenantId;
    if (!tenantId) return;
    const result = await this.configService.clearMetaCapi(tenantId);
    result.fold(
      () => {
        toast.error('No se pudo desconectar la Conversions API');
      },
      () => {
        this.lastSyncedMetaCapi.set({ configured: false, testEventCode: null, enabled: true });
        this.draftMetaCapiTestCode.set(null);
        this.draftMetaCapiToken.set('');
        toast.success('Conversions API desconectada');
      }
    );
  }

  /** Tras cambiar el slug, el subdominio actual del admin deja de existir:
   *  redirigimos al nuevo pasando el token de sesión por query param — el
   *  mismo hand-off que usa el login (AppComponent lo persiste a localStorage
   *  en el bootstrap del origen nuevo, así no se pierde la sesión). */
  private redirectToNewSlug(newSlug: string): void {
    if (isDevMode() || isCustomDomain()) {
      // En dev el host no depende del slug; con dominio propio el admin
      // vive en el custom domain. En ambos casos basta recargar.
      window.location.reload();
      return;
    }
    const projectRef = new URL(environment.supabaseUrl).hostname.split('.')[0];
    const tokenKey = `sb-${projectRef}-auth-token`;
    const token = localStorage.getItem(tokenKey);
    const session = token ? `?${tokenKey}=${encodeURIComponent(token)}` : '';
    window.location.href = `https://${newSlug}.catalogohoy.com/admin/catalog/edit${session}`;
  }

  private async loadWhatsappNotifySettings(tenantId: string): Promise<void> {
    const result = await this.configService.getWhatsappNotifySettings(tenantId);
    result.mapRight((s) => {
      this.draftNotifyOrderReceived.set(s.orderReceived);
      this.draftNotifyOrderCompleted.set(s.orderCompleted);
      this.draftWhatsappNotifyNumber.set(s.recipientNumber);
      this.draftWhatsappNotifyNumber2.set(s.recipientNumber2);
      this.whatsappNotifyMaxRecipients.set(s.maxRecipients);
      this.lastSyncedWhatsappNotify.set({
        orderReceived: s.orderReceived,
        orderCompleted: s.orderCompleted,
        recipientNumber: s.recipientNumber,
        recipientNumber2: s.recipientNumber2,
      });
    });
  }

  /** Envía un WhatsApp de prueba al número que se está configurando (sin
   *  necesidad de guardar primero). `which` elige cuál de los dos inputs. */
  public async testWhatsappNotification(which: 1 | 2 = 1): Promise<void> {
    const number =
      which === 2
        ? this.draftWhatsappNotifyNumber2()
        : this.draftWhatsappNotifyNumber();
    if (!number) return;
    const loading = which === 2 ? this.isTestingWhatsapp2 : this.isTestingWhatsapp;
    loading.set(true);
    const result = await this.configService.sendTestWhatsapp(
      number,
      this.draftName(),
      this.configStore.config()?.tenantId ?? ''
    );
    result.fold(
      (err) =>
        toast.error('No se pudo enviar la prueba: {error}', {
          error: err.message || '',
        }),
      () => toast.success('¡Te enviamos un WhatsApp de prueba a ese número!')
    );
    loading.set(false);
  }

  private async loadBusinessHours(tenantId: string): Promise<void> {
    const result = await this.configService.getBusinessHours(tenantId);
    result.fold(
      () => {
        // Service errored — keep the current draft (defaults) so the form
        // still renders. The save flow will surface the error later.
      },
      (week) => {
        const cloned = week.map((d) => ({ ...d }));
        this.draftBusinessHours.set(cloned);
        this.lastSyncedHours.set(cloned.map((d) => ({ ...d })));
      }
    );
  }

  // --- Unified Save ---
  getChangedFields(): Partial<EcommerceConfig> {
    const config = this.configStore.config();
    if (!config) return {};

    const changes: Partial<EcommerceConfig> = {};

    if (this.draftName() !== (config.name ?? '')) changes.name = this.draftName();
    // La descripción se compara SANITIZADA (lo mismo que se persiste). Quill
    // emite nbsp/párrafos vacíos que el sanitizador normaliza al guardar; si
    // se compara el draft crudo contra lo guardado, tras guardar nunca vuelven
    // a ser iguales → el banner "cambios sin guardar" quedaba encendido para
    // siempre (bug 2026-07-09, reproducido con E2E).
    const draftDescriptionSanitized = this.htmlSanitizer.sanitizeRichText(this.draftDescription());
    if (draftDescriptionSanitized !== (config.description ?? '')) changes.description = draftDescriptionSanitized;
    if (this.draftTemplate() !== (config.template ?? 'banner-centered')) changes.template = this.draftTemplate();
    if (this.draftDefaultLanguage() !== (config.defaultLanguage ?? 'es')) changes.defaultLanguage = this.draftDefaultLanguage();
    if (this.draftThemeColor() !== (config.themeColor ?? '#10b981')) changes.themeColor = this.draftThemeColor();
    if (this.draftState() !== (config.state ?? null)) changes.state = this.draftState();
    if (this.draftCity() !== (config.city ?? null)) changes.city = this.draftCity();
    if (this.draftTimezone() !== (config.timezone ?? null)) changes.timezone = this.draftTimezone();
    // country lives on `tenants` — handled by a separate saveTenantCountry call
    // in saveAllChanges, not through updateConfig.
    if (this.draftShowDesignSection() !== (config.showDesignSection ?? true)) changes.showDesignSection = this.draftShowDesignSection();
    if (this.draftShowLocationSection() !== (config.showLocationSection ?? true)) changes.showLocationSection = this.draftShowLocationSection();
    if (this.draftShowPaymentMethodsSection() !== (config.showPaymentMethodsSection ?? true)) changes.showPaymentMethodsSection = this.draftShowPaymentMethodsSection();
    if (this.draftShowCategoriesSection() !== (config.showCategoriesSection ?? true)) changes.showCategoriesSection = this.draftShowCategoriesSection();
    if (this.draftCurrencySymbol() !== (config.currencySymbol ?? '$')) changes.currencySymbol = this.draftCurrencySymbol();
    if (this.draftShowReferencePrice() !== (config.showReferencePrice ?? true)) changes.showReferencePrice = this.draftShowReferencePrice();
    if (this.draftShowLocalCurrencyPrice() !== (config.showLocalCurrencyPrice ?? true)) changes.showLocalCurrencyPrice = this.draftShowLocalCurrencyPrice();
    if (this.draftWhatsappOrderMessage() !== (config.whatsappOrderMessage ?? null)) changes.whatsappOrderMessage = this.draftWhatsappOrderMessage();
    if (this.draftNotifyNewOrders() !== (config.notifyNewOrders ?? true)) changes.notifyNewOrders = this.draftNotifyNewOrders();
    if (this.draftNotifyWeeklyReport() !== (config.notifyWeeklyReport ?? true)) changes.notifyWeeklyReport = this.draftNotifyWeeklyReport();
    // Pixel ID: normaliza vacío → null (borrar el campo desactiva el pixel).
    if ((this.draftMetaPixelId()?.trim() || null) !== (config.metaPixelId ?? null)) {
      changes.metaPixelId = this.draftMetaPixelId()?.trim() || null;
    }
    // IVA: 0/NaN/vacío → null (apagado).
    {
      const rawRate = this.draftTaxRate();
      const normRate = rawRate && rawRate > 0 ? Math.min(rawRate, 100) : null;
      if (normRate !== (config.taxRate ?? null)) changes.taxRate = normRate;
      const normLabel = this.draftTaxLabel()?.trim() || null;
      if (normLabel !== (config.taxLabel ?? null)) changes.taxLabel = normLabel;
    }

    const serverButtons = config.whatsappButtons?.length
      ? config.whatsappButtons
      : [{ name: '', number: '' }];
    if (JSON.stringify(this.draftWhatsappButtons()) !== JSON.stringify(serverButtons)) {
      changes.whatsappButtons = this.draftWhatsappButtons();
    }

    const serverSocialLinks = config.socialLinks ?? DEFAULT_SOCIAL_LINKS;
    if (JSON.stringify(this.draftSocialLinks()) !== JSON.stringify(serverSocialLinks)) {
      changes.socialLinks = this.draftSocialLinks();
    }

    if (this.draftShowShippingSection() !== (config.showShippingSection ?? false)) {
      changes.showShippingSection = this.draftShowShippingSection();
    }
    if (JSON.stringify(this.draftShippingMethods()) !== JSON.stringify(config.shippingMethods ?? [])) {
      changes.shippingMethods = this.draftShippingMethods();
    }
    const serverCustomerFields = config.customerFields ?? DEFAULT_CUSTOMER_FIELDS;
    const customerFieldsChanged =
      JSON.stringify(this.draftCustomerFields()) !==
      JSON.stringify(serverCustomerFields);

    // Delivery-date settings persist inside the `customer_fields` jsonb (no
    // dedicated DB column). When either delivery setting changes we must also
    // send `customerFields` so the service has the full base to merge into,
    // otherwise it would fall back to defaults and clobber the tenant's fields.
    const deliveryEnabledChanged =
      this.draftDeliveryDateEnabled() !== (config.deliveryDateEnabled ?? false);
    const deliveryDaysChanged =
      JSON.stringify(this.draftDeliveryBlockedWeekdays()) !==
      JSON.stringify(config.deliveryBlockedWeekdays ?? []);

    if (deliveryEnabledChanged) {
      changes.deliveryDateEnabled = this.draftDeliveryDateEnabled();
    }
    if (deliveryDaysChanged) {
      changes.deliveryBlockedWeekdays = this.draftDeliveryBlockedWeekdays();
    }

    // Contado/crédito también vive dentro de `customer_fields` — mismas
    // reglas que delivery-date: cualquier cambio manda además customerFields
    // como base para que el service no pise el resto del jsonb.
    const applyAdjustmentsChanged =
      this.draftApplyAdjustmentsInCheckout() !==
      (config.applyAdjustmentsInCheckout ?? false);
    const creditEnabledChanged =
      this.draftCreditEnabled() !== (config.creditEnabled ?? false);
    const creditMinChanged =
      this.draftCreditMinPurchases() !==
      (config.creditMinPurchases ?? DEFAULT_CREDIT_MIN_PURCHASES);
    const creditNoteChanged =
      (this.draftCreditNote()?.trim() || null) !== (config.creditNote ?? null);

    if (applyAdjustmentsChanged) {
      changes.applyAdjustmentsInCheckout = this.draftApplyAdjustmentsInCheckout();
    }
    if (creditEnabledChanged) {
      changes.creditEnabled = this.draftCreditEnabled();
    }
    if (creditMinChanged) {
      changes.creditMinPurchases = this.draftCreditMinPurchases();
    }
    if (creditNoteChanged) {
      changes.creditNote = this.draftCreditNote()?.trim() || null;
    }
    const showStockChanged =
      this.draftShowStock() !== (config.showStock ?? false);
    if (showStockChanged) {
      changes.showStock = this.draftShowStock();
    }
    const hideSoldOutChanged =
      this.draftHideSoldOut() !== (config.hideSoldOut ?? false);
    if (hideSoldOutChanged) {
      changes.hideSoldOut = this.draftHideSoldOut();
    }
    const customerAccountsChanged =
      this.draftCustomerAccounts() !== (config.customerAccounts ?? false);
    if (customerAccountsChanged) {
      changes.customerAccounts = this.draftCustomerAccounts();
    }
    const emailVerificationChanged =
      this.draftCustomerEmailVerification() !== (config.customerEmailVerification ?? true);
    if (emailVerificationChanged) {
      changes.customerEmailVerification = this.draftCustomerEmailVerification();
    }
    const requireDocumentChanged =
      this.draftSignupRequireDocument() !== (config.customerSignupRequireDocument ?? false);
    if (requireDocumentChanged) {
      changes.customerSignupRequireDocument = this.draftSignupRequireDocument();
    }
    const requireAddressChanged =
      this.draftSignupRequireAddress() !== (config.customerSignupRequireAddress ?? false);
    if (requireAddressChanged) {
      changes.customerSignupRequireAddress = this.draftSignupRequireAddress();
    }
    const sortAlphabeticallyChanged =
      this.draftSortAlphabetically() !== (config.sortAlphabetically ?? false);
    if (sortAlphabeticallyChanged) {
      changes.sortAlphabetically = this.draftSortAlphabetically();
    }

    if (
      customerFieldsChanged ||
      deliveryEnabledChanged ||
      deliveryDaysChanged ||
      applyAdjustmentsChanged ||
      creditEnabledChanged ||
      creditMinChanged ||
      creditNoteChanged ||
      showStockChanged ||
      hideSoldOutChanged ||
      customerAccountsChanged ||
      emailVerificationChanged ||
      requireDocumentChanged ||
      requireAddressChanged ||
      sortAlphabeticallyChanged
    ) {
      changes.customerFields = this.draftCustomerFields();
    }

    return changes;
  }

  /**
   * @param withoutPremium true = en plan gratis, guardar quitando las opciones
   *   premium nuevas sin preguntar (botones del aviso y "Guardar y salir").
   */
  async saveAllChanges(withoutPremium = false) {
    // Plan gratis: las opciones premium se pueden probar en la vista previa,
    // pero NO se guardan. Al dar "Guardar" se abre el aviso con "Ver planes" y
    // "Guardar sin premium"; ambos guardan todo lo demás (nombre, vendedores
    // de WhatsApp, pagos, etc.) y el diseño vuelve a lo guardado.
    if (this.isFreePlan()) {
      const stripped = stripNewPremiumOptions(this.draftLook(), this.lastSyncedLook());
      if (stripped.removed.length > 0) {
        if (!withoutPremium) {
          this.premiumRemoved.set(stripped.removed);
          this.premiumPromptOpen.set(true);
          return;
        }
        this.draftLook.set(stripped.look);
        // Elegir un tema también cambia el color principal: se deshace igual.
        if (stripped.themeRemoved) {
          this.draftThemeColor.set(this.configStore.config()?.themeColor ?? '#10b981');
        }
        if (!this.hasUnsavedChanges()) return;
      }
    }
    const config = this.configStore.config();
    const changes = this.getChangedFields();

    // Track silent ops (country, currency, hours) so we can fall back to a
    // unified toast when `updatePartialConfig` doesn't run — its success
    // toast is the only one the other paths rely on, so without this the
    // user sees no feedback when they only change hours/currency/country.
    let didSilentOp = false;
    let hadSilentError = false;

    // 1. Country lives on tenants → separate call.
    // Persist the Spanish label as `tenants.country` so it renders directly
    // in the public catalog without needing client-side translation.
    const newCountryCode = this.draftCountryCode();
    if (config && newCountryCode && newCountryCode !== (config.countryCode ?? null)) {
      const country = findCountryByCode(newCountryCode);
      if (country) {
        didSilentOp = true;
        const beforeError = this.configStore.error();
        await this.configStore.saveTenantCountry(country.label, country.code);
        if (this.configStore.error() && this.configStore.error() !== beforeError) {
          hadSilentError = true;
        }
      }
    }

    // 2. Currency config lives on tenant_currency_config → separate call
    const currentCurrency = this.configStore.currencyConfig();
    const draftCurrency = this.draftCurrency();
    const currencyPatch: Partial<TenantCurrencyConfig> = {};
    (Object.keys(draftCurrency) as (keyof TenantCurrencyConfig)[]).forEach((key) => {
      if (draftCurrency[key] !== currentCurrency[key]) {
        (currencyPatch as Record<string, unknown>)[key] = draftCurrency[key];
      }
    });
    if (Object.keys(currencyPatch).length > 0) {
      didSilentOp = true;
      const beforeError = this.configStore.error();
      await this.configStore.saveCurrencyConfig(currencyPatch);
      if (this.configStore.error() && this.configStore.error() !== beforeError) {
        hadSilentError = true;
      }
    }

    // 3. Everything else goes through updateConfig (this one DOES toast on its own)
    if (Object.keys(changes).length > 0) {
      await this.configStore.updatePartialConfig(changes);
    }

    // 3b. Business hours live on tenant_business_hours (one row per day)
    if (this.hasUnsavedHours() && config?.tenantId) {
      didSilentOp = true;
      const week = this.draftBusinessHours();
      const result = await this.configService.upsertBusinessHours(
        config.tenantId,
        week
      );
      result.fold(
        () => {
          hadSilentError = true;
          toast.error('Error al guardar el horario');
        },
        () => {
          this.lastSyncedHours.set(week.map((d) => ({ ...d })));
        }
      );
    }

    // 3c. WhatsApp notification settings live on whatsapp_notification_settings
    //     → separate call. Only save when the drafts actually changed.
    const wn = this.lastSyncedWhatsappNotify();
    const whatsappNotifyChanged =
      this.draftNotifyOrderReceived() !== wn.orderReceived ||
      this.draftNotifyOrderCompleted() !== wn.orderCompleted ||
      (this.draftWhatsappNotifyNumber() ?? null) !== (wn.recipientNumber ?? null) ||
      (this.draftWhatsappNotifyNumber2() ?? null) !== (wn.recipientNumber2 ?? null);
    if (whatsappNotifyChanged && config?.tenantId) {
      didSilentOp = true;
      const next = {
        orderReceived: this.draftNotifyOrderReceived(),
        orderCompleted: this.draftNotifyOrderCompleted(),
        recipientNumber: this.draftWhatsappNotifyNumber(),
        recipientNumber2: this.draftWhatsappNotifyNumber2(),
      };
      const result = await this.configService.saveWhatsappNotifySettings(
        config.tenantId,
        next
      );
      result.fold(
        () => {
          hadSilentError = true;
          toast.error('Error al guardar las notificaciones de WhatsApp');
        },
        () => this.lastSyncedWhatsappNotify.set(next)
      );
    }

    // Opciones nuevas de diseño → design.look (jsonb ya existente en prod).
    if (this.lookChanged() && config?.tenantId) {
      didSilentOp = true;
      const look = this.draftLook();
      const result = await this.designProductsService.saveLook(Number(config.tenantId), look);
      result.fold(
        () => {
          hadSilentError = true;
          toast.error('Error al guardar el diseño');
        },
        () => this.lastSyncedLook.set({ ...look })
      );
    }

    // Meta Conversions API token (lives on meta_capi_credentials, separate table)
    if (this.metaCapiChanged() && config?.tenantId) {
      didSilentOp = true;
      const testCode = this.draftMetaCapiTestCode()?.trim() || null;
      const result = await this.configService.saveMetaCapi(config.tenantId, {
        accessToken: this.draftMetaCapiToken().trim() || null,
        testEventCode: testCode,
        enabled: true,
      });
      result.fold(
        () => {
          hadSilentError = true;
          toast.error('Error al guardar la Conversions API de Meta');
        },
        () => {
          this.lastSyncedMetaCapi.set({
            configured: true,
            testEventCode: testCode,
            enabled: true,
          });
          this.draftMetaCapiToken.set('');
        }
      );
    }

    // Surface a single success toast when only silent ops ran. When
    // `updatePartialConfig` ran we let its own toast speak, since duplicating
    // it would be noisy.
    if (didSilentOp && !hadSilentError && Object.keys(changes).length === 0) {
      toast.success('Catálogo actualizado correctamente');
    }

    // 4. Refresh the TenantCurrencyStore cache + localStorage so every
    //    admin view (home, orders, create order, etc.) picks up the new
    //    currency without a reload. Skipped when there was no meaningful
    //    currency/country change, since localStorage already has the
    //    current values.
    const tenantId = config?.tenantId;
    if (tenantId) {
      const cc = this.configStore.currencyConfig();
      const finalCode = this.draftCurrencyCode();
      this.tenantCurrency.setCurrency(tenantId, {
        localCode: cc.productCurrency,
        localSymbol: cc.currencySymbol,
        displayCode: cc.displayCurrency,
        showDualCurrency: cc.showDualCurrency,
        countryCode: finalCode,
      });
    }

  }

  // --- Cambio de slug: flujo propio, fuera de "Guardar cambios" ---
  // La dirección redirige el admin al subdominio nuevo al aplicarse, así
  // que tiene su botón y confirmación aparte en vez del guardado unificado.

  public readonly isChangingSlug = signal(false);

  public readonly canSubmitSlug = computed(
    () =>
      this.isSlugDirty() &&
      !this.slugFormatError() &&
      this.isOwner() &&
      this.slugChangesRemaining() > 0 &&
      !this.isChangingSlug()
  );

  public confirmSlugChange(): void {
    if (!this.canSubmitSlug()) return;
    const remaining = this.slugChangesRemaining();
    this.confirmDialogService
      .info({
        headerLabel: 'Cambiar la dirección del catálogo',
        contentLabel:
          `Tu catálogo pasará a ${this.draftSlug()}.catalogohoy.com. ` +
          'Los enlaces y códigos QR con la dirección anterior dejarán de funcionar. ' +
          (remaining === 1
            ? 'Este es tu último cambio disponible del mes.'
            : `Te quedan ${remaining} cambios este mes.`),
        acceptLabel: 'Cambiar dirección',
        rejectLabel: 'Cancelar',
        closable: true,
        dismissableMask: true,
      })
      .subscribe((result) => {
        result.fold(
          () => undefined,
          () => this.changeSlug()
        );
      });
  }

  private async changeSlug(): Promise<void> {
    const tenantId = this.configStore.config()?.tenantId;
    if (!tenantId) return;

    this.isChangingSlug.set(true);
    const result = await this.configService.changeTenantSlug(
      tenantId,
      this.draftSlug()
    );
    result.fold(
      (err) => {
        this.isChangingSlug.set(false);
        toast.error(
          SLUG_ERROR_MESSAGES[err.message] ??
            'No se pudo cambiar la dirección del catálogo.'
        );
        // Refresca el contador por si el error fue limit_reached.
        this.loadSlugChanges(tenantId);
      },
      ({ slug }) => {
        // isChangingSlug queda en true a propósito: el spinner del botón
        // cubre la espera hasta el redirect.
        toast.success('Dirección actualizada. Te llevamos a tu nueva URL…');
        setTimeout(() => this.redirectToNewSlug(slug), 1200);
      }
    );
  }

  private draftCurrencyCode(): string | null {
    return this.draftCountryCode() ?? this.configStore.config()?.countryCode ?? null;
  }

  showUnsavedChangesDialog(): Observable<boolean> {
    return new Observable<boolean>((subscriber) => {
      let resolved = false;
      const resolve = (value: boolean) => {
        if (resolved) return;
        resolved = true;
        subscriber.next(value);
        subscriber.complete();
      };

      this.confirmDialogService
        .info({
          headerLabel: 'Cambios sin guardar',
          contentLabel: 'Tienes cambios sin guardar. ¿Deseas guardarlos antes de salir?',
          acceptLabel: 'Guardar y salir',
          rejectLabel: 'Descartar y salir',
          rejectSeverity: 'danger',
          closable: true,
          dismissableMask: false,
          onClose: () => resolve(false),
        })
        .subscribe((result) => {
          result.fold(
            () => resolve(true),
            async () => {
              await this.saveAllChanges(true);
              resolve(true);
            }
          );
        });
    });
  }

  // --- Template Section ---
  selectTemplate(template: CatalogTemplate) {
    this.draftTemplate.set(template);
  }

  // --- Design Section ---
  onLogoUrlChange(url: string | string[]) {
    if (typeof url === 'string') {
      this.configStore.updateLogoUrl(url);
    }
  }

  onBannerUrlChange(url: string | string[]) {
    if (typeof url === 'string') {
      this.configStore.updateBannerUrl(url);
    }
  }

  removeLogo() {
    this.configStore.updateLogoUrl('');
  }

  removeBanner() {
    this.configStore.updateBannerUrl('');
  }

  // --- Theme Color ---
  selectThemeColor(color: string) {
    this.draftThemeColor.set(color);
  }

  // --- Payment Methods ---
  async addPaymentMethod() {
    const name = this.newMethodName().trim();
    if (!name || this.isAddingMethod()) return;
    const missing = missingRequiredPaymentFields(
      this.fieldsFor(name),
      this.newMethodDetails()
    );
    this.newMethodMissing.set(missing.map((f) => f.key));
    if (missing.length) return;
    this.isAddingMethod.set(true);
    await this.configStore.addPaymentMethod(
      name,
      this.newMethodIcon(),
      withCustomPaymentFields(this.newMethodDetails(), this.newMethodCustom())
    );
    this.newMethodCustom.set([]);
    this.newMethodName.set('');
    this.newMethodIcon.set('wallet');
    this.newMethodDetails.set({});
    this.isAddingMethod.set(false);
  }

  /** Setea un campo de los datos del método que se está por crear. */
  public setNewMethodDetailField(key: string, value: string): void {
    this.newMethodDetails.update((d) => ({ ...d, [key]: value }));
    if (value?.trim()) {
      this.newMethodMissing.update((m) => m.filter((k) => k !== key));
    }
  }

  toggleMethodActive(id: number, isActive: boolean) {
    this.configStore.togglePaymentMethodActive(id, isActive);
  }

  deleteMethod(id: number, name: string) {
    this.confirmDialogService
      .warning({
        headerLabel: '¿Eliminar método de pago?',
        contentLabel: `¿Estás seguro de eliminar "${name}"? Esta acción no se puede deshacer.`,
        acceptLabel: 'Eliminar',
        rejectLabel: 'Cancelar',
      })
      .subscribe((result) => {
        result.fold(
          () => {},
          () => this.configStore.removePaymentMethod(id)
        );
      });
  }

  // --- Datos del método (banco, cuenta, etc.) ---
  /** Id del método cuyo form de datos está abierto (null = ninguno). */
  public readonly expandedMethodId = signal<number | null>(null);
  /** Borrador de los datos que se están editando. */
  public readonly detailsDraft = signal<Record<string, string>>({});

  /** Campos configurables de un método según su nombre (tipo inferido). Para
   *  transferencia, el país de la tienda cambia el set de campos y cuáles son
   *  obligatorios (ver TRANSFER_FIELDS_BY_COUNTRY). */
  public fieldsFor(name: string): PaymentFieldDef[] {
    return paymentMethodFields(name, this.draftCountryCode());
  }

  /** Transferencia: sus campos dependen del país de la tienda. */
  public isTransferMethod(name: string): boolean {
    return detectPaymentMethodType(name) === 'transferencia';
  }

  /** Nombre del país de la tienda (para el aviso del form de transferencia). */
  public readonly storeCountryLabel = computed(
    () => findCountryByCode(this.draftCountryCode())?.label ?? null
  );

  /** Claves de los campos obligatorios que quedaron vacíos en el último
   *  intento de guardar (form "Datos" de un método existente). */
  public readonly detailsMissing = signal<string[]>([]);
  /** Ídem para el form de "Agregar método". */
  public readonly newMethodMissing = signal<string[]>([]);

  /** Abre/cierra el form de datos de un método (precarga el borrador). */
  public toggleMethodDetails(method: PaymentMethodEntity): void {
    if (this.expandedMethodId() === method.id) {
      this.expandedMethodId.set(null);
      return;
    }
    this.detailsDraft.set({ ...(method.details ?? {}) });
    this.detailsName.set(method.name);
    this.customDraft.set(customPaymentFields(method.details));
    this.detailsMissing.set([]);
    this.expandedMethodId.set(method.id);
  }

  public setDetailField(key: string, value: string): void {
    this.detailsDraft.update((d) => ({ ...d, [key]: value }));
    if (value?.trim()) {
      this.detailsMissing.update((m) => m.filter((k) => k !== key));
    }
  }

  public saveMethodDetails(method: PaymentMethodEntity): void {
    const name = this.detailsName().trim() || method.name;
    const missing = missingRequiredPaymentFields(
      this.fieldsFor(name),
      this.detailsDraft()
    );
    this.detailsMissing.set(missing.map((f) => f.key));
    if (missing.length) return;
    this.configStore.savePaymentMethodDetails(
      method.id,
      withCustomPaymentFields(this.detailsDraft(), this.customDraft()),
      name
    );
    this.expandedMethodId.set(null);
  }

  // --- Nombre editable y campos propios del método ---
  /** Nombre del método en edición (form "Datos"): se puede renombrar sin
   *  borrarlo. Los campos sugeridos se adaptan al nombre nuevo. */
  public readonly detailsName = signal('');
  /** Campos propios (nombre + valor) del método en edición. */
  public readonly customDraft = signal<CustomPaymentField[]>([]);
  /** Campos propios del método que se está por crear. */
  public readonly newMethodCustom = signal<CustomPaymentField[]>([]);

  public addCustomField(target: 'edit' | 'new'): void {
    const sig = target === 'edit' ? this.customDraft : this.newMethodCustom;
    sig.update((l) => [...l, { label: '', value: '' }]);
  }

  public setCustomField(
    target: 'edit' | 'new',
    index: number,
    prop: 'label' | 'value',
    value: string
  ): void {
    const sig = target === 'edit' ? this.customDraft : this.newMethodCustom;
    sig.update((l) => l.map((f, i) => (i === index ? { ...f, [prop]: value ?? '' } : f)));
  }

  public removeCustomField(target: 'edit' | 'new', index: number): void {
    const sig = target === 'edit' ? this.customDraft : this.newMethodCustom;
    sig.update((l) => l.filter((_, i) => i !== index));
  }

  // --- Ajuste por método de pago (descuento/recargo que se aplica al elegir
  //     este método al crear una orden). Se guarda dentro de `details` bajo
  //     claves reservadas `__adjust*`: no requiere migración y el checkout solo
  //     renderiza los campos conocidos (paymentMethodFields), así que estas
  //     claves nunca se le muestran al cliente. ---
  public readonly adjustTypeOptions = [
    { label: 'Ninguno', value: 'none' },
    { label: 'Descuento', value: 'discount' },
    { label: 'Cargo adicional', value: 'surcharge' },
  ];
  public readonly adjustModeOptions = [
    { label: 'Porcentaje (%)', value: 'percent' },
    { label: 'Monto fijo', value: 'fixed' },
  ];

  public adjType(): string {
    return this.detailsDraft()['__adjustType'] || 'none';
  }
  public setAdjType(v: string): void {
    this.setDetailField('__adjustType', v);
  }
  public adjMode(): string {
    return this.detailsDraft()['__adjustMode'] || 'percent';
  }
  public setAdjMode(v: string): void {
    this.setDetailField('__adjustMode', v);
  }
  public adjValue(): string {
    return this.detailsDraft()['__adjustValue'] ?? '';
  }
  public setAdjValue(v: string): void {
    // Tolerá coma decimal (norma en LatAm/VE): "5,5" → "5.5".
    this.setDetailField(
      '__adjustValue',
      v == null ? '' : String(v).replace(',', '.')
    );
  }
  /** Default: visible al cliente (un descuento se muestra en la factura). */
  public adjVisible(): boolean {
    return this.detailsDraft()['__adjustVisible'] !== '0';
  }
  public setAdjVisible(v: boolean): void {
    this.setDetailField('__adjustVisible', v ? '1' : '0');
  }

  /** Chip resumen del ajuste de un método (para la fila colapsada). */
  public adjustBadge(
    method: PaymentMethodEntity
  ): { label: string; kind: 'good' | 'warn' } | null {
    const d = method.details ?? {};
    const type = d['__adjustType'];
    const value = Number(String(d['__adjustValue'] ?? '').replace(',', '.'));
    if (!type || type === 'none' || !value) return null;
    const amount =
      (d['__adjustMode'] || 'percent') === 'percent' ? `${value}%` : `${value}`;
    return type === 'discount'
      ? { label: `Descuento ${amount}`, kind: 'good' }
      : { label: `Cargo adicional ${amount}`, kind: 'warn' };
  }

  // --- WhatsApp Section ---
  addWhatsappButton() {
    const current = this.draftWhatsappButtons();
    if (current.length >= 3) return;
    this.draftWhatsappButtons.set([...current, { name: '', number: '' }]);
  }

  removeWhatsappButton(index: number) {
    const current = this.draftWhatsappButtons();
    this.draftWhatsappButtons.set(current.filter((_, i) => i !== index));
  }

  updateButtonName(index: number, name: string) {
    const current = this.draftWhatsappButtons();
    const updated = current.map((b, i) => (i === index ? { ...b, name } : b));
    this.draftWhatsappButtons.set(updated);
  }

  updateButtonNumber(index: number, number: string) {
    const current = this.draftWhatsappButtons();
    const updated = current.map((b, i) =>
      i === index ? { ...b, number } : b
    );
    this.draftWhatsappButtons.set(updated);
  }

  // --- Shipping (Envío) Section ---
  addShippingMethod() {
    const current = this.draftShippingMethods();
    const method = createDefaultShippingMethod(current.length);
    // First method added becomes the default.
    if (current.length === 0) method.isDefault = true;
    this.draftShippingMethods.set([...current, method]);
  }

  removeShippingMethod(id: string) {
    const current = this.draftShippingMethods();
    const wasDefault = current.find((m) => m.id === id)?.isDefault;
    let next = current
      .filter((m) => m.id !== id)
      .map((m, i) => ({ ...m, position: i }));
    // If we removed the default, promote the first remaining active method.
    if (wasDefault && next.length && !next.some((m) => m.isDefault)) {
      next = next.map((m, i) => ({ ...m, isDefault: i === 0 }));
    }
    this.draftShippingMethods.set(next);
  }

  updateShippingMethodField<K extends keyof ShippingMethod>(
    id: string,
    key: K,
    value: ShippingMethod[K]
  ) {
    this.draftShippingMethods.set(
      this.draftShippingMethods().map((m) =>
        m.id === id ? { ...m, [key]: value } : m
      )
    );
  }

  /** Coerce the raw number-input string into a finite number (or 0/null). */
  updateShippingMethodNumber(
    id: string,
    key: 'fee' | 'lat' | 'lng',
    raw: string | number | null
  ) {
    const n = raw === '' || raw === null ? null : Number(raw);
    const value = n != null && Number.isFinite(n) ? n : key === 'fee' ? 0 : null;
    this.updateShippingMethodField(id, key, value as ShippingMethod[typeof key]);
  }

  setDefaultShippingMethod(id: string) {
    this.draftShippingMethods.set(
      this.draftShippingMethods().map((m) => ({ ...m, isDefault: m.id === id }))
    );
  }

  moveShippingMethod(id: string, dir: -1 | 1) {
    const current = [...this.draftShippingMethods()];
    const i = current.findIndex((m) => m.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= current.length) return;
    [current[i], current[j]] = [current[j], current[i]];
    this.draftShippingMethods.set(current.map((m, idx) => ({ ...m, position: idx })));
  }

  // --- Customer fields config ---
  updateCustomerField(
    field: keyof CustomerFieldsConfig,
    key: 'visible' | 'required',
    value: boolean
  ) {
    const current = this.draftCustomerFields();
    // `document` no existe en catálogos viejos: se parte de oculto/opcional.
    const prev = current[field] ?? { visible: false, required: false };
    const next = { ...current, [field]: { ...prev, [key]: value } };
    // A field that's hidden can't be required.
    if (key === 'visible' && !value) next[field] = { ...next[field]!, required: false };
    this.draftCustomerFields.set(next);
  }

  // --- Social Links Section ---
  updateSocialLinkUrl(network: keyof SocialLinks, url: string) {
    const current = this.draftSocialLinks();
    this.draftSocialLinks.set({ ...current, [network]: { ...current[network], url } });
  }

  updateSocialLinkVisible(network: keyof SocialLinks, visible: boolean) {
    const current = this.draftSocialLinks();
    this.draftSocialLinks.set({ ...current, [network]: { ...current[network], visible } });
  }

  // --- Behavior Section ---
  onToggleOrders(enabled: boolean) {
    this.configStore.updateIsAcceptingOrders(enabled);
  }

  resetWhatsappMessage() {
    this.draftWhatsappOrderMessage.set(null);
  }

  insertVariable(variable: string) {
    const current = this.draftWhatsappOrderMessage() ?? this.defaultWhatsappMessage;
    const textarea = this.whatsappMessageTextarea()?.nativeElement as
      | HTMLTextAreaElement
      | undefined;

    if (textarea) {
      const start = textarea.selectionStart ?? current.length;
      const end = textarea.selectionEnd ?? current.length;
      const updated =
        current.slice(0, start) + variable + current.slice(end);
      this.draftWhatsappOrderMessage.set(updated);

      // Restore cursor right after the inserted variable
      requestAnimationFrame(() => {
        const pos = start + variable.length;
        textarea.focus();
        textarea.setSelectionRange(pos, pos);
      });
    } else {
      this.draftWhatsappOrderMessage.set(current + variable);
    }
  }

  get whatsappMessageLength(): number {
    return (
      this.draftWhatsappOrderMessage() ?? this.defaultWhatsappMessage
    ).length;
  }

  // --- Mobile ---
  openMockup() {
    this.isMockupOpen.set(true);
  }

  closeMockup() {
    this.isMockupOpen.set(false);
  }

  isSavingSection(section: string): boolean {
    return (
      this.configStore.isSaving() &&
      this.configStore.savingSection() === section
    );
  }
}
