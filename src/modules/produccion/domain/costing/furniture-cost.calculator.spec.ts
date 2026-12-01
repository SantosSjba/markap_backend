import {
  computeEffectiveBomQty,
  computeFurnitureUnitCost,
  suggestUnitPrice,
} from './furniture-cost.calculator';

describe('furniture-cost.calculator', () => {
  it('aplica desperdicio de categoría y override', () => {
    expect(
      computeEffectiveBomQty(
        { quantity: 2, wastePercent: null, categoryAppliesWaste: true },
        10,
      ),
    ).toBe(2.2);
    expect(
      computeEffectiveBomQty(
        { quantity: 8, wastePercent: null, categoryAppliesWaste: false },
        10,
      ),
    ).toBe(8);
    expect(
      computeEffectiveBomQty(
        { quantity: 2, wastePercent: 0, categoryAppliesWaste: true },
        10,
      ),
    ).toBe(2);
    expect(
      computeEffectiveBomQty(
        { quantity: 1, wastePercent: 5, categoryAppliesWaste: false },
        10,
      ),
    ).toBe(1.05);
  });

  it('calcula el costo unitario del mueble', () => {
    expect(
      computeFurnitureUnitCost({
        bom: [
          {
            quantity: 2,
            wastePercent: 0,
            categoryAppliesWaste: true,
            unitCost: 150,
          },
          {
            quantity: 8,
            wastePercent: null,
            categoryAppliesWaste: false,
            unitCost: 2.5,
          },
        ],
        labor: [
          { hours: 6, hourlyRate: 15 },
          { hours: 2, hourlyRate: 20 },
        ],
        extras: [{ amount: 20 }],
        woodWastePercent: 10,
      }),
    ).toEqual({ materials: 320, labor: 130, extras: 20, total: 470 });
  });

  it('con desperdicio del 10% en tablero', () => {
    const r = computeFurnitureUnitCost({
      bom: [
        {
          quantity: 2,
          wastePercent: null,
          categoryAppliesWaste: true,
          unitCost: 150,
        },
        {
          quantity: 8,
          wastePercent: null,
          categoryAppliesWaste: false,
          unitCost: 2.5,
        },
      ],
      labor: [
        { hours: 6, hourlyRate: 15 },
        { hours: 2, hourlyRate: 20 },
      ],
      extras: [{ amount: 20 }],
      woodWastePercent: 10,
    });
    expect(r).toEqual({ materials: 350, labor: 130, extras: 20, total: 500 });
  });

  it('precio sugerido', () => {
    expect(suggestUnitPrice(500, 30, null)).toBe(650);
    expect(suggestUnitPrice(500, 30, 3.75)).toBe(173.33);
    expect(() => suggestUnitPrice(500, 30, 0)).toThrow();
    expect(() => suggestUnitPrice(500, 30, -1)).toThrow();
  });
});
