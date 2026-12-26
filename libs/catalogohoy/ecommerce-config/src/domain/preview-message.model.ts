import { PaymentProofConfig } from './payment-proof.model';
import {
  CatalogTemplate,
  PaymentMethodEntity,
  SocialLinks,
} from './ecommerce-config.model';

export interface PreviewMessage {
  type: 'PREVIEW_UPDATE' | 'PREVIEW_ENTER' | 'PREVIEW_EXIT';
  payload: Partial<{
    name: string;
    logo: string | null;
    banner: string | null;
    themeColor: string;
    /** Opciones de diseño en vivo (CAT-103). */
    look: Record<string, unknown> | null;
    showDesignSection: boolean;
    showCategoriesSection: boolean;
    showStock: boolean;
    /** Registro de clientes (CAT-239): muestra "Mi cuenta" en la vista previa. */
    customerAccounts?: boolean;
    sortAlphabetically: boolean;
    /** CAT-192: comprobante de pago en el checkout. */
    paymentProof: PaymentProofConfig;
    socialLinks: SocialLinks;
    template: CatalogTemplate;
    currencySymbol: string;
    /** Métodos de pago activos (con sus datos) para reflejar el checkout live. */
    paymentMethods: PaymentMethodEntity[];
  }>;
  source: 'catalogohoy-admin';
}
