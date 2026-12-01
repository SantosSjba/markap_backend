import { acceptanceRate, isSupersededRejection } from './sales-metrics';
import { sumByCurrency } from './currency-totals';
import {
  allocateOrderToLines,
  computeOrderProfitability,
  workOrderShareFor,
} from './profitability';
import { matchReceiptLine } from './purchases';
import { agingBucketOf, buildAgingBuckets } from './collections';
import {
  expiringQuotations,
  overdueDeliveries,
  readyOrdersWithBalance,
  workOrderShortages,
} from './dashboard-alerts';
import {
  isIsoDay,
  limaDayOf,
  limaWeekRange,
  monthKeysBetween,
  defaultReportPeriod,
} from './report-period';

describe('sumByCurrency', () => {
  it('agrupa por moneda y nunca suma monedas distintas', () => {
    expect(
      sumByCurrency([
        { currency: 'USD', amount: 100.105 },
        { currency: 'PEN', amount: 50 },
        { currency: 'USD', amount: 0.1 },
        { currency: 'EUR', amount: 10 },
      ]),
    ).toEqual([
      { currency: 'PEN', amount: 50 },
      { currency: 'USD', amount: 100.21 },
      { currency: 'EUR', amount: 10 },
    ]);
  });
  it('lista vacía → []', () => {
    expect(sumByCurrency([])).toEqual([]);
  });
});

describe('periodo (Lima)', () => {
  it('limaDayOf: fecha sin hora (medianoche UTC) conserva el día; instante usa Lima', () => {
    expect(limaDayOf('2026-03-01T00:00:00.000Z')).toBe('2026-03-01');
    expect(limaDayOf('2026-03-01T03:00:00.000Z')).toBe('2026-02-28');
    expect(limaDayOf('2026-03-01T15:00:00.000Z')).toBe('2026-03-01');
    expect(limaDayOf('2026-03-01')).toBe('2026-03-01');
    expect(limaDayOf(null)).toBeNull();
  });
  it('isIsoDay valida AAAA-MM-DD reales', () => {
    expect(isIsoDay('2026-02-28')).toBe(true);
    expect(isIsoDay('2026-02-30')).toBe(false);
    expect(isIsoDay('2026-2-1')).toBe(false);
  });
  it('monthKeysBetween incluye extremos', () => {
    expect(monthKeysBetween('2025-11-15', '2026-02-03')).toEqual([
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
    ]);
  });
  it('semana Lima de lunes a domingo', () => {
    // 2026-11-24 es martes.
    expect(limaWeekRange('2026-11-24')).toEqual({
      from: '2026-11-23',
      to: '2026-11-29',
    });
    expect(limaWeekRange('2026-11-29')).toEqual({
      from: '2026-11-23',
      to: '2026-11-29',
    });
  });
  it('periodo por defecto: últimos 12 meses hasta hoy', () => {
    expect(defaultReportPeriod('2026-11-24')).toEqual({
      from: '2025-12-01',
      to: '2026-11-24',
    });
  });
});

describe('tasa de aceptación', () => {
  it('excluye rechazos por reemplazo de versión', () => {
    expect(isSupersededRejection('Reemplazada por COT-2026-X-0001-V2')).toBe(
      true,
    );
    expect(isSupersededRejection('Precio alto')).toBe(false);
    expect(isSupersededRejection(null)).toBe(false);
    expect(acceptanceRate(3, 1)).toBe(75);
    expect(acceptanceRate(0, 0)).toBeNull();
    expect(acceptanceRate(1, 2)).toBe(33.33);
  });
});

describe('rentabilidad por pedido (costo_real_pedido, §4.9)', () => {
  it('USD 1000 × 3.75; OT 2500; stock 1×300; entrega 50 USD → margen 20.33 %', () => {
    const r = computeOrderProfitability({
      currency: 'USD',
      baseCurrency: 'PEN',
      exchangeRate: 3.75,
      subtotal: 1000,
      estimatedCost: 2800,
      workOrderActualTotals: [2500],
      fromStockLines: [{ quantity: 1, actualUnitCost: 300 }],
      deliveryCosts: [50],
    });
    expect(r).toEqual({
      missingRate: false,
      rate: 3.75,
      revenueBase: 3750,
      estimatedCost: 2800,
      estimatedProfit: 950,
      estimatedMarginPercent: 25.33,
      deliveryCostBase: 187.5,
      realCost: 2987.5,
      realProfit: 762.5,
      marginPercent: 20.33,
    });
  });
  it('misma moneda que la base: TC 1', () => {
    const r = computeOrderProfitability({
      currency: 'PEN',
      baseCurrency: 'PEN',
      exchangeRate: null,
      subtotal: 1000,
      estimatedCost: 600,
      workOrderActualTotals: [500, 100],
      fromStockLines: [],
      deliveryCosts: [],
    });
    expect(r.revenueBase).toBe(1000);
    expect(r.realCost).toBe(600);
    expect(r.marginPercent).toBe(40);
  });
  it('moneda distinta sin TC: no se convierte (nunca TC implícito)', () => {
    const r = computeOrderProfitability({
      currency: 'USD',
      baseCurrency: 'PEN',
      exchangeRate: null,
      subtotal: 1000,
      estimatedCost: 600,
      workOrderActualTotals: [500],
      fromStockLines: [],
      deliveryCosts: [10],
    });
    expect(r.missingRate).toBe(true);
    expect(r.revenueBase).toBeNull();
    expect(r.realCost).toBeNull();
    expect(r.marginPercent).toBeNull();
  });
  it('reparte ingreso y costo real por línea (stock directo; OT por estimado)', () => {
    const lines = allocateOrderToLines({
      rate: 1,
      discountFactor: 0.9,
      workOrderActualTotal: 600,
      deliveryCostBase: 100,
      lines: [
        {
          key: 'a',
          net: 600,
          quantity: 1,
          estimatedUnitCost: 300,
          fromStock: false,
          actualUnitCost: null,
        },
        {
          key: 'b',
          net: 300,
          quantity: 3,
          estimatedUnitCost: 100,
          fromStock: false,
          actualUnitCost: null,
        },
        {
          key: 'c',
          net: 100,
          quantity: 1,
          estimatedUnitCost: 50,
          fromStock: true,
          actualUnitCost: 40,
        },
      ],
    });
    // Ingresos: 540 / 270 / 90 (total 900); entrega 100 por ingreso: 60 / 30 / 10.
    expect(lines.get('a')).toEqual({
      revenueBase: 540,
      estimatedCost: 300,
      realCost: 360,
    });
    expect(lines.get('b')).toEqual({
      revenueBase: 270,
      estimatedCost: 300,
      realCost: 330,
    });
    expect(lines.get('c')).toEqual({
      revenueBase: 90,
      estimatedCost: 50,
      realCost: 50,
    });
  });
});

describe('antigüedad de saldos', () => {
  it('cubetas 0–30 / 31–60 / 61–90 / >90 por moneda', () => {
    expect(agingBucketOf(0)).toBe('0-30');
    expect(agingBucketOf(30)).toBe('0-30');
    expect(agingBucketOf(31)).toBe('31-60');
    expect(agingBucketOf(90)).toBe('61-90');
    expect(agingBucketOf(91)).toBe('90+');
    const b = buildAgingBuckets(
      [
        { currency: 'PEN', pending: 100, referenceDay: '2026-11-20' },
        { currency: 'USD', pending: 50, referenceDay: '2026-10-01' },
        { currency: 'PEN', pending: 10, referenceDay: '2026-12-31' },
        { currency: 'PEN', pending: 30, referenceDay: '2026-05-01' },
      ],
      '2026-11-24',
    );
    expect(b).toEqual([
      {
        key: '0-30',
        label: '0–30 días',
        count: 2,
        byCurrency: [{ currency: 'PEN', amount: 110 }],
      },
      {
        key: '31-60',
        label: '31–60 días',
        count: 1,
        byCurrency: [{ currency: 'USD', amount: 50 }],
      },
      { key: '61-90', label: '61–90 días', count: 0, byCurrency: [] },
      {
        key: '90+',
        label: 'Más de 90 días',
        count: 1,
        byCurrency: [{ currency: 'PEN', amount: 30 }],
      },
    ]);
  });
});

describe('alertas del dashboard', () => {
  const today = '2026-11-24';
  it('entregas atrasadas: programadas antes de hoy', () => {
    const r = overdueDeliveries(
      [
        {
          id: 'd1',
          code: 'ENT-1',
          orderId: 'o1',
          orderCode: 'PED-1',
          clientName: 'Ana',
          scheduledAt: '2026-11-20T00:00:00.000Z',
        },
        {
          id: 'd2',
          code: 'ENT-2',
          orderId: 'o2',
          orderCode: 'PED-2',
          clientName: 'Luis',
          scheduledAt: '2026-11-24T00:00:00.000Z',
        },
        {
          id: 'd3',
          code: 'ENT-3',
          orderId: 'o3',
          orderCode: 'PED-3',
          clientName: 'Eva',
          scheduledAt: null,
        },
      ],
      today,
    );
    expect(r.map((x) => [x.id, x.daysLate])).toEqual([['d1', 4]]);
  });
  it('pedidos listos con saldo (> 0.009)', () => {
    const r = readyOrdersWithBalance([
      {
        id: 'o1',
        code: 'PED-1',
        clientName: 'Ana',
        currency: 'USD',
        total: 1180,
        paid: 590,
      },
      {
        id: 'o2',
        code: 'PED-2',
        clientName: 'Luis',
        currency: 'PEN',
        total: 100,
        paid: 99.995,
      },
    ]);
    expect(r).toEqual([
      {
        id: 'o1',
        code: 'PED-1',
        clientName: 'Ana',
        currency: 'USD',
        total: 1180,
        pending: 590,
      },
    ]);
  });
  it('OT con faltante: pendiente de la OT > stock − comprometido por otras OT', () => {
    const r = workOrderShortages({
      workOrders: [
        { id: 'w1', code: 'OT-1' },
        { id: 'w2', code: 'OT-2' },
      ],
      lines: [
        { workOrderId: 'w1', materialId: 'm1', plannedQty: 5 },
        { workOrderId: 'w2', materialId: 'm1', plannedQty: 4 },
        { workOrderId: 'w2', materialId: 'm2', plannedQty: 2 },
      ],
      consumptions: [{ workOrderId: 'w2', materialId: 'm2', quantity: 2 }],
      materials: [
        {
          id: 'm1',
          code: 'MAT-1',
          name: 'Tablero',
          unit: 'plancha',
          currentStock: 6,
        },
        {
          id: 'm2',
          code: 'MAT-2',
          name: 'Tornillo',
          unit: 'und',
          currentStock: 0,
        },
      ],
    });
    // m1: stock 6; w1 necesita 5 con 4 comprometidas por w2 → disponible 2 → faltan 3.
    // w2 necesita 4 con 5 comprometidas por w1 → disponible 1 → faltan 3. m2 ya consumido.
    expect(r).toEqual([
      {
        workOrderId: 'w1',
        workOrderCode: 'OT-1',
        materials: [
          {
            materialId: 'm1',
            code: 'MAT-1',
            name: 'Tablero',
            unit: 'plancha',
            pendingQty: 5,
            availableQty: 2,
            shortageQty: 3,
          },
        ],
      },
      {
        workOrderId: 'w2',
        workOrderCode: 'OT-2',
        materials: [
          {
            materialId: 'm1',
            code: 'MAT-1',
            name: 'Tablero',
            unit: 'plancha',
            pendingQty: 4,
            availableQty: 1,
            shortageQty: 3,
          },
        ],
      },
    ]);
  });
  it('cotizaciones por vencer: SENT con vigencia entre hoy y 7 días', () => {
    const r = expiringQuotations(
      [
        {
          id: 'q1',
          code: 'COT-1',
          clientName: 'Ana',
          status: 'SENT',
          validUntil: '2026-11-24T00:00:00.000Z',
          currency: 'PEN',
          total: 100,
        },
        {
          id: 'q2',
          code: 'COT-2',
          clientName: 'Ana',
          status: 'SENT',
          validUntil: '2026-12-01T00:00:00.000Z',
          currency: 'USD',
          total: 50,
        },
        {
          id: 'q3',
          code: 'COT-3',
          clientName: 'Ana',
          status: 'SENT',
          validUntil: '2026-12-02T00:00:00.000Z',
          currency: 'PEN',
          total: 1,
        },
        {
          id: 'q4',
          code: 'COT-4',
          clientName: 'Ana',
          status: 'SENT',
          validUntil: '2026-11-23T00:00:00.000Z',
          currency: 'PEN',
          total: 1,
        },
        {
          id: 'q5',
          code: 'COT-5',
          clientName: 'Ana',
          status: 'DRAFT',
          validUntil: '2026-11-25T00:00:00.000Z',
          currency: 'PEN',
          total: 1,
        },
      ],
      today,
    );
    expect(r.map((x) => [x.id, x.daysLeft])).toEqual([
      ['q1', 0],
      ['q2', 7],
    ]);
  });
});

describe('OT compartida por varios pedidos', () => {
  it('reparte por neto (qty × precio) de cada pedido en la OT', () => {
    const owners = [
      { orderId: 'o1', net: 300, quantity: 1 },
      { orderId: 'o2', net: 100, quantity: 3 },
      { orderId: 'o1', net: 200, quantity: 1 },
    ];
    expect(workOrderShareFor('o1', owners)).toBeCloseTo(5 / 6);
    expect(workOrderShareFor('o2', owners)).toBeCloseTo(1 / 6);
    expect(workOrderShareFor('o3', owners)).toBe(0);
  });
  it('si los precios son 0 reparte por cantidad; sin datos, partes iguales', () => {
    expect(
      workOrderShareFor('o2', [
        { orderId: 'o1', net: 0, quantity: 1 },
        { orderId: 'o2', net: 0, quantity: 3 },
      ]),
    ).toBe(0.75);
    expect(
      workOrderShareFor('o1', [
        { orderId: 'o1', net: 0, quantity: 0 },
        { orderId: 'o2', net: 0, quantity: 0 },
      ]),
    ).toBe(0.5);
    expect(
      workOrderShareFor('o1', [{ orderId: 'o1', net: 0, quantity: 0 }]),
    ).toBe(1);
  });
});

describe('recepción → línea de OC', () => {
  it('con el mismo material en dos líneas elige la del costo recibido (precio × TC)', () => {
    const po = {
      currency: 'USD',
      exchangeRate: 3.5,
      lines: [
        { id: 'pl1', materialId: 'm1', unitPrice: 10 },
        { id: 'pl2', materialId: 'm1', unitPrice: 12 },
        { id: 'pl3', materialId: 'm2', unitPrice: 1 },
      ],
    };
    expect(
      matchReceiptLine({ materialId: 'm1', unitCost: 42 }, po, 'PEN')?.id,
    ).toBe('pl2');
    expect(
      matchReceiptLine({ materialId: 'm1', unitCost: 35 }, po, 'PEN')?.id,
    ).toBe('pl1');
    expect(
      matchReceiptLine({ materialId: 'm9', unitCost: 1 }, po, 'PEN'),
    ).toBeNull();
  });
});
