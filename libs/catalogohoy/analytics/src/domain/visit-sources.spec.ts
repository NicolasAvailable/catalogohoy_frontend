import { classifyVisitSource, groupVisitSources } from './visit-sources';

describe('visit sources', () => {
  it('classifies referrers and utm sources', () => {
    expect(classifyVisitSource('l.instagram.com')).toBe('Instagram');
    expect(classifyVisitSource('ig')).toBe('Instagram');
    expect(classifyVisitSource('m.facebook.com')).toBe('Facebook');
    expect(classifyVisitSource('wa.me')).toBe('WhatsApp');
    expect(classifyVisitSource('www.google.com')).toBe('Google');
    expect(classifyVisitSource('$direct')).toBe('Directo');
    expect(classifyVisitSource('')).toBe('Directo');
    expect(classifyVisitSource('mi-tienda.catalogohoy.com')).toBe('Directo');
    expect(classifyVisitSource('example.org')).toBe('Otros');
  });

  it('groups by channel with shares', () => {
    const rows = groupVisitSources([
      { source: 'l.instagram.com', uniqueUsers: 30 },
      { source: 'instagram', uniqueUsers: 10 },
      { source: '$direct', uniqueUsers: 60 },
    ]);
    expect(rows.map((r) => r.label)).toEqual(['Directo', 'Instagram']);
    expect(rows[1].users).toBe(40);
    expect(Math.round(rows[0].share)).toBe(60);
  });
});
