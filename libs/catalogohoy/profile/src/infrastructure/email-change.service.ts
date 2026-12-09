import { Injectable } from '@angular/core';
import { SupabaseClientProvider } from '@catalogohoy/core';
import { E } from '@shared/domain';
import { Either } from '@sweet-monads/either';

/** Canal para el código del paso 1 (verificar que eres el dueño de la cuenta). */
export type EmailChangeChannel = 'email' | 'whatsapp' | 'push';

export interface EmailChangeOptions {
  email: string;
  /** false = el correo actual no recibe correos (relay privado de Apple, typos). */
  emailDeliverable: boolean;
  isAppleRelay: boolean;
  /** La cuenta tiene una identidad de Apple (se puede verificar con Apple en iOS). */
  apple: boolean;
  /** La cuenta ya entra con correo y contraseña. */
  hasPassword: boolean;
  channels: { id: EmailChangeChannel; hint: string }[];
}

/** Error de la edge `change-email`: `code` es el código que devuelve la función
 *  (invalid_code, email_taken, …) para traducirlo en el front. */
export class EmailChangeError extends Error {
  constructor(
    public readonly code: string,
    public readonly attemptsLeft?: number
  ) {
    super(code);
  }
}

/**
 * Cambiar el correo de la cuenta vía la edge `change-email` (ver su cabecera
 * para el flujo completo). Paso 1: verificar al dueño (código al correo actual,
 * WhatsApp, push o Apple). Paso 2: código al correo nuevo y confirmar.
 */
@Injectable({ providedIn: 'root' })
export class EmailChangeService {
  private readonly client = SupabaseClientProvider.getInstance();

  private async call<T>(body: Record<string, unknown>): Promise<Either<EmailChangeError, T>> {
    const { data, error } = await this.client.functions.invoke('change-email', { body });
    if (error) {
      let code = 'server_error';
      let attemptsLeft: number | undefined;
      try {
        const ctx = (error as { context?: Response }).context;
        const payload = await ctx?.json?.();
        if (payload?.error) code = String(payload.error);
        if (typeof payload?.attemptsLeft === 'number') attemptsLeft = payload.attemptsLeft;
      } catch {
        /* sin body: error de red */
        code = 'network_error';
      }
      return E.left(new EmailChangeError(code, attemptsLeft));
    }
    return E.right(data as T);
  }

  public options() {
    return this.call<EmailChangeOptions>({ action: 'options' });
  }

  public sendCurrentCode(channel: EmailChangeChannel) {
    return this.call<{ requestId: string; channel: EmailChangeChannel; hint: string }>({
      action: 'send_current',
      channel,
    });
  }

  public verifyCurrentCode(requestId: string, code: string) {
    return this.call<{ ok: true }>({ action: 'verify_current', requestId, code });
  }

  /** App iOS: verificar con un idToken fresco de "Iniciar sesión con Apple". */
  public verifyWithApple(idToken: string) {
    return this.call<{ requestId: string }>({ action: 'verify_apple', idToken });
  }

  public sendNewEmailCode(requestId: string, newEmail: string) {
    return this.call<{ ok: true; hint: string }>({ action: 'send_new', requestId, newEmail });
  }

  public async confirmNewEmail(
    requestId: string,
    code: string,
    password?: string
  ): Promise<Either<EmailChangeError, { email: string; passwordSet: boolean }>> {
    const res = await this.call<{ ok: true; email: string; passwordSet: boolean }>({
      action: 'confirm_new',
      requestId,
      code,
      ...(password ? { password } : {}),
    });
    // El JWT de la sesión trae el correo viejo: lo renovamos para que el
    // resto de la app vea el nuevo.
    if (res.isRight()) await this.client.auth.refreshSession().catch(() => undefined);
    return res;
  }
}
