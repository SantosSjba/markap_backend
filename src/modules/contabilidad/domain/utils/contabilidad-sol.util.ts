import { createHash } from 'crypto';
import type { ContabilidadPdt621ExportDto } from '../repositories/contabilidad-taxes.repository';

export function hashSolPackage(payload: string): string {
  return createHash('sha256').update(payload, 'utf8').digest('hex');
}

/** Datos de renta (pago a cuenta) que acompañan al PDT 621. */
export interface Pdt621RentaInput {
  regime: string;
  netRevenue: string;
  method: string;
  methodLabel: string;
  ratePercent: string;
  coefficient: string | null;
  amount: string;
}

/**
 * Paquete de referencia del PDT 621 / Formulario Virtual 621.
 *
 * IMPORTANTE: los números de casilla son REFERENCIALES (tomados de la versión
 * conocida del formulario) y deben verificarse contra el Formulario Virtual 621
 * vigente antes de transcribirlos; el paquete no se envía automáticamente.
 */
export function buildPdt621Package(
  exportData: ContabilidadPdt621ExportDto,
  legalEntity: { ruc: string; legalName: string; code: string },
  renta?: Pdt621RentaInput | null,
): Record<string, unknown> {
  const s = exportData.igvSummary;
  return {
    form: 'PDT621',
    generator: 'MARKAP-CONTABILIDAD',
    version: '2.0',
    generatedAt: exportData.generatedAt,
    taxpayer: {
      ruc: legalEntity.ruc,
      legalName: legalEntity.legalName,
      entityCode: legalEntity.code,
    },
    period: {
      year: exportData.year,
      month: exportData.month,
      label: `${exportData.year}-${String(exportData.month).padStart(2, '0')}`,
    },
    igv: {
      ratePercent: s.igvPercent,
      igvRatePercent: s.igvOnlyPercent,
      ipmRatePercent: s.ipmPercent,
      salesTaxableBase: s.salesTaxableBase,
      debitoFiscal: s.netDebitIgv,
      purchaseTaxableBase: s.purchaseTaxableBase,
      creditoFiscal: s.netCreditIgv,
      saldoFavorPeriodoAnterior: s.previousCreditBalance,
      impuestoResultante: s.taxResult,
      igvPropioPorPagar: s.ownTaxPayable,
      percepcionesDelPeriodo: s.perceptionsIgv,
      percepcionesPeriodosAnteriores: s.previousPerceptionsBalance,
      percepcionesAplicadas: s.perceptionsApplied,
      saldoPercepcionesNoAplicadas: s.perceptionsCarryForward,
      retencionesDelPeriodo: s.retentionsIgv,
      retencionesPeriodosAnteriores: s.previousRetentionsBalance,
      retencionesAplicadas: s.retentionsApplied,
      saldoRetencionesNoAplicadas: s.retentionsCarryForward,
      igvAPagar: s.balanceToPay,
      saldoFavorSiguientePeriodo: s.balanceInFavor,
      split: s.split,
    },
    renta: renta
      ? {
          regime: renta.regime,
          ingresosNetosDelMes: renta.netRevenue,
          metodo: renta.methodLabel,
          metodoCodigo: renta.method,
          tasaPercent: renta.ratePercent,
          coeficiente: renta.coefficient,
          pagoACuenta: renta.amount,
        }
      : null,
    /** Casillas referenciales (verificar en el Formulario Virtual 621 vigente). */
    casillasReferenciales: {
      '100': s.salesTaxableBase,
      '101': s.netDebitIgv,
      '107': s.purchaseTaxableBase,
      '108': s.netCreditIgv,
      '145': s.previousCreditBalance,
      '171': s.perceptionsIgv,
      '168': s.previousPerceptionsBalance,
      '179': s.retentionsIgv,
      '176': s.previousRetentionsBalance,
      '301': renta?.netRevenue ?? null,
    },
    declaracionesAparte: {
      pdt626RetencionesIgvPracticadas: exportData.retencionesTotal,
      pdt697PercepcionesPracticadas: exportData.percepcionesTotal,
      retencionesRenta4taPracticadas: exportData.retencionesRenta4taTotal,
    },
    otherTaxes: {
      detraccionesTotal: exportData.detraccionesTotal,
      retencionesTotal: exportData.retencionesTotal,
      percepcionesTotal: exportData.percepcionesTotal,
    },
    sunatLoadHint:
      'Paquete de referencia MARKAP. Transcriba los montos al Formulario Virtual 621 en SOL; las casillas son referenciales.',
  };
}

export function buildPlameDraftPackage(input: {
  ruc: string;
  legalName: string;
  year: number;
  month: number;
}): Record<string, unknown> {
  return {
    form: 'PLAME',
    generator: 'MARKAP-CONTABILIDAD',
    version: '0.1-draft',
    taxpayer: { ruc: input.ruc, legalName: input.legalName },
    period: {
      year: input.year,
      month: input.month,
      label: `${input.year}-${String(input.month).padStart(2, '0')}`,
    },
    employees: [],
    totals: {
      grossRemuneration: '0.00',
      onp: '0.00',
      essalud: '0.00',
      incomeTaxWithheld: '0.00',
    },
    note: 'Borrador estructural. Integración PLAME completa requiere módulo RRHH.',
  };
}
