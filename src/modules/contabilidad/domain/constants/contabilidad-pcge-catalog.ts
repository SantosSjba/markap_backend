import {
  CONTABILIDAD_ACTIVE_CHART_VERSION,
  CONTABILIDAD_CHART_VERSION,
  CONTABILIDAD_PCGE_SEED,
  type ContabilidadChartVersion,
  type ContabilidadPcgeSeedRow,
} from './contabilidad-pcge.defaults';

export const CONTABILIDAD_PCGE_CLASS_LABELS: Record<number, string> = {
  1: 'Activo disponible y exigible (10–19)',
  2: 'Activo realizable (20–29)',
  3: 'Activo inmovilizado (30–39)',
  4: 'Pasivo (40–49)',
  5: 'Patrimonio (50–59)',
  6: 'Gastos por naturaleza (60–69)',
  7: 'Ingresos (70–78) y cargas imputables (79)',
  8: 'Saldos intermediarios y resultado (80–89)',
  9: 'Contabilidad analítica de explotación (90–99)',
};

/** Primer dígito del código PCGE = elemento. */
export function pcgeAccountClass(code: string): number {
  const digit = parseInt(code.charAt(0), 10);
  return Number.isFinite(digit) ? digit : 0;
}

/**
 * Catálogo por versión del plan. PCGE 2026 se publicará aquí cuando se habilite
 * (obligatorio desde 01/01/2028); mientras tanto la versión activa es 2019.
 */
export const CONTABILIDAD_PCGE_CATALOGS: Partial<
  Record<ContabilidadChartVersion, ContabilidadPcgeSeedRow[]>
> = {
  [CONTABILIDAD_CHART_VERSION.PCGE_2019]: CONTABILIDAD_PCGE_SEED,
};

/** Catálogo PCGE completo de la versión activa. */
export const CONTABILIDAD_PCGE_FULL_CATALOG: ContabilidadPcgeSeedRow[] =
  CONTABILIDAD_PCGE_CATALOGS[CONTABILIDAD_ACTIVE_CHART_VERSION] ?? [];

export function filterPcgeCatalogByClasses(
  classes: number[],
): ContabilidadPcgeSeedRow[] {
  const allowed = new Set(classes.filter((c) => c >= 1 && c <= 9));
  if (!allowed.size) return [];
  return CONTABILIDAD_PCGE_FULL_CATALOG.filter((row) =>
    allowed.has(pcgeAccountClass(row.code)),
  );
}

export function listPcgeCatalogClassesMeta(): Array<{
  class: number;
  label: string;
  accountCount: number;
}> {
  return Object.entries(CONTABILIDAD_PCGE_CLASS_LABELS).map(([cls, label]) => {
    const classNum = Number(cls);
    return {
      class: classNum,
      label,
      accountCount: filterPcgeCatalogByClasses([classNum]).length,
    };
  });
}

/** Nombre oficial de una cuenta del catálogo activo (o null si no existe). */
export function pcgeCatalogName(code: string): string | null {
  return (
    CONTABILIDAD_PCGE_FULL_CATALOG.find((row) => row.code === code)?.name ??
    null
  );
}
