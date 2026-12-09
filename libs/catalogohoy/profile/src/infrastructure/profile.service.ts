import { Injectable } from '@angular/core';
import {
  clearNativeSlug,
  isNativeApp,
  SupabaseClientProvider,
} from '@catalogohoy/core';
import { E } from '@shared/domain';
import { Either } from '@sweet-monads/either';
import { BaseProfileService, NotificationPreferences, PersonalData } from '../domain';
import { ProfileMapper } from './mappers';

@Injectable({
  providedIn: 'root',
})
export class ProfileService implements BaseProfileService {
  private readonly client = SupabaseClientProvider.getInstance();

  public async profile(): Promise<Either<Error, any>> {
    const { data: profile, error } = await this.client.rpc(
      'get_my_profile_with_tenants'
    );
    if (error) {
      return E.left(error);
    }

    // Fetch logos from tenant_ecommerce_config for all tenants
    const tenantIds = profile.tenants.map((t: any) => t.id);
    if (tenantIds.length > 0) {
      const { data: configs } = await this.client
        .from('tenant_ecommerce_config')
        .select('tenant_id, logo')
        .in('tenant_id', tenantIds);

      if (configs) {
        const logoMap = new Map(
          configs.map((c: any) => [c.tenant_id, c.logo])
        );
        profile.tenants = profile.tenants.map((t: any) => ({
          ...t,
          logo: logoMap.get(t.id) ?? null,
        }));
      }
    }

    // Cuentas que nunca guardaron el teléfono en el perfil: mostramos el
    // WhatsApp obligatorio que dejaron al registrarse (user_metadata).
    if (!profile.user?.phone) {
      const { data: session } = await this.client.auth.getSession();
      const fromSignup = session.session?.user?.user_metadata?.['store_whatsapp'];
      if (typeof fromSignup === 'string' && fromSignup.trim()) {
        profile.user.phone = fromSignup.trim();
      }
    }

    return E.right(ProfileMapper.toDomain(profile));
  }

  public async updateName(name: string): Promise<Either<Error, void>> {
    const { data } = await this.client.auth.getUser();
    if (data.user === null) {
      return E.left(new Error('User not authenticated'));
    }
    const { error } = await this.client
      .from('users')
      .update({
        name,
        updated_at: new Date().toISOString(),
      })
      .eq('auth_user_id', data.user.id)
      .select();
    if (error) {
      return E.left(error);
    }
    return E.right(undefined);
  }

  public async updatePersonalData(
    personal: PersonalData
  ): Promise<Either<Error, void>> {
    const { data } = await this.client.auth.getUser();
    if (data.user === null) {
      return E.left(new Error('User not authenticated'));
    }
    const { error } = await this.client
      .from('users')
      .update({
        name: personal.name,
        phone: personal.phone.trim() || null,
        updated_at: new Date().toISOString(),
      })
      .eq('auth_user_id', data.user.id);
    if (error) {
      return E.left(new Error(error.message));
    }
    return E.right(undefined);
  }

  public async updatePassword(password: string): Promise<Either<Error, void>> {
    const { error } = await this.client.auth.updateUser({
      password,
    });

    if (error) {
      return E.left(new Error(error.message));
    } else {
      return E.right(undefined);
    }
  }

  public async updateNotificationPreferences(
    prefs: NotificationPreferences
  ): Promise<Either<Error, void>> {
    const { data: auth } = await this.client.auth.getUser();
    if (auth.user === null) {
      return E.left(new Error('User not authenticated'));
    }
    const { error } = await this.client
      .from('users')
      .update({
        notify_plan_expiry: prefs.notifyPlanExpiry,
        notify_new_orders_email: prefs.notifyNewOrdersEmail,
        notify_weekly_report_email: prefs.notifyWeeklyReportEmail,
        notify_orders_inapp: prefs.notifyOrdersInapp,
        notify_low_stock: prefs.notifyLowStock,
        low_stock_threshold: prefs.lowStockThreshold,
        notify_credit_reminders: prefs.notifyCreditReminders,
        credit_reminder_days: prefs.creditReminderDays,
        notify_expense_reminders: prefs.notifyExpenseReminders,
        updated_at: new Date().toISOString(),
      })
      .eq('auth_user_id', auth.user.id);
    if (error) return E.left(new Error(error.message));
    return E.right(undefined);
  }

  public async deleteAccount(): Promise<Either<Error, void>> {
    const { error } = await this.client.functions.invoke('delete-account');

    if (error) {
      // `functions.invoke` devuelve un error genérico ("Edge Function returned
      // a non-2xx status code") cuando la función responde 4xx/5xx. El motivo
      // real (p. ej. una violación de foreign key en el borrado) viaja en el
      // body de la respuesta, accesible vía `error.context` (una Response).
      // Lo extraemos para mostrar la causa concreta en el toast.
      let detail = error.message;
      try {
        const ctx = (error as { context?: Response }).context;
        const body = await ctx?.json?.();
        if (body?.error) {
          detail = body.error;
          if (Array.isArray(body.cleanupErrors) && body.cleanupErrors.length) {
            detail += ` (${body.cleanupErrors.join('; ')})`;
          }
        }
      } catch {
        /* si el body no es JSON, dejamos el mensaje genérico */
      }
      return E.left(new Error(detail));
    }

    await this.client.auth.signOut();
    if (isNativeApp()) {
      // En nativo no hay auth.catalogohoy.com (saldría del shell): limpiamos el
      // slug cacheado y hard-reload al login in-app.
      clearNativeSlug();
      window.location.href = '/login';
    } else {
      window.location.href = 'https://auth.catalogohoy.com';
    }
    return E.right(undefined);
  }

  /** True si la cuenta se creó/inicia con Google (OAuth). Esas cuentas no
   *  tienen contraseña propia — la administra Google — así que el perfil
   *  oculta el cambio de contraseña y muestra una nota. */
  public async isGoogleAccount(): Promise<boolean> {
    const { data } = await this.client.auth.getUser();
    return data.user?.app_metadata?.['provider'] === 'google';
  }
}
