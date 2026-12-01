import {
  computeEffectiveBomQty,
  computeFurnitureUnitCost,
  type CostBreakdown,
} from '../../../src/modules/produccion/domain/costing/furniture-cost.calculator';
import { round4 } from '../../../src/modules/produccion/domain/utils/round';
import type { SeedDb } from '../types';

export const DAY_MS = 24 * 60 * 60 * 1000;

export const daysFromNow = (days: number): Date =>
  new Date(Date.now() + days * DAY_MS);

export const demoYear = (): number => new Date().getFullYear();

export const toNumber = (v: unknown): number =>
  v == null ? 0 : Number(v as string | number);

/** Sube el contador de la serie al menos hasta `seq` (nunca lo baja). */
export async function bumpNumberingSeries(
  prisma: SeedDb,
  applicationId: string,
  seriesKey: string,
  seq: number,
): Promise<void> {
  const row = await prisma.produccionNumberingSeries.findUnique({
    where: { applicationId_seriesKey: { applicationId, seriesKey } },
  });
  if (!row || row.lastNumber >= seq) return;
  await prisma.produccionNumberingSeries.update({
    where: { applicationId_seriesKey: { applicationId, seriesKey } },
    data: { lastNumber: seq },
  });
}

export type DemoSettings = {
  baseCurrency: string;
  woodWastePercent: number;
  igvPercent: number;
  defaultUtilityPercent: number;
  defaultDepositPercent: number;
  defaultLeadTimeDays: number;
};

export async function loadDemoSettings(
  prisma: SeedDb,
  applicationId: string,
): Promise<DemoSettings> {
  const s = await prisma.produccionAppSettings.findUnique({
    where: { applicationId },
  });
  return {
    baseCurrency: s?.baseCurrency ?? 'PEN',
    woodWastePercent: s ? toNumber(s.woodWastePercent) : 10,
    igvPercent: s ? toNumber(s.igvPercent) : 18,
    defaultUtilityPercent: s ? toNumber(s.defaultUtilityPercent) : 30,
    defaultDepositPercent: s ? toNumber(s.defaultDepositPercent) : 50,
    defaultLeadTimeDays: s ? s.defaultLeadTimeDays : 20,
  };
}

export type EstimatedBomLine = {
  materialId: string | null;
  description: string;
  unit: string;
  /** Cantidad efectiva por unidad de mueble (con desperdicio). */
  effectiveQty: number;
  unitCost: number;
};

export type FurnitureEstimate = {
  breakdown: CostBreakdown;
  bom: EstimatedBomLine[];
};

/**
 * Costeo vigente (base) de un mueble: líneas de BOM vinculadas valoradas al costo
 * promedio del almacén, más mano de obra y extras.
 */
export async function estimateFurniture(
  prisma: SeedDb,
  applicationId: string,
  furnitureId: string,
  settings: DemoSettings,
): Promise<FurnitureEstimate> {
  const furniture = await prisma.produccionFurniture.findUnique({
    where: { id: furnitureId },
    include: {
      bomLines: { include: { material: true }, orderBy: { sortOrder: 'asc' } },
      laborEntries: true,
      extraExpenses: true,
    },
  });
  if (!furniture) throw new Error(`Mueble ${furnitureId} no encontrado`);
  const cats = await prisma.produccionMaterialCategoryConfig.findMany({
    where: { applicationId },
  });
  const appliesWaste = new Map<string, boolean>(
    cats.map((c: { code: string; appliesWaste: boolean }) => [
      c.code.toLowerCase(),
      c.appliesWaste,
    ]),
  );

  const bom = furniture.bomLines.map(
    (l: {
      materialId: string | null;
      materialName: string;
      unit: string;
      quantity: unknown;
      wastePercent: unknown;
      unitCost: unknown;
      material: {
        category: string;
        avgUnitCost: unknown;
        unitCost: unknown;
      } | null;
    }) => {
      const m = l.material;
      const unitCost = m
        ? toNumber(m.avgUnitCost) > 0
          ? toNumber(m.avgUnitCost)
          : toNumber(m.unitCost)
        : toNumber(l.unitCost);
      return {
        row: l,
        calc: {
          quantity: toNumber(l.quantity),
          wastePercent:
            l.wastePercent == null ? null : toNumber(l.wastePercent),
          categoryAppliesWaste: m
            ? (appliesWaste.get(m.category.toLowerCase()) ?? false)
            : false,
          unitCost,
        },
      };
    },
  );

  const breakdown = computeFurnitureUnitCost({
    bom: bom.map((b: { calc: unknown }) => b.calc) as never,
    labor: furniture.laborEntries.map(
      (l: { hours: unknown; hourlyRate: unknown }) => ({
        hours: toNumber(l.hours),
        hourlyRate: toNumber(l.hourlyRate),
      }),
    ),
    extras: furniture.extraExpenses.map((e: { amount: unknown }) => ({
      amount: toNumber(e.amount),
    })),
    woodWastePercent: settings.woodWastePercent,
  });

  return {
    breakdown,
    bom: bom.map(
      (b: {
        row: { materialId: string | null; materialName: string; unit: string };
        calc: {
          quantity: number;
          wastePercent: number | null;
          categoryAppliesWaste: boolean;
          unitCost: number;
        };
      }) => ({
        materialId: b.row.materialId,
        description: b.row.materialName,
        unit: b.row.unit,
        effectiveQty: computeEffectiveBomQty(b.calc, settings.woodWastePercent),
        unitCost: round4(b.calc.unitCost),
      }),
    ),
  };
}

export type CostingSpec = {
  bom: readonly { material: string; qty: number; waste?: number }[];
  labor: readonly { rate: string; hours: number; description: string }[];
  extras: readonly { catalog: string; amount?: number }[];
};

/**
 * Crea la lista de materiales (vinculada al almacén por código), las horas de mano de obra
 * y los gastos extra de un mueble. No hace nada si el mueble ya tiene BOM.
 */
export async function ensureFurnitureCosting(
  prisma: SeedDb,
  applicationId: string,
  furnitureId: string,
  spec: CostingSpec,
  nameOf: (n: string) => string,
): Promise<boolean> {
  const existing = await prisma.produccionFurnitureBomLine.count({
    where: { furnitureId },
  });
  if (existing > 0 || spec.bom.length === 0) return false;

  let sortOrder = 0;
  for (const line of spec.bom) {
    const material = await prisma.produccionMaterial.findUnique({
      where: {
        applicationId_code: { applicationId, code: line.material },
      },
    });
    if (!material) continue;
    await prisma.produccionFurnitureBomLine.create({
      data: {
        furnitureId,
        sortOrder: sortOrder++,
        materialId: material.id,
        materialName: material.name,
        unit: material.unit,
        quantity: line.qty,
        wastePercent: line.waste ?? null,
      },
    });
  }

  sortOrder = 0;
  for (const l of spec.labor) {
    const rate = await prisma.produccionLaborRate.findFirst({
      where: { applicationId, name: nameOf(l.rate) },
    });
    if (!rate) continue;
    await prisma.produccionFurnitureLaborEntry.create({
      data: {
        furnitureId,
        laborRateId: rate.id,
        description: l.description,
        hours: l.hours,
        hourlyRate: rate.hourlyRate,
        sortOrder: sortOrder++,
      },
    });
  }

  sortOrder = 0;
  for (const x of spec.extras) {
    const item = await prisma.produccionExtraCostCatalog.findFirst({
      where: { applicationId, name: nameOf(x.catalog) },
    });
    if (!item) continue;
    await prisma.produccionFurnitureExtraExpense.create({
      data: {
        furnitureId,
        catalogItemId: item.id,
        description: item.name,
        amount: x.amount ?? item.defaultAmount,
        sortOrder: sortOrder++,
      },
    });
  }
  return true;
}
