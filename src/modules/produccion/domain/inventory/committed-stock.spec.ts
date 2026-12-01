import {
  computeCommittedByMaterial,
  withAvailability,
} from './committed-stock';

describe('computeCommittedByMaterial', () => {
  it('comprometido = planificado - consumido por OT y material, nunca negativo', () => {
    const m = computeCommittedByMaterial(
      [
        { workOrderId: 'ot1', materialId: 'a', plannedQty: 10 },
        { workOrderId: 'ot1', materialId: 'a', plannedQty: 2 },
        { workOrderId: 'ot2', materialId: 'a', plannedQty: 5 },
        { workOrderId: 'ot2', materialId: 'b', plannedQty: 3 },
      ],
      [
        { workOrderId: 'ot1', materialId: 'a', quantity: 4 },
        { workOrderId: 'ot2', materialId: 'a', quantity: 9 },
      ],
    );
    expect(m.get('a')).toBe(8);
    expect(m.get('b')).toBe(3);
  });
  it('sin líneas no hay comprometido', () => {
    expect(computeCommittedByMaterial([], []).size).toBe(0);
  });
});

describe('withAvailability', () => {
  it('disponible = stock - comprometido y puede ser negativo', () => {
    expect(withAvailability(10, 4)).toEqual({ committed: 4, available: 6 });
    expect(withAvailability(2, 5)).toEqual({ committed: 5, available: -3 });
    expect(withAvailability(2, undefined)).toEqual({
      committed: 0,
      available: 2,
    });
  });
});
