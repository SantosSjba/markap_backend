/**
 * Pasa los códigos de Producción al formato descriptivo (spec §4.8) y guarda el anterior en
 * `legacy_code` (solo si estaba vacío). Idempotente: solo recodifica códigos que no siguen el
 * formato nuevo. Procesa cada Application con slug 'produccion'.
 *
 *   Cotización  COT-<año>-<APELLIDO|RAZÓN>-<nnnn>[-V<n>]
 *   Pedido      PED-<año>-<APELLIDO>-<nnnn>
 *   OT          OT-<año>-<APELLIDO>-<nnnn> (hereda el número del pedido) | OT-<año>-STOCK-<nnnn>
 *   Mueble      MUE-<CATEGORÍA>-<nnnn> | a medida MED-<año>-<APELLIDO>-<nnnn>
 *   OC          OC-<año>-<PROVEEDOR>-<nnnn>
 *   Entrega     ENT-<año>-<APELLIDO>-<nnnn>
 *   Material    se mantiene MAT-...; si no empieza con MAT- pasa a MAT-<CATEGORÍA>-<nnnn>
 *
 * Al final deja `lastNumber` de cada serie en el mayor correlativo usado.
 *
 * Ejecutar UNA sola vez, antes del go-live, con la app inactiva; orden: SQL → backfill → codes.
 * Reintentos: recodificar es idempotente (códigos en formato nuevo no se tocan). Toda parte del
 * código sale de codePartyFromName ('SN' si no hay nombre; 'N' + dígitos si no tiene letras).
 *
 * Uso: pnpm run prisma:migrate:produccion-codes [-- --dry-run]
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  buildProduccionCode,
  codePartyFromName,
} from '../../src/modules/produccion/domain/utils/produccion-code.util';
import {
  PRODUCCION_DEFAULT_NUMBERING,
  PRODUCCION_NUMBERING_SERIES_KEYS as KEYS,
} from '../../src/modules/produccion/domain/constants/produccion-config.defaults';
import { todayDateOnlyLima } from '../../src/shared/domain/utils/peru-date.util';
import { createScriptLogger } from '../../src/shared/infrastructure/logging/script-logger';

const DRY = process.argv.includes('--dry-run');
const logger = createScriptLogger('Script:produccion-migrate-codes');
const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });

const PARTY = '[A-Z0-9]*[A-Z][A-Z0-9]*';
const RE = {
  QUOTATION: new RegExp(`^COT-\\d{4}-${PARTY}-(\\d{4,})(-V\\d+)?$`),
  ORDER: new RegExp(`^PED-\\d{4}-${PARTY}-(\\d{4,})$`),
  WORK_ORDER: new RegExp(`^OT-\\d{4}-${PARTY}-(\\d{4,})(-B)?$`),
  FURNITURE_CATALOG: /^MUE-[A-Z][A-Z0-9]*-(\d{4,})$/,
  FURNITURE_CUSTOM: new RegExp(`^MED-\\d{4}-${PARTY}-(\\d{4,})$`),
  PURCHASE_ORDER: new RegExp(`^OC-\\d{4}-${PARTY}-(\\d{4,})$`),
  DELIVERY: new RegExp(`^ENT-\\d{4}-${PARTY}-(\\d{4,})$`),
};

const counts: Record<string, { recoded: number; kept: number }> = {};
const tally = (type: string, recoded: boolean) => {
  counts[type] ??= { recoded: 0, kept: 0 };
  if (recoded) counts[type].recoded++;
  else counts[type].kept++;
};
const maxSeqByKey = new Map<string, number>(); // clave de serie → mayor correlativo usado

const yearOf = (d: Date) => Number(todayDateOnlyLima(d).slice(0, 4));
const normCat = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
const isCompanyClient = (c: { documentNumber: string; legalRepresentativeName: string | null }) =>
  /^20\d{9}$/.test(c.documentNumber.trim()) || !!c.legalRepresentativeName;

class Sequencer {
  private next = new Map<string, number>();
  constructor(private readonly used: Set<string>) {}
  seed(counterKey: string, seq: number) {
    this.next.set(counterKey, Math.max(this.next.get(counterKey) ?? 0, seq));
  }
  /** Reserva el siguiente correlativo libre de `counterKey` que no choque con un código usado. */
  allocate(counterKey: string, build: (seq: number) => string): { code: string; seq: number } {
    let seq = (this.next.get(counterKey) ?? 0) + 1;
    let code = build(seq);
    while (this.used.has(code)) code = build(++seq);
    this.next.set(counterKey, seq);
    this.used.add(code);
    return { code, seq };
  }
}

function track(seriesKey: string, seq: number) {
  maxSeqByKey.set(seriesKey, Math.max(maxSeqByKey.get(seriesKey) ?? 0, seq));
}

async function processApplication(applicationId: string) {
  const [quotations, orders, workOrders, furniture, purchaseOrders, deliveries, materials] =
    await Promise.all([
      prisma.produccionQuotation.findMany({
        where: { applicationId },
        orderBy: [{ version: 'asc' }, { createdAt: 'asc' }],
        include: { client: true },
      }),
      prisma.produccionOrder.findMany({
        where: { applicationId },
        orderBy: { createdAt: 'asc' },
        include: { client: true },
      }),
      prisma.produccionWorkOrder.findMany({
        where: { applicationId },
        orderBy: { createdAt: 'asc' },
        include: { order: { select: { id: true } } },
      }),
      prisma.produccionFurniture.findMany({
        where: { applicationId },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.produccionPurchaseOrder.findMany({
        where: { applicationId },
        orderBy: { createdAt: 'asc' },
        include: { supplier: { select: { companyName: true } } },
      }),
      prisma.produccionDelivery.findMany({
        where: { applicationId },
        orderBy: { createdAt: 'asc' },
        include: { order: { include: { client: true } } },
      }),
      prisma.produccionMaterial.findMany({
        where: { applicationId },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
  const [furnCats, matCats] = await Promise.all([
    prisma.produccionFurnitureCategoryConfig.findMany({ where: { applicationId } }),
    prisma.produccionMaterialCategoryConfig.findMany({ where: { applicationId } }),
  ]);
  const furnCatLabel = new Map(furnCats.map((c) => [c.code, c.label]));
  const matCatLabel = new Map(matCats.map((c) => [c.code, c.label]));

  const used = new Set<string>([
    ...quotations.map((r) => r.code),
    ...orders.map((r) => r.code),
    ...workOrders.map((r) => r.code),
    ...furniture.map((r) => r.code),
    ...purchaseOrders.map((r) => r.code),
    ...deliveries.map((r) => r.code),
    ...materials.map((r) => r.code),
  ]);
  const seq = new Sequencer(used);

  // Siembra contadores con los códigos que ya están en formato nuevo.
  const year4 = (code: string) => Number(code.match(/-(\d{4})-/)?.[1] ?? 0);
  for (const r of quotations) {
    const m = RE.QUOTATION.exec(r.code);
    if (m) {
      seq.seed(`COT|${year4(r.code)}`, Number(m[1]));
      track(KEYS.QUOTATION, Number(m[1]));
    }
  }
  for (const r of orders) {
    const m = RE.ORDER.exec(r.code);
    if (m) {
      seq.seed(`PED|${year4(r.code)}`, Number(m[1]));
      track(KEYS.ORDER, Number(m[1]));
    }
  }
  for (const r of workOrders) {
    const m = RE.WORK_ORDER.exec(r.code);
    if (m && /^OT-\d{4}-STOCK-/.test(r.code)) {
      seq.seed(`OT|${year4(r.code)}`, Number(m[1]));
      track(KEYS.WORK_ORDER, Number(m[1]));
    }
  }
  for (const r of furniture) {
    const c = RE.FURNITURE_CATALOG.exec(r.code);
    if (c) {
      seq.seed('MUE', Number(c[1]));
      track(KEYS.FURNITURE, Number(c[1]));
    }
    const m = RE.FURNITURE_CUSTOM.exec(r.code);
    if (m) {
      seq.seed(`MED|${year4(r.code)}`, Number(m[1]));
      track(KEYS.FURNITURE, Number(m[1]));
    }
  }
  for (const r of purchaseOrders) {
    const m = RE.PURCHASE_ORDER.exec(r.code);
    if (m) {
      seq.seed(`OC|${year4(r.code)}`, Number(m[1]));
      track(KEYS.PURCHASE_ORDER, Number(m[1]));
    }
  }
  for (const r of deliveries) {
    const m = RE.DELIVERY.exec(r.code);
    if (m) {
      seq.seed(`ENT|${year4(r.code)}`, Number(m[1]));
      track(KEYS.DELIVERY, Number(m[1]));
    }
  }
  for (const r of materials) {
    const m = /^MAT-([A-Z0-9]+)-(\d{4,})$/.exec(r.code);
    if (m) seq.seed(`MAT|${m[1]}`, Number(m[2]));
  }

  const partyOf = (c: { fullName: string; documentNumber: string; legalRepresentativeName: string | null }) =>
    codePartyFromName(c.fullName, isCompanyClient(c));

  // Cotizaciones (versiones heredan el número de la raíz) --------------------
  const quotationBase = new Map<string, string>(); // id → código sin -V
  for (const r of quotations) {
    if (RE.QUOTATION.test(r.code)) {
      quotationBase.set(r.id, r.code.replace(/-V\d+$/, ''));
      tally('quotations', false);
      continue;
    }
    const versionSuffix = r.version > 1 ? `-V${r.version}` : '';
    const parentBase = r.parentQuotationId ? quotationBase.get(r.parentQuotationId) : undefined;
    let code: string;
    let base: string;
    if (parentBase && versionSuffix) {
      base = parentBase;
      code = `${base}${versionSuffix}`;
      if (used.has(code)) {
        code = seq.allocate(`COT|${yearOf(r.createdAt)}`, (n) =>
          buildProduccionCode({
            prefix: 'COT',
            year: yearOf(r.createdAt),
            party: partyOf(r.client),
            seq: n,
            suffix: versionSuffix.slice(1),
          }),
        ).code;
        base = code.replace(/-V\d+$/, '');
      } else used.add(code);
    } else {
      const y = yearOf(r.createdAt);
      const a = seq.allocate(`COT|${y}`, (n) =>
        buildProduccionCode({
          prefix: 'COT',
          year: y,
          party: partyOf(r.client),
          seq: n,
          suffix: versionSuffix ? versionSuffix.slice(1) : null,
        }),
      );
      code = a.code;
      base = code.replace(/-V\d+$/, '');
      track(KEYS.QUOTATION, a.seq);
    }
    quotationBase.set(r.id, base);
    logger.info({ event: 'code.quotation' }, `${r.code} → ${code}`);
    if (!DRY) {
      await prisma.produccionQuotation.update({
        where: { id: r.id },
        data: { code, legacyCode: r.legacyCode ?? r.code },
      });
    }
    tally('quotations', true);
  }

  // Pedidos ------------------------------------------------------------------
  const orderCodeById = new Map<string, string>();
  for (const r of orders) {
    if (RE.ORDER.test(r.code)) {
      orderCodeById.set(r.id, r.code);
      tally('orders', false);
      continue;
    }
    const y = yearOf(r.orderedAt);
    const a = seq.allocate(`PED|${y}`, (n) =>
      buildProduccionCode({ prefix: 'PED', year: y, party: partyOf(r.client), seq: n }),
    );
    track(KEYS.ORDER, a.seq);
    orderCodeById.set(r.id, a.code);
    logger.info({ event: 'code.order' }, `${r.code} → ${a.code}`);
    if (!DRY) {
      await prisma.produccionOrder.update({
        where: { id: r.id },
        data: { code: a.code, legacyCode: r.legacyCode ?? r.code },
      });
    }
    tally('orders', true);
  }

  // Órdenes de trabajo ---------------------------------------------------------
  const clientCache = new Map<string, string>();
  const clientParty = async (clientId: string) => {
    if (!clientCache.has(clientId)) {
      const c = await prisma.client.findUnique({ where: { id: clientId } });
      clientCache.set(clientId, c ? partyOf(c) : 'SN');
    }
    return clientCache.get(clientId)!;
  };
  for (const r of workOrders) {
    if (RE.WORK_ORDER.test(r.code)) {
      tally('workOrders', false);
      continue;
    }
    let code: string;
    const orderCode = r.order ? orderCodeById.get(r.order.id) : undefined;
    const inherited = orderCode ? /^PED-(\d{4}-.+-\d{4,})$/.exec(orderCode) : null;
    if (inherited) {
      const base = `OT-${inherited[1]}`;
      code = used.has(base) ? `${base}-B` : base;
      used.add(code);
    } else {
      const y = yearOf(r.createdAt);
      const party =
        r.kind === 'ORDER' && r.clientId ? await clientParty(r.clientId) : 'STOCK';
      const a = seq.allocate(`OT|${y}`, (n) =>
        buildProduccionCode({ prefix: 'OT', year: y, party: party || 'STOCK', seq: n }),
      );
      code = a.code;
      if (!party || party === 'STOCK') track(KEYS.WORK_ORDER, a.seq);
    }
    logger.info({ event: 'code.work-order' }, `${r.code} → ${code}`);
    if (!DRY) {
      await prisma.produccionWorkOrder.update({
        where: { id: r.id },
        data: { code, legacyCode: r.legacyCode ?? r.code },
      });
    }
    tally('workOrders', true);
  }

  // Muebles --------------------------------------------------------------------
  const quotationClientParty = new Map(quotations.map((q) => [q.id, partyOf(q.client)]));
  for (const r of furniture) {
    if (RE.FURNITURE_CATALOG.test(r.code) || RE.FURNITURE_CUSTOM.test(r.code)) {
      tally('furniture', false);
      continue;
    }
    let code: string;
    if (r.isCustom) {
      const y = yearOf(r.createdAt);
      const party = r.customClientName
        ? codePartyFromName(r.customClientName, false)
        : ((r.originQuotationId && quotationClientParty.get(r.originQuotationId)) || 'SN');
      const a = seq.allocate(`MED|${y}`, (n) =>
        buildProduccionCode({ prefix: 'MED', year: y, party, seq: n }),
      );
      code = a.code;
      track(KEYS.FURNITURE, a.seq);
    } else {
      const cat = normCat(furnCatLabel.get(r.category) ?? r.category) || 'OTRO';
      const a = seq.allocate('MUE', (n) =>
        buildProduccionCode({ prefix: `MUE-${cat}`, seq: n }),
      );
      code = a.code;
      track(KEYS.FURNITURE, a.seq);
    }
    logger.info({ event: 'code.furniture' }, `${r.code} → ${code}`);
    if (!DRY) {
      await prisma.produccionFurniture.update({
        where: { id: r.id },
        data: { code, legacyCode: r.legacyCode ?? r.code },
      });
    }
    tally('furniture', true);
  }

  // Órdenes de compra ------------------------------------------------------------
  for (const r of purchaseOrders) {
    if (RE.PURCHASE_ORDER.test(r.code)) {
      tally('purchaseOrders', false);
      continue;
    }
    const y = yearOf(r.orderedAt);
    const party = codePartyFromName(r.supplier.companyName, true);
    const a = seq.allocate(`OC|${y}`, (n) =>
      buildProduccionCode({ prefix: 'OC', year: y, party, seq: n }),
    );
    track(KEYS.PURCHASE_ORDER, a.seq);
    logger.info({ event: 'code.purchase-order' }, `${r.code} → ${a.code}`);
    if (!DRY) {
      await prisma.produccionPurchaseOrder.update({
        where: { id: r.id },
        data: { code: a.code, legacyCode: r.legacyCode ?? r.code },
      });
    }
    tally('purchaseOrders', true);
  }

  // Entregas ---------------------------------------------------------------------
  for (const r of deliveries) {
    if (RE.DELIVERY.test(r.code)) {
      tally('deliveries', false);
      continue;
    }
    const y = yearOf(r.createdAt);
    const party = partyOf(r.order.client);
    const a = seq.allocate(`ENT|${y}`, (n) =>
      buildProduccionCode({ prefix: 'ENT', year: y, party, seq: n }),
    );
    track(KEYS.DELIVERY, a.seq);
    logger.info({ event: 'code.delivery' }, `${r.code} → ${a.code}`);
    if (!DRY) {
      await prisma.produccionDelivery.update({
        where: { id: r.id },
        data: { code: a.code, legacyCode: r.legacyCode ?? r.code },
      });
    }
    tally('deliveries', true);
  }

  // Materiales: solo los que no empiezan con MAT- -----------------------------------
  for (const r of materials) {
    if (r.code.startsWith('MAT-')) {
      tally('materials', false);
      continue;
    }
    const cat = normCat(matCatLabel.get(r.category) ?? r.category) || 'OTROS';
    const a = seq.allocate(`MAT|${cat}`, (n) =>
      buildProduccionCode({ prefix: `MAT-${cat}`, seq: n }),
    );
    logger.info({ event: 'code.material' }, `${r.code} → ${a.code}`);
    if (!DRY) {
      await prisma.produccionMaterial.update({
        where: { id: r.id },
        data: { code: a.code, legacyCode: r.legacyCode ?? r.code },
      });
    }
    tally('materials', true);
  }

  // Series: lastNumber nunca baja, y se crea la serie si falta ----------------------
  for (const def of PRODUCCION_DEFAULT_NUMBERING) {
    const max = maxSeqByKey.get(def.seriesKey) ?? 0;
    const row = await prisma.produccionNumberingSeries.findUnique({
      where: { applicationId_seriesKey: { applicationId, seriesKey: def.seriesKey } },
    });
    if (row) {
      if (max > row.lastNumber) {
        logger.info({ event: 'series.update' }, `${def.seriesKey}: ${row.lastNumber} → ${max}`);
        if (!DRY) {
          await prisma.produccionNumberingSeries.update({
            where: { id: row.id },
            data: { lastNumber: max },
          });
        }
      }
    } else if (max > 0) {
      logger.info({ event: 'series.create' }, `${def.seriesKey}: nueva con lastNumber ${max}`);
      if (!DRY) {
        await prisma.produccionNumberingSeries.create({
          data: {
            applicationId,
            seriesKey: def.seriesKey,
            prefix: def.prefix,
            includeYear: def.includeYear,
            lastNumber: max,
            padLength: 4,
          },
        });
      }
    }
  }
}

async function main() {
  logger.info({ event: 'codes.start' }, DRY ? 'MODO DRY-RUN: no se escribe nada.' : 'Recodificando.');
  const apps = await prisma.application.findMany({
    where: { slug: 'produccion' },
    select: { id: true },
  });
  for (const app of apps) await processApplication(app.id);
  logger.info(
    { event: 'codes.done' },
    `${DRY ? '[dry-run] ' : ''}${apps.length} aplicación(es). Resultado: ${JSON.stringify(counts)}`,
  );
}

main()
  .catch((err) => {
    logger.error({ event: 'codes.failed', err }, 'Operación del script fallida');
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
