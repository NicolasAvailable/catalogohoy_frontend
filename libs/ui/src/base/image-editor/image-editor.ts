import {
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  HostListener,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { NgClass, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { IconComponent } from '../icon';
import {
  ImageEditorAspect,
  ImageEditorRect,
  ImageEditorResult,
  ImageEditorRotation,
  ImageEditorState,
  ImageEditorStroke,
  ImageEditorText,
  ImageEditorTool,
} from './image-editor.model';

type CropHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w';

/** Lado máximo de la copia de trabajo que se pinta en pantalla. */
const PREVIEW_MAX_SIDE = 2048;
/** Lado máximo de la imagen exportada (WhatsApp recomprime igual). */
const EXPORT_MAX_SIDE = 2560;
/** Tamaño mínimo del recorte, en píxeles de imagen. */
const MIN_CROP = 24;
/** Límite de imagen de la Cloud API de WhatsApp. */
const MAX_OUTPUT_BYTES = 5 * 1024 * 1024;

/**
 * Editor de imágenes estilo WhatsApp Business Web: recortar (libre o con
 * proporción fija), rotar, voltear, dibujar a mano alzada y agregar texto, con
 * deshacer/rehacer. Trabaja en canvas, sin dependencias.
 *
 * Es no destructivo: recibe el archivo original + (opcional) el estado de una
 * edición previa y devuelve el archivo final junto al estado, para poder
 * reabrirlo y seguir editando sobre el original.
 */
@Component({
  selector: 'ui-image-editor',
  standalone: true,
  imports: [
    NgClass,
    NgTemplateOutlet,
    FormsModule,
    IconComponent,
    TranslocoPipe,
  ],
  templateUrl: './image-editor.html',
  host: { class: 'contents' },
})
export class ImageEditorComponent {
  private readonly destroyRef = inject(DestroyRef);

  /** Archivo original a editar. */
  public readonly file = input.required<File>();
  /** Estado de una edición previa sobre el mismo `file` (para reabrir). */
  public readonly initialState = input<ImageEditorState | null>(null);
  /** Herramienta con la que abre. */
  public readonly initialTool = input<ImageEditorTool>('crop');
  /** Texto del botón de confirmar. */
  public readonly doneLabel = input('Listo');

  public readonly done = output<ImageEditorResult>();
  public readonly cancelled = output<void>();

  protected readonly colors = [
    '#ffffff',
    '#000000',
    '#ef4444',
    '#f97316',
    '#facc15',
    '#22c55e',
    '#3b82f6',
    '#a855f7',
    '#ec4899',
  ];
  protected readonly aspects: { id: ImageEditorAspect; label: string }[] = [
    { id: 'free', label: 'Libre' },
    { id: 'original', label: 'Original' },
    { id: '1:1', label: '1:1' },
    { id: '4:5', label: '4:5' },
    { id: '16:9', label: '16:9' },
  ];

  // ------------------------------------------------------------------ estado
  protected readonly loading = signal(true);
  protected readonly loadError = signal(false);
  protected readonly exporting = signal(false);
  protected readonly tool = signal<ImageEditorTool>('crop');
  protected readonly aspect = signal<ImageEditorAspect>('free');
  protected readonly color = signal('#ef4444');
  /** Grosor del pincel en px de PANTALLA (se convierte a px de imagen). */
  protected readonly brushSize = signal(6);
  /** Tamaño del texto relativo al lado corto del recorte (%). */
  protected readonly textScale = signal(8);
  protected readonly textDraft = signal('');
  protected readonly selectedTextId = signal<number | null>(null);

  private readonly rotation = signal<ImageEditorRotation>(0);
  private readonly flipH = signal(false);
  protected readonly crop = signal<ImageEditorRect>({ x: 0, y: 0, w: 1, h: 1 });
  private readonly strokes = signal<ImageEditorStroke[]>([]);
  private readonly texts = signal<ImageEditorText[]>([]);

  private readonly undoStack = signal<ImageEditorState[]>([]);
  private readonly redoStack = signal<ImageEditorState[]>([]);
  protected readonly canUndo = computed(() => this.undoStack().length > 0);
  protected readonly canRedo = computed(() => this.redoStack().length > 0);

  /** Imagen original decodificada (sin transformar). */
  private readonly source = signal<HTMLImageElement | null>(null);
  /** Copia de trabajo rotada/volteada, reducida para pintar rápido. */
  private preview: HTMLCanvasElement | null = null;
  private previewFactor = 1;
  private nextTextId = 1;

  /** Tamaño disponible del escenario (px CSS). */
  private readonly stage = signal({ w: 0, h: 0 });

  private readonly stageEl = viewChild<ElementRef<HTMLDivElement>>('stage');
  private readonly canvasEl =
    viewChild<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly textInput =
    viewChild<ElementRef<HTMLInputElement>>('textInput');

  /** Dimensiones de la imagen ya rotada. */
  protected readonly dims = computed(() => {
    const img = this.source();
    if (!img) return { w: 1, h: 1 };
    const w0 = img.naturalWidth;
    const h0 = img.naturalHeight;
    return this.rotation() % 180 === 0 ? { w: w0, h: h0 } : { w: h0, h: w0 };
  });

  /** Región visible: la imagen entera al recortar, solo el recorte si no. */
  private readonly view = computed<ImageEditorRect>(() => {
    if (this.tool() === 'crop') {
      const d = this.dims();
      return { x: 0, y: 0, w: d.w, h: d.h };
    }
    return this.crop();
  });

  /** Escala px-imagen → px-CSS para que la vista quepa en el escenario. */
  protected readonly scale = computed(() => {
    const v = this.view();
    const s = this.stage();
    if (!s.w || !s.h || !v.w || !v.h) return 0;
    return Math.min(s.w / v.w, s.h / v.h);
  });

  protected readonly canvasSize = computed(() => {
    const v = this.view();
    const k = this.scale();
    return { w: Math.round(v.w * k), h: Math.round(v.h * k) };
  });

  /** Caja de recorte en px CSS (solo herramienta recortar). */
  protected readonly cropBox = computed(() => {
    const c = this.crop();
    const k = this.scale();
    return { left: c.x * k, top: c.y * k, width: c.w * k, height: c.h * k };
  });

  protected readonly selectedText = computed(
    () => this.texts().find((t) => t.id === this.selectedTextId()) ?? null
  );

  // ------------------------------------------------- interacción en curso
  private cropDrag: {
    handle: CropHandle;
    start: ImageEditorRect;
    px: number;
    py: number;
  } | null = null;
  private liveStroke: ImageEditorStroke | null = null;
  private textDrag: { id: number; dx: number; dy: number } | null = null;
  /** Estado antes del gesto actual: se apila en undo solo si algo cambió. */
  private gestureBefore: ImageEditorState | null = null;
  private rafId = 0;

  constructor() {
    // Cargar el archivo (y el estado previo, si lo hay).
    effect(() => {
      const file = this.file();
      untracked(() => this.load(file));
    });

    effect(() => this.tool.set(this.initialTool()));

    // Medir el escenario (cambia con la ventana / rotación del móvil).
    effect((onCleanup) => {
      const el = this.stageEl()?.nativeElement;
      if (!el || typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(() => {
        const r = el.getBoundingClientRect();
        this.stage.set({ w: Math.max(0, r.width), h: Math.max(0, r.height) });
      });
      ro.observe(el);
      onCleanup(() => ro.disconnect());
    });

    // Repintar ante cualquier cambio relevante.
    effect(() => {
      this.source();
      this.rotation();
      this.flipH();
      this.view();
      this.canvasSize();
      this.strokes();
      this.texts();
      this.tool();
      this.selectedTextId();
      this.canvasEl();
      untracked(() => this.requestRender());
    });

    this.destroyRef.onDestroy(() => cancelAnimationFrame(this.rafId));
  }

  // ================================================================ carga
  private load(file: File): void {
    this.loading.set(true);
    this.loadError.set(false);
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      URL.revokeObjectURL(url);
      this.source.set(img);
      const prev = untracked(() => this.initialState());
      if (prev && this.stateFits(prev, img)) {
        this.applyState(prev);
        this.nextTextId = Math.max(0, ...prev.texts.map((t) => t.id)) + 1;
      } else {
        this.applyState(this.pristineState(img));
      }
      this.undoStack.set([]);
      this.redoStack.set([]);
      this.rebuildPreview();
      this.loading.set(false);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      this.loading.set(false);
      this.loadError.set(true);
    };
    img.src = url;
  }

  private pristineState(img: HTMLImageElement): ImageEditorState {
    return {
      rotation: 0,
      flipH: false,
      crop: { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight },
      strokes: [],
      texts: [],
    };
  }

  /** El estado guardado corresponde a esta imagen (mismas dimensiones). */
  private stateFits(s: ImageEditorState, img: HTMLImageElement): boolean {
    const w = s.rotation % 180 === 0 ? img.naturalWidth : img.naturalHeight;
    const h = s.rotation % 180 === 0 ? img.naturalHeight : img.naturalWidth;
    return s.crop.x + s.crop.w <= w + 1 && s.crop.y + s.crop.h <= h + 1;
  }

  // ============================================================ historial
  private snapshot(): ImageEditorState {
    return {
      rotation: this.rotation(),
      flipH: this.flipH(),
      crop: { ...this.crop() },
      strokes: this.strokes().map((s) => ({ ...s, points: [...s.points] })),
      texts: this.texts().map((t) => ({ ...t })),
    };
  }

  private applyState(s: ImageEditorState): void {
    const rebuild = s.rotation !== this.rotation() || s.flipH !== this.flipH();
    this.rotation.set(s.rotation);
    this.flipH.set(s.flipH);
    this.crop.set({ ...s.crop });
    this.strokes.set(s.strokes.map((x) => ({ ...x, points: [...x.points] })));
    this.texts.set(s.texts.map((t) => ({ ...t })));
    if (!this.texts().some((t) => t.id === this.selectedTextId())) {
      this.selectedTextId.set(null);
    }
    if (rebuild) this.rebuildPreview();
  }

  /** Apila el estado actual antes de un cambio discreto. */
  private record(): void {
    this.pushUndo(this.snapshot());
  }

  private pushUndo(s: ImageEditorState): void {
    this.undoStack.update((st) => [...st.slice(-49), s]);
    this.redoStack.set([]);
  }

  undo(): void {
    const st = this.undoStack();
    if (!st.length) return;
    this.redoStack.update((r) => [...r, this.snapshot()]);
    this.undoStack.set(st.slice(0, -1));
    this.applyState(st[st.length - 1]);
  }

  redo(): void {
    const st = this.redoStack();
    if (!st.length) return;
    this.undoStack.update((u) => [...u, this.snapshot()]);
    this.redoStack.set(st.slice(0, -1));
    this.applyState(st[st.length - 1]);
  }

  /** Vuelve a la imagen original (deshacible). */
  reset(): void {
    const img = this.source();
    if (!img) return;
    this.record();
    this.aspect.set('free');
    this.applyState(this.pristineState(img));
  }

  // ======================================================== herramientas
  setTool(tool: ImageEditorTool): void {
    this.commitDraftText();
    this.selectedTextId.set(null);
    this.tool.set(tool);
    if (tool === 'text') {
      setTimeout(() => this.textInput()?.nativeElement.focus(), 0);
    }
  }

  setColor(color: string): void {
    this.color.set(color);
    const sel = this.selectedText();
    if (sel && sel.color !== color) {
      this.record();
      this.texts.update((l) =>
        l.map((t) => (t.id === sel.id ? { ...t, color } : t))
      );
    }
  }

  // ------------------------------------------------------------- recorte
  private aspectRatio(a: ImageEditorAspect): number | null {
    const d = this.dims();
    switch (a) {
      case 'original':
        return d.w / d.h;
      case '1:1':
        return 1;
      case '4:5':
        return 4 / 5;
      case '16:9':
        return 16 / 9;
      default:
        return null;
    }
  }

  setAspect(a: ImageEditorAspect): void {
    this.aspect.set(a);
    const ratio = this.aspectRatio(a);
    if (ratio === null) return;
    this.record();
    this.crop.set(this.fitRatio(ratio));
  }

  /** Mayor rectángulo con esa proporción, centrado en el recorte actual. */
  private fitRatio(ratio: number): ImageEditorRect {
    const d = this.dims();
    let w = d.w;
    let h = w / ratio;
    if (h > d.h) {
      h = d.h;
      w = h * ratio;
    }
    const c = this.crop();
    const cx = c.x + c.w / 2;
    const cy = c.y + c.h / 2;
    return {
      x: clamp(cx - w / 2, 0, d.w - w),
      y: clamp(cy - h / 2, 0, d.h - h),
      w,
      h,
    };
  }

  /** Rota 90° la imagen (y con ella recorte, trazos y textos). */
  rotate(dir: 1 | -1): void {
    if (!this.source()) return;
    this.record();
    const { w: W, h: H } = this.dims();
    // (x, y) → horario: (H − y, x) · antihorario: (y, W − x)
    const pt = (x: number, y: number): [number, number] =>
      dir === 1 ? [H - y, x] : [y, W - x];
    const c = this.crop();
    const [ax, ay] = pt(c.x, c.y);
    const [bx, by] = pt(c.x + c.w, c.y + c.h);
    this.crop.set({
      x: Math.min(ax, bx),
      y: Math.min(ay, by),
      w: Math.abs(bx - ax),
      h: Math.abs(by - ay),
    });
    this.mapAnnotations(pt);
    // La vista final es F∘R: con volteo activo, rotar la vista a la derecha
    // equivale a rotar el original a la izquierda.
    const step = (dir === 1) !== this.flipH() ? 90 : 270;
    this.rotation.set(((this.rotation() + step) % 360) as ImageEditorRotation);
    this.rebuildPreview();
    const ratio = this.aspectRatio(this.aspect());
    if (ratio !== null && Math.abs(ratio - 1) > 1e-6)
      this.crop.set(this.fitRatio(ratio));
  }

  /** Espejo horizontal. */
  flip(): void {
    if (!this.source()) return;
    this.record();
    const { w: W } = this.dims();
    const c = this.crop();
    this.crop.set({ ...c, x: W - c.x - c.w });
    this.mapAnnotations((x, y) => [W - x, y]);
    this.flipH.set(!this.flipH());
    this.rebuildPreview();
  }

  private mapAnnotations(pt: (x: number, y: number) => [number, number]): void {
    this.strokes.update((list) =>
      list.map((s) => {
        const points: number[] = [];
        for (let i = 0; i < s.points.length; i += 2) {
          const [x, y] = pt(s.points[i], s.points[i + 1]);
          points.push(x, y);
        }
        return { ...s, points };
      })
    );
    this.texts.update((list) =>
      list.map((t) => {
        const [x, y] = pt(t.x, t.y);
        return { ...t, x, y };
      })
    );
  }

  onCropPointerDown(event: PointerEvent, handle: CropHandle): void {
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    const p = this.toImage(event);
    this.gestureBefore = this.snapshot();
    this.cropDrag = { handle, start: { ...this.crop() }, px: p.x, py: p.y };
  }

  onCropPointerMove(event: PointerEvent): void {
    const drag = this.cropDrag;
    if (!drag) return;
    event.preventDefault();
    const p = this.toImage(event);
    const { w: W, h: H } = this.dims();
    const s = drag.start;

    if (drag.handle === 'move') {
      this.crop.set({
        ...s,
        x: clamp(s.x + p.x - drag.px, 0, W - s.w),
        y: clamp(s.y + p.y - drag.py, 0, H - s.h),
      });
      return;
    }

    const ratio = this.aspectRatio(this.aspect());
    const px = clamp(p.x, 0, W);
    const py = clamp(p.y, 0, H);
    const h = drag.handle;

    // Esquinas: el ancla es la esquina opuesta.
    if (h === 'nw' || h === 'ne' || h === 'sw' || h === 'se') {
      const sx = h.includes('e') ? 1 : -1;
      const sy = h.includes('s') ? 1 : -1;
      const ax = sx === 1 ? s.x : s.x + s.w;
      const ay = sy === 1 ? s.y : s.y + s.h;
      const maxW = sx === 1 ? W - ax : ax;
      const maxH = sy === 1 ? H - ay : ay;
      let w = Math.max(MIN_CROP, (px - ax) * sx);
      let hh = Math.max(MIN_CROP, (py - ay) * sy);
      if (ratio !== null) {
        w = Math.max(w, hh * ratio);
        w = Math.min(w, maxW, maxH * ratio);
        hh = w / ratio;
      } else {
        w = Math.min(w, maxW);
        hh = Math.min(hh, maxH);
      }
      this.crop.set({
        x: sx === 1 ? ax : ax - w,
        y: sy === 1 ? ay : ay - hh,
        w,
        h: hh,
      });
      return;
    }

    // Bordes (solo en modo libre).
    let { x, y, w, h: hh } = s;
    if (h === 'e') w = clamp(px - s.x, MIN_CROP, W - s.x);
    if (h === 's') hh = clamp(py - s.y, MIN_CROP, H - s.y);
    if (h === 'w') {
      const right = s.x + s.w;
      x = clamp(px, 0, right - MIN_CROP);
      w = right - x;
    }
    if (h === 'n') {
      const bottom = s.y + s.h;
      y = clamp(py, 0, bottom - MIN_CROP);
      hh = bottom - y;
    }
    this.crop.set({ x, y, w, h: hh });
  }

  onCropPointerUp(): void {
    if (!this.cropDrag) return;
    this.cropDrag = null;
    this.finishGesture();
  }

  // ---------------------------------------------- dibujo y texto (canvas)
  onCanvasPointerDown(event: PointerEvent): void {
    const tool = this.tool();
    if (tool === 'crop' || !this.scale()) return;
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    const p = this.toImage(event);

    if (tool === 'draw') {
      this.gestureBefore = this.snapshot();
      this.liveStroke = {
        color: this.color(),
        width: this.brushSize() / this.scale(),
        points: [p.x, p.y],
      };
      this.requestRender();
      return;
    }

    // Texto: tocar uno lo selecciona y permite arrastrarlo.
    const hit = this.hitText(p.x, p.y);
    if (hit) {
      this.commitDraftText();
      this.selectedTextId.set(hit.id);
      this.textDraft.set(hit.text);
      this.color.set(hit.color);
      this.gestureBefore = this.snapshot();
      this.textDrag = { id: hit.id, dx: p.x - hit.x, dy: p.y - hit.y };
    } else {
      this.commitDraftText();
      this.selectedTextId.set(null);
      this.textDraft.set('');
    }
  }

  onCanvasPointerMove(event: PointerEvent): void {
    if (this.liveStroke) {
      event.preventDefault();
      const p = this.toImage(event);
      const pts = this.liveStroke.points;
      const lx = pts[pts.length - 2];
      const ly = pts[pts.length - 1];
      // Ignorar micro-movimientos (< 1 px de pantalla).
      if (Math.hypot(p.x - lx, p.y - ly) * this.scale() < 1) return;
      pts.push(p.x, p.y);
      this.requestRender();
      return;
    }
    if (this.textDrag) {
      event.preventDefault();
      const p = this.toImage(event);
      const { id, dx, dy } = this.textDrag;
      this.texts.update((l) =>
        l.map((t) => (t.id === id ? { ...t, x: p.x - dx, y: p.y - dy } : t))
      );
    }
  }

  onCanvasPointerUp(): void {
    if (this.liveStroke) {
      const stroke = this.liveStroke;
      this.liveStroke = null;
      this.strokes.update((l) => [...l, stroke]);
      this.finishGesture();
      return;
    }
    if (this.textDrag) {
      this.textDrag = null;
      this.finishGesture();
    }
  }

  private finishGesture(): void {
    const before = this.gestureBefore;
    this.gestureBefore = null;
    if (before && JSON.stringify(before) !== JSON.stringify(this.snapshot())) {
      this.pushUndo(before);
    }
  }

  /** Escribir en el input: edita el texto seleccionado en vivo. */
  onTextDraftChange(value: string): void {
    this.textDraft.set(value);
    const sel = this.selectedText();
    if (!sel) return;
    if (!this.gestureBefore) this.gestureBefore = this.snapshot();
    this.texts.update((l) =>
      l.map((t) => (t.id === sel.id ? { ...t, text: value } : t))
    );
  }

  onTextScaleChange(value: number): void {
    this.textScale.set(value);
    const sel = this.selectedText();
    if (!sel) return;
    if (!this.gestureBefore) this.gestureBefore = this.snapshot();
    const size = this.textSizePx();
    this.texts.update((l) =>
      l.map((t) => (t.id === sel.id ? { ...t, size } : t))
    );
  }

  /** Enter / "Agregar": crea el texto o cierra la edición del seleccionado. */
  submitText(): void {
    if (this.selectedText()) {
      this.commitDraftText();
      this.selectedTextId.set(null);
      this.textDraft.set('');
      return;
    }
    const text = this.textDraft().trim();
    if (!text) return;
    this.record();
    const c = this.crop();
    const id = this.nextTextId++;
    this.texts.update((l) => [
      ...l,
      {
        id,
        x: c.x + c.w / 2,
        y: c.y + c.h / 2,
        text,
        color: this.color(),
        size: this.textSizePx(),
      },
    ]);
    this.textDraft.set('');
  }

  deleteSelectedText(): void {
    const sel = this.selectedText();
    if (!sel) return;
    this.commitDraftText();
    this.record();
    this.texts.update((l) => l.filter((t) => t.id !== sel.id));
    this.selectedTextId.set(null);
    this.textDraft.set('');
  }

  /** Cierra una edición en vivo del texto seleccionado (un paso de undo).
   *  Si quedó vacío, lo elimina. */
  private commitDraftText(): void {
    const sel = this.selectedText();
    if (sel && !sel.text.trim()) {
      this.texts.update((l) => l.filter((t) => t.id !== sel.id));
    }
    if (!this.cropDrag && !this.liveStroke && !this.textDrag)
      this.finishGesture();
  }

  private textSizePx(): number {
    const c = this.crop();
    return Math.max(8, (Math.min(c.w, c.h) * this.textScale()) / 100);
  }

  private hitText(x: number, y: number): ImageEditorText | null {
    const ctx = this.measureCtx();
    const list = this.texts();
    for (let i = list.length - 1; i >= 0; i--) {
      const b = textBounds(ctx, list[i]);
      const pad = list[i].size * 0.3;
      if (
        x >= b.x - pad &&
        x <= b.x + b.w + pad &&
        y >= b.y - pad &&
        y <= b.y + b.h + pad
      ) {
        return list[i];
      }
    }
    return null;
  }

  private measureCanvas: HTMLCanvasElement | null = null;
  private measureCtx(): CanvasRenderingContext2D {
    this.measureCanvas ??= document.createElement('canvas');
    return this.measureCanvas.getContext('2d')!;
  }

  /** Puntero (px de pantalla) → px de imagen transformada. */
  private toImage(event: PointerEvent): { x: number; y: number } {
    const canvas = this.canvasEl()?.nativeElement;
    const k = this.scale() || 1;
    const v = this.view();
    if (!canvas) return { x: 0, y: 0 };
    const r = canvas.getBoundingClientRect();
    return {
      x: v.x + (event.clientX - r.left) / k,
      y: v.y + (event.clientY - r.top) / k,
    };
  }

  // ============================================================== pintar
  private rebuildPreview(): void {
    const img = this.source();
    if (!img) return;
    this.preview = renderTransformed(
      img,
      this.rotation(),
      this.flipH(),
      PREVIEW_MAX_SIDE
    );
    this.previewFactor = this.preview.width / this.dims().w;
    this.requestRender();
  }

  private requestRender(): void {
    cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame(() => this.render());
  }

  private render(): void {
    const canvas = this.canvasEl()?.nativeElement;
    const preview = this.preview;
    const size = this.canvasSize();
    if (!canvas || !preview || !size.w || !size.h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.round(size.w * dpr);
    const ch = Math.round(size.h * dpr);
    if (canvas.width !== cw) canvas.width = cw;
    if (canvas.height !== ch) canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const v = this.view();
    const f = this.previewFactor;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(preview, v.x * f, v.y * f, v.w * f, v.h * f, 0, 0, cw, ch);

    const k = (this.scale() || 1) * dpr;
    ctx.setTransform(k, 0, 0, k, -v.x * k, -v.y * k);
    const strokes = this.liveStroke
      ? [...this.strokes(), this.liveStroke]
      : this.strokes();
    drawAnnotations(ctx, strokes, this.texts());

    // Marco del texto seleccionado.
    const sel = this.tool() === 'text' ? this.selectedText() : null;
    if (sel) {
      const b = textBounds(ctx, sel);
      const pad = sel.size * 0.25;
      ctx.save();
      ctx.lineWidth = (1.5 / k) * dpr;
      ctx.setLineDash([(6 / k) * dpr, (4 / k) * dpr]);
      ctx.strokeStyle = '#ffffff';
      ctx.strokeRect(b.x - pad, b.y - pad, b.w + pad * 2, b.h + pad * 2);
      ctx.restore();
    }
  }

  // ============================================================= exportar
  private isPristine(s: ImageEditorState): boolean {
    const img = this.source();
    if (!img) return true;
    return (
      s.rotation === 0 &&
      !s.flipH &&
      s.strokes.length === 0 &&
      s.texts.length === 0 &&
      s.crop.x < 0.5 &&
      s.crop.y < 0.5 &&
      Math.abs(s.crop.w - img.naturalWidth) < 0.5 &&
      Math.abs(s.crop.h - img.naturalHeight) < 0.5
    );
  }

  async confirm(): Promise<void> {
    const img = this.source();
    if (!img || this.exporting()) return;
    this.commitDraftText();
    this.selectedTextId.set(null);
    const state = this.snapshot();
    // Sin cambios → se devuelve el original intacto (sin recomprimir).
    if (this.isPristine(state)) {
      this.done.emit({ file: this.file(), state });
      return;
    }
    this.exporting.set(true);
    try {
      const file = await exportImage(img, state, this.file());
      this.done.emit({ file, state });
    } finally {
      this.exporting.set(false);
    }
  }

  cancel(): void {
    this.cancelled.emit();
  }

  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    const typing = (event.target as HTMLElement | null)?.tagName === 'INPUT';
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (typing && this.selectedText()) {
        this.submitText();
        return;
      }
      this.cancel();
      return;
    }
    const mod = event.metaKey || event.ctrlKey;
    if (mod && !typing && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) this.redo();
      else this.undo();
      return;
    }
    if (mod && !typing && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      this.redo();
      return;
    }
    if (
      !typing &&
      (event.key === 'Delete' || event.key === 'Backspace') &&
      this.selectedText()
    ) {
      event.preventDefault();
      this.deleteSelectedText();
    }
  }
}

// ==================================================================== helpers
function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), Math.max(min, max));
}

/** Canvas con la imagen rotada (horario) y luego volteada, a escala
 *  `min(1, maxSide / ladoMayor)`. */
function renderTransformed(
  img: HTMLImageElement,
  rotation: ImageEditorRotation,
  flipH: boolean,
  maxSide: number
): HTMLCanvasElement {
  const w0 = img.naturalWidth;
  const h0 = img.naturalHeight;
  const W = rotation % 180 === 0 ? w0 : h0;
  const H = rotation % 180 === 0 ? h0 : w0;
  const k = Math.min(1, maxSide / Math.max(W, H));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(W * k));
  canvas.height = Math.max(1, Math.round(H * k));
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.scale(canvas.width / W, canvas.height / H);
  if (flipH) {
    ctx.translate(W, 0);
    ctx.scale(-1, 1);
  }
  if (rotation === 90) {
    ctx.translate(h0, 0);
    ctx.rotate(Math.PI / 2);
  } else if (rotation === 180) {
    ctx.translate(w0, h0);
    ctx.rotate(Math.PI);
  } else if (rotation === 270) {
    ctx.translate(0, w0);
    ctx.rotate(-Math.PI / 2);
  }
  ctx.drawImage(img, 0, 0);
  return canvas;
}

function textFont(t: ImageEditorText): string {
  return `700 ${t.size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
}

function textBounds(
  ctx: CanvasRenderingContext2D,
  t: ImageEditorText
): { x: number; y: number; w: number; h: number } {
  ctx.save();
  ctx.font = textFont(t);
  const w = ctx.measureText(t.text || ' ').width;
  ctx.restore();
  const h = t.size * 1.2;
  return { x: t.x - w / 2, y: t.y - h / 2, w, h };
}

/** Claro → contorno oscuro y viceversa, para que el texto se lea sobre
 *  cualquier foto. */
function outlineFor(hex: string): string {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  return luma > 140 ? 'rgba(0,0,0,0.65)' : 'rgba(255,255,255,0.85)';
}

function drawAnnotations(
  ctx: CanvasRenderingContext2D,
  strokes: ImageEditorStroke[],
  texts: ImageEditorText[]
): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes) {
    const p = s.points;
    ctx.strokeStyle = s.color;
    ctx.fillStyle = s.color;
    ctx.lineWidth = s.width;
    if (p.length <= 2) {
      ctx.beginPath();
      ctx.arc(p[0], p[1], s.width / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    // Curva suavizada por puntos medios.
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length - 2; i += 2) {
      const mx = (p[i] + p[i + 2]) / 2;
      const my = (p[i + 1] + p[i + 3]) / 2;
      ctx.quadraticCurveTo(p[i], p[i + 1], mx, my);
    }
    ctx.lineTo(p[p.length - 2], p[p.length - 1]);
    ctx.stroke();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const t of texts) {
    if (!t.text) continue;
    ctx.font = textFont(t);
    ctx.lineWidth = Math.max(1, t.size * 0.14);
    ctx.strokeStyle = outlineFor(t.color);
    ctx.strokeText(t.text, t.x, t.y);
    ctx.fillStyle = t.color;
    ctx.fillText(t.text, t.x, t.y);
  }
  ctx.restore();
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number
): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** Renderiza el estado en resolución completa (con tope) y lo devuelve como
 *  archivo. PNG si el original era PNG (respeta transparencia) salvo que pase
 *  de 5 MB; si no, JPEG (WhatsApp solo acepta JPEG/PNG). */
async function exportImage(
  img: HTMLImageElement,
  s: ImageEditorState,
  original: File
): Promise<File> {
  const c = s.crop;
  const f = Math.min(1, EXPORT_MAX_SIDE / Math.max(c.w, c.h));
  const W = s.rotation % 180 === 0 ? img.naturalWidth : img.naturalHeight;
  const H = s.rotation % 180 === 0 ? img.naturalHeight : img.naturalWidth;
  const full = renderTransformed(img, s.rotation, s.flipH, Math.max(W, H) * f);
  const kx = full.width / W;
  const ky = full.height / H;

  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(c.w * kx));
  out.height = Math.max(1, Math.round(c.h * ky));
  const ctx = out.getContext('2d')!;

  const draw = (opaque: boolean) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, out.width, out.height);
    if (opaque) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, out.width, out.height);
    }
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(full, -c.x * kx, -c.y * ky);
    ctx.setTransform(kx, 0, 0, ky, -c.x * kx, -c.y * ky);
    drawAnnotations(ctx, s.strokes, s.texts);
  };

  const base = (original.name || 'imagen').replace(/\.[^.]+$/, '') || 'imagen';
  if (original.type === 'image/png') {
    draw(false);
    const png = await canvasToBlob(out, 'image/png');
    if (png && png.size <= MAX_OUTPUT_BYTES) {
      return new File([png], `${base}.png`, { type: 'image/png' });
    }
  }
  draw(true);
  let quality = 0.9;
  let jpg = await canvasToBlob(out, 'image/jpeg', quality);
  while (jpg && jpg.size > MAX_OUTPUT_BYTES && quality > 0.5) {
    quality -= 0.15;
    jpg = await canvasToBlob(out, 'image/jpeg', quality);
  }
  if (!jpg) return original;
  return new File([jpg], `${base}.jpg`, { type: 'image/jpeg' });
}
