/**
 * Repositorios falsos de pedidos y entregas para los specs (sin BD).
 * El nombre termina en `-spec.ts`: jest no lo trata como suite y el build lo excluye.
 */
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { ApplicationRepository } from '../../../../identity/domain/repositories/application.repository';
import type { ProduccionConfigRepository } from '../../../domain/repositories/produccion-config.repository';
import type {
  FurnitureCostingInputs,
  ProduccionFurnitureCostingRepository,
} from '../../../domain/repositories/produccion-furniture-costing.repository';
import type {
  ProduccionCustomFurnitureWrite,
  ProduccionDeliveryLineWrite,
  ProduccionDeliveryListQuery,
  ProduccionDeliveryRecord,
  ProduccionDeliveryRepository,
  ProduccionDeliveryWrite,
  ProduccionMarkDeliveredInput,
  ProduccionOrderHeaderWrite,
  ProduccionOrderLineCostWrite,
  ProduccionOrderLinePatch,
  ProduccionOrderLineSnapshot,
  ProduccionOrderLineRecord,
  ProduccionOrderLineWrite,
  ProduccionOrderListQuery,
  ProduccionOrderPaymentPatch,
  ProduccionOrderPaymentRecord,
  ProduccionOrderPaymentWrite,
  ProduccionOrderRecord,
  ProduccionOrderRepository,
  ProduccionOrderStatus,
  ProduccionRequirementMaterial,
  ProduccionWorkOrderMaterialPlan,
} from '../../../domain/repositories/produccion-sales.repository';
import {
  DELIVERY_NOT_SCHEDULED_MESSAGE,
  netPaid,
  ORDER_CANCELLED_PAYMENT_MESSAGE,
  ORDER_CHANGED_MESSAGE,
  ORDER_NOT_PENDING_MESSAGE,
  PAYMENT_VOID_MESSAGE,
  refundExceedsMessage,
} from '../../../domain/sales/order-rules';
import { limaTodayIso } from '../../../domain/sales/quotation-rules';
import { ProduccionOrdersSupport } from './produccion-orders.support';

export const YEAR = Number(limaTodayIso().slice(0, 4));

export type FakeFurniture = {
  id: string;
  code: string;
  name: string;
  isCustom: boolean;
  originQuotationId: string | null;
  customClientName: string | null;
  category: string;
  widthCm: number | null;
  depthCm: number | null;
  heightCm: number | null;
  finishedStockQty: number;
  finishedStockAvgCost: number;
  bom: {
    materialId: string | null;
    materialName: string;
    unit: string;
    quantity: number;
    unitCost: number;
    wastePercent?: number | null;
  }[];
  labor: { hours: number; hourlyRate: number }[];
  extras: { amount: number }[];
};

export function orderRecord(
  over: Partial<ProduccionOrderRecord> = {},
): ProduccionOrderRecord {
  return {
    id: 'o1',
    applicationId: 'app1',
    code: `PED-${YEAR}-QUISPE-0001`,
    legacyCode: null,
    status: 'PENDING',
    clientId: 'c1',
    clientName: 'Juan Quispe Mamani',
    quotationId: null,
    quotationCode: null,
    workOrderId: null,
    workOrderCode: null,
    workOrderStatus: null,
    workOrderProgressPercent: null,
    currency: 'PEN',
    exchangeRate: null,
    discountAmount: 0,
    igvEnabled: false,
    igvPercent: 18,
    depositPercent: 50,
    promisedDeliveryAt: null,
    orderedAt: new Date().toISOString(),
    notes: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    lines: [],
    payments: [],
    deliveryLines: [],
    ...over,
  };
}

export function orderLine(
  over: Partial<ProduccionOrderLineRecord> = {},
): ProduccionOrderLineRecord {
  return {
    id: 'ol1',
    kind: 'CATALOG',
    furnitureId: 'cat1',
    furnitureCode: 'MUE-COMEDOR-0001',
    furnitureName: 'Mesa comedor',
    furnitureIsCustom: false,
    description: 'Mesa comedor',
    dimensionsText: null,
    quantity: 2,
    unitPrice: 1000,
    discountPercent: null,
    utilityPercent: null,
    notes: null,
    sortOrder: 0,
    estMaterialsUnitCost: null,
    estLaborUnitCost: null,
    estExtrasUnitCost: null,
    estimatedUnitCost: null,
    estimateBackfilled: false,
    fromStock: false,
    actualUnitCost: null,
    ...over,
  };
}

export function payment(
  over: Partial<ProduccionOrderPaymentRecord> = {},
): ProduccionOrderPaymentRecord {
  return {
    id: 'p1',
    orderId: 'o1',
    kind: 'DEPOSIT',
    amount: 100,
    currency: 'PEN',
    paidAt: new Date().toISOString(),
    methodCode: null,
    reference: null,
    archivoId: null,
    notes: null,
    status: 'PAID',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...over,
  };
}

export class FakeOrderRepo implements ProduccionOrderRepository {
  orders = new Map<string, ProduccionOrderRecord>();
  furniture = new Map<string, FakeFurniture>();
  materials = new Map<string, ProduccionRequirementMaterial>();
  committed = new Map<string, number>();
  committedCalls: { ids: string[]; exclude: string | null }[] = [];
  /** Lo asigna FakeDeliveryRepo: cancelar el pedido cancela sus entregas programadas. */
  deliveriesRepo?: FakeDeliveryRepo;
  workOrderPlans = new Map<string, ProduccionWorkOrderMaterialPlan>();
  customCreated: ProduccionCustomFurnitureWrite[] = [];
  lastList?: ProduccionOrderListQuery;
  private seq = 0;

  id(prefix: string) {
    this.seq += 1;
    return `${prefix}${this.seq}`;
  }

  put(o: ProduccionOrderRecord) {
    this.orders.set(o.id, o);
    return o;
  }

  private get(id: string) {
    const o = this.orders.get(id);
    if (!o) throw new Error(`order ${id} not found`);
    return o;
  }

  list(query: ProduccionOrderListQuery) {
    this.lastList = query;
    const data = [...this.orders.values()];
    return Promise.resolve({ data, total: data.length });
  }

  findRecord(id: string) {
    const o = this.orders.get(id);
    return Promise.resolve(o ? structuredClone(o) : null);
  }

  findClient(_appId: string, clientId: string) {
    return Promise.resolve(
      clientId === 'c1'
        ? {
            id: 'c1',
            fullName: 'Juan Quispe Mamani',
            documentNumber: '12345678',
            legalRepresentativeName: null,
          }
        : null,
    );
  }

  findFurniture(_appId: string, furnitureId: string) {
    const f = this.furniture.get(furnitureId);
    return Promise.resolve(
      f
        ? {
            id: f.id,
            code: f.code,
            name: f.name,
            isCustom: f.isCustom,
            widthCm: f.widthCm,
            depthCm: f.depthCm,
            heightCm: f.heightCm,
            finishedStockQty: f.finishedStockQty,
            finishedStockAvgCost: f.finishedStockAvgCost,
          }
        : null,
    );
  }

  orderCodeExists(_a: string, code: string) {
    return Promise.resolve(
      [...this.orders.values()].some((o) => o.code === code),
    );
  }

  furnitureCodeExists(_a: string, code: string) {
    return Promise.resolve(
      [...this.furniture.values()].some((f) => f.code === code),
    );
  }

  create(
    applicationId: string,
    data: ProduccionOrderHeaderWrite & { code: string },
  ) {
    const id = this.id('o');
    this.put(
      orderRecord({
        id,
        applicationId,
        code: data.code,
        clientId: data.clientId,
        currency: data.currency,
        exchangeRate: data.exchangeRate,
        discountAmount: data.discountAmount,
        igvEnabled: data.igvEnabled,
        igvPercent: data.igvPercent,
        depositPercent: data.depositPercent,
        promisedDeliveryAt: data.promisedDeliveryAt,
        orderedAt: data.orderedAt,
        notes: data.notes,
      }),
    );
    return Promise.resolve(id);
  }

  updateHeader(
    id: string,
    patch: Partial<ProduccionOrderHeaderWrite>,
    allowed: ProduccionOrderStatus[],
  ) {
    const o = this.get(id);
    if (!allowed.includes(o.status))
      throw new ConflictException(ORDER_NOT_PENDING_MESSAGE);
    Object.assign(o, patch);
    return Promise.resolve();
  }

  private pending(id: string) {
    const o = this.get(id);
    if (o.status !== 'PENDING')
      throw new ConflictException(ORDER_NOT_PENDING_MESSAGE);
    return o;
  }

  addLine(
    orderId: string,
    line: ProduccionOrderLineWrite,
    custom?: ProduccionCustomFurnitureWrite,
  ) {
    const o = this.pending(orderId);
    let furnitureId = line.furnitureId;
    if (custom) {
      furnitureId = this.id('f');
      this.customCreated.push(custom);
      this.furniture.set(furnitureId, {
        id: furnitureId,
        code: custom.code,
        name: custom.name,
        isCustom: true,
        originQuotationId: null,
        customClientName: custom.customClientName,
        category: custom.category,
        widthCm: custom.widthCm,
        depthCm: custom.depthCm,
        heightCm: custom.heightCm,
        finishedStockQty: 0,
        finishedStockAvgCost: 0,
        bom: [],
        labor: [],
        extras: [],
      });
    }
    const f = this.furniture.get(furnitureId!)!;
    const id = this.id('ol');
    o.lines.push(
      orderLine({
        ...line,
        id,
        furnitureId: f.id,
        furnitureCode: f.code,
        furnitureName: f.name,
        furnitureIsCustom: f.isCustom,
      }),
    );
    return Promise.resolve(id);
  }

  updateLine(orderId: string, lineId: string, patch: ProduccionOrderLinePatch) {
    const o = this.pending(orderId);
    const l = o.lines.find((x) => x.id === lineId)!;
    const { resetCosts, ...rest } = patch;
    if (resetCosts)
      Object.assign(l, {
        estMaterialsUnitCost: null,
        estLaborUnitCost: null,
        estExtrasUnitCost: null,
        estimatedUnitCost: null,
        estimateBackfilled: false,
        actualUnitCost: null,
      });
    const f = rest.furnitureId ? this.furniture.get(rest.furnitureId) : null;
    if (f)
      Object.assign(l, {
        furnitureCode: f.code,
        furnitureName: f.name,
        furnitureIsCustom: f.isCustom,
      });
    Object.assign(
      l,
      Object.fromEntries(
        Object.entries(rest).filter(([, v]) => v !== undefined),
      ),
    );
    return Promise.resolve();
  }

  deleteLine(orderId: string, lineId: string) {
    const o = this.pending(orderId);
    o.lines = o.lines.filter((l) => l.id !== lineId);
    return Promise.resolve();
  }

  confirm(
    id: string,
    input: {
      lines: ProduccionOrderLineCostWrite[];
      snapshot: ProduccionOrderLineSnapshot[];
    },
  ) {
    const o = this.pending(id);
    if (o.lines.length !== input.snapshot.length)
      throw new ConflictException(ORDER_CHANGED_MESSAGE);
    for (const c of input.lines) {
      const l = o.lines.find((x) => x.id === c.lineId)!;
      if (c.estimate) {
        l.estMaterialsUnitCost = c.estimate.materials;
        l.estLaborUnitCost = c.estimate.labor;
        l.estExtrasUnitCost = c.estimate.extras;
        l.estimatedUnitCost = c.estimate.total;
      }
      if (c.actualUnitCost !== undefined) l.actualUnitCost = c.actualUnitCost;
    }
    o.status = 'CONFIRMED';
    return Promise.resolve();
  }

  cancel(id: string, input: { notes: string | null }) {
    const o = this.get(id);
    if (o.status === 'DELIVERED' || o.status === 'CANCELLED')
      throw new ConflictException('no cancelable');
    o.status = 'CANCELLED';
    o.notes = input.notes;
    let cancelledDeliveries = 0;
    for (const d of this.deliveriesRepo?.deliveries.values() ?? []) {
      if (d.orderId === id && d.status === 'SCHEDULED') {
        d.status = 'CANCELLED';
        cancelledDeliveries += 1;
      }
    }
    for (const dl of o.deliveryLines)
      if (dl.status === 'SCHEDULED') dl.status = 'CANCELLED';
    return Promise.resolve({ cancelledDeliveries });
  }

  markReady(id: string) {
    this.get(id).status = 'READY';
    return Promise.resolve();
  }

  delete(id: string) {
    this.orders.delete(id);
    return Promise.resolve();
  }

  addPayment(orderId: string, p: ProduccionOrderPaymentWrite) {
    const o = this.get(orderId);
    if (o.status === 'CANCELLED' && p.kind !== 'REFUND')
      throw new ConflictException(ORDER_CANCELLED_PAYMENT_MESSAGE);
    if (p.kind === 'REFUND' && p.amount > netPaid(o.payments))
      throw new BadRequestException(
        refundExceedsMessage(o.currency, netPaid(o.payments)),
      );
    const id = this.id('p');
    o.payments.push(payment({ ...p, id, orderId, status: 'PAID' }));
    return Promise.resolve(id);
  }

  updatePayment(
    orderId: string,
    paymentId: string,
    patch: ProduccionOrderPaymentPatch,
  ) {
    const p = this.get(orderId).payments.find((x) => x.id === paymentId)!;
    Object.assign(p, patch);
    return Promise.resolve();
  }

  voidPayment(
    orderId: string,
    paymentId: string,
    input: { notes: string | null },
  ) {
    const p = this.get(orderId).payments.find((x) => x.id === paymentId)!;
    if (p.status !== 'PAID') throw new ConflictException(PAYMENT_VOID_MESSAGE);
    p.status = 'VOID';
    p.notes = input.notes;
    return Promise.resolve();
  }

  findWorkOrderMaterialPlan(workOrderId: string) {
    return Promise.resolve(
      this.workOrderPlans.get(workOrderId) ?? { lines: [], consumptions: [] },
    );
  }

  findMaterials(_a: string, ids: string[]) {
    return Promise.resolve(
      ids.flatMap((id) =>
        this.materials.has(id) ? [this.materials.get(id)!] : [],
      ),
    );
  }

  committedByMaterial(ids: string[], exclude: string | null) {
    this.committedCalls.push({ ids, exclude });
    return Promise.resolve(
      new Map(ids.map((id) => [id, this.committed.get(id) ?? 0])),
    );
  }
}

export class FakeDeliveryRepo implements ProduccionDeliveryRepository {
  deliveries = new Map<string, ProduccionDeliveryRecord>();
  lastList?: ProduccionDeliveryListQuery;
  markedDelivered: { id: string; input: ProduccionMarkDeliveredInput }[] = [];
  private seq = 0;

  constructor(private readonly orders: FakeOrderRepo) {
    orders.deliveriesRepo = this;
  }

  /** Sincroniza las líneas de entrega en el registro del pedido (como haría la BD). */
  private syncOrder(orderId: string) {
    const o = this.orders.orders.get(orderId);
    if (!o) return;
    o.deliveryLines = [...this.deliveries.values()]
      .filter((d) => d.orderId === orderId)
      .flatMap((d) =>
        d.lines.map((l) => ({
          deliveryId: d.id,
          orderLineId: l.orderLineId,
          quantity: l.quantity,
          status: d.status,
        })),
      );
  }

  private linesFor(orderId: string, lines: ProduccionDeliveryLineWrite[]) {
    const o = this.orders.orders.get(orderId)!;
    return lines.map((l) => {
      const ol = o.lines.find((x) => x.id === l.orderLineId)!;
      this.seq += 1;
      return {
        id: `dl${this.seq}`,
        orderLineId: l.orderLineId,
        furnitureId: ol.furnitureId,
        furnitureCode: ol.furnitureCode,
        furnitureName: ol.furnitureName,
        description: ol.description,
        fromStock: ol.fromStock,
        quantity: l.quantity,
      };
    });
  }

  list(query: ProduccionDeliveryListQuery) {
    this.lastList = query;
    const data = [...this.deliveries.values()];
    return Promise.resolve({ data, total: data.length });
  }

  findRecord(id: string) {
    const d = this.deliveries.get(id);
    return Promise.resolve(d ? structuredClone(d) : null);
  }

  deliveryCodeExists(_a: string, code: string) {
    return Promise.resolve(
      [...this.deliveries.values()].some((d) => d.code === code),
    );
  }

  finishedStock(ids: string[]) {
    return Promise.resolve(
      new Map(
        ids.map((id) => [
          id,
          this.orders.furniture.get(id)?.finishedStockQty ?? 0,
        ]),
      ),
    );
  }

  create(
    applicationId: string,
    data: ProduccionDeliveryWrite & {
      orderId: string;
      code: string;
      lines: ProduccionDeliveryLineWrite[];
    },
  ) {
    const o = this.orders.orders.get(data.orderId)!;
    this.seq += 1;
    const id = `d${this.seq}`;
    this.deliveries.set(id, {
      id,
      applicationId,
      code: data.code,
      legacyCode: null,
      status: 'SCHEDULED',
      orderId: o.id,
      orderCode: o.code,
      orderStatus: o.status,
      clientId: o.clientId,
      clientName: o.clientName,
      deliveryType: data.deliveryType,
      scheduledAt: data.scheduledAt,
      deliveredAt: null,
      address: data.address,
      contactPhone: data.contactPhone,
      recipientName: data.recipientName,
      deliveryCost: data.deliveryCost,
      currency: o.currency,
      signedGuideArchivoId: null,
      balanceOverrideReason: null,
      notes: data.notes,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      lines: this.linesFor(o.id, data.lines),
    });
    this.syncOrder(o.id);
    return Promise.resolve(id);
  }

  update(
    id: string,
    patch: Partial<ProduccionDeliveryWrite>,
    lines?: ProduccionDeliveryLineWrite[],
  ) {
    const d = this.deliveries.get(id)!;
    if (d.status !== 'SCHEDULED')
      throw new ConflictException(DELIVERY_NOT_SCHEDULED_MESSAGE);
    Object.assign(d, patch);
    if (lines) d.lines = this.linesFor(d.orderId, lines);
    this.syncOrder(d.orderId);
    return Promise.resolve();
  }

  markDelivered(id: string, input: ProduccionMarkDeliveredInput) {
    const d = this.deliveries.get(id)!;
    if (d.status !== 'SCHEDULED')
      throw new ConflictException(DELIVERY_NOT_SCHEDULED_MESSAGE);
    for (const s of input.stockDecrements) {
      const f = this.orders.furniture.get(s.furnitureId)!;
      if (f.finishedStockQty < s.quantity)
        throw new ConflictException(
          `Stock terminado insuficiente de ${f.name}`,
        );
      f.finishedStockQty -= s.quantity;
    }
    d.status = 'DELIVERED';
    d.deliveredAt = input.deliveredAt.toISOString();
    d.signedGuideArchivoId = input.signedGuideArchivoId;
    d.balanceOverrideReason = input.balanceOverrideReason;
    if (input.completeOrder)
      this.orders.orders.get(d.orderId)!.status = 'DELIVERED';
    this.markedDelivered.push({ id, input });
    this.syncOrder(d.orderId);
    return Promise.resolve();
  }

  cancel(id: string) {
    const d = this.deliveries.get(id)!;
    if (d.status !== 'SCHEDULED')
      throw new ConflictException(DELIVERY_NOT_SCHEDULED_MESSAGE);
    d.status = 'CANCELLED';
    this.syncOrder(d.orderId);
    return Promise.resolve();
  }

  setSignedGuide(id: string, archivoId: string | null) {
    this.deliveries.get(id)!.signedGuideArchivoId = archivoId;
    return Promise.resolve();
  }

  delete(id: string) {
    const d = this.deliveries.get(id)!;
    this.deliveries.delete(id);
    this.syncOrder(d.orderId);
    return Promise.resolve();
  }
}

export function costingFor(repo: FakeOrderRepo) {
  const calls = { many: 0 };
  const single = (
    furnitureId: string,
  ): Promise<FurnitureCostingInputs | null> => {
    const f = repo.furniture.get(furnitureId);
    if (!f) return Promise.resolve(null);
    return Promise.resolve(buildInputs(furnitureId, f));
  };
  return Object.assign(
    {
      getCostingInputs: single,
      getCostingInputsMany: async (ids: string[]) => {
        calls.many += 1;
        const out = new Map<string, FurnitureCostingInputs>();
        for (const id of ids) {
          const i = await single(id);
          if (i) out.set(id, i);
        }
        return out;
      },
    },
    { calls },
  ) as unknown as ProduccionFurnitureCostingRepository & {
    calls: { many: number };
  };
}

function buildInputs(
  furnitureId: string,
  f: FakeFurniture,
): FurnitureCostingInputs {
  return {
    furnitureId,
    settings: {
      baseCurrency: 'PEN',
      defaultUtilityPercent: 30,
      woodWastePercent: 10,
    },
    bom: f.bom.map((b, i) => ({
      id: `b${i}`,
      materialId: b.materialId,
      materialName: b.materialName,
      unit: b.unit,
      quantity: b.quantity,
      wastePercent: b.wastePercent ?? null,
      unitCost: b.unitCost,
      material: b.materialId
        ? {
            avgUnitCost: b.unitCost,
            unitCost: b.unitCost,
            categoryAppliesWaste: false,
          }
        : null,
    })),
    labor: f.labor,
    extras: f.extras,
  };
}

export function setupOrders(opts: { baseCurrency?: string } = {}) {
  const repo = new FakeOrderRepo();
  const applications = {
    findBySlug: () => Promise.resolve({ id: 'app1' }),
  } as unknown as ApplicationRepository;
  const series: Record<string, number> = {};
  const config = {
    ensureDefaults: () => Promise.resolve(),
    getSettings: () =>
      Promise.resolve({
        igvPercent: 18,
        woodWastePercent: 10,
        quotationValidDays: 15,
        baseCurrency: opts.baseCurrency ?? 'PEN',
        defaultQuoteCurrency: 'PEN',
        defaultUtilityPercent: 30,
        defaultDepositPercent: 50,
        defaultLeadTimeDays: 20,
        pricesIncludeIgv: false,
      }),
    listNumberingSeries: () =>
      Promise.resolve([
        { seriesKey: 'ORDER', prefix: 'PED' },
        { seriesKey: 'DELIVERY', prefix: 'ENT' },
        { seriesKey: 'FURNITURE', prefix: 'MUE' },
      ]),
    listPaymentMethods: () =>
      Promise.resolve([
        {
          id: 'pm1',
          code: 'TRANSFER',
          label: 'Transferencia',
          sortOrder: 0,
          isActive: true,
        },
        {
          id: 'pm2',
          code: 'CASH',
          label: 'Efectivo',
          sortOrder: 1,
          isActive: true,
        },
      ]),
    listProductionStages: () => Promise.resolve([]),
    allocateNextNumber: (_a: string, key: string) => {
      series[key] = (series[key] ?? 0) + 1;
      return Promise.resolve(series[key]);
    },
  } as unknown as ProduccionConfigRepository;
  const costing = costingFor(repo);
  const support = new ProduccionOrdersSupport(
    repo,
    costing,
    applications,
    config,
  );
  // Mueble de catálogo: 350 (tablero) + 130 (MO) + 20 (extras) = 500; 3 en stock terminado a 420.
  repo.furniture.set('cat1', {
    id: 'cat1',
    code: 'MUE-COMEDOR-0001',
    name: 'Mesa comedor',
    isCustom: false,
    originQuotationId: null,
    customClientName: null,
    category: 'comedor',
    widthCm: 180,
    depthCm: 90,
    heightCm: 75,
    finishedStockQty: 3,
    finishedStockAvgCost: 420,
    bom: [
      {
        materialId: 'm1',
        materialName: 'Tablero',
        unit: 'plancha',
        quantity: 1,
        unitCost: 350,
      },
    ],
    labor: [{ hours: 10, hourlyRate: 13 }],
    extras: [{ amount: 20 }],
  });
  return { repo, support, series, config, costing, applications };
}
