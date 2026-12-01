import { BadRequestException } from '@nestjs/common';
import type { ApplicationRepository } from '../../../../identity/domain/repositories/application.repository';
import type {
  AnalyticsActivityItem,
  AnalyticsDeliveryRow,
  AnalyticsMaterialNeeds,
  AnalyticsMaterialRow,
  AnalyticsPaymentRow,
  AnalyticsProfitabilityOrderRow,
  AnalyticsPurchaseOrderRow,
  AnalyticsQuotationEvent,
  AnalyticsQuotationRow,
  AnalyticsReceiptRow,
  AnalyticsReceivableOrderRow,
  AnalyticsStageRow,
  AnalyticsWorkOrderRow,
  ProduccionAnalyticsRepository,
} from '../../../domain/repositories/produccion-analytics.repository';
import type { ProduccionConfigRepository } from '../../../domain/repositories/produccion-config.repository';
import type { ReportPeriod } from '../../../domain/reports/report-period';
import { GetProduccionDashboardUseCase } from './produccion-dashboard.use-case';
import { ProduccionReportsSupport } from './produccion-reports.support';
import {
  GetProduccionCollectionsReportUseCase,
  GetProduccionInventoryReportUseCase,
  GetProduccionProductionReportUseCase,
  GetProduccionProfitabilityReportUseCase,
  GetProduccionPurchasesReportUseCase,
  GetProduccionSalesReportUseCase,
} from './produccion-reports.use-cases';
import {
  GetProduccionMaterialStatsUseCase,
  GetProduccionOrderStatsUseCase,
  GetProduccionPurchaseOrderStatsUseCase,
  GetProduccionQuotationStatsUseCase,
} from './produccion-stats.use-cases';

/** «Hoy» de los specs: martes 2026-11-24 (Lima). */
const NOW = new Date('2026-11-24T15:00:00.000Z');

class FakeAnalyticsRepo implements ProduccionAnalyticsRepository {
  quotations: AnalyticsQuotationRow[] = [];
  receivables: AnalyticsReceivableOrderRow[] = [];
  profitability: AnalyticsProfitabilityOrderRow[] = [];
  payments: AnalyticsPaymentRow[] = [];
  completed: AnalyticsWorkOrderRow[] = [];
  stages: AnalyticsStageRow[] = [];
  open: AnalyticsWorkOrderRow[] = [];
  needs: AnalyticsMaterialNeeds = { lines: [], consumptions: [] };
  materialRows: AnalyticsMaterialRow[] = [];
  consumption: { materialId: string; quantity: number; totalCost: number }[] =
    [];
  receipts: AnalyticsReceiptRow[] = [];
  pos: AnalyticsPurchaseOrderRow[] = [];
  deliveries: AnalyticsDeliveryRow[] = [];
  activity: AnalyticsActivityItem[] = [];
  lastPeriod?: ReportPeriod;

  quotationsWithEvents(
    _app: string,
    period: ReportPeriod,
    events: AnalyticsQuotationEvent[],
  ) {
    this.lastPeriod = period;
    // El repositorio real filtra por rango amplio; el caso de uso afina por día Lima.
    return Promise.resolve(
      this.quotations.filter(
        (q) =>
          (events.includes('sent') && q.sentAt) ||
          (events.includes('accepted') && q.acceptedAt) ||
          (events.includes('rejected') && q.rejectedAt),
      ),
    );
  }
  openQuotations() {
    return Promise.resolve(
      this.quotations.filter(
        (q) => q.status === 'DRAFT' || q.status === 'SENT',
      ),
    );
  }
  receivableOrders() {
    return Promise.resolve(this.receivables);
  }
  profitabilityOrders(_a: string, period: ReportPeriod) {
    this.lastPeriod = period;
    return Promise.resolve(this.profitability);
  }
  paidPayments() {
    return Promise.resolve(this.payments);
  }
  completedWorkOrders() {
    return Promise.resolve(this.completed);
  }
  completedStages() {
    return Promise.resolve(this.stages);
  }
  openWorkOrders() {
    return Promise.resolve(this.open);
  }
  openWorkOrderMaterialNeeds() {
    return Promise.resolve(this.needs);
  }
  materials() {
    return Promise.resolve(this.materialRows);
  }
  workOrderConsumptionByMaterial() {
    return Promise.resolve(this.consumption);
  }
  purchaseReceipts() {
    return Promise.resolve(this.receipts);
  }
  purchaseOrders(_a: string, f: { ids?: string[]; statuses?: string[] }) {
    return Promise.resolve(
      this.pos.filter(
        (p) =>
          (!f.ids || f.ids.includes(p.id)) &&
          (!f.statuses || f.statuses.includes(p.status)),
      ),
    );
  }
  purchaseOrderStatusCounts() {
    const m = new Map<string, number>();
    for (const p of this.pos) m.set(p.status, (m.get(p.status) ?? 0) + 1);
    return Promise.resolve(
      [...m.entries()].map(([status, count]) => ({ status, count })),
    );
  }
  scheduledDeliveriesUntil() {
    return Promise.resolve(this.deliveries);
  }
  recentActivity(_a: string, take: number) {
    return Promise.resolve(this.activity.slice(0, take));
  }
}

function setup(baseCurrency = 'PEN') {
  const repo = new FakeAnalyticsRepo();
  const config = {
    ensureDefaults: () => Promise.resolve(),
    getSettings: () => Promise.resolve({ baseCurrency, igvPercent: 18 }),
    listProductionStages: () =>
      Promise.resolve([
        { stageKey: 'corte', label: 'Corte', sortOrder: 1, isActive: true },
        {
          stageKey: 'ensamble',
          label: 'Ensamble',
          sortOrder: 2,
          isActive: true,
        },
      ]),
  } as unknown as ProduccionConfigRepository;
  const applications = {
    findBySlug: () => Promise.resolve({ id: 'app1' }),
  } as unknown as ApplicationRepository;
  const support = new ProduccionReportsSupport(repo, config, applications);
  support.now = () => NOW;
  return { repo, support };
}

function quotation(
  p: Partial<AnalyticsQuotationRow> & { id: string },
): AnalyticsQuotationRow {
  return {
    code: `COT-${p.id}`,
    status: 'SENT',
    clientId: 'c1',
    clientName: 'Ana Quispe',
    currency: 'PEN',
    exchangeRate: null,
    discountAmount: 0,
    igvEnabled: false,
    igvPercent: 18,
    validUntil: null,
    sentAt: null,
    acceptedAt: null,
    rejectedAt: null,
    rejectionReason: null,
    createdAt: '2026-01-01T15:00:00.000Z',
    lines: [
      {
        furnitureId: 'f1',
        furnitureCode: 'MUE-COMEDOR-0001',
        furnitureName: 'Mesa',
        furnitureCategory: 'Comedor',
        furnitureIsCustom: false,
        quantity: 1,
        unitPrice: 100,
        discountPercent: null,
      },
    ],
    ...p,
  };
}

function receivable(
  p: Partial<AnalyticsReceivableOrderRow> & { id: string },
): AnalyticsReceivableOrderRow {
  return {
    code: `PED-${p.id}`,
    status: 'CONFIRMED',
    clientId: 'c1',
    clientName: 'Ana Quispe',
    currency: 'PEN',
    exchangeRate: null,
    discountAmount: 0,
    igvEnabled: false,
    igvPercent: 18,
    orderedAt: '2026-11-01T00:00:00.000Z',
    promisedDeliveryAt: null,
    lines: [{ quantity: 1, unitPrice: 1000, discountPercent: null }],
    payments: [],
    ...p,
  };
}

async function rejectWith(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return e as Error;
  }
  throw new Error('se esperaba un error');
}

describe('periodo de reportes', () => {
  it('valida AAAA-MM-DD y desde ≤ hasta (400)', async () => {
    const { support } = setup();
    const uc = new GetProduccionSalesReportUseCase(support);
    expect(
      await rejectWith(uc.execute('2026-13-01', '2026-12-01')),
    ).toBeInstanceOf(BadRequestException);
    expect(
      await rejectWith(uc.execute('2026-12-01', '2026-11-01')),
    ).toBeInstanceOf(BadRequestException);
  });
  it('por defecto: últimos 12 meses hasta hoy (Lima)', async () => {
    const { support, repo } = setup();
    const r = await new GetProduccionSalesReportUseCase(support).execute();
    expect(r.period).toEqual({ from: '2025-12-01', to: '2026-11-24' });
    expect(repo.lastPeriod).toEqual(r.period);
  });
});

describe('GET /produccion-reports/sales', () => {
  it('agrupa por moneda (nunca suma PEN con USD) y excluye reemplazadas de la tasa', async () => {
    const { support, repo } = setup();
    repo.quotations = [
      quotation({
        id: 'q1',
        igvEnabled: true,
        sentAt: '2026-10-05T15:00:00.000Z',
        acceptedAt: '2026-10-10T15:00:00.000Z',
        status: 'ACCEPTED',
      }),
      quotation({
        id: 'q2',
        currency: 'USD',
        exchangeRate: 3.75,
        sentAt: '2026-10-06T15:00:00.000Z',
        acceptedAt: '2026-11-02T15:00:00.000Z',
        status: 'ACCEPTED',
        clientId: 'c2',
        clientName: 'Luis Rojas',
      }),
      quotation({
        id: 'q3',
        sentAt: '2026-10-07T15:00:00.000Z',
        rejectedAt: '2026-10-20T15:00:00.000Z',
        status: 'REJECTED',
        rejectionReason: 'Precio alto',
      }),
      quotation({
        id: 'q4',
        sentAt: '2026-10-08T15:00:00.000Z',
        rejectedAt: '2026-10-10T15:00:00.000Z',
        status: 'REJECTED',
        rejectionReason: 'Reemplazada por COT-q1',
      }),
      // Enviada fuera del periodo pedido.
      quotation({ id: 'q5', sentAt: '2026-09-30T15:00:00.000Z' }),
    ];
    const r = await new GetProduccionSalesReportUseCase(support).execute(
      '2026-10-01',
      '2026-11-30',
    );
    expect(r.quoted).toEqual({
      count: 3,
      byCurrency: [
        { currency: 'PEN', amount: 200 },
        { currency: 'USD', amount: 100 },
      ],
    });
    expect(r.accepted).toEqual({
      count: 2,
      byCurrency: [
        { currency: 'PEN', amount: 100 },
        { currency: 'USD', amount: 100 },
      ],
    });
    expect(r.rejected.count).toBe(1);
    expect(r.acceptanceRate).toBe(66.67);
    expect(r.monthly).toEqual([
      {
        month: '2026-10',
        quotedCount: 3,
        acceptedCount: 1,
        quotedByCurrency: [
          { currency: 'PEN', amount: 200 },
          { currency: 'USD', amount: 100 },
        ],
        acceptedByCurrency: [{ currency: 'PEN', amount: 100 }],
      },
      {
        month: '2026-11',
        quotedCount: 0,
        acceptedCount: 1,
        quotedByCurrency: [],
        acceptedByCurrency: [{ currency: 'USD', amount: 100 }],
      },
    ]);
    expect(
      r.byClient.map((c) => [c.clientName, c.acceptedCount, c.quotedCount]),
    ).toEqual([
      ['Ana Quispe', 1, 2],
      ['Luis Rojas', 1, 1],
    ]);
    expect(r.byCategory).toEqual([
      {
        category: 'Comedor',
        quantity: 2,
        linesCount: 2,
        acceptedByCurrency: [
          { currency: 'PEN', amount: 100 },
          { currency: 'USD', amount: 100 },
        ],
      },
    ]);
  });
});

function profitabilityFixture(): AnalyticsProfitabilityOrderRow {
  const line = {
    furnitureCategory: 'Comedor',
    furnitureIsCustom: false,
    discountPercent: null,
    estimateBackfilled: false,
  };
  return {
    id: 'o1',
    code: 'PED-2026-QUISPE-0001',
    status: 'DELIVERED',
    clientName: 'Ana Quispe',
    currency: 'USD',
    exchangeRate: 3.75,
    discountAmount: 0,
    igvEnabled: true,
    igvPercent: 18,
    updatedAt: '2026-11-21T15:00:00.000Z',
    workOrderCompletedAt: '2026-11-15T15:00:00.000Z',
    lines: [
      {
        ...line,
        id: 'l1',
        furnitureId: 'f1',
        furnitureCode: 'MUE-COMEDOR-0001',
        furnitureName: 'Mesa',
        quantity: 1,
        unitPrice: 700,
        fromStock: false,
        actualUnitCost: null,
        estimatedUnitCost: 2400,
        estimateBackfilled: true,
      },
      {
        ...line,
        id: 'l2',
        furnitureId: 'f2',
        furnitureCode: 'MUE-COMEDOR-0002',
        furnitureName: 'Silla',
        quantity: 1,
        unitPrice: 300,
        fromStock: true,
        actualUnitCost: 300,
        estimatedUnitCost: 280,
      },
    ],
    deliveries: [
      {
        status: 'DELIVERED',
        deliveredAt: '2026-11-20T15:00:00.000Z',
        deliveryCost: 50,
      },
      { status: 'CANCELLED', deliveredAt: null, deliveryCost: 999 },
    ],
    workOrders: [
      {
        id: 'w1',
        code: 'OT-2026-QUISPE-0001',
        owners: [{ orderId: 'o1', net: 700, quantity: 1 }],
        // 10 × 150 + 50 h × 20 = 2500
        consumptions: [{ quantity: 10, unitCost: 150 }],
        laborLogs: [{ hours: 50, hourlyRate: 20 }],
        expenses: [],
      },
    ],
  };
}

describe('GET /produccion-reports/profitability', () => {
  it('costo_real_pedido en base: 3750 − 2987.5 = 762.5 (20.33 %), marca estimateBackfilled', async () => {
    const { support, repo } = setup();
    repo.profitability = [profitabilityFixture()];
    const r = await new GetProduccionProfitabilityReportUseCase(
      support,
    ).execute('2026-11-01', '2026-11-30');
    expect(r.baseCurrency).toBe('PEN');
    expect(r.orders).toHaveLength(1);
    expect(r.orders[0]).toMatchObject({
      orderId: 'o1',
      completedDay: '2026-11-20',
      currency: 'USD',
      subtotal: 1000,
      revenueBase: 3750,
      estimatedCost: 2680,
      workOrdersCost: 2500,
      fromStockCost: 300,
      deliveryCostBase: 187.5,
      realCost: 2987.5,
      realProfit: 762.5,
      marginPercent: 20.33,
      estimateBackfilled: true,
      missingRate: false,
    });
    expect(r.totals).toMatchObject({
      ordersCount: 1,
      revenueBase: 3750,
      realCost: 2987.5,
      realProfit: 762.5,
      marginPercent: 20.33,
    });
    // Por mueble: ingreso 2625 / 1125; entrega 131.25 / 56.25.
    expect(r.byFurniture).toEqual([
      expect.objectContaining({
        furnitureId: 'f1',
        revenueBase: 2625,
        realCost: 2631.25,
        realProfit: -6.25,
      }),
      expect.objectContaining({
        furnitureId: 'f2',
        revenueBase: 1125,
        realCost: 356.25,
        realProfit: 768.75,
      }),
    ]);
  });
  it('excluye pedidos terminados fuera del periodo y no convierte sin TC', async () => {
    const { support, repo } = setup();
    const outside = { ...profitabilityFixture(), id: 'o2' };
    outside.deliveries = [
      {
        status: 'DELIVERED',
        deliveredAt: '2026-10-31T15:00:00.000Z',
        deliveryCost: 0,
      },
    ];
    const noRate = { ...profitabilityFixture(), id: 'o3', exchangeRate: null };
    repo.profitability = [outside, noRate];
    const r = await new GetProduccionProfitabilityReportUseCase(
      support,
    ).execute('2026-11-01', '2026-11-30');
    expect(
      r.orders.map((o) => [o.orderId, o.missingRate, o.revenueBase]),
    ).toEqual([['o3', true, null]]);
    expect(r.totals).toMatchObject({
      ordersCount: 0,
      excludedMissingRate: 1,
      revenueBase: 0,
    });
    expect(r.byFurniture).toEqual([]);
  });
});

describe('rentabilidad: OT compartida y costo faltante', () => {
  it('reparte la OT entre sus pedidos por neto y marca costMissing en stock sin costo', async () => {
    const { support, repo } = setup('USD');
    const shared = {
      id: 'w9',
      code: 'OT-9',
      consumptions: [{ quantity: 1, unitCost: 1000 }],
      laborLogs: [],
      expenses: [],
      // o1 aporta 300 de neto, o2 100 → 75 % / 25 %.
      owners: [
        { orderId: 'o1', net: 300, quantity: 1 },
        { orderId: 'o2', net: 100, quantity: 1 },
      ],
    };
    const a = {
      ...profitabilityFixture(),
      currency: 'USD',
      exchangeRate: null,
      workOrders: [shared],
    };
    a.deliveries = [
      {
        status: 'DELIVERED',
        deliveredAt: '2026-11-20T15:00:00.000Z',
        deliveryCost: 0,
      },
    ];
    a.lines = [
      { ...a.lines[0], unitPrice: 300, estimateBackfilled: false },
      { ...a.lines[1], actualUnitCost: null },
    ];
    const b = {
      ...a,
      id: 'o2',
      lines: [{ ...a.lines[0], id: 'l9', unitPrice: 100 }],
    };
    repo.profitability = [a, b];
    const r = await new GetProduccionProfitabilityReportUseCase(
      support,
    ).execute('2026-11-01', '2026-11-30');
    const byId = new Map(r.orders.map((o) => [o.orderId, o]));
    expect(byId.get('o1')).toMatchObject({
      workOrdersCost: 750,
      costMissing: true,
    });
    expect(byId.get('o2')).toMatchObject({
      workOrdersCost: 250,
      costMissing: false,
    });
    expect(r.totals.ordersWithMissingCost).toBe(1);
  });
});

describe('GET /produccion-reports/collections', () => {
  it('cobrado neto por moneda, pendiente y antigüedad', async () => {
    const { support, repo } = setup();
    repo.payments = [
      {
        orderId: 'o1',
        orderCode: 'PED-1',
        clientName: 'Ana',
        kind: 'DEPOSIT',
        amount: 500,
        currency: 'PEN',
        paidAt: '2026-11-10T00:00:00.000Z',
      },
      {
        orderId: 'o1',
        orderCode: 'PED-1',
        clientName: 'Ana',
        kind: 'REFUND',
        amount: 100,
        currency: 'PEN',
        paidAt: '2026-11-11T15:00:00.000Z',
      },
      {
        orderId: 'o2',
        orderCode: 'PED-2',
        clientName: 'Luis',
        kind: 'DEPOSIT',
        amount: 200,
        currency: 'USD',
        paidAt: '2026-11-12T15:00:00.000Z',
      },
      // 2026-10-31 22:00 Lima → fuera del periodo
      {
        orderId: 'o2',
        orderCode: 'PED-2',
        clientName: 'Luis',
        kind: 'PARTIAL',
        amount: 50,
        currency: 'USD',
        paidAt: '2026-11-01T03:00:00.000Z',
      },
    ];
    repo.receivables = [
      receivable({
        id: 'o1',
        payments: [
          { kind: 'DEPOSIT', amount: 500, status: 'PAID' },
          { kind: 'REFUND', amount: 100, status: 'PAID' },
        ],
      }),
      receivable({
        id: 'o2',
        clientId: 'c2',
        clientName: 'Luis Rojas',
        currency: 'USD',
        exchangeRate: 3.7,
        orderedAt: '2026-07-01T00:00:00.000Z',
        payments: [{ kind: 'DEPOSIT', amount: 250, status: 'PAID' }],
      }),
      receivable({
        id: 'o3',
        payments: [{ kind: 'DEPOSIT', amount: 1000, status: 'PAID' }],
      }),
    ];
    const r = await new GetProduccionCollectionsReportUseCase(support).execute(
      '2026-11-01',
      '2026-11-30',
    );
    expect(r.collected).toEqual({
      paymentsCount: 3,
      byCurrency: [
        { currency: 'PEN', amount: 400 },
        { currency: 'USD', amount: 200 },
      ],
      receivedByCurrency: [
        { currency: 'PEN', amount: 500 },
        { currency: 'USD', amount: 200 },
      ],
      refundedByCurrency: [{ currency: 'PEN', amount: 100 }],
    });
    expect(r.pending).toEqual({
      ordersCount: 2,
      byCurrency: [
        { currency: 'PEN', amount: 600 },
        { currency: 'USD', amount: 750 },
      ],
    });
    expect(r.aging.map((b) => [b.key, b.count, b.byCurrency])).toEqual([
      ['0-30', 1, [{ currency: 'PEN', amount: 600 }]],
      ['31-60', 0, []],
      ['61-90', 0, []],
      ['90+', 1, [{ currency: 'USD', amount: 750 }]],
    ]);
    expect(r.topDebtors.map((d) => [d.clientName, d.oldestDays])).toEqual([
      ['Ana Quispe', 23],
      ['Luis Rojas', 146],
    ]);
  });
});

describe('GET /produccion-reports/production', () => {
  it('OT terminadas por mes, días promedio por etapa, a tiempo y atrasadas', async () => {
    const { support, repo } = setup();
    const wo = (
      p: Partial<AnalyticsWorkOrderRow> & { id: string },
    ): AnalyticsWorkOrderRow => ({
      code: `OT-${p.id}`,
      status: 'COMPLETED',
      kind: 'ORDER',
      clientName: 'Ana',
      orderCode: null,
      currentStageKey: null,
      progressPercent: 100,
      dueAt: null,
      scheduledEnd: null,
      startedAt: null,
      completedAt: null,
      ...p,
    });
    repo.completed = [
      wo({
        id: 'w1',
        startedAt: '2026-10-01T15:00:00.000Z',
        completedAt: '2026-10-11T15:00:00.000Z',
        dueAt: '2026-10-15T00:00:00.000Z',
      }),
      wo({
        id: 'w2',
        startedAt: '2026-11-01T15:00:00.000Z',
        completedAt: '2026-11-05T15:00:00.000Z',
        dueAt: '2026-11-03T00:00:00.000Z',
      }),
    ];
    repo.stages = [
      {
        stageKey: 'corte',
        label: 'corte',
        startedAt: '2026-10-01T15:00:00.000Z',
        completedAt: '2026-10-03T15:00:00.000Z',
      },
      {
        stageKey: 'corte',
        label: 'corte',
        startedAt: '2026-11-01T15:00:00.000Z',
        completedAt: '2026-11-05T15:00:00.000Z',
      },
      {
        stageKey: 'ensamble',
        label: 'ensamble',
        startedAt: '2026-10-03T15:00:00.000Z',
        completedAt: '2026-10-04T03:00:00.000Z',
      },
    ];
    repo.open = [
      wo({
        id: 'w3',
        status: 'IN_PROGRESS',
        currentStageKey: 'ensamble',
        progressPercent: 50,
        dueAt: '2026-11-20T00:00:00.000Z',
      }),
      wo({
        id: 'w4',
        status: 'PENDING',
        progressPercent: 0,
        dueAt: '2026-11-30T00:00:00.000Z',
      }),
    ];
    const r = await new GetProduccionProductionReportUseCase(support).execute(
      '2026-10-01',
      '2026-11-30',
    );
    expect(r.completedCount).toBe(2);
    expect(r.completedByMonth).toEqual([
      { month: '2026-10', count: 1 },
      { month: '2026-11', count: 1 },
    ]);
    expect(r.avgDaysByStage).toEqual([
      { stageKey: 'corte', label: 'Corte', avgDays: 3, count: 2 },
      { stageKey: 'ensamble', label: 'Ensamble', avgDays: 0.5, count: 1 },
    ]);
    expect(r.avgLeadDays).toBe(7);
    expect(r.onTime).toEqual({ withDueDate: 2, onTime: 1, percent: 50 });
    expect(r.overdue.count).toBe(1);
    expect(r.overdue.items[0]).toMatchObject({
      id: 'w3',
      daysLate: 4,
      stageLabel: 'Ensamble',
    });
  });
});

describe('GET /produccion-reports/inventory y purchases', () => {
  it('valoriza con avgUnitCost (base), bajo mínimo y consumo con rotación', async () => {
    const { support, repo } = setup();
    repo.materialRows = [
      {
        id: 'm1',
        code: 'MAT-1',
        name: 'Tablero',
        category: 'Tableros',
        unit: 'plancha',
        isActive: true,
        currentStock: 10,
        minStockQty: 12,
        avgUnitCost: 150,
      },
      {
        id: 'm2',
        code: 'MAT-2',
        name: 'Tornillo',
        category: 'Herrajes',
        unit: 'und',
        isActive: true,
        currentStock: 100,
        minStockQty: 10,
        avgUnitCost: 0.5,
      },
    ];
    repo.consumption = [{ materialId: 'm1', quantity: 20, totalCost: 3000 }];
    const r = await new GetProduccionInventoryReportUseCase(support).execute(
      '2026-11-01',
      '2026-11-30',
    );
    expect(r.valuation.totalValue).toBe(1550);
    expect(r.belowMin).toEqual({
      count: 1,
      items: [expect.objectContaining({ id: 'm1', shortageQty: 2 })],
    });
    expect(r.consumption.items[0]).toMatchObject({
      materialId: 'm1',
      quantity: 20,
      cost: 3000,
      avgStockQty: 20,
      rotation: 1,
    });
  });
  it('compras por proveedor y moneda; pendiente por recibir con IGV', async () => {
    const { support, repo } = setup();
    repo.pos = [
      {
        id: 'p1',
        code: 'OC-1',
        status: 'PARTIAL',
        supplierId: 's1',
        supplierName: 'Maderera',
        currency: 'PEN',
        exchangeRate: null,
        igvEnabled: true,
        orderedAt: '2026-11-01T00:00:00.000Z',
        expectedAt: null,
        lines: [
          {
            id: 'pl1',
            materialId: 'm1',
            quantityOrdered: 10,
            quantityReceived: 4,
            unitPrice: 100,
          },
        ],
      },
      {
        id: 'p2',
        code: 'OC-2',
        status: 'SENT',
        supplierId: 's2',
        supplierName: 'Import SAC',
        currency: 'USD',
        exchangeRate: null,
        igvEnabled: false,
        orderedAt: '2026-11-01T00:00:00.000Z',
        expectedAt: '2026-12-01T00:00:00.000Z',
        lines: [
          {
            id: 'pl2',
            materialId: 'm2',
            quantityOrdered: 5,
            quantityReceived: 0,
            unitPrice: 20,
          },
        ],
      },
    ];
    repo.receipts = [
      {
        purchaseOrderId: 'p1',
        materialId: 'm1',
        quantity: 4,
        unitCost: 100,
        totalCost: 400,
        createdAt: '2026-11-10T15:00:00.000Z',
      },
    ];
    const r = await new GetProduccionPurchasesReportUseCase(support).execute(
      '2026-11-01',
      '2026-11-30',
    );
    expect(r.received).toEqual({
      receiptsCount: 1,
      purchaseOrdersCount: 1,
      byCurrency: [{ currency: 'PEN', amount: 472 }],
      base: 400,
    });
    expect(r.bySupplier).toEqual([
      {
        supplierId: 's1',
        supplierName: 'Maderera',
        purchaseOrdersCount: 1,
        receivedByCurrency: [{ currency: 'PEN', amount: 472 }],
        receivedBase: 400,
      },
    ]);
    expect(r.pending.byCurrency).toEqual([
      { currency: 'PEN', amount: 708 },
      { currency: 'USD', amount: 100 },
    ]);
  });
});

describe('GET /produccion-dashboard', () => {
  it('KPIs, ventas por mes, OT por etapa y alertas', async () => {
    const { support, repo } = setup();
    const base: AnalyticsWorkOrderRow = {
      id: 'w1',
      code: 'OT-1',
      status: 'IN_PROGRESS',
      kind: 'ORDER',
      clientName: 'Ana',
      orderCode: 'PED-1',
      currentStageKey: 'corte',
      progressPercent: 25,
      dueAt: '2026-11-20T00:00:00.000Z',
      scheduledEnd: null,
      startedAt: null,
      completedAt: null,
    };
    repo.open = [
      base,
      {
        ...base,
        id: 'w2',
        code: 'OT-2',
        status: 'PENDING',
        currentStageKey: null,
        dueAt: null,
      },
    ];
    repo.needs = {
      lines: [{ workOrderId: 'w1', materialId: 'm1', plannedQty: 5 }],
      consumptions: [{ workOrderId: 'w1', materialId: 'm1', quantity: 1 }],
    };
    repo.materialRows = [
      {
        id: 'm1',
        code: 'MAT-1',
        name: 'Tablero',
        category: 'Tableros',
        unit: 'plancha',
        isActive: true,
        currentStock: 2,
        minStockQty: 3,
        avgUnitCost: 150,
      },
    ];
    repo.receivables = [
      receivable({
        id: 'o1',
        status: 'READY',
        currency: 'USD',
        exchangeRate: 3.7,
        payments: [{ kind: 'DEPOSIT', amount: 400, status: 'PAID' }],
      }),
      receivable({ id: 'o2', status: 'IN_PRODUCTION', payments: [] }),
    ];
    repo.quotations = [
      quotation({
        id: 'q1',
        status: 'SENT',
        validUntil: '2026-11-27T00:00:00.000Z',
      }),
      quotation({
        id: 'q2',
        status: 'SENT',
        validUntil: '2026-11-10T00:00:00.000Z',
      }),
      quotation({ id: 'q3', status: 'DRAFT' }),
      quotation({
        id: 'q4',
        igvEnabled: true,
        status: 'ACCEPTED',
        currency: 'USD',
        exchangeRate: 3.7,
        acceptedAt: '2026-11-02T15:00:00.000Z',
      }),
    ];
    repo.deliveries = [
      {
        id: 'd1',
        code: 'ENT-1',
        orderId: 'o1',
        orderCode: 'PED-1',
        clientName: 'Ana',
        deliveryType: 'DELIVERY',
        scheduledAt: '2026-11-18T00:00:00.000Z',
      },
      {
        id: 'd2',
        code: 'ENT-2',
        orderId: 'o2',
        orderCode: 'PED-2',
        clientName: 'Ana',
        deliveryType: 'DELIVERY',
        scheduledAt: '2026-11-26T00:00:00.000Z',
      },
    ];
    const r = await new GetProduccionDashboardUseCase(support).execute();
    expect(r.week).toEqual({ from: '2026-11-23', to: '2026-11-29' });
    expect(r.kpis).toEqual({
      activeWorkOrders: 2,
      overdueWorkOrders: 1,
      deliveriesThisWeek: 1,
      receivableByCurrency: [
        { currency: 'PEN', amount: 1000 },
        { currency: 'USD', amount: 600 },
      ],
      openQuotations: 2,
      materialsBelowMin: 1,
    });
    expect(r.monthlyAcceptedSales).toHaveLength(12);
    expect(r.monthlyAcceptedSales[11]).toEqual({
      month: '2026-11',
      count: 1,
      byCurrency: [{ currency: 'USD', amount: 100 }],
    });
    expect(r.workOrdersByStage).toEqual([
      { stageKey: null, label: 'Sin iniciar', count: 1 },
      { stageKey: 'corte', label: 'Corte', count: 1 },
      { stageKey: 'ensamble', label: 'Ensamble', count: 0 },
    ]);
    expect(r.alerts.overdueDeliveries).toMatchObject({
      count: 1,
      items: [{ id: 'd1', daysLate: 6 }],
    });
    expect(r.alerts.readyWithBalance).toEqual({
      count: 1,
      items: [
        {
          id: 'o1',
          code: 'PED-o1',
          clientName: 'Ana Quispe',
          currency: 'USD',
          total: 1000,
          pending: 600,
        },
      ],
    });
    expect(r.alerts.workOrderShortages).toMatchObject({
      count: 1,
      items: [
        {
          workOrderId: 'w1',
          materials: [
            {
              materialId: 'm1',
              pendingQty: 4,
              availableQty: 2,
              shortageQty: 2,
            },
          ],
        },
      ],
    });
    expect(r.alerts.expiringQuotations).toMatchObject({
      count: 1,
      items: [{ id: 'q1', daysLeft: 3 }],
    });
  });
});

describe('stats (KPIs de listados)', () => {
  it('cotizaciones: abiertas, aceptadas en rango, tasa sin reemplazadas, cartera por moneda', async () => {
    const { support, repo } = setup();
    repo.quotations = [
      quotation({ id: 'q1', status: 'DRAFT' }),
      quotation({
        id: 'q2',
        status: 'SENT',
        currency: 'USD',
        exchangeRate: 3.7,
        validUntil: '2026-12-01T00:00:00.000Z',
      }),
      quotation({
        id: 'q3',
        status: 'SENT',
        validUntil: '2026-11-01T00:00:00.000Z',
      }),
      quotation({
        id: 'q4',
        igvEnabled: true,
        status: 'ACCEPTED',
        acceptedAt: '2026-11-05T15:00:00.000Z',
      }),
      quotation({
        id: 'q5',
        status: 'REJECTED',
        rejectedAt: '2026-11-05T15:00:00.000Z',
        rejectionReason: 'Reemplazada por COT-q4',
      }),
      quotation({
        id: 'q6',
        status: 'REJECTED',
        rejectedAt: '2026-11-06T15:00:00.000Z',
        rejectionReason: 'Sin presupuesto',
      }),
    ];
    const r = await new GetProduccionQuotationStatsUseCase(support).execute();
    expect(r).toEqual({
      period: { from: '2026-11-01', to: '2026-11-24' },
      draft: 1,
      sent: 1,
      expired: 1,
      open: 2,
      acceptedInRange: 1,
      rejectedInRange: 1,
      acceptanceRate: 50,
      acceptedByCurrency: [{ currency: 'PEN', amount: 100 }],
      portfolioByCurrency: [
        { currency: 'PEN', amount: 100 },
        { currency: 'USD', amount: 100 },
      ],
    });
  });
  it('pedidos: activos, en producción, listos, atrasados y por cobrar por moneda', async () => {
    const { support, repo } = setup();
    repo.receivables = [
      receivable({
        id: 'o1',
        status: 'IN_PRODUCTION',
        promisedDeliveryAt: '2026-11-20T00:00:00.000Z',
      }),
      receivable({
        id: 'o2',
        status: 'READY',
        currency: 'USD',
        exchangeRate: 3.7,
        payments: [{ kind: 'DEPOSIT', amount: 1000, status: 'PAID' }],
      }),
      receivable({
        id: 'o3',
        status: 'DELIVERED',
        currency: 'USD',
        exchangeRate: 3.7,
        payments: [{ kind: 'DEPOSIT', amount: 900, status: 'PAID' }],
      }),
    ];
    const r = await new GetProduccionOrderStatsUseCase(support).execute();
    expect(r).toEqual({
      active: 2,
      pending: 0,
      confirmed: 0,
      inProduction: 1,
      ready: 1,
      overdue: 1,
      ordersWithBalance: 2,
      receivableByCurrency: [
        { currency: 'PEN', amount: 1000 },
        { currency: 'USD', amount: 100 },
      ],
    });
  });
  it('OC: conteos por estado, recibidas en el mes y pendiente por moneda', async () => {
    const { support, repo } = setup();
    repo.pos = [
      {
        id: 'p1',
        code: 'OC-1',
        status: 'PARTIAL',
        supplierId: 's1',
        supplierName: 'M',
        currency: 'PEN',
        exchangeRate: null,
        igvEnabled: false,
        orderedAt: '2026-11-01T00:00:00.000Z',
        expectedAt: null,
        lines: [
          {
            id: 'pl3',
            materialId: 'm1',
            quantityOrdered: 10,
            quantityReceived: 4,
            unitPrice: 10,
          },
        ],
      },
      {
        id: 'p2',
        code: 'OC-2',
        status: 'RECEIVED',
        supplierId: 's1',
        supplierName: 'M',
        currency: 'PEN',
        exchangeRate: null,
        igvEnabled: false,
        orderedAt: '2026-11-01T00:00:00.000Z',
        expectedAt: null,
        lines: [],
      },
      {
        id: 'p3',
        code: 'OC-3',
        status: 'DRAFT',
        supplierId: 's1',
        supplierName: 'M',
        currency: 'USD',
        exchangeRate: null,
        igvEnabled: false,
        orderedAt: '2026-11-01T00:00:00.000Z',
        expectedAt: null,
        lines: [
          {
            id: 'pl4',
            materialId: 'm1',
            quantityOrdered: 1,
            quantityReceived: 0,
            unitPrice: 10,
          },
        ],
      },
    ];
    repo.receipts = [
      {
        purchaseOrderId: 'p1',
        materialId: 'm1',
        quantity: 4,
        unitCost: 10,
        totalCost: 40,
        createdAt: '2026-11-03T15:00:00.000Z',
      },
      {
        purchaseOrderId: 'p2',
        materialId: 'm1',
        quantity: 1,
        unitCost: 10,
        totalCost: 10,
        createdAt: '2026-11-04T15:00:00.000Z',
      },
      {
        purchaseOrderId: 'p2',
        materialId: 'm1',
        quantity: 1,
        unitCost: 10,
        totalCost: 10,
        createdAt: '2026-11-05T15:00:00.000Z',
      },
    ];
    const r = await new GetProduccionPurchaseOrderStatsUseCase(
      support,
    ).execute();
    expect(r).toEqual({
      month: '2026-11',
      total: 3,
      byStatus: { DRAFT: 1, SENT: 0, PARTIAL: 1, RECEIVED: 1, CANCELLED: 0 },
      open: 2,
      receivedInMonth: 2,
      pendingToReceiveByCurrency: [{ currency: 'PEN', amount: 60 }],
    });
  });
  it('materiales: activos, bajo mínimo, valor (avgUnitCost) y comprometidos', async () => {
    const { support, repo } = setup();
    repo.materialRows = [
      {
        id: 'm1',
        code: 'MAT-1',
        name: 'T',
        category: 'X',
        unit: 'u',
        isActive: true,
        currentStock: 2,
        minStockQty: 3,
        avgUnitCost: 10,
      },
      {
        id: 'm2',
        code: 'MAT-2',
        name: 'T',
        category: 'X',
        unit: 'u',
        isActive: false,
        currentStock: 5,
        minStockQty: 10,
        avgUnitCost: 1,
      },
      {
        id: 'm3',
        code: 'MAT-3',
        name: 'T',
        category: 'X',
        unit: 'u',
        isActive: true,
        currentStock: 0,
        minStockQty: 0,
        avgUnitCost: 5,
      },
    ];
    repo.needs = {
      lines: [
        { workOrderId: 'w1', materialId: 'm1', plannedQty: 2 },
        { workOrderId: 'w1', materialId: 'm3', plannedQty: 1 },
      ],
      consumptions: [{ workOrderId: 'w1', materialId: 'm3', quantity: 1 }],
    };
    const r = await new GetProduccionMaterialStatsUseCase(support).execute();
    expect(r).toEqual({
      baseCurrency: 'PEN',
      active: 2,
      belowMin: 1,
      inventoryValue: 25,
      committedMaterials: 1,
      totalMaterials: 3,
      activeMaterials: 2,
      lowStockCount: 1,
      totalStockValue: 25,
    });
  });
});
