jest.mock('./order.service', () => ({ OrderService: class {} }));

import { Injector, runInInjectionContext } from '@angular/core';
import { E } from '@shared/domain';
import * as XLSX from 'xlsx';
import { Order } from '../domain';
import { OrderExcelService } from './order-excel.service';
import { OrderService } from './order.service';

const getProductPhotos = jest.fn();

function createService(): OrderExcelService {
  const injector = Injector.create({
    providers: [{ provide: OrderService, useValue: { getProductPhotos } }],
  });
  return runInInjectionContext(injector, () => new OrderExcelService());
}

/** Construye un File .xlsx en memoria desde una matriz (array of arrays). */
function makeFile(aoa: unknown[][]): File {
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Hoja1');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as Uint8Array;
  return new File([buf as unknown as BlobPart], 'pedido.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

describe('OrderExcelService.parseOrderExcel', () => {
  const service = createService();

  it('detecta el encabezado tras el preámbulo, mapea columnas y toma solo PEDIDO>0', async () => {
    const aoa = [
      ['LISTA DE PRECIOS SOLO PARA PAGOS EN $$', '', '', ''],
      ['CLIENTE: Juan Pérez', '', 'TELF: 04141234567', ''],
      ['COD', 'DESCRIPCION', 'PRECIO DE VENTA $$', 'PEDIDO'],
      ['FOX-001', 'ACEITE 20W-50', 8.1, 3],
      ['FOX-002', 'FILTRO', 2.5, ''], // sin pedido → se ignora
      ['FOX-003', 'BUJIA', '1,5', '2'], // coma decimal + cantidad string
    ];
    const result = await service.parseOrderExcel(makeFile(aoa));
    const parsed = result.fold(
      () => null,
      (r) => r
    );
    expect(parsed).not.toBeNull();
    expect(parsed!.lines).toEqual([
      { sku: 'FOX-001', name: 'ACEITE 20W-50', price: 8.1, quantity: 3 },
      { sku: 'FOX-003', name: 'BUJIA', price: 1.5, quantity: 2 },
    ]);
    expect(parsed!.client.name).toBe('Juan Pérez');
    expect(parsed!.client.phone).toBe('04141234567');
    expect(parsed!.totalRows).toBe(3);
  });

  it('descarta los placeholders del cliente ("Por favor, rellene")', async () => {
    const aoa = [
      ['CLIENTE: Por favor, rellene', 'TELF: Por favor, rellene'],
      ['Producto', 'Precio', 'Cantidad'],
      ['Item A', 5, 1],
    ];
    const parsed = (await service.parseOrderExcel(makeFile(aoa))).fold(
      () => null,
      (r) => r
    );
    expect(parsed).not.toBeNull();
    expect(parsed!.client.name).toBeUndefined();
    expect(parsed!.client.phone).toBeUndefined();
    expect(parsed!.lines.length).toBe(1);
  });

  it('Left si no hay ninguna línea con cantidad > 0', async () => {
    const aoa = [
      ['COD', 'DESCRIPCION', 'PRECIO', 'PEDIDO'],
      ['A', 'X', 5, 0],
      ['B', 'Y', 3, ''],
    ];
    const result = await service.parseOrderExcel(makeFile(aoa));
    expect(result.isLeft()).toBe(true);
  });

  it('Left si no encuentra columna de producto y de cantidad', async () => {
    const aoa = [
      ['Foo', 'Bar'],
      ['a', 'b'],
    ];
    const result = await service.parseOrderExcel(makeFile(aoa));
    expect(result.isLeft()).toBe(true);
  });

  it('parsea precios con separador de miles de cualquier locale', async () => {
    const aoa = [
      ['Producto', 'Precio', 'Pedido'],
      ['A', '1.234,56', 1], // VE/ES: punto=miles, coma=decimal
      ['B', '1,234.56', 1], // US
      ['C', '45.000', 1], // COP: cuarenta y cinco mil
      ['D', '1,5', 1], // simple con coma
    ];
    const parsed = (await service.parseOrderExcel(makeFile(aoa))).fold(
      () => null,
      (r) => r
    );
    expect(parsed!.lines.map((l) => l.price)).toEqual([
      1234.56, 1234.56, 45000, 1.5,
    ]);
  });

  it('prioriza la columna PEDIDO sobre CANTIDAD (stock)', async () => {
    const aoa = [
      ['COD', 'DESCRIPCION', 'CANTIDAD', 'PRECIO', 'PEDIDO'],
      ['X-1', 'ITEM', 999, 10, 4], // CANTIDAD(stock)=999, PEDIDO=4
    ];
    const parsed = (await service.parseOrderExcel(makeFile(aoa))).fold(
      () => null,
      (r) => r
    );
    expect(parsed!.lines[0].quantity).toBe(4); // no 999
  });

  it('captura el cliente cuando etiqueta y valor están en celdas separadas', async () => {
    const aoa = [
      ['CLIENTE', 'Juan Pérez', '', ''],
      ['TELF', '04141234567', '', ''],
      ['Producto', 'Precio', 'Cantidad', ''],
      ['Item A', 5, 1, ''],
    ];
    const parsed = (await service.parseOrderExcel(makeFile(aoa))).fold(
      () => null,
      (r) => r
    );
    expect(parsed!.client.name).toBe('Juan Pérez');
    expect(parsed!.client.phone).toBe('04141234567');
  });

  it('mapea la columna de precio principal, no la de descuento/contado', async () => {
    const aoa = [
      [
        'COD',
        'DESCRIPCION',
        'PRECIO DE VENTA $$',
        'PEDIDO',
        'PAGO AL CONTADO 5% DCSTO',
      ],
      ['FOX-1', 'ITEM', 10, 1, 9.5],
    ];
    const parsed = (await service.parseOrderExcel(makeFile(aoa))).fold(
      () => null,
      (r) => r
    );
    expect(parsed!.lines[0].price).toBe(10); // no 9.5
  });
});

describe('OrderExcelService.exportOrders (imágenes)', () => {
  const line = (over: Record<string, unknown>) => ({
    productId: '4903',
    name: 'Bujías Iridium NGK (Juego x4)',
    sku: 'MH-NGK-IR4',
    price: 18,
    quantity: 1,
    total: 18,
    ...over,
  });
  const order = (id: number, products: unknown[]) =>
    ({
      id,
      orderNumber: id,
      name: 'Nicolas Prueba',
      phone: '',
      status: 'pending',
      createdAt: '2026-12-09T19:28:18Z',
      totalUsd: 18,
      totalBs: 0,
      products,
    } as unknown as Order);

  let written: XLSX.WorkBook | null;
  beforeEach(() => {
    written = null;
    jest.spyOn(XLSX, 'writeFile').mockImplementation((wb) => {
      written = wb;
    });
    getProductPhotos.mockReset();
  });
  afterEach(() => jest.restoreAllMocks());

  const sheet = (name: string) =>
    XLSX.utils.sheet_to_json<Record<string, unknown>>(written!.Sheets[name]);

  it('lleva el link de la imagen por producto (snapshot o foto actual del catálogo)', async () => {
    getProductPhotos.mockResolvedValue(
      E.right(
        new Map([['4905', 'https://cdn.catalogohoy.com/multimedia/tps.jpeg']])
      )
    );
    const service = createService();
    const orders = [
      order(10, [
        line({ photo: 'https://cdn.catalogohoy.com/multimedia/ngk.jpeg' }),
        line({
          productId: '4905',
          name: 'Sensor TPS',
          sku: 'MH-TPS',
          photo: '',
        }),
      ]),
      order(9, [
        line({ photo: 'https://cdn.catalogohoy.com/multimedia/ngk.jpeg' }),
        line({
          productId: '__custom__',
          isCustom: true,
          name: 'Envío especial',
          sku: null,
        }),
      ]),
    ];

    const res = await service.exportOrders(orders, '$');
    expect(res.isRight()).toBe(true);
    expect(written!.SheetNames).toEqual(['Órdenes', 'Detalle', 'Productos']);
    // Solo se consulta el catálogo para la línea sin foto.
    expect(getProductPhotos).toHaveBeenCalledWith(['4905']);

    const detail = sheet('Detalle');
    expect(detail.map((r) => r['Imagen'])).toEqual([
      'https://cdn.catalogohoy.com/multimedia/ngk.jpeg',
      'https://cdn.catalogohoy.com/multimedia/tps.jpeg',
      'https://cdn.catalogohoy.com/multimedia/ngk.jpeg',
      '', // línea manual sin foto → vacío
    ]);
    // La celda es un link clickeable.
    expect(written!.Sheets['Detalle']['K2'].l?.Target).toBe(
      'https://cdn.catalogohoy.com/multimedia/ngk.jpeg'
    );

    // Hoja importable: un producto por fila, columnas del importador.
    expect(sheet('Productos')).toEqual([
      {
        nombre: 'Bujías Iridium NGK (Juego x4)',
        precio: 18,
        sku: 'MH-NGK-IR4',
        imagenes: 'https://cdn.catalogohoy.com/multimedia/ngk.jpeg',
      },
      {
        nombre: 'Sensor TPS',
        precio: 18,
        sku: 'MH-TPS',
        imagenes: 'https://cdn.catalogohoy.com/multimedia/tps.jpeg',
      },
      { nombre: 'Envío especial', precio: 18, sku: '', imagenes: '' },
    ]);
  });

  it('si falla la consulta del catálogo igual exporta con las fotos de la orden', async () => {
    getProductPhotos.mockResolvedValue(E.left(new Error('boom')));
    const service = createService();
    const res = await service.exportOrders(
      [order(1, [line({ photo: '' })])],
      '$'
    );
    expect(res.isRight()).toBe(true);
    expect(sheet('Detalle')[0]['Imagen']).toBe('');
  });
});
