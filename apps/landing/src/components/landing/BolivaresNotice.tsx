import { ArrowRight, Smartphone } from "lucide-react";
import { isVenezuela, useVisitorCountry } from "@/hooks/use-visitor-country";

/**
 * Aviso "Paga tu plan en bolívares". Solo se muestra a visitantes de Venezuela
 * (pago móvil y transferencia no existen para el resto de países).
 *  - `hero`: primera pantalla del home; lleva a los planes.
 *  - `pricing`: franja destacada encima de las tarjetas de planes.
 */
const BolivaresNotice = ({ variant }: { variant: "hero" | "pricing" }) => {
  const { country } = useVisitorCountry();
  if (!isVenezuela(country)) return null;

  if (variant === "hero") {
    return (
      <a
        href="#pricing"
        data-testid="bolivares-hero"
        className="mx-auto mt-4 flex w-full max-w-md items-center gap-3 rounded-xl border border-green-300 bg-green-50 px-4 py-3 text-left transition-colors hover:bg-green-100"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-green-600 text-white">
          <Smartphone className="h-5 w-5" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 leading-snug">
          <strong className="block text-base font-bold text-green-900">
            Paga tu plan en bolívares
          </strong>
          <span className="block text-sm text-green-800">
            Pago móvil o transferencia, a tasa BCV
          </span>
        </span>
        <ArrowRight className="h-4 w-4 shrink-0 text-green-700" aria-hidden="true" />
      </a>
    );
  }

  return (
    <div
      data-testid="bolivares-pricing"
      className="mx-auto mb-10 flex max-w-2xl items-center gap-4 rounded-2xl border-2 border-green-400 bg-green-50 px-5 py-4 text-left shadow-lg"
    >
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-green-600 text-white">
        <Smartphone className="h-6 w-6" aria-hidden="true" />
      </span>
      <div className="leading-snug">
        <p className="text-lg font-extrabold text-green-900 sm:text-xl">
          Aceptamos bolívares
        </p>
        <p className="mt-0.5 text-sm text-green-800 sm:text-base">
          Paga cualquier plan por pago móvil o transferencia, a la tasa BCV del
          día. No necesitas tarjeta internacional.
        </p>
      </div>
    </div>
  );
};

export default BolivaresNotice;
