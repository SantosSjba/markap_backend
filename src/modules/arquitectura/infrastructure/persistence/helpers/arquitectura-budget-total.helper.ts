import type { Prisma, PrismaClient } from '@prisma/client';
import {
  computeBudgetSheet,
  round2,
  type BudgetIgvMode,
  type BudgetMarginMode,
  type BudgetRowKind,
} from '../../../domain/budget/budget-sheet.calculator';

type BudgetPrisma = Pick<PrismaClient, 'arquitecturaBudget'>;

const num = (v: unknown): number | null => {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const ROWS_SELECT = {
  id: true,
  parentId: true,
  sortOrder: true,
  kind: true,
  quantity: true,
  unitPrice: true,
  directCost: true,
  actualCost: true,
  utilityPctOverride: true,
  hasIgv: true,
} as const;

type BudgetWithRows = Prisma.ArquitecturaBudgetGetPayload<{
  include: { rows: { select: typeof ROWS_SELECT } };
}>;

function totalOfBudget(budget: BudgetWithRows): number {
  const sheet = computeBudgetSheet(
    {
      currency: budget.currency,
      exchangeRate: num(budget.exchangeRate),
      marginMode: budget.marginMode as BudgetMarginMode,
      utilityPct: num(budget.utilityPct) ?? 0,
      overheadPct: num(budget.overheadPct) ?? 0,
      igvMode: budget.igvMode as BudgetIgvMode,
      igvPct: num(budget.igvPct) ?? 0,
    },
    budget.rows.map((r) => ({
      ...r,
      kind: r.kind as BudgetRowKind,
      code: null,
      description: '',
      unit: null,
      quantity: num(r.quantity),
      unitPrice: num(r.unitPrice),
      directCost: num(r.directCost),
      actualCost: num(r.actualCost),
      utilityPctOverride: num(r.utilityPctOverride),
      supplierPaymentsTotal: 0,
    })),
  );
  return sheet.totals.total;
}

/**
 * Total del presupuesto activo de un proyecto (mismo cálculo que la hoja) y cuántas filas tiene.
 * Sin presupuesto o sin filas → `{ total: 0, rowCount: 0 }`.
 */
export async function getArquitecturaBudgetTotal(
  prisma: BudgetPrisma,
  projectId: string,
): Promise<{ total: number; rowCount: number }> {
  const budget = await prisma.arquitecturaBudget.findFirst({
    where: { projectId, isActive: true },
    include: { rows: { select: ROWS_SELECT } },
  });
  if (!budget?.rows.length) return { total: 0, rowCount: 0 };
  return { total: totalOfBudget(budget), rowCount: budget.rows.length };
}

export interface ArquitecturaActiveBudgetSummary {
  total: number;
  currency: string;
  version: number;
}

/**
 * Totales del presupuesto activo de varios proyectos en una sola consulta (sin N+1).
 * Los proyectos sin presupuesto activo o sin filas no aparecen en el mapa.
 */
export async function getArquitecturaActiveBudgetTotals(
  prisma: BudgetPrisma,
  projectIds: string[],
): Promise<Map<string, ArquitecturaActiveBudgetSummary>> {
  const out = new Map<string, ArquitecturaActiveBudgetSummary>();
  if (!projectIds.length) return out;
  const budgets = await prisma.arquitecturaBudget.findMany({
    where: { projectId: { in: projectIds }, isActive: true },
    include: { rows: { select: ROWS_SELECT } },
  });
  for (const b of budgets) {
    if (!b.rows.length) continue;
    out.set(b.projectId, {
      total: round2(totalOfBudget(b)),
      currency: b.currency,
      version: b.version,
    });
  }
  return out;
}

export async function sumArquitecturaBudgetTotals(
  prisma: BudgetPrisma,
  projectIds: string[],
): Promise<number> {
  let sum = 0;
  for (const id of projectIds)
    sum += (await getArquitecturaBudgetTotal(prisma, id)).total;
  return round2(sum);
}
