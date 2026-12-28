import { isIosApp } from '@catalogohoy/core';

/** Hora y batería en blanco para las pantallas oscuras de la app (iPhone). En
 *  Android la barra va fuera de la app, con su propio fondo: no se toca. */
export async function setLightStatusBarText(light: boolean): Promise<void> {
  if (!isIosApp()) return;
  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar');
    await StatusBar.setStyle({ style: light ? Style.Dark : Style.Default });
  } catch {
    /* sin el plugin queda como estaba */
  }
}
