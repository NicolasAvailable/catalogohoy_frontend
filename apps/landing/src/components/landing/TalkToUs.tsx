import { CalendarDays, MessageCircle, Video } from "lucide-react";
import { useState, type FormEvent } from "react";

// ─── Háblanos de tu negocio ──────────────────────────────────────────────────
// Formulario corto que arma el mensaje y lo abre en WhatsApp (sin backend), y
// debajo la agenda de citas de Google Calendar de info@catalogohoy.com para
// reservar una videollamada (cada reserva crea su enlace de Google Meet).
//
// La agenda se configura con VITE_BOOKING_URL: el enlace público de la
// "Agenda de citas" (Google Calendar → Crear → Agenda de citas → Compartir →
// "Insertar en el sitio web", tipo
// https://calendar.google.com/calendar/appointments/schedules/...).
// Si la variable no está, se usa la agenda por defecto de abajo.

const WHATSAPP_NUMBER = "584220240947";
// Agenda pública de info@catalogohoy.com (VITE_BOOKING_URL la reemplaza si se define).
const DEFAULT_BOOKING_URL = "https://calendar.google.com/calendar/appointments/schedules/AcZssZ0JwsGSIvDFkjYzC-bBDkzUOa2sgjfEMsnlwunXCzFHgTKH-rHgwtZyuA1TfmA2eHjHkBVwufwf";
const RAW_BOOKING_URL = (import.meta.env.VITE_BOOKING_URL as string | undefined)?.trim() || DEFAULT_BOOKING_URL;
// Google pide ?gv=true para mostrar la agenda incrustada (el enlace corto
// calendar.app.google no se deja incrustar: usa el largo de "Insertar").
const BOOKING_URL = RAW_BOOKING_URL.includes("calendar.google.com") && !RAW_BOOKING_URL.includes("gv=true")
  ? `${RAW_BOOKING_URL}${RAW_BOOKING_URL.includes("?") ? "&" : "?"}gv=true`
  : RAW_BOOKING_URL;

const SECTORS = ["Ropa y accesorios", "Belleza", "Comida y bebidas", "Repuestos y ferretería", "Tecnología", "Mayorista / distribuidora", "Otro"];
const SIZES = ["Menos de 50", "50 a 300", "300 a 1.000", "Más de 1.000"];

const field = "w-full rounded-xl border border-border bg-white px-4 py-3 text-[15px] text-foreground placeholder:text-muted-foreground/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20";

const TalkToUs = () => {
  const [form, setForm] = useState({ name: "", business: "", phone: "", sector: "", size: "", message: "" });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm(f => ({ ...f, [key]: e.target.value }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const lines = [
      "¡Hola! Quiero contarles sobre mi negocio:",
      "",
      `*Nombre:* ${form.name.trim()}`,
      `*Negocio:* ${form.business.trim()}`,
      form.phone.trim() && `*WhatsApp:* ${form.phone.trim()}`,
      form.sector && `*Rubro:* ${form.sector}`,
      form.size && `*Productos:* ${form.size}`,
      form.message.trim() && `\n${form.message.trim()}`,
    ].filter(Boolean);
    window.open(`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(lines.join("\n"))}`, "_blank", "noopener");
  };

  return (
    <section id="hablanos" aria-labelledby="talk-heading" className="bg-[#f6f7fb] py-16 md:py-20">
      <div className="container mx-auto max-w-5xl px-6">
        <div className="grid gap-10 md:grid-cols-[1fr_1.15fr] md:gap-14">
          <div>
            <h2 id="talk-heading" className="font-display text-4xl font-bold leading-[1.05] tracking-tight text-foreground md:text-5xl">
              Háblanos de tu negocio
            </h2>
            <p className="mt-4 max-w-md text-lg leading-relaxed text-muted-foreground">
              Cuéntanos qué vendes y cómo lo haces hoy. Te ayudamos a montar tu catálogo y a elegir el plan que te conviene, sin compromiso.
            </p>
            <ul className="mt-8 space-y-4 text-[15px] text-foreground/80">
              <li className="flex gap-3"><MessageCircle className="mt-0.5 h-5 w-5 flex-none text-primary" /> Te respondemos por WhatsApp el mismo día.</li>
              <li className="flex gap-3"><Video className="mt-0.5 h-5 w-5 flex-none text-primary" /> O agenda una videollamada de 30 minutos y te mostramos CatalogoHoy con tus productos.</li>
            </ul>
          </div>

          <form onSubmit={submit} className="rounded-3xl border border-border bg-white p-6 shadow-[0_20px_50px_-30px_rgba(15,23,42,0.35)] md:p-8">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1.5 text-sm font-medium">Tu nombre
                <input required autoComplete="name" className={field} value={form.name} onChange={set("name")} placeholder="María Pérez" />
              </label>
              <label className="grid gap-1.5 text-sm font-medium">Nombre del negocio
                <input required autoComplete="organization" className={field} value={form.business} onChange={set("business")} placeholder="Tienda María" />
              </label>
              <label className="grid gap-1.5 text-sm font-medium">WhatsApp
                <input type="tel" autoComplete="tel" className={field} value={form.phone} onChange={set("phone")} placeholder="+58 414 123 4567" />
              </label>
              <label className="grid gap-1.5 text-sm font-medium">Rubro
                <select className={field} value={form.sector} onChange={set("sector")}>
                  <option value="">Elige uno</option>
                  {SECTORS.map(s => <option key={s}>{s}</option>)}
                </select>
              </label>
              <label className="grid gap-1.5 text-sm font-medium sm:col-span-2">¿Cuántos productos vendes?
                <span className="flex flex-wrap gap-2">
                  {SIZES.map(s => (
                    <button type="button" key={s} onClick={() => setForm(f => ({ ...f, size: f.size === s ? "" : s }))}
                      aria-pressed={form.size === s}
                      className={`rounded-full border px-4 py-2 text-sm transition-colors ${form.size === s ? "border-primary bg-primary/10 text-primary" : "border-border bg-white text-foreground/80 hover:bg-muted"}`}>
                      {s}
                    </button>
                  ))}
                </span>
              </label>
              <label className="grid gap-1.5 text-sm font-medium sm:col-span-2">¿Qué te gustaría resolver?
                <textarea rows={3} className={field} value={form.message} onChange={set("message")} placeholder="Ej.: quiero dejar de mandar fotos una por una y llevar el inventario." />
              </label>
            </div>
            <button type="submit" className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3.5 font-semibold text-primary-foreground shadow-lg shadow-primary/20 transition-colors hover:bg-primary-700">
              <MessageCircle className="h-5 w-5" /> Enviar por WhatsApp
            </button>
          </form>
        </div>

        {BOOKING_URL && (
          <div className="mt-14 rounded-3xl border border-border bg-white p-6 md:p-8">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h3 className="flex items-center gap-2 text-2xl font-bold tracking-tight"><CalendarDays className="h-6 w-6 text-primary" /> ¿Prefieres una reunión?</h3>
                <p className="mt-1 text-muted-foreground">Elige el día y la hora. Te llega la invitación con el enlace de Google Meet.</p>
              </div>
              <a href={BOOKING_URL} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-primary hover:underline">Abrir la agenda en otra pestaña</a>
            </div>
            <iframe src={BOOKING_URL} title="Agenda una reunión con CatalogoHoy" loading="lazy" className="mt-6 h-[1000px] md:h-[900px] w-full rounded-2xl border-0" />
          </div>
        )}
      </div>
    </section>
  );
};

export default TalkToUs;
