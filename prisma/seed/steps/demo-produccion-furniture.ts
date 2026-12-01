import { PRODUCCION_APPLICATION_SLUG, seedPrueba } from '../data';
import { PRODUCCION_DEMO_FURNITURE } from '../data/sample-produccion';
import type { SeedDb } from '../types';
import { buildFurnitureCatalogCode } from '../../../src/modules/produccion/domain/utils/produccion-code.util';
import { createScriptLogger } from '../../../src/shared/infrastructure/logging/script-logger';
import {
  bumpNumberingSeries,
  ensureFurnitureCosting,
} from './demo-produccion-helpers';
const logger = createScriptLogger('Script:demo-produccion-furniture');

/**
 * Catálogo de muebles demo (`MUE-<CATEGORÍA>-nnnn`) con BOM vinculada a materiales
 * (materialId), horas de mano de obra y gastos extra. Idempotente por código.
 */
export async function seedProduccionFurniture(
  prisma: SeedDb,
  appIdBySlug: Record<string, string>,
): Promise<void> {
  const appId = appIdBySlug[PRODUCCION_APPLICATION_SLUG];
  if (!appId) {
    logger.info(
      { event: 'seed.progress' },
      '\n⚠️  produccion app not found — skipping furniture seed',
    );
    return;
  }

  let costed = 0;
  let maxSeq = 0;
  for (const def of PRODUCCION_DEMO_FURNITURE) {
    const code = buildFurnitureCatalogCode(def.category, def.seq);
    maxSeq = Math.max(maxSeq, def.seq);
    const furniture = await prisma.produccionFurniture.upsert({
      where: { applicationId_code: { applicationId: appId, code } },
      create: {
        applicationId: appId,
        code,
        name: seedPrueba(def.name),
        category: def.category,
        description: def.description,
        widthCm: def.widthCm,
        depthCm: def.depthCm,
        heightCm: def.heightCm,
        referencePrice: def.referencePrice,
        referencePriceCurrency: 'PEN',
        finish: def.finish ?? null,
        material: def.material ?? null,
        isActive: def.isActive,
        images: {
          create: [
            {
              sortOrder: 0,
              url: `https://picsum.photos/seed/markap-mue-${def.seq}/480/480`,
            },
          ],
        },
      },
      update: {},
    });
    if (
      await ensureFurnitureCosting(prisma, appId, furniture.id, def, seedPrueba)
    ) {
      costed += 1;
    }
  }
  await bumpNumberingSeries(prisma, appId, 'FURNITURE', maxSeq);

  logger.info(
    { event: 'seed.progress' },
    `\n🪑 Catálogo demo: ${PRODUCCION_DEMO_FURNITURE.length} muebles (${costed} con costeo nuevo)`,
  );
}
