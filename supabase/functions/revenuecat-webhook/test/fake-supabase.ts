// Supabase en memoria para probar revenuecat-webhook sin red ni base real.
// Solo implementa lo que usa el webhook (select/eq/is/not/in/gt/order/limit/
// maybeSingle, insert, update, rpc).
type Row = Record<string, unknown>;
export const db: Record<string, Row[]> = {};
export const rpcCalls: { fn: string; args: Row }[] = [];

class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private op: 'select' | 'update' = 'select';
  private patch: Row = {};
  private max = Infinity;
  constructor(private table: string) {}
  select() { return this; }
  update(patch: Row) { this.op = 'update'; this.patch = patch; return this; }
  insert(row: Row) { (db[this.table] ??= []).push(structuredClone(row)); return Promise.resolve({ error: null }); }
  eq(c: string, v: unknown) { this.filters.push((r) => r[c] === v); return this; }
  is(c: string, v: unknown) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  not(c: string, _op: string, v: unknown) { this.filters.push((r) => (r[c] ?? null) !== v); return this; }
  in(c: string, vs: unknown[]) { this.filters.push((r) => vs.includes(r[c])); return this; }
  gt(c: string, v: string) { this.filters.push((r) => String(r[c]) > v); return this; }
  order() { return this; }
  limit(n: number) { this.max = n; return this; }
  private rows() { return (db[this.table] ?? []).filter((r) => this.filters.every((f) => f(r))).slice(0, this.max); }
  maybeSingle() { return Promise.resolve({ data: this.rows()[0] ?? null, error: null }); }
  then(res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) {
    if (this.op === 'update') { for (const r of this.rows()) Object.assign(r, this.patch); return Promise.resolve({ error: null }).then(res, rej); }
    return Promise.resolve({ data: this.rows(), error: null }).then(res, rej);
  }
}

export function createClient() {
  return {
    from: (t: string) => new Query(t),
    rpc: (fn: string, args: Row) => { rpcCalls.push({ fn, args }); return Promise.resolve({ data: args['p_credits'] ?? 1, error: null }); },
  };
}
