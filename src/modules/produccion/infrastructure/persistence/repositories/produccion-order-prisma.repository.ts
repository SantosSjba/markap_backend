import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import { computeCommittedByMaterial } from '../../../domain/inventory/committed-stock';
import type { ProduccionCurrencyCode } from '../../../domain/repositories/produccion-config.repository';
import type {
  ProduccionCustomFurnitureWrite,
  ProduccionDeliveryStatus,
  ProduccionOrderHeaderWrite,
  ProduccionOrderLineCostWrite,
  ProduccionOrderLinePatch,
  ProduccionOrderLineSnapshot,
  ProduccionOrderLineWrite,
  ProduccionOrderListQuery,
  ProduccionOrderPaymentPatch,
  ProduccionOrderPaymentWrite,
  ProduccionOrderRecord,
  ProduccionOrderRepository,
  ProduccionOrderStatus,
  ProduccionPaymentKind,
  ProduccionPaymentStatus,
} from '../../../domain/repositories/produccion-sales.repository';
import {
  ORDER_CANCELLED_PAYMENT_MESSAGE,
  ORDER_CHANGED_MESSAGE,
  ORDER_CLOSED_MESSAGE,
  ORDER_CURRENCY_LOCKED_MESSAGE,
  ORDER_FINAL_STATUSES,
  ORDER_NOT_PENDING_MESSAGE,
  PAYMENT_VOID_MESSAGE,
  netPaid,
  refundExceedsMessage,
} from '../../../domain/sales/order-rules';
import { round2, round4 } from '../../../domain/utils/round';
import { deleteCustomFurnitureIfUnused } from './produccion-quotation-prisma.repository';
import {
  dec,
  decOrNull,
  num,
  numOrNull,
  toDate,
} from './produccion-prisma.utils';

type Tx = Prisma.TransactionClient;

export const ORDER_RECORD_INCLUDE = {
  client: { select: { fullName: true } },
  quotation: { select: { code: true } },
  workOrder: { select: { code: true, status: true, progressPercent: true } },
  lines: {
    include: {
      furniture: { select: { code: true, name: true, isCustom: true } },
    },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  },
  payments: { orderBy: [{ paidAt: 'asc' }, { createdAt: 'asc' }] },
  deliveries: {
    select: {
      id: true,
      status: true,
      lines: { select: { orderLineId: true, quantity: true } },
    },
  },
} satisfies Prisma.ProduccionOrderInclude;

type OrderRow = Prisma.ProduccionOrderGetPayload<{
  include: typeof ORDER_RECORD_INCLUDE;
}>;

export function mapOrderRecord(r: OrderRow): ProduccionOrderRecord {
  return {
    id: r.id,
    applicationId: r.applicationId,
    code: r.code,
    legacyCode: r.legacyCode,
    status: r.status as ProduccionOrderStatus,
    clientId: r.clientId,
    clientName: r.client.fullName,
    quotationId: r.quotationId,
    quotationCode: r.quotation?.code ?? null,
    workOrderId: r.workOrderId,
    workOrderCode: r.workOrder?.code ?? null,
    workOrderStatus: r.workOrder?.status ?? null,
    workOrderProgressPercent: r.workOrder
      ? num(r.workOrder.progressPercent)
      : null,
    currency: r.currency as ProduccionCurrencyCode,
    exchangeRate: numOrNull(r.exchangeRate),
    discountAmount: num(r.discountAmount),
    igvEnabled: r.igvEnabled,
    igvPercent: num(r.igvPercent),
    depositPercent: num(r.depositPercent),
    promisedDeliveryAt: r.promisedDeliveryAt?.toISOString() ?? null,
    orderedAt: r.orderedAt.toISOString(),
    notes: r.notes,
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
      fromStock: l.fromStock,
      actualUnitCost: numOrNull(l.actualUnitCost),
    })),
    payments: r.payments.map((p) => ({
      id: p.id,
      orderId: p.orderId,
      kind: p.kind as ProduccionPaymentKind,
      amount: num(p.amount),
      currency: p.currency as ProduccionCurrencyCode,
      paidAt: p.paidAt.toISOString(),
      methodCode: p.methodCode,
      reference: p.reference,
      archivoId: p.archivoId,
      notes: p.notes,
      status: p.status as ProduccionPaymentStatus,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    })),
    deliveryLines: r.deliveries.flatMap((d) =>
      d.lines.map((l) => ({
        deliveryId: d.id,
        orderLineId: l.orderLineId,
        quantity: num(l.quantity),
        status: d.status as ProduccionDeliveryStatus,
      })),
    ),
  };
}

/** Bloquea el pedido dentro de la transacción y exige PENDING en la misma escritura. */
async function lockPendingTx(tx: Tx, id: string) {
  const res = await tx.produccionOrder.updateMany({
    where: { id, status: 'PENDING' },
    data: { updatedAt: new Date() },
  });
  if (res.count === 0) throw new ConflictException(ORDER_NOT_PENDING_MESSAGE);
}

function headerData(h: Partial<ProduccionOrderHeaderWrite>) {
  const d: Prisma.ProduccionOrderUncheckedUpdateManyInput = {};
  if (h.clientId !== undefined) d.clientId = h.clientId;
  if (h.currency !== undefined) d.currency = h.currency;
  if (h.exchangeRate !== undefined) d.exchangeRate = decOrNull(h.exchangeRate);
  if (h.discountAmount !== undefined) d.discountAmount = dec(h.discountAmount);
  if (h.igvEnabled !== undefined) d.igvEnabled = h.igvEnabled;
  if (h.igvPercent !== undefined) d.igvPercent = dec(h.igvPercent);
  if (h.depositPercent !== undefined) d.depositPercent = dec(h.depositPercent);
  if (h.promisedDeliveryAt !== undefined)
    d.promisedDeliveryAt = toDate(h.promisedDeliveryAt);
  if (h.orderedAt !== undefined) d.orderedAt = toDate(h.orderedAt)!;
  if (h.notes !== undefined) d.notes = h.notes;
  return d;
}

function lineData(l: ProduccionOrderLinePatch) {
  const d: Prisma.ProduccionOrderLineUncheckedUpdateManyInput = {};
  if (l.resetCosts) {
    d.estMaterialsUnitCost = null;
    d.estLaborUnitCost = null;
    d.estExtrasUnitCost = null;
    d.estimatedUnitCost = null;
    d.estimateBackfilled = false;
    d.actualUnitCost = null;
  }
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
  if (l.fromStock !== undefined) d.fromStock = l.fromStock;
  return d;
}

@Injectable()
export class ProduccionOrderPrismaRepository implements ProduccionOrderRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: ProduccionOrderListQuery) {
    const app = await this.prisma.application.findUnique({
      where: { slug: query.applicationSlug.trim() },
    });
    if (!app) return { data: [], total: 0 };
    const and: Prisma.ProduccionOrderWhereInput[] = [{ applicationId: app.id }];
    if (query.status) and.push({ status: query.status });
    if (query.clientId) and.push({ clientId: query.clientId });
    if (query.currency) and.push({ currency: query.currency });
    if (query.furnitureId)
      and.push({ lines: { some: { furnitureId: query.furnitureId } } });
    if (query.overdueBefore)
      and.push({
        promisedDeliveryAt: { lt: toDate(query.overdueBefore)! },
        status: { notIn: [...ORDER_FINAL_STATUSES] },
      });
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
    const where: Prisma.ProduccionOrderWhereInput = { AND: and };
    const [rows, total] = await Promise.all([
      this.prisma.produccionOrder.findMany({
        where,
        include: ORDER_RECORD_INCLUDE,
        orderBy: { orderedAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.produccionOrder.count({ where }),
    ]);
    return { data: rows.map(mapOrderRecord), total };
  }

  async findRecord(id: string, applicationSlug?: string) {
    const row = await this.prisma.produccionOrder.findUnique({
      where: { id },
      include: {
        ...ORDER_RECORD_INCLUDE,
        application: { select: { slug: true } },
      },
    });
    if (!row) return null;
    if (
      applicationSlug?.trim() &&
      row.application.slug !== applicationSlug.trim()
    )
      return null;
    return mapOrderRecord(row);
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
        finishedStockQty: true,
        finishedStockAvgCost: true,
      },
    });
    if (!f) return null;
    return {
      ...f,
      finishedStockQty: num(f.finishedStockQty),
      finishedStockAvgCost: num(f.finishedStockAvgCost),
    };
  }

  async orderCodeExists(applicationId: string, code: string) {
    const n = await this.prisma.produccionOrder.count({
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

  async create(
    applicationId: string,
    data: ProduccionOrderHeaderWrite & { code: string },
  ) {
    const row = await this.prisma.produccionOrder.create({
      data: {
        applicationId,
        clientId: data.clientId,
        code: data.code,
        status: 'PENDING',
        orderedAt: toDate(data.orderedAt) ?? new Date(),
        notes: data.notes,
        currency: data.currency,
        exchangeRate: decOrNull(data.exchangeRate),
        discountAmount: dec(data.discountAmount),
        igvEnabled: data.igvEnabled,
        igvPercent: dec(data.igvPercent),
        depositPercent: dec(data.depositPercent),
        promisedDeliveryAt: toDate(data.promisedDeliveryAt),
      },
      select: { id: true },
    });
    return row.id;
  }

  async updateHeader(
    id: string,
    patch: Partial<ProduccionOrderHeaderWrite>,
    allowed: ProduccionOrderStatus[],
  ) {
    const currencyChange = patch.currency !== undefined;
    const res = await this.prisma.produccionOrder.updateMany({
      where: {
        id,
        status: { in: allowed },
        // La moneda queda fija en cuanto hay un cobro vigente (guarda al escribir).
        ...(currencyChange ? { payments: { none: { status: 'PAID' } } } : {}),
      },
      data: { ...headerData(patch), updatedAt: new Date() },
    });
    if (res.count === 0 && currencyChange) {
      const paid = await this.prisma.produccionOrderPayment.count({
        where: { orderId: id, status: 'PAID' },
      });
      if (paid > 0) throw new ConflictException(ORDER_CURRENCY_LOCKED_MESSAGE);
    }
    if (res.count === 0)
      throw new ConflictException(
        allowed.length === 1 && allowed[0] === 'PENDING'
          ? ORDER_NOT_PENDING_MESSAGE
          : ORDER_CLOSED_MESSAGE,
      );
  }

  async addLine(
    orderId: string,
    line: ProduccionOrderLineWrite,
    custom?: ProduccionCustomFurnitureWrite,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await lockPendingTx(tx, orderId);
      let furnitureId = line.furnitureId;
      if (custom) {
        const o = await tx.produccionOrder.findUniqueOrThrow({
          where: { id: orderId },
          select: { applicationId: true },
        });
        const f = await tx.produccionFurniture.create({
          data: {
            applicationId: o.applicationId,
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
            originQuotationId: null,
            customClientName: custom.customClientName,
          },
          select: { id: true },
        });
        furnitureId = f.id;
      }
      if (!furnitureId) throw new BadRequestException('Línea sin mueble');
      const row = await tx.produccionOrderLine.create({
        data: {
          orderId,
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
          fromStock: line.fromStock,
        },
        select: { id: true },
      });
      return row.id;
    });
  }

  async updateLine(
    orderId: string,
    lineId: string,
    patch: ProduccionOrderLinePatch,
  ) {
    await this.prisma.$transaction(async (tx) => {
      await lockPendingTx(tx, orderId);
      await tx.produccionOrderLine.updateMany({
        where: { id: lineId, orderId },
        data: lineData(patch),
      });
    });
  }

  async deleteLine(orderId: string, lineId: string) {
    await this.prisma.$transaction(async (tx) => {
      await lockPendingTx(tx, orderId);
      const line = await tx.produccionOrderLine.findFirst({
        where: { id: lineId, orderId },
        select: {
          furnitureId: true,
          furniture: { select: { isCustom: true, originQuotationId: true } },
        },
      });
      if (!line) return;
      await tx.produccionOrderLine.delete({ where: { id: lineId } });
      // Ficha a medida creada desde el pedido directo (sin cotización de origen).
      if (line.furniture.isCustom && !line.furniture.originQuotationId)
        await deleteCustomFurnitureIfUnused(tx, line.furnitureId);
    });
  }

  async confirm(
    id: string,
    input: {
      lines: ProduccionOrderLineCostWrite[];
      snapshot: ProduccionOrderLineSnapshot[];
    },
  ) {
    await this.prisma.$transaction(async (tx) => {
      // La escritura bloquea el pedido: ninguna edición de líneas puede colarse después.
      const res = await tx.produccionOrder.updateMany({
        where: { id, status: 'PENDING' },
        data: { status: 'CONFIRMED' },
      });
      if (res.count === 0)
        throw new ConflictException(
          'Solo se puede confirmar un pedido pendiente',
        );
      // Relee las líneas y exige que sean las mismas con las que se calcularon los costos.
      const current = await tx.produccionOrderLine.findMany({
        where: { orderId: id },
        select: {
          id: true,
          furnitureId: true,
          quantity: true,
          fromStock: true,
          estimatedUnitCost: true,
          furniture: { select: { name: true, finishedStockQty: true } },
        },
      });
      const expected = new Map(input.snapshot.map((x) => [x.lineId, x]));
      const changed =
        current.length !== expected.size ||
        current.some((l) => {
          const e = expected.get(l.id);
          return (
            !e ||
            e.furnitureId !== l.furnitureId ||
            round4(num(l.quantity)) !== round4(e.quantity) ||
            e.fromStock !== l.fromStock ||
            (e.estimatedUnitCost == null) !== (l.estimatedUnitCost == null)
          );
        });
      if (changed) throw new ConflictException(ORDER_CHANGED_MESSAGE);
      // Stock terminado releído dentro de la transacción.
      const need = new Map<
        string,
        { name: string; qty: number; stock: number }
      >();
      for (const l of current.filter((x) => x.fromStock)) {
        const cur = need.get(l.furnitureId) ?? {
          name: l.furniture.name,
          qty: 0,
          stock: num(l.furniture.finishedStockQty),
        };
        cur.qty = round4(cur.qty + num(l.quantity));
        need.set(l.furnitureId, cur);
      }
      for (const n of need.values())
        if (n.stock < n.qty)
          throw new ConflictException(
            `Stock terminado insuficiente de ${n.name}`,
          );
      for (const c of input.lines) {
        const data: Prisma.ProduccionOrderLineUncheckedUpdateManyInput = {};
        if (c.estimate) {
          data.estMaterialsUnitCost = dec(c.estimate.materials);
          data.estLaborUnitCost = dec(c.estimate.labor);
          data.estExtrasUnitCost = dec(c.estimate.extras);
          data.estimatedUnitCost = dec(c.estimate.total);
          data.estimateBackfilled = false;
        }
        if (c.actualUnitCost !== undefined)
          data.actualUnitCost = dec(c.actualUnitCost);
        await tx.produccionOrderLine.updateMany({
          where: { id: c.lineId, orderId: id },
          data,
        });
      }
    });
  }

  async cancel(id: string, input: { notes: string | null }) {
    return this.prisma.$transaction(async (tx) => {
      const res = await tx.produccionOrder.updateMany({
        where: { id, status: { notIn: [...ORDER_FINAL_STATUSES] } },
        data: { status: 'CANCELLED', notes: input.notes },
      });
      if (res.count === 0)
        throw new ConflictException('El pedido ya está entregado o cancelado');
      const deliveries = await tx.produccionDelivery.updateMany({
        where: { orderId: id, status: 'SCHEDULED' },
        data: { status: 'CANCELLED' },
      });
      return { cancelledDeliveries: deliveries.count };
    });
  }

  async markReady(id: string) {
    const res = await this.prisma.produccionOrder.updateMany({
      where: { id, status: 'IN_PRODUCTION' },
      data: { status: 'READY' },
    });
    if (res.count === 0)
      throw new ConflictException(
        'Solo pedidos en producción pueden marcarse listos',
      );
  }

  async delete(id: string) {
    await this.prisma.$transaction(async (tx) => {
      const lines = await tx.produccionOrderLine.findMany({
        where: { orderId: id },
        select: {
          furnitureId: true,
          furniture: { select: { isCustom: true, originQuotationId: true } },
        },
      });
      const res = await tx.produccionOrder.deleteMany({
        where: { id, status: 'PENDING', payments: { none: {} } },
      });
      if (res.count === 0)
        throw new ConflictException(
          'Solo se pueden eliminar pedidos pendientes y sin pagos',
        );
      const custom = new Set(
        lines
          .filter((l) => l.furniture.isCustom && !l.furniture.originQuotationId)
          .map((l) => l.furnitureId),
      );
      for (const fid of custom) await deleteCustomFurnitureIfUnused(tx, fid);
    });
  }

  async addPayment(orderId: string, p: ProduccionOrderPaymentWrite) {
    return this.prisma.$transaction(async (tx) => {
      // Guarda al escribir: un pedido cancelado solo admite devoluciones.
      const res = await tx.produccionOrder.updateMany({
        where:
          p.kind === 'REFUND'
            ? { id: orderId }
            : { id: orderId, status: { not: 'CANCELLED' } },
        data: { updatedAt: new Date() },
      });
      if (res.count === 0)
        throw new ConflictException(ORDER_CANCELLED_PAYMENT_MESSAGE);
      const order = await tx.produccionOrder.findUniqueOrThrow({
        where: { id: orderId },
        select: { applicationId: true, currency: true },
      });
      if (p.kind === 'REFUND') {
        // Pedido bloqueado arriba: el cobro neto no cambia hasta el commit.
        const rows = await tx.produccionOrderPayment.findMany({
          where: { orderId, status: 'PAID' },
          select: { kind: true, amount: true, status: true },
        });
        const paid = netPaid(
          rows.map((r) => ({ ...r, amount: num(r.amount) })),
        );
        if (round2(p.amount) > round2(paid))
          throw new BadRequestException(
            refundExceedsMessage(order.currency, paid),
          );
      }
      const row = await tx.produccionOrderPayment.create({
        data: {
          applicationId: order.applicationId,
          orderId,
          kind: p.kind,
          amount: dec(p.amount),
          currency: p.currency,
          paidAt: toDate(p.paidAt) ?? new Date(),
          methodCode: p.methodCode,
          reference: p.reference,
          archivoId: p.archivoId,
          notes: p.notes,
          status: 'PAID',
        },
        select: { id: true },
      });
      return row.id;
    });
  }

  async updatePayment(
    orderId: string,
    paymentId: string,
    patch: ProduccionOrderPaymentPatch,
  ) {
    const data: Prisma.ProduccionOrderPaymentUncheckedUpdateManyInput = {};
    if (patch.paidAt !== undefined) data.paidAt = toDate(patch.paidAt)!;
    if (patch.methodCode !== undefined) data.methodCode = patch.methodCode;
    if (patch.reference !== undefined) data.reference = patch.reference;
    if (patch.archivoId !== undefined) data.archivoId = patch.archivoId;
    if (patch.notes !== undefined) data.notes = patch.notes;
    const res = await this.prisma.produccionOrderPayment.updateMany({
      where: { id: paymentId, orderId, status: 'PAID' },
      data,
    });
    if (res.count === 0)
      throw new ConflictException('Un pago anulado no se puede editar');
  }

  async voidPayment(
    orderId: string,
    paymentId: string,
    input: { notes: string | null },
  ) {
    const res = await this.prisma.produccionOrderPayment.updateMany({
      where: { id: paymentId, orderId, status: 'PAID' },
      data: { status: 'VOID', notes: input.notes },
    });
    if (res.count === 0) throw new ConflictException(PAYMENT_VOID_MESSAGE);
  }

  async findWorkOrderMaterialPlan(workOrderId: string) {
    const [lines, consumptions] = await Promise.all([
      this.prisma.produccionWorkOrderMaterialLine.findMany({
        where: { workOrderId },
        select: {
          materialId: true,
          description: true,
          unit: true,
          plannedQty: true,
        },
        orderBy: { sortOrder: 'asc' },
      }),
      this.prisma.produccionWorkOrderMaterialConsumption.findMany({
        where: { workOrderId },
        select: { materialId: true, quantity: true },
      }),
    ]);
    return {
      lines: lines.map((l) => ({ ...l, plannedQty: num(l.plannedQty) })),
      consumptions: consumptions.map((c) => ({
        materialId: c.materialId,
        quantity: num(c.quantity),
      })),
    };
  }

  async findMaterials(applicationId: string, materialIds: string[]) {
    if (!materialIds.length) return [];
    const rows = await this.prisma.produccionMaterial.findMany({
      where: { applicationId, id: { in: materialIds } },
      select: {
        id: true,
        code: true,
        name: true,
        unit: true,
        currentStock: true,
        avgUnitCost: true,
        lastPurchaseCost: true,
        defaultSupplier: { select: { id: true, companyName: true } },
      },
    });
    return rows.map((m) => ({
      id: m.id,
      code: m.code,
      name: m.name,
      unit: m.unit,
      currentStock: num(m.currentStock),
      avgUnitCost: num(m.avgUnitCost),
      lastPurchaseCost: numOrNull(m.lastPurchaseCost),
      defaultSupplier: m.defaultSupplier
        ? { id: m.defaultSupplier.id, name: m.defaultSupplier.companyName }
        : null,
    }));
  }

  async committedByMaterial(
    materialIds: string[],
    excludeWorkOrderId: string | null,
  ) {
    if (!materialIds.length) return new Map<string, number>();
    const lines = await this.prisma.produccionWorkOrderMaterialLine.findMany({
      where: {
        materialId: { in: materialIds },
        workOrder: { status: { in: ['PENDING', 'IN_PROGRESS'] } },
        ...(excludeWorkOrderId
          ? { workOrderId: { not: excludeWorkOrderId } }
          : {}),
      },
      select: { workOrderId: true, materialId: true, plannedQty: true },
    });
    if (!lines.length) return new Map<string, number>();
    const consumptions =
      await this.prisma.produccionWorkOrderMaterialConsumption.findMany({
        where: {
          materialId: { in: materialIds },
          workOrderId: { in: [...new Set(lines.map((l) => l.workOrderId))] },
        },
        select: { workOrderId: true, materialId: true, quantity: true },
      });
    return computeCommittedByMaterial(
      lines.flatMap((l) =>
        l.materialId
          ? [
              {
                workOrderId: l.workOrderId,
                materialId: l.materialId,
                plannedQty: num(l.plannedQty),
              },
            ]
          : [],
      ),
      consumptions.map((c) => ({
        workOrderId: c.workOrderId,
        materialId: c.materialId,
        quantity: num(c.quantity),
      })),
    );
  }
}
