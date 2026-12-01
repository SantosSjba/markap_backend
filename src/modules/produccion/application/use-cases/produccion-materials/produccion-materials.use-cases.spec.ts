import { BadRequestException, NotFoundException } from '@nestjs/common';
import type {
  ListProduccionStockMovementsFilters,
  ProduccionMaterialRepository,
  ProduccionMaterialSupplierLinks,
} from '../../../domain/repositories/produccion-material.repository';
import {
  ListProduccionMaterialSuppliersUseCase,
  ListProduccionStockMovementsUseCase,
} from './produccion-materials.use-cases';

function setup() {
  const calls: ListProduccionStockMovementsFilters[] = [];
  let links: ProduccionMaterialSupplierLinks = {
    links: [],
    defaultSupplier: null,
  };
  const repo = {
    listMovements: (f: ListProduccionStockMovementsFilters) => {
      calls.push(f);
      return Promise.resolve({
        data: [],
        total: 0,
        page: f.page,
        limit: f.limit,
      });
    },
    findById: (id: string) =>
      Promise.resolve(
        id === 'm1' ? { id: 'm1', defaultSupplierId: 's2' } : null,
      ),
    listSupplierLinks: () => Promise.resolve(links),
  } as unknown as ProduccionMaterialRepository;
  return {
    repo,
    calls,
    setLinks: (l: ProduccionMaterialSupplierLinks) => (links = l),
  };
}

const base = { applicationSlug: 'produccion', page: 1, limit: 20 };

describe('kardex: filtros sourceType y rango de fechas (Lima)', () => {
  it('pasa sourceType/from/to al repositorio', async () => {
    const s = setup();
    await new ListProduccionStockMovementsUseCase(s.repo).execute({
      ...base,
      sourceType: 'WORK_ORDER',
      from: '2026-11-01',
      to: '2026-11-30',
    });
    expect(s.calls[0]).toMatchObject({
      sourceType: 'WORK_ORDER',
      from: '2026-11-01',
      to: '2026-11-30',
    });
  });
  it('rechaza origen o fechas inválidas con 400', async () => {
    const s = setup();
    const uc = new ListProduccionStockMovementsUseCase(s.repo);
    await expect(
      uc.execute({ ...base, sourceType: 'OTRO' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      uc.execute({ ...base, from: '2026-02-30' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      uc.execute({ ...base, from: '2026-12-01', to: '2026-11-01' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('GET /produccion-materials/:id/suppliers', () => {
  it('lista vínculos y marca el proveedor por defecto (aunque no tenga vínculo)', async () => {
    const s = setup();
    s.setLinks({
      links: [
        {
          linkId: 'l1',
          supplierId: 's1',
          supplierName: 'Zeta SAC',
          ruc: '201',
          defaultCurrency: 'PEN',
          isActive: true,
          supplierSku: 'TB-18',
          notes: null,
        },
      ],
      defaultSupplier: {
        supplierId: 's2',
        supplierName: 'Alfa EIRL',
        ruc: '202',
        defaultCurrency: 'USD',
        isActive: true,
      },
    });
    const r = await new ListProduccionMaterialSuppliersUseCase(s.repo).execute(
      'm1',
    );
    expect(r).toEqual([
      {
        linkId: null,
        supplierId: 's2',
        supplierName: 'Alfa EIRL',
        ruc: '202',
        defaultCurrency: 'USD',
        isActive: true,
        supplierSku: null,
        notes: null,
        isDefault: true,
      },
      {
        linkId: 'l1',
        supplierId: 's1',
        supplierName: 'Zeta SAC',
        ruc: '201',
        defaultCurrency: 'PEN',
        isActive: true,
        supplierSku: 'TB-18',
        notes: null,
        isDefault: false,
      },
    ]);
  });
  it('material inexistente → 404', async () => {
    const s = setup();
    await expect(
      new ListProduccionMaterialSuppliersUseCase(s.repo).execute('x'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
