import { nextWeightedAverage } from './inventory-valuation';

describe('nextWeightedAverage', () => {
  it('promedia ponderado', () =>
    expect(nextWeightedAverage(10, 100, 5, 130)).toBe(110));
  it('stock 0 toma costo de entrada', () =>
    expect(nextWeightedAverage(0, 0, 4, 50)).toBe(50));
  it('stock negativo toma costo de entrada', () =>
    expect(nextWeightedAverage(-2, 100, 5, 130)).toBe(130));
  it('entrada <= 0 conserva promedio', () =>
    expect(nextWeightedAverage(10, 100, 0, 130)).toBe(100));
  it('redondea a 4 decimales', () =>
    expect(nextWeightedAverage(1, 1, 2, 2)).toBe(1.6667));
});
