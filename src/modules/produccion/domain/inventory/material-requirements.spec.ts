import {
  computeCommitted,
  computeMaterialRequirements,
} from './material-requirements';

describe('material-requirements', () => {
  it('computeCommitted suma pendiente no negativo por material', () => {
    const m = computeCommitted([
      { materialId: 'a', plannedQty: 10, consumedQty: 4 },
      { materialId: 'a', plannedQty: 5, consumedQty: 7 },
      { materialId: 'b', plannedQty: 3, consumedQty: 0 },
    ]);
    expect(m.get('a')).toBe(6);
    expect(m.get('b')).toBe(3);
  });
  it('calcula faltante', () => {
    const r = computeMaterialRequirements(
      [
        { materialId: 'a', qty: 6 },
        { materialId: 'a', qty: 4 },
        { materialId: 'z', qty: 2 },
      ],
      new Map([['a', { currentStock: 6, committedOther: 3 }]]),
    );
    expect(r).toEqual([
      { materialId: 'a', required: 10, inStock: 6, committed: 3, shortage: 7 },
      { materialId: 'z', required: 2, inStock: 0, committed: 0, shortage: 2 },
    ]);
  });
  it('sin faltante da 0', () => {
    const r = computeMaterialRequirements(
      [{ materialId: 'a', qty: 1 }],
      new Map([['a', { currentStock: 10, committedOther: 2 }]]),
    );
    expect(r[0].shortage).toBe(0);
  });
});

describe('material-requirements fractional', () => {
  it('shortage exacto con 0.1 + 0.2', () => {
    const r = computeMaterialRequirements(
      [
        { materialId: 'a', qty: 0.1 },
        { materialId: 'a', qty: 0.2 },
      ],
      new Map(),
    );
    expect(r[0].required).toBe(0.3);
    expect(r[0].shortage).toBe(0.3);
  });
});
