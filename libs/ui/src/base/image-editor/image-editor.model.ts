/** Rectángulo en píxeles de la imagen ya rotada/volteada. */
export interface ImageEditorRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Trazo a mano alzada. `points` es una lista plana [x0, y0, x1, y1, …] y
 *  `width` va en píxeles de imagen (no de pantalla), así el grosor es el mismo
 *  al exportar en resolución completa. */
export interface ImageEditorStroke {
  color: string;
  width: number;
  points: number[];
}

/** Texto sobre la imagen; (x, y) es el centro, `size` en píxeles de imagen. */
export interface ImageEditorText {
  id: number;
  x: number;
  y: number;
  text: string;
  color: string;
  size: number;
}

export type ImageEditorRotation = 0 | 90 | 180 | 270;

/** Estado no destructivo del editor: se aplica sobre el archivo ORIGINAL, así
 *  reabrir el editor permite deshacer un recorte o mover un texto sin perder
 *  calidad. Todas las coordenadas están en el espacio de la imagen ya
 *  transformada (rotación + volteo). */
export interface ImageEditorState {
  rotation: ImageEditorRotation;
  flipH: boolean;
  crop: ImageEditorRect;
  strokes: ImageEditorStroke[];
  texts: ImageEditorText[];
}

export interface ImageEditorResult {
  /** Imagen final (recortada + anotada). Si no hubo cambios, es el original. */
  file: File;
  /** Estado para reabrir el editor sobre el original. */
  state: ImageEditorState;
}

export type ImageEditorTool = 'crop' | 'draw' | 'text';

export type ImageEditorAspect = 'free' | 'original' | '1:1' | '4:5' | '16:9';
