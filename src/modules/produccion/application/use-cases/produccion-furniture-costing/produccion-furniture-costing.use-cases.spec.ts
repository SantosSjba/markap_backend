import { BadRequestException, NotFoundException } from '@nestjs/common';
import type {
  FurnitureCostingInputs,
  ProduccionFurnitureCostingRepository,
} from '../../../domain/repositories/produccion-furniture-costing.repository';
import {
  ComputeProduccionFurnitureCostingUseCase,
  CreateProduccionFurnitureCostingSnapshotUseCase,
  GetProduccionFurnitureCostingUseCase,
} from './produccion-furniture-costing.use-cases';

function inputs(
  over: Partial<FurnitureCostingInputs> = {},
): FurnitureCostingInputs {
  return {
    furnitureId: 'f1',
    settings: {
      baseCurrency: 'PEN',
      defaultUtilityPercent: 30,
      woodWastePercent: 10,
    },
    bom: [
      {
        id: 'b1',
        materialId: 'm1',
        materialName: 'Tablero',
        unit: 'plancha',
        quantity: 2,
        wastePercent: null,
        unitCost: 100, // snapshot viejo: debe ignorarse
        material: {
          avgUnitCost: 150,
          unitCost: 100,
          categoryAppliesWaste: true,
        },
      },
      {
        id: 'b2',
        materialId: null,
        materialName: 'Herraje libre',
        unit: 'und',
        quantity: 8,
        wastePercent: null,
        unitCost: 2.5,
        material: null,
      },
    ],
    labor: [
      { hours: 6, hourlyRate: 15 },
      { hours: 2, hourlyRate: 20 },
    ],
    extras: [{ amount: 20 }],
    ...over,
  };
}

function fakeRepo(data: FurnitureCostingInputs | null) {
  return {
    getCostingInputs: () => Promise.resolve(data),
  } as unknown as ProduccionFurnitureCostingRepository;
}

describe('ComputeProduccionFurnitureCostingUseCase', () => {
  it('usa avgUnitCost del material y no el unitCost guardado en la línea', async () => {
    const uc = new ComputeProduccionFurnitureCostingUseCase(fakeRepo(inputs()));
    const res = await uc.execute('f1', {});
    const linked = res.lines.bom.find((l) => l.id === 'b1')!;
    expect(linked.unitCost).toBe(150);
    expect(linked.linkedToInventory).toBe(true);
    expect(linked.effectiveQty).toBe(2.2);
    expect(linked.subtotal).toBe(330);
    const free = res.lines.bom.find((l) => l.id === 'b2')!;
    expect(free.unitCost).toBe(2.5);
    expect(free.linkedToInventory).toBe(false);
    expect(free.subtotal).toBe(20);
  });

  it('cae al unitCost del material si avgUnitCost es 0', async () => {
    const data = inputs();
    data.bom[0].material = {
      avgUnitCost: 0,
      unitCost: 120,
      categoryAppliesWaste: false,
    };
    const res = await new ComputeProduccionFurnitureCostingUseCase(
      fakeRepo(data),
    ).execute('f1', {});
    expect(res.lines.bom[0].unitCost).toBe(120);
    expect(res.lines.bom[0].effectiveQty).toBe(2);
  });

  it('calcula desglose, total y precio sugerido en base con defaults', async () => {
    const res = await new ComputeProduccionFurnitureCostingUseCase(
      fakeRepo(inputs()),
    ).execute('f1', {});
    expect(res.breakdown).toEqual({
      materials: 350,
      labor: 130,
      extras: 20,
      total: 500,
    });
    expect(res.currency).toBe('PEN');
    expect(res.baseCurrency).toBe('PEN');
    expect(res.exchangeRate).toBeNull();
    expect(res.utilityPercent).toBe(30);
    expect(res.suggestedUnitPrice).toBe(650);
  });

  it('utilidad 30 y USD 3.75 → 173.33', async () => {
    const res = await new ComputeProduccionFurnitureCostingUseCase(
      fakeRepo(inputs()),
    ).execute('f1', {
      utility: 30,
      currency: 'USD',
      exchangeRate: 3.75,
    });
    expect(res.suggestedUnitPrice).toBe(173.33);
    expect(res.currency).toBe('USD');
    expect(res.exchangeRate).toBe(3.75);
    expect(res.breakdown.total).toBe(500);
  });

  it('400 sin tipo de cambio si la moneda difiere de la base', async () => {
    const uc = new ComputeProduccionFurnitureCostingUseCase(fakeRepo(inputs()));
    const p = uc.execute('f1', { currency: 'USD' });
    await expect(p).rejects.toBeInstanceOf(BadRequestException);
    await expect(p).rejects.toThrow(
      'Indica el tipo de cambio para calcular en USD',
    );
  });

  it('400 con tipo de cambio <= 0', async () => {
    const uc = new ComputeProduccionFurnitureCostingUseCase(fakeRepo(inputs()));
    await expect(
      uc.execute('f1', { currency: 'USD', exchangeRate: 0 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('400 con utilidad negativa', async () => {
    const uc = new ComputeProduccionFurnitureCostingUseCase(fakeRepo(inputs()));
    await expect(uc.execute('f1', { utility: -1 })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('404 si el mueble no existe', async () => {
    const uc = new ComputeProduccionFurnitureCostingUseCase(fakeRepo(null));
    await expect(uc.execute('x', {})).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('costeo legacy y snapshot comparten la lógica del costeo nuevo', () => {
  function legacyRepo() {
    const captured: { totals?: { totalCost: number; materials: number } } = {};
    const repo = {
      getCostingInputs: () => Promise.resolve(inputs()),
      getCosting: () =>
        Promise.resolve({
          furnitureId: 'f1',
          furnitureCode: 'C',
          furnitureName: 'N',
          referencePrice: 1000,
          materials: [
            {
              id: 'b1',
              materialName: 'Tablero',
              unit: 'plancha',
              quantity: 2,
              unitCost: 100,
              lineTotal: 200,
            },
          ],
          laborEntries: [],
          extraExpenses: [],
          totals: {},
          recentSnapshots: [],
        }),
      createSnapshot: (
        _f: string,
        _s: string,
        _p: unknown,
        totals: { totalCost: number; materials: number },
      ) => {
        captured.totals = totals;
        return Promise.resolve({});
      },
    } as unknown as ProduccionFurnitureCostingRepository;
    return { repo, captured };
  }

  it('GET legacy: totales iguales al breakdown nuevo', async () => {
    const { repo } = legacyRepo();
    const res = await new GetProduccionFurnitureCostingUseCase(repo).execute(
      'f1',
    );
    const fresh = await new ComputeProduccionFurnitureCostingUseCase(
      repo,
    ).execute('f1', {});
    expect(res.totals.totalCost).toBe(fresh.breakdown.total);
    expect(res.totals.totalCost).toBe(500);
    expect(res.totals.marginAmount).toBe(500);
    expect(res.materials[0].unitCost).toBe(150);
    expect(res.materials[0].lineTotal).toBe(330);
  });

  it('snapshot guarda el mismo total que el costeo (500)', async () => {
    const { repo, captured } = legacyRepo();
    await new CreateProduccionFurnitureCostingSnapshotUseCase(repo).execute(
      'f1',
      'produccion',
      {},
    );
    expect(captured.totals!.totalCost).toBe(500);
    expect(captured.totals!.materials).toBe(350);
  });
});
