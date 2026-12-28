import { E } from '@shared/domain';
import { Profile } from './profile.model';

export interface NotificationPreferences {
  notifyPlanExpiry: boolean;
  notifyNewOrdersEmail: boolean;
  notifyWeeklyReportEmail: boolean;
  notifyOrdersInapp: boolean;
  notifyLowStock: boolean;
  lowStockThreshold: number;
  /** Recordatorios de cobranza de órdenes a crédito (CAT-79). */
  notifyCreditReminders: boolean;
  creditReminderDays: number;
  /** Avisos de facturas de proveedores por vencer / vencidas (Gastos). */
  notifyExpenseReminders: boolean;
}

export interface PersonalData {
  name: string;
  /** E.164 (+584121234567) o '' para borrarlo. */
  phone: string;
}

export interface BaseProfileService {
  profile(): Promise<E.Either<Error, Profile>>;
  updateName(name: string): Promise<E.Either<Error, void>>;
  /** Guarda nombre y teléfono (Datos personales) en una sola escritura. */
  updatePersonalData(data: PersonalData): Promise<E.Either<Error, void>>;
  updatePassword(password: string): Promise<E.Either<Error, void>>;
  updateNotificationPreferences(prefs: NotificationPreferences): Promise<E.Either<Error, void>>;
  deleteAccount(): Promise<E.Either<Error, void>>;
}
