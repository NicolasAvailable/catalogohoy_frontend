import { lazy, type ComponentType } from "react";

/**
 * Página en chunk aparte que, una vez cargada, se pinta directo (sin pasar por
 * Suspense). Así main.tsx puede precargar la ruta actual y montar sin parpadeo.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyPage<P extends Record<string, any>>(loader: () => Promise<{ default: ComponentType<P> }>) {
  let Loaded: ComponentType<P> | null = null;
  let pending: Promise<unknown> | null = null;
  const preload = () => (pending ??= loader().then(m => { Loaded = m.default; return m; }));
  const Lazy = lazy(() => preload().then(() => ({ default: Loaded! })));
  const Page = (props: P) => (Loaded ? <Loaded {...props} /> : <Lazy {...props} />);
  Page.preload = preload;
  return Page;
}
