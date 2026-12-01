import { roundPenAmount } from './contabilidad-journal-amounts';

/**
 * Liquidación mensual del IGV (PDT 621 / Formulario Virtual 621).
 *
 * 1. IGV propio = débito fiscal − crédito fiscal − saldo a favor del periodo anterior.
 *    Si es negativo, es saldo a favor que se arrastra al siguiente periodo.
 * 2. Sobre el IGV propio por pagar se aplican primero las percepciones SUFRIDAS
 *    (del periodo + saldo no aplicado de periodos anteriores) y luego las
 *    retenciones SUFRIDAS (ídem). Cada una conserva su propio arrastre.
 * 3. Las retenciones / percepciones PRACTICADAS (la empresa es agente) NO
 *    afectan el IGV propio: se declaran aparte (PDT 626 retenciones, PDT 697
 *    percepciones).
 */
export interface ContabilidadIgvLiquidationInput {
  /** IGV de ventas gravadas (incluye notas de débito emitidas). */
  salesDebitIgv: number;
  /** IGV de notas de crédito emitidas (reduce el débito). */
  salesCreditNoteIgv: number;
  /** IGV de compras con derecho a crédito (incluye notas de débito recibidas). */
  purchaseCreditIgv: number;
  /** IGV de notas de crédito recibidas (reduce el crédito). */
  purchaseCreditNoteIgv: number;
  /** Saldo a favor del IGV del periodo anterior. */
  previousCreditBalance: number;
  /** Percepciones sufridas declaradas en el periodo. */
  perceptionsSuffered: number;
  /** Percepciones sufridas de periodos anteriores no aplicadas. */
  previousPerceptionsBalance: number;
  /** Retenciones sufridas declaradas en el periodo. */
  retentionsSuffered: number;
  /** Retenciones sufridas de periodos anteriores no aplicadas. */
  previousRetentionsBalance: number;
  /** Retenciones de IGV practicadas como agente (PDT 626). */
  retentionsPracticed: number;
  /** Percepciones de IGV practicadas como agente (PDT 697). */
  perceptionsPracticed: number;
}

export interface ContabilidadIgvLiquidationResult {
  debitoFiscal: number;
  creditoFiscal: number;
  saldoFavorAnterior: number;
  /** Débito − crédito − saldo a favor anterior (puede ser negativo). */
  impuestoResultante: number;
  igvPropioPorPagar: number;
  saldoFavorSiguiente: number;
  percepcionesDisponibles: number;
  percepcionesAplicadas: number;
  saldoPercepcionesSiguiente: number;
  retencionesDisponibles: number;
  retencionesAplicadas: number;
  saldoRetencionesSiguiente: number;
  /** IGV a pagar del periodo luego de aplicar percepciones y retenciones sufridas. */
  igvAPagar: number;
  /** Retenciones practicadas a pagar en el PDT 626. */
  pdt626RetencionesAPagar: number;
  /** Percepciones practicadas a pagar en el PDT 697. */
  pdt697PercepcionesAPagar: number;
}

const r = roundPenAmount;

export function computeIgvLiquidation(
  input: ContabilidadIgvLiquidationInput,
): ContabilidadIgvLiquidationResult {
  const debitoFiscal = r(input.salesDebitIgv - input.salesCreditNoteIgv);
  const creditoFiscal = r(
    input.purchaseCreditIgv - input.purchaseCreditNoteIgv,
  );
  const saldoFavorAnterior = r(Math.max(0, input.previousCreditBalance));
  const impuestoResultante = r(
    debitoFiscal - creditoFiscal - saldoFavorAnterior,
  );
  const igvPropioPorPagar = r(Math.max(0, impuestoResultante));
  const saldoFavorSiguiente = r(Math.max(0, -impuestoResultante));

  const percepcionesDisponibles = r(
    Math.max(0, input.perceptionsSuffered) +
      Math.max(0, input.previousPerceptionsBalance),
  );
  const percepcionesAplicadas = r(
    Math.min(igvPropioPorPagar, percepcionesDisponibles),
  );
  const afterPerceptions = r(igvPropioPorPagar - percepcionesAplicadas);

  const retencionesDisponibles = r(
    Math.max(0, input.retentionsSuffered) +
      Math.max(0, input.previousRetentionsBalance),
  );
  const retencionesAplicadas = r(
    Math.min(afterPerceptions, retencionesDisponibles),
  );

  return {
    debitoFiscal,
    creditoFiscal,
    saldoFavorAnterior,
    impuestoResultante,
    igvPropioPorPagar,
    saldoFavorSiguiente,
    percepcionesDisponibles,
    percepcionesAplicadas,
    saldoPercepcionesSiguiente: r(
      percepcionesDisponibles - percepcionesAplicadas,
    ),
    retencionesDisponibles,
    retencionesAplicadas,
    saldoRetencionesSiguiente: r(retencionesDisponibles - retencionesAplicadas),
    igvAPagar: r(afterPerceptions - retencionesAplicadas),
    pdt626RetencionesAPagar: r(Math.max(0, input.retentionsPracticed)),
    pdt697PercepcionesAPagar: r(Math.max(0, input.perceptionsPracticed)),
  };
}

export type ContabilidadIgvPeriodMovements = Omit<
  ContabilidadIgvLiquidationInput,
  | 'previousCreditBalance'
  | 'previousPerceptionsBalance'
  | 'previousRetentionsBalance'
>;

export interface ContabilidadIgvOpeningBalances {
  creditBalance: number;
  perceptionsBalance: number;
  retentionsBalance: number;
}

/**
 * Encadena la liquidación de varios periodos en orden cronológico, arrastrando
 * el saldo a favor y los saldos de percepciones/retenciones sufridas.
 */
export function chainIgvLiquidations(
  periods: ContabilidadIgvPeriodMovements[],
  opening: ContabilidadIgvOpeningBalances = {
    creditBalance: 0,
    perceptionsBalance: 0,
    retentionsBalance: 0,
  },
): ContabilidadIgvLiquidationResult[] {
  const results: ContabilidadIgvLiquidationResult[] = [];
  let carry = { ...opening };
  for (const movements of periods) {
    const result = computeIgvLiquidation({
      ...movements,
      previousCreditBalance: carry.creditBalance,
      previousPerceptionsBalance: carry.perceptionsBalance,
      previousRetentionsBalance: carry.retentionsBalance,
    });
    results.push(result);
    carry = {
      creditBalance: result.saldoFavorSiguiente,
      perceptionsBalance: result.saldoPercepcionesSiguiente,
      retentionsBalance: result.saldoRetencionesSiguiente,
    };
  }
  return results;
}

/**
 * Parte IGV y parte IPM de un tributo 1000 a partir de lo registrado en los
 * comprobantes (cada uno guarda su IPM con la tasa de su fecha). Si los
 * comprobantes no traen IPM (registros antiguos) pero la tasa vigente sí lo
 * tiene, se reparte proporcionalmente con la tasa.
 */
export function igvIpmFromDocuments(
  taxTotal: number,
  ipmTotal: number,
  rate: { igvPercent: number; ipmPercent: number },
): { igv: number; ipm: number } {
  const total = roundPenAmount(taxTotal);
  let ipm = roundPenAmount(ipmTotal);
  if (Math.abs(ipm) < 0.005 && Math.abs(total) >= 0.005) {
    const totalPercent = rate.igvPercent + rate.ipmPercent;
    ipm =
      totalPercent > 0 && rate.ipmPercent > 0
        ? roundPenAmount((total * rate.ipmPercent) / totalPercent)
        : 0;
  }
  return { igv: roundPenAmount(total - ipm), ipm };
}
