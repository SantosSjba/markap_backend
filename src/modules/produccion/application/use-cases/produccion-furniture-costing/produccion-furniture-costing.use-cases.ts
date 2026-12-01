import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  computeEffectiveBomQty,
  computeFurnitureUnitCost,
  suggestUnitPrice,
} from '../../../domain/costing/furniture-cost.calculator';
import { round2 } from '../../../domain/utils/round';
import {
  PRODUCCION_FURNITURE_COSTING_REPOSITORY,
  type CreateCostingSnapshotPayload,
  type CostingTotalsDto,
  type FurnitureCostingDetail,
  type FurnitureCostingInputs,
  type ProduccionFurnitureCostingRepository,
  type UpdateFurnitureCostingPayload,
} from '../../../domain/repositories/produccion-furniture-costing.repository';

const SLUG = 'produccion';

export interface FurnitureCostingQuery {
  utility?: number;
  currency?: string;
  exchangeRate?: number;
}

/**
 * Costeo legacy con la MISMA lógica que `GET /produccion-furniture/:id/costing`: costo promedio
 * vigente de almacén, desperdicio y calculadora de dominio. Conserva la forma de respuesta.
 */
async function loadUnifiedDetail(
  repo: ProduccionFurnitureCostingRepository,
  furnitureId: string,
  slug: string,
): Promise<FurnitureCostingDetail> {
  const [detail, inputs] = await Promise.all([
    repo.getCosting(furnitureId, slug),
    repo.getCostingInputs(furnitureId, slug),
  ]);
  if (!detail || !inputs) throw new NotFoundException('Mueble no encontrado');
  const calc = computeFurnitureCosting(inputs, {});
  const byId = new Map(calc.lines.bom.map((l) => [l.id, l]));
  const referencePrice = detail.referencePrice;
  const totalCost = calc.breakdown.total;
  const marginAmount = round2(referencePrice - totalCost);
  const totals: CostingTotalsDto = {
    materials: calc.breakdown.materials,
    labor: calc.breakdown.labor,
    extras: calc.breakdown.extras,
    totalCost,
    referencePrice: round2(referencePrice),
    marginAmount,
    marginPercent:
      referencePrice > 0 ? round2((marginAmount / referencePrice) * 100) : null,
  };
  return {
    ...detail,
    materials: detail.materials.map((m) => {
      const l = byId.get(m.id);
      return l ? { ...m, unitCost: l.unitCost, lineTotal: l.subtotal } : m;
    }),
    totals,
  };
}

function assertProduccion(slug: string) {
  if (slug.trim() !== SLUG) {
    throw new BadRequestException(
      'Solo aplica para applicationSlug produccion',
    );
  }
}

@Injectable()
export class GetProduccionFurnitureCostingUseCase {
  constructor(
    @Inject(PRODUCCION_FURNITURE_COSTING_REPOSITORY)
    private readonly repo: ProduccionFurnitureCostingRepository,
  ) {}

  async execute(furnitureId: string, applicationSlug?: string) {
    return loadUnifiedDetail(this.repo, furnitureId, applicationSlug ?? SLUG);
  }
}

@Injectable()
export class UpdateProduccionFurnitureCostingUseCase {
  constructor(
    @Inject(PRODUCCION_FURNITURE_COSTING_REPOSITORY)
    private readonly repo: ProduccionFurnitureCostingRepository,
  ) {}

  async execute(
    furnitureId: string,
    applicationSlug: string,
    payload: UpdateFurnitureCostingPayload,
  ) {
    assertProduccion(applicationSlug);
    try {
      await this.repo.updateCosting(furnitureId, SLUG, payload);
    } catch {
      throw new NotFoundException('Mueble no encontrado');
    }
    return loadUnifiedDetail(this.repo, furnitureId, SLUG);
  }
}

@Injectable()
export class CreateProduccionFurnitureCostingSnapshotUseCase {
  constructor(
    @Inject(PRODUCCION_FURNITURE_COSTING_REPOSITORY)
    private readonly repo: ProduccionFurnitureCostingRepository,
  ) {}

  async execute(
    furnitureId: string,
    applicationSlug: string,
    payload: CreateCostingSnapshotPayload,
  ) {
    assertProduccion(applicationSlug);
    const detail = await loadUnifiedDetail(this.repo, furnitureId, SLUG);
    return this.repo.createSnapshot(furnitureId, SLUG, payload, detail.totals);
  }
}

@Injectable()
export class ListProduccionFurnitureCostingSnapshotsUseCase {
  constructor(
    @Inject(PRODUCCION_FURNITURE_COSTING_REPOSITORY)
    private readonly repo: ProduccionFurnitureCostingRepository,
  ) {}

  execute(furnitureId: string, applicationSlug?: string) {
    return this.repo.listSnapshots(furnitureId, applicationSlug ?? SLUG);
  }
}

export function computeFurnitureCosting(
  data: FurnitureCostingInputs,
  query: FurnitureCostingQuery,
) {
  const { settings } = data;
  const baseCurrency = settings.baseCurrency;
  const currency = (query.currency?.trim() || baseCurrency).toUpperCase();
  const utilityPercent = query.utility ?? settings.defaultUtilityPercent;
  if (!Number.isFinite(utilityPercent) || utilityPercent < 0) {
    throw new BadRequestException('La utilidad no puede ser negativa');
  }
  let exchangeRate: number | null = null;
  if (currency !== baseCurrency) {
    if (query.exchangeRate == null || !Number.isFinite(query.exchangeRate)) {
      throw new BadRequestException(
        `Indica el tipo de cambio para calcular en ${currency}`,
      );
    }
    if (query.exchangeRate <= 0) {
      throw new BadRequestException(
        'El tipo de cambio debe ser mayor que cero',
      );
    }
    exchangeRate = query.exchangeRate;
  }

  const bomLines = data.bom.map((l) => {
    const linked = l.materialId != null && l.material != null;
    const unitCost = linked
      ? l.material!.avgUnitCost > 0
        ? l.material!.avgUnitCost
        : l.material!.unitCost
      : (l.unitCost ?? 0);
    return {
      line: l,
      linked,
      unitCost,
      calc: {
        quantity: l.quantity,
        wastePercent: l.wastePercent,
        categoryAppliesWaste: linked ? l.material!.categoryAppliesWaste : false,
        unitCost,
      },
    };
  });

  const breakdown = computeFurnitureUnitCost({
    bom: bomLines.map((b) => b.calc),
    labor: data.labor,
    extras: data.extras,
    woodWastePercent: settings.woodWastePercent,
  });

  return {
    furnitureId: data.furnitureId,
    currency,
    baseCurrency,
    exchangeRate,
    utilityPercent,
    breakdown,
    suggestedUnitPrice: suggestUnitPrice(
      breakdown.total,
      utilityPercent,
      exchangeRate,
    ),
    lines: {
      bom: bomLines.map((b) => {
        const effectiveQty = computeEffectiveBomQty(
          b.calc,
          settings.woodWastePercent,
        );
        return {
          id: b.line.id,
          materialId: b.line.materialId,
          description: b.line.materialName,
          unit: b.line.unit,
          effectiveQty,
          unitCost: b.unitCost,
          subtotal: round2(effectiveQty * b.unitCost),
          linkedToInventory: b.linked,
        };
      }),
    },
  };
}

@Injectable()
export class ComputeProduccionFurnitureCostingUseCase {
  constructor(
    @Inject(PRODUCCION_FURNITURE_COSTING_REPOSITORY)
    private readonly repo: ProduccionFurnitureCostingRepository,
  ) {}

  async execute(
    furnitureId: string,
    query: FurnitureCostingQuery,
    applicationSlug?: string,
  ) {
    const data = await this.repo.getCostingInputs(
      furnitureId,
      applicationSlug ?? SLUG,
    );
    if (!data) throw new NotFoundException('Mueble no encontrado');
    return computeFurnitureCosting(data, query);
  }
}
