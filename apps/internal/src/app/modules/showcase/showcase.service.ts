import { Injectable } from '@angular/core';
import { SupabaseClientProvider } from '@catalogohoy/core';
import { E } from '@shared/domain';
import { Either } from '@sweet-monads/either';
import { ShowcaseMetrics, ShowcaseRange } from './showcase.model';

@Injectable({ providedIn: 'root' })
export class ShowcaseService {
  private readonly client = SupabaseClientProvider.getInstance();

  async getMetrics(range: ShowcaseRange): Promise<Either<Error, ShowcaseMetrics>> {
    const { data, error } = await this.client.rpc(
      'platform_showcase_metrics_admin',
      { p_days: range === 'all' ? null : Number(range) }
    );
    if (error) return E.left(new Error(error.message));
    const m = data as ShowcaseMetrics;
    return E.right({
      ...m,
      series: m.series ?? [],
      byCurrency: m.byCurrency ?? [],
      byCountry: m.byCountry ?? [],
      subscribersByPlan: m.subscribersByPlan ?? [],
      subscribersByChannel: m.subscribersByChannel ?? [],
    });
  }
}
