import { MessageCircle, Sparkles } from "lucide-react";
import { useState, type FormEvent } from "react";
import { saveLandingLead } from "@/lib/landing-lead";

// ─── Háblanos de tu negocio ──────────────────────────────────────────────────
// Guarda los datos en la base (landing_leads) y abre el WhatsApp de soporte con
// el mensaje ya escrito. Si el guardado falla, WhatsApp se abre igual.

const WHATSAPP_NUMBER = "584220240947";

const SECTORS = ["Ropa y accesorios", "Belleza", "Comida y bebidas", "Repuestos y ferretería", "Tecnología", "Mayorista / distribuidora", "Otro"];
const SIZES = ["Menos de 50", "50 a 300", "300 a 1.000", "Más de 1.000"];

const field = "w-full rounded-xl border border-border bg-white px-4 py-3 text-[15px] text-foreground placeholder:text-muted-foreground/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20";

const TalkToUs = () => {
  const [form, setForm] = useState({ name: "", business: "", phone: "", sector: "", size: "", message: "" });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm(f => ({ ...f, [key]: e.target.value }));

  const [website, setWebsite] = useState(""); // campo trampa para bots

  const submit = (e: FormEvent) => {
    e.preventDefault();
    // Sin await: window.open tiene que ir en el mismo clic o el navegador lo bloquea.
    void saveLandingLead(form, website);
    const lines = [
      "¡Hola! Quiero contarles sobre mi negocio:",
      "",
      `*Nombre:* ${form.name.trim()}`,
      `*Negocio:* ${form.business.trim()}`,
      `*WhatsApp:* ${form.phone.trim()}`,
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
              <li className="flex gap-3"><Sparkles className="mt-0.5 h-5 w-5 flex-none text-primary" /> Te orientamos según tu rubro y la cantidad de productos que vendes.</li>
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
                <input required type="tel" autoComplete="tel" pattern="(\D*\d){7,15}\D*" title="Escribe tu número con el código de país" className={field} value={form.phone} onChange={set("phone")} placeholder="+58 414 123 4567" />
              </label>
              <label className="grid gap-1.5 text-sm font-medium">Rubro
                <select className={field} value={form.sector} onChange={set("sector")}>
                  <option value="">Elige uno</option>
                  {SECTORS.map(s => <option key={s}>{s}</option>)}
                </select>
              </label>
              <div role="group" aria-label="¿Cuántos productos vendes?" className="grid gap-1.5 text-sm font-medium sm:col-span-2">¿Cuántos productos vendes?
                <span className="flex flex-wrap gap-2">
                  {SIZES.map(s => (
                    <button type="button" key={s} onClick={() => setForm(f => ({ ...f, size: f.size === s ? "" : s }))}
                      aria-pressed={form.size === s}
                      className={`rounded-full border px-4 py-2 text-sm transition-colors ${form.size === s ? "border-primary bg-primary/10 text-primary" : "border-border bg-white text-foreground/80 hover:bg-muted"}`}>
                      {s}
                    </button>
                  ))}
                </span>
              </div>
              <label className="grid gap-1.5 text-sm font-medium sm:col-span-2">¿Qué te gustaría resolver?
                <textarea rows={3} className={field} value={form.message} onChange={set("message")} placeholder="Ej.: quiero dejar de mandar fotos una por una y llevar el inventario." />
              </label>
            </div>
            <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" value={website} onChange={e => setWebsite(e.target.value)} />
            <button type="submit" className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3.5 font-semibold text-primary-foreground shadow-lg shadow-primary/20 transition-colors hover:bg-primary-700">
              <MessageCircle className="h-5 w-5" /> Enviar por WhatsApp
            </button>
          </form>
        </div>
      </div>
    </section>
  );
};

export default TalkToUs;
