import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BusinessReferencePort } from '../../../../../shared/application/ports/business-reference.port';
import type { ApplicationRepository } from '../../../../identity/domain/repositories/application.repository';
import { APPLICATION_REPOSITORY } from '../../../../identity/domain/repositories/application.repository';
import { PRODUCCION_NUMBERING_SERIES_KEYS } from '../../../domain/constants/produccion-config.defaults';
import {
  PRODUCCION_CONFIG_REPOSITORY,
  type ProduccionConfigRepository,
} from '../../../domain/repositories/produccion-config.repository';
import {
  PRODUCCION_FURNITURE_REPOSITORY,
  type CreateProduccionFurniturePayload,
  type ListProduccionFurnitureFilters,
  type ProduccionFurnitureBomLineInput,
  type ProduccionFurnitureBomLineRequest,
  type ProduccionFurnitureDetail,
  type ProduccionFurnitureRepository,
  type UpdateProduccionFurniturePayload,
} from '../../../domain/repositories/produccion-furniture.repository';
import { buildFurnitureCatalogCode } from '../../../domain/utils/produccion-code.util';

const SLUG = 'produccion';

export type CreateProduccionFurnitureCommand = Omit<
  CreateProduccionFurniturePayload,
  'code' | 'bomLines'
> & {
  /** Opcional: si falta se genera `MUE-<CATEGORÍA>-nnnn` con la serie FURNITURE. */
  code?: string;
  bomLines?: ProduccionFurnitureBomLineRequest[];
};

export type UpdateProduccionFurnitureCommand = Omit<
  UpdateProduccionFurniturePayload,
  'bomLines'
> & { bomLines?: ProduccionFurnitureBomLineRequest[] };

/**
 * Resuelve las líneas BOM: con `materialId` copia nombre, unidad y costo promedio vigente del
 * material (snapshot); sin vínculo exige nombre y unidad y conserva el costo manual.
 */
async function resolveBomLines(
  repo: ProduccionFurnitureRepository,
  applicationId: string,
  lines: ProduccionFurnitureBomLineRequest[],
): Promise<ProduccionFurnitureBomLineInput[]> {
  const ids = [
    ...new Set(lines.map((l) => l.materialId?.trim()).filter(Boolean)),
  ] as string[];
  const found = ids.length
    ? await repo.findMaterialsByIds(applicationId, ids)
    : [];
  const byId = new Map(found.map((m) => [m.id, m]));
  return lines.map((l) => {
    const materialId = l.materialId?.trim() || null;
    if (materialId) {
      const m = byId.get(materialId);
      if (!m) {
        throw new BadRequestException(
          'Uno de los materiales de la lista no existe en el almacén',
        );
      }
      return {
        materialId,
        materialName: m.name,
        unit: m.unit,
        quantity: l.quantity,
        unitCost: m.avgUnitCost > 0 ? m.avgUnitCost : m.unitCost,
        wastePercent: l.wastePercent ?? null,
        notes: l.notes ?? null,
      };
    }
    if (!l.materialName?.trim() || !l.unit?.trim()) {
      throw new BadRequestException(
        'Cada línea sin material del almacén requiere nombre y unidad',
      );
    }
    return {
      materialId: null,
      materialName: l.materialName,
      unit: l.unit,
      quantity: l.quantity,
      unitCost: l.unitCost ?? null,
      wastePercent: l.wastePercent ?? null,
      notes: l.notes ?? null,
    };
  });
}

async function findFurnitureCategory(
  config: ProduccionConfigRepository,
  applicationId: string,
  category: string,
) {
  const cats = await config.listFurnitureCategories(applicationId);
  const key = category.trim().toLowerCase();
  return (
    cats.find(
      (c) =>
        c.code.toLowerCase() === key || c.label.trim().toLowerCase() === key,
    ) ?? null
  );
}

async function allocateCatalogCode(
  config: ProduccionConfigRepository,
  references: BusinessReferencePort,
  applicationId: string,
  category: string,
): Promise<string> {
  const label =
    (await findFurnitureCategory(config, applicationId, category))?.label ??
    category;
  for (let i = 0; i < 50; i++) {
    const seq = await config.allocateNextNumber(
      applicationId,
      PRODUCCION_NUMBERING_SERIES_KEYS.FURNITURE,
    );
    const code = buildFurnitureCatalogCode(label, seq);
    if (
      !(await references.catalogCodeExists('produccion', applicationId, code))
    )
      return code;
  }
  throw new BadRequestException('No se pudo generar un código de mueble libre');
}

function assertProduccion(slug: string) {
  if (slug.trim() !== SLUG) {
    throw new BadRequestException(
      'Solo aplica para applicationSlug produccion',
    );
  }
}

@Injectable()
export class ListProduccionFurnitureUseCase {
  constructor(
    @Inject(PRODUCCION_FURNITURE_REPOSITORY)
    private readonly repo: ProduccionFurnitureRepository,
  ) {}

  execute(filters: ListProduccionFurnitureFilters) {
    return this.repo.list(filters);
  }
}

@Injectable()
export class GetProduccionFurnitureStatsUseCase {
  constructor(
    @Inject(PRODUCCION_FURNITURE_REPOSITORY)
    private readonly repo: ProduccionFurnitureRepository,
  ) {}

  execute(applicationSlug?: string) {
    return this.repo.getStats(applicationSlug ?? SLUG);
  }
}

@Injectable()
export class GetProduccionFurnitureByIdUseCase {
  constructor(
    @Inject(PRODUCCION_FURNITURE_REPOSITORY)
    private readonly repo: ProduccionFurnitureRepository,
  ) {}

  async execute(
    id: string,
    applicationSlug?: string,
  ): Promise<ProduccionFurnitureDetail> {
    const row = await this.repo.findById(id, applicationSlug ?? SLUG);
    if (!row) throw new NotFoundException('Mueble no encontrado');
    return row;
  }
}

@Injectable()
export class CreateProduccionFurnitureUseCase {
  constructor(
    @Inject(PRODUCCION_FURNITURE_REPOSITORY)
    private readonly repo: ProduccionFurnitureRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
    private readonly references: BusinessReferencePort,
    @Inject(PRODUCCION_CONFIG_REPOSITORY)
    private readonly config: ProduccionConfigRepository,
  ) {}

  async execute(
    applicationSlug: string,
    payload: CreateProduccionFurnitureCommand,
  ) {
    assertProduccion(applicationSlug);
    const app = await this.applications.findBySlug(SLUG);
    if (!app?.id)
      throw new BadRequestException('Aplicación produccion no encontrada');

    const bomLines = payload.bomLines
      ? await resolveBomLines(this.repo, app.id, payload.bomLines)
      : undefined;

    let code = payload.code?.trim() ?? '';
    if (code) {
      const dup = await this.references.catalogCodeExists(
        'produccion',
        app.id,
        code,
      );
      if (dup)
        throw new BadRequestException('Ya existe un mueble con ese código');
    } else {
      code = await allocateCatalogCode(
        this.config,
        this.references,
        app.id,
        payload.category,
      );
    }

    return this.repo.create(app.id, { ...payload, code, bomLines });
  }
}

@Injectable()
export class UpdateProduccionFurnitureUseCase {
  constructor(
    @Inject(PRODUCCION_FURNITURE_REPOSITORY)
    private readonly repo: ProduccionFurnitureRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
  ) {}

  async execute(
    id: string,
    applicationSlug: string,
    payload: UpdateProduccionFurnitureCommand,
  ) {
    assertProduccion(applicationSlug);
    const exists = await this.repo.findById(id, SLUG);
    if (!exists) throw new NotFoundException('Mueble no encontrado');
    let bomLines: ProduccionFurnitureBomLineInput[] | undefined;
    if (payload.bomLines) {
      const app = await this.applications.findBySlug(SLUG);
      if (!app?.id)
        throw new BadRequestException('Aplicación produccion no encontrada');
      bomLines = await resolveBomLines(this.repo, app.id, payload.bomLines);
    }
    return this.repo.update(id, { ...payload, bomLines });
  }
}

@Injectable()
export class PromoteProduccionFurnitureUseCase {
  constructor(
    @Inject(PRODUCCION_FURNITURE_REPOSITORY)
    private readonly repo: ProduccionFurnitureRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
    private readonly references: BusinessReferencePort,
    @Inject(PRODUCCION_CONFIG_REPOSITORY)
    private readonly config: ProduccionConfigRepository,
  ) {}

  async execute(
    id: string,
    applicationSlug: string,
    payload: { category: string },
  ) {
    assertProduccion(applicationSlug);
    const current = await this.repo.findById(id, SLUG);
    if (!current) throw new NotFoundException('Mueble no encontrado');
    if (!current.isCustom)
      throw new ConflictException('El mueble ya está en el catálogo');
    const category = payload.category?.trim();
    if (!category) throw new BadRequestException('Indica la categoría');
    const app = await this.applications.findBySlug(SLUG);
    if (!app?.id)
      throw new BadRequestException('Aplicación produccion no encontrada');

    const match = await findFurnitureCategory(this.config, app.id, category);
    if (!match) throw new BadRequestException('La categoría no existe');

    const code = await allocateCatalogCode(
      this.config,
      this.references,
      app.id,
      match.label,
    );
    return this.repo.promote(id, {
      category: match.code,
      code,
      legacyCode: current.legacyCode ?? current.code,
    });
  }
}

@Injectable()
export class DeleteProduccionFurnitureUseCase {
  constructor(
    @Inject(PRODUCCION_FURNITURE_REPOSITORY)
    private readonly repo: ProduccionFurnitureRepository,
  ) {}

  async execute(id: string, applicationSlug: string) {
    assertProduccion(applicationSlug);
    const exists = await this.repo.findById(id, SLUG);
    if (!exists) throw new NotFoundException('Mueble no encontrado');
    await this.repo.delete(id);
  }
}
