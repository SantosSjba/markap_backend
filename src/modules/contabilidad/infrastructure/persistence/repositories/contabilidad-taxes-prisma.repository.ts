import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  formatDateOnly,
  parseDateOnly,
} from '../../../../../shared/domain/utils/peru-date.util';
import {
  Atomic,
  PrismaService,
} from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import {
  CONTABILIDAD_PURCHASE_CREDIT_NOTE_STATUS,
  CONTABILIDAD_PURCHASE_STATUS,
} from '../../../domain/constants/contabilidad-purchases.defaults';
import {
  CONTABILIDAD_SALES_CREDIT_NOTE_STATUS,
  CONTABILIDAD_SALES_STATUS,
} from '../../../domain/constants/contabilidad-sales.defaults';
import { CONTABILIDAD_DOCUMENT_STATUS } from '../../../domain/constants/contabilidad-documents.defaults';
import { CONTABILIDAD_JOURNAL_SOURCE_TYPE } from '../../../domain/constants/contabilidad-journal.defaults';
import { CONTABILIDAD_ACCOUNTS } from '../../../domain/constants/contabilidad-pcge-accounts';
import {
  CONTABILIDAD_DEFAULT_DETRACTION_RATES,
  CONTABILIDAD_DETRACTION_ACCOUNT_CODE,
  CONTABILIDAD_DETRACTION_STATUS,
  CONTABILIDAD_PAYABLE_ACCOUNT_CODE,
  CONTABILIDAD_PERCEPTION_ACCOUNT_CODE,
  CONTABILIDAD_RENTA_4TA_ACCOUNT_CODE,
  CONTABILIDAD_RETENTION_ACCOUNT_CODE,
  CONTABILIDAD_RETENTION_TYPE,
  CONTABILIDAD_TAX_RECORD_STATUS,
  CONTABILIDAD_WITHHOLDING_DIRECTION,
} from '../../../domain/constants/contabilidad-taxes.defaults';
import {
  CONTABILIDAD_TREASURY_MOVEMENT_TYPE,
  CONTABILIDAD_TREASURY_ORIGIN_TYPE,
  CONTABILIDAD_TREASURY_SOURCE_TYPE,
} from '../../../domain/constants/contabilidad-treasury.defaults';
import type { ContabilidadAccountRepository } from '../../../domain/repositories/contabilidad-account.repository';
import { CONTABILIDAD_ACCOUNT_REPOSITORY } from '../../../domain/repositories/contabilidad-account.repository';
import type {
  ContabilidadJournalLineInput,
  ContabilidadJournalRepository,
} from '../../../domain/repositories/contabilidad-journal.repository';
import { CONTABILIDAD_JOURNAL_REPOSITORY } from '../../../domain/repositories/contabilidad-journal.repository';
import type {
  CancelWithholdingInput,
  ContabilidadDetraccionDto,
  ContabilidadDetraccionRateDto,
  ContabilidadIgvSummaryDto,
  ContabilidadPdt621ExportDto,
  ContabilidadPerceptionDto,
  ContabilidadRetentionDto,
  ContabilidadWithholdingListFilters,
  ContabilidadTaxesRepository,
  CreateDetraccionInput,
  CreatePerceptionInput,
  CreateRetentionInput,
  PayDetraccionInput,
} from '../../../domain/repositories/contabilidad-taxes.repository';
import type { ContabilidadTreasuryRepository } from '../../../domain/repositories/contabilidad-treasury.repository';
import { CONTABILIDAD_TREASURY_REPOSITORY } from '../../../domain/repositories/contabilidad-treasury.repository';
import {
  parsePenAmount,
  roundPenAmount,
} from '../../../domain/utils/contabilidad-journal-amounts';
import type { ContabilidadTaxParametersRepository } from '../../../domain/repositories/contabilidad-tax-parameters.repository';
import { CONTABILIDAD_TAX_PARAMETERS_REPOSITORY } from '../../../domain/repositories/contabilidad-tax-parameters.repository';
import {
  chainIgvLiquidations,
  type ContabilidadIgvPeriodMovements,
  igvIpmFromDocuments,
} from '../../../domain/utils/contabilidad-igv-liquidation.util';
import {
  periodReferenceDate,
  splitIgvIpm,
  taxParamsAt,
} from '../../../domain/utils/contabilidad-tax-params.util';
import { invoiceOpenBalance } from '../../../domain/utils/contabilidad-settlement.util';
import {
  computeDetraccion,
  isRateValidOn,
} from '../../../domain/utils/contabilidad-withholding.util';
import {
  applyPurchaseInvoiceDelta,
  applySalesInvoiceDelta,
  lockPurchaseInvoice,
  lockSalesInvoice,
  purchasePayableToSupplier,
  salesInvoiceState,
} from '../helpers/contabilidad-invoice-balance.helper';
import { ContabilidadTaxesPrismaMapper } from '../mappers/contabilidad-taxes-prisma.mapper';

/** Notas de compra: solo las de comprobantes con crédito fiscal (o sin vínculo, registros antiguos). */
const PURCHASE_NOTE_WITH_CREDIT = {
  OR: [{ invoiceId: null }, { invoice: { hasIgvCredit: true } }],
};

const invoiceRefSelect = { select: { series: true, number: true } } as const;

const detraccionInclude = {
  purchaseInvoice: invoiceRefSelect,
  salesInvoice: invoiceRefSelect,
  rate: { select: { description: true } },
} as const;

const retentionInclude = {
  purchaseInvoice: invoiceRefSelect,
  salesInvoice: invoiceRefSelect,
} as const;

const perceptionInclude = {
  salesInvoice: invoiceRefSelect,
  purchaseInvoice: invoiceRefSelect,
} as const;

function sumDecimal(rows: {
  _sum: {
    amount?: { toString(): string } | number | null;
    igvAmount?: { toString(): string } | number | null;
  };
}) {
  const val = rows._sum.amount ?? rows._sum.igvAmount ?? 0;
  return Number(val);
}

@Injectable()
export class ContabilidadTaxesPrismaRepository implements ContabilidadTaxesRepository {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CONTABILIDAD_JOURNAL_REPOSITORY)
    private readonly journal: ContabilidadJournalRepository,
    @Inject(CONTABILIDAD_ACCOUNT_REPOSITORY)
    private readonly accounts: ContabilidadAccountRepository,
    @Inject(CONTABILIDAD_TREASURY_REPOSITORY)
    private readonly treasury: ContabilidadTreasuryRepository,
    @Inject(CONTABILIDAD_TAX_PARAMETERS_REPOSITORY)
    private readonly taxParameters: ContabilidadTaxParametersRepository,
  ) {}

  private async resolveAccountId(
    applicationId: string,
    code: string,
  ): Promise<string> {
    const account = await this.accounts.findByCode(applicationId, code);
    if (!account?.isActive || !account.isMovement) {
      throw new Error(`Cuenta PCGE ${code} no disponible`);
    }
    return account.id;
  }

  /**
   * Sincroniza la tabla de detracciones de forma idempotente: crea los códigos
   * faltantes y corrige descripción/tasa/umbral/vigencia de los existentes
   * (filas sembradas antes con códigos o tasas erróneos).
   */
  async ensureDefaults(applicationId: string): Promise<void> {
    const existing = await this.prisma.contabilidadDetraccionRate.findMany({
      where: { applicationId },
      select: {
        sunatCode: true,
        description: true,
        ratePercent: true,
        minAmount: true,
        annex: true,
        validFrom: true,
      },
    });
    const byCode = new Map(existing.map((r) => [r.sunatCode, r]));
    for (const def of CONTABILIDAD_DEFAULT_DETRACTION_RATES) {
      const current = byCode.get(def.sunatCode);
      const data = {
        description: def.description,
        ratePercent: def.ratePercent,
        minAmount: def.minAmount,
        annex: def.annex,
        legalReference: 'RS 183-2004/SUNAT',
        validFrom: parseDateOnly(def.validFrom),
      };
      if (!current) {
        await this.prisma.contabilidadDetraccionRate.create({
          data: { applicationId, sunatCode: def.sunatCode, ...data },
        });
        continue;
      }
      const upToDate =
        current.description === def.description &&
        Number(current.ratePercent) === def.ratePercent &&
        Number(current.minAmount) === def.minAmount &&
        current.annex === def.annex &&
        current.validFrom !== null;
      if (upToDate) continue;
      await this.prisma.contabilidadDetraccionRate.update({
        where: {
          applicationId_sunatCode: {
            applicationId,
            sunatCode: def.sunatCode,
          },
        },
        data,
      });
    }
  }

  /**
   * Liquidación de IGV del periodo con arrastre: encadena todos los periodos de
   * la misma entidad legal hasta el solicitado (saldo a favor, percepciones y
   * retenciones sufridas no aplicadas).
   */
  async getIgvSummary(
    applicationId: string,
    periodId: string,
    igvPercent: number,
  ): Promise<ContabilidadIgvSummaryDto> {
    void igvPercent; // La tasa se obtiene de taxParamsAt (fecha del periodo).
    const period = await this.prisma.contabilidadPeriod.findFirst({
      where: { id: periodId, applicationId },
    });
    if (!period) throw new Error('Periodo no encontrado');

    const chainPeriods = await this.prisma.contabilidadPeriod.findMany({
      where: {
        applicationId,
        legalEntityId: period.legalEntityId,
        OR: [
          { year: { lt: period.year } },
          { year: period.year, month: { lte: period.month } },
        ],
      },
      select: { id: true, year: true, month: true },
      orderBy: [{ year: 'asc' }, { month: 'asc' }],
    });
    const ids = chainPeriods.map((p) => p.id);

    const [
      purchases,
      purchaseNc,
      purchaseNd,
      sales,
      salesNc,
      salesNd,
      retentions,
      perceptions,
    ] = await Promise.all([
      this.prisma.contabilidadPurchaseInvoice.groupBy({
        by: ['periodId'],
        where: {
          applicationId,
          periodId: { in: ids },
          status: { not: CONTABILIDAD_PURCHASE_STATUS.CANCELLED },
          // Solo comprobantes con derecho a crédito fiscal (boletas, recibos
          // por honorarios, tickets y otros quedan fuera al registrarse).
          hasIgvCredit: true,
        },
        _sum: { igvAmount: true, ipmAmount: true, taxableBase: true },
      }),
      this.prisma.contabilidadPurchaseCreditNote.groupBy({
        by: ['periodId'],
        where: {
          applicationId,
          periodId: { in: ids },
          status: CONTABILIDAD_PURCHASE_CREDIT_NOTE_STATUS.ACTIVE,
          ...PURCHASE_NOTE_WITH_CREDIT,
        },
        _sum: { igvAmount: true, ipmAmount: true, taxableBase: true },
      }),
      this.prisma.contabilidadPurchaseDebitNote.groupBy({
        by: ['periodId'],
        where: {
          applicationId,
          periodId: { in: ids },
          status: { not: CONTABILIDAD_DOCUMENT_STATUS.CANCELLED },
          ...PURCHASE_NOTE_WITH_CREDIT,
        },
        _sum: { igvAmount: true, ipmAmount: true, taxableBase: true },
      }),
      this.prisma.contabilidadSalesInvoice.groupBy({
        by: ['periodId'],
        where: {
          applicationId,
          periodId: { in: ids },
          status: { not: CONTABILIDAD_SALES_STATUS.CANCELLED },
        },
        _sum: { igvAmount: true, ipmAmount: true, taxableBase: true },
      }),
      this.prisma.contabilidadSalesCreditNote.groupBy({
        by: ['periodId'],
        where: {
          applicationId,
          periodId: { in: ids },
          status: CONTABILIDAD_SALES_CREDIT_NOTE_STATUS.ACTIVE,
        },
        _sum: { igvAmount: true, ipmAmount: true, taxableBase: true },
      }),
      this.prisma.contabilidadSalesDebitNote.groupBy({
        by: ['periodId'],
        where: {
          applicationId,
          periodId: { in: ids },
          status: { not: CONTABILIDAD_DOCUMENT_STATUS.CANCELLED },
        },
        _sum: { igvAmount: true, ipmAmount: true, taxableBase: true },
      }),
      this.prisma.contabilidadRetention.groupBy({
        by: ['periodId', 'direction'],
        where: {
          applicationId,
          periodId: { in: ids },
          status: CONTABILIDAD_TAX_RECORD_STATUS.ACTIVE,
          retentionType: CONTABILIDAD_RETENTION_TYPE.IGV,
        },
        _sum: { amount: true },
      }),
      this.prisma.contabilidadPerception.groupBy({
        by: ['periodId', 'direction'],
        where: {
          applicationId,
          periodId: { in: ids },
          status: CONTABILIDAD_TAX_RECORD_STATUS.ACTIVE,
        },
        _sum: { amount: true },
      }),
    ]);

    const sumBy = (
      rows: {
        periodId: string;
        _sum: {
          igvAmount?: unknown;
          ipmAmount?: unknown;
          taxableBase?: unknown;
          amount?: unknown;
        };
      }[],
      field: 'igvAmount' | 'ipmAmount' | 'taxableBase' | 'amount',
      filter?: (row: { direction?: string }) => boolean,
    ) => {
      const map = new Map<string, number>();
      for (const row of rows) {
        if (filter && !filter(row as { direction?: string })) continue;
        const value = Number(row._sum[field] ?? 0);
        map.set(row.periodId, (map.get(row.periodId) ?? 0) + value);
      }
      return map;
    };
    const suffered = (r: { direction?: string }) =>
      r.direction === CONTABILIDAD_WITHHOLDING_DIRECTION.SUFFERED;
    const practiced = (r: { direction?: string }) => !suffered(r);

    const maps = {
      purchaseIgv: sumBy(purchases, 'igvAmount'),
      purchaseIpm: sumBy(purchases, 'ipmAmount'),
      purchaseNcIpm: sumBy(purchaseNc, 'ipmAmount'),
      purchaseNdIpm: sumBy(purchaseNd, 'ipmAmount'),
      salesIpm: sumBy(sales, 'ipmAmount'),
      salesNcIpm: sumBy(salesNc, 'ipmAmount'),
      salesNdIpm: sumBy(salesNd, 'ipmAmount'),
      purchaseBase: sumBy(purchases, 'taxableBase'),
      purchaseNcIgv: sumBy(purchaseNc, 'igvAmount'),
      purchaseNcBase: sumBy(purchaseNc, 'taxableBase'),
      purchaseNdIgv: sumBy(purchaseNd, 'igvAmount'),
      purchaseNdBase: sumBy(purchaseNd, 'taxableBase'),
      salesIgv: sumBy(sales, 'igvAmount'),
      salesBase: sumBy(sales, 'taxableBase'),
      salesNcIgv: sumBy(salesNc, 'igvAmount'),
      salesNcBase: sumBy(salesNc, 'taxableBase'),
      salesNdIgv: sumBy(salesNd, 'igvAmount'),
      salesNdBase: sumBy(salesNd, 'taxableBase'),
      retSuffered: sumBy(retentions, 'amount', suffered),
      retPracticed: sumBy(retentions, 'amount', practiced),
      percSuffered: sumBy(perceptions, 'amount', suffered),
      percPracticed: sumBy(perceptions, 'amount', practiced),
    };
    const get = (m: Map<string, number>, id: string) =>
      roundPenAmount(m.get(id) ?? 0);

    const movements: ContabilidadIgvPeriodMovements[] = ids.map((id) => ({
      salesDebitIgv: roundPenAmount(
        get(maps.salesIgv, id) + get(maps.salesNdIgv, id),
      ),
      salesCreditNoteIgv: get(maps.salesNcIgv, id),
      purchaseCreditIgv: roundPenAmount(
        get(maps.purchaseIgv, id) + get(maps.purchaseNdIgv, id),
      ),
      purchaseCreditNoteIgv: get(maps.purchaseNcIgv, id),
      perceptionsSuffered: get(maps.percSuffered, id),
      retentionsSuffered: get(maps.retSuffered, id),
      retentionsPracticed: get(maps.retPracticed, id),
      perceptionsPracticed: get(maps.percPracticed, id),
    }));
    const chain = chainIgvLiquidations(movements);
    const idx = ids.indexOf(periodId);
    const liq = chain[idx];
    const mov = movements[idx];
    const previous = idx > 0 ? chain[idx - 1] : null;

    const [tables, settings] = await Promise.all([
      this.taxParameters.loadTables(),
      this.prisma.contabilidadAppSettings.findUnique({
        where: { applicationId },
        select: { igvRateMode: true, igvPercent: true, taxRegime: true },
      }),
    ]);
    const params = taxParamsAt(
      tables,
      periodReferenceDate(period.year, period.month),
      {
        igvRateMode: settings?.igvRateMode,
        customIgvPercent: settings ? Number(settings.igvPercent) : null,
        taxRegime: settings?.taxRegime,
      },
    );
    const fmtSplit = (s: { igv: number; ipm: number }) => ({
      igv: s.igv.toFixed(2),
      ipm: s.ipm.toFixed(2),
    });
    const splitOf = (amount: number) =>
      fmtSplit(splitIgvIpm(amount, params.igv));
    // Débito y crédito: IGV e IPM tal como se registraron en cada comprobante.
    const debitSplit = igvIpmFromDocuments(
      liq.debitoFiscal,
      get(maps.salesIpm, periodId) +
        get(maps.salesNdIpm, periodId) -
        get(maps.salesNcIpm, periodId),
      params.igv,
    );
    const creditSplit = igvIpmFromDocuments(
      liq.creditoFiscal,
      get(maps.purchaseIpm, periodId) +
        get(maps.purchaseNdIpm, periodId) -
        get(maps.purchaseNcIpm, periodId),
      params.igv,
    );
    const f = (n: number) => roundPenAmount(n).toFixed(2);

    return {
      periodId,
      year: period.year,
      month: period.month,
      igvPercent: params.igv.totalPercent,
      igvOnlyPercent: params.igv.igvPercent,
      ipmPercent: params.igv.ipmPercent,
      salesTaxableBase: f(
        get(maps.salesBase, periodId) +
          get(maps.salesNdBase, periodId) -
          get(maps.salesNcBase, periodId),
      ),
      purchaseTaxableBase: f(
        get(maps.purchaseBase, periodId) +
          get(maps.purchaseNdBase, periodId) -
          get(maps.purchaseNcBase, periodId),
      ),
      purchaseCreditIgv: f(mov.purchaseCreditIgv),
      purchaseCreditNoteIgv: f(mov.purchaseCreditNoteIgv),
      salesDebitIgv: f(mov.salesDebitIgv),
      salesCreditNoteIgv: f(mov.salesCreditNoteIgv),
      retentionsIgv: f(mov.retentionsSuffered),
      perceptionsIgv: f(mov.perceptionsSuffered),
      netDebitIgv: f(liq.debitoFiscal),
      netCreditIgv: f(liq.creditoFiscal),
      previousCreditBalance: f(liq.saldoFavorAnterior),
      taxResult: f(liq.impuestoResultante),
      ownTaxPayable: f(liq.igvPropioPorPagar),
      previousPerceptionsBalance: f(previous?.saldoPercepcionesSiguiente ?? 0),
      perceptionsApplied: f(liq.percepcionesAplicadas),
      perceptionsCarryForward: f(liq.saldoPercepcionesSiguiente),
      previousRetentionsBalance: f(previous?.saldoRetencionesSiguiente ?? 0),
      retentionsApplied: f(liq.retencionesAplicadas),
      retentionsCarryForward: f(liq.saldoRetencionesSiguiente),
      balanceToPay: f(liq.igvAPagar),
      balanceInFavor: f(liq.saldoFavorSiguiente),
      practiced: {
        retentionsPdt626: f(liq.pdt626RetencionesAPagar),
        perceptionsPdt697: f(liq.pdt697PercepcionesAPagar),
      },
      split: {
        debit: fmtSplit(debitSplit),
        credit: fmtSplit(creditSplit),
        payable: splitOf(liq.igvAPagar),
      },
    };
  }

  async getPdt621Export(
    applicationId: string,
    periodId: string,
    company: { ruc: string; legalName: string },
    igvPercent: number,
  ): Promise<ContabilidadPdt621ExportDto> {
    const igvSummary = await this.getIgvSummary(
      applicationId,
      periodId,
      igvPercent,
    );
    const [detracciones, renta4ta] = await Promise.all([
      this.prisma.contabilidadDetraccion.aggregate({
        where: {
          applicationId,
          periodId,
          status: CONTABILIDAD_DETRACTION_STATUS.PAID,
        },
        _sum: { amount: true },
      }),
      this.prisma.contabilidadRetention.aggregate({
        where: {
          applicationId,
          periodId,
          status: CONTABILIDAD_TAX_RECORD_STATUS.ACTIVE,
          retentionType: CONTABILIDAD_RETENTION_TYPE.RENTA,
          direction: CONTABILIDAD_WITHHOLDING_DIRECTION.PRACTICED,
        },
        _sum: { amount: true },
      }),
    ]);

    return {
      periodId,
      year: igvSummary.year,
      month: igvSummary.month,
      ruc: company.ruc,
      legalName: company.legalName,
      igvSummary,
      detraccionesTotal: roundPenAmount(sumDecimal(detracciones)).toFixed(2),
      retencionesTotal: igvSummary.practiced.retentionsPdt626,
      percepcionesTotal: igvSummary.practiced.perceptionsPdt697,
      retencionesRenta4taTotal: roundPenAmount(sumDecimal(renta4ta)).toFixed(2),
      generatedAt: new Date().toISOString(),
    };
  }

  /** Tasas activas; con `onDate` (AAAA-MM-DD) solo las vigentes a esa fecha. */
  async listDetraccionRates(
    applicationId: string,
    onDate?: string,
  ): Promise<ContabilidadDetraccionRateDto[]> {
    await this.ensureDefaults(applicationId);
    const rows = await this.prisma.contabilidadDetraccionRate.findMany({
      where: { applicationId, isActive: true },
      orderBy: { sunatCode: 'asc' },
    });
    return rows
      .filter(
        (row) =>
          !onDate ||
          isRateValidOn(
            onDate,
            row.validFrom ? formatDateOnly(row.validFrom) : null,
            row.validTo ? formatDateOnly(row.validTo) : null,
          ),
      )
      .map((row) => ContabilidadTaxesPrismaMapper.toDetraccionRate(row));
  }

  async listDetracciones(
    applicationId: string,
    filters: ContabilidadWithholdingListFilters,
  ): Promise<ContabilidadDetraccionDto[]> {
    const rows = await this.prisma.contabilidadDetraccion.findMany({
      where: {
        applicationId,
        periodId: filters.periodId || undefined,
        status: filters.status || undefined,
        salesInvoiceId: filters.salesInvoiceId || undefined,
        purchaseInvoiceId: filters.purchaseInvoiceId || undefined,
      },
      include: detraccionInclude,
      orderBy: { operationDate: 'desc' },
    });
    return rows.map((row) => ContabilidadTaxesPrismaMapper.toDetraccion(row));
  }

  /**
   * Detracción vinculada a un comprobante (obligatorio), en la misma transacción:
   * - PRACTICED (compra): reserva el importe en la factura del proveedor; el
   *   asiento se genera al depositar (Dr 421 / Cr banco).
   * - SUFFERED (venta): el cliente ya depositó en la cuenta del Banco de la
   *   Nación de la empresa: Dr 1042 / Cr 1212 y rebaja el saldo por cobrar.
   */
  @Atomic()
  async createDetraccion(
    applicationId: string,
    input: CreateDetraccionInput,
    createdBy?: string | null,
  ): Promise<ContabilidadDetraccionDto> {
    const direction =
      input.direction ?? CONTABILIDAD_WITHHOLDING_DIRECTION.PRACTICED;
    const base = roundPenAmount(parsePenAmount(input.baseAmount));
    if (!(base > 0)) throw new Error('Monto base de la detracción inválido');
    let ratePercent =
      input.ratePercent !== undefined && input.ratePercent !== ''
        ? Number(input.ratePercent)
        : 0;
    let minAmount: number | null = null;
    if (input.rateId) {
      const rate = await this.prisma.contabilidadDetraccionRate.findFirst({
        where: { id: input.rateId, applicationId },
      });
      if (!rate) throw new Error('Tasa de detracción no encontrada');
      if (
        !isRateValidOn(
          input.operationDate,
          rate.validFrom ? formatDateOnly(rate.validFrom) : null,
          rate.validTo ? formatDateOnly(rate.validTo) : null,
        )
      )
        throw new Error('La tasa de detracción no está vigente a esa fecha.');
      ratePercent = Number(rate.ratePercent);
      minAmount = Number(rate.minAmount);
    }
    let amount: number;
    if (input.amount !== undefined && input.amount !== '') {
      amount = roundPenAmount(parsePenAmount(input.amount));
    } else {
      const computed = computeDetraccion({
        totalWithIgv: base,
        ratePercent,
        minAmount,
      });
      if (!computed.applies)
        throw new Error(computed.reason ?? 'La operación no está sujeta.');
      amount = computed.amount;
    }
    if (!(amount > 0)) throw new Error('Importe de detracción inválido');

    const id = randomUUID();
    const common = {
      id,
      applicationId,
      periodId: input.periodId,
      direction,
      rateId: input.rateId ?? null,
      certificateNumber: input.certificateNumber.trim(),
      operationDate: parseDateOnly(input.operationDate),
      baseAmount: base,
      ratePercent,
      amount,
      createdBy: createdBy ?? null,
    };

    if (direction === CONTABILIDAD_WITHHOLDING_DIRECTION.SUFFERED) {
      if (!input.salesInvoiceId)
        throw new Error('Indique el comprobante de venta de la detracción.');
      await lockSalesInvoice(this.prisma, input.salesInvoiceId);
      const invoice = await this.prisma.contabilidadSalesInvoice.findFirst({
        where: { applicationId, id: input.salesInvoiceId },
        include: { customer: true },
      });
      if (!invoice) throw new Error('Comprobante de venta no encontrado');
      if (invoice.status === CONTABILIDAD_SALES_STATUS.CANCELLED)
        throw new Error('El comprobante está anulado.');
      const open = invoiceOpenBalance(salesInvoiceState(invoice));
      if (amount > open + 0.001)
        throw new Error(
          'La detracción supera el saldo pendiente del comprobante.',
        );
      const auxiliaryDoc = `${invoice.series}-${invoice.number}`;
      const journal = await this.journal.createAndPost(
        applicationId,
        {
          periodId: input.periodId,
          entryDate: input.operationDate,
          description: `Detracción depositada por el cliente ${input.certificateNumber} — ${invoice.customer.businessName}`,
          lines: [
            {
              accountId: await this.resolveAccountId(
                applicationId,
                CONTABILIDAD_DETRACTION_ACCOUNT_CODE,
              ),
              debit: amount,
              auxiliaryDoc,
            },
            {
              accountId: await this.resolveAccountId(
                applicationId,
                CONTABILIDAD_ACCOUNTS.RECEIVABLE,
              ),
              credit: amount,
              auxiliaryRuc: invoice.customer.ruc,
              auxiliaryDoc,
            },
          ],
          sourceType: CONTABILIDAD_JOURNAL_SOURCE_TYPE.DETRACCION,
          sourceId: id,
        },
        createdBy,
      );
      await this.prisma.contabilidadDetraccion.create({
        data: {
          ...common,
          salesInvoiceId: invoice.id,
          supplierRuc: invoice.customer.ruc,
          supplierName: invoice.customer.businessName,
          status: CONTABILIDAD_DETRACTION_STATUS.PAID,
          paidAt: new Date(),
          journalEntryId: journal.id,
        },
      });
      await applySalesInvoiceDelta(this.prisma, invoice.id, {
        detraccion: amount,
      });
    } else {
      if (!input.purchaseInvoiceId)
        throw new Error('Indique la factura de compra de la detracción.');
      await lockPurchaseInvoice(this.prisma, input.purchaseInvoiceId);
      const invoice = await this.prisma.contabilidadPurchaseInvoice.findFirst({
        where: { applicationId, id: input.purchaseInvoiceId },
        include: { supplier: true },
      });
      if (!invoice) throw new Error('Factura de compra no encontrada');
      if (invoice.status === CONTABILIDAD_PURCHASE_STATUS.CANCELLED)
        throw new Error('La factura está anulada.');
      if (amount > purchasePayableToSupplier(invoice) + 0.001)
        throw new Error(
          'La detracción supera el saldo pendiente de pago de la factura.',
        );
      await this.prisma.contabilidadDetraccion.create({
        data: {
          ...common,
          purchaseInvoiceId: invoice.id,
          supplierRuc: invoice.supplier.ruc,
          supplierName: invoice.supplier.businessName,
          status: CONTABILIDAD_DETRACTION_STATUS.PENDING,
        },
      });
      await applyPurchaseInvoiceDelta(this.prisma, invoice.id, {
        detraccion: amount,
      });
    }

    const row = await this.prisma.contabilidadDetraccion.findUniqueOrThrow({
      where: { id },
      include: detraccionInclude,
    });
    return ContabilidadTaxesPrismaMapper.toDetraccion(row);
  }

  /**
   * Depósito de la detracción en la cuenta del Banco de la Nación del
   * proveedor: Dr 421 / Cr caja o banco (en soles) y cancela esa parte de la
   * factura. Las detracciones registradas con la versión anterior (que ya
   * abonaron 421 al crearse) se cancelan contra 1042 como entonces.
   */
  @Atomic()
  async payDetraccion(
    applicationId: string,
    id: string,
    input: PayDetraccionInput,
    createdBy?: string | null,
  ): Promise<ContabilidadDetraccionDto> {
    await // eslint-disable-next-line no-restricted-properties -- Bloqueo transaccional de lectura; no modifica filas.
    this.prisma
      .$queryRaw`SELECT id FROM contabilidad_detracciones WHERE id = ${id} FOR UPDATE`;
    const existing = await this.prisma.contabilidadDetraccion.findFirst({
      where: { id, applicationId },
    });
    if (!existing) throw new Error('Detracción no encontrada');
    if (existing.status === CONTABILIDAD_DETRACTION_STATUS.PAID)
      throw new Error('Detracción ya pagada');
    if (existing.direction === CONTABILIDAD_WITHHOLDING_DIRECTION.SUFFERED)
      throw new Error('La detracción de una venta la deposita el cliente.');
    if (
      input.sourceType === CONTABILIDAD_TREASURY_SOURCE_TYPE.BANK &&
      input.bankAccountId
    ) {
      const bank = await this.prisma.contabilidadBankAccount.findFirst({
        where: { applicationId, id: input.bankAccountId },
        select: { currency: true },
      });
      if (bank && bank.currency.trim().toUpperCase() !== 'PEN')
        throw new Error('La detracción se deposita en soles.');
    }

    const legacy = existing.journalEntryId != null;
    const linkedInvoiceId = legacy ? null : existing.purchaseInvoiceId;
    if (linkedInvoiceId)
      await lockPurchaseInvoice(this.prisma, linkedInvoiceId);
    const offsetAccountId = await this.resolveAccountId(
      applicationId,
      legacy
        ? CONTABILIDAD_DETRACTION_ACCOUNT_CODE
        : CONTABILIDAD_PAYABLE_ACCOUNT_CODE,
    );
    const movement = await this.treasury.createMovementWithJournal(
      applicationId,
      {
        periodId: existing.periodId,
        movementType: CONTABILIDAD_TREASURY_MOVEMENT_TYPE.OUT,
        sourceType: input.sourceType,
        cashBoxId:
          input.sourceType === CONTABILIDAD_TREASURY_SOURCE_TYPE.CASH
            ? input.cashBoxId
            : null,
        bankAccountId:
          input.sourceType === CONTABILIDAD_TREASURY_SOURCE_TYPE.BANK
            ? input.bankAccountId
            : null,
        offsetAccountId,
        amount: Number(existing.amount),
        movementDate: input.paymentDate,
        description: input.description.trim(),
        originType: CONTABILIDAD_TREASURY_ORIGIN_TYPE.DETRACCION,
        journalSourceType: CONTABILIDAD_JOURNAL_SOURCE_TYPE.DETRACCION,
        journalSourceId: existing.id,
        auxiliaryRuc: existing.supplierRuc,
        auxiliaryDoc: existing.certificateNumber,
      },
      createdBy,
    );

    const row = await this.prisma.contabilidadDetraccion.update({
      where: { id },
      data: {
        status: CONTABILIDAD_DETRACTION_STATUS.PAID,
        paidAt: new Date(),
        treasuryMovementId: movement.id,
        updatedBy: createdBy ?? null,
      },
      include: detraccionInclude,
    });
    if (linkedInvoiceId)
      await applyPurchaseInvoiceDelta(this.prisma, linkedInvoiceId, {
        detraccionPaid: Number(existing.amount),
      });
    return ContabilidadTaxesPrismaMapper.toDetraccion(row);
  }

  async listRetentions(
    applicationId: string,
    filters: ContabilidadWithholdingListFilters & { retentionType?: string },
  ): Promise<ContabilidadRetentionDto[]> {
    const rows = await this.prisma.contabilidadRetention.findMany({
      where: {
        applicationId,
        periodId: filters.periodId || undefined,
        retentionType: filters.retentionType || undefined,
        status: filters.status || undefined,
        salesInvoiceId: filters.salesInvoiceId || undefined,
        purchaseInvoiceId: filters.purchaseInvoiceId || undefined,
      },
      include: retentionInclude,
      orderBy: { issueDate: 'desc' },
    });
    return rows.map((row) => ContabilidadTaxesPrismaMapper.toRetention(row));
  }

  /**
   * Retención vinculada a un comprobante (obligatorio), en la misma transacción:
   * - PRACTICED (compra): la empresa retuvo al proveedor. IGV: Dr 421 / Cr 40114;
   *   renta de 4ta: Dr 424 / Cr 40172. Rebaja lo que se paga al proveedor.
   * - SUFFERED (venta, solo IGV): el cliente agente retuvo. Dr 40114 / Cr 1212.
   */
  @Atomic()
  async createRetention(
    applicationId: string,
    input: CreateRetentionInput,
    createdBy?: string | null,
  ): Promise<ContabilidadRetentionDto> {
    const direction =
      input.direction ?? CONTABILIDAD_WITHHOLDING_DIRECTION.PRACTICED;
    const isRenta = input.retentionType === CONTABILIDAD_RETENTION_TYPE.RENTA;
    const base = roundPenAmount(parsePenAmount(input.taxableBase));
    const ratePercent =
      input.ratePercent !== undefined && input.ratePercent !== ''
        ? Number(input.ratePercent)
        : 0;
    const amount =
      input.amount !== undefined && input.amount !== ''
        ? roundPenAmount(parsePenAmount(input.amount))
        : roundPenAmount((base * ratePercent) / 100);
    if (!(amount > 0)) throw new Error('Importe de retención inválido');

    const id = randomUUID();
    let lines: ContabilidadJournalLineInput[];
    let party: { ruc: string; name: string };
    let document: { type: string; series: string; number: string };
    let applyDelta: () => Promise<unknown>;

    if (direction === CONTABILIDAD_WITHHOLDING_DIRECTION.SUFFERED) {
      if (isRenta)
        throw new Error(
          'Solo se registran retenciones de IGV sufridas en ventas.',
        );
      if (!input.salesInvoiceId)
        throw new Error('Indique el comprobante de venta retenido.');
      await lockSalesInvoice(this.prisma, input.salesInvoiceId);
      const invoice = await this.prisma.contabilidadSalesInvoice.findFirst({
        where: { applicationId, id: input.salesInvoiceId },
        include: { customer: true },
      });
      if (!invoice) throw new Error('Comprobante de venta no encontrado');
      if (invoice.status === CONTABILIDAD_SALES_STATUS.CANCELLED)
        throw new Error('El comprobante está anulado.');
      if (amount > invoiceOpenBalance(salesInvoiceState(invoice)) + 0.001)
        throw new Error(
          'La retención supera el saldo pendiente del comprobante.',
        );
      party = {
        ruc: invoice.customer.ruc,
        name: invoice.customer.businessName,
      };
      document = {
        type: invoice.documentType,
        series: invoice.series,
        number: invoice.number,
      };
      lines = [
        {
          accountId: await this.resolveAccountId(
            applicationId,
            CONTABILIDAD_RETENTION_ACCOUNT_CODE,
          ),
          debit: amount,
          auxiliaryDoc: `${invoice.series}-${invoice.number}`,
        },
        {
          accountId: await this.resolveAccountId(
            applicationId,
            CONTABILIDAD_ACCOUNTS.RECEIVABLE,
          ),
          credit: amount,
          auxiliaryRuc: party.ruc,
          auxiliaryDoc: `${invoice.series}-${invoice.number}`,
        },
      ];
      applyDelta = () =>
        applySalesInvoiceDelta(this.prisma, invoice.id, { retention: amount });
    } else {
      if (!input.purchaseInvoiceId)
        throw new Error('Indique la factura de compra retenida.');
      await lockPurchaseInvoice(this.prisma, input.purchaseInvoiceId);
      const invoice = await this.prisma.contabilidadPurchaseInvoice.findFirst({
        where: { applicationId, id: input.purchaseInvoiceId },
        include: { supplier: true },
      });
      if (!invoice) throw new Error('Factura de compra no encontrada');
      if (invoice.status === CONTABILIDAD_PURCHASE_STATUS.CANCELLED)
        throw new Error('La factura está anulada.');
      if (amount > purchasePayableToSupplier(invoice) + 0.001)
        throw new Error(
          'La retención supera el saldo pendiente de pago de la factura.',
        );
      party = {
        ruc: invoice.supplier.ruc,
        name: invoice.supplier.businessName,
      };
      document = {
        type: invoice.documentType,
        series: invoice.series,
        number: invoice.number,
      };
      const payableCode =
        invoice.documentType === 'RECIBO_HONORARIOS'
          ? CONTABILIDAD_ACCOUNTS.FEES_PAYABLE
          : CONTABILIDAD_PAYABLE_ACCOUNT_CODE;
      lines = [
        {
          accountId: await this.resolveAccountId(applicationId, payableCode),
          debit: amount,
          auxiliaryRuc: party.ruc,
          auxiliaryDoc: `${invoice.series}-${invoice.number}`,
        },
        {
          accountId: await this.resolveAccountId(
            applicationId,
            isRenta
              ? CONTABILIDAD_RENTA_4TA_ACCOUNT_CODE
              : CONTABILIDAD_RETENTION_ACCOUNT_CODE,
          ),
          credit: amount,
          auxiliaryRuc: party.ruc,
          auxiliaryDoc: `${invoice.series}-${invoice.number}`,
        },
      ];
      applyDelta = () =>
        applyPurchaseInvoiceDelta(this.prisma, invoice.id, {
          retention: amount,
        });
    }

    const journal = await this.journal.createAndPost(
      applicationId,
      {
        periodId: input.periodId,
        entryDate: input.issueDate,
        description: `Retención ${isRenta ? 'renta 4ta' : 'IGV'} ${direction === CONTABILIDAD_WITHHOLDING_DIRECTION.SUFFERED ? 'sufrida' : 'practicada'} — ${party.name}`,
        lines,
        sourceType: CONTABILIDAD_JOURNAL_SOURCE_TYPE.RETENTION,
        sourceId: id,
      },
      createdBy,
    );

    await this.prisma.contabilidadRetention.create({
      data: {
        id,
        applicationId,
        periodId: input.periodId,
        retentionType: input.retentionType,
        direction,
        counterpartyRuc: party.ruc,
        counterpartyName: party.name,
        documentType: input.documentType ?? document.type,
        documentSeries: input.documentSeries ?? document.series,
        documentNumber: input.documentNumber ?? document.number,
        issueDate: parseDateOnly(input.issueDate),
        taxableBase: base,
        ratePercent,
        amount,
        purchaseInvoiceId:
          direction === CONTABILIDAD_WITHHOLDING_DIRECTION.SUFFERED
            ? null
            : (input.purchaseInvoiceId ?? null),
        salesInvoiceId:
          direction === CONTABILIDAD_WITHHOLDING_DIRECTION.SUFFERED
            ? (input.salesInvoiceId ?? null)
            : null,
        journalEntryId: journal.id,
        createdBy: createdBy ?? null,
      },
    });
    await applyDelta();

    const row = await this.prisma.contabilidadRetention.findUniqueOrThrow({
      where: { id },
      include: retentionInclude,
    });
    return ContabilidadTaxesPrismaMapper.toRetention(row);
  }

  async listPerceptions(
    applicationId: string,
    filters: ContabilidadWithholdingListFilters,
  ): Promise<ContabilidadPerceptionDto[]> {
    const rows = await this.prisma.contabilidadPerception.findMany({
      where: {
        applicationId,
        periodId: filters.periodId || undefined,
        status: filters.status || undefined,
        salesInvoiceId: filters.salesInvoiceId || undefined,
        purchaseInvoiceId: filters.purchaseInvoiceId || undefined,
      },
      include: perceptionInclude,
      orderBy: { issueDate: 'desc' },
    });
    return rows.map((row) => ContabilidadTaxesPrismaMapper.toPerception(row));
  }

  /**
   * Percepción vinculada a un comprobante (obligatorio), en la misma transacción:
   * - PRACTICED (venta): la empresa es agente; aumenta lo que cobra al cliente.
   *   Dr 1212 / Cr 40113. Se cobra junto con el comprobante.
   * - SUFFERED (compra): el proveedor agente percibió; aumenta lo que se le paga.
   *   Dr 40113 / Cr 421.
   */
  @Atomic()
  async createPerception(
    applicationId: string,
    input: CreatePerceptionInput,
    createdBy?: string | null,
  ): Promise<ContabilidadPerceptionDto> {
    const direction =
      input.direction ?? CONTABILIDAD_WITHHOLDING_DIRECTION.PRACTICED;
    const base = roundPenAmount(parsePenAmount(input.taxableBase));
    const ratePercent =
      input.ratePercent !== undefined && input.ratePercent !== ''
        ? Number(input.ratePercent)
        : 0;
    const amount =
      input.amount !== undefined && input.amount !== ''
        ? roundPenAmount(parsePenAmount(input.amount))
        : roundPenAmount((base * ratePercent) / 100);
    if (!(amount > 0)) throw new Error('Importe de percepción inválido');

    const id = randomUUID();
    const perceptionAccountId = await this.resolveAccountId(
      applicationId,
      CONTABILIDAD_PERCEPTION_ACCOUNT_CODE,
    );
    let party: { ruc: string; name: string };
    let lines: ContabilidadJournalLineInput[];
    let applyDelta: () => Promise<unknown>;

    if (direction === CONTABILIDAD_WITHHOLDING_DIRECTION.SUFFERED) {
      if (!input.purchaseInvoiceId)
        throw new Error('Indique la factura de compra con percepción.');
      await lockPurchaseInvoice(this.prisma, input.purchaseInvoiceId);
      const invoice = await this.prisma.contabilidadPurchaseInvoice.findFirst({
        where: { applicationId, id: input.purchaseInvoiceId },
        include: { supplier: true },
      });
      if (!invoice) throw new Error('Factura de compra no encontrada');
      if (invoice.status === CONTABILIDAD_PURCHASE_STATUS.CANCELLED)
        throw new Error('La factura está anulada.');
      party = {
        ruc: invoice.supplier.ruc,
        name: invoice.supplier.businessName,
      };
      const doc = `${invoice.series}-${invoice.number}`;
      lines = [
        {
          accountId: perceptionAccountId,
          debit: amount,
          auxiliaryRuc: party.ruc,
          auxiliaryDoc: doc,
        },
        {
          accountId: await this.resolveAccountId(
            applicationId,
            CONTABILIDAD_PAYABLE_ACCOUNT_CODE,
          ),
          credit: amount,
          auxiliaryRuc: party.ruc,
          auxiliaryDoc: doc,
        },
      ];
      applyDelta = () =>
        applyPurchaseInvoiceDelta(this.prisma, invoice.id, {
          perception: amount,
        });
    } else {
      if (!input.salesInvoiceId)
        throw new Error('Indique el comprobante de venta con percepción.');
      await lockSalesInvoice(this.prisma, input.salesInvoiceId);
      const invoice = await this.prisma.contabilidadSalesInvoice.findFirst({
        where: { applicationId, id: input.salesInvoiceId },
        include: { customer: true },
      });
      if (!invoice) throw new Error('Comprobante de venta no encontrado');
      if (invoice.status === CONTABILIDAD_SALES_STATUS.CANCELLED)
        throw new Error('El comprobante está anulado.');
      party = {
        ruc: invoice.customer.ruc,
        name: invoice.customer.businessName,
      };
      const doc = `${invoice.series}-${invoice.number}`;
      lines = [
        {
          accountId: await this.resolveAccountId(
            applicationId,
            CONTABILIDAD_ACCOUNTS.RECEIVABLE,
          ),
          debit: amount,
          auxiliaryRuc: party.ruc,
          auxiliaryDoc: doc,
        },
        {
          accountId: perceptionAccountId,
          credit: amount,
          auxiliaryRuc: party.ruc,
          auxiliaryDoc: doc,
        },
      ];
      applyDelta = () =>
        applySalesInvoiceDelta(this.prisma, invoice.id, { perception: amount });
    }

    const journal = await this.journal.createAndPost(
      applicationId,
      {
        periodId: input.periodId,
        entryDate: input.issueDate,
        description:
          input.description?.trim() ||
          `Percepción IGV ${direction === CONTABILIDAD_WITHHOLDING_DIRECTION.SUFFERED ? 'sufrida' : 'practicada'} — ${party.name}`,
        lines,
        sourceType: CONTABILIDAD_JOURNAL_SOURCE_TYPE.PERCEPTION,
        sourceId: id,
      },
      createdBy,
    );

    await this.prisma.contabilidadPerception.create({
      data: {
        id,
        applicationId,
        periodId: input.periodId,
        perceptionType: input.perceptionType,
        direction,
        customerRuc: party.ruc,
        customerName: party.name,
        salesInvoiceId:
          direction === CONTABILIDAD_WITHHOLDING_DIRECTION.SUFFERED
            ? null
            : (input.salesInvoiceId ?? null),
        purchaseInvoiceId:
          direction === CONTABILIDAD_WITHHOLDING_DIRECTION.SUFFERED
            ? (input.purchaseInvoiceId ?? null)
            : null,
        issueDate: parseDateOnly(input.issueDate),
        taxableBase: base,
        ratePercent,
        amount,
        journalEntryId: journal.id,
        createdBy: createdBy ?? null,
      },
    });
    await applyDelta();

    const row = await this.prisma.contabilidadPerception.findUniqueOrThrow({
      where: { id },
      include: perceptionInclude,
    });
    return ContabilidadTaxesPrismaMapper.toPerception(row);
  }

  // ───────────────────── Anulación de detracciones / retenciones / percepciones ─────────────────────

  /** Revierte un asiento de documento (origen DOCUMENT, fecha en periodo abierto). */
  private async reverseDocumentEntry(
    applicationId: string,
    journalEntryId: string,
    input: CancelWithholdingInput,
    cancelledBy?: string | null,
  ): Promise<void> {
    await this.journal.reverse(
      applicationId,
      journalEntryId,
      cancelledBy ?? null,
      {
        origin: 'DOCUMENT',
        reason: input.reason,
        reversalDate: input.reversalDate ?? null,
      },
    );
  }

  private cancelAudit(
    input: CancelWithholdingInput,
    cancelledBy?: string | null,
  ) {
    return {
      cancelledAt: new Date(),
      cancelledBy: cancelledBy ?? null,
      cancelReason: input.reason.trim(),
      updatedBy: cancelledBy ?? null,
    };
  }

  /**
   * Anula una detracción en la misma transacción (fila de la detracción y del
   * comprobante bloqueadas):
   * - Sufrida (venta): revierte Dr 1042 / Cr 1212 y devuelve el saldo por cobrar.
   * - Practicada pendiente: libera la reserva en la factura (sin asiento).
   * - Practicada depositada: anula el depósito (revierte Dr 421 / Cr banco) y
   *   devuelve la deuda con el proveedor.
   * Las detracciones de la versión anterior (asiento propio al crearse) solo
   * revierten su asiento y su depósito: no movían los acumulados de la factura.
   */
  @Atomic()
  async cancelDetraccion(
    applicationId: string,
    id: string,
    input: CancelWithholdingInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadDetraccionDto> {
    await // eslint-disable-next-line no-restricted-properties -- Bloqueo transaccional de lectura; no modifica filas.
    this.prisma
      .$queryRaw`SELECT id FROM contabilidad_detracciones WHERE id = ${id} FOR UPDATE`;
    const existing = await this.prisma.contabilidadDetraccion.findFirst({
      where: { id, applicationId },
    });
    if (!existing) throw new Error('Detracción no encontrada');
    if (existing.status === CONTABILIDAD_DETRACTION_STATUS.CANCELLED)
      throw new Error('La detracción ya está anulada.');
    const amount = Number(existing.amount);
    const paid = existing.status === CONTABILIDAD_DETRACTION_STATUS.PAID;

    if (existing.direction === CONTABILIDAD_WITHHOLDING_DIRECTION.SUFFERED) {
      if (existing.salesInvoiceId)
        await lockSalesInvoice(this.prisma, existing.salesInvoiceId);
      if (existing.journalEntryId)
        await this.reverseDocumentEntry(
          applicationId,
          existing.journalEntryId,
          input,
          cancelledBy,
        );
      if (existing.salesInvoiceId)
        await applySalesInvoiceDelta(this.prisma, existing.salesInvoiceId, {
          detraccion: -amount,
        });
    } else {
      const legacy = existing.journalEntryId != null;
      const invoiceId = legacy ? null : existing.purchaseInvoiceId;
      if (invoiceId) await lockPurchaseInvoice(this.prisma, invoiceId);
      if (paid && existing.treasuryMovementId)
        await this.treasury.cancelLinkedMovement(
          applicationId,
          existing.treasuryMovementId,
          { reason: input.reason, reversalDate: input.reversalDate },
          cancelledBy,
        );
      if (legacy)
        await this.reverseDocumentEntry(
          applicationId,
          existing.journalEntryId!,
          input,
          cancelledBy,
        );
      if (invoiceId)
        await applyPurchaseInvoiceDelta(this.prisma, invoiceId, {
          detraccion: -amount,
          ...(paid ? { detraccionPaid: -amount } : {}),
        });
    }

    const row = await this.prisma.contabilidadDetraccion.update({
      where: { id },
      data: {
        status: CONTABILIDAD_DETRACTION_STATUS.CANCELLED,
        ...this.cancelAudit(input, cancelledBy),
      },
      include: detraccionInclude,
    });
    return ContabilidadTaxesPrismaMapper.toDetraccion(row);
  }

  /**
   * Anula una retención: revierte su asiento y devuelve el saldo del
   * comprobante (venta: por cobrar; compra: por pagar al proveedor). La
   * retención de 4ta generada con el asiento de la factura se anula con la factura.
   */
  @Atomic()
  async cancelRetention(
    applicationId: string,
    id: string,
    input: CancelWithholdingInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadRetentionDto> {
    await // eslint-disable-next-line no-restricted-properties -- Bloqueo transaccional de lectura; no modifica filas.
    this.prisma
      .$queryRaw`SELECT id FROM contabilidad_retentions WHERE id = ${id} FOR UPDATE`;
    const existing = await this.prisma.contabilidadRetention.findFirst({
      where: { id, applicationId },
    });
    if (!existing) throw new Error('Retención no encontrada');
    if (existing.status === CONTABILIDAD_TAX_RECORD_STATUS.CANCELLED)
      throw new Error('La retención ya está anulada.');
    const amount = Number(existing.amount);

    if (existing.salesInvoiceId) {
      await lockSalesInvoice(this.prisma, existing.salesInvoiceId);
    } else if (existing.purchaseInvoiceId) {
      await lockPurchaseInvoice(this.prisma, existing.purchaseInvoiceId);
      const invoice = await this.prisma.contabilidadPurchaseInvoice.findFirst({
        where: { applicationId, id: existing.purchaseInvoiceId },
        select: { journalEntryId: true },
      });
      if (
        existing.journalEntryId &&
        invoice?.journalEntryId === existing.journalEntryId
      )
        throw new Error(
          'Esta retención se registró con el asiento de la factura: anule la factura.',
        );
    }
    if (existing.journalEntryId)
      await this.reverseDocumentEntry(
        applicationId,
        existing.journalEntryId,
        input,
        cancelledBy,
      );
    if (existing.salesInvoiceId)
      await applySalesInvoiceDelta(this.prisma, existing.salesInvoiceId, {
        retention: -amount,
      });
    else if (existing.purchaseInvoiceId)
      await applyPurchaseInvoiceDelta(this.prisma, existing.purchaseInvoiceId, {
        retention: -amount,
      });

    const row = await this.prisma.contabilidadRetention.update({
      where: { id },
      data: {
        status: CONTABILIDAD_TAX_RECORD_STATUS.CANCELLED,
        ...this.cancelAudit(input, cancelledBy),
      },
      include: retentionInclude,
    });
    return ContabilidadTaxesPrismaMapper.toRetention(row);
  }

  /**
   * Anula una percepción: revierte su asiento (y el cobro de tesorería de los
   * registros antiguos) y quita la percepción del saldo del comprobante.
   */
  @Atomic()
  async cancelPerception(
    applicationId: string,
    id: string,
    input: CancelWithholdingInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadPerceptionDto> {
    await // eslint-disable-next-line no-restricted-properties -- Bloqueo transaccional de lectura; no modifica filas.
    this.prisma
      .$queryRaw`SELECT id FROM contabilidad_perceptions WHERE id = ${id} FOR UPDATE`;
    const existing = await this.prisma.contabilidadPerception.findFirst({
      where: { id, applicationId },
    });
    if (!existing) throw new Error('Percepción no encontrada');
    if (existing.status === CONTABILIDAD_TAX_RECORD_STATUS.CANCELLED)
      throw new Error('La percepción ya está anulada.');
    const amount = Number(existing.amount);

    if (existing.salesInvoiceId)
      await lockSalesInvoice(this.prisma, existing.salesInvoiceId);
    else if (existing.purchaseInvoiceId)
      await lockPurchaseInvoice(this.prisma, existing.purchaseInvoiceId);

    let movementJournalId: string | null = null;
    if (existing.treasuryMovementId) {
      const movement = await this.prisma.contabilidadTreasuryMovement.findFirst(
        {
          where: { applicationId, id: existing.treasuryMovementId },
          select: { status: true, journalEntryId: true },
        },
      );
      if (
        movement &&
        movement.status !== CONTABILIDAD_DOCUMENT_STATUS.CANCELLED
      ) {
        movementJournalId = movement.journalEntryId;
        await this.treasury.cancelLinkedMovement(
          applicationId,
          existing.treasuryMovementId,
          { reason: input.reason, reversalDate: input.reversalDate },
          cancelledBy,
        );
      }
    }
    if (
      existing.journalEntryId &&
      existing.journalEntryId !== movementJournalId
    )
      await this.reverseDocumentEntry(
        applicationId,
        existing.journalEntryId,
        input,
        cancelledBy,
      );
    if (existing.salesInvoiceId)
      await applySalesInvoiceDelta(this.prisma, existing.salesInvoiceId, {
        perception: -amount,
      });
    else if (existing.purchaseInvoiceId)
      await applyPurchaseInvoiceDelta(this.prisma, existing.purchaseInvoiceId, {
        perception: -amount,
      });

    const row = await this.prisma.contabilidadPerception.update({
      where: { id },
      data: {
        status: CONTABILIDAD_TAX_RECORD_STATUS.CANCELLED,
        ...this.cancelAudit(input, cancelledBy),
      },
      include: perceptionInclude,
    });
    return ContabilidadTaxesPrismaMapper.toPerception(row);
  }
}
