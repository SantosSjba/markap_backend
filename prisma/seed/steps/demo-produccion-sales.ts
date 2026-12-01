import { PRODUCCION_APPLICATION_SLUG, seedPrueba } from '../data';
import {
  PRODUCCION_DEMO_CUSTOM_FURNITURE,
  SAMPLE_PRODUCCION_CORPORATE_CLIENT,
  SAMPLE_PRODUCCION_RESIDENTIAL_CLIENT,
} from '../data/sample-produccion';
import type { SeedDb } from '../types';
import { computeDocumentTotals } from '../../../src/modules/produccion/domain/costing/document-totals.calculator';
import { suggestUnitPrice } from '../../../src/modules/produccion/domain/costing/furniture-cost.calculator';
import {
  buildFurnitureCatalogCode,
  buildProduccionCode,
  clientCodeParty,
} from '../../../src/modules/produccion/domain/utils/produccion-code.util';
import { round2 } from '../../../src/modules/produccion/domain/utils/round';
import { createScriptLogger } from '../../../src/shared/infrastructure/logging/script-logger';
import {
  bumpNumberingSeries,
  daysFromNow,
  demoYear,
  ensureFurnitureCosting,
  estimateFurniture,
  loadDemoSettings,
  type DemoSettings,
} from './demo-produccion-helpers';
const logger = createScriptLogger('Script:demo-produccion-sales');

const USD_RATE = 3.75;
const MESA_CODE = buildFurnitureCatalogCode('Comedor', 1);

type Est = Awaited<ReturnType<typeof estimateFurniture>>;

/** Campos del costo estimado congelado (moneda base) de una línea. */
function frozenEstimate(est: Est) {
  const b = est.breakdown;
  return {
    estMaterialsUnitCost: b.materials,
    estLaborUnitCost: b.labor,
    estExtrasUnitCost: b.extras,
    estimatedUnitCost: b.total,
  };
}

async function findClient(
  prisma: SeedDb,
  appId: string,
  documentNumber: string,
) {
  return prisma.client.findFirst({
    where: { applicationId: appId, documentNumber },
  });
}

/**
 * Ventas demo (códigos `COT-/PED-/MED-/ENT-<año>-<CLIENTE>-nnnn`):
 *  - COT enviada en PEN con una línea de catálogo (cliente residencial).
 *  - COT aceptada en USD (TC 3.75) con una línea de catálogo y una a medida
 *    (ficha privada `MED-` con BOM), su pedido CONFIRMED (pasa a IN_PRODUCTION al sembrar su OT) con costo estimado congelado,
 *    adelanto del 50% y dos entregas: una DELIVERED parcial y otra SCHEDULED con el resto.
 * La OT del pedido se siembra en el paso de órdenes de trabajo.
 */
export async function seedProduccionSales(
  prisma: SeedDb,
  appIdBySlug: Record<string, string>,
): Promise<void> {
  const appId = appIdBySlug[PRODUCCION_APPLICATION_SLUG];
  if (!appId) {
    logger.info(
      { event: 'seed.progress' },
      '\n⚠️  produccion app not found — skipping sales seed',
    );
    return;
  }

  const residential = await findClient(
    prisma,
    appId,
    SAMPLE_PRODUCCION_RESIDENTIAL_CLIENT.documentNumber,
  );
  const corporate = await findClient(
    prisma,
    appId,
    SAMPLE_PRODUCCION_CORPORATE_CLIENT.documentNumber,
  );
  const mesa = await prisma.produccionFurniture.findUnique({
    where: { applicationId_code: { applicationId: appId, code: MESA_CODE } },
  });
  if (!residential || !corporate || !mesa) {
    logger.info(
      { event: 'seed.progress' },
      '\n⚠️  Sin clientes o catálogo demo — omitiendo seed ventas',
    );
    return;
  }

  const settings = await loadDemoSettings(prisma, appId);
  const mesaEst = await estimateFurniture(prisma, appId, mesa.id, settings);
  const year = demoYear();

  await seedSentQuotation(
    prisma,
    appId,
    residential,
    mesa,
    mesaEst,
    settings,
    year,
  );
  await seedMixedOrder(prisma, appId, corporate, mesa, mesaEst, settings, year);

  await bumpNumberingSeries(prisma, appId, 'QUOTATION', 2);
  await bumpNumberingSeries(prisma, appId, 'ORDER', 1);
  await bumpNumberingSeries(prisma, appId, 'DELIVERY', 2);
  await bumpNumberingSeries(prisma, appId, 'FURNITURE', 6);
  logger.info({ event: 'seed.progress' }, '\n💼 Ventas demo listas');
}

type ClientRow = {
  id: string;
  fullName: string;
  documentNumber: string;
  legalRepresentativeName: string | null;
};
type FurnitureRow = { id: string; name: string; referencePrice: unknown };

async function seedSentQuotation(
  prisma: SeedDb,
  appId: string,
  client: ClientRow,
  mesa: FurnitureRow,
  mesaEst: Est,
  settings: DemoSettings,
  year: number,
): Promise<void> {
  const code = buildProduccionCode({
    prefix: 'COT',
    year,
    party: clientCodeParty(client),
    seq: 1,
  });
  const exists = await prisma.produccionQuotation.count({
    where: { applicationId: appId, code },
  });
  if (exists > 0) return;

  await prisma.produccionQuotation.create({
    data: {
      applicationId: appId,
      clientId: client.id,
      code,
      status: 'SENT',
      currency: 'PEN',
      validUntil: daysFromNow(settings.defaultLeadTimeDays - 5),
      sentAt: new Date(),
      igvEnabled: true,
      igvPercent: settings.igvPercent,
      depositPercent: settings.defaultDepositPercent,
      leadTimeDays: settings.defaultLeadTimeDays,
      deliveryTerms: 'Entrega e instalación en Lima metropolitana.',
      notes: 'Cotización mesa comedor — cliente residencial',
      lines: {
        create: [
          {
            furnitureId: mesa.id,
            kind: 'CATALOG',
            description: mesa.name,
            quantity: 1,
            unitPrice: 2850,
            utilityPercent: settings.defaultUtilityPercent,
            suggestedUnitPrice: suggestUnitPrice(
              mesaEst.breakdown.total,
              settings.defaultUtilityPercent,
              null,
            ),
            sortOrder: 0,
            ...frozenEstimate(mesaEst),
          },
        ],
      },
    },
  });
}

async function seedMixedOrder(
  prisma: SeedDb,
  appId: string,
  client: ClientRow,
  mesa: FurnitureRow,
  mesaEst: Est,
  settings: DemoSettings,
  year: number,
): Promise<void> {
  const party = clientCodeParty(client);
  const quotationCode = buildProduccionCode({
    prefix: 'COT',
    year,
    party,
    seq: 2,
  });
  const orderCode = buildProduccionCode({
    prefix: 'PED',
    year,
    party,
    seq: 1,
  });

  const catalogPriceUsd = round2(2850 / USD_RATE);
  const customPriceUsd = 1100;
  const catalogQty = 2;

  let quotation = await prisma.produccionQuotation.findFirst({
    where: { applicationId: appId, code: quotationCode },
    include: { lines: { orderBy: { sortOrder: 'asc' } } },
  });

  if (!quotation) {
    const sentAt = daysFromNow(-9);
    const created = await prisma.produccionQuotation.create({
      data: {
        applicationId: appId,
        clientId: client.id,
        code: quotationCode,
        status: 'ACCEPTED',
        currency: 'USD',
        exchangeRate: USD_RATE,
        validUntil: daysFromNow(6),
        sentAt,
        acceptedAt: daysFromNow(-7),
        igvEnabled: true,
        igvPercent: settings.igvPercent,
        depositPercent: settings.defaultDepositPercent,
        leadTimeDays: settings.defaultLeadTimeDays,
        deliveryTerms:
          'Entrega parcial: comedor primero, mueble de TV al final.',
        notes: 'Pedido mixto en USD — comedor de catálogo y mueble a medida',
        lines: {
          create: [
            {
              furnitureId: mesa.id,
              kind: 'CATALOG',
              description: mesa.name,
              quantity: catalogQty,
              unitPrice: catalogPriceUsd,
              utilityPercent: settings.defaultUtilityPercent,
              suggestedUnitPrice: suggestUnitPrice(
                mesaEst.breakdown.total,
                settings.defaultUtilityPercent,
                USD_RATE,
              ),
              sortOrder: 0,
              ...frozenEstimate(mesaEst),
            },
          ],
        },
      },
    });

    // Ficha a medida: privada, ligada a la cotización (serie FURNITURE compartida).
    const c = PRODUCCION_DEMO_CUSTOM_FURNITURE;
    const customCode = buildProduccionCode({
      prefix: 'MED',
      year,
      party,
      seq: 6,
    });
    const custom = await prisma.produccionFurniture.upsert({
      where: {
        applicationId_code: { applicationId: appId, code: customCode },
      },
      create: {
        applicationId: appId,
        code: customCode,
        name: seedPrueba(c.name),
        category: c.category,
        description: c.description,
        widthCm: c.widthCm,
        depthCm: c.depthCm,
        heightCm: c.heightCm,
        referencePrice: round2(customPriceUsd * USD_RATE),
        referencePriceCurrency: 'PEN',
        finish: c.finish,
        material: c.material,
        isActive: true,
        isCustom: true,
        originQuotationId: created.id,
        customClientName: client.fullName,
      },
      update: {},
    });
    await ensureFurnitureCosting(prisma, appId, custom.id, c, seedPrueba);
    const customEst = await estimateFurniture(
      prisma,
      appId,
      custom.id,
      settings,
    );

    await prisma.produccionQuotationLine.create({
      data: {
        quotationId: created.id,
        furnitureId: custom.id,
        kind: 'CUSTOM',
        description: custom.name,
        dimensionsText: `${c.widthCm} × ${c.depthCm} × ${c.heightCm} cm`,
        quantity: 1,
        unitPrice: customPriceUsd,
        utilityPercent: settings.defaultUtilityPercent,
        suggestedUnitPrice: suggestUnitPrice(
          customEst.breakdown.total,
          settings.defaultUtilityPercent,
          USD_RATE,
        ),
        sortOrder: 1,
        ...frozenEstimate(customEst),
      },
    });
    quotation = await prisma.produccionQuotation.findUnique({
      where: { id: created.id },
      include: { lines: { orderBy: { sortOrder: 'asc' } } },
    });
  }

  let order = await prisma.produccionOrder.findFirst({
    where: { applicationId: appId, code: orderCode },
    include: { lines: { orderBy: { sortOrder: 'asc' } } },
  });
  if (!order) {
    order = await prisma.produccionOrder.create({
      data: {
        applicationId: appId,
        clientId: client.id,
        quotationId: quotation.id,
        code: orderCode,
        status: 'CONFIRMED',
        orderedAt: daysFromNow(-6),
        promisedDeliveryAt: daysFromNow(settings.defaultLeadTimeDays - 6),
        currency: quotation.currency,
        exchangeRate: quotation.exchangeRate,
        igvEnabled: quotation.igvEnabled,
        igvPercent: quotation.igvPercent,
        depositPercent: quotation.depositPercent,
        notes: `Generado desde ${quotation.code}`,
        lines: {
          create: quotation.lines.map(
            (l: Record<string, unknown>, i: number) => ({
              furnitureId: l.furnitureId,
              kind: l.kind,
              description: l.description,
              dimensionsText: l.dimensionsText,
              quantity: l.quantity,
              unitPrice: l.unitPrice,
              utilityPercent: l.utilityPercent,
              suggestedUnitPrice: l.suggestedUnitPrice,
              sortOrder: i,
              estMaterialsUnitCost: l.estMaterialsUnitCost,
              estLaborUnitCost: l.estLaborUnitCost,
              estExtrasUnitCost: l.estExtrasUnitCost,
              estimatedUnitCost: l.estimatedUnitCost,
              fromStock: false,
            }),
          ),
        },
      },
      include: { lines: { orderBy: { sortOrder: 'asc' } } },
    });

    // Adelanto del 50% en la moneda del pedido.
    const totals = computeDocumentTotals({
      lines: order.lines.map(
        (l: { quantity: unknown; unitPrice: unknown }) => ({
          quantity: Number(l.quantity),
          unitPrice: Number(l.unitPrice),
        }),
      ),
      discountAmount: 0,
      igvEnabled: true,
      igvPercent: settings.igvPercent,
      depositPercent: settings.defaultDepositPercent,
    });
    await prisma.produccionOrderPayment.create({
      data: {
        applicationId: appId,
        orderId: order.id,
        kind: 'DEPOSIT',
        amount: totals.suggestedDeposit,
        currency: 'USD',
        paidAt: daysFromNow(-5),
        methodCode: 'transferencia',
        reference: 'TRF-00123456',
        status: 'PAID',
        notes: `Adelanto ${settings.defaultDepositPercent}% de ${totals.total} USD`,
      },
    });
  }

  await seedDeliveries(prisma, appId, client, order, party, year);
}

async function seedDeliveries(
  prisma: SeedDb,
  appId: string,
  client: ClientRow,
  order: {
    id: string;
    code: string;
    lines: { id: string; quantity: unknown; kind: string }[];
  },
  party: string,
  year: number,
): Promise<void> {
  const catalogLine = order.lines.find((l) => l.kind === 'CATALOG');
  const customLine = order.lines.find((l) => l.kind === 'CUSTOM');
  if (!catalogLine || !customLine) return;

  const deliveredCode = buildProduccionCode({
    prefix: 'ENT',
    year,
    party,
    seq: 1,
  });
  if (
    (await prisma.produccionDelivery.count({
      where: { applicationId: appId, code: deliveredCode },
    })) === 0
  ) {
    await prisma.produccionDelivery.create({
      data: {
        applicationId: appId,
        orderId: order.id,
        code: deliveredCode,
        status: 'DELIVERED',
        deliveryType: 'DELIVERY',
        scheduledAt: daysFromNow(-2),
        deliveredAt: daysFromNow(-2),
        address: 'Av. Ejemplo 123, Lima',
        recipientName: client.fullName,
        contactPhone: '+51 1 445 7788',
        deliveryCost: 60,
        balanceOverrideReason:
          'Entrega parcial autorizada con el adelanto del 50%',
        notes: `Entrega parcial del pedido ${order.code}: 1 comedor`,
        lines: { create: [{ orderLineId: catalogLine.id, quantity: 1 }] },
      },
    });
  }

  const scheduledCode = buildProduccionCode({
    prefix: 'ENT',
    year,
    party,
    seq: 2,
  });
  if (
    (await prisma.produccionDelivery.count({
      where: { applicationId: appId, code: scheduledCode },
    })) === 0
  ) {
    await prisma.produccionDelivery.create({
      data: {
        applicationId: appId,
        orderId: order.id,
        code: scheduledCode,
        status: 'SCHEDULED',
        deliveryType: 'INSTALLATION',
        scheduledAt: daysFromNow(10),
        address: 'Av. Ejemplo 123, Lima',
        recipientName: client.fullName,
        contactPhone: '+51 1 445 7788',
        notes: `Resto del pedido ${order.code}: 1 comedor y el mueble de TV`,
        lines: {
          create: [
            { orderLineId: catalogLine.id, quantity: 1 },
            { orderLineId: customLine.id, quantity: 1 },
          ],
        },
      },
    });
  }
}
