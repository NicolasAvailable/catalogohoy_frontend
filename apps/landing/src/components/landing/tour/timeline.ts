import type { CSSProperties } from "react";

// ─── Mini DSL para las escenas animadas ──────────────────────────────────────
// Cada escena es una línea de tiempo en % de su duración (--adm-dur). En vez de
// escribir cada @keyframes a mano, se piden con estos helpers y la escena
// inserta `tl.css()` en un <style>. Todas las animaciones son infinitas y
// duran lo mismo, así quedan sincronizadas entre sí.

const p = (n: number) => `${Math.max(0, Math.min(100, +n.toFixed(2)))}%`;

export type Anim = CSSProperties;

/** Combina varias animaciones en un mismo elemento. */
export const anims = (...xs: Anim[]): Anim => ({ animation: xs.map(x => x.animation).filter(Boolean).join(", ") });

/** Reglas CSS que animan los ganchos data-a="..." de una captura del panel. */
export const hooks = (scope: string, map: Record<string, Anim>) =>
  Object.entries(map).map(([k, v]) => `${scope} [data-a="${k}"]{animation:${v.animation}}`).join("");

export function timeline(prefix: string) {
  const rules: string[] = [];
  let i = 0;
  const kf = (body: string, timing = "linear"): Anim => {
    const name = `${prefix}-${i++}`;
    rules.push(`@keyframes ${name}{${body}}`);
    return { animation: `${name} var(--adm-dur) ${timing} infinite` };
  };

  return {
    css: () => rules.join("\n"),
    kf,

    /** Visible entre `from` y `to` (con fundido corto). */
    show(from: number, to = 100, enter = "translateY(6px)", d = 1.2, exit = "none"): Anim {
      const a = from <= 0 ? "0%{opacity:1;transform:none}" : `0%,${p(from - d)}{opacity:0;transform:${enter}}${p(from)}{opacity:1;transform:none}`;
      const b = to >= 100 ? "100%{opacity:1;transform:none}" : `${p(to)}{opacity:1;transform:none}${p(to + d)},100%{opacity:0;transform:${exit}}`;
      return kf(a + b, "ease-out");
    },

    /** Aparece de golpe en `from` y desaparece en `to`. */
    on(from: number, to = 100): Anim {
      const a = from <= 0 ? "0%{opacity:1}" : `0%,${p(from - 0.01)}{opacity:0}${p(from)}{opacity:1}`;
      const b = to >= 100 ? "100%{opacity:1}" : `${p(to - 0.01)}{opacity:1}${p(to)},100%{opacity:0}`;
      return kf(a + b);
    },

    /** Texto que se escribe letra por letra entre `from` y `to`. */
    type(from: number, to: number, chars: number): Anim {
      return kf(`0%,${p(from)}{clip-path:inset(0 100% 0 0)}${p(to)},100%{clip-path:inset(0 0 0 0)}`, `steps(${Math.max(1, chars)})`);
    },

    /** Botón que se hunde un instante al tocarlo. */
    press(t: number): Anim {
      return kf(`0%,${p(t - 0.4)}{transform:none}${p(t + 0.3)}{transform:scale(.94)}${p(t + 1.3)},100%{transform:none}`);
    },

    /** Recuadro con foco (borde azul) entre `from` y `to`. */
    focus(from: number, to: number, color = "#3e7bfa"): Anim {
      return kf(`0%,${p(from - 0.01)}{border-color:#dfe2e8;box-shadow:none}${p(from)},${p(to)}{border-color:${color};box-shadow:0 0 0 3px ${color}26}${p(to + 0.5)},100%{border-color:#dfe2e8;box-shadow:none}`);
    },

    /** Línea de tiempo libre: [t, "prop:valor;..."]; entre puntos interpola. */
    frames(points: [number, string][], timing = "cubic-bezier(.4,0,.2,1)"): Anim {
      const pts = [...points].sort((x, y) => x[0] - y[0]);
      if (pts[0][0] > 0) pts.unshift([0, pts[0][1]]);
      if (pts[pts.length - 1][0] < 100) pts.push([100, pts[pts.length - 1][1]]);
      return kf(pts.map(([t, css]) => `${p(t)}{${css}}`).join(""), timing);
    },

    /** Crece (ancho o alto) de 0 al valor final entre `from` y `to`. */
    grow(from: number, to: number, prop: "width" | "height" | "max-height" = "width", end = "100%"): Anim {
      return kf(`0%,${p(from)}{${prop}:0}${p(to)},100%{${prop}:${end}}`, "cubic-bezier(.4,0,.2,1)");
    },
  };
}
