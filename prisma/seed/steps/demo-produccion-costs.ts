import { PRODUCCION_APPLICATION_SLUG, seedPrueba } from '../data';
import {
  PRODUCCION_DEMO_EXTRA_COSTS,
  PRODUCCION_DEMO_LABOR_RATES,
} from '../data/sample-produccion';
import type { SeedDb } from '../types';
import { createScriptLogger } from '../../../src/shared/infrastructure/logging/script-logger';
const logger = createScriptLogger('Script:demo-produccion-costs');

/**
 * Tarifas de mano de obra y catálogo de gastos adicionales (por nombre, idempotente).
 * El costeo por mueble (BOM, horas y extras) se siembra con el catálogo.
 */
export async function seedProduccionCosts(
  prisma: SeedDb,
  appIdBySlug: Record<string, string>,
): Promise<void> {
  const appId = appIdBySlug[PRODUCCION_APPLICATION_SLUG];
  if (!appId) {
    logger.info(
      { event: 'seed.progress' },
      '\n⚠️  produccion app not found — skipping costs seed',
    );
    return;
  }

  for (const r of PRODUCCION_DEMO_LABOR_RATES) {
    const name = seedPrueba(r.name);
    const exists = await prisma.produccionLaborRate.findFirst({
      where: { applicationId: appId, name },
      select: { id: true },
    });
    if (exists) continue;
    await prisma.produccionLaborRate.create({
      data: {
        applicationId: appId,
        name,
        stage: r.stage,
        hourlyRate: r.hourlyRate,
        isActive: true,
      },
    });
  }

  for (const e of PRODUCCION_DEMO_EXTRA_COSTS) {
    const name = seedPrueba(e.name);
    const exists = await prisma.produccionExtraCostCatalog.findFirst({
      where: { applicationId: appId, name },
      select: { id: true },
    });
    if (exists) continue;
    await prisma.produccionExtraCostCatalog.create({
      data: {
        applicationId: appId,
        name,
        defaultAmount: e.defaultAmount,
        description: e.description,
        isActive: true,
      },
    });
  }

  logger.info(
    { event: 'seed.progress' },
    `\n💰 Tarifas MO (${PRODUCCION_DEMO_LABOR_RATES.length}) y gastos adicionales (${PRODUCCION_DEMO_EXTRA_COSTS.length}) listos`,
  );
}
