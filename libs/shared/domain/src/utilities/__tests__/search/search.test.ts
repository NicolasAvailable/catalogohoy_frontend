import { matchesSearch, normalizeSearchText, searchPatterns } from '../../search/search';

const matches = (term: string, text: string) =>
  searchPatterns(term).every((p) => new RegExp(p, 'i').test(text));

describe('search', () => {
  it('normaliza acentos, s/z/c y b/v', () => {
    expect(normalizeSearchText('Carcaza Café Cerveza')).toBe('carcasa cafe serbesa');
  });

  it('encuentra variantes de escritura', () => {
    expect(matches('carcasa', 'CARCAZA TACOMETRO CG150-M')).toBe(true);
    expect(matches('cafe', 'Café Incasa 100gr')).toBe(true);
    expect(matches('faro carcasa', 'CARCASA FARO EK-XX')).toBe(true);
    expect(matches('ek-xx', 'CARCASA FARO EK-XX')).toBe(true);
    expect(matches('carcasa', 'Casaca Tommy')).toBe(false);
  });

  it('ignora términos sin letras ni números', () => {
    expect(searchPatterns('  - ')).toEqual([]);
  });

  // CAT-218 (Motofox): "cauchos tinsun" no encontraba "CAUCHO 90/90- 18 TIMSUN".
  it('encuentra varias palabras separadas, en plural y con m/n', () => {
    const name = 'CAUCHO 90/90- 18 TIMSUN *';
    expect(matches('cauchos tinsun', name)).toBe(true);
    expect(matches('timsun caucho', name)).toBe(true);
    expect(matches('caucho 18 timsum', name)).toBe(true);
    expect(matches('motores', 'MOTOR CG150')).toBe(true);
    expect(matches('cambio', 'PALANCA DE CAMBIO')).toBe(true);
    expect(matches('cauchos nitro', name)).toBe(false);
  });

  it('matchesSearch filtra en memoria con la misma regla', () => {
    const name = 'CAUCHO 275/18TT 8 LONAS KS2118 TIPO TIMSUM*';
    expect(matchesSearch(name, 'cauchos tinsun')).toBe(true);
    expect(matchesSearch(name, 'lonas ks2118')).toBe(true);
    expect(matchesSearch(name, 'casco')).toBe(false);
    expect(matchesSearch(name, '   ')).toBe(true);
  });
});
