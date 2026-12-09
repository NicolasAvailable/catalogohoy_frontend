/**
 * Importar / exportar la lista de clientes en Excel (CAT-239).
 * Lógica pura (sin XLSX ni Supabase) para poder testearla.
 */

/** A client row read from the merchant's spreadsheet, already normalised. */
export interface ClientImportRow {
  /** Spreadsheet row number (1-based, header = 1) for error messages. */
  row: number;
  name: string;
  /** Normalised like checkout orders: "+58 4121234567". */
  phone: string;
  email: string | null;
  document: string | null;
  address: string | null;
  /** ISO date YYYY-MM-DD. */
  birthday: string | null;
  notes: string | null;
}

export interface ClientImportPlan {
  /** Rows whose phone is not in Clientes yet. */
  toCreate: ClientImportRow[];
  /** Rows matching an existing client (by phone): only empty fields get filled. */
  toUpdate: (ClientImportRow & { customerId: number; existingPhone: string })[];
  /** Rows skipped: no phone or repeated inside the file. */
  skipped: { row: number; reason: 'no_phone' | 'duplicate' }[];
  /** True when no column looked like a phone/name header. */
  missingColumns: ('name' | 'phone')[];
}

type Field = 'name' | 'phone' | 'email' | 'document' | 'address' | 'birthday' | 'notes';

const HEADER_SYNONYMS: Record<Field, string[]> = {
  name: ['nombre', 'nombres', 'nombre completo', 'cliente', 'name', 'full name', 'razon social'],
  phone: ['telefono', 'teléfono', 'whatsapp', 'celular', 'movil', 'móvil', 'phone', 'tel', 'numero', 'número', 'contacto'],
  email: ['correo', 'correo electronico', 'email', 'e-mail', 'mail'],
  document: ['cedula', 'cédula', 'rif', 'cedula / rif', 'cedula/rif', 'documento', 'dni', 'nit', 'ruc', 'ci'],
  address: ['direccion', 'dirección', 'address', 'domicilio'],
  birthday: ['cumpleanos', 'cumpleaños', 'fecha de nacimiento', 'nacimiento', 'birthday'],
  notes: ['notas', 'nota', 'observaciones', 'comentarios', 'notes'],
};

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^a-z0-9/ ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Maps each spreadsheet header to a client field (first match wins). */
export function detectClientColumns(headers: string[]): Partial<Record<Field, string>> {
  const out: Partial<Record<Field, string>> = {};
  for (const field of Object.keys(HEADER_SYNONYMS) as Field[]) {
    const syn = HEADER_SYNONYMS[field].map(norm);
    const exact = headers.find((h) => syn.includes(norm(h)));
    const loose =
      exact ??
      headers.find((h) => {
        const n = norm(h);
        return syn.some((s) => s.length > 3 && n.includes(s));
      });
    if (loose && !Object.values(out).includes(loose)) out[field] = loose;
  }
  return out;
}

/**
 * Normalises a phone to the checkout format "+<code> <number>".
 * `dialCode` is the store country's code (e.g. "+58").
 * - "04121234567" (local with trunk 0) → "+58 4121234567"
 * - "4121234567" → "+58 4121234567"
 * - "+58 412-123.4567" / "584121234567" → "+58 4121234567"
 * - Another country's "+57 3001234567" stays as is.
 */
export function normalizeImportPhone(raw: unknown, dialCode: string | null): string | null {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  const hasPlus = text.startsWith('+') || text.startsWith('00');
  let digits = text.replace(/\D/g, '');
  if (text.startsWith('00')) digits = digits.slice(2);
  if (digits.length < 7) return null;
  const cc = (dialCode ?? '').replace(/\D/g, '');

  if (cc && digits.startsWith(cc) && (hasPlus || digits.length > 10)) {
    return `+${cc} ${digits.slice(cc.length).replace(/^0+/, '')}`;
  }
  if (hasPlus) {
    // Prefijo de otro país: sin tabla de longitudes, se deja "+<todo>".
    return `+${digits}`;
  }
  if (cc) return `+${cc} ${digits.replace(/^0+/, '')}`;
  return digits;
}

/** Last 10 digits: matches "+58 4121234567", "04121234567" and "584121234567". */
export const phoneKey = (phone: string | null | undefined) =>
  (phone ?? '').replace(/\D/g, '').slice(-10);

function cleanText(v: unknown, max = 500): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
}

/** Accepts Date, Excel serial numbers, "DD/MM/YYYY" and "YYYY-MM-DD". */
export function normalizeImportDate(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  const iso = (y: number, m: number, d: number) =>
    y > 1900 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${pad(m)}-${pad(d)}` : null;
  if (v instanceof Date && !isNaN(v.getTime())) {
    return iso(v.getFullYear(), v.getMonth() + 1, v.getDate());
  }
  if (typeof v === 'number' && v > 0) {
    // Serial de Excel (días desde 1899-12-30).
    const d = new Date(Math.round((v - 25569) * 86400 * 1000));
    return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return iso(+m[3], +m[2], +m[1]);
  return null;
}

/**
 * Builds the import plan: which rows create a client, which fill an existing
 * one (matched by phone) and which are skipped.
 */
export function planClientImport(
  rows: Record<string, unknown>[],
  existing: { id: number | null; phone: string }[],
  dialCode: string | null
): ClientImportPlan {
  const headers = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
  const cols = detectClientColumns(headers);
  const missingColumns: ('name' | 'phone')[] = [];
  if (!cols.phone) missingColumns.push('phone');
  if (!cols.name) missingColumns.push('name');

  const byKey = new Map<string, { id: number; phone: string }>();
  for (const c of existing) {
    if (c.id != null) byKey.set(phoneKey(c.phone), { id: c.id, phone: c.phone });
  }

  const plan: ClientImportPlan = { toCreate: [], toUpdate: [], skipped: [], missingColumns };
  if (!cols.phone) return plan;
  const seen = new Set<string>();

  rows.forEach((r, i) => {
    const rowNum = i + 2;
    const get = (f: Field) => (cols[f] ? r[cols[f] as string] : undefined);
    const phone = normalizeImportPhone(get('phone'), dialCode);
    if (!phone) {
      // Filas totalmente vacías no cuentan.
      if (Object.values(r).some((v) => String(v ?? '').trim())) {
        plan.skipped.push({ row: rowNum, reason: 'no_phone' });
      }
      return;
    }
    const key = phoneKey(phone);
    if (seen.has(key)) {
      plan.skipped.push({ row: rowNum, reason: 'duplicate' });
      return;
    }
    seen.add(key);
    const item: ClientImportRow = {
      row: rowNum,
      name: cleanText(get('name'), 120) ?? 'Cliente',
      phone,
      email: cleanText(get('email'), 200)?.toLowerCase() ?? null,
      document: cleanText(get('document'), 40),
      address: cleanText(get('address')),
      birthday: normalizeImportDate(get('birthday')),
      notes: cleanText(get('notes'), 1000),
    };
    const match = byKey.get(key);
    if (match) plan.toUpdate.push({ ...item, customerId: match.id, existingPhone: match.phone });
    else plan.toCreate.push(item);
  });
  return plan;
}

/** Columns of the exported spreadsheet (also a valid import template). */
export const CLIENT_EXPORT_HEADERS = [
  'Nombre',
  'Teléfono',
  'Correo',
  'Cédula / RIF',
  'Dirección',
  'Cumpleaños',
  'Etiquetas',
  'Pedidos',
  'Total gastado',
  'Último pedido',
  'Con cuenta',
  'Notas',
] as const;
