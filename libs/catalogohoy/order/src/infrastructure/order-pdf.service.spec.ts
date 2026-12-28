import { TestBed } from '@angular/core/testing';
import {
  EcommerceConfigStore,
  TenantCurrencyStore,
} from '@catalogohoy/ecommerce-config';
import { TenantStore } from '@catalogohoy/tenant';
import { Order } from '../domain';
import { OrderPdfService } from './order-pdf.service';
import { OrderService } from './order.service';

// Los barrels arrastran vistas y ESM que Jest no transforma; acá solo hacen
// falta los tokens de inyección.
jest.mock('@catalogohoy/core', () => ({ isNativeApp: () => false }));
jest.mock('@catalogohoy/ecommerce-config', () => ({
  EcommerceConfigStore: class {},
  TenantCurrencyStore: class {},
  NO_CURRENCY_SYMBOL: '\u200B',
}));
jest.mock('@catalogohoy/tenant', () => ({ TenantStore: class {} }));
jest.mock('./order.service', () => ({ OrderService: class {} }));

const order = {
  id: 1,
  orderNumber: 1100,
  name: 'Cliente Prueba',
  phone: '+58 4120000000',
  nit: 'V-12345678',
  email: 'cliente@test.com',
  shippingAddress: 'Local 3',
  products: [],
  status: 'pending',
  tenantId: 1,
  totalUsd: 10,
  totalBs: 0,
  createdAt: '2026-12-27T12:00:00Z',
  updatedAt: '2026-12-27T12:00:00Z',
} as unknown as Order;

const readBlob = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob, 'latin1');
  });

describe('OrderPdfService: datos del cliente', () => {
  let config: unknown;
  let customerFields: unknown;
  const loadConfig = jest.fn(async () => {
    config = { name: 'Mi tienda', logo: null, customerFields };
  });

  /** Genera el PDF y devuelve la posición de cada texto que contiene. */
  const render = async (o: Order = order) => {
    const res = await TestBed.inject(OrderPdfService).download(o, undefined, {
      as: 'blob',
    });
    const raw = await readBlob((res as { blob: Blob }).blob);
    const texts = [...raw.matchAll(/([\d.]+) ([\d.]+) Td\s*\((.*?)\) Tj/g)].map(
      ([, x, y, text]) => ({ x: Number(x), y: Number(y), text })
    );
    return (part: string) => texts.find((t) => t.text.includes(part));
  };

  beforeEach(() => {
    // La config arranca vacía, como al entrar directo a /orders.
    config = null;
    loadConfig.mockClear();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: EcommerceConfigStore,
          useValue: { config: () => config, loadConfig },
        },
        {
          provide: TenantStore,
          useValue: { getTenantIdAsync: async () => 1, tenantName: () => '' },
        },
        {
          provide: TenantCurrencyStore,
          useValue: {
            load: async () => undefined,
            showDualCurrency: () => false,
            displaySymbol: () => '$',
            isVenezuela: () => true,
          },
        },
        { provide: OrderService, useValue: { clientOrderOrdinal: async () => 1 } },
      ],
    });
  });

  it('pone la dirección del cliente bajo el nombre del negocio, a la izquierda', async () => {
    customerFields = { address: { visible: true, required: true } };
    const find = await render();
    const store = find('Mi tienda');
    const address = find('n del cliente: Local 3');
    expect(loadConfig).toHaveBeenCalledWith('1');
    expect(address?.x).toBe(store?.x);
    // En PDF la Y crece hacia arriba: más abajo = menor.
    expect(address?.y).toBeLessThan(store?.y as number);
    expect(find('dula/RIF: V-12345678')?.x).toBeGreaterThan(store?.x as number);
    expect(find('cliente@test.com')).toBeUndefined();
  });

  it('muestra el correo solo si el catálogo lo tiene activo', async () => {
    customerFields = { email: { visible: true, required: false } };
    const find = await render();
    expect(find('cliente@test.com')).toBeDefined();
    expect(find('n del cliente')).toBeUndefined();
  });

  it('una dirección larga baja de línea y no pisa el monto', async () => {
    customerFields = { address: { visible: true, required: true } };
    const shortY = (await render())('Orden #1100')?.y as number;
    const long = await render({
      ...order,
      shippingAddress: 'Avenida Principal '.repeat(14).trim(),
    });
    // El bloque crece varias líneas y empuja el monto hacia abajo.
    expect(long('Orden #1100')?.y).toBeLessThan(shortY - 40);
  });
});
