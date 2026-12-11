import {
  detectClientColumns,
  normalizeImportDate,
  normalizeImportPhone,
  planClientImport,
} from './client-excel';

describe('client-excel', () => {
  describe('normalizeImportPhone', () => {
    it.each([
      ['04121234567', '+58 4121234567'],
      ['4121234567', '+58 4121234567'],
      ['+58 412-123.4567', '+58 4121234567'],
      ['584121234567', '+58 4121234567'],
      ['0058 4121234567', '+58 4121234567'],
      ['+57 3001234567', '+573001234567'],
    ])('%s → %s', (raw, expected) => {
      expect(normalizeImportPhone(raw, '+58')).toBe(expected);
    });

    it('rejects empty or too short values', () => {
      expect(normalizeImportPhone('', '+58')).toBeNull();
      expect(normalizeImportPhone('12345', '+58')).toBeNull();
      expect(normalizeImportPhone(null, '+58')).toBeNull();
    });

    it('accepts numbers typed as numeric cells', () => {
      expect(normalizeImportPhone(4121234567, '+58')).toBe('+58 4121234567');
    });
  });

  it('detects Spanish headers with accents and variants', () => {
    const cols = detectClientColumns(['Nombre completo', 'Teléfono / WhatsApp', 'Correo', 'Cédula', 'Dirección']);
    expect(cols).toEqual({
      name: 'Nombre completo',
      phone: 'Teléfono / WhatsApp',
      email: 'Correo',
      document: 'Cédula',
      address: 'Dirección',
    });
  });

  it('normalizes dates', () => {
    expect(normalizeImportDate('25/12/1990')).toBe('1990-12-25');
    expect(normalizeImportDate('1990-12-25')).toBe('1990-12-25');
    expect(normalizeImportDate(new Date(1990, 11, 25))).toBe('1990-12-25');
    expect(normalizeImportDate('mañana')).toBeNull();
  });

  it('plans creates, updates and skips', () => {
    const plan = planClientImport(
      [
        { Nombre: 'Ana', Teléfono: '04121234567', Correo: 'ANA@MAIL.COM' },
        { Nombre: 'Luis', Teléfono: '04149876543' },
        { Nombre: 'Ana repetida', Teléfono: '+58 412 123 4567' },
        { Nombre: 'Sin tel', Teléfono: '' },
        { Nombre: '', Teléfono: '' },
      ],
      [{ id: 7, phone: '+58 4149876543' }],
      '+58'
    );
    expect(plan.toCreate.map((r) => [r.name, r.phone, r.email])).toEqual([
      ['Ana', '+58 4121234567', 'ana@mail.com'],
    ]);
    expect(plan.toUpdate.map((r) => [r.customerId, r.name])).toEqual([[7, 'Luis']]);
    expect(plan.skipped).toEqual([
      { row: 4, reason: 'duplicate' },
      { row: 5, reason: 'no_phone' },
    ]);
    expect(plan.missingColumns).toEqual([]);
  });

  it('reports a missing phone column', () => {
    const plan = planClientImport([{ Nombre: 'Ana' }], [], '+58');
    expect(plan.missingColumns).toContain('phone');
    expect(plan.toCreate).toEqual([]);
  });
});
