import { Capacitor, registerPlugin } from '@capacitor/core';

/**
 * Lector de códigos del iPhone (`@capacitor/barcode-scanner`, solo iOS). Pide el
 * permiso de cámara, abre el lector del sistema y no depende de descargar el
 * detector (WASM) ni de que la página sea https (versión en vivo de desarrollo).
 *
 * Se registra a mano para no traer al bundle la versión web del paquete. En
 * Android el paquete no se incluye (ver capacitor.config.ts): ahí se usa la
 * cámara de la página, que sí trae detector propio.
 */
const NAME = 'CapacitorBarcodeScanner';
interface NativeScanner {
  scanBarcode(options: Record<string, unknown>): Promise<{ ScanResult: string }>;
}
const plugin = registerPlugin<NativeScanner>(NAME);

/** Las versiones ya instaladas sin el lector siguen con la cámara de la página. */
export const hasNativeScanner = (): boolean =>
  Capacitor.getPlatform() === 'ios' && Capacitor.isPluginAvailable(NAME);

export type NativeScan =
  | { status: 'ok'; code: string }
  | { status: 'cancelled' | 'denied' | 'failed' };

export async function nativeScan(hint: string, cancelLabel: string): Promise<NativeScan> {
  try {
    const { ScanResult } = await plugin.scanBarcode({
      hint: 17, // cualquier tipo de código
      scanInstructions: hint,
      scanButton: false,
      scanText: ' ',
      cameraDirection: 1, // trasera
      scanOrientation: 1, // vertical
      cancelButtonAccessibilityLabel: cancelLabel,
      vibrateOnScan: true,
    });
    const code = ScanResult?.trim();
    return code ? { status: 'ok', code } : { status: 'cancelled' };
  } catch (e) {
    const code = (e as { code?: string })?.code;
    if (code === 'OS-PLUG-BARC-0006') return { status: 'cancelled' };
    return { status: code === 'OS-PLUG-BARC-0007' ? 'denied' : 'failed' };
  }
}
