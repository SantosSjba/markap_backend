import { PRODUCCION_APPLICATION_SLUG, seedPrueba } from '../data';
import { PRODUCCION_DEMO_MATERIALS } from '../data/sample-produccion';
import type { SeedDb } from '../types';
import { createScriptLogger } from '../../../src/shared/infrastructure/logging/script-logger';
const logger = createScriptLogger('Script:demo-produccion-inventory');

/**
 * Materiales demo con costo promedio (avgUnitCost) y stock inicial en el kardex.
 * Idempotente por código: solo crea el material (y su ingreso inicial) si no existe.
 */
export async function seedProduccionInventory(
  prisma: SeedDb,
  appIdBySlug: Record<string, string>,
): Promise<void> {
  const appId = appIdBySlug[PRODUCCION_APPLICATION_SLUG];
  if (!appId) {
    logger.info(
      { event: 'seed.progress' },
      '\n⚠️  produccion app not found — skipping inventory seed',
    );
    return;
  }

  let created = 0;
  for (const m of PRODUCCION_DEMO_MATERIALS) {
    const existing = await prisma.produccionMaterial.findUnique({
      where: { applicationId_code: { applicationId: appId, code: m.code } },
      select: { id: true },
    });
    if (existing) continue;

    const mat = await prisma.produccionMaterial.create({
      data: {
        applicationId: appId,
        code: m.code,
        name: seedPrueba(m.name),
        category: m.category,
        unit: m.unit,
        unitCost: m.cost,
        avgUnitCost: m.cost,
        minStockQty: m.min,
        currentStock: m.stock,
        isActive: true,
      },
    });
    await prisma.produccionStockMovement.create({
      data: {
        materialId: mat.id,
        movementType: 'IN',
        quantity: m.stock,
        balanceAfter: m.stock,
        unitCost: m.cost,
        totalCost: Math.round(m.stock * m.cost * 100) / 100,
        sourceType: 'MANUAL',
        reference: 'Stock inicial demo',
        notes: 'Carga inicial de inventario',
      },
    });
    created += 1;
  }

  logger.info(
    { event: 'seed.progress' },
    `\n📦 Inventario producción: ${created} materiales nuevos (${PRODUCCION_DEMO_MATERIALS.length} en el demo)`,
  );
}
