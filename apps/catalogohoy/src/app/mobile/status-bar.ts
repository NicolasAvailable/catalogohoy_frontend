import { isIosApp, isNativeApp } from '@catalogohoy/core';

/** Barra del teléfono (hora y batería). En iPhone va encima de la app: solo se
 *  elige texto claro u oscuro. En Android va aparte y por defecto es negra con
 *  el texto oscuro (no se lee la hora), así que se pinta del color de la pantalla.
 *  Desde Android 15 el sistema ignora ese color: ahí sigue el tema del teléfono. */
export async function setStatusBar(background = '#FFFFFF', lightText = false): Promise<void> {
  if (!isNativeApp()) return;
  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar');
    const paints = !isIosApp() && Number(/Android (\d+)/.exec(navigator.userAgent)?.[1]) < 15;
    if (paints) await StatusBar.setBackgroundColor({ color: background });
    if (isIosApp() || paints) {
      await StatusBar.setStyle({ style: lightText ? Style.Dark : paints ? Style.Light : Style.Default });
    }
  } catch {
    /* sin el plugin queda como estaba */
  }
}
