import {
  inventoryStockStatus,
  isBelowMinStock,
  normalizeMinStock,
} from './contabilidad-inventory-stock.util';

describe('stock mínimo de inventario', () => {
  it('clasifica sin stock, bajo mínimo y con stock', () => {
    expect(inventoryStockStatus(0, 5)).toBe('OUT');
    expect(inventoryStockStatus(-1, null)).toBe('OUT');
    expect(inventoryStockStatus(4.9999, 5)).toBe('LOW');
    expect(inventoryStockStatus(5, 5)).toBe('OK');
    expect(inventoryStockStatus(3, null)).toBe('OK');
    expect(inventoryStockStatus(3, 0)).toBe('OK');
  });

  it('bajo mínimo incluye los ítems agotados con mínimo configurado', () => {
    expect(isBelowMinStock(0, 2)).toBe(true);
    expect(isBelowMinStock(1.5, 2)).toBe(true);
    expect(isBelowMinStock(2, 2)).toBe(false);
    expect(isBelowMinStock(0, null)).toBe(false);
    expect(isBelowMinStock(0, 0)).toBe(false);
  });

  it('normaliza el stock mínimo a 4 decimales', () => {
    expect(normalizeMinStock(undefined)).toBeUndefined();
    expect(normalizeMinStock(null)).toBeNull();
    expect(normalizeMinStock('')).toBeNull();
    expect(normalizeMinStock('2,123456')).toBe(2.1235);
    expect(normalizeMinStock(10)).toBe(10);
    expect(() => normalizeMinStock(-1)).toThrow(
      'El stock mínimo debe ser un número mayor o igual a 0.',
    );
    expect(() => normalizeMinStock('abc')).toThrow();
  });
});
