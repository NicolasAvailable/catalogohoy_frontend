import { backupRowsToClients } from './client-backup';

describe('backupRowsToClients', () => {
  const tags = [{ id: 1, name: 'VIP', color: '#fff' }];

  it('conserva los datos y resuelve las etiquetas', () => {
    const [c] = backupRowsToClients(
      [{ id: 7, name: 'Ana', phone: '+58 4121234567', document: 'V-1', address: 'Calle 1', tag_ids: [1] }],
      tags
    );
    expect(c).toMatchObject({ id: 7, name: 'Ana', phone: '+58 4121234567', document: 'V-1', address: 'Calle 1' });
    expect(c.tags).toEqual(tags);
  });

  it('ignora etiquetas que ya no existen y tolera campos faltantes', () => {
    const [c] = backupRowsToClients([{ id: 8, name: null, phone: '1', tag_ids: [99] }], tags);
    expect(c.name).toBe('Cliente');
    expect(c.tags).toEqual([]);
    expect(c.email).toBeNull();
  });
});
