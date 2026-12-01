import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  DISCOUNT_EXCEEDS_SUBTOTAL_MESSAGE,
  discountExceedsGross,
} from '../../../domain/costing/document-totals.calculator';
import { computeMaterialRequirements } from '../../../domain/inventory/material-requirements';
import type {
  ListProduccionOrdersFilters,
  ListProduccionOrdersResult,
  ProduccionCustomFurnitureWrite,
  ProduccionOrderHeaderWrite,
  ProduccionOrderLineCostWrite,
  ProduccionOrderLinePatch,
  ProduccionOrderLineWrite,
  ProduccionOrderPaymentPatch,
  ProduccionOrderPaymentRecord,
  ProduccionOrderRecord,
  ProduccionOrderStatus,
  ProduccionPaymentKind,
  ProduccionSalesLineKind,
} from '../../../domain/repositories/produccion-sales.repository';
import {
  PRODUCCION_WORK_ORDER_REPOSITORY,
  type ProduccionWorkOrderRepository,
} from '../../../domain/repositories/produccion-work-order.repository';
import {
  BALANCE_EPSILON,
  ORDER_CANCELLED_PAYMENT_MESSAGE,
  ORDER_CLOSED_MESSAGE,
  ORDER_CURRENCY_LOCKED_MESSAGE,
  ORDER_FINAL_STATUSES,
  ORDER_NOT_CONFIRMED_FOR_WO_MESSAGE,
  ORDER_OPEN_STATUSES,
  ORDER_REFUND_PENDING_MESSAGE,
  PAYMENT_VOID_MESSAGE,
  netPaid,
  refundExceedsMessage,
} from '../../../domain/sales/order-rules';
import {
  addDaysToIsoDate,
  formatDimensionsText,
  limaTodayIso,
} from '../../../domain/sales/quotation-rules';
import { round2, round4 } from '../../../domain/utils/round';
import { FileStoragePort } from '../../../../../shared/application/ports/file-storage.port';
import { assertProduccionArchivo } from '../produccion-documents/produccion-archivo';
import { ProduccionDecisionRequiredException } from '../../exceptions/produccion-decision-required.exception';
import { computeFurnitureCosting } from '../produccion-furniture-costing/produccion-furniture-costing.use-cases';
import { CreateProduccionPurchaseOrderUseCase } from '../produccion-purchase-orders/produccion-purchase-orders.use-cases';
import { workOrderBomLines } from '../produccion-work-orders/produccion-work-orders.use-cases';
import { resolveWorkOrderStages } from '../produccion-work-orders/produccion-work-orders.support';
import { PRODUCCION_NUMBERING_SERIES_KEYS } from '../../../domain/constants/produccion-config.defaults';
import {
  buildWorkOrderMaterialLines,
  firstFreeWorkOrderCode,
  workOrderCodeFromOrderCode,
} from '../../../domain/work-orders/work-order-rules';
import {
  buildOrderListItem,
  orderBalance,
  ProduccionOrdersSupport,
  resolveOrderRate,
} from './produccion-orders.support';
import type { ProduccionCustomFurnitureCommand } from './produccion-quotations.use-cases';
import {
  assertProduccion,
  parseCurrency,
  seriesPrefix,
  SLUG,
} from './produccion-sales-codes';

// ─── Comandos ───────────────────────────────────────────────────────────────

export interface ProduccionOrderHeaderCommand {
  clientId?: string;
  currency?: string | null;
  exchangeRate?: number | null;
  discountAmount?: number | null;
  igvEnabled?: boolean | null;
  depositPercent?: number | null;
  promisedDeliveryAt?: string | null;
  orderedAt?: string | null;
  notes?: string | null;
}

export type CreateProduccionOrderCommand = ProduccionOrderHeaderCommand & {
  clientId: string;
};

export interface AddProduccionOrderLineCommand {
  kind: ProduccionSalesLineKind;
  furnitureId?: string | null;
  custom?: ProduccionCustomFurnitureCommand | null;
  quantity: number;
  unitPrice: number;
  discountPercent?: number | null;
  utilityPercent?: number | null;
  description?: string | null;
  dimensionsText?: string | null;
  notes?: string | null;
  fromStock?: boolean | null;
}

export type UpdateProduccionOrderLineCommand = Partial<
  Omit<AddProduccionOrderLineCommand, 'kind' | 'custom'>
>;

export interface CancelProduccionOrderCommand {
  refundDecision?: 'REFUND_RECORDED' | 'KEEP_CREDIT' | null;
  note?: string | null;
}

export interface CreateProduccionOrderPaymentCommand {
  kind: ProduccionPaymentKind;
  amount: number;
  currency: string;
  paidAt?: string | null;
  methodCode?: string | null;
  reference?: string | null;
  archivoId?: string | null;
  notes?: string | null;
}

export type UpdateProduccionOrderPaymentCommand = {
  paidAt?: string | null;
  methodCode?: string | null;
  reference?: string | null;
  archivoId?: string | null;
  notes?: string | null;
};

const text = (v: string | null | undefined) => v?.trim() || null;
const PAYMENT_KINDS: ProduccionPaymentKind[] = [
  'DEPOSIT',
  'PARTIAL',
  'BALANCE',
  'REFUND',
];

function validateHeaderNumbers(c: ProduccionOrderHeaderCommand) {
  if (c.discountAmount != null && !(c.discountAmount >= 0))
    throw new BadRequestException('El descuento no puede ser negativo');
  if (
    c.depositPercent != null &&
    !(c.depositPercent >= 0 && c.depositPercent <= 100)
  )
    throw new BadRequestException('El adelanto debe estar entre 0 y 100 %');
}

function validateLineNumbers(c: UpdateProduccionOrderLineCommand) {
  if (c.quantity !== undefined && !(Number(c.quantity) > 0))
    throw new BadRequestException('La cantidad debe ser mayor que cero');
  if (c.unitPrice !== undefined && !(Number(c.unitPrice) >= 0))
    throw new BadRequestException('El precio unitario no puede ser negativo');
  if (
    c.discountPercent != null &&
    !(c.discountPercent >= 0 && c.discountPercent <= 100)
  )
    throw new BadRequestException(
      'El descuento de línea debe estar entre 0 y 100 %',
    );
  if (c.utilityPercent != null && !(c.utilityPercent >= 0))
    throw new BadRequestException('La utilidad no puede ser negativa');
}

/** `YYYY-MM-DD` (medianoche UTC) o ISO, comparado con un ISO guardado. */
function sameInstant(value: string, storedIso: string): boolean {
  const d = new Date(value.length === 10 ? `${value}T00:00:00.000Z` : value);
  return d.getTime() === new Date(storedIso).getTime();
}

const FROM_STOCK_CATALOG_ONLY =
  'Solo una línea de catálogo puede venderse desde stock terminado';

function insufficientStock(name: string) {
  return new ConflictException(`Stock terminado insuficiente de ${name}`);
}

// ─── Pedido: lectura, alta, cabecera y líneas ───────────────────────────────

@Injectable()
export class ListProduccionOrdersUseCase {
  constructor(private readonly s: ProduccionOrdersSupport) {}

  async execute(
    filters: ListProduccionOrdersFilters,
  ): Promise<ListProduccionOrdersResult> {
    const res = await this.s.repo.list({
      applicationSlug: filters.applicationSlug,
      page: filters.page,
      limit: filters.limit,
      search: filters.search,
      status: filters.status,
      clientId: filters.clientId,
      currency: filters.currency,
      furnitureId: filters.furnitureId,
      overdueBefore: filters.overdue ? limaTodayIso() : undefined,
    });
    return {
      data: res.data.map(buildOrderListItem),
      total: res.total,
      page: filters.page,
      limit: filters.limit,
    };
  }
}

@Injectable()
export class GetProduccionOrderByIdUseCase {
  constructor(private readonly s: ProduccionOrdersSupport) {}

  execute(id: string, applicationSlug?: string) {
    return this.s.detailById(id, applicationSlug ?? SLUG);
  }
}

@Injectable()
export class CreateProduccionOrderUseCase {
  constructor(private readonly s: ProduccionOrdersSupport) {}

  async execute(applicationSlug: string, c: CreateProduccionOrderCommand) {
    assertProduccion(applicationSlug);
    validateHeaderNumbers(c);
    const appId = await this.s.appId();
    const settings = await this.s.settings(appId);
    const client = await this.s.clientOrFail(appId, c.clientId);
    const currency = parseCurrency(c.currency) ?? settings.defaultQuoteCurrency;
    const exchangeRate = resolveOrderRate(
      currency,
      settings.baseCurrency,
      c.exchangeRate,
    );
    // Un pedido nuevo no tiene líneas: no admite descuento de cabecera.
    if (c.discountAmount != null && discountExceedsGross(c.discountAmount, []))
      throw new BadRequestException(DISCOUNT_EXCEEDS_SUBTOTAL_MESSAGE);
    const code = await this.s.allocateOrderCode(appId, client);
    const id = await this.s.repo.create(appId, {
      code,
      clientId: client.id,
      currency,
      exchangeRate,
      discountAmount: c.discountAmount ?? 0,
      igvEnabled: c.igvEnabled ?? true,
      igvPercent: settings.igvPercent,
      depositPercent: c.depositPercent ?? settings.defaultDepositPercent,
      promisedDeliveryAt:
        text(c.promisedDeliveryAt) ??
        addDaysToIsoDate(limaTodayIso(), settings.defaultLeadTimeDays),
      orderedAt: text(c.orderedAt) ?? new Date().toISOString(),
      notes: text(c.notes),
    });
    return this.s.detailById(id);
  }
}

@Injectable()
export class UpdateProduccionOrderUseCase {
  constructor(private readonly s: ProduccionOrdersSupport) {}

  async execute(
    id: string,
    applicationSlug: string,
    c: ProduccionOrderHeaderCommand,
  ) {
    assertProduccion(applicationSlug);
    const record = await this.s.getOrFail(id, applicationSlug);
    validateHeaderNumbers(c);
    const settings = await this.s.settings(record.applicationId);
    const patch: Partial<ProduccionOrderHeaderWrite> = {};
    if (c.clientId !== undefined && c.clientId !== record.clientId) {
      const client = await this.s.clientOrFail(
        record.applicationId,
        c.clientId,
      );
      patch.clientId = client.id;
    }
    if (c.currency !== undefined || c.exchangeRate !== undefined) {
      const currency = parseCurrency(c.currency) ?? record.currency;
      const exchangeRate = resolveOrderRate(
        currency,
        settings.baseCurrency,
        c.exchangeRate !== undefined ? c.exchangeRate : record.exchangeRate,
      );
      // Solo los cambios reales cuentan como comerciales (un valor igual no da 409).
      if (currency !== record.currency) {
        if (record.payments.some((p) => p.status === 'PAID'))
          throw new ConflictException(ORDER_CURRENCY_LOCKED_MESSAGE);
        patch.currency = currency;
      }
      if (exchangeRate !== record.exchangeRate)
        patch.exchangeRate = exchangeRate;
    }
    if (
      c.discountAmount != null &&
      c.discountAmount !== record.discountAmount
    ) {
      // Fuera de PENDING el cambio comercial ya responde 409 al escribir.
      if (
        record.status === 'PENDING' &&
        discountExceedsGross(c.discountAmount, record.lines)
      )
        throw new BadRequestException(DISCOUNT_EXCEEDS_SUBTOTAL_MESSAGE);
      patch.discountAmount = c.discountAmount;
    }
    if (c.igvEnabled != null && c.igvEnabled !== record.igvEnabled)
      patch.igvEnabled = c.igvEnabled;
    if (c.depositPercent != null && c.depositPercent !== record.depositPercent)
      patch.depositPercent = c.depositPercent;
    const orderedAt = text(c.orderedAt);
    if (orderedAt && !sameInstant(orderedAt, record.orderedAt))
      patch.orderedAt = orderedAt;
    // Fecha compromiso y notas se pueden ajustar mientras el pedido siga abierto.
    const commercial = Object.keys(patch).length > 0;
    if (c.promisedDeliveryAt !== undefined) {
      const promised = text(c.promisedDeliveryAt);
      if (
        promised === null
          ? record.promisedDeliveryAt !== null
          : !record.promisedDeliveryAt ||
            !sameInstant(promised, record.promisedDeliveryAt)
      )
        patch.promisedDeliveryAt = promised;
    }
    if (c.notes !== undefined && text(c.notes) !== record.notes)
      patch.notes = text(c.notes);
    if (!Object.keys(patch).length) return this.s.detail(record, settings);
    const allowed: ProduccionOrderStatus[] = commercial
      ? ['PENDING']
      : [...ORDER_OPEN_STATUSES];
    await this.s.repo.updateHeader(id, patch, allowed);
    return this.s.detailById(id);
  }
}

@Injectable()
export class AddProduccionOrderLineUseCase {
  constructor(private readonly s: ProduccionOrdersSupport) {}

  async execute(
    id: string,
    applicationSlug: string,
    c: AddProduccionOrderLineCommand,
  ) {
    const record = await this.s.getPendingOrFail(id, applicationSlug);
    validateLineNumbers(c);
    const appId = record.applicationId;
    const sortOrder =
      record.lines.reduce((m, l) => Math.max(m, l.sortOrder), -1) + 1;
    const common = {
      quantity: Number(c.quantity),
      unitPrice: Number(c.unitPrice),
      discountPercent: c.discountPercent ?? null,
      utilityPercent: c.utilityPercent ?? null,
      notes: text(c.notes),
      sortOrder,
    };

    if (c.kind === 'CATALOG') {
      const furnitureId = c.furnitureId?.trim();
      if (!furnitureId)
        throw new BadRequestException('Elige un mueble del catálogo');
      const f = await this.s.repo.findFurniture(appId, furnitureId);
      if (!f || f.isCustom)
        throw new BadRequestException(
          'El mueble no existe en el catálogo (las fichas a medida se agregan como línea a medida)',
        );
      await this.s.repo.addLine(id, {
        ...common,
        kind: 'CATALOG',
        furnitureId: f.id,
        description: text(c.description) ?? f.name,
        dimensionsText:
          text(c.dimensionsText) ??
          formatDimensionsText(f.widthCm, f.depthCm, f.heightCm),
        fromStock: c.fromStock === true,
      });
      return this.s.detailById(id);
    }

    if (c.kind !== 'CUSTOM')
      throw new BadRequestException(
        'El tipo de línea debe ser CATALOG o CUSTOM',
      );
    if (c.fromStock) throw new BadRequestException(FROM_STOCK_CATALOG_ONLY);
    const name = c.custom?.name?.trim();
    const category = c.custom?.category?.trim();
    if (!c.custom || !name || !category)
      throw new BadRequestException(
        'La línea a medida requiere nombre y categoría del mueble',
      );
    const settings = await this.s.settings(appId);
    const client = await this.s.clientOrFail(appId, record.clientId);
    const cu = c.custom;
    const dims =
      text(cu.dimensionsText) ??
      formatDimensionsText(
        cu.widthCm ?? null,
        cu.depthCm ?? null,
        cu.heightCm ?? null,
      );
    const custom: ProduccionCustomFurnitureWrite = {
      code: await this.s.allocateCustomFurnitureCode(appId, client),
      name,
      category,
      description: text(cu.description),
      widthCm: cu.widthCm ?? null,
      depthCm: cu.depthCm ?? null,
      heightCm: cu.heightCm ?? null,
      finish: text(cu.finish),
      material: text(cu.material),
      customClientName: client.fullName,
      referencePrice: common.unitPrice,
      referencePriceCurrency: record.currency,
    };
    const line: ProduccionOrderLineWrite = {
      ...common,
      kind: 'CUSTOM',
      furnitureId: null,
      description: text(c.description) ?? name,
      dimensionsText: text(c.dimensionsText) ?? dims,
      utilityPercent: c.utilityPercent ?? settings.defaultUtilityPercent,
      fromStock: false,
    };
    await this.s.repo.addLine(id, line, custom);
    return this.s.detailById(id);
  }
}

@Injectable()
export class UpdateProduccionOrderLineUseCase {
  constructor(private readonly s: ProduccionOrdersSupport) {}

  async execute(
    id: string,
    lineId: string,
    applicationSlug: string,
    c: UpdateProduccionOrderLineCommand,
  ) {
    const record = await this.s.getPendingOrFail(id, applicationSlug);
    const line = record.lines.find((l) => l.id === lineId);
    if (!line) throw new NotFoundException('Línea no encontrada');
    validateLineNumbers(c);
    const patch: ProduccionOrderLinePatch = {};
    if (c.furnitureId != null && c.furnitureId !== line.furnitureId) {
      if (line.kind === 'CUSTOM')
        throw new BadRequestException(
          'La línea a medida usa su propia ficha; edítala desde el mueble',
        );
      const f = await this.s.repo.findFurniture(
        record.applicationId,
        c.furnitureId,
      );
      if (!f || f.isCustom)
        throw new BadRequestException('El mueble no existe en el catálogo');
      patch.furnitureId = f.id;
      // Otro mueble: los costos congelados del anterior ya no valen.
      patch.resetCosts = true;
      if (c.description === undefined) patch.description = f.name;
      if (c.dimensionsText === undefined)
        patch.dimensionsText = formatDimensionsText(
          f.widthCm,
          f.depthCm,
          f.heightCm,
        );
    }
    if (c.fromStock != null) {
      if (c.fromStock && line.kind !== 'CATALOG')
        throw new BadRequestException(FROM_STOCK_CATALOG_ONLY);
      patch.fromStock = c.fromStock;
    }
    if (c.quantity !== undefined) patch.quantity = Number(c.quantity);
    if (c.unitPrice !== undefined) patch.unitPrice = Number(c.unitPrice);
    if (c.discountPercent !== undefined)
      patch.discountPercent = c.discountPercent;
    if (c.utilityPercent !== undefined) patch.utilityPercent = c.utilityPercent;
    if (c.description !== undefined) {
      const d = text(c.description);
      if (!d) throw new BadRequestException('La descripción es obligatoria');
      patch.description = d;
    }
    if (c.dimensionsText !== undefined)
      patch.dimensionsText = text(c.dimensionsText);
    if (c.notes !== undefined) patch.notes = text(c.notes);
    await this.s.repo.updateLine(id, lineId, patch);
    return this.s.detailById(id);
  }
}

@Injectable()
export class DeleteProduccionOrderLineUseCase {
  constructor(private readonly s: ProduccionOrdersSupport) {}

  async execute(id: string, lineId: string, applicationSlug: string) {
    const record = await this.s.getPendingOrFail(id, applicationSlug);
    if (!record.lines.some((l) => l.id === lineId))
      throw new NotFoundException('Línea no encontrada');
    await this.s.repo.deleteLine(id, lineId);
    return this.s.detailById(id);
  }
}

// ─── Estados del pedido ─────────────────────────────────────────────────────

@Injectable()
export class ConfirmProduccionOrderUseCase {
  constructor(private readonly s: ProduccionOrdersSupport) {}

  async execute(id: string, applicationSlug: string) {
    const record = await this.s.getPendingOrFail(id, applicationSlug);
    if (!record.lines.length)
      throw new BadRequestException(
        'Agrega al menos una línea antes de confirmar',
      );
    const settings = await this.s.settings(record.applicationId);
    resolveOrderRate(
      record.currency,
      settings.baseCurrency,
      record.exchangeRate,
    );

    // Stock terminado: Σ cantidades fromStock por mueble.
    const stockNeed = new Map<string, number>();
    for (const l of record.lines.filter((x) => x.fromStock))
      stockNeed.set(
        l.furnitureId,
        round4((stockNeed.get(l.furnitureId) ?? 0) + l.quantity),
      );
    const avgCost = new Map<string, number>();
    for (const [furnitureId, qty] of stockNeed) {
      const f = await this.s.repo.findFurniture(
        record.applicationId,
        furnitureId,
      );
      if (!f) throw new BadRequestException('Mueble no encontrado');
      if (f.finishedStockQty < qty) throw insufficientStock(f.name);
      avgCost.set(furnitureId, f.finishedStockAvgCost);
    }

    const lines: ProduccionOrderLineCostWrite[] = [];
    for (const l of record.lines) {
      if (l.fromStock) {
        lines.push({
          lineId: l.id,
          actualUnitCost: avgCost.get(l.furnitureId),
        });
        continue;
      }
      if (l.estimatedUnitCost != null) continue;
      const cost = await this.s.liveCost(l.furnitureId);
      if (!cost)
        throw new BadRequestException(
          `No se pudo costear el mueble ${l.furnitureCode}`,
        );
      lines.push({ lineId: l.id, estimate: cost });
    }
    await this.s.repo.confirm(id, {
      lines,
      snapshot: record.lines.map((l) => ({
        lineId: l.id,
        furnitureId: l.furnitureId,
        quantity: l.quantity,
        fromStock: l.fromStock,
        estimatedUnitCost: l.estimatedUnitCost,
      })),
    });
    return this.s.detailById(id);
  }
}

@Injectable()
export class CancelProduccionOrderUseCase {
  constructor(private readonly s: ProduccionOrdersSupport) {}

  async execute(
    id: string,
    applicationSlug: string,
    c: CancelProduccionOrderCommand = {},
  ) {
    assertProduccion(applicationSlug);
    const record = await this.s.getOrFail(id, applicationSlug);
    if ((ORDER_FINAL_STATUSES as readonly string[]).includes(record.status))
      throw new ConflictException('El pedido ya está entregado o cancelado');
    const { balance } = orderBalance(record);
    const decision = c.refundDecision ?? null;
    if (balance.paid > BALANCE_EPSILON && !decision)
      throw new ProduccionDecisionRequiredException(
        `El pedido tiene cobros por ${record.currency} ${balance.paid.toFixed(2)}: registra la devolución o deja el saldo a favor del cliente antes de cancelar`,
        {
          requiresRefundDecision: true,
          paid: balance.paid,
          currency: record.currency,
        },
      );
    if (balance.paid > BALANCE_EPSILON && decision === 'REFUND_RECORDED')
      throw new ConflictException(ORDER_REFUND_PENDING_MESSAGE);
    const parts = [`Pedido cancelado el ${limaTodayIso()}`];
    if (balance.paid > BALANCE_EPSILON && decision === 'KEEP_CREDIT')
      parts.push(
        `Saldo a favor del cliente: ${record.currency} ${balance.paid.toFixed(2)}`,
      );
    if (decision === 'REFUND_RECORDED') parts.push('Devolución registrada');
    const note = text(c.note);
    if (note) parts.push(note);
    const entry = `[${parts.join('. ')}]`;
    const { cancelledDeliveries } = await this.s.repo.cancel(id, {
      notes: record.notes ? `${record.notes}\n${entry}` : entry,
    });
    const order = await this.s.detailById(id);
    return {
      order,
      cancelledDeliveries,
      workOrderStillOpen:
        !!record.workOrderId &&
        !['COMPLETED', 'CANCELLED'].includes(record.workOrderStatus ?? ''),
    };
  }
}

@Injectable()
export class CreateWorkOrderFromProduccionOrderUseCase {
  constructor(
    private readonly s: ProduccionOrdersSupport,
    @Inject(PRODUCCION_WORK_ORDER_REPOSITORY)
    private readonly workOrderRepo: ProduccionWorkOrderRepository,
  ) {}

  async execute(id: string, applicationSlug: string) {
    assertProduccion(applicationSlug);
    const order = await this.s.getOrFail(id, applicationSlug);
    if (order.workOrderId)
      throw new ConflictException('El pedido ya tiene una orden de trabajo');
    if (order.status === 'PENDING')
      throw new ConflictException(ORDER_NOT_CONFIRMED_FOR_WO_MESSAGE);
    if (order.status !== 'CONFIRMED')
      throw new ConflictException(
        'El pedido no puede generar OT en este estado',
      );
    // Las líneas vendidas desde stock terminado no se fabrican.
    const lines = order.lines.filter((l) => !l.fromStock);
    if (!lines.length)
      throw new BadRequestException(
        'El pedido no tiene líneas para fabricar (todas salen de stock)',
      );
    const appId = order.applicationId;
    const inputs = await this.s.costing.getCostingInputsMany(
      [...new Set(lines.map((l) => l.furnitureId))],
      SLUG,
    );
    // Estimado congelado en la línea del pedido (al confirmar); si faltara, costeo vigente.
    let materials = 0;
    let labor = 0;
    let extras = 0;
    const planLines = lines.map((l, i) => {
      const inp = inputs.get(l.furnitureId);
      if (!inp)
        throw new BadRequestException(`Mueble no encontrado: ${l.description}`);
      const est =
        l.estimatedUnitCost != null
          ? {
              materials: l.estMaterialsUnitCost ?? 0,
              labor: l.estLaborUnitCost ?? 0,
              extras: l.estExtrasUnitCost ?? 0,
            }
          : computeFurnitureCosting(inp, {}).breakdown;
      materials += l.quantity * est.materials;
      labor += l.quantity * est.labor;
      extras += l.quantity * est.extras;
      return { key: `L${i}`, line: l, bom: workOrderBomLines(inp) };
    });
    const [woPrefix, orderPrefix] = await Promise.all([
      seriesPrefix(
        this.s.config,
        appId,
        PRODUCCION_NUMBERING_SERIES_KEYS.WORK_ORDER,
        'OT',
      ),
      seriesPrefix(
        this.s.config,
        appId,
        PRODUCCION_NUMBERING_SERIES_KEYS.ORDER,
        'PED',
      ),
    ]);
    const code = await firstFreeWorkOrderCode(
      workOrderCodeFromOrderCode(order.code, orderPrefix, woPrefix),
      (c) => this.workOrderRepo.codeExists(appId, c),
    );
    await this.workOrderRepo.create({
      applicationId: appId,
      code,
      kind: 'ORDER',
      clientId: order.clientId,
      orderId: order.id,
      priority: 'NORMAL',
      assignedTo: null,
      scheduledStart: null,
      scheduledEnd: null,
      dueAt: order.promisedDeliveryAt,
      notes: `Generada desde pedido ${order.code}`,
      estimated: {
        materials: round2(materials),
        labor: round2(labor),
        extras: round2(extras),
      },
      lines: planLines.map((p) => ({
        key: p.key,
        orderLineId: p.line.id,
        furnitureId: p.line.furnitureId,
        description: p.line.description || p.line.furnitureName,
        quantity: p.line.quantity,
        notes: p.line.notes,
      })),
      materialLines: buildWorkOrderMaterialLines(
        planLines.map((p) => ({
          lineKey: p.key,
          quantity: p.line.quantity,
          bom: p.bom,
        })),
      ),
      stages: await resolveWorkOrderStages(this.s.config, appId),
    });
    return this.s.detailById(id);
  }
}

@Injectable()
export class MarkProduccionOrderReadyUseCase {
  constructor(private readonly s: ProduccionOrdersSupport) {}

  async execute(id: string, applicationSlug: string) {
    assertProduccion(applicationSlug);
    await this.s.getOrFail(id, applicationSlug);
    await this.s.repo.markReady(id);
    return this.s.detailById(id);
  }
}

@Injectable()
export class DeleteProduccionOrderUseCase {
  constructor(private readonly s: ProduccionOrdersSupport) {}

  async execute(id: string, applicationSlug: string) {
    const record = await this.s.getPendingOrFail(id, applicationSlug);
    if (record.payments.length)
      throw new ConflictException(
        'El pedido tiene pagos registrados; cancélalo en lugar de eliminarlo',
      );
    await this.s.repo.delete(id);
  }
}

// ─── Pagos ──────────────────────────────────────────────────────────────────

function paymentResult(record: ProduccionOrderRecord, paymentId: string) {
  const payment = record.payments.find((p) => p.id === paymentId);
  if (!payment) throw new NotFoundException('Pago no encontrado');
  return { payment, balance: orderBalance(record).balance };
}

async function validateMethod(
  s: ProduccionOrdersSupport,
  applicationId: string,
  methodCode: string | null,
) {
  if (!methodCode) return;
  const methods = await s.config.listPaymentMethods(applicationId);
  if (!methods.some((m) => m.code === methodCode))
    throw new BadRequestException(
      `La forma de pago «${methodCode}» no existe en la configuración`,
    );
}

function sortPayments(rows: ProduccionOrderPaymentRecord[]) {
  return [...rows].sort(
    (a, b) =>
      a.paidAt.localeCompare(b.paidAt) ||
      a.createdAt.localeCompare(b.createdAt),
  );
}

@Injectable()
export class ListProduccionOrderPaymentsUseCase {
  constructor(private readonly s: ProduccionOrdersSupport) {}

  async execute(id: string, applicationSlug: string = SLUG) {
    const record = await this.s.getOrFail(id, applicationSlug);
    const { totals, balance } = orderBalance(record);
    return {
      data: sortPayments(record.payments),
      currency: record.currency,
      total: totals.total,
      suggestedDeposit: totals.suggestedDeposit,
      balance,
    };
  }
}

@Injectable()
export class CreateProduccionOrderPaymentUseCase {
  constructor(
    private readonly s: ProduccionOrdersSupport,
    private readonly storage: FileStoragePort,
  ) {}

  async execute(
    id: string,
    applicationSlug: string,
    c: CreateProduccionOrderPaymentCommand,
  ) {
    assertProduccion(applicationSlug);
    const record = await this.s.getOrFail(id, applicationSlug);
    if (!PAYMENT_KINDS.includes(c.kind))
      throw new BadRequestException(
        'El tipo de pago debe ser DEPOSIT, PARTIAL, BALANCE o REFUND',
      );
    const amount = Number(c.amount);
    if (!(Number.isFinite(amount) && amount > 0))
      throw new BadRequestException('El monto debe ser mayor que cero');
    const currency = parseCurrency(c.currency);
    if (currency !== record.currency)
      throw new BadRequestException(
        `El pago debe registrarse en la moneda del pedido (${record.currency})`,
      );
    if (record.status === 'CANCELLED' && c.kind !== 'REFUND')
      throw new ConflictException(ORDER_CANCELLED_PAYMENT_MESSAGE);
    if (c.kind === 'REFUND') {
      const paid = netPaid(record.payments);
      if (round2(amount) > round2(paid))
        throw new BadRequestException(
          refundExceedsMessage(record.currency, paid),
        );
    }
    const methodCode = text(c.methodCode);
    await validateMethod(this.s, record.applicationId, methodCode);
    const archivoId = text(c.archivoId);
    if (archivoId) await assertProduccionArchivo(this.storage, archivoId);
    const paymentId = await this.s.repo.addPayment(id, {
      kind: c.kind,
      amount: round2(amount),
      currency,
      paidAt: text(c.paidAt) ?? new Date().toISOString(),
      methodCode,
      reference: text(c.reference),
      archivoId,
      notes: text(c.notes),
    });
    return paymentResult(await this.s.getOrFail(id), paymentId);
  }
}

@Injectable()
export class UpdateProduccionOrderPaymentUseCase {
  constructor(
    private readonly s: ProduccionOrdersSupport,
    private readonly storage: FileStoragePort,
  ) {}

  async execute(
    id: string,
    paymentId: string,
    applicationSlug: string,
    c: UpdateProduccionOrderPaymentCommand,
  ) {
    assertProduccion(applicationSlug);
    const record = await this.s.getOrFail(id, applicationSlug);
    const current = record.payments.find((p) => p.id === paymentId);
    if (!current) throw new NotFoundException('Pago no encontrado');
    if (current.status === 'VOID')
      throw new ConflictException('Un pago anulado no se puede editar');
    const patch: ProduccionOrderPaymentPatch = {};
    if (c.paidAt != null && text(c.paidAt)) patch.paidAt = text(c.paidAt)!;
    if (c.methodCode !== undefined) {
      patch.methodCode = text(c.methodCode);
      await validateMethod(this.s, record.applicationId, patch.methodCode);
    }
    if (c.reference !== undefined) patch.reference = text(c.reference);
    if (c.archivoId !== undefined) {
      patch.archivoId = text(c.archivoId);
      if (patch.archivoId && patch.archivoId !== current.archivoId)
        await assertProduccionArchivo(this.storage, patch.archivoId);
    }
    if (c.notes !== undefined) patch.notes = text(c.notes);
    await this.s.repo.updatePayment(id, paymentId, patch);
    return paymentResult(await this.s.getOrFail(id), paymentId);
  }
}

@Injectable()
export class VoidProduccionOrderPaymentUseCase {
  constructor(private readonly s: ProduccionOrdersSupport) {}

  async execute(
    id: string,
    paymentId: string,
    applicationSlug: string,
    c: { reason?: string | null } = {},
  ) {
    assertProduccion(applicationSlug);
    const record = await this.s.getOrFail(id, applicationSlug);
    const current = record.payments.find((p) => p.id === paymentId);
    if (!current) throw new NotFoundException('Pago no encontrado');
    if (current.status === 'VOID')
      throw new ConflictException(PAYMENT_VOID_MESSAGE);
    const reason = text(c.reason);
    const entry = `[Anulado el ${limaTodayIso()}${reason ? `: ${reason}` : ''}]`;
    await this.s.repo.voidPayment(id, paymentId, {
      notes: current.notes ? `${current.notes}\n${entry}` : entry,
    });
    return paymentResult(await this.s.getOrFail(id), paymentId);
  }
}

// ─── Materiales ─────────────────────────────────────────────────────────────

export interface ProduccionMaterialRequirementRow {
  materialId: string;
  code: string;
  name: string;
  unit: string;
  required: number;
  inStock: number;
  committed: number;
  shortage: number;
  defaultSupplier: { id: string; name: string } | null;
}

export interface ProduccionMaterialRequirementsResult {
  orderId: string;
  /** BOM viva de los muebles, o la lista de materiales de la OT si ya existe. */
  source: 'BOM' | 'WORK_ORDER';
  workOrderId: string | null;
  baseCurrency: string;
  materials: ProduccionMaterialRequirementRow[];
  unlinked: { description: string; unit: string; required: number }[];
}

@Injectable()
export class GetProduccionOrderMaterialRequirementsUseCase {
  constructor(private readonly s: ProduccionOrdersSupport) {}

  async execute(
    id: string,
    applicationSlug: string = SLUG,
  ): Promise<ProduccionMaterialRequirementsResult> {
    return (await this.compute(id, applicationSlug)).result;
  }

  /** Requerimiento más el costo de reposición (base) por material: última compra o promedio. */
  async compute(id: string, applicationSlug: string = SLUG) {
    assertProduccion(applicationSlug);
    const record = await this.s.getOrFail(id, applicationSlug);
    const settings = await this.s.settings(record.applicationId);
    const needs: { materialId: string; qty: number }[] = [];
    const unlinked = new Map<
      string,
      { description: string; unit: string; required: number }
    >();
    const addUnlinked = (description: string, unit: string, qty: number) => {
      const key = `${description.toLowerCase()}|${unit.toLowerCase()}`;
      const cur = unlinked.get(key);
      if (cur) cur.required = round4(cur.required + qty);
      else unlinked.set(key, { description, unit, required: round4(qty) });
    };

    if (record.workOrderId) {
      const plan = await this.s.repo.findWorkOrderMaterialPlan(
        record.workOrderId,
      );
      const consumed = new Map<string, number>();
      for (const c of plan.consumptions)
        consumed.set(
          c.materialId,
          round4((consumed.get(c.materialId) ?? 0) + c.quantity),
        );
      const planned = new Map<string, number>();
      for (const l of plan.lines) {
        if (!l.materialId) addUnlinked(l.description, l.unit, l.plannedQty);
        else
          planned.set(
            l.materialId,
            round4((planned.get(l.materialId) ?? 0) + l.plannedQty),
          );
      }
      for (const [materialId, qty] of planned)
        needs.push({
          materialId,
          qty: round4(Math.max(0, qty - (consumed.get(materialId) ?? 0))),
        });
    } else {
      const made = record.lines.filter((x) => !x.fromStock);
      const inputsByFurniture = await this.s.costing.getCostingInputsMany(
        [...new Set(made.map((l) => l.furnitureId))],
        SLUG,
      );
      for (const l of made) {
        const inputs = inputsByFurniture.get(l.furnitureId);
        if (!inputs) continue;
        const costing = computeFurnitureCosting(inputs, {});
        for (const b of costing.lines.bom) {
          const qty = round4(b.effectiveQty * l.quantity);
          if (b.materialId) needs.push({ materialId: b.materialId, qty });
          else addUnlinked(b.description, b.unit, qty);
        }
      }
    }

    const ids = [...new Set(needs.map((n) => n.materialId))];
    const materials = new Map(
      (await this.s.repo.findMaterials(record.applicationId, ids)).map((m) => [
        m.id,
        m,
      ]),
    );
    const committed = await this.s.repo.committedByMaterial(
      ids,
      record.workOrderId,
    );
    const stock = new Map(
      ids.map((mid) => [
        mid,
        {
          currentStock: materials.get(mid)?.currentStock ?? 0,
          committedOther: committed.get(mid) ?? 0,
        },
      ]),
    );
    const replacementCost = new Map<string, number>();
    const rows = computeMaterialRequirements(needs, stock).map((r) => {
      const m = materials.get(r.materialId);
      replacementCost.set(
        r.materialId,
        m?.lastPurchaseCost || m?.avgUnitCost || 0,
      );
      return {
        materialId: r.materialId,
        code: m?.code ?? '',
        name: m?.name ?? '',
        unit: m?.unit ?? '',
        required: r.required,
        inStock: r.inStock,
        committed: r.committed,
        shortage: r.shortage,
        defaultSupplier: m?.defaultSupplier ?? null,
      };
    });
    const result: ProduccionMaterialRequirementsResult = {
      orderId: record.id,
      source: record.workOrderId ? 'WORK_ORDER' : 'BOM',
      workOrderId: record.workOrderId,
      baseCurrency: settings.baseCurrency,
      materials: rows,
      unlinked: [...unlinked.values()],
    };
    return { result, replacementCost };
  }
}

@Injectable()
export class SuggestProduccionOrderPurchasesUseCase {
  constructor(
    private readonly s: ProduccionOrdersSupport,
    private readonly requirements: GetProduccionOrderMaterialRequirementsUseCase,
    private readonly createPurchaseOrder: CreateProduccionPurchaseOrderUseCase,
  ) {}

  async execute(id: string, applicationSlug: string) {
    assertProduccion(applicationSlug);
    const record = await this.s.getOrFail(id, applicationSlug);
    if ((ORDER_FINAL_STATUSES as readonly string[]).includes(record.status))
      throw new ConflictException(ORDER_CLOSED_MESSAGE);
    const { result: req, replacementCost } = await this.requirements.compute(
      id,
      applicationSlug,
    );
    const groups = new Map<
      string,
      { supplierName: string; rows: ProduccionMaterialRequirementRow[] }
    >();
    const withoutSupplier: {
      materialId: string;
      name: string;
      shortage: number;
    }[] = [];
    for (const r of req.materials.filter((x) => x.shortage > 0)) {
      if (!r.defaultSupplier) {
        withoutSupplier.push({
          materialId: r.materialId,
          name: r.name,
          shortage: r.shortage,
        });
        continue;
      }
      const g = groups.get(r.defaultSupplier.id) ?? {
        supplierName: r.defaultSupplier.name,
        rows: [],
      };
      g.rows.push(r);
      groups.set(r.defaultSupplier.id, g);
    }

    const created: {
      purchaseOrderId: string;
      code: string;
      supplierId: string;
      supplierName: string;
      lines: {
        materialId: string;
        materialName: string;
        quantityOrdered: number;
        unitPrice: number;
      }[];
    }[] = [];
    for (const [supplierId, g] of groups) {
      const po = await this.createPurchaseOrder.execute(SLUG, {
        supplierId,
        currency: req.baseCurrency,
        exchangeRate: null,
        workOrderId: record.workOrderId,
        notes: `Sugerida desde el pedido ${record.code}`,
        lines: g.rows.map((r) => ({
          materialId: r.materialId,
          quantityOrdered: r.shortage,
          unitPrice: replacementCost.get(r.materialId) ?? 0,
        })),
      });
      created.push({
        purchaseOrderId: po.id,
        code: po.code,
        supplierId,
        supplierName: po.supplierName ?? g.supplierName,
        lines: po.lines.map((l) => ({
          materialId: l.materialId,
          materialName: l.materialName,
          quantityOrdered: l.quantityOrdered,
          unitPrice: l.unitPrice,
        })),
      });
    }
    return { created, withoutSupplier };
  }
}
