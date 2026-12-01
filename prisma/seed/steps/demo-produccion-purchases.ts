import { PRODUCCION_APPLICATION_SLUG, seedPrueba } from '../data';
import type { SeedDb } from '../types';
import { planPurchaseReceiptLine } from '../../../src/modules/produccion/domain/inventory/stock-ledger';
import {
  buildProduccionCode,
  codePartyFromName,
} from '../../../src/modules/produccion/domain/utils/produccion-code.util';
import { createScriptLogger } from '../../../src/shared/infrastructure/logging/script-logger';
import {
  bumpNumberingSeries,
  daysFromNow,
  demoYear,
  toNumber,
} from './demo-produccion-helpers';
const logger = createScriptLogger('Script:demo-produccion-purchases');

const SUPPLIER_TABLEROS = 'Maderas del Norte SAC';
const SUPPLIER_HERRAJES = 'Herrajes Pro Lima EIRL';
const USD_RATE = 3.78;

/**
 * Proveedores demo, vínculos con materiales y órdenes de compra (`OC-<año>-<PROVEEDOR>-nnnn`):
 * una RECEIVED en USD con tipo de cambio (recalcula el costo promedio del material),
 * una SENT en PEN y un borrador.
 */
export async function seedProduccionPurchases(
  prisma: SeedDb,
  appIdBySlug: Record<string, string>,
): Promise<void> {
  const appId = appIdBySlug[PRODUCCION_APPLICATION_SLUG];
  if (!appId) {
    logger.info(
      { event: 'seed.progress' },
      '\n⚠️  produccion app not found — skipping purchases seed',
    );
    return;
  }

  const settings = await prisma.produccionAppSettings.findUnique({
    where: { applicationId: appId },
  });
  const baseCurrency: string = settings?.baseCurrency ?? 'PEN';

  const tableros = await prisma.produccionSupplier.upsert({
    where: { applicationId_ruc: { applicationId: appId, ruc: '20123456789' } },
    create: {
      applicationId: appId,
      companyName: seedPrueba(SUPPLIER_TABLEROS),
      ruc: '20123456789',
      contactName: seedPrueba('Luis Mendoza'),
      phone: '999 111 222',
      email: 'ventas@maderasdelnorte.demo',
      isActive: true,
      defaultCurrency: 'USD',
      paymentTermsDays: 30,
      notes: 'Proveedor principal de tableros (factura en USD)',
    },
    update: {},
  });
  const herrajes = await prisma.produccionSupplier.upsert({
    where: { applicationId_ruc: { applicationId: appId, ruc: '20987654321' } },
    create: {
      applicationId: appId,
      companyName: seedPrueba(SUPPLIER_HERRAJES),
      ruc: '20987654321',
      contactName: seedPrueba('Ana Torres'),
      phone: '988 333 444',
      email: 'pedidos@herrajespro.demo',
      isActive: true,
      defaultCurrency: 'PEN',
    },
    update: {},
  });

  const material = (code: string) =>
    prisma.produccionMaterial.findUnique({
      where: { applicationId_code: { applicationId: appId, code } },
    });
  const melamina = await material('MAT-MEL-18');
  const mdf = await material('MAT-MDF-18');
  const tirador = await material('MAT-TIR-96');
  if (!melamina || !mdf || !tirador) {
    logger.info(
      { event: 'seed.progress' },
      '\n⚠️  Sin materiales demo — omitiendo vínculos y OC',
    );
    return;
  }

  const links: [string, string, string][] = [
    [tableros.id, melamina.id, 'MEL-BLA-18'],
    [tableros.id, mdf.id, 'MDF-CR-18'],
    [herrajes.id, tirador.id, 'TIR-CR-96'],
  ];
  for (const [supplierId, materialId, supplierSku] of links) {
    await prisma.produccionSupplierMaterialLink.upsert({
      where: { supplierId_materialId: { supplierId, materialId } },
      create: { supplierId, materialId, supplierSku },
      update: {},
    });
  }

  const year = demoYear();
  const codeFor = (supplierName: string, seq: number) =>
    buildProduccionCode({
      prefix: 'OC',
      year,
      party: codePartyFromName(supplierName, true),
      seq,
    });
  const exists = async (code: string) =>
    (await prisma.produccionPurchaseOrder.count({
      where: { applicationId: appId, code },
    })) > 0;

  // OC 1: RECEIVED en USD con tipo de cambio.
  const codeReceived = codeFor(SUPPLIER_TABLEROS, 1);
  if (!(await exists(codeReceived))) {
    const qty = 10;
    const unitPriceUsd = 58;
    const po = await prisma.produccionPurchaseOrder.create({
      data: {
        applicationId: appId,
        supplierId: tableros.id,
        code: codeReceived,
        status: 'RECEIVED',
        orderedAt: daysFromNow(-12),
        expectedAt: daysFromNow(-5),
        currency: 'USD',
        exchangeRate: USD_RATE,
        igvEnabled: true,
        notes: 'Reposición de MDF facturada en dólares',
        lines: {
          create: [
            {
              materialId: mdf.id,
              quantityOrdered: qty,
              quantityReceived: qty,
              unitPrice: unitPriceUsd,
            },
          ],
        },
      },
    });

    const fresh = await prisma.produccionMaterial.findUnique({
      where: { id: mdf.id },
    });
    const plan = planPurchaseReceiptLine({
      currentStock: toNumber(fresh.currentStock),
      avgUnitCost: toNumber(fresh.avgUnitCost),
      quantity: qty,
      unitPrice: unitPriceUsd,
      currency: 'USD',
      baseCurrency,
      exchangeRate: USD_RATE,
    });
    await prisma.produccionMaterial.update({
      where: { id: mdf.id },
      data: {
        currentStock: plan.stockAfter,
        avgUnitCost: plan.avgAfter,
        lastPurchaseCost: plan.costBase,
        lastPurchaseAt: daysFromNow(-5),
        defaultSupplierId: tableros.id,
      },
    });
    await prisma.produccionStockMovement.create({
      data: {
        materialId: mdf.id,
        movementType: 'IN',
        quantity: plan.movementQty,
        balanceAfter: plan.stockAfter,
        unitCost: plan.unitCost,
        totalCost: plan.totalCost,
        sourceType: 'PURCHASE_RECEIPT',
        sourceId: po.id,
        reference: po.code,
        notes: `Recepción en USD (TC ${USD_RATE})`,
      },
    });
  }

  // OC 2: SENT en PEN.
  const codeSent = codeFor(SUPPLIER_TABLEROS, 2);
  if (!(await exists(codeSent))) {
    await prisma.produccionPurchaseOrder.create({
      data: {
        applicationId: appId,
        supplierId: tableros.id,
        code: codeSent,
        status: 'SENT',
        orderedAt: daysFromNow(-2),
        expectedAt: daysFromNow(5),
        currency: 'PEN',
        notes: 'Reposición mensual de melamina',
        lines: {
          create: [
            {
              materialId: melamina.id,
              quantityOrdered: 10,
              quantityReceived: 0,
              unitPrice: 315,
            },
          ],
        },
      },
    });
  }

  // OC 3: borrador.
  const codeDraft = codeFor(SUPPLIER_HERRAJES, 3);
  if (!(await exists(codeDraft))) {
    await prisma.produccionPurchaseOrder.create({
      data: {
        applicationId: appId,
        supplierId: herrajes.id,
        code: codeDraft,
        status: 'DRAFT',
        orderedAt: new Date(),
        currency: 'PEN',
        notes: 'Borrador — tiradores',
        lines: {
          create: [
            {
              materialId: tirador.id,
              quantityOrdered: 200,
              quantityReceived: 0,
              unitPrice: 8.2,
            },
          ],
        },
      },
    });
  }

  await bumpNumberingSeries(prisma, appId, 'PURCHASE_ORDER', 3);
  logger.info(
    { event: 'seed.progress' },
    `\n🛒 Compras demo: 2 proveedores y OC ${codeReceived} (RECEIVED, USD), ${codeSent} (SENT), ${codeDraft} (DRAFT)`,
  );
}
