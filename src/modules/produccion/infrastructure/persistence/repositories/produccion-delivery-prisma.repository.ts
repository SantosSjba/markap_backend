import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import type { ProduccionCurrencyCode } from '../../../domain/repositories/produccion-config.repository';
import type {
  ProduccionDeliveryLineWrite,
  ProduccionDeliveryListQuery,
  ProduccionDeliveryRecord,
  ProduccionDeliveryRepository,
  ProduccionDeliveryStatus,
  ProduccionDeliveryType,
  ProduccionDeliveryWrite,
  ProduccionMarkDeliveredInput,
  ProduccionOrderStatus,
} from '../../../domain/repositories/produccion-sales.repository';
import {
  remainingByOrderLine,
  validateDeliveryQuantities,
} from '../../../domain/sales/delivery-quantities';
import {
  DELIVERY_NOT_SCHEDULED_MESSAGE,
  isFullyDelivered,
  ORDER_CLOSED_FOR_DELIVERY_MESSAGE,
  ORDER_DELIVERABLE_STATUSES,
} from '../../../domain/sales/order-rules';
import {
  dec,
  decOrNull,
  num,
  numOrNull,
  toDate,
  toEndOfDay,
} from './produccion-prisma.utils';

type Tx = Prisma.TransactionClient;

const DELIVERY_INCLUDE = {
  order: {
    select: {
      code: true,
      status: true,
      currency: true,
      client: { select: { id: true, fullName: true } },
    },
  },
  lines: {
    include: {
      orderLine: {
        select: {
          furnitureId: true,
          description: true,
          fromStock: true,
          sortOrder: true,
          furniture: { select: { code: true, name: true } },
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.ProduccionDeliveryInclude;

type DeliveryRow = Prisma.ProduccionDeliveryGetPayload<{
  include: typeof DELIVERY_INCLUDE;
}>;

function mapRecord(r: DeliveryRow): ProduccionDeliveryRecord {
  return {
    id: r.id,
    applicationId: r.applicationId,
    code: r.code,
    legacyCode: r.legacyCode,
    status: r.status as ProduccionDeliveryStatus,
    orderId: r.orderId,
    orderCode: r.order.code,
    orderStatus: r.order.status as ProduccionOrderStatus,
    clientId: r.order.client.id,
    clientName: r.order.client.fullName,
    deliveryType: (r.deliveryType || 'DELIVERY') as ProduccionDeliveryType,
    scheduledAt: r.scheduledAt?.toISOString() ?? null,
    deliveredAt: r.deliveredAt?.toISOString() ?? null,
    address: r.address,
    contactPhone: r.contactPhone,
    recipientName: r.recipientName,
    deliveryCost: numOrNull(r.deliveryCost),
    currency: r.order.currency as ProduccionCurrencyCode,
    signedGuideArchivoId: r.signedGuideArchivoId,
    balanceOverrideReason: r.balanceOverrideReason,
    notes: r.notes,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    lines: [...r.lines]
      .sort((a, b) => a.orderLine.sortOrder - b.orderLine.sortOrder)
      .map((l) => ({
        id: l.id,
        orderLineId: l.orderLineId,
        furnitureId: l.orderLine.furnitureId,
        furnitureCode: l.orderLine.furniture.code,
        furnitureName: l.orderLine.furniture.name,
        description: l.orderLine.description || l.orderLine.furniture.name,
        fromStock: l.orderLine.fromStock,
        quantity: num(l.quantity),
      })),
  };
}

/**
 * Bloquea el pedido (debe seguir en un estado entregable) y revalida las cantidades
 * dentro de la transacción, sin contar la entrega `excludeDeliveryId`.
 */
async function lockAndValidateTx(
  tx: Tx,
  orderId: string,
  lines: ProduccionDeliveryLineWrite[],
  excludeDeliveryId?: string,
) {
  const res = await tx.produccionOrder.updateMany({
    where: { id: orderId, status: { in: [...ORDER_DELIVERABLE_STATUSES] } },
    data: { updatedAt: new Date() },
  });
  if (res.count === 0)
    throw new ConflictException(
      'Solo se programan entregas de pedidos confirmados, en producción o listos',
    );
  const [orderLines, delivered] = await Promise.all([
    tx.produccionOrderLine.findMany({
      where: { orderId },
      select: { id: true, quantity: true },
    }),
    tx.produccionDeliveryLine.findMany({
      where: {
        orderLine: { orderId },
        delivery: {
          status: { not: 'CANCELLED' },
          ...(excludeDeliveryId ? { id: { not: excludeDeliveryId } } : {}),
        },
      },
      select: {
        orderLineId: true,
        quantity: true,
        delivery: { select: { status: true } },
      },
    }),
  ]);
  const remaining = remainingByOrderLine(
    orderLines.map((l) => ({ id: l.id, quantity: num(l.quantity) })),
    delivered.map((d) => ({
      orderLineId: d.orderLineId,
      quantity: num(d.quantity),
      status: d.delivery.status as ProduccionDeliveryStatus,
    })),
  );
  const errors = validateDeliveryQuantities(remaining, lines);
  if (errors.length) throw new BadRequestException(errors.join('; '));
}

/** Bloquea el pedido y exige que no esté DELIVERED ni CANCELLED. */
async function lockOpenOrderTx(tx: Tx, orderId: string) {
  const res = await tx.produccionOrder.updateMany({
    where: { id: orderId, status: { notIn: ['CANCELLED', 'DELIVERED'] } },
    data: { updatedAt: new Date() },
  });
  if (res.count === 0)
    throw new ConflictException(ORDER_CLOSED_FOR_DELIVERY_MESSAGE);
}

function writeData(w: Partial<ProduccionDeliveryWrite>) {
  const d: Prisma.ProduccionDeliveryUncheckedUpdateManyInput = {};
  if (w.deliveryType !== undefined) d.deliveryType = w.deliveryType;
  if (w.scheduledAt !== undefined) d.scheduledAt = toDate(w.scheduledAt);
  if (w.address !== undefined) d.address = w.address;
  if (w.contactPhone !== undefined) d.contactPhone = w.contactPhone;
  if (w.recipientName !== undefined) d.recipientName = w.recipientName;
  if (w.deliveryCost !== undefined) d.deliveryCost = decOrNull(w.deliveryCost);
  if (w.notes !== undefined) d.notes = w.notes;
  return d;
}

@Injectable()
export class ProduccionDeliveryPrismaRepository implements ProduccionDeliveryRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: ProduccionDeliveryListQuery) {
    const app = await this.prisma.application.findUnique({
      where: { slug: query.applicationSlug.trim() },
    });
    if (!app) return { data: [], total: 0 };
    const and: Prisma.ProduccionDeliveryWhereInput[] = [
      { applicationId: app.id },
    ];
    if (query.status) and.push({ status: query.status });
    if (query.orderId) and.push({ orderId: query.orderId });
    if (query.from) and.push({ scheduledAt: { gte: toDate(query.from)! } });
    if (query.to) and.push({ scheduledAt: { lte: toEndOfDay(query.to) } });
    if (query.overdueBefore)
      and.push({
        status: 'SCHEDULED',
        scheduledAt: { lt: toDate(query.overdueBefore)! },
      });
    if (query.search?.trim()) {
      const q = query.search.trim();
      and.push({
        OR: [
          { code: { contains: q, mode: 'insensitive' } },
          { legacyCode: { contains: q, mode: 'insensitive' } },
          { recipientName: { contains: q, mode: 'insensitive' } },
          { order: { code: { contains: q, mode: 'insensitive' } } },
          {
            order: {
              client: { fullName: { contains: q, mode: 'insensitive' } },
            },
          },
        ],
      });
    }
    const where: Prisma.ProduccionDeliveryWhereInput = { AND: and };
    const [rows, total] = await Promise.all([
      this.prisma.produccionDelivery.findMany({
        where,
        include: DELIVERY_INCLUDE,
        orderBy: [
          { scheduledAt: { sort: 'asc', nulls: 'last' } },
          { updatedAt: 'desc' },
        ],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.produccionDelivery.count({ where }),
    ]);
    return { data: rows.map(mapRecord), total };
  }

  async findRecord(id: string, applicationSlug?: string) {
    const row = await this.prisma.produccionDelivery.findUnique({
      where: { id },
      include: { ...DELIVERY_INCLUDE, application: { select: { slug: true } } },
    });
    if (!row) return null;
    if (
      applicationSlug?.trim() &&
      row.application.slug !== applicationSlug.trim()
    )
      return null;
    return mapRecord(row);
  }

  async deliveryCodeExists(applicationId: string, code: string) {
    const n = await this.prisma.produccionDelivery.count({
      where: { applicationId, code },
    });
    return n > 0;
  }

  async finishedStock(furnitureIds: string[]) {
    if (!furnitureIds.length) return new Map<string, number>();
    const rows = await this.prisma.produccionFurniture.findMany({
      where: { id: { in: furnitureIds } },
      select: { id: true, finishedStockQty: true },
    });
    return new Map(rows.map((r) => [r.id, num(r.finishedStockQty)]));
  }

  async create(
    applicationId: string,
    data: ProduccionDeliveryWrite & {
      orderId: string;
      code: string;
      lines: ProduccionDeliveryLineWrite[];
    },
  ) {
    return this.prisma.$transaction(async (tx) => {
      await lockAndValidateTx(tx, data.orderId, data.lines);
      const row = await tx.produccionDelivery.create({
        data: {
          applicationId,
          orderId: data.orderId,
          code: data.code,
          status: 'SCHEDULED',
          deliveryType: data.deliveryType,
          scheduledAt: toDate(data.scheduledAt),
          address: data.address,
          contactPhone: data.contactPhone,
          recipientName: data.recipientName,
          deliveryCost: decOrNull(data.deliveryCost),
          notes: data.notes,
          lines: {
            create: data.lines.map((l) => ({
              orderLineId: l.orderLineId,
              quantity: dec(l.quantity),
            })),
          },
        },
        select: { id: true },
      });
      return row.id;
    });
  }

  async update(
    id: string,
    patch: Partial<ProduccionDeliveryWrite>,
    lines?: ProduccionDeliveryLineWrite[],
  ) {
    await this.prisma.$transaction(async (tx) => {
      const d = await tx.produccionDelivery.findUniqueOrThrow({
        where: { id },
        select: { orderId: true },
      });
      // El pedido no puede estar cerrado, aunque no cambien las líneas (bloquea la fila).
      await lockOpenOrderTx(tx, d.orderId);
      const res = await tx.produccionDelivery.updateMany({
        where: { id, status: 'SCHEDULED' },
        data: { ...writeData(patch), updatedAt: new Date() },
      });
      if (res.count === 0)
        throw new ConflictException(DELIVERY_NOT_SCHEDULED_MESSAGE);
      if (!lines) return;
      await lockAndValidateTx(tx, d.orderId, lines, id);
      await tx.produccionDeliveryLine.deleteMany({ where: { deliveryId: id } });
      await tx.produccionDeliveryLine.createMany({
        data: lines.map((l) => ({
          deliveryId: id,
          orderLineId: l.orderLineId,
          quantity: dec(l.quantity),
        })),
      });
    });
  }

  async markDelivered(id: string, input: ProduccionMarkDeliveredInput) {
    await this.prisma.$transaction(async (tx) => {
      const d = await tx.produccionDelivery.findUniqueOrThrow({
        where: { id },
        select: { orderId: true },
      });
      // Primero se bloquea el pedido: dos entregas simultáneas se serializan aquí
      // y la segunda ve la primera al recalcular si todo quedó entregado.
      await lockOpenOrderTx(tx, d.orderId);
      const res = await tx.produccionDelivery.updateMany({
        where: { id, status: 'SCHEDULED' },
        data: {
          status: 'DELIVERED',
          deliveredAt: input.deliveredAt,
          signedGuideArchivoId: input.signedGuideArchivoId,
          balanceOverrideReason: input.balanceOverrideReason,
        },
      });
      if (res.count === 0)
        throw new ConflictException(DELIVERY_NOT_SCHEDULED_MESSAGE);
      // Salida de producto terminado: no se permite stock negativo.
      for (const s of input.stockDecrements) {
        const upd = await tx.produccionFurniture.updateMany({
          where: {
            id: s.furnitureId,
            finishedStockQty: { gte: dec(s.quantity) },
          },
          data: { finishedStockQty: { decrement: dec(s.quantity) } },
        });
        if (upd.count === 0)
          throw new ConflictException(
            `Stock terminado insuficiente de ${s.furnitureName}`,
          );
      }
      // Se recalcula dentro de la transacción (otra entrega pudo cerrarse a la vez).
      const [orderLines, delivered] = await Promise.all([
        tx.produccionOrderLine.findMany({
          where: { orderId: d.orderId },
          select: { id: true, quantity: true },
        }),
        tx.produccionDeliveryLine.findMany({
          where: {
            orderLine: { orderId: d.orderId },
            delivery: { status: 'DELIVERED' },
          },
          select: { orderLineId: true, quantity: true },
        }),
      ]);
      const complete =
        input.completeOrder ||
        isFullyDelivered(
          orderLines.map((l) => ({ id: l.id, quantity: num(l.quantity) })),
          delivered.map((x) => ({
            orderLineId: x.orderLineId,
            quantity: num(x.quantity),
            status: 'DELIVERED',
          })),
        );
      if (complete)
        await tx.produccionOrder.updateMany({
          where: {
            id: d.orderId,
            status: { notIn: ['DELIVERED', 'CANCELLED'] },
          },
          data: { status: 'DELIVERED' },
        });
    });
  }

  async cancel(id: string) {
    const res = await this.prisma.produccionDelivery.updateMany({
      where: { id, status: 'SCHEDULED' },
      data: { status: 'CANCELLED' },
    });
    if (res.count === 0)
      throw new ConflictException(DELIVERY_NOT_SCHEDULED_MESSAGE);
  }

  async setSignedGuide(id: string, archivoId: string | null) {
    await this.prisma.produccionDelivery.update({
      where: { id },
      data: { signedGuideArchivoId: archivoId },
    });
  }

  async delete(id: string) {
    const res = await this.prisma.produccionDelivery.deleteMany({
      where: { id, status: 'SCHEDULED' },
    });
    if (res.count === 0)
      throw new ConflictException(DELIVERY_NOT_SCHEDULED_MESSAGE);
  }
}
