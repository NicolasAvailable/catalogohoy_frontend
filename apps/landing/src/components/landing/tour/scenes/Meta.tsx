import {
  ArrowRight,
  BadgeCheck,
  BookOpen,
  CheckCircle2,
  Eye,
  Heart,
  Loader,
  Megaphone,
  MessageCircle,
  MousePointerClick,
  RefreshCw,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Tag,
  Wallet,
} from "lucide-react";
import { AdminFrame, P, Sonner, Veil } from "../AdminFrame";
import { SceneCursor } from "../SceneCursor";
import { timeline } from "../timeline";

// Instagram y Facebook (/admin/meta): conectar con Meta en un paso, publicar
// el catálogo sincronizado, configurar el Píxel + Conversions API solos y ver
// llegar los eventos de la tienda (PageView, ViewContent, AddToCart,
// InitiateCheckout, Purchase: los mismos que dispara el catálogo real).
// Duración 20 s.

export const META_MS = 20000;
export const metaSteps = [
  { id: "conectar", label: "Conectar con Meta", from: 0 },
  { id: "catalogo", label: "Catálogo sincronizado", from: 20 },
  { id: "pixel", label: "Píxel y CAPI", from: 36 },
  { id: "eventos", label: "Eventos de tu tienda", from: 47 },
] as const;


const T = { connect: 7, cont: 14, publish: 24, pixel: 38 };
const tl = timeline("meta");
const A = {
  landing: tl.show(0, T.cont + 1.2, "none", 1),
  connectPress: tl.press(T.connect),
  fb: tl.show(T.connect + 0.8, T.cont + 0.8, "translateY(10px) scale(.97)", 1),
  contPress: tl.press(T.cont),
  connected: tl.show(T.cont + 1.6, 100, "translateY(6px)", 1.2),
  okToast: tl.show(T.cont + 1.8, T.cont + 9, "translateY(-8px)", 0.8),
  publishPress: tl.press(T.publish),
  pubBtn: tl.on(0, T.publish + 0.4),
  syncing: tl.on(T.publish + 0.4, T.publish + 7),
  bar: tl.grow(T.publish + 0.6, T.publish + 6.8),
  synced: tl.show(T.publish + 7, 100, "none", 0.6),
  pixPress: tl.press(T.pixel),
  pixBtn: tl.on(0, T.pixel + 0.4), pixLoad: tl.on(T.pixel + 0.4, T.pixel + 3.2),
  pixOk: tl.show(T.pixel + 3.2, 100, "scale(.95)", 0.8),
  pixToast: tl.show(T.pixel + 3.4, T.pixel + 12, "translateY(-8px)", 0.8),
  feedEmpty: tl.on(0, 48), live: tl.on(T.pixel + 3.2),
};
const events = [
  { t: 48, name: "PageView", label: "Visitó tu catálogo", icon: <Eye size={10} />, det: "Instagram · iPhone" },
  { t: 55, name: "ViewContent", label: "Vio un producto", icon: <MousePointerClick size={10} />, det: "Ranch Life (12)" },
  { t: 62, name: "AddToCart", label: "Agregó al carrito", icon: <ShoppingCart size={10} />, det: "Ranch Life (12) x2 · C$430" },
  { t: 69, name: "InitiateCheckout", label: "Inició el pedido", icon: <ShoppingBag size={10} />, det: "C$430 · 1 producto" },
  { t: 76, name: "Purchase", label: "Pedido enviado", icon: <Wallet size={10} />, det: "C$430 · Pedido #74" },
].map(e => ({ ...e, a: tl.grow(e.t, e.t + 1.4, "max-height", "44px"), hl: tl.frames([[0, "background:#eef5ff"], [e.t + 2, "background:#eef5ff"], [e.t + 6, "background:#ffffff"]], "linear") }));

const IgLogo = () => <span className="meta-ig"><svg viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.2" width="13"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="white" /></svg></span>;
const FbLogo = ({ s = 22 }: { s?: number }) => <span className="meta-fb" style={{ width: s, height: s }}><svg viewBox="0 0 24 24" fill="white" width={s * 0.55}><path d="M14 8h3V4h-3c-2.8 0-4.5 1.8-4.5 4.6V11H7v4h2.5v9h4v-9H17l.5-4h-4V8.8c0-.5.3-.8.5-.8z" /></svg></span>;

export const MetaScene = () => (
  <AdminFrame active="meta" url="/admin/meta" sideScroll={70} style={{ ["--adm-dur" as string]: `${META_MS}ms` }}>
    <style dangerouslySetInnerHTML={{ __html: tl.css() }} />

    {/* Sin conectar */}
    <div className="adm-layer meta-landing" style={A.landing}>
      <div className="meta-logos"><IgLogo /><FbLogo s={26} /></div>
      <h1>Tus productos, en las redes donde<br />tus clientes pasan más tiempo.</h1>
      <p>Conectá tu cuenta de Meta una sola vez: tu catálogo se publica y se mantiene sincronizado en Facebook e Instagram, y el Píxel queda configurado solo, sin pegar códigos ni tokens.</p>
      <span className="adm-btn is-primary meta-cta" data-tap="connect" style={A.connectPress}>Conectar con Meta <ArrowRight size={11} /></span>
      <small className="meta-note"><Sparkles size={9} /> Un solo paso: iniciás sesión con tu cuenta de Facebook y listo.</small>
      <div className="meta-feats">
        <div>
          {[["Tu catálogo, sincronizado solo", "Precios, fotos, variantes y stock siempre al día en Facebook e Instagram."], ["Etiquetá productos en tus publicaciones", "Tus posts y stories con etiqueta de producto: tus clientes tocan y van directo a tu catálogo."], ["Pixel y Conversions API sin configurar nada", "La medición de visitas, carritos y pedidos queda activa sola, lista para tus campañas y públicos."]].map(([h, d]) => <p key={h}><b>{h}</b>{d}</p>)}
        </div>
        <div className="meta-post">
          <p className="meta-post-head"><IgLogo /> comercializadorads</p>
          <div className="meta-post-img"><img src={P(1)} alt="" width={240} height={240} /><span><Tag size={8} /> Ranch Life (12) · C$215</span></div>
          <p className="meta-post-foot"><Heart size={10} /><MessageCircle size={10} /><em><ShoppingBag size={9} /> Ver productos</em></p>
        </div>
      </div>
    </div>

    {/* Ventana de Facebook */}
    <div className="adm-dialog-veil" style={A.fb}>
      <div className="meta-fbwin">
        <p className="meta-fbbar"><FbLogo s={16} /> Facebook</p>
        <div className="meta-fbbody">
          <div className="meta-fbpair"><img src="/tour/cds/logo.webp" alt="" width={34} height={34} /><span>⇄</span><FbLogo s={34} /></div>
          <b>CatalogoHoy quiere conectarse a tu cuenta</b>
          <p className="meta-fbrow"><span className="adm-avatar">D</span> Daniel Soto <small>Cambiar</small></p>
          <ul>
            <li><CheckCircle2 size={10} /> Portfolio comercial: <b>Comercializadora DS</b></li>
            <li><CheckCircle2 size={10} /> Página: <b>Comercializadora DS</b></li>
            <li><CheckCircle2 size={10} /> Instagram: <b>@comercializadorads</b></li>
            <li><CheckCircle2 size={10} /> Catálogo y Píxel</li>
          </ul>
          <span className="meta-fbbtn" data-tap="continuar" style={A.contPress}>Continuar como Daniel</span>
          <small>CatalogoHoy no publicará nada sin tu permiso.</small>
        </div>
      </div>
    </div>

    {/* Conectado */}
    <div className="adm-layer meta-on" style={A.connected}>
      <div className="meta-head"><span className="meta-logos is-sm"><IgLogo /><FbLogo s={20} /></span><h1>Instagram y Facebook</h1><span className="meta-badge"><i /> Conectado</span><span className="adm-btn is-soft">Desconectar</span></div>
      <div className="meta-grid">
        <div className="meta-col">
          <section className="meta-card">
            <small>Portfolio comercial</small>
            <p className="meta-row"><img src="/tour/cds/logo.webp" alt="" width={22} height={22} /><b>Comercializadora DS</b><BadgeCheck size={11} className="meta-blue" /></p>
            <p className="meta-row is-sub"><IgLogo /> @comercializadorads <FbLogo s={14} /> Comercializadora DS</p>
          </section>
          <section className="meta-card">
            <p className="meta-card-title"><BookOpen size={12} /> Catálogo</p>
            <p className="adm-hint">Publicá tus productos como catálogo en Facebook e Instagram: se crea una sola vez y se mantiene sincronizado solo.</p>
            <div className="adm-stack meta-sync">
              <span style={A.pubBtn}><span className="adm-btn is-primary" data-tap="publish" style={A.publishPress}>Publicar catálogo</span></span>
              <span style={A.syncing}><small><Loader size={10} className="adm-sonner-spin" /> Sincronizando con Meta…</small><span className="meta-bar"><i style={A.bar} /></span></span>
              <span style={A.synced}>
                <p className="meta-row"><b className="meta-big">25</b> productos sincronizados <span className="meta-ok"><CheckCircle2 size={10} /> Sincronización al día</span></p>
                <p className="adm-hint">Última sincronización: hace un momento</p>
                <p className="meta-actions"><span className="adm-btn is-soft"><RefreshCw size={10} /> Sincronizar ahora</span><span className="adm-btn is-soft">Ver en Meta</span></p>
              </span>
            </div>
          </section>
          <section className="meta-card">
            <p className="meta-card-title"><MousePointerClick size={12} /> Píxel y Conversions API</p>
            <div className="adm-stack">
              <span style={A.pixBtn}><span className="adm-btn is-primary" data-tap="pixel" style={A.pixPress}>Configurar Píxel automáticamente</span></span>
              <span style={A.pixLoad}><span className="adm-btn is-primary"><Loader size={10} className="adm-sonner-spin" style={{ color: "white" }} /> Configurando…</span></span>
              <span style={A.pixOk}>
                <p className="meta-actions"><span className="meta-ok is-pill"><CheckCircle2 size={10} /> Píxel activo</span><span className="meta-ok is-pill"><CheckCircle2 size={10} /> CAPI conectada</span></p>
                <p className="adm-hint">Midiendo visitas, carritos y pedidos de tu catálogo, listo para tus campañas y públicos.</p>
              </span>
            </div>
          </section>
        </div>
        <div className="meta-col">
          <section className="meta-card meta-feed">
            <p className="meta-card-title"><span className="meta-live" style={A.live}><i /> En vivo</span> Eventos de tu catálogo</p>
            <small className="meta-feed-sub">Lo que hacen tus clientes, enviado a Meta por el Píxel y por el servidor (CAPI).</small>
            <div className="meta-events">
              <p className="meta-empty" style={A.feedEmpty}>Esperando visitas…</p>
              {[...events].reverse().map(e => (
                <div key={e.name} style={{ ...e.a, overflow: "hidden" }}>
                  <div className="meta-ev" style={e.hl}>
                    <span className="meta-ev-ico">{e.icon}</span>
                    <span className="meta-ev-txt"><b>{e.name}</b><small>{e.label} · {e.det}</small></span>
                    <span className="meta-ev-src"><em>Navegador</em><em>Servidor</em></span>
                  </div>
                </div>
              ))}
            </div>
          </section>
          <section className="meta-card meta-grow">
            <p className="meta-card-title"><Megaphone size={12} /> Hacé crecer tus ventas</p>
            <p><b>Etiquetá productos en tus posts</b> Vinculá tu cuenta de Instagram al catálogo y activá las etiquetas de compra.</p>
            <p><b>Lanzá anuncios dinámicos</b> Cada persona ve el producto que le interesa.</p>
          </section>
        </div>
      </div>
    </div>

    <Sonner text="Meta conectado correctamente" style={A.okToast} />
    <Sonner text="Píxel configurado. El seguimiento y la CAPI quedaron activos." style={A.pixToast} />
    <SceneCursor taps={[
      { t: T.connect, at: "[data-tap=connect]" },
      { t: T.cont, at: "[data-tap=continuar]" },
      { t: T.publish, at: "[data-tap=publish]" },
      { t: T.pixel, at: "[data-tap=pixel]" },
    ]} />
    <Veil />
  </AdminFrame>
);


