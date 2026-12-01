import { round2 } from '../utils/round';

export interface OrderProfitabilityInput {
  currency: string;
  baseCurrency: string;
  /** Base por 1 unidad de la moneda del pedido. */
  exchangeRate: number | null;
  /** Subtotal del pedido (moneda del pedido, sin IGV). */
  subtotal: number;
  /** Σ qty × estimatedUnitCost (base). */
  estimatedCost: number;
  /** costo_real_OT de cada OT del pedido (base). */
  workOrderActualTotals: number[];
  fromStockLines: { quantity: number; actualUnitCost: number | null }[];
  /** Costos de entrega (moneda del pedido). */
  deliveryCosts: number[];
}

export interface OrderProfitability {
  missingRate: boolean;
  rate: number | null;
  revenueBase: number | null;
  estimatedCost: number;
  estimatedProfit: number | null;
  estimatedMarginPercent: number | null;
  deliveryCostBase: number | null;
  realCost: number | null;
  realProfit: number | null;
  marginPercent: number | null;
}

/** TC efectivo: 1 si misma moneda; null si falta (nunca TC implícito). */
export function effectiveRate(
  currency: string,
  baseCurrency: string,
  exchangeRate: number | null,
): number | null {
  if (currency === baseCurrency) return 1;
  return exchangeRate != null && exchangeRate > 0 ? exchangeRate : null;
}

const pct = (part: number, whole: number) =>
  whole > 0 ? round2((part / whole) * 100) : null;

/**
 * Spec §4.9:
 * costo_real_pedido = Σ costo_real_OT + Σ fromStock qty×actualUnitCost + deliveryCost×tc
 * utilidad_real     = subtotal×tc − costo_real_pedido
 */
export function computeOrderProfitability(
  i: OrderProfitabilityInput,
): OrderProfitability {
  const rate = effectiveRate(i.currency, i.baseCurrency, i.exchangeRate);
  const workOrders = i.workOrderActualTotals.reduce((s, x) => s + x, 0);
  const fromStock = i.fromStockLines.reduce(
    (s, l) => s + l.quantity * (l.actualUnitCost ?? 0),
    0,
  );
  const delivery = i.deliveryCosts.reduce((s, x) => s + x, 0);
  if (rate === null) {
    return {
      missingRate: true,
      rate: null,
      revenueBase: null,
      estimatedCost: round2(i.estimatedCost),
      estimatedProfit: null,
      estimatedMarginPercent: null,
      deliveryCostBase: null,
      realCost: null,
      realProfit: null,
      marginPercent: null,
    };
  }
  const revenue = i.subtotal * rate;
  const deliveryBase = delivery * rate;
  const real = workOrders + fromStock + deliveryBase;
  return {
    missingRate: false,
    rate,
    revenueBase: round2(revenue),
    estimatedCost: round2(i.estimatedCost),
    estimatedProfit: round2(revenue - i.estimatedCost),
    estimatedMarginPercent: pct(revenue - i.estimatedCost, revenue),
    deliveryCostBase: round2(deliveryBase),
    realCost: round2(real),
    realProfit: round2(revenue - real),
    marginPercent: pct(revenue - real, revenue),
  };
}

export interface ProfitabilityLineInput {
  key: string;
  /** Neto de la línea (moneda del pedido) antes del descuento global. */
  net: number;
  quantity: number;
  estimatedUnitCost: number | null;
  fromStock: boolean;
  actualUnitCost: number | null;
}

/**
 * Reparte un pedido entre sus líneas (para la rentabilidad por mueble):
 * - ingreso = neto × (subtotal/bruto) × tc;
 * - costo real de líneas fabricadas = Σ costo_real_OT repartido por costo estimado
 *   (o por cantidad si no hay estimados); líneas de stock = qty × actualUnitCost;
 * - costo de entrega repartido por ingreso.
 */
export function allocateOrderToLines(i: {
  rate: number;
  discountFactor: number;
  workOrderActualTotal: number;
  deliveryCostBase: number;
  lines: ProfitabilityLineInput[];
}): Map<
  string,
  { revenueBase: number; estimatedCost: number; realCost: number }
> {
  const revenue = new Map(
    i.lines.map((l) => [l.key, l.net * i.discountFactor * i.rate]),
  );
  const totalRevenue = [...revenue.values()].reduce((s, x) => s + x, 0);
  const made = i.lines.filter((l) => !l.fromStock);
  const weightOf = (l: ProfitabilityLineInput) =>
    l.quantity * (l.estimatedUnitCost ?? 0);
  const totalWeight = made.reduce((s, l) => s + weightOf(l), 0);
  const totalQty = made.reduce((s, l) => s + l.quantity, 0);
  const out = new Map<
    string,
    { revenueBase: number; estimatedCost: number; realCost: number }
  >();
  for (const l of i.lines) {
    const rev = revenue.get(l.key) ?? 0;
    let production = 0;
    if (l.fromStock) production = l.quantity * (l.actualUnitCost ?? 0);
    else if (totalWeight > 0)
      production = (i.workOrderActualTotal * weightOf(l)) / totalWeight;
    else if (totalQty > 0)
      production = (i.workOrderActualTotal * l.quantity) / totalQty;
    const delivery =
      totalRevenue > 0
        ? (i.deliveryCostBase * rev) / totalRevenue
        : i.lines.length
          ? i.deliveryCostBase / i.lines.length
          : 0;
    out.set(l.key, {
      revenueBase: round2(rev),
      estimatedCost: round2(l.quantity * (l.estimatedUnitCost ?? 0)),
      realCost: round2(production + delivery),
    });
  }
  return out;
}

export function marginPercentOf(revenue: number, cost: number): number | null {
  return pct(revenue - cost, revenue);
}

/**
 * Parte del costo real de una OT que corresponde a un pedido cuando la OT es de varios:
 * proporcional al neto (cantidad en la OT × precio neto de la línea del pedido); si los
 * precios son 0, por cantidad; si tampoco hay cantidades, partes iguales.
 */
export function workOrderShareFor(
  orderId: string,
  owners: { orderId: string; net: number; quantity: number }[],
): number {
  const byOrder = new Map<string, { net: number; quantity: number }>();
  for (const o of owners) {
    const cur = byOrder.get(o.orderId) ?? { net: 0, quantity: 0 };
    cur.net += o.net;
    cur.quantity += o.quantity;
    byOrder.set(o.orderId, cur);
  }
  const mine = byOrder.get(orderId);
  if (!mine) return 0;
  const all = [...byOrder.values()];
  const totalNet = all.reduce((s, x) => s + x.net, 0);
  if (totalNet > 0) return mine.net / totalNet;
  const totalQty = all.reduce((s, x) => s + x.quantity, 0);
  if (totalQty > 0) return mine.quantity / totalQty;
  return 1 / byOrder.size;
}
