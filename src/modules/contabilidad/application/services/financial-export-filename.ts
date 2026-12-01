import type {
  FinancialExportType,
  InventoryExportType,
} from '../ports/financial-export.port';

const EXPORT_PREFIX: Record<FinancialExportType | InventoryExportType, string> =
  {
    'balance-sheet': 'estado-situacion-financiera',
    'income-statement': 'estado-resultados',
    'trial-balance': 'balance-comprobacion',
    'cash-flow': 'flujo-efectivo',
    'financial-analysis': 'ratios-financieros',
    'format-13-1': 'inventario-permanente-13-1',
    'valued-balance': 'inventario-valorizado',
  };

export interface ExportFileNameContext {
  ruc: string;
  scope: 'PERIOD' | 'YTD' | 'RANGE';
  dateFrom: string;
  dateTo: string;
  /** Sufijo opcional (p. ej. «por-funcion», «metodo-directo»). */
  suffix?: string | null;
}

/**
 * Nombre legible y sin identificadores internos:
 * `estado-resultados_20601234565_2026-10.xlsx`,
 * `estado-resultados_20601234565_2026-01-a-2026-10.xlsx` (acumulado),
 * `flujo-efectivo_20601234565_2026-03-01-a-2026-10-15.xlsx` (rango).
 */
export function financialExportFileName(
  type: FinancialExportType | InventoryExportType,
  ctx: ExportFileNameContext,
  ext: 'xlsx' | 'pdf',
): string {
  const ym = (d: string) => d.slice(0, 7);
  const span =
    ctx.scope === 'PERIOD'
      ? ym(ctx.dateTo)
      : ctx.scope === 'YTD'
        ? `${ym(ctx.dateFrom)}-a-${ym(ctx.dateTo)}`
        : `${ctx.dateFrom}-a-${ctx.dateTo}`;
  const ruc = ctx.ruc.replace(/[^0-9A-Za-z]/g, '');
  const suffix = ctx.suffix ? `_${ctx.suffix}` : '';
  return `${EXPORT_PREFIX[type]}_${ruc}_${span}${suffix}.${ext}`;
}
