export const CONTABILIDAD_INVENTORY_APP_SLUG = 'contabilidad';

export const CONTABILIDAD_INVENTORY_MOVEMENT_TYPE = {
  IN: 'IN',
  OUT: 'OUT',
  ADJUST: 'ADJUST',
} as const;

export const CONTABILIDAD_INVENTORY_COST_METHOD = {
  PROMEDIO: 'PROMEDIO',
  PEPS: 'PEPS',
} as const;

export type ContabilidadInventoryCostMethod =
  (typeof CONTABILIDAD_INVENTORY_COST_METHOD)[keyof typeof CONTABILIDAD_INVENTORY_COST_METHOD];

export const CONTABILIDAD_INVENTORY_MOVEMENT_STATUS = {
  ACTIVE: 'ACTIVE',
  ANNULLED: 'ANNULLED',
} as const;

export const CONTABILIDAD_INVENTORY_MOVEMENT_STATUS_LABELS: Record<
  string,
  string
> = {
  ACTIVE: 'Vigente',
  ANNULLED: 'Anulado',
};

/**
 * Contrapartida de la entrada por compra:
 * - VARIATION (por defecto): la compra ya se registró en la 60 desde Compras,
 *   la entrada al almacén va Dr 20 / Cr 61 (variación de existencias).
 * - PAYABLE: compra sin comprobante registrado en Compras (Dr 20 / Cr 421).
 */
export const CONTABILIDAD_INVENTORY_OFFSET_TYPE = {
  VARIATION: 'VARIATION',
  PAYABLE: 'PAYABLE',
  /** Histórico (antes Dr 20 / Cr 601); ya no se acepta en nuevas entradas. */
  EXPENSE: 'EXPENSE',
} as const;

export const CONTABILIDAD_INVENTORY_OFFSET_TYPE_LABELS: Record<string, string> =
  {
    VARIATION: 'Variación de existencias (61) — compra ya registrada en la 60',
    PAYABLE: 'Cuentas por pagar (421) — sin comprobante en Compras',
    EXPENSE: 'Compras (601) — histórico',
  };

/** Motivo del movimiento: define el asiento y el tipo de operación (tabla 12). */
export const CONTABILIDAD_INVENTORY_REASON = {
  COMPRA: 'COMPRA',
  DEVOLUCION_CLIENTE: 'DEVOLUCION_CLIENTE',
  PRODUCCION: 'PRODUCCION',
  SALDO_INICIAL: 'SALDO_INICIAL',
  AJUSTE: 'AJUSTE',
  VENTA: 'VENTA',
  CONSUMO: 'CONSUMO',
  MERMA: 'MERMA',
  DEVOLUCION_PROVEEDOR: 'DEVOLUCION_PROVEEDOR',
} as const;

export type ContabilidadInventoryReason =
  (typeof CONTABILIDAD_INVENTORY_REASON)[keyof typeof CONTABILIDAD_INVENTORY_REASON];

export const CONTABILIDAD_INVENTORY_REASON_LABELS: Record<string, string> = {
  COMPRA: 'Compra',
  DEVOLUCION_CLIENTE: 'Devolución de cliente',
  PRODUCCION: 'Entrada de producción',
  SALDO_INICIAL: 'Saldo inicial',
  AJUSTE: 'Ajuste de inventario',
  VENTA: 'Venta',
  CONSUMO: 'Consumo interno / salida a producción',
  MERMA: 'Merma',
  DEVOLUCION_PROVEEDOR: 'Devolución a proveedor',
};

export const CONTABILIDAD_INVENTORY_INBOUND_REASONS: readonly ContabilidadInventoryReason[] =
  ['COMPRA', 'DEVOLUCION_CLIENTE', 'PRODUCCION', 'SALDO_INICIAL', 'AJUSTE'];

export const CONTABILIDAD_INVENTORY_OUTBOUND_REASONS: readonly ContabilidadInventoryReason[] =
  ['VENTA', 'CONSUMO', 'MERMA', 'DEVOLUCION_PROVEEDOR', 'AJUSTE'];

/** Tabla 12 SUNAT — tipo de operación por motivo. */
export const CONTABILIDAD_INVENTORY_OPERATION_TYPE_BY_REASON: Record<
  ContabilidadInventoryReason,
  string
> = {
  VENTA: '01',
  COMPRA: '02',
  DEVOLUCION_CLIENTE: '24',
  DEVOLUCION_PROVEEDOR: '25',
  CONSUMO: '10',
  MERMA: '13',
  SALDO_INICIAL: '16',
  PRODUCCION: '19',
  AJUSTE: '28',
};

export const CONTABILIDAD_INVENTORY_OPERATION_TYPE_LABELS: Record<
  string,
  string
> = {
  '01': 'Venta',
  '02': 'Compra',
  '10': 'Salida a producción',
  '13': 'Mermas',
  '16': 'Saldo inicial',
  '19': 'Entrada de producción',
  '24': 'Entrada por devolución del cliente',
  '25': 'Salida por devolución al proveedor',
  '28': 'Ajuste por diferencia de inventario',
  '99': 'Otros',
};

export const CONTABILIDAD_INVENTORY_MOVEMENT_TYPE_LABELS: Record<
  string,
  string
> = {
  IN: 'Entrada',
  OUT: 'Salida',
  ADJUST: 'Ajuste',
};

export const CONTABILIDAD_INVENTORY_COST_METHOD_LABELS: Record<string, string> =
  {
    PROMEDIO: 'Promedio ponderado',
    PEPS: 'PEPS (primeras entradas, primeras salidas)',
  };

/** Tabla 5 SUNAT — tipo de existencia. */
export const CONTABILIDAD_INVENTORY_STOCK_TYPE_LABELS: Record<string, string> =
  {
    '01': 'Mercaderías',
    '02': 'Productos terminados',
    '03': 'Materias primas',
    '04': 'Envases',
    '05': 'Materiales auxiliares',
    '06': 'Repuestos',
    '07': 'Embalajes',
    '08': 'Subproductos',
    '09': 'Desechos y desperdicios',
    '99': 'Otros',
  };

/** Tipo de existencia (tabla 5) según la cuenta de inventario. */
export function inventoryStockTypeForAccount(accountCode: string): string {
  if (accountCode.startsWith('20')) return '01';
  if (accountCode.startsWith('21')) return '02';
  if (accountCode.startsWith('24')) return '03';
  if (accountCode.startsWith('253')) return '06';
  if (accountCode.startsWith('25')) return '05';
  if (accountCode.startsWith('262')) return '07';
  if (accountCode.startsWith('26')) return '04';
  if (accountCode.startsWith('22')) return '08';
  return '99';
}

/** Tabla 6 SUNAT — unidad de medida a partir de la unidad interna. */
export function inventoryUnitCode(unit: string | null | undefined): string {
  const u = (unit ?? '').trim().toUpperCase();
  const map: Record<string, string> = {
    UN: 'NIU',
    UND: 'NIU',
    UNIDAD: 'NIU',
    NIU: 'NIU',
    KG: 'KGM',
    KGM: 'KGM',
    G: 'GRM',
    M: 'MTR',
    MTR: 'MTR',
    M2: 'MTK',
    M3: 'MTQ',
    L: 'LTR',
    LT: 'LTR',
    LTR: 'LTR',
    CJ: 'BX',
    CAJA: 'BX',
    GLN: 'GLL',
    TN: 'TNE',
    ZZ: 'ZZ',
  };
  return map[u] ?? (u ? u.slice(0, 3) : 'NIU');
}

/** Cuentas candidatas (en orden) para cada contrapartida PCGE. */
export const CONTABILIDAD_INVENTORY_COUNTERPART_ACCOUNTS = {
  /** Variación de existencias por tipo de cuenta de inventario. */
  variation(stockAccountCode: string): string[] {
    if (stockAccountCode.startsWith('24')) return ['6121', '612'];
    if (stockAccountCode.startsWith('25')) return ['6131', '613'];
    if (stockAccountCode.startsWith('26')) return ['6141', '614', '613'];
    return ['6111', '611'];
  },
  /** Variación de la producción almacenada (21/22/23). */
  productionVariation(): string[] {
    return ['7111', '711', '71'];
  },
  costOfSales(stockAccountCode: string): string[] {
    if (stockAccountCode.startsWith('21')) return ['6921', '692'];
    return ['6911', '691'];
  },
  shrinkage(): string[] {
    return ['659'];
  },
  surplus(): string[] {
    return ['7599', '759'];
  },
  payable(): string[] {
    return ['4212', '421'];
  },
} as const;
