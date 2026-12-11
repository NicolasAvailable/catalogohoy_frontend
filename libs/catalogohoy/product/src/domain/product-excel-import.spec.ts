import { normalizeImportedRow, parseExcelImageUrls } from './product-excel-format';

describe('parseExcelImageUrls', () => {
  it('separa por | y deja solo URLs http(s)', () => {
    expect(
      parseExcelImageUrls(
        'https://cdn.catalogohoy.com/a.webp | https://x.com/b.jpg | foto.jpg'
      )
    ).toEqual(['https://cdn.catalogohoy.com/a.webp', 'https://x.com/b.jpg']);
  });

  it('acepta saltos de línea y comas entre URLs, sin duplicados', () => {
    expect(
      parseExcelImageUrls(
        'https://a.com/1.png,https://a.com/2.png\nhttps://a.com/1.png'
      )
    ).toEqual(['https://a.com/1.png', 'https://a.com/2.png']);
  });

  it('celda vacía o sin URLs → []', () => {
    expect(parseExcelImageUrls('')).toEqual([]);
    expect(parseExcelImageUrls(undefined)).toEqual([]);
    expect(parseExcelImageUrls('sin foto')).toEqual([]);
  });
});

describe('normalizeImportedRow (PDF de orden convertido a Excel)', () => {
  const row = (name: string, sku: string | null = null) => ({ name, sku, price: 1 });

  it('saca el "SKU: X" del nombre y lo pone en su columna', () => {
    expect(normalizeImportedRow(row('CORONA DORADA BISELADA JAGUAR R/RAYO 38T\nSKU: FOX-136'))).toEqual(
      row('CORONA DORADA BISELADA JAGUAR R/RAYO 38T', 'FOX-136')
    );
  });

  it('no pisa un sku que ya venía en su columna y descarta la línea de talla', () => {
    expect(normalizeImportedRow(row('A-FRANELAS\nTalla XL\nSKU: X-1', 'MF-F001'))).toEqual(
      row('A-FRANELAS', 'MF-F001')
    );
  });

  it('una fila que es solo "SKU: …" o "Talla …" es un fragmento → null', () => {
    expect(normalizeImportedRow(row('SKU: MF-F001'))).toBeNull();
    expect(normalizeImportedRow(row('Talla L'))).toBeNull();
  });

  it('nombres normales no cambian (misma referencia)', () => {
    const r = row('BUJIAS IRIDIUM NGK*', 'NGK-1');
    expect(normalizeImportedRow(r)).toBe(r);
    const t = row('Tallarines Talla Única');
    expect(normalizeImportedRow(t)).toBe(t);
  });
});
