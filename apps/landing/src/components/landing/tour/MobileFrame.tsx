import type { ReactNode } from "react";
import { Veil } from "./AdminFrame";

// ─── Teléfono para las versiones móviles del panel ───────────────────────────
// Mismo marco que la escena del catálogo (tour-phone). Adentro va la captura
// real del panel en 390×844 px, escalada al ancho de la pantalla del marco.
// Lleva la clase adm-window para que SceneCursor y la Veil funcionen igual.

export const MobileFrame = ({ dur, children }: { dur: number; children: ReactNode }) => (
  <div className="tour-phone mob-phone" aria-hidden="true">
    <div className="tour-notch" />
    <div className="tour-screen adm-window mob-window" style={{ ["--adm-dur" as string]: `${dur}ms` }}>
      <div className="mob-status"><span>9:41</span><span className="mob-status-icons"><i /><i /><i /></span></div>
      <div className="mob-real">{children}</div>
      <Veil />
    </div>
  </div>
);
