/** Estado de stock de un ítem frente a su mínimo. */
export type InventoryStockStatus = 'OUT' | 'LOW' | 'OK';

export const CONTABILIDAD_INVENTORY_STOCK_STATUS_LABELS: Record<
  InventoryStockStatus,
  string
> = {
  OUT: 'Sin stock',
  LOW: 'Bajo mínimo',
  OK: 'Con stock',
};

/**
 * OUT si no hay existencias (≤ 0); LOW si hay stock pero por debajo del
 * mínimo configurado; OK en otro caso (o sin mínimo).
 */
export function inventoryStockStatus(
  quantity: number,
  minStock: number | null,
): InventoryStockStatus {
  if (quantity <= 0.00005) return 'OUT';
  if (minStock != null && minStock > 0 && quantity < minStock - 0.00005)
    return 'LOW';
  return 'OK';
}

/** «Bajo mínimo» incluye a los ítems sin stock que tienen un mínimo > 0. */
export function isBelowMinStock(
  quantity: number,
  minStock: number | null,
): boolean {
  return minStock != null && minStock > 0 && quantity < minStock - 0.00005;
}

/**
 * Normaliza el stock mínimo (4 decimales). `undefined` = no cambia;
 * null / '' = sin control. Lanza si es negativo o no numérico.
 */
export function normalizeMinStock(
  value: number | string | null | undefined,
): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const n =
    typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) {
    throw new Error('El stock mínimo debe ser un número mayor o igual a 0.');
  }
  return Math.round(n * 10000) / 10000;
}
