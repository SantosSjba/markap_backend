import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FileStoragePort } from '../../../../../shared/application/ports/file-storage.port';
import { assertProduccionArchivo } from '../produccion-documents/produccion-archivo';
import { PRODUCCION_NUMBERING_SERIES_KEYS } from '../../../domain/constants/produccion-config.defaults';
import {
  PRODUCCION_DELIVERY_REPOSITORY,
  type ListProduccionDeliveriesFilters,
  type ListProduccionDeliveriesResult,
  type ProduccionDeliveryDetail,
  type ProduccionDeliveryLineWrite,
  type ProduccionDeliveryListItem,
  type ProduccionDeliveryRecord,
  type ProduccionDeliveryRepository,
  type ProduccionDeliveryType,
  type ProduccionDeliveryWrite,
  type ProduccionFinishedStockDecrement,
  type ProduccionOrderRecord,
} from '../../../domain/repositories/produccion-sales.repository';
import {
  remainingByOrderLine,
  validateDeliveryQuantities,
} from '../../../domain/sales/delivery-quantities';
import {
  BALANCE_EPSILON,
  DELIVERY_NOT_SCHEDULED_MESSAGE,
  isDeliveryOverdue,
  isFullyDelivered,
  ORDER_CLOSED_FOR_DELIVERY_MESSAGE,
  ORDER_DELIVERABLE_STATUSES,
} from '../../../domain/sales/order-rules';
import { limaTodayIso } from '../../../domain/sales/quotation-rules';
import { clientCodeParty } from '../../../domain/utils/produccion-code.util';
import { round4 } from '../../../domain/utils/round';
import { ProduccionDecisionRequiredException } from '../../exceptions/produccion-decision-required.exception';
import {
  orderBalance,
  ProduccionOrdersSupport,
} from './produccion-orders.support';
import {
  allocateProduccionCode,
  assertProduccion,
  seriesPrefix,
  SLUG,
} from './produccion-sales-codes';

export interface ProduccionDeliveryCommand {
  deliveryType?: ProduccionDeliveryType | null;
  scheduledAt?: string | null;
  address?: string | null;
  contactPhone?: string | null;
  recipientName?: string | null;
  deliveryCost?: number | null;
  notes?: string | null;
  lines?: ProduccionDeliveryLineWrite[];
}

export type CreateProduccionDeliveryCommand = ProduccionDeliveryCommand & {
  orderId: string;
  lines: ProduccionDeliveryLineWrite[];
};

export interface MarkProduccionDeliveryDeliveredCommand {
  deliveredAt?: string | null;
  signedGuideArchivoId?: string | null;
  balanceOverrideReason?: string | null;
}

const text = (v: string | null | undefined) => v?.trim() || null;
const DELIVERY_TYPES: ProduccionDeliveryType[] = [
  'DELIVERY',
  'PICKUP',
  'INSTALLATION',
];

function linesSummary(lines: ProduccionDeliveryRecord['lines']): string {
  return lines
    .map((l) => `${round4(l.quantity)}× ${l.description || l.furnitureName}`)
    .join(', ');
}

export function buildDeliveryDetail(
  r: ProduccionDeliveryRecord,
): ProduccionDeliveryDetail {
  return {
    ...r,
    isOverdue: isDeliveryOverdue(r.status, r.scheduledAt),
    linesSummary: linesSummary(r.lines),
  };
}

function buildDeliveryListItem(
  r: ProduccionDeliveryRecord,
): ProduccionDeliveryListItem {
  return {
    id: r.id,
    code: r.code,
    legacyCode: r.legacyCode,
    status: r.status,
    isOverdue: isDeliveryOverdue(r.status, r.scheduledAt),
    orderId: r.orderId,
    orderCode: r.orderCode,
    clientId: r.clientId,
    clientName: r.clientName,
    deliveryType: r.deliveryType,
    scheduledAt: r.scheduledAt,
    deliveredAt: r.deliveredAt,
    address: r.address,
    recipientName: r.recipientName,
    linesCount: r.lines.length,
    linesSummary: linesSummary(r.lines),
    updatedAt: r.updatedAt,
  };
}

/** Valida cantidades contra lo pendiente (programado + entregado cuentan; cancelado no). */
function assertQuantities(
  order: ProduccionOrderRecord,
  lines: ProduccionDeliveryLineWrite[],
  excludeDeliveryId?: string,
) {
  if (!lines.length)
    throw new BadRequestException(
      'Indica al menos un mueble y la cantidad a entregar',
    );
  const remaining = remainingByOrderLine(
    order.lines,
    order.deliveryLines.filter((d) => d.deliveryId !== excludeDeliveryId),
  );
  const errors = validateDeliveryQuantities(remaining, lines).map((e) => {
    // Mensajes con la descripción de la línea en vez del id.
    const line = order.lines.find((l) => e.startsWith(`Línea ${l.id}:`));
    return line ? e.replace(line.id, `«${line.description}»`) : e;
  });
  if (errors.length) throw new BadRequestException(errors.join('; '));
}

function validateDeliveryFields(c: ProduccionDeliveryCommand) {
  if (c.deliveryType != null && !DELIVERY_TYPES.includes(c.deliveryType))
    throw new BadRequestException(
      'El tipo de entrega debe ser DELIVERY, PICKUP o INSTALLATION',
    );
  if (c.deliveryCost != null && !(Number(c.deliveryCost) >= 0))
    throw new BadRequestException('El costo de envío no puede ser negativo');
}

async function getDeliveryOrFail(
  repo: ProduccionDeliveryRepository,
  id: string,
  applicationSlug: string = SLUG,
) {
  const row = await repo.findRecord(id, applicationSlug);
  if (!row) throw new NotFoundException('Entrega no encontrada');
  return row;
}

async function detailById(repo: ProduccionDeliveryRepository, id: string) {
  return buildDeliveryDetail(await getDeliveryOrFail(repo, id));
}

@Injectable()
export class ListProduccionDeliveriesUseCase {
  constructor(
    @Inject(PRODUCCION_DELIVERY_REPOSITORY)
    private readonly repo: ProduccionDeliveryRepository,
  ) {}

  async execute(
    filters: ListProduccionDeliveriesFilters,
  ): Promise<ListProduccionDeliveriesResult> {
    const { overdue, ...rest } = filters;
    const res = await this.repo.list({
      ...rest,
      overdueBefore: overdue ? limaTodayIso() : undefined,
    });
    return {
      data: res.data.map(buildDeliveryListItem),
      total: res.total,
      page: filters.page,
      limit: filters.limit,
    };
  }
}

@Injectable()
export class GetProduccionDeliveryByIdUseCase {
  constructor(
    @Inject(PRODUCCION_DELIVERY_REPOSITORY)
    private readonly repo: ProduccionDeliveryRepository,
  ) {}

  async execute(id: string, applicationSlug?: string) {
    return buildDeliveryDetail(
      await getDeliveryOrFail(this.repo, id, applicationSlug ?? SLUG),
    );
  }
}

@Injectable()
export class CreateProduccionDeliveryUseCase {
  constructor(
    @Inject(PRODUCCION_DELIVERY_REPOSITORY)
    private readonly repo: ProduccionDeliveryRepository,
    private readonly orders: ProduccionOrdersSupport,
  ) {}

  async execute(applicationSlug: string, c: CreateProduccionDeliveryCommand) {
    assertProduccion(applicationSlug);
    validateDeliveryFields(c);
    const order = await this.orders.getOrFail(c.orderId, applicationSlug);
    if (
      !(ORDER_DELIVERABLE_STATUSES as readonly string[]).includes(order.status)
    )
      throw new ConflictException(
        'Solo se programan entregas de pedidos confirmados, en producción o listos',
      );
    assertQuantities(order, c.lines ?? []);
    const client = await this.orders.clientOrFail(
      order.applicationId,
      order.clientId,
    );
    const key = PRODUCCION_NUMBERING_SERIES_KEYS.DELIVERY;
    const code = await allocateProduccionCode(
      this.orders.config,
      order.applicationId,
      key,
      await seriesPrefix(this.orders.config, order.applicationId, key, 'ENT'),
      clientCodeParty(client),
      (x) => this.repo.deliveryCodeExists(order.applicationId, x),
    );
    const id = await this.repo.create(order.applicationId, {
      orderId: order.id,
      code,
      deliveryType: c.deliveryType ?? 'DELIVERY',
      scheduledAt: text(c.scheduledAt),
      address: text(c.address),
      contactPhone: text(c.contactPhone),
      recipientName: text(c.recipientName),
      deliveryCost: c.deliveryCost != null ? Number(c.deliveryCost) : null,
      notes: text(c.notes),
      lines: c.lines.map((l) => ({
        orderLineId: l.orderLineId,
        quantity: Number(l.quantity),
      })),
    });
    return detailById(this.repo, id);
  }
}

@Injectable()
export class UpdateProduccionDeliveryUseCase {
  constructor(
    @Inject(PRODUCCION_DELIVERY_REPOSITORY)
    private readonly repo: ProduccionDeliveryRepository,
    private readonly orders: ProduccionOrdersSupport,
  ) {}

  async execute(
    id: string,
    applicationSlug: string,
    c: ProduccionDeliveryCommand,
  ) {
    assertProduccion(applicationSlug);
    const d = await getDeliveryOrFail(this.repo, id, applicationSlug);
    if (d.status !== 'SCHEDULED')
      throw new ConflictException(DELIVERY_NOT_SCHEDULED_MESSAGE);
    if (d.orderStatus === 'CANCELLED' || d.orderStatus === 'DELIVERED')
      throw new ConflictException(ORDER_CLOSED_FOR_DELIVERY_MESSAGE);
    validateDeliveryFields(c);
    let lines: ProduccionDeliveryLineWrite[] | undefined;
    if (c.lines !== undefined) {
      const order = await this.orders.getOrFail(d.orderId);
      assertQuantities(order, c.lines, d.id);
      lines = c.lines.map((l) => ({
        orderLineId: l.orderLineId,
        quantity: Number(l.quantity),
      }));
    }
    const patch: Partial<ProduccionDeliveryWrite> = {};
    if (c.deliveryType != null) patch.deliveryType = c.deliveryType;
    if (c.scheduledAt !== undefined) patch.scheduledAt = text(c.scheduledAt);
    if (c.address !== undefined) patch.address = text(c.address);
    if (c.contactPhone !== undefined) patch.contactPhone = text(c.contactPhone);
    if (c.recipientName !== undefined)
      patch.recipientName = text(c.recipientName);
    if (c.deliveryCost !== undefined)
      patch.deliveryCost =
        c.deliveryCost != null ? Number(c.deliveryCost) : null;
    if (c.notes !== undefined) patch.notes = text(c.notes);
    await this.repo.update(id, patch, lines);
    return detailById(this.repo, id);
  }
}

@Injectable()
export class MarkProduccionDeliveryDeliveredUseCase {
  constructor(
    @Inject(PRODUCCION_DELIVERY_REPOSITORY)
    private readonly repo: ProduccionDeliveryRepository,
    private readonly orders: ProduccionOrdersSupport,
    private readonly storage: FileStoragePort,
  ) {}

  async execute(
    id: string,
    applicationSlug: string,
    c: MarkProduccionDeliveryDeliveredCommand = {},
  ) {
    assertProduccion(applicationSlug);
    const d = await getDeliveryOrFail(this.repo, id, applicationSlug);
    if (d.status !== 'SCHEDULED')
      throw new ConflictException(DELIVERY_NOT_SCHEDULED_MESSAGE);
    const order = await this.orders.getOrFail(d.orderId);
    if (order.status === 'CANCELLED')
      throw new ConflictException('El pedido está cancelado');

    const { balance } = orderBalance(order);
    const reason = text(c.balanceOverrideReason);
    if (balance.pending > BALANCE_EPSILON && !reason)
      throw new ProduccionDecisionRequiredException(
        `El pedido tiene un saldo pendiente de ${order.currency} ${balance.pending.toFixed(2)}: registra el pago o indica el motivo para entregar con saldo`,
        {
          requiresBalanceOverride: true,
          pending: balance.pending,
          currency: order.currency,
        },
      );

    // Salidas de producto terminado (líneas fromStock), agrupadas por mueble.
    const byFurniture = new Map<string, ProduccionFinishedStockDecrement>();
    for (const l of d.lines.filter((x) => x.fromStock)) {
      const cur = byFurniture.get(l.furnitureId);
      if (cur) cur.quantity = round4(cur.quantity + l.quantity);
      else
        byFurniture.set(l.furnitureId, {
          furnitureId: l.furnitureId,
          furnitureName: l.furnitureName,
          quantity: round4(l.quantity),
        });
    }
    const stockDecrements = [...byFurniture.values()];
    if (stockDecrements.length) {
      const stock = await this.repo.finishedStock(
        stockDecrements.map((x) => x.furnitureId),
      );
      for (const s of stockDecrements)
        if ((stock.get(s.furnitureId) ?? 0) < s.quantity)
          throw new ConflictException(
            `Stock terminado insuficiente de ${s.furnitureName}`,
          );
    }

    // ¿Con esta entrega queda todo entregado?
    const afterDelivery = order.deliveryLines.map((x) =>
      x.deliveryId === d.id ? { ...x, status: 'DELIVERED' as const } : x,
    );
    const completeOrder = isFullyDelivered(order.lines, afterDelivery);

    const guideId = text(c.signedGuideArchivoId);
    if (guideId && guideId !== d.signedGuideArchivoId)
      await assertProduccionArchivo(this.storage, guideId);

    const deliveredAt = text(c.deliveredAt);
    await this.repo.markDelivered(id, {
      deliveredAt: deliveredAt ? new Date(deliveredAt) : new Date(),
      signedGuideArchivoId: guideId ?? d.signedGuideArchivoId ?? null,
      balanceOverrideReason: reason,
      stockDecrements,
      completeOrder,
    });
    return detailById(this.repo, id);
  }
}

export const DELIVERY_CANCELLED_GUIDE_MESSAGE =
  'No se adjunta guía a una entrega cancelada';

/**
 * Adjunta la guía firmada (archivo ya subido en la gestión de archivos) a una entrega
 * programada o entregada; mark-delivered conserva la guía adjunta de antemano.
 */
@Injectable()
export class SetProduccionDeliverySignedGuideUseCase {
  constructor(
    @Inject(PRODUCCION_DELIVERY_REPOSITORY)
    private readonly repo: ProduccionDeliveryRepository,
    private readonly storage: FileStoragePort,
  ) {}

  /**
   * Valida (app, existencia, no cancelada) antes de subir el archivo multipart,
   * para no dejar archivos huérfanos en el almacenamiento.
   */
  async assertCanAttach(id: string, applicationSlug: string) {
    assertProduccion(applicationSlug);
    const d = await getDeliveryOrFail(this.repo, id, applicationSlug);
    if (d.status === 'CANCELLED')
      throw new ConflictException(DELIVERY_CANCELLED_GUIDE_MESSAGE);
    return d;
  }

  async execute(
    id: string,
    applicationSlug: string,
    c: { archivoId?: string | null },
  ) {
    await this.assertCanAttach(id, applicationSlug);
    const archivoId = text(c.archivoId);
    if (!archivoId)
      throw new BadRequestException('Adjunta el archivo de la guía');
    await assertProduccionArchivo(this.storage, archivoId);
    await this.repo.setSignedGuide(id, archivoId);
    return detailById(this.repo, id);
  }
}

@Injectable()
export class CancelProduccionDeliveryUseCase {
  constructor(
    @Inject(PRODUCCION_DELIVERY_REPOSITORY)
    private readonly repo: ProduccionDeliveryRepository,
  ) {}

  async execute(id: string, applicationSlug: string) {
    assertProduccion(applicationSlug);
    const d = await getDeliveryOrFail(this.repo, id, applicationSlug);
    if (d.status !== 'SCHEDULED')
      throw new ConflictException(DELIVERY_NOT_SCHEDULED_MESSAGE);
    await this.repo.cancel(id);
    return detailById(this.repo, id);
  }
}

@Injectable()
export class DeleteProduccionDeliveryUseCase {
  constructor(
    @Inject(PRODUCCION_DELIVERY_REPOSITORY)
    private readonly repo: ProduccionDeliveryRepository,
  ) {}

  async execute(id: string, applicationSlug: string) {
    assertProduccion(applicationSlug);
    const d = await getDeliveryOrFail(this.repo, id, applicationSlug);
    if (d.status !== 'SCHEDULED')
      throw new ConflictException(DELIVERY_NOT_SCHEDULED_MESSAGE);
    await this.repo.delete(id);
  }
}
