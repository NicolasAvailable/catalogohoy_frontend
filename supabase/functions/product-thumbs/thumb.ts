import {
  ImageMagick,
  initializeImageMagick,
  MagickFormat,
} from "npm:@imagemagick/magick-wasm@0.0.30";

/** Ancho de la miniatura: las tarjetas miden hasta ~200 px CSS, a 3x = 600. */
export const THUMB_WIDTH = 600;
const THUMB_QUALITY = 78;

let ready: Promise<void> | null = null;
function init(): Promise<void> {
  ready ??= Deno.readFile(
    new URL("magick.wasm", import.meta.resolve("npm:@imagemagick/magick-wasm@0.0.30")),
  ).then((wasm) => initializeImageMagick(wasm));
  return ready;
}

/** Reduce la foto a THUMB_WIDTH y la pasa a WebP (respeta EXIF y transparencia). */
export async function makeThumb(source: Uint8Array): Promise<Uint8Array> {
  await init();
  return ImageMagick.read(source, (img) => {
    img.autoOrient();
    if (img.width > THUMB_WIDTH) {
      img.resize(THUMB_WIDTH, Math.round((img.height * THUMB_WIDTH) / img.width));
    }
    img.strip();
    img.quality = THUMB_QUALITY;
    // El buffer es memoria del wasm: hay que copiarlo antes de salir.
    return img.write(MagickFormat.WebP, (data) => new Uint8Array(data));
  });
}
