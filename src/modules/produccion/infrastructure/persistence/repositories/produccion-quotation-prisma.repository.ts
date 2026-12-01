import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import type { ProduccionCurrencyCode } from '../../../domain/repositories/produccion-config.repository';
import {
  QUOTATION_NOT_DRAFT_MESSAGE,
  QUOTATION_VERSION_CONFLICT_MESSAGE,
} from '../../../domain/sales/quotation-rules';
import type {
  ProduccionCustomFurnitureWrite,
  ProduccionOrderFromQuotationInput,
  ProduccionQuotationAcceptInput,
  ProduccionQuotationHeaderWrite,
  ProduccionQuotationLineWrite,
  ProduccionQuotationListQuery,
  ProduccionQuotationRecord,
  ProduccionQuotationRepository,
  ProduccionQuotationStatus,
  ProduccionQuotationVersionInput,
} from '../../../domain/repositories/produccion-sales.repository';

type Tx = Prisma.TransactionClient;

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

const dec = (v: number) => new Prisma.Decimal(v);
const decOrNull = (v: number | null | undefined) =>
  v === null || v === undefined ? null : new Prisma.Decimal(v);

/** `YYYY-MM-DD` → medianoche UTC; ISO completo tal cual. */
function toDate(v: string | null | undefined): Date | null {
  if (!v) return null;
  return new Date(v.length === 10 ? `${v}T00:00:00.000Z` : v);
}

const RECORD_INCLUDE = {
  client: { select: { fullName: true } },
  order: { select: { id: true, code: true } },
  parentQuotation: { select: { code: true } },
  lines: {
    include: {
      furniture: { select: { code: true, name: true, isCustom: true } },
    },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  },
} satisfies Prisma.ProduccionQuotationInclude;

type RecordRow = Prisma.ProduccionQuotationGetPayload<{
  include: typeof RECORD_INCLUDE;
}>;

function mapRecord(r: RecordRow): ProduccionQuotationRecord {
  return {
    id: r.id,
    applicationId: r.applicationId,
    code: r.code,
    legacyCode: r.legacyCode,
    status: r.status as ProduccionQuotationStatus,
    clientId: r.clientId,
    clientName: r.client.fullName,
    validUntil: r.validUntil?.toISOString() ?? null,
    sentAt: r.sentAt?.toISOString() ?? null,
    acceptedAt: r.acceptedAt?.toISOString() ?? null,
    rejectedAt: r.rejectedAt?.toISOString() ?? null,
    rejectionReason: r.rejectionReason,
    notes: r.notes,
    currency: r.currency as ProduccionCurrencyCode,
    exchangeRate: numOrNull(r.exchangeRate),
    discountAmount: num(r.discountAmount),
    igvEnabled: r.igvEnabled,
    igvPercent: num(r.igvPercent),
    depositPercent: num(r.depositPercent),
    leadTimeDays: r.leadTimeDays,
    deliveryTerms: r.deliveryTerms,
    version: r.version,
    parentQuotationId: r.parentQuotationId,
    parentQuotationCode: r.parentQuotation?.code ?? null,
    orderId: r.order?.id ?? null,
    orderCode: r.order?.code ?? null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    lines: r.lines.map((l) => ({
      id: l.id,
      kind: l.kind === 'CUSTOM' ? 'CUSTOM' : 'CATALOG',
      furnitureId: l.furnitureId,
      furnitureCode: l.furniture.code,
      furnitureName: l.furniture.name,
      furnitureIsCustom: l.furniture.isCustom,
      description: l.description || l.furniture.name,
      dimensionsText: l.dimensionsText,
      quantity: num(l.quantity),
      unitPrice: num(l.unitPrice),
      discountPercent: numOrNull(l.discountPercent),
      utilityPercent: numOrNull(l.utilityPercent),
      notes: l.notes,
      sortOrder: l.sortOrder,
      estMaterialsUnitCost: numOrNull(l.estMaterialsUnitCost),
      estLaborUnitCost: numOrNull(l.estLaborUnitCost),
      estExtrasUnitCost: numOrNull(l.estExtrasUnitCost),
      estimatedUnitCost: numOrNull(l.estimatedUnitCost),
      estimateBackfilled: l.estimateBackfilled,
    })),
  };
}

/**
 * Bloquea la cotización dentro de la transacción y exige DRAFT en la misma escritura;
 * si otra petición la envió o aceptó entretanto, 409.
 */
async function lockDraftTx(tx: Tx, id: string) {
  const res = await tx.produccionQuotation.updateMany({
    where: { id, status: 'DRAFT' },
    data: { updatedAt: new Date() },
  });
  if (res.count === 0) throw new ConflictException(QUOTATION_NOT_DRAFT_MESSAGE);
}

function headerData(h: Partial<ProduccionQuotationHeaderWrite>) {
  const d: Prisma.ProduccionQuotationUncheckedUpdateManyInput = {};
  if (h.clientId !== undefined) d.clientId = h.clientId;
  if (h.currency !== undefined) d.currency = h.currency;
  if (h.exchangeRate !== undefined) d.exchangeRate = decOrNull(h.exchangeRate);
  if (h.validUntil !== undefined) d.validUntil = toDate(h.validUntil);
  if (h.discountAmount !== undefined) d.discountAmount = dec(h.discountAmount);
  if (h.igvEnabled !== undefined) d.igvEnabled = h.igvEnabled;
  if (h.igvPercent !== undefined) d.igvPercent = dec(h.igvPercent);
  if (h.depositPercent !== undefined) d.depositPercent = dec(h.depositPercent);
  if (h.leadTimeDays !== undefined) d.leadTimeDays = h.leadTimeDays;
  if (h.deliveryTerms !== undefined) d.deliveryTerms = h.deliveryTerms;
  if (h.notes !== undefined) d.notes = h.notes;
  return d;
}

function lineData(l: Partial<ProduccionQuotationLineWrite>) {
  const d: Prisma.ProduccionQuotationLineUncheckedUpdateManyInput = {};
  if (l.kind !== undefined) d.kind = l.kind;
  if (l.furnitureId) d.furnitureId = l.furnitureId;
  if (l.description !== undefined) d.description = l.description;
  if (l.dimensionsText !== undefined) d.dimensionsText = l.dimensionsText;
  if (l.quantity !== undefined) d.quantity = dec(l.quantity);
  if (l.unitPrice !== undefined) d.unitPrice = dec(l.unitPrice);
  if (l.discountPercent !== undefined)
    d.discountPercent = decOrNull(l.discountPercent);
  if (l.utilityPercent !== undefined)
    d.utilityPercent = decOrNull(l.utilityPercent);
  if (l.notes !== undefined) d.notes = l.notes;
  if (l.sortOrder !== undefined) d.sortOrder = l.sortOrder;
  return d;
}

/** Crea el pedido (con sus líneas y est*) desde una cotización, dentro de la transacción dada. */
async function createOrderTx(
  tx: Tx,
  o: ProduccionOrderFromQuotationInput,
): Promise<string> {
  const existing = await tx.produccionOrder.findUnique({
    where: { quotationId: o.quotationId },
    select: { id: true },
  });
  if (existing) throw new ConflictException('La cotización ya tiene un pedido');
  const row = await tx.produccionOrder.create({
    data: {
      applicationId: o.applicationId,
      clientId: o.clientId,
      quotationId: o.quotationId,
      code: o.code,
      status: 'PENDING',
      orderedAt: new Date(),
      notes: o.notes,
      currency: o.currency,
      exchangeRate: decOrNull(o.exchangeRate),
      discountAmount: dec(o.discountAmount),
      igvEnabled: o.igvEnabled,
      igvPercent: dec(o.igvPercent),
      depositPercent: dec(o.depositPercent),
      promisedDeliveryAt: toDate(o.promisedDeliveryAt),
      lines: {
        create: o.lines.map((l) => ({
          furnitureId: l.furnitureId,
          kind: l.kind,
          description: l.description,
          dimensionsText: l.dimensionsText,
          quantity: dec(l.quantity),
          unitPrice: dec(l.unitPrice),
          discountPercent: decOrNull(l.discountPercent),
          utilityPercent: decOrNull(l.utilityPercent),
          notes: l.notes,
          sortOrder: l.sortOrder,
          estMaterialsUnitCost: decOrNull(l.estMaterialsUnitCost),
          estLaborUnitCost: decOrNull(l.estLaborUnitCost),
          estExtrasUnitCost: decOrNull(l.estExtrasUnitCost),
          estimatedUnitCost: decOrNull(l.estimatedUnitCost),
          estimateBackfilled: l.estimateBackfilled,
        })),
      },
    },
    select: { id: true },
  });
  return row.id;
}

/** Borra la ficha a medida si ninguna cotización, pedido u OT la usa. */
export async function deleteCustomFurnitureIfUnused(
  tx: Tx,
  furnitureId: string,
) {
  const f = await tx.produccionFurniture.findUnique({
    where: { id: furnitureId },
    select: {
      isCustom: true,
      _count: {
        select: {
          quotationLines: true,
          orderLines: true,
          workOrderLines: true,
        },
      },
    },
  });
  if (!f?.isCustom) return;
  const c = f._count;
  if (c.quotationLines + c.orderLines + c.workOrderLines > 0) return;
  await tx.produccionFurniture.delete({ where: { id: furnitureId } });
}

/** Copia profunda de la ficha a medida (BOM, MO, gastos, imágenes) con nuevo código. */
async function cloneCustomFurnitureTx(
  tx: Tx,
  sourceId: string,
  code: string,
  originQuotationId: string,
): Promise<string> {
  const f = await tx.produccionFurniture.findUniqueOrThrow({
    where: { id: sourceId },
    include: {
      bomLines: { orderBy: { sortOrder: 'asc' } },
      laborEntries: { orderBy: { sortOrder: 'asc' } },
      extraExpenses: { orderBy: { sortOrder: 'asc' } },
      images: { orderBy: { sortOrder: 'asc' } },
    },
  });
  const row = await tx.produccionFurniture.create({
    data: {
      applicationId: f.applicationId,
      code,
      name: f.name,
      category: f.category,
      description: f.description,
      widthCm: f.widthCm,
      depthCm: f.depthCm,
      heightCm: f.heightCm,
      referencePrice: f.referencePrice,
      referencePriceCurrency: f.referencePriceCurrency,
      technicalSheetUrl: f.technicalSheetUrl,
      notes: f.notes,
      isActive: f.isActive,
      isCustom: true,
      originQuotationId,
      customClientName: f.customClientName,
      finish: f.finish,
      material: f.material,
      bomLines: {
        create: f.bomLines.map((b) => ({
          sortOrder: b.sortOrder,
          materialId: b.materialId,
          materialName: b.materialName,
          unit: b.unit,
          quantity: b.quantity,
          unitCost: b.unitCost,
          wastePercent: b.wastePercent,
          notes: b.notes,
        })),
      },
      laborEntries: {
        create: f.laborEntries.map((le) => ({
          laborRateId: le.laborRateId,
          description: le.description,
          hours: le.hours,
          hourlyRate: le.hourlyRate,
          sortOrder: le.sortOrder,
        })),
      },
      extraExpenses: {
        create: f.extraExpenses.map((e) => ({
          catalogItemId: e.catalogItemId,
          description: e.description,
          amount: e.amount,
          sortOrder: e.sortOrder,
        })),
      },
      images: {
        create: f.images.map((im) => ({
          sortOrder: im.sortOrder,
          url: im.url,
        })),
      },
    },
    select: { id: true },
  });
  return row.id;
}

@Injectable()
export class ProduccionQuotationPrismaRepository implements ProduccionQuotationRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: ProduccionQuotationListQuery) {
    const app = await this.prisma.application.findUnique({
      where: { slug: query.applicationSlug.trim() },
    });
    if (!app) return { data: [], total: 0 };

    const and: Prisma.ProduccionQuotationWhereInput[] = [
      { applicationId: app.id },
    ];
    if (query.status) and.push({ status: query.status });
    const cutoff = toDate(query.todayIso)!;
    if (query.expiry === 'expired') and.push({ validUntil: { lt: cutoff } });
    if (query.expiry === 'current')
      and.push({
        OR: [{ validUntil: null }, { validUntil: { gte: cutoff } }],
      });
    if (query.clientId) and.push({ clientId: query.clientId });
    if (query.currency) and.push({ currency: query.currency });
    if (query.furnitureId)
      and.push({ lines: { some: { furnitureId: query.furnitureId } } });
    if (query.search?.trim()) {
      const q = query.search.trim();
      and.push({
        OR: [
          { code: { contains: q, mode: 'insensitive' } },
          { legacyCode: { contains: q, mode: 'insensitive' } },
          { client: { fullName: { contains: q, mode: 'insensitive' } } },
        ],
      });
    }
    const where: Prisma.ProduccionQuotationWhereInput = { AND: and };
    const [rows, total] = await Promise.all([
      this.prisma.produccionQuotation.findMany({
        where,
        include: RECORD_INCLUDE,
        orderBy: { updatedAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.produccionQuotation.count({ where }),
    ]);
    return { data: rows.map(mapRecord), total };
  }

  async findRecord(id: string, applicationSlug?: string) {
    const row = await this.prisma.produccionQuotation.findUnique({
      where: { id },
      include: { ...RECORD_INCLUDE, application: { select: { slug: true } } },
    });
    if (!row) return null;
    if (
      applicationSlug?.trim() &&
      row.application.slug !== applicationSlug.trim()
    )
      return null;
    return mapRecord(row);
  }

  async findRecords(ids: string[]) {
    if (!ids.length) return [];
    const rows = await this.prisma.produccionQuotation.findMany({
      where: { id: { in: ids } },
      include: RECORD_INCLUDE,
    });
    return rows.map(mapRecord);
  }

  async findClient(applicationId: string, clientId: string) {
    const c = await this.prisma.client.findFirst({
      where: { id: clientId, applicationId },
      select: {
        id: true,
        fullName: true,
        documentNumber: true,
        legalRepresentativeName: true,
      },
    });
    return c ?? null;
  }

  async findFurniture(applicationId: string, furnitureId: string) {
    const f = await this.prisma.produccionFurniture.findFirst({
      where: { id: furnitureId, applicationId },
      select: {
        id: true,
        code: true,
        name: true,
        isCustom: true,
        widthCm: true,
        depthCm: true,
        heightCm: true,
      },
    });
    return f ?? null;
  }

  async quotationCodeExists(applicationId: string, code: string) {
    const n = await this.prisma.produccionQuotation.count({
      where: { applicationId, code },
    });
    return n > 0;
  }

  async furnitureCodeExists(applicationId: string, code: string) {
    const n = await this.prisma.produccionFurniture.count({
      where: { applicationId, code },
    });
    return n > 0;
  }

  async orderCodeExists(applicationId: string, code: string) {
    const n = await this.prisma.produccionOrder.count({
      where: { applicationId, code },
    });
    return n > 0;
  }

  async create(
    applicationId: string,
    data: ProduccionQuotationHeaderWrite & { code: string },
  ) {
    const row = await this.prisma.produccionQuotation.create({
      data: {
        applicationId,
        clientId: data.clientId,
        code: data.code,
        status: 'DRAFT',
        validUntil: toDate(data.validUntil),
        notes: data.notes,
        currency: data.currency,
        exchangeRate: decOrNull(data.exchangeRate),
        discountAmount: dec(data.discountAmount),
        igvEnabled: data.igvEnabled,
        igvPercent: dec(data.igvPercent),
        depositPercent: dec(data.depositPercent),
        leadTimeDays: data.leadTimeDays,
        deliveryTerms: data.deliveryTerms,
      },
      select: { id: true },
    });
    return row.id;
  }

  async updateHeader(
    id: string,
    patch: Partial<ProduccionQuotationHeaderWrite>,
  ) {
    const res = await this.prisma.produccionQuotation.updateMany({
      where: { id, status: 'DRAFT' },
      data: { ...headerData(patch), updatedAt: new Date() },
    });
    if (res.count === 0)
      throw new ConflictException(QUOTATION_NOT_DRAFT_MESSAGE);
  }

  async addLine(
    quotationId: string,
    line: ProduccionQuotationLineWrite,
    custom?: ProduccionCustomFurnitureWrite,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await lockDraftTx(tx, quotationId);
      let furnitureId = line.furnitureId;
      if (custom) {
        const q = await tx.produccionQuotation.findUniqueOrThrow({
          where: { id: quotationId },
          select: { applicationId: true },
        });
        const f = await tx.produccionFurniture.create({
          data: {
            applicationId: q.applicationId,
            code: custom.code,
            name: custom.name,
            category: custom.category,
            description: custom.description,
            widthCm: custom.widthCm,
            depthCm: custom.depthCm,
            heightCm: custom.heightCm,
            finish: custom.finish,
            material: custom.material,
            referencePrice: dec(custom.referencePrice),
            referencePriceCurrency: custom.referencePriceCurrency,
            isCustom: true,
            originQuotationId: quotationId,
            customClientName: custom.customClientName,
          },
          select: { id: true },
        });
        furnitureId = f.id;
      }
      if (!furnitureId) throw new Error('Línea sin mueble');
      const row = await tx.produccionQuotationLine.create({
        data: {
          quotationId,
          furnitureId,
          kind: line.kind,
          description: line.description,
          dimensionsText: line.dimensionsText,
          quantity: dec(line.quantity),
          unitPrice: dec(line.unitPrice),
          discountPercent: decOrNull(line.discountPercent),
          utilityPercent: decOrNull(line.utilityPercent),
          notes: line.notes,
          sortOrder: line.sortOrder,
        },
        select: { id: true },
      });
      return row.id;
    });
  }

  async updateLine(
    quotationId: string,
    lineId: string,
    patch: Partial<Omit<ProduccionQuotationLineWrite, 'kind' | 'sortOrder'>>,
  ) {
    await this.prisma.$transaction(async (tx) => {
      await lockDraftTx(tx, quotationId);
      await tx.produccionQuotationLine.updateMany({
        where: { id: lineId, quotationId },
        data: lineData(patch),
      });
    });
  }

  async deleteLine(quotationId: string, lineId: string) {
    await this.prisma.$transaction(async (tx) => {
      await lockDraftTx(tx, quotationId);
      const line = await tx.produccionQuotationLine.findFirst({
        where: { id: lineId, quotationId },
        select: {
          furnitureId: true,
          furniture: { select: { originQuotationId: true } },
        },
      });
      if (!line) return;
      await tx.produccionQuotationLine.delete({ where: { id: lineId } });
      if (line.furniture.originQuotationId === quotationId)
        await deleteCustomFurnitureIfUnused(tx, line.furnitureId);
    });
  }

  async reorderLines(quotationId: string, lineIds: string[]) {
    await this.prisma.$transaction(async (tx) => {
      await lockDraftTx(tx, quotationId);
      for (const [i, id] of lineIds.entries()) {
        await tx.produccionQuotationLine.updateMany({
          where: { id, quotationId },
          data: { sortOrder: i },
        });
      }
    });
  }

  async markSent(id: string, sentAt: Date) {
    const res = await this.prisma.produccionQuotation.updateMany({
      where: { id, status: 'DRAFT' },
      data: { status: 'SENT', sentAt },
    });
    if (res.count === 0)
      throw new ConflictException(
        'Solo se puede enviar una cotización en borrador',
      );
  }

  async reject(id: string, data: { rejectedAt: Date; reason: string }) {
    const res = await this.prisma.produccionQuotation.updateMany({
      where: { id, status: 'SENT' },
      data: {
        status: 'REJECTED',
        rejectedAt: data.rejectedAt,
        rejectionReason: data.reason,
      },
    });
    if (res.count === 0)
      throw new ConflictException(
        'Solo se puede rechazar una cotización enviada',
      );
  }

  async accept(id: string, input: ProduccionQuotationAcceptInput) {
    return this.prisma.$transaction(async (tx) => {
      const res = await tx.produccionQuotation.updateMany({
        where: { id, status: 'SENT' },
        data: { status: 'ACCEPTED', acceptedAt: input.acceptedAt },
      });
      if (res.count === 0)
        throw new ConflictException(
          'Solo se puede aceptar una cotización enviada',
        );
      for (const e of input.estimates) {
        await tx.produccionQuotationLine.updateMany({
          where: { id: e.lineId, quotationId: id },
          data: {
            estMaterialsUnitCost: dec(e.materials),
            estLaborUnitCost: dec(e.labor),
            estExtrasUnitCost: dec(e.extras),
            estimatedUnitCost: dec(e.total),
            estimateBackfilled: false,
          },
        });
      }
      if (input.supersede?.ids.length) {
        await tx.produccionQuotation.updateMany({
          where: {
            id: { in: input.supersede.ids },
            status: { in: ['DRAFT', 'SENT'] },
          },
          data: {
            status: 'REJECTED',
            rejectedAt: input.acceptedAt,
            rejectionReason: input.supersede.reason,
          },
        });
      }
      const orderId = input.order ? await createOrderTx(tx, input.order) : null;
      return { orderId };
    });
  }

  async findVersionChain(id: string) {
    let rootId = id;
    for (let i = 0; i < 100; i++) {
      const row = await this.prisma.produccionQuotation.findUnique({
        where: { id: rootId },
        select: { parentQuotationId: true },
      });
      if (!row?.parentQuotationId) break;
      rootId = row.parentQuotationId;
    }
    const out: {
      id: string;
      code: string;
      status: ProduccionQuotationStatus;
    }[] = [];
    let frontier = [rootId];
    const seen = new Set<string>();
    while (frontier.length) {
      const rows = await this.prisma.produccionQuotation.findMany({
        where: {
          OR: [
            { id: { in: frontier } },
            { parentQuotationId: { in: frontier } },
          ],
        },
        select: { id: true, code: true, status: true },
      });
      frontier = [];
      for (const r of rows) {
        if (seen.has(r.id)) continue;
        seen.add(r.id);
        out.push({ ...r, status: r.status as ProduccionQuotationStatus });
        frontier.push(r.id);
      }
    }
    return out;
  }

  async createOrder(order: ProduccionOrderFromQuotationInput) {
    return this.prisma.$transaction((tx) => createOrderTx(tx, order));
  }

  async createVersion(
    sourceId: string,
    input: ProduccionQuotationVersionInput,
  ) {
    try {
      return await this.createVersionTx(sourceId, input);
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        throw new ConflictException(QUOTATION_VERSION_CONFLICT_MESSAGE);
      throw e;
    }
  }

  private async createVersionTx(
    sourceId: string,
    input: ProduccionQuotationVersionInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const src = await tx.produccionQuotation.findUniqueOrThrow({
        where: { id: sourceId },
        include: {
          lines: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] },
        },
      });
      const h = input.header;
      const created = await tx.produccionQuotation.create({
        data: {
          applicationId: input.applicationId,
          clientId: h.clientId,
          code: input.code,
          status: 'DRAFT',
          version: input.version,
          parentQuotationId: sourceId,
          validUntil: toDate(h.validUntil),
          notes: h.notes,
          currency: h.currency,
          exchangeRate: decOrNull(h.exchangeRate),
          discountAmount: dec(h.discountAmount),
          igvEnabled: h.igvEnabled,
          igvPercent: dec(h.igvPercent),
          depositPercent: dec(h.depositPercent),
          leadTimeDays: h.leadTimeDays,
          deliveryTerms: h.deliveryTerms,
        },
        select: { id: true },
      });
      const clones = new Map<string, string>();
      for (const c of input.customClones) {
        clones.set(
          c.sourceFurnitureId,
          await cloneCustomFurnitureTx(
            tx,
            c.sourceFurnitureId,
            c.code,
            created.id,
          ),
        );
      }
      if (src.lines.length) {
        await tx.produccionQuotationLine.createMany({
          data: src.lines.map((l, i) => ({
            quotationId: created.id,
            furnitureId: clones.get(l.furnitureId) ?? l.furnitureId,
            kind: l.kind,
            description: l.description,
            dimensionsText: l.dimensionsText,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            discountPercent: l.discountPercent,
            utilityPercent: l.utilityPercent,
            notes: l.notes,
            sortOrder: i,
          })),
        });
      }
      return created.id;
    });
  }

  async delete(id: string) {
    await this.prisma.$transaction(async (tx) => {
      const custom = await tx.produccionFurniture.findMany({
        where: { originQuotationId: id, isCustom: true },
        select: { id: true },
      });
      await tx.produccionQuotation.delete({ where: { id } });
      for (const f of custom) await deleteCustomFurnitureIfUnused(tx, f.id);
    });
  }
}
