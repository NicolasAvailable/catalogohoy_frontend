import { useId, useLayoutEffect, useRef, useState } from "react";

// ─── Cursor que se ubica solo ────────────────────────────────────────────────
// Recibe la lista de toques como { t: % del tiempo, at: selector CSS } y, al
// montar, mide dónde está cada botón en ese momento de la animación (adelanta
// todas las animaciones de la escena a `t`, mide y vuelve). Con eso arma los
// @keyframes del cursor y de la onda: si cambia el diseño, el cursor sigue
// cayendo encima del botón sin tocar coordenadas a mano.

/** dx/dy: corrimiento en px del panel sin escalar. */
export type Tap = { t: number; at: string; click?: boolean; dx?: number; dy?: number };

const p = (n: number) => `${Math.max(0, Math.min(100, +n.toFixed(2)))}%`;
const ease = "animation-timing-function:cubic-bezier(.4,0,.2,1)";

function buildCss(name: string, pts: { t: number; x: number; y: number; click: boolean }[]) {
  if (!pts.length) return "";
  const first = pts[0];
  const last = pts[pts.length - 1];
  const start = { x: Math.min(90, first.x + 12), y: 108 };
  const pos = (x: number, y: number) => `left:${x.toFixed(2)}%;top:${y.toFixed(2)}%`;
  let c = `0%,${p(Math.max(0.2, first.t - 5))}{${pos(start.x, start.y)};opacity:0;${ease}}`;
  c += `${p(Math.max(0.6, first.t - 3.6))}{${pos(start.x, start.y - 14)};opacity:1;${ease}}`;
  let prevEnd = -1;
  pts.forEach((pt, i) => {
    const arrive = pt.t - 1.2;
    if (i > 0) {
      const prev = pts[i - 1];
      const leave = Math.max(prevEnd + 0.05, arrive - 3.2);
      if (leave > prevEnd + 0.05) c += `${p(leave)}{${pos(prev.x, prev.y)};opacity:1;${ease}}`;
    }
    const end = pt.t + 0.8;
    c += `${p(arrive)},${p(end)}{${pos(pt.x, pt.y)};opacity:1;${ease}}`;
    prevEnd = end;
  });
  c += `${p(last.t + 4)},100%{${pos(last.x, last.y)};opacity:0}`;

  let r = `0%{${pos(first.x, first.y)};opacity:0;transform:scale(.25)}`;
  pts.filter(pt => pt.click).forEach(pt => {
    const at = pos(pt.x, pt.y);
    r += `${p(pt.t - 0.3)}{${at};opacity:0;transform:scale(.25)}${p(pt.t + 0.5)}{${at};opacity:.55;transform:scale(.6)}${p(pt.t + 2.6)}{${at};opacity:0;transform:scale(1.5)}`;
  });
  r += `100%{${pos(last.x, last.y)};opacity:0;transform:scale(1.5)}`;
  return `@keyframes ${name}-c{${c}}@keyframes ${name}-r{${r}}`;
}

export const SceneCursor = ({ taps }: { taps: Tap[] }) => {
  const ref = useRef<HTMLSpanElement>(null);
  const name = `cur${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const [css, setCss] = useState("");

  useLayoutEffect(() => {
    let cancelled = false;
    const measure = () => {
      const cursor = ref.current;
      const box = cursor?.parentElement;
      const scene = cursor?.closest(".adm-window") as HTMLElement | null;
      if (!cursor || !box || !scene || cancelled) return;
      const list = scene.getAnimations({ subtree: true });
      const dur = Number(list[0]?.effect?.getComputedTiming().duration) || 15000;
      const saved = list.map(a => a.currentTime);
      const b = box.getBoundingClientRect();
      const k = b.width / (box.offsetWidth || b.width); // escala del carrusel
      const pts = taps.map(tap => {
        list.forEach(a => { a.currentTime = (tap.t / 100) * dur; });
        const el = scene.querySelector(tap.at);
        const r = el?.getBoundingClientRect();
        const x = r ? ((r.left + r.width / 2 + (tap.dx ?? 0) * k - b.left) / b.width) * 100 : 50;
        const y = r ? ((r.top + r.height / 2 + (tap.dy ?? 0) * k - b.top) / b.height) * 100 : 50;
        return { t: tap.t, x, y, click: tap.click !== false };
      });
      list.forEach((a, i) => { a.currentTime = saved[i]; });
      setCss(buildCss(name, pts));
      // El cursor arranca un instante después: lo alineamos con el resto.
      requestAnimationFrame(() => {
        const all = scene.getAnimations({ subtree: true });
        const t = all[0]?.currentTime;
        if (t != null) all.forEach(a => { a.currentTime = t; });
      });
    };
    measure();
    document.fonts?.ready.then(measure);
    window.addEventListener("load", measure);
    return () => { cancelled = true; window.removeEventListener("load", measure); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <span ref={ref} className="adm-cursor" style={css ? { animation: `${name}-c var(--adm-dur) linear infinite` } : { opacity: 0 }}>
        <span className="tour-cursor-dot" />
      </span>
      <span className="adm-ripple" style={css ? { animation: `${name}-r var(--adm-dur) linear infinite` } : undefined} />
    </>
  );
};
