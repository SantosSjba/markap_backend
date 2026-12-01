import {
  PRODUCCION_APPLICATION_SLUG,
  PRODUCCION_CONFIG_DEFAULTS,
} from '../data';
import type { SeedDb } from '../types';
import { createScriptLogger } from '../../../src/shared/infrastructure/logging/script-logger';
const logger = createScriptLogger('Script:demo-produccion-config');

/**
 * Parametrización base de Producción: parámetros (moneda base PEN, IGV 18, desperdicio 10,
 * utilidad 30, adelanto 50, vigencia 15, plazo 20), categorías, etapas, unidades,
 * tipos de documento, métodos de pago y numeración. Idempotente: upsert por código
 * y sin pisar lo que el usuario ya haya editado.
 */
export async function seedProduccionConfig(
  prisma: SeedDb,
  appIdBySlug: Record<string, string>,
): Promise<void> {
  const appId = appIdBySlug[PRODUCCION_APPLICATION_SLUG];
  if (!appId) {
    logger.info(
      { event: 'seed.progress' },
      '\n⚠️  produccion app not found — skipping config seed',
    );
    return;
  }
  const d = PRODUCCION_CONFIG_DEFAULTS;

  await prisma.produccionAppSettings.upsert({
    where: { applicationId: appId },
    create: { applicationId: appId, ...d.settings },
    update: {},
  });

  for (const c of d.furnitureCategories) {
    await prisma.produccionFurnitureCategoryConfig.upsert({
      where: { applicationId_code: { applicationId: appId, code: c.code } },
      create: { applicationId: appId, ...c, isActive: true },
      update: {},
    });
  }

  for (const c of d.materialCategories) {
    await prisma.produccionMaterialCategoryConfig.upsert({
      where: { applicationId_code: { applicationId: appId, code: c.code } },
      create: { applicationId: appId, ...c, isActive: true },
      update: {},
    });
  }

  for (const s of d.productionStages) {
    await prisma.produccionProductionStageConfig.upsert({
      where: {
        applicationId_stageKey: { applicationId: appId, stageKey: s.stageKey },
      },
      create: { applicationId: appId, ...s, isActive: true },
      update: {},
    });
  }

  for (const u of d.units) {
    await prisma.produccionUnitConfig.upsert({
      where: { applicationId_code: { applicationId: appId, code: u.code } },
      create: { applicationId: appId, ...u, isActive: true },
      update: {},
    });
  }

  for (const t of d.documentTypes) {
    await prisma.produccionDocumentTypeConfig.upsert({
      where: { applicationId_code: { applicationId: appId, code: t.code } },
      create: { applicationId: appId, ...t, isActive: true },
      update: {},
    });
  }

  for (const m of d.paymentMethods) {
    await prisma.produccionPaymentMethodConfig.upsert({
      where: { applicationId_code: { applicationId: appId, code: m.code } },
      create: { applicationId: appId, ...m, isActive: true },
      update: {},
    });
  }

  for (const def of d.numbering) {
    await prisma.produccionNumberingSeries.upsert({
      where: {
        applicationId_seriesKey: {
          applicationId: appId,
          seriesKey: def.seriesKey,
        },
      },
      create: {
        applicationId: appId,
        seriesKey: def.seriesKey,
        prefix: def.prefix,
        lastNumber: 0,
        includeYear: def.includeYear,
        padLength: 4,
      },
      update: {},
    });
  }

  logger.info(
    { event: 'seed.progress' },
    '\n⚙️  Configuración producción lista',
  );
}
