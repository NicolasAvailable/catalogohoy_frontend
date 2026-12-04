import { AdminFrame, Snap, Veil } from "../AdminFrame";
import { SceneCursor } from "../SceneCursor";
import * as S from "../snaps/orders";
import { hooks, timeline } from "../timeline";

// Órdenes (/admin/orders), con las pantallas reales del panel: primero la
// lista (llega la orden #72 arriba), después el Tablero, donde la orden se
// arrastra de Pendiente a Completada. Duración 16 s.

export const ORDERS_MS = 16000;
export const ordersSteps = [
  { id: "lista", label: "Lista de órdenes", from: 0 },
  { id: "nueva", label: "Llega una orden", from: 7 },
  { id: "tablero", label: "Vista Tablero", from: 30 },
  { id: "mover", label: "Mover de estado", from: 50 },
  { id: "completada", label: "Completada", from: 63 },
] as const;

const T = { arrive: 8, board: 30, grab: 52, drop: 61 };
const ROW = 73; // alto de una fila de la tabla (px reales)
const tl = timeline("ord");
const A = {
  list: tl.show(0, T.board + 0.6, "none", 0.8),
  board: tl.show(T.board + 0.6, 100, "none", 0.8),
  tbody: tl.frames([[0, `transform:translateY(-${ROW}px)`], [T.arrive, `transform:translateY(-${ROW}px)`], [T.arrive + 2.5, "transform:none"]], "cubic-bezier(.3,1.3,.5,1)"),
  row: tl.frames([[0, "opacity:0;background:#e8f0ff"], [T.arrive + 0.8, "opacity:0;background:#e8f0ff"], [T.arrive + 2.5, "opacity:1;background:#e8f0ff"], [T.arrive + 14, "opacity:1;background:#e8f0ff"], [T.arrive + 18, "opacity:1;background:#fff"]], "ease-out"),
  tabPress: tl.press(T.board),
  card: tl.frames([
    [0, "transform:none;box-shadow:0 0 0 2px #3e7bfa;opacity:1"], [T.grab, "transform:none;box-shadow:0 0 0 2px #3e7bfa;opacity:1"],
    [T.grab + 1.2, "transform:translate(4px,-6px) rotate(2deg);box-shadow:0 18px 30px -10px #0f172a59;opacity:1"],
    [T.drop - 4.4, "transform:translate(4px,-6px) rotate(2deg);box-shadow:0 18px 30px -10px #0f172a59;opacity:1"],
    [T.drop - 1.2, "transform:translate(492px,-6px) rotate(2deg);box-shadow:0 18px 30px -10px #0f172a59;opacity:1"],
    [T.drop, "transform:translate(488px,0);box-shadow:none;opacity:0"], [100, "transform:translate(488px,0);opacity:0"],
  ]),
  slot: tl.frames([[0, "max-height:200px"], [T.drop + 0.2, "max-height:200px"], [T.drop + 2.2, "max-height:0"]], "ease-in-out"),
  slotDone: tl.frames([[0, "max-height:0"], [T.drop - 1.6, "max-height:0"], [T.drop, "max-height:200px"]], "ease-in-out"),
  cardDone: tl.frames([[0, "opacity:0;box-shadow:0 0 0 2px #22c55e"], [T.drop - 0.05, "opacity:0;box-shadow:0 0 0 2px #22c55e"], [T.drop, "opacity:1;box-shadow:0 0 0 2px #22c55e"], [T.drop + 14, "opacity:1;box-shadow:0 0 0 2px #22c55e"], [T.drop + 20, "opacity:1;box-shadow:0 0 0 0 #22c55e00"]]),
  a: tl.on(0, T.drop), b: tl.on(T.drop),
};
const css = hooks(".ord-list", { row72: A.row, tabBoard: A.tabPress })
  + hooks(".ord-board", { card72: A.card, slot72: A.slot, slot72done: A.slotDone, card72done: A.cardDone, "cnt-Pend-a": A.a, "cnt-Pend-b": A.b, "cnt-Comp-a": A.a, "cnt-Comp-b": A.b })
  + `.ord-list tbody{animation:${A.tbody.animation}}.ord-list thead{position:relative;z-index:1;background:#fff}`
  + `.ord-board [data-ov]{overflow-x:visible!important;overflow-y:clip!important}.ord-board [data-a^="slot72"]{overflow:visible}.ord-board [data-a="slot72"]{position:relative;z-index:5}.ord-board [data-stack]{display:inline-grid}.ord-board [data-stack]>*{grid-area:1/1;text-align:center}`;

export const OrdersScene = () => (
  <AdminFrame active="ordenes" url="/admin/orders" real style={{ ["--adm-dur" as string]: `${ORDERS_MS}ms` }}>
    <style>{S.css}{tl.css()}{css}</style>
    <Snap html={S.list} className="adm-layer-real ord-list" style={A.list} />
    <Snap html={S.board} className="adm-layer-real ord-board" style={A.board} />
    <SceneCursor taps={[
      { t: T.board, at: ".ord-list [data-a=tabBoard]" },
      { t: T.grab, at: ".ord-board [data-a=card72]" },
      { t: T.drop, at: ".ord-board [data-a=slot72done]", dy: 40, click: false },
    ]} />
    <Veil />
  </AdminFrame>
);
