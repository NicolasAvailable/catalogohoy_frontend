import { Injectable, computed, inject, signal } from '@angular/core';
import { OrderAssignee, OrderService } from './order.service';

/**
 * Personas del equipo que pueden ser responsables de una orden (dueños y
 * miembros aceptados), para el selector de la orden, el filtro del listado y
 * mostrar "Responsable: Ana". Se carga una vez por tienda.
 */
@Injectable({ providedIn: 'root' })
export class OrderAssigneesService {
  private readonly orderService = inject(OrderService);
  public readonly list = signal<OrderAssignee[]>([]);
  private readonly byId = computed(() => new Map(this.list().map((p) => [p.id, p])));
  private loadedFor: number | null = null;

  public async load(tenantId: number, force = false): Promise<void> {
    if (!force && this.loadedFor === tenantId) return;
    this.loadedFor = tenantId;
    this.list.set(await this.orderService.listAssignees(tenantId));
  }

  /** Nombre del responsable, o null si la orden no tiene. */
  public nameFor(userId: number | null | undefined): string | null {
    if (userId == null) return null;
    return this.byId().get(userId)?.name ?? null;
  }
}
