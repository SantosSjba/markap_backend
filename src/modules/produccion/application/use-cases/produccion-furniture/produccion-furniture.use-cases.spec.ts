import { BadRequestException, ConflictException } from '@nestjs/common';
import type { BusinessReferencePort } from '../../../../../shared/application/ports/business-reference.port';
import type { ApplicationRepository } from '../../../../identity/domain/repositories/application.repository';
import type { ProduccionConfigRepository } from '../../../domain/repositories/produccion-config.repository';
import type {
  CreateProduccionFurniturePayload,
  ListProduccionFurnitureFilters,
  ProduccionFurnitureDetail,
  ProduccionFurnitureRepository,
  ProduccionMaterialSnapshot,
  UpdateProduccionFurniturePayload,
} from '../../../domain/repositories/produccion-furniture.repository';
import {
  CreateProduccionFurnitureUseCase,
  ListProduccionFurnitureUseCase,
  PromoteProduccionFurnitureUseCase,
  UpdateProduccionFurnitureUseCase,
} from './produccion-furniture.use-cases';

function detail(
  over: Partial<ProduccionFurnitureDetail> = {},
): ProduccionFurnitureDetail {
  return {
    id: 'f1',
    code: 'MED-2026-QUISPE-0001',
    name: 'Mesa',
    category: 'comedor',
    description: null,
    widthCm: null,
    depthCm: null,
    heightCm: null,
    referencePrice: 0,
    referencePriceCurrency: 'PEN',
    technicalSheetUrl: null,
    notes: null,
    isActive: true,
    isCustom: true,
    customClientName: 'Quispe',
    originQuotationId: null,
    originQuotationCode: null,
    finish: null,
    material: null,
    finishedStockQty: 0,
    finishedStockAvgCost: 0,
    legacyCode: null,
    images: [],
    bomLines: [],
    updatedAt: new Date().toISOString(),
    ...over,
  };
}

class FakeFurnitureRepo implements ProduccionFurnitureRepository {
  rows = new Map<string, ProduccionFurnitureDetail>();
  materials: ProduccionMaterialSnapshot[] = [];
  lastList?: ListProduccionFurnitureFilters;
  created?: CreateProduccionFurniturePayload;
  updated?: UpdateProduccionFurniturePayload;
  list(f: ListProduccionFurnitureFilters) {
    this.lastList = f;
    const data = [...this.rows.values()]
      .filter((r) => f.includeCustom || !r.isCustom)
      .map((r) => ({ ...r, imageCount: 0, bomLineCount: 0 }));
    return Promise.resolve({ data, total: data.length, page: 1, limit: 20 });
  }
  getStats() {
    return Promise.resolve({ total: 0, active: 0, inactive: 0 });
  }
  findById(id: string) {
    return Promise.resolve(this.rows.get(id) ?? null);
  }
  create(_app: string, payload: CreateProduccionFurniturePayload) {
    this.created = payload;
    const d = detail({ id: 'new', code: payload.code, isCustom: false });
    this.rows.set('new', d);
    return Promise.resolve(d);
  }
  update(id: string, payload: UpdateProduccionFurniturePayload) {
    this.updated = payload;
    return Promise.resolve(this.rows.get(id)!);
  }
  delete() {
    return Promise.resolve();
  }
  findMaterialsByIds(_app: string, ids: string[]) {
    return Promise.resolve(this.materials.filter((m) => ids.includes(m.id)));
  }
  promote(
    id: string,
    p: { category: string; code: string; legacyCode: string | null },
  ) {
    const cur = this.rows.get(id)!;
    const next = {
      ...cur,
      isCustom: false,
      category: p.category,
      code: p.code,
      legacyCode: p.legacyCode,
    };
    this.rows.set(id, next);
    return Promise.resolve(next);
  }
}

function setup() {
  const repo = new FakeFurnitureRepo();
  const applications = {
    findBySlug: () => Promise.resolve({ id: 'app1' }),
  } as unknown as ApplicationRepository;
  const existing = new Set<string>();
  const references = {
    catalogCodeExists: (_a: string, _id: string, code: string) =>
      Promise.resolve(existing.has(code)),
  } as unknown as BusinessReferencePort;
  let seq = 4;
  const config = {
    listFurnitureCategories: () =>
      Promise.resolve([
        {
          id: '1',
          code: 'comedor',
          label: 'Comedor',
          sortOrder: 0,
          isActive: true,
        },
        {
          id: '2',
          code: 'sala',
          label: 'Sala de Estar',
          sortOrder: 1,
          isActive: true,
        },
      ]),
    allocateNextNumber: () => Promise.resolve(++seq),
  } as unknown as ProduccionConfigRepository;
  return { repo, applications, references, config, existing };
}

describe('ListProduccionFurnitureUseCase', () => {
  it('excluye isCustom salvo includeCustom=true', async () => {
    const { repo } = setup();
    repo.rows.set(
      'a',
      detail({ id: 'a', isCustom: false, code: 'MUE-COMEDOR-0001' }),
    );
    repo.rows.set('b', detail({ id: 'b', isCustom: true }));
    const uc = new ListProduccionFurnitureUseCase(repo);
    const base = { applicationSlug: 'produccion', page: 1, limit: 20 };
    expect((await uc.execute(base)).data.map((r) => r.id)).toEqual(['a']);
    expect(
      (await uc.execute({ ...base, includeCustom: true })).data.map(
        (r) => r.id,
      ),
    ).toEqual(['a', 'b']);
  });
});

describe('BOM ligada a almacén', () => {
  const mat: ProduccionMaterialSnapshot = {
    id: 'm1',
    name: 'Tablero MDF 18mm',
    unit: 'plancha',
    unitCost: 100,
    avgUnitCost: 150,
  };

  it('create: con materialId copia nombre, unidad y avgUnitCost del material', async () => {
    const s = setup();
    s.repo.materials = [mat];
    const uc = new CreateProduccionFurnitureUseCase(
      s.repo,
      s.applications,
      s.references,
      s.config,
    );
    await uc.execute('produccion', {
      code: 'MUE-X-0001',
      name: 'Mesa',
      category: 'comedor',
      referencePrice: 10,
      bomLines: [
        {
          materialId: 'm1',
          materialName: 'otro',
          unit: 'x',
          quantity: 2,
          unitCost: 1,
        },
      ],
    });
    expect(s.repo.created!.bomLines![0]).toMatchObject({
      materialId: 'm1',
      materialName: 'Tablero MDF 18mm',
      unit: 'plancha',
      unitCost: 150,
      quantity: 2,
    });
  });

  it('update: usa unitCost del material si avgUnitCost es 0', async () => {
    const s = setup();
    s.repo.rows.set('f1', detail());
    s.repo.materials = [{ ...mat, avgUnitCost: 0 }];
    const uc = new UpdateProduccionFurnitureUseCase(s.repo, s.applications);
    await uc.execute('f1', 'produccion', {
      bomLines: [{ materialId: 'm1', quantity: 1, wastePercent: 5 }],
    });
    expect(s.repo.updated!.bomLines![0]).toMatchObject({
      unitCost: 100,
      wastePercent: 5,
    });
  });

  it('400 si el material no existe', async () => {
    const s = setup();
    const uc = new CreateProduccionFurnitureUseCase(
      s.repo,
      s.applications,
      s.references,
      s.config,
    );
    await expect(
      uc.execute('produccion', {
        code: 'C1',
        name: 'M',
        category: 'comedor',
        referencePrice: 1,
        bomLines: [{ materialId: 'nope', quantity: 1 }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('línea sin materialId requiere nombre y unidad', async () => {
    const s = setup();
    const uc = new CreateProduccionFurnitureUseCase(
      s.repo,
      s.applications,
      s.references,
      s.config,
    );
    await expect(
      uc.execute('produccion', {
        code: 'C1',
        name: 'M',
        category: 'comedor',
        referencePrice: 1,
        bomLines: [{ quantity: 1 }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('create: BOM inválida no consume correlativo', async () => {
    const s = setup();
    let allocated = 0;
    (
      s.config as unknown as { allocateNextNumber: () => Promise<number> }
    ).allocateNextNumber = () => Promise.resolve(++allocated);
    const uc = new CreateProduccionFurnitureUseCase(
      s.repo,
      s.applications,
      s.references,
      s.config,
    );
    await expect(
      uc.execute('produccion', {
        name: 'M',
        category: 'comedor',
        referencePrice: 1,
        bomLines: [{ materialId: 'nope', quantity: 1 }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(allocated).toBe(0);
  });

  it('create sin código genera MUE-<CATEGORÍA>-nnnn desde la serie', async () => {
    const s = setup();
    const uc = new CreateProduccionFurnitureUseCase(
      s.repo,
      s.applications,
      s.references,
      s.config,
    );
    await uc.execute('produccion', {
      name: 'Mesa',
      category: 'sala',
      referencePrice: 1,
    });
    expect(s.repo.created!.code).toBe('MUE-SALADEESTAR-0005');
  });
});

describe('PromoteProduccionFurnitureUseCase', () => {
  it('promueve a catálogo con código MUE y guarda el código viejo en legacyCode', async () => {
    const s = setup();
    s.repo.rows.set('f1', detail());
    const uc = new PromoteProduccionFurnitureUseCase(
      s.repo,
      s.applications,
      s.references,
      s.config,
    );
    const res = await uc.execute('f1', 'produccion', { category: 'comedor' });
    expect(res.isCustom).toBe(false);
    expect(res.code).toBe('MUE-COMEDOR-0005');
    expect(res.legacyCode).toBe('MED-2026-QUISPE-0001');
    expect(res.category).toBe('comedor');
  });

  it('resuelve la categoría por etiqueta (sin mayúsculas) y guarda el código', async () => {
    const s = setup();
    s.repo.rows.set('f1', detail());
    const uc = new PromoteProduccionFurnitureUseCase(
      s.repo,
      s.applications,
      s.references,
      s.config,
    );
    const res = await uc.execute('f1', 'produccion', {
      category: 'sala de estar',
    });
    expect(res.category).toBe('sala');
  });

  it('400 si la categoría no existe', async () => {
    const s = setup();
    s.repo.rows.set('f1', detail());
    const uc = new PromoteProduccionFurnitureUseCase(
      s.repo,
      s.applications,
      s.references,
      s.config,
    );
    await expect(
      uc.execute('f1', 'produccion', { category: 'inventada' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('respeta legacyCode existente', async () => {
    const s = setup();
    s.repo.rows.set('f1', detail({ legacyCode: 'OLD-1' }));
    const uc = new PromoteProduccionFurnitureUseCase(
      s.repo,
      s.applications,
      s.references,
      s.config,
    );
    const res = await uc.execute('f1', 'produccion', { category: 'sala' });
    expect(res.legacyCode).toBe('OLD-1');
    expect(res.code).toBe('MUE-SALADEESTAR-0005');
  });

  it('409 si el mueble ya no es a medida', async () => {
    const s = setup();
    s.repo.rows.set('f1', detail({ isCustom: false }));
    const uc = new PromoteProduccionFurnitureUseCase(
      s.repo,
      s.applications,
      s.references,
      s.config,
    );
    await expect(
      uc.execute('f1', 'produccion', { category: 'comedor' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('salta correlativos cuyo código ya existe', async () => {
    const s = setup();
    s.repo.rows.set('f1', detail());
    s.existing.add('MUE-COMEDOR-0005');
    const uc = new PromoteProduccionFurnitureUseCase(
      s.repo,
      s.applications,
      s.references,
      s.config,
    );
    const res = await uc.execute('f1', 'produccion', { category: 'comedor' });
    expect(res.code).toBe('MUE-COMEDOR-0006');
  });
});
