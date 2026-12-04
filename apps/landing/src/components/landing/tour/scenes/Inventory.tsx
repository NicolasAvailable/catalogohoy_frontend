import {
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Eye,
  EyeOff,
  ImageIcon,
  Images,
  Italic,
  Link2,
  List,
  ListOrdered,
  MoreVertical,
  Pencil,
  PlusCircle,
  Search,
  Share2,
  Sparkles,
  Tag,
  Wand2,
  X,
} from "lucide-react";
import { AdminFrame, P, Sonner, Typed, Veil } from "../AdminFrame";
import { SceneCursor } from "../SceneCursor";
import { anims, timeline } from "../timeline";

// Inventario: lista real de /admin/products → "Crear producto" (formulario de
// /admin/products/create con sus secciones) → aviso real "Se creó el producto
// correctamente" → vuelve a la lista con el producto nuevo arriba.
// Duración 20 s (1 % = 0,2 s).

export const INVENTORY_MS = 20000;
export const inventorySteps = [
  { id: "lista", label: "Productos", from: 0 },
  { id: "crear", label: "Crear producto", from: 7 },
  { id: "ia", label: "Descripción con IA", from: 22 },
  { id: "fotos", label: "Categoría y fotos", from: 31 },
  { id: "precio", label: "Precio, SKU y stock", from: 47 },
  { id: "publicado", label: "Publicado", from: 71 },
] as const;

const tl = timeline("inv");
const T = {
  create: 8, name: 14, ai: 24, cat: 33, gorras: 36.5, drop: 44, price: 49, sku: 60, limited: 65, save: 72,
};
const s1 = -205, s2 = -560;

const A = {
  list: tl.frames([[0, "opacity:1;transform:none"], [9, "opacity:1;transform:none"], [10.2, "opacity:0;transform:translateY(8px)"], [75, "opacity:0;transform:translateY(8px)"], [76.5, "opacity:1;transform:none"]]),
  form: tl.frames([[0, "opacity:0;transform:translateY(10px);visibility:hidden"], [9.6, "opacity:0;transform:translateY(10px);visibility:visible"], [11, "opacity:1;transform:none;visibility:visible"], [74.5, "opacity:1;transform:none;visibility:visible"], [75.8, "opacity:0;transform:none;visibility:hidden"]]),
  newRow: tl.frames([[0, "max-height:0"], [76.5, "max-height:0"], [79, "max-height:52px"]]),
  newBg: tl.frames([[0, "background:#e8f0ff"], [86, "background:#e8f0ff"], [94, "background:#ffffff"]]),
  count1: tl.on(0, 76.5), count2: tl.on(76.5),
  createBtn: tl.press(T.create),
  scroll: tl.frames([[0, "transform:none"], [39, "transform:none"], [41.5, `transform:translateY(${s1}px)`], [55, `transform:translateY(${s1}px)`], [57.5, `transform:translateY(${s2}px)`]]),
  nameFocus: tl.focus(T.name, 21),
  nameType: tl.type(T.name + 0.6, T.name + 5.5, 17),
  namePh: tl.on(0, T.name + 0.6),
  aiBtn: tl.press(T.ai),
  aiLoad: tl.show(T.ai + 0.6, 29.5, "translateY(-8px)", 0.8),
  aiDone: tl.show(29.6, 35, "none", 0.4),
  descPh: tl.on(0, 28.6),
  desc: tl.show(28.6, 100, "translateY(3px)", 1.4),
  cnt0: tl.on(0, 28.6), cnt1: tl.on(28.6),
  catFocus: tl.focus(T.cat, T.gorras + 0.5),
  menu: tl.show(T.cat + 0.4, T.gorras + 0.6, "translateY(-4px)", 0.6),
  catPh: tl.on(0, T.gorras + 0.4), chip: tl.on(T.gorras + 0.4),
  dropTxt: tl.on(0, T.drop + 0.6), thumbs: tl.show(T.drop + 0.8, 100, "scale(.8)", 1),
  priceFocus: tl.focus(T.price, T.price + 4.5),
  priceType: tl.type(T.price + 0.5, T.price + 3, 6), pricePh: tl.on(0, T.price + 0.5),
  skuBtn: tl.press(T.sku), skuPh: tl.on(0, T.sku + 0.6), sku: tl.show(T.sku + 0.6, 100, "none", 0.6),
  inf: tl.frames([[0, "border-color:#3e7bfa;background:#f5f8ff"], [T.limited, "border-color:#3e7bfa;background:#f5f8ff"], [T.limited + 0.1, "border-color:#dfe2e8;background:#ffffff"]], "linear"),
  lim: tl.frames([[0, "border-color:#dfe2e8;background:#ffffff"], [T.limited, "border-color:#dfe2e8;background:#ffffff"], [T.limited + 0.1, "border-color:#3e7bfa;background:#f5f8ff"]], "linear"),
  infDot: tl.on(0, T.limited + 0.1), limDot: tl.on(T.limited + 0.1),
  qty: tl.grow(T.limited + 0.3, T.limited + 1.8, "max-height", "70px"),
  qtyType: tl.type(T.limited + 2, T.limited + 3, 2),
  save: tl.frames([[0, "background:#a9c4fb;border-color:#a9c4fb"], [T.name + 1, "background:#a9c4fb;border-color:#a9c4fb"], [T.name + 1.5, "background:#3e7bfa;border-color:#3e7bfa"]], "linear"),
  savePress: tl.press(T.save),
  saveLoad: tl.show(T.save + 0.6, 75.4, "translateY(-8px)", 0.8),
  saveDone: tl.show(75.5, 89, "none", 0.4),
};

const rows = [
  { n: 1, photo: P(1), name: "Ranch Life", sub: "", tag: "AL MAYOR", stock: "∞ Infinito", tiers: "C$215" },
  { n: 2, photo: P(2), name: "Gamu Ranch", sub: "", tag: "AL MAYOR", stock: "∞ Infinito", tiers: "C$195" },
  { n: 3, photo: P(3), name: "Cuerno Bravo", sub: "SKU: CDS-003", stock: "36", price: "C$ 225", promo: "C$ 210" },
  { n: 4, photo: P(4), name: "Beniu", sub: "", tag: "AL MAYOR", stock: "24", tiers: "C$195" },
  { n: 5, photo: P(6), name: "Factory SnapBack", sub: "SKU: CDS-006", hidden: true, stock: "∞ Infinito", price: "C$ 185" },
  { n: 6, photo: P(3), name: "Cuerno Bravo Negra", sub: "SKU: CDS-007", stock: "18", price: "C$ 225" },
];

type RowData = (typeof rows)[number] & { tag?: string; tiers?: string; price?: string; promo?: string; hidden?: boolean };

const Row = ({ r, n }: { r: RowData; n: number }) => (
  <div className="inv-row">
    <span className="inv-grip">⋮⋮</span><span className="adm-chk" /><span className="inv-n">{n}</span>
    <img src={r.photo} alt="" width={44} height={40} />
    <span className="inv-name">
      <b>{r.name}</b>
      {r.sub && <small>{r.sub}</small>}
      {r.tag && <span className="inv-tag"><Tag size={7} /> {r.tag}</span>}
      {r.hidden && <span className="inv-tag is-hidden"><EyeOff size={7} /> OCULTO</span>}
    </span>
    <span className="inv-c">{r.stock}</span>
    {r.tiers ? <span className="inv-tiers"><b>1 escala</b><small>Desde {r.tiers}</small></span> : <span className="inv-in">{r.price}</span>}
    {r.promo ? <span className="inv-in">{r.promo}</span> : <span className="inv-c">-</span>}
    <span className="inv-acts"><i><Pencil size={10} /></i><i>{r.hidden ? <EyeOff size={10} /> : <Eye size={10} />}</i><i><Share2 size={10} /></i><i><MoreVertical size={10} /></i></span>
  </div>
);

export const InventoryScene = () => (
  <AdminFrame active="productos" url="/admin/products" style={{ ["--adm-dur" as string]: `${INVENTORY_MS}ms` }}>
    <style dangerouslySetInnerHTML={{ __html: tl.css() }} />

    {/* Lista de productos */}
    <div className="adm-layer" style={A.list}>
      <div className="adm-head">
        <h1>Productos</h1>
        <span className="adm-btn"><ArrowUpDown size={11} /> Exportar/Importar</span>
        <span className="adm-btn"><Images size={11} /> Edición masiva</span>
        <span className="adm-btn is-primary" data-tap="create" style={A.createBtn}><PlusCircle size={11} /> Crear producto</span>
      </div>
      <div className="adm-filters">
        <span className="adm-search"><Search size={11} /> Buscar por nombre, descripción o SKU...</span>
        <span className="adm-select">Categoría <ChevronDown size={11} /></span>
        <span className="adm-select">Ordenar <ChevronDown size={11} /></span>
      </div>
      <div className="inv-table">
        <div className="inv-thead"><span className="adm-chk" /><span>#</span><span>Producto</span><span>Stock</span><span>Precio</span><span>Promocional</span><span>Acciones</span></div>
        <div className="inv-rows">
          <div className="inv-new" style={A.newRow}>
            <div style={A.newBg}>
              <Row n={1} r={{ n: 0, photo: P(5), name: "Fit Placa Premium", sub: "SKU: FIT-PLA-001", stock: "60", price: "C$ 350" } as RowData} />
            </div>
          </div>
          {rows.map(r => (
            <div key={r.name} className="adm-stack">
              <div style={A.count1}><Row r={r as RowData} n={r.n} /></div>
              <div style={A.count2}><Row r={r as RowData} n={r.n + 1} /></div>
            </div>
          ))}
        </div>
        <div className="inv-foot">
          <span className="adm-stack"><span style={A.count1}>24 productos — Pág. 1 de 4</span><span style={A.count2}>25 productos — Pág. 1 de 5</span></span>
          <ChevronsLeft size={11} /><ChevronLeft size={11} /><span className="is-page">1</span><span>2</span><span>3</span><span>4</span><ChevronRight size={11} /><ChevronsRight size={11} />
        </div>
      </div>
    </div>

    {/* Crear producto */}
    <div className="adm-layer" style={A.form}>
      <div className="inv-form-head">
        <h1>Crear producto</h1>
        <span className="adm-btn">Cancelar</span>
        <span className="adm-btn is-primary" data-tap="save" style={anims(A.save, A.savePress)}>Guardar cambios</span>
      </div>
      <div className="inv-viewport">
        <div className="inv-scroll" style={A.scroll}>
          <section className="inv-card">
            <h3>Nombre y Descripción</h3>
            <label>Nombre <em>*</em></label>
            <span className="inv-field" data-tap="name" style={A.nameFocus}><Typed text="Fit Placa Premium" placeholder="Franela de manga corta" style={A.nameType} phStyle={A.namePh} /></span>
            <label>Descripción <small>(Opcional)</small><span className="inv-ai" data-tap="ai" style={A.aiBtn}><Wand2 size={10} /> Mejorar con IA <ChevronDown size={9} /></span></label>
            <div className="inv-editor">
              <div className="inv-toolbar"><b>B</b><Italic size={10} /><u>U</u><span>Normal ⇕</span><ListOrdered size={10} /><List size={10} /><Link2 size={10} /><span>T<sub>x</sub></span></div>
              <div className="inv-editor-body adm-stack">
                <span className="adm-ph" style={A.descPh}>Es una franela de manga corta perfecta para...</span>
                <span style={A.desc}>Gorra Fit con placa metálica premium, visera curva y cierre snapback ajustable. Ideal para reventa: llega en paquete de 12 piezas surtidas.</span>
              </div>
            </div>
            <p className="inv-counter"><span className="adm-stack"><span style={A.cnt0}>0 / 5000</span><span style={A.cnt1}>142 / 5000</span></span></p>
          </section>

          <section className="inv-card">
            <h3>Categorías</h3>
            <label>Seleccionar categorías</label>
            <span className="inv-field" data-tap="cat" style={{ ...A.catFocus, position: "relative" }}>
              <span className="adm-stack"><span className="adm-ph" style={A.catPh}>Seleccionar categorías</span><span style={A.chip}><span className="inv-chip">Gorras <X size={8} /></span></span></span>
              <ChevronDown size={11} className="ml-auto" />
              <span className="inv-menu" style={A.menu}>
                <p data-tap="gorras"><span className="adm-chk" /> Gorras</p>
                <p><span className="adm-chk" /> Pantalones</p>
                <p><span className="adm-chk" /> Camisetas</p>
              </span>
            </span>
          </section>

          <section className="inv-card">
            <div className="inv-row-toggle"><h3>Venta al mayor</h3><span className="adm-toggle" /></div>
            <p className="adm-hint">Activa esta opción si vendes este producto por cantidades.</p>
          </section>
          <section className="inv-card">
            <div className="inv-row-toggle"><h3>¿Vendes por tallas? <span className="adm-badge-new">Nuevo</span></h3><span className="adm-toggle" /></div>
            <p className="adm-hint">Activa esta opción si tu producto viene en diferentes tallas o tamaños (S, M, L, 42, 44, etc.).</p>
          </section>

          <section className="inv-card">
            <h3>Fotos y multimedia</h3>
            <div className="inv-drop" data-tap="drop">
              <span style={A.dropTxt}><PlusCircle size={15} /> Arrastrá, soltá o subí fotos o videos del producto</span>
              <span className="inv-thumbs" style={A.thumbs}><span><img src={P(5)} alt="" width={52} height={58} /><small>Portada</small></span></span>
            </div>
            <p className="adm-hint"><ImageIcon size={9} className="inline" /> Imágenes: WEBP, PNG o JPEG (mín. 1024px) · Videos: MP4 o WEBM (hasta 40 MB)</p>
            <div className="inv-btns"><span className="adm-btn is-outline-v"><Sparkles size={10} /> Generar imagen con IA</span><span className="adm-btn"><Images size={10} /> Galería</span></div>
          </section>

          <section className="inv-card">
            <h3>Precios</h3>
            <div className="inv-grid2">
              <span><label>Precio de venta <em>*</em></label><span className="inv-field" data-tap="price" style={A.priceFocus}>C$ <Typed text="350.00" placeholder="0.00" style={A.priceType} phStyle={A.pricePh} /></span></span>
              <span><label>Precio promocional</label><span className="inv-field">C$ 0.00</span></span>
            </div>
            <div className="inv-sep" />
            <label>Costo de producción <small>(Opcional)</small></label>
            <span className="inv-field">C$ 0.00</span>
            <p className="adm-hint">Información interna — no visible para los clientes.</p>
          </section>

          <section className="inv-card">
            <h3>Identificación</h3>
            <label>SKU <small>(Opcional)</small></label>
            <div className="inv-sku">
              <span className="inv-field"><span className="adm-stack"><span className="adm-ph" style={A.skuPh}>CAM-AZU-1234</span><span style={A.sku}>FIT-PLA-001</span></span></span>
              <span className="adm-btn" data-tap="sku" style={A.skuBtn}><Wand2 size={10} /> Autogenerar</span>
            </div>
            <p className="adm-hint">Código único para identificar el producto. Se genera automáticamente a partir del nombre o puedes escribir uno manualmente.</p>
          </section>

          <section className="inv-card">
            <h3>Variantes <span className="adm-badge-new">Nuevo</span></h3>
            <p className="adm-hint">Agregá versiones del producto con distinto precio (colores, modelos, etc.). Cada variante puede tener su propio precio e imagen.</p>
            <div className="inv-btns"><span className="adm-btn is-primary"><PlusCircle size={10} /> Agregar variante</span></div>
          </section>
          <section className="inv-card">
            <h3>Adicionales <span className="adm-badge-new">Nuevo</span></h3>
            <p className="adm-hint">Extras opcionales que el cliente puede sumar al producto (ej. corona, lazo, tarjeta). Se cobran aparte del precio base.</p>
            <div className="inv-btns"><span className="adm-btn is-primary"><PlusCircle size={10} /> Agregar adicional</span></div>
          </section>

          <section className="inv-card">
            <h3>Inventario</h3>
            <label>Stock</label>
            <span className="inv-radio" style={A.inf}><i><b style={A.infDot} /></i> Infinito</span>
            <span className="inv-radio" data-tap="limited" style={A.lim}><i><b style={A.limDot} /></i> Limitado</span>
            <div style={{ ...A.qty, overflow: "hidden" }}>
              <label>Cantidad disponible <em>*</em></label>
              <span className="inv-field"><Typed text="60" style={A.qtyType} /></span>
            </div>
          </section>
        </div>
      </div>
    </div>

    <Sonner loading text="Mejorando con IA…" style={A.aiLoad} />
    <Sonner text="Descripción mejorada con IA" style={A.aiDone} />
    <Sonner loading text="Validando..." style={A.saveLoad} />
    <Sonner text="Se creó el producto correctamente" style={A.saveDone} />

    <SceneCursor taps={[
      { t: T.create, at: "[data-tap=create]" },
      { t: T.name, at: "[data-tap=name]", dx: -12 },
      { t: T.ai, at: "[data-tap=ai]" },
      { t: T.cat, at: "[data-tap=cat]", dx: -10 },
      { t: T.gorras, at: "[data-tap=gorras]", dx: -10 },
      { t: T.drop, at: "[data-tap=drop]" },
      { t: T.price, at: "[data-tap=price]" },
      { t: T.sku, at: "[data-tap=sku]" },
      { t: T.limited, at: "[data-tap=limited]", dx: -12 },
      { t: T.save, at: "[data-tap=save]" },
    ]} />
    <Veil />
  </AdminFrame>
);
