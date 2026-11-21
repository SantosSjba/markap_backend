import { Prisma } from '@prisma/client';
import type { SeedDb } from '../types';

export interface SeedBudgetItem {
  description: string;
  /** Metrado × P.U. (si se informan los dos, el costo directo se calcula en la hoja) */
  unit?: string;
  quantity?: number;
  unitPrice?: number;
  /** Costo escrito a mano; sobrescribe metrado × P.U. */
  directCost?: number;
  hasIgv?: boolean;
  actualCost?: number | null;
  supplierName?: string | null;
}

export interface SeedBudgetGroup {
  name: string;
  items: SeedBudgetItem[];
}

/**
 * Presupuesto v1 activo del proyecto con un grupo por componente de la obra y sus partidas.
 * Usa la moneda y los porcentajes del proyecto. No hace nada si el proyecto ya tiene
 * presupuesto (seed idempotente).
 */
export async function seedArquitecturaBudget(
  prisma: SeedDb,
  projectId: string,
  groups: SeedBudgetGroup[],
): Promise<boolean> {
  if (await prisma.arquitecturaBudget.count({ where: { projectId } })) {
    return false;
  }
  const project = await prisma.arquitecturaProject.findUniqueOrThrow({
    where: { id: projectId },
    select: {
      currency: true,
      exchangeRate: true,
      defaultUtilityPct: true,
      defaultIgvPct: true,
    },
  });
  await prisma.arquitecturaBudget.create({
    data: {
      projectId,
      version: 1,
      isActive: true,
      currency: project.currency,
      exchangeRate: project.currency === 'PEN' ? null : project.exchangeRate,
      utilityPct: project.defaultUtilityPct,
      igvPct: project.defaultIgvPct,
      rows: {
        create: groups.map((g, gi) => ({
          kind: 'GROUP',
          description: g.name,
          sortOrder: gi,
        })),
      },
    },
  });
  const budget = await prisma.arquitecturaBudget.findFirstOrThrow({
    where: { projectId },
    include: { rows: { orderBy: { sortOrder: 'asc' } } },
  });
  for (const [gi, g] of groups.entries()) {
    await prisma.arquitecturaBudgetRow.createMany({
      data: g.items.map((item, ii) => ({
        budgetId: budget.id,
        parentId: budget.rows[gi].id,
        sortOrder: ii,
        kind: 'ITEM',
        description: item.description,
        unit: item.unit ?? null,
        quantity:
          item.quantity != null ? new Prisma.Decimal(item.quantity) : null,
        unitPrice:
          item.unitPrice != null ? new Prisma.Decimal(item.unitPrice) : null,
        directCost:
          item.directCost != null ? new Prisma.Decimal(item.directCost) : null,
        hasIgv: item.hasIgv ?? false,
        actualCost:
          item.actualCost != null ? new Prisma.Decimal(item.actualCost) : null,
        supplierName: item.supplierName ?? null,
        status: item.actualCost != null ? 'PURCHASED' : 'PENDING',
      })),
    });
  }
  return true;
}
