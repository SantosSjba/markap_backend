import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ApplicationRepository } from '../../../../identity/domain/repositories/application.repository';
import { APPLICATION_REPOSITORY } from '../../../../identity/domain/repositories/application.repository';
import { isIsoDay } from '../../../domain/reports/report-period';
import {
  PRODUCCION_MATERIAL_REPOSITORY,
  PRODUCCION_STOCK_SOURCE_TYPES,
  type ProduccionMaterialSupplierItem,
  type CreateProduccionMaterialPayload,
  type CreateProduccionStockMovementPayload,
  type ListProduccionMaterialsFilters,
  type ListProduccionStockMovementsFilters,
  type ProduccionMaterialRepository,
  type UpdateProduccionMaterialPayload,
} from '../../../domain/repositories/produccion-material.repository';

const SLUG = 'produccion';

function assertProduccion(slug: string) {
  if (slug.trim() !== SLUG) {
    throw new BadRequestException(
      'Solo aplica para applicationSlug produccion',
    );
  }
}

@Injectable()
export class ListProduccionMaterialsUseCase {
  constructor(
    @Inject(PRODUCCION_MATERIAL_REPOSITORY)
    private readonly repo: ProduccionMaterialRepository,
  ) {}

  execute(filters: ListProduccionMaterialsFilters) {
    return this.repo.list(filters);
  }
}

@Injectable()
export class GetProduccionMaterialByIdUseCase {
  constructor(
    @Inject(PRODUCCION_MATERIAL_REPOSITORY)
    private readonly repo: ProduccionMaterialRepository,
  ) {}

  async execute(id: string, applicationSlug?: string) {
    const row = await this.repo.findById(id, applicationSlug ?? SLUG);
    if (!row) throw new NotFoundException('Material no encontrado');
    return row;
  }
}

@Injectable()
export class CreateProduccionMaterialUseCase {
  constructor(
    @Inject(PRODUCCION_MATERIAL_REPOSITORY)
    private readonly repo: ProduccionMaterialRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
  ) {}

  async execute(
    applicationSlug: string,
    payload: CreateProduccionMaterialPayload,
  ) {
    assertProduccion(applicationSlug);
    const app = await this.applications.findBySlug(SLUG);
    if (!app?.id)
      throw new BadRequestException('Aplicación produccion no encontrada');

    return this.repo.create(app.id, payload);
  }
}

@Injectable()
export class UpdateProduccionMaterialUseCase {
  constructor(
    @Inject(PRODUCCION_MATERIAL_REPOSITORY)
    private readonly repo: ProduccionMaterialRepository,
  ) {}

  async execute(
    id: string,
    applicationSlug: string,
    payload: UpdateProduccionMaterialPayload,
  ) {
    assertProduccion(applicationSlug);
    const exists = await this.repo.findById(id, SLUG);
    if (!exists) throw new NotFoundException('Material no encontrado');
    return this.repo.update(id, payload);
  }
}

@Injectable()
export class DeleteProduccionMaterialUseCase {
  constructor(
    @Inject(PRODUCCION_MATERIAL_REPOSITORY)
    private readonly repo: ProduccionMaterialRepository,
  ) {}

  async execute(id: string, applicationSlug: string) {
    assertProduccion(applicationSlug);
    const exists = await this.repo.findById(id, SLUG);
    if (!exists) throw new NotFoundException('Material no encontrado');
    await this.repo.delete(id);
  }
}

@Injectable()
export class ListProduccionStockMovementsUseCase {
  constructor(
    @Inject(PRODUCCION_MATERIAL_REPOSITORY)
    private readonly repo: ProduccionMaterialRepository,
  ) {}

  async execute(filters: ListProduccionStockMovementsFilters) {
    if (
      filters.sourceType &&
      !(PRODUCCION_STOCK_SOURCE_TYPES as readonly string[]).includes(
        filters.sourceType,
      )
    )
      throw new BadRequestException(
        `El origen «${filters.sourceType}» no es válido.`,
      );
    for (const [label, v] of [
      ['desde', filters.from],
      ['hasta', filters.to],
    ] as const)
      if (v && !isIsoDay(v))
        throw new BadRequestException(
          `La fecha «${label}» (${v}) no es válida. Usa el formato AAAA-MM-DD.`,
        );
    if (filters.from && filters.to && filters.from > filters.to)
      throw new BadRequestException(
        'La fecha «desde» no puede ser posterior a «hasta».',
      );
    return this.repo.listMovements(filters);
  }
}

@Injectable()
export class CreateProduccionStockMovementUseCase {
  constructor(
    @Inject(PRODUCCION_MATERIAL_REPOSITORY)
    private readonly repo: ProduccionMaterialRepository,
  ) {}

  execute(
    applicationSlug: string,
    payload: CreateProduccionStockMovementPayload,
  ) {
    assertProduccion(applicationSlug);
    return this.repo.createMovement(SLUG, payload);
  }
}

@Injectable()
export class ListProduccionMaterialSuppliersUseCase {
  constructor(
    @Inject(PRODUCCION_MATERIAL_REPOSITORY)
    private readonly repo: ProduccionMaterialRepository,
  ) {}

  async execute(
    id: string,
    applicationSlug?: string,
  ): Promise<ProduccionMaterialSupplierItem[]> {
    const material = await this.repo.findById(id, applicationSlug ?? SLUG);
    if (!material) throw new NotFoundException('Material no encontrado');
    const { links, defaultSupplier } = await this.repo.listSupplierLinks(id);
    const defaultId = material.defaultSupplierId ?? defaultSupplier?.supplierId;
    const items: ProduccionMaterialSupplierItem[] = links.map((l) => ({
      ...l,
      isDefault: l.supplierId === defaultId,
    }));
    if (defaultSupplier && !items.some((i) => i.isDefault))
      items.push({
        ...defaultSupplier,
        linkId: null,
        supplierSku: null,
        notes: null,
        isDefault: true,
      });
    return items.sort(
      (a, b) =>
        Number(b.isDefault) - Number(a.isDefault) ||
        a.supplierName.localeCompare(b.supplierName),
    );
  }
}
