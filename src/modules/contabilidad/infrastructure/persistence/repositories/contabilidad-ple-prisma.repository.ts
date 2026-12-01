import { Injectable } from '@nestjs/common';
import { formatDateOnly } from '../../../../../shared/domain/utils/peru-date.util';
import { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import { CONTABILIDAD_TAX_REGIMES } from '../../../domain/constants/contabilidad-config.defaults';
import { accountBalanceFromTotals } from '../../../domain/constants/contabilidad-financial.defaults';
import {
  CONTABILIDAD_JOURNAL_EFFECTIVE_STATUSES,
  CONTABILIDAD_JOURNAL_STATUS,
} from '../../../domain/constants/contabilidad-journal.defaults';
import { CONTABILIDAD_DOCUMENT_STATUS } from '../../../domain/constants/contabilidad-documents.defaults';
import { CONTABILIDAD_INVENTORY_MOVEMENT_STATUS } from '../../../domain/constants/contabilidad-inventory.defaults';
import { CONTABILIDAD_ACCOUNT_TYPES } from '../../../domain/constants/contabilidad-pcge.defaults';
import {
  CONTABILIDAD_PLE_BANK_CODES,
  CONTABILIDAD_PLE_BOOK_CODE,
  CONTABILIDAD_PLE_BOOKS,
  CONTABILIDAD_PLE_STATUS,
  CONTABILIDAD_SUNAT_DOC_TYPE,
  isValidPleBookCode,
} from '../../../domain/constants/contabilidad-ple.defaults';
import {
  CONTABILIDAD_PURCHASE_CREDIT_NOTE_STATUS,
  CONTABILIDAD_PURCHASE_DEBIT_NOTE_STATUS,
  CONTABILIDAD_PURCHASE_STATUS,
} from '../../../domain/constants/contabilidad-purchases.defaults';
import {
  CONTABILIDAD_SALES_CREDIT_NOTE_STATUS,
  CONTABILIDAD_SALES_DEBIT_NOTE_STATUS,
  CONTABILIDAD_SALES_STATUS,
} from '../../../domain/constants/contabilidad-sales.defaults';
import { CONTABILIDAD_TREASURY_MOVEMENT_TYPE } from '../../../domain/constants/contabilidad-treasury.defaults';
import type {
  ContabilidadLibroMayorAccountSummaryDto,
  ContabilidadPleExportLogDto,
  ContabilidadPleGeneratedFile,
  ContabilidadPleGenerateResult,
  ContabilidadPleMandatoryProfileDto,
  ContabilidadPleMandatoryProfileInput,
  ContabilidadPleRepository,
  ContabilidadPleValidationIssue,
  ContabilidadRegisterDto,
  ContabilidadRegisterKind,
  ContabilidadSireBook,
  ContabilidadSireComparisonDto,
} from '../../../domain/repositories/contabilidad-ple.repository';
import {
  buildFormat131Lines,
  type Format131Line,
  type Format131MovementInput,
  toFormat131Movement,
} from '../../../domain/utils/contabilidad-inventory-costing.util';
import { roundPenAmount } from '../../../domain/utils/contabilidad-journal-amounts';
import {
  buildPleFileContent,
  formatPleLine,
  PLE_LAYOUTS,
  pleClosingPeriod,
  pleFileName,
  pleMandatoryBooks,
  plePeriod,
  validatePleRow,
  type PleRow,
} from '../../../domain/utils/contabilidad-ple-layouts.util';
import { pleValidateRuc } from '../../../domain/utils/contabilidad-ple-validator.util';
import {
  CONTABILIDAD_REGISTER_DOC_TYPE_LABELS,
  CONTABILIDAD_REGISTER_STATUS_LABELS,
  signedNoteAmount,
  summarizeRegisterRows,
} from '../../../domain/utils/contabilidad-register.util';
import {
  buildSireFileContent,
  compareSireProposal,
  formatSireLine,
  parseSireProposal,
  SIRE_RCE_FIELDS,
  SIRE_RVIE_FIELDS,
  sireFileName,
  type SireComparableRow,
} from '../../../domain/utils/contabilidad-sire.util';
import { buildPleZipBuffer } from '../../exports/contabilidad-ple-zip.util';
import { readTextFromUpload } from '../../exports/contabilidad-zip-reader.util';

/** Líneas puras del 13.1 → filas PLE (27 campos, CUO único por línea). */
export function format131PleRows(lines: readonly Format131Line[]): PleRow[] {
  return lines.map((l) => ({
    period: l.period,
    cuo: (l.movementId ?? `SI${l.itemId}`).replace(/-/g, '').slice(0, 40),
    correlative: l.correlative,
    establishmentCode: l.establishmentCode,
    catalogCode: l.catalogCode,
    stockType: l.stockType,
    itemCode: l.itemCode,
    osceCatalogCode: '',
    osceItemCode: '',
    documentDate: l.documentDate,
    documentType: l.documentType,
    documentSeries: l.documentSeries,
    documentNumber: l.documentNumber,
    operationType: l.operationType,
    itemDescription: l.itemDescription,
    unitCode: l.unitCode,
    valuationMethod: l.valuationMethod,
    qtyIn: l.qtyIn,
    unitCostIn: l.unitCostIn,
    totalCostIn: l.totalCostIn,
    qtyOut: l.qtyOut,
    unitCostOut: l.unitCostOut,
    totalCostOut: l.totalCostOut,
    qtyBalance: l.qtyBalance,
    unitCostBalance: l.unitCostBalance,
    totalCostBalance: l.totalCostBalance,
    status: CONTABILIDAD_PLE_STATUS.PERIOD,
  }));
}

interface PeriodCtx {
  applicationId: string;
  periodId: string;
  legalEntityId: string;
  year: number;
  month: number;
  ruc: string;
  legalName: string;
}

/** Registro de venta o compra normalizado (montos en soles; NC en negativo). */
interface RegisterRow {
  id: string;
  issueDate: string;
  dueDate: string | null;
  docType: string;
  series: string;
  number: string;
  counterpartyDocType: string;
  counterpartyDoc: string;
  counterpartyName: string;
  taxAffectation: string;
  taxableBase: number;
  /** IGV + IPM (tributo 1000 al 18 %). */
  igv: number;
  /** Parte IPM incluida en `igv` (informativa). */
  ipm: number;
  total: number;
  /** ACTIVE o CANCELLED (los anulados solo se listan en la consulta). */
  status: string;
  kind: 'INVOICE' | 'CREDIT_NOTE' | 'DEBIT_NOTE';
  currency: string;
  exchangeRate: number | null;
  modified: {
    date: string;
    type: string;
    series: string;
    number: string;
  } | null;
  /** Sin derecho a crédito fiscal (boletas / RH). */
  noCredit: boolean;
  detraction: { date: string; number: string } | null;
}

/**
 * Rubros del Estado de situación financiera (3.1, catálogo 01 — empresas
 * diversas). REFERENCIALES: verificar los códigos contra la tabla 34 vigente.
 */
const RUBROS_31: { prefix: RegExp; code: string }[] = [
  { prefix: /^10/, code: '1D0101' },
  { prefix: /^1[1]/, code: '1D0102' },
  { prefix: /^1[2-9]/, code: '1D0103' },
  { prefix: /^2/, code: '1D0109' },
  { prefix: /^3/, code: '1D0201' },
  { prefix: /^4[0-5]/, code: '2D0101' },
  { prefix: /^4[6-9]/, code: '2D0201' },
  { prefix: /^5/, code: '3D0101' },
];

const SALES_DOC_TYPE: Record<string, string> = {
  FACTURA: CONTABILIDAD_SUNAT_DOC_TYPE.FACTURA,
  BOLETA: CONTABILIDAD_SUNAT_DOC_TYPE.BOLETA,
  NOTA_CREDITO: CONTABILIDAD_SUNAT_DOC_TYPE.CREDIT_NOTE,
  OTRO: CONTABILIDAD_SUNAT_DOC_TYPE.OTRO,
};

const PURCHASE_DOC_TYPE: Record<string, string> = {
  FACTURA: CONTABILIDAD_SUNAT_DOC_TYPE.FACTURA,
  BOLETA: CONTABILIDAD_SUNAT_DOC_TYPE.BOLETA,
  RECIBO_HONORARIOS: CONTABILIDAD_SUNAT_DOC_TYPE.RECIBO_HONORARIOS,
  OTRO: CONTABILIDAD_SUNAT_DOC_TYPE.OTRO,
};

function docIdentityType(doc: string): string {
  const clean = (doc ?? '').trim();
  if (/^\d{11}$/.test(clean)) return '6';
  if (/^\d{8}$/.test(clean)) return '1';
  return '0';
}

/** Compras sin derecho a crédito fiscal: boletas, RH o marcadas sin crédito. */
function purchaseWithoutCredit(inv: {
  documentType: string;
  hasIgvCredit?: boolean | null;
}): boolean {
  return (
    inv.hasIgvCredit === false ||
    inv.documentType === 'BOLETA' ||
    inv.documentType === 'RECIBO_HONORARIOS'
  );
}

function bankCodeFor(bankName: string): string {
  return (
    CONTABILIDAD_PLE_BANK_CODES.find((b) => b.match.test(bankName))?.code ??
    '99'
  );
}

@Injectable()
export class ContabilidadPlePrismaRepository implements ContabilidadPleRepository {
  constructor(private readonly prisma: PrismaService) {}

  listBooks() {
    return { books: CONTABILIDAD_PLE_BOOKS };
  }

  getMandatoryProfile(
    applicationId: string,
    input: ContabilidadPleMandatoryProfileInput,
  ): ContabilidadPleMandatoryProfileDto {
    void applicationId;
    const regime = input.taxRegime?.trim() || 'GENERAL';
    const result = pleMandatoryBooks({
      regime,
      previousYearIncome: input.previousYearIncome,
      uit: input.uit,
      sireObligated: input.sireObligated,
    });
    const mandatorySet = new Set(result.pleBooks);
    return {
      taxRegime: regime,
      taxRegimeLabel:
        CONTABILIDAD_TAX_REGIMES.find((r) => r.code === regime)?.label ??
        'Régimen general',
      mandatoryBookCodes: result.pleBooks,
      optionalBookCodes: CONTABILIDAD_PLE_BOOKS.map((b) => b.code).filter(
        (c) => !mandatorySet.has(c),
      ),
      books: CONTABILIDAD_PLE_BOOKS.map((b) => ({
        code: b.code,
        name: b.name,
        mandatory: mandatorySet.has(b.code),
        replacedBySire: Boolean(b.replacedBySire && input.sireObligated),
      })),
      sireObligated: input.sireObligated,
      sireBookCodes: result.sireBooks,
      previousYearIncome:
        input.previousYearIncome !== null
          ? input.previousYearIncome.toFixed(2)
          : null,
      incomeInUit:
        result.incomeInUit !== null ? result.incomeInUit.toFixed(2) : null,
      uit: input.uit.toFixed(2),
      bracket: result.bracket,
      notes: result.notes,
    };
  }

  async buildZipBuffer(files: ContabilidadPleGeneratedFile[]) {
    return buildPleZipBuffer(files);
  }

  async listExportLogs(
    applicationId: string,
    periodId?: string,
    limit = 20,
  ): Promise<ContabilidadPleExportLogDto[]> {
    const rows = await this.prisma.contabilidadPleExportLog.findMany({
      where: {
        applicationId,
        ...(periodId ? { periodId } : {}),
      },
      include: { period: { select: { year: true, month: true } } },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 100),
    });

    return rows.map((row) => ({
      id: row.id,
      periodId: row.periodId,
      year: row.period.year,
      month: row.period.month,
      userId: row.userId,
      bookCodes: row.bookCodes,
      fileCount: row.fileCount,
      zipHash: row.zipHash,
      errorCount: row.errorCount,
      warningCount: row.warningCount,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async generateBook(
    applicationId: string,
    periodId: string,
    bookCode: string,
    company: { ruc: string; legalName: string },
  ): Promise<ContabilidadPleGeneratedFile> {
    const ctx = await this.resolvePeriodCtx(applicationId, periodId, company);
    if (!isValidPleBookCode(bookCode)) {
      throw new Error(`Código de libro PLE inválido: ${bookCode}`);
    }
    return this.buildBook(ctx, bookCode);
  }

  async generateBooks(
    applicationId: string,
    periodId: string,
    bookCodes: string[],
    company: { ruc: string; legalName: string },
    options?: { userId?: string | null; persistLog?: boolean },
  ): Promise<ContabilidadPleGenerateResult> {
    const ctx = await this.resolvePeriodCtx(applicationId, periodId, company);
    const files: ContabilidadPleGeneratedFile[] = [];
    const errors: ContabilidadPleValidationIssue[] = [];
    const warnings: ContabilidadPleValidationIssue[] = [];

    const rucIssue = pleValidateRuc(ctx.ruc, '*', 'RUC empresa');
    if (rucIssue) errors.push(rucIssue);

    const periodIssues = await this.validatePeriod(ctx);
    errors.push(...periodIssues.filter((i) => i.severity === 'error'));
    warnings.push(...periodIssues.filter((i) => i.severity === 'warning'));

    const uniqueCodes = [...new Set(bookCodes)];
    for (const code of uniqueCodes) {
      if (!isValidPleBookCode(code)) {
        errors.push({
          severity: 'error',
          bookCode: code,
          code: 'INVALID_BOOK',
          message: `Código de libro no soportado: ${code}`,
        });
        continue;
      }
      try {
        const file = await this.buildBook(ctx, code);
        files.push(file);
        errors.push(...file.issues.filter((i) => i.severity === 'error'));
        warnings.push(...file.issues.filter((i) => i.severity === 'warning'));
      } catch (e) {
        errors.push({
          severity: 'error',
          bookCode: code,
          code: 'GENERATION_FAILED',
          message: e instanceof Error ? e.message : 'Error al generar libro',
        });
      }
    }

    const blocked = errors.length > 0;
    let exportLogId: string | undefined;
    if (options?.persistLog !== false) {
      exportLogId = await this.persistLog(ctx, {
        userId: options?.userId ?? null,
        bookCodes: uniqueCodes,
        files,
        errors,
        warnings,
        exportKind: 'PLE',
      });
    }

    return {
      periodId,
      year: ctx.year,
      month: ctx.month,
      ruc: ctx.ruc,
      legalName: ctx.legalName,
      files,
      errors,
      warnings,
      generatedAt: new Date().toISOString(),
      blocked,
      exportLogId,
    };
  }

  async generateSireFile(
    applicationId: string,
    periodId: string,
    book: ContabilidadSireBook,
    opportunity: '02' | '03',
    company: { ruc: string; legalName: string },
    options?: { correlative?: number; userId?: string | null },
  ): Promise<ContabilidadPleGeneratedFile> {
    const ctx = await this.resolvePeriodCtx(applicationId, periodId, company);
    const issues: ContabilidadPleValidationIssue[] = [];
    const bookCode = book === 'RVIE' ? '140400' : '080400';
    const layout = book === 'RVIE' ? SIRE_RVIE_FIELDS : SIRE_RCE_FIELDS;
    const rows =
      book === 'RVIE'
        ? await this.collectSalesRows(ctx)
        : await this.collectPurchaseRows(ctx);
    const period = `${ctx.year}${String(ctx.month).padStart(2, '0')}`;

    const lines = rows.map((r, idx) => {
      const base: PleRow = {
        ruc: ctx.ruc,
        legalName: ctx.legalName,
        period,
        car: '',
        issueDate: r.issueDate,
        dueDate: r.dueDate ?? '',
        docType: r.docType,
        series: r.series,
        number: r.number,
        currency: r.currency,
        exchangeRate: r.currency === 'PEN' ? '' : (r.exchangeRate ?? ''),
        total: r.total,
        modifiedDate: r.modified?.date ?? '',
        modifiedType: r.modified?.type ?? '',
        modifiedSeries: r.modified?.series ?? '',
        modifiedNumber: r.modified?.number ?? '',
      };
      const row: PleRow =
        book === 'RVIE'
          ? {
              ...base,
              customerDocType: r.counterpartyDocType,
              customerDocNumber: r.counterpartyDoc,
              customerName: r.counterpartyName,
              taxableBase: r.taxAffectation === 'TAXABLE' ? r.taxableBase : 0,
              igv: r.igv,
              exemptAmount: r.taxAffectation === 'EXEMPT' ? r.taxableBase : 0,
              nonTaxableAmount:
                r.taxAffectation === 'NON_TAXABLE' ? r.taxableBase : 0,
            }
          : {
              ...base,
              supplierDocType: r.counterpartyDocType,
              supplierDocNumber: r.counterpartyDoc,
              supplierName: r.counterpartyName,
              baseDg:
                r.taxAffectation === 'TAXABLE' && !r.noCredit
                  ? r.taxableBase
                  : 0,
              igvDg: r.noCredit ? 0 : r.igv,
              nonTaxedValue:
                r.taxAffectation !== 'TAXABLE' || r.noCredit
                  ? roundPenAmount(r.total - (r.noCredit ? 0 : r.igv))
                  : 0,
            };
      for (const issue of validatePleRow(layout, row)) {
        issues.push({
          severity: 'error',
          bookCode,
          code: 'FIELD',
          message: issue.message,
          context: `${r.docType} ${r.series}-${r.number}`,
          lineNumber: idx + 1,
        });
      }
      return formatSireLine(layout, row);
    });

    if (!lines.length) {
      issues.push({
        severity: 'warning',
        bookCode,
        code: 'EMPTY_BOOK',
        message:
          'No hay comprobantes en el periodo: se genera el archivo sin información.',
      });
    }
    issues.push({
      severity: 'warning',
      bookCode,
      code: 'LAYOUT_TO_VERIFY',
      message:
        book === 'RVIE'
          ? 'Estructura RVIE: los campos 34 a 40 se envían vacíos (verifique con el validador PVSIRE).'
          : 'Estructura RCE según Anexo 11: valide el archivo con el PVSIRE antes de cargarlo.',
    });

    const fileName = sireFileName({
      ruc: ctx.ruc,
      year: ctx.year,
      month: ctx.month,
      book,
      opportunity,
      hasContent: lines.length > 0,
      correlative: options?.correlative ?? 0,
    });
    const file: ContabilidadPleGeneratedFile = {
      bookCode,
      bookName:
        book === 'RVIE'
          ? `RVIE — ${opportunity === '02' ? 'reemplazo de la propuesta' : 'ajustes posteriores'}`
          : `RCE — ${opportunity === '02' ? 'reemplazo de la propuesta' : 'ajustes posteriores'}`,
      fileName,
      lineCount: lines.length,
      content: buildSireFileContent(lines),
      issues,
    };
    await this.persistLog(ctx, {
      userId: options?.userId ?? null,
      bookCodes: [bookCode],
      files: [file],
      errors: issues.filter((i) => i.severity === 'error'),
      warnings: issues.filter((i) => i.severity === 'warning'),
      exportKind: 'SIRE',
    });
    return file;
  }

  async compareSireProposal(
    applicationId: string,
    periodId: string,
    book: ContabilidadSireBook,
    upload: Buffer,
  ): Promise<ContabilidadSireComparisonDto> {
    const period = await this.prisma.contabilidadPeriod.findFirst({
      where: { id: periodId, applicationId },
    });
    if (!period) throw new Error('Periodo no encontrado');
    const ctx: PeriodCtx = {
      applicationId,
      periodId,
      legalEntityId: period.legalEntityId,
      year: period.year,
      month: period.month,
      ruc: '',
      legalName: '',
    };
    const { fileName, text } = readTextFromUpload(upload);
    const proposal = parseSireProposal(text, book);
    const appRows = (
      book === 'RVIE'
        ? await this.collectSalesRows(ctx)
        : await this.collectPurchaseRows(ctx)
    ).map(
      (r): SireComparableRow => ({
        docType: r.docType,
        series: r.series,
        number: r.number,
        counterpartyDoc: r.counterpartyDoc,
        counterpartyName: r.counterpartyName,
        issueDate: r.issueDate,
        taxableBase: r.taxAffectation === 'TAXABLE' ? r.taxableBase : 0,
        igv: book === 'RCE' && r.noCredit ? 0 : r.igv,
        total: r.total,
      }),
    );
    const report = compareSireProposal(book, proposal, appRows);
    return {
      periodId,
      year: period.year,
      month: period.month,
      fileName,
      ...report,
    };
  }

  /**
   * Libro mayor del periodo por cuenta: saldo anterior (asientos vigentes de los
   * periodos anteriores de la misma entidad) + movimientos del periodo = saldo
   * final. Signo: positivo deudor, negativo acreedor.
   */
  async getLibroMayor(
    applicationId: string,
    periodId: string,
    accountId?: string,
  ): Promise<ContabilidadLibroMayorAccountSummaryDto[]> {
    const period = await this.prisma.contabilidadPeriod.findFirst({
      where: { id: periodId, applicationId },
      select: { year: true, month: true, legalEntityId: true },
    });
    if (!period) throw new Error('Periodo no encontrado');

    const [lines, openingGroups] = await Promise.all([
      this.prisma.contabilidadJournalEntryLine.findMany({
        where: {
          journalEntry: {
            applicationId,
            periodId,
            status: { in: [...CONTABILIDAD_JOURNAL_EFFECTIVE_STATUSES] },
          },
          ...(accountId ? { accountId } : {}),
        },
        include: {
          account: { select: { id: true, code: true, name: true } },
          journalEntry: {
            select: { entryDate: true, entryNumber: true, description: true },
          },
        },
        orderBy: [
          { account: { code: 'asc' } },
          { journalEntry: { entryDate: 'asc' } },
          { journalEntry: { entryNumber: 'asc' } },
          { lineNumber: 'asc' },
        ],
      }),
      this.prisma.contabilidadJournalEntryLine.groupBy({
        by: ['accountId'],
        where: {
          journalEntry: {
            applicationId,
            legalEntityId: period.legalEntityId,
            status: { in: [...CONTABILIDAD_JOURNAL_EFFECTIVE_STATUSES] },
            period: {
              OR: [
                { year: { lt: period.year } },
                { year: period.year, month: { lt: period.month } },
              ],
            },
          },
          ...(accountId ? { accountId } : {}),
        },
        _sum: { debit: true, credit: true },
      }),
    ]);

    const opening = new Map<string, number>();
    for (const g of openingGroups) {
      const value = roundPenAmount(
        Number(g._sum.debit ?? 0) - Number(g._sum.credit ?? 0),
      );
      if (value !== 0) opening.set(g.accountId, value);
    }

    const byAccount = new Map<
      string,
      ContabilidadLibroMayorAccountSummaryDto
    >();
    const ensure = (acc: { id: string; code: string; name: string }) => {
      let summary = byAccount.get(acc.id);
      if (!summary) {
        const openingBalance = opening.get(acc.id) ?? 0;
        summary = {
          accountId: acc.id,
          accountCode: acc.code,
          accountName: acc.name,
          openingBalance: openingBalance.toFixed(2),
          totalDebit: '0.00',
          totalCredit: '0.00',
          periodMovement: '0.00',
          balance: openingBalance.toFixed(2),
          lines: [],
        };
        byAccount.set(acc.id, summary);
      }
      return summary;
    };

    for (const line of lines) {
      const summary = ensure(line.account);
      const debit = Number(line.debit);
      const credit = Number(line.credit);
      const running = roundPenAmount(Number(summary.balance) + debit - credit);

      summary.lines.push({
        accountId: line.account.id,
        accountCode: line.account.code,
        accountName: line.account.name,
        entryDate: formatDateOnly(line.journalEntry.entryDate),
        entryNumber: line.journalEntry.entryNumber,
        description: line.description ?? line.journalEntry.description,
        debit: debit.toFixed(2),
        credit: credit.toFixed(2),
        runningBalance: running.toFixed(2),
      });

      const totalD = roundPenAmount(Number(summary.totalDebit) + debit);
      const totalC = roundPenAmount(Number(summary.totalCredit) + credit);
      summary.totalDebit = totalD.toFixed(2);
      summary.totalCredit = totalC.toFixed(2);
      summary.periodMovement = roundPenAmount(totalD - totalC).toFixed(2);
      summary.balance = running.toFixed(2);
    }

    // Cuentas con saldo anterior pero sin movimiento en el periodo.
    const missing = [...opening.keys()].filter((id) => !byAccount.has(id));
    if (missing.length) {
      const accounts = await this.prisma.contabilidadAccount.findMany({
        where: { applicationId, id: { in: missing } },
        select: { id: true, code: true, name: true },
      });
      for (const acc of accounts) ensure(acc);
    }

    return [...byAccount.values()].sort((a, b) =>
      a.accountCode.localeCompare(b.accountCode),
    );
  }

  /**
   * Registro de Ventas o de Compras del periodo para consulta: mismas filas que
   * el PLE 14.1 / 8.1 y el SIRE (NC en negativo, ND en positivo, con el
   * comprobante modificado) más los anulados, que no suman en los totales.
   */
  async getRegister(
    applicationId: string,
    periodId: string,
    kind: ContabilidadRegisterKind,
  ): Promise<ContabilidadRegisterDto> {
    const period = await this.prisma.contabilidadPeriod.findFirst({
      where: { id: periodId, applicationId },
    });
    if (!period) throw new Error('Periodo no encontrado');
    const ctx: PeriodCtx = {
      applicationId,
      periodId,
      legalEntityId: period.legalEntityId,
      year: period.year,
      month: period.month,
      ruc: '',
      legalName: '',
    };
    const rows =
      kind === 'SALES'
        ? await this.collectSalesRows(ctx, { includeCancelled: true })
        : await this.collectPurchaseRows(ctx, { includeCancelled: true });
    const totals = summarizeRegisterRows(rows);
    const money = (n: number) => roundPenAmount(n).toFixed(2);
    return {
      periodId,
      year: period.year,
      month: period.month,
      kind,
      rows: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        issueDate: r.issueDate,
        dueDate: r.dueDate,
        sunatDocumentCode: r.docType,
        documentTypeLabel:
          CONTABILIDAD_REGISTER_DOC_TYPE_LABELS[r.docType] ?? 'Comprobante',
        series: r.series,
        number: r.number,
        fullNumber: `${r.series}-${r.number}`,
        counterpartyDocType: r.counterpartyDocType,
        counterpartyDoc: r.counterpartyDoc,
        counterpartyName: r.counterpartyName,
        currencyCode: r.currency,
        exchangeRate:
          r.exchangeRate !== null ? r.exchangeRate.toFixed(3) : null,
        taxableBase: money(r.taxableBase),
        igvAmount: money(r.igv),
        ipmAmount: money(r.ipm),
        totalAmount: money(r.total),
        hasIgvCredit: !r.noCredit,
        status: r.status,
        statusLabel: CONTABILIDAD_REGISTER_STATUS_LABELS[r.status] ?? r.status,
        reference: r.modified
          ? {
              sunatDocumentCode: r.modified.type,
              documentTypeLabel:
                CONTABILIDAD_REGISTER_DOC_TYPE_LABELS[r.modified.type] ??
                'Comprobante',
              issueDate: r.modified.date,
              series: r.modified.series,
              number: r.modified.number,
              fullNumber: `${r.modified.series}-${r.modified.number}`,
            }
          : null,
        detraction: r.detraction,
      })),
      totals: {
        count: totals.count,
        cancelled: totals.cancelled,
        taxableBase: money(totals.taxableBase),
        igvAmount: money(totals.igv),
        igvWithCredit: money(totals.igvWithCredit),
        totalAmount: money(totals.total),
      },
    };
  }

  // ------------------------------------------------------------------
  // Construcción de libros
  // ------------------------------------------------------------------

  private async resolvePeriodCtx(
    applicationId: string,
    periodId: string,
    company: { ruc: string; legalName: string },
  ): Promise<PeriodCtx> {
    const period = await this.prisma.contabilidadPeriod.findFirst({
      where: { id: periodId, applicationId },
    });
    if (!period) throw new Error('Periodo no encontrado');
    if (!company.ruc?.trim()) throw new Error('RUC de empresa no configurado');
    return {
      applicationId,
      periodId,
      legalEntityId: period.legalEntityId,
      year: period.year,
      month: period.month,
      ruc: company.ruc.trim(),
      legalName: company.legalName.trim(),
    };
  }

  private async persistLog(
    ctx: PeriodCtx,
    input: {
      userId: string | null;
      bookCodes: string[];
      files: ContabilidadPleGeneratedFile[];
      errors: ContabilidadPleValidationIssue[];
      warnings: ContabilidadPleValidationIssue[];
      exportKind: 'PLE' | 'SIRE';
    },
  ): Promise<string> {
    const { hash } = await buildPleZipBuffer(input.files);
    const log = await this.prisma.contabilidadPleExportLog.create({
      data: {
        applicationId: ctx.applicationId,
        periodId: ctx.periodId,
        userId: input.userId,
        bookCodes: input.bookCodes,
        fileCount: input.files.length,
        zipHash: hash,
        errorCount: input.errors.length,
        warningCount: input.warnings.length,
        issuesJson: JSON.stringify({
          errors: input.errors,
          warnings: input.warnings,
        }),
        exportKind: input.exportKind,
        status: input.errors.length
          ? 'BLOCKED'
          : input.warnings.length
            ? 'WITH_WARNINGS'
            : 'SUCCESS',
      },
    });
    return log.id;
  }

  private async validatePeriod(
    ctx: PeriodCtx,
  ): Promise<ContabilidadPleValidationIssue[]> {
    const issues: ContabilidadPleValidationIssue[] = [];
    const entries = await this.prisma.contabilidadJournalEntry.findMany({
      where: {
        applicationId: ctx.applicationId,
        periodId: ctx.periodId,
        status: { in: [...CONTABILIDAD_JOURNAL_EFFECTIVE_STATUSES] },
      },
      select: {
        id: true,
        entryNumber: true,
        totalDebit: true,
        totalCredit: true,
      },
    });
    for (const entry of entries) {
      if (
        roundPenAmount(Number(entry.totalDebit)) !==
        roundPenAmount(Number(entry.totalCredit))
      ) {
        issues.push({
          severity: 'error',
          bookCode: '*',
          code: 'UNBALANCED_ENTRY',
          message: `Asiento ${entry.entryNumber} no cuadra (debe ≠ haber)`,
          context: entry.id,
        });
      }
    }
    const drafts = await this.prisma.contabilidadJournalEntry.count({
      where: {
        applicationId: ctx.applicationId,
        periodId: ctx.periodId,
        status: CONTABILIDAD_JOURNAL_STATUS.DRAFT,
      },
    });
    if (drafts > 0) {
      issues.push({
        severity: 'warning',
        bookCode: '*',
        code: 'DRAFT_ENTRIES',
        message: `Hay ${drafts} asiento(s) en borrador que no se incluirán en el PLE`,
      });
    }
    return issues;
  }

  private async buildBook(
    ctx: PeriodCtx,
    bookCode: string,
  ): Promise<ContabilidadPleGeneratedFile> {
    const def = CONTABILIDAD_PLE_BOOKS.find((b) => b.code === bookCode);
    const layout = PLE_LAYOUTS[bookCode];
    if (!def || !layout) throw new Error(`Libro no implementado: ${bookCode}`);
    const issues: ContabilidadPleValidationIssue[] = [];

    let rows: PleRow[];
    switch (bookCode) {
      case CONTABILIDAD_PLE_BOOK_CODE.LIBRO_DIARIO:
      case CONTABILIDAD_PLE_BOOK_CODE.LIBRO_DIARIO_SIMPLIFICADO:
        rows = await this.journalRows(ctx, 'entry');
        break;
      case CONTABILIDAD_PLE_BOOK_CODE.LIBRO_MAYOR:
        rows = await this.journalRows(ctx, 'account');
        break;
      case CONTABILIDAD_PLE_BOOK_CODE.PLAN_CUENTAS:
      case CONTABILIDAD_PLE_BOOK_CODE.PLAN_CUENTAS_SIMPLIFICADO:
        rows = await this.chartRows(ctx);
        break;
      case CONTABILIDAD_PLE_BOOK_CODE.CAJA_BANCOS_EFECTIVO:
        rows = await this.cashRows(ctx);
        break;
      case CONTABILIDAD_PLE_BOOK_CODE.CAJA_BANCOS_CUENTA_CORRIENTE:
        rows = await this.bankRows(ctx);
        break;
      case CONTABILIDAD_PLE_BOOK_CODE.INVENTARIOS_BALANCES:
        rows = await this.balanceRows(ctx, issues);
        break;
      case CONTABILIDAD_PLE_BOOK_CODE.INVENTARIO_PERMANENTE_VALORIZADO:
        rows = await this.inventoryRows(ctx);
        break;
      case CONTABILIDAD_PLE_BOOK_CODE.REGISTRO_VENTAS:
        rows = (await this.collectSalesRows(ctx)).map((r, i) =>
          this.salesPleRow(ctx, r, i),
        );
        break;
      case CONTABILIDAD_PLE_BOOK_CODE.REGISTRO_COMPRAS:
        rows = (await this.collectPurchaseRows(ctx)).map((r, i) =>
          this.purchasePleRow(ctx, r, i),
        );
        break;
      default:
        throw new Error(`Libro no implementado: ${bookCode}`);
    }

    const lines = rows.map((row, idx) => {
      for (const issue of validatePleRow(layout, row)) {
        issues.push({
          severity: 'error',
          bookCode,
          code: 'FIELD',
          message: issue.message,
          lineNumber: idx + 1,
        });
      }
      return formatPleLine(layout, row);
    });

    if (lines.length === 0) {
      issues.push({
        severity: 'warning',
        bookCode,
        code: 'EMPTY_BOOK',
        message:
          'El libro no tiene registros: se genera el archivo sin información (indicador 0).',
      });
    }
    if (layout.some((field) => field.uncertain)) {
      issues.push({
        severity: 'warning',
        bookCode,
        code: 'LAYOUT_TO_VERIFY',
        message: `Formato ${def.sunatStructure}: hay campos por verificar con el validador del PLE.`,
      });
    }

    const isClosing = Boolean(def.isClosingBook);
    const fileName = pleFileName({
      ruc: ctx.ruc,
      year: ctx.year,
      month: ctx.month,
      day: isClosing
        ? new Date(Date.UTC(ctx.year, ctx.month, 0)).getUTCDate()
        : 0,
      bookCode,
      opportunity: isClosing ? '01' : '00',
      hasContent: lines.length > 0,
      currency: 'PEN',
    });

    return {
      bookCode,
      bookName: def.name,
      fileName,
      lineCount: lines.length,
      content: buildPleFileContent(lines),
      issues,
    };
  }

  /** 5.1 / 5.2 (orden por asiento) y 6.1 (orden por cuenta). */
  private async journalRows(
    ctx: PeriodCtx,
    order: 'entry' | 'account',
  ): Promise<PleRow[]> {
    const entries = await this.prisma.contabilidadJournalEntry.findMany({
      where: {
        applicationId: ctx.applicationId,
        periodId: ctx.periodId,
        status: { in: [...CONTABILIDAD_JOURNAL_EFFECTIVE_STATUSES] },
      },
      include: {
        lines: {
          orderBy: { lineNumber: 'asc' },
          include: {
            account: { select: { code: true } },
            costCenter: { select: { code: true } },
          },
        },
      },
      orderBy: [{ entryDate: 'asc' }, { entryNumber: 'asc' }],
    });
    const period = plePeriod(ctx.year, ctx.month);
    const rows: (PleRow & { _sortAccount: string; _sortSeq: number })[] = [];
    let seq = 0;
    for (const entry of entries) {
      const kind = String(entry.entryKind ?? 'NORMAL').toUpperCase();
      const prefix = kind.startsWith('APERTURA')
        ? 'A'
        : kind.startsWith('CIERRE')
          ? 'C'
          : 'M';
      const cuo = String(entry.entryNumber || entry.id.replace(/-/g, '')).slice(
        0,
        40,
      );
      const date = formatDateOnly(entry.entryDate);
      entry.lines.forEach((line, idx) => {
        seq += 1;
        rows.push({
          period,
          cuo,
          correlative: `${prefix}${idx + 1}`,
          accountCode: line.account.code,
          operatingUnit: '',
          costCenter: line.costCenter?.code ?? '',
          currency: line.foreignCurrency || 'PEN',
          issuerDocType: line.auxiliaryRuc
            ? docIdentityType(line.auxiliaryRuc)
            : '',
          issuerDocNumber: line.auxiliaryRuc ?? '',
          voucherType: '',
          voucherSeries: '',
          voucherNumber: line.auxiliaryDoc ?? '',
          accountingDate: date,
          dueDate: '',
          operationDate: date,
          description: line.description || entry.description,
          referenceDescription: '',
          debit: Number(line.debit),
          credit: Number(line.credit),
          structuredRef: '',
          status: CONTABILIDAD_PLE_STATUS.PERIOD,
          _sortAccount: line.account.code,
          _sortSeq: seq,
        });
      });
    }
    if (order === 'account') {
      rows.sort(
        (a, b) =>
          a._sortAccount.localeCompare(b._sortAccount) ||
          a._sortSeq - b._sortSeq,
      );
    }
    return rows;
  }

  /** 5.3 / 5.4: cuentas utilizadas en el periodo. */
  private async chartRows(ctx: PeriodCtx): Promise<PleRow[]> {
    const used = await this.prisma.contabilidadJournalEntryLine.findMany({
      where: {
        journalEntry: {
          applicationId: ctx.applicationId,
          periodId: ctx.periodId,
          status: { in: [...CONTABILIDAD_JOURNAL_EFFECTIVE_STATUSES] },
        },
      },
      distinct: ['accountId'],
      select: { account: { select: { code: true, name: true } } },
    });
    const period = plePeriod(ctx.year, ctx.month);
    return used
      .map((u) => u.account)
      .sort((a, b) => a.code.localeCompare(b.code))
      .map((acc) => ({
        period,
        accountCode: acc.code,
        accountName: acc.name,
        chartCode: '01',
        chartName: '',
        corporateAccountCode: '',
        corporateAccountName: '',
        status: CONTABILIDAD_PLE_STATUS.PERIOD,
      }));
  }

  private isInflow(movementType: string): boolean {
    return (
      movementType === CONTABILIDAD_TREASURY_MOVEMENT_TYPE.IN ||
      movementType === CONTABILIDAD_TREASURY_MOVEMENT_TYPE.TRANSFER_IN
    );
  }

  /** 1.1: movimientos de caja (efectivo). */
  private async cashRows(ctx: PeriodCtx): Promise<PleRow[]> {
    const movements = await this.prisma.contabilidadTreasuryMovement.findMany({
      where: {
        applicationId: ctx.applicationId,
        periodId: ctx.periodId,
        cashBoxId: { not: null },
        status: CONTABILIDAD_DOCUMENT_STATUS.ACTIVE,
      },
      include: {
        cashBox: { include: { account: { select: { code: true } } } },
      },
      orderBy: [{ movementDate: 'asc' }, { createdAt: 'asc' }],
    });
    const period = plePeriod(ctx.year, ctx.month);
    return movements.map((mov, idx) => {
      const date = formatDateOnly(mov.movementDate);
      const inflow = this.isInflow(mov.movementType);
      return {
        period,
        cuo: mov.id.replace(/-/g, '').slice(0, 40),
        correlative: `M${idx + 1}`,
        accountCode: mov.cashBox?.account.code ?? '',
        operatingUnit: '',
        costCenter: '',
        currency: mov.currencyCode || 'PEN',
        voucherType: '',
        voucherSeries: '',
        voucherNumber: '',
        accountingDate: date,
        dueDate: '',
        operationDate: date,
        description: mov.description,
        referenceDescription: '',
        debit: inflow ? Number(mov.amount) : 0,
        credit: inflow ? 0 : Number(mov.amount),
        structuredRef: '',
        status: CONTABILIDAD_PLE_STATUS.PERIOD,
      };
    });
  }

  /** 1.2: movimientos de cuentas corrientes bancarias. */
  private async bankRows(ctx: PeriodCtx): Promise<PleRow[]> {
    const movements = await this.prisma.contabilidadTreasuryMovement.findMany({
      where: {
        applicationId: ctx.applicationId,
        periodId: ctx.periodId,
        bankAccountId: { not: null },
        status: CONTABILIDAD_DOCUMENT_STATUS.ACTIVE,
      },
      include: {
        bankAccount: { select: { bankName: true, accountNumber: true } },
      },
      orderBy: [{ movementDate: 'asc' }, { createdAt: 'asc' }],
    });
    const period = plePeriod(ctx.year, ctx.month);
    return movements.map((mov, idx) => {
      const inflow = this.isInflow(mov.movementType);
      return {
        period,
        cuo: mov.id.replace(/-/g, '').slice(0, 40),
        correlative: `M${idx + 1}`,
        bankCode: bankCodeFor(mov.bankAccount?.bankName ?? ''),
        bankAccountNumber: mov.bankAccount?.accountNumber ?? '',
        operationDate: formatDateOnly(mov.movementDate),
        // Tabla 1 (referencial): 001 depósito en cuenta, 003 transferencia de fondos.
        paymentMeans: inflow ? '001' : '003',
        description: mov.description,
        counterpartyDocType: '',
        counterpartyDocNumber: '',
        counterpartyName: '',
        transactionNumber: '',
        debit: inflow ? Number(mov.amount) : 0,
        credit: inflow ? 0 : Number(mov.amount),
        status: CONTABILIDAD_PLE_STATUS.PERIOD,
      };
    });
  }

  /** 3.1: saldos por rubro (sin escribir datos: GET sin efectos). */
  private async balanceRows(
    ctx: PeriodCtx,
    issues: ContabilidadPleValidationIssue[],
  ): Promise<PleRow[]> {
    const periodIds = await this.prisma.contabilidadPeriod.findMany({
      where: {
        applicationId: ctx.applicationId,
        legalEntityId: ctx.legalEntityId,
        OR: [
          { year: { lt: ctx.year } },
          { year: ctx.year, month: { lte: ctx.month } },
        ],
      },
      select: { id: true },
    });
    const grouped = await this.prisma.contabilidadJournalEntryLine.groupBy({
      by: ['accountId'],
      where: {
        journalEntry: {
          applicationId: ctx.applicationId,
          periodId: { in: periodIds.map((p) => p.id) },
          status: { in: [...CONTABILIDAD_JOURNAL_EFFECTIVE_STATUSES] },
        },
      },
      _sum: { debit: true, credit: true },
    });
    if (!grouped.length) return [];
    const accounts = await this.prisma.contabilidadAccount.findMany({
      where: {
        applicationId: ctx.applicationId,
        id: { in: grouped.map((g) => g.accountId) },
        accountType: {
          in: [
            CONTABILIDAD_ACCOUNT_TYPES.ASSET,
            CONTABILIDAD_ACCOUNT_TYPES.LIABILITY,
            CONTABILIDAD_ACCOUNT_TYPES.EQUITY,
          ],
        },
      },
      select: { id: true, code: true, accountType: true },
    });
    const accountMap = new Map(accounts.map((a) => [a.id, a]));
    const byRubro = new Map<string, number>();
    for (const g of grouped) {
      const acc = accountMap.get(g.accountId);
      if (!acc) continue;
      const rubro = RUBROS_31.find((r) => r.prefix.test(acc.code))?.code;
      if (!rubro) continue;
      const balance = accountBalanceFromTotals(
        acc.accountType,
        Number(g._sum.debit ?? 0),
        Number(g._sum.credit ?? 0),
      );
      byRubro.set(rubro, roundPenAmount((byRubro.get(rubro) ?? 0) + balance));
    }
    issues.push({
      severity: 'warning',
      bookCode: CONTABILIDAD_PLE_BOOK_CODE.INVENTARIOS_BALANCES,
      code: 'RUBROS_TO_VERIFY',
      message:
        'Los códigos de rubro del formato 3.1 son referenciales: verifíquelos con la tabla 34 antes de presentar.',
    });
    if (ctx.month !== 12) {
      issues.push({
        severity: 'warning',
        bookCode: CONTABILIDAD_PLE_BOOK_CODE.INVENTARIOS_BALANCES,
        code: 'NOT_YEAR_END',
        message:
          'El formato 3.1 se presenta al 31 de diciembre (oportunidad 01); este archivo es referencial.',
      });
    }
    const period = pleClosingPeriod(ctx.year, ctx.month);
    return [...byRubro.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([itemCode, balance]) => ({
        period,
        catalogCode: '01',
        itemCode,
        balance,
        status: CONTABILIDAD_PLE_STATUS.PERIOD,
      }));
  }

  /**
   * 13.1: kárdex valorizado de los movimientos vigentes (los anulados no
   * cuentan), con saldo inicial por existencia y los datos del documento y
   * tipo de operación (tabla 12) de cada movimiento.
   */
  private async inventoryRows(ctx: PeriodCtx): Promise<PleRow[]> {
    const endDate = new Date(Date.UTC(ctx.year, ctx.month, 0));
    const items = await this.prisma.contabilidadInventoryItem.findMany({
      where: {
        applicationId: ctx.applicationId,
        legalEntityId: ctx.legalEntityId,
      },
      select: {
        id: true,
        code: true,
        description: true,
        unit: true,
        stockType: true,
        costMethod: true,
      },
      orderBy: [{ code: 'asc' }],
    });
    if (!items.length) return [];
    const movements = await this.prisma.contabilidadInventoryMovement.findMany({
      where: {
        applicationId: ctx.applicationId,
        itemId: { in: items.map((i) => i.id) },
        status: CONTABILIDAD_INVENTORY_MOVEMENT_STATUS.ACTIVE,
        movementDate: { lte: endDate },
      },
      select: {
        id: true,
        itemId: true,
        movementDate: true,
        movementType: true,
        quantity: true,
        unitCost: true,
        reason: true,
        operationType: true,
        documentType: true,
        documentSeries: true,
        documentNumber: true,
      },
      orderBy: [{ movementDate: 'asc' }, { createdAt: 'asc' }],
    });
    const byItem = new Map<string, Format131MovementInput[]>();
    for (const m of movements) {
      const list = byItem.get(m.itemId) ?? [];
      list.push(
        toFormat131Movement({
          id: m.id,
          movementDate: formatDateOnly(m.movementDate),
          movementType: m.movementType,
          quantity: Number(m.quantity),
          unitCost: Number(m.unitCost),
          reason: m.reason,
          operationType: m.operationType,
          documentType: m.documentType,
          documentSeries: m.documentSeries,
          documentNumber: m.documentNumber,
        }),
      );
      byItem.set(m.itemId, list);
    }
    const lines = buildFormat131Lines({
      year: ctx.year,
      month: ctx.month,
      items: items.map((i) => ({ ...i, movements: byItem.get(i.id) ?? [] })),
    });
    return format131PleRows(lines);
  }

  private salesPleRow(ctx: PeriodCtx, r: RegisterRow, idx: number): PleRow {
    return {
      period: plePeriod(ctx.year, ctx.month),
      cuo: r.id.replace(/-/g, '').slice(0, 40),
      correlative: `M${idx + 1}`,
      issueDate: r.issueDate,
      dueDate: r.dueDate ?? '',
      voucherType: r.docType,
      voucherSeries: r.series,
      voucherNumber: r.number,
      voucherNumberEnd: '',
      customerDocType: r.counterpartyDocType,
      customerDocNumber: r.counterpartyDoc,
      customerName: r.counterpartyName,
      exportValue: 0,
      taxableBase: r.taxAffectation === 'TAXABLE' ? r.taxableBase : 0,
      taxableBaseDiscount: 0,
      igv: r.igv,
      igvDiscount: 0,
      exemptAmount: r.taxAffectation === 'EXEMPT' ? r.taxableBase : 0,
      nonTaxableAmount: r.taxAffectation === 'NON_TAXABLE' ? r.taxableBase : 0,
      isc: 0,
      ivapBase: 0,
      ivap: 0,
      icbper: 0,
      otherTaxes: 0,
      total: r.total,
      currency: r.currency,
      exchangeRate: r.exchangeRate ?? 1,
      modifiedDate: r.modified?.date ?? '',
      modifiedType: r.modified?.type ?? '',
      modifiedSeries: r.modified?.series ?? '',
      modifiedNumber: r.modified?.number ?? '',
      contractId: '',
      error1: '',
      paymentMeansIndicator: '',
      status: CONTABILIDAD_PLE_STATUS.PERIOD,
    };
  }

  private purchasePleRow(ctx: PeriodCtx, r: RegisterRow, idx: number): PleRow {
    return {
      period: plePeriod(ctx.year, ctx.month),
      cuo: r.id.replace(/-/g, '').slice(0, 40),
      correlative: `M${idx + 1}`,
      issueDate: r.issueDate,
      dueDate: r.dueDate ?? '',
      voucherType: r.docType,
      voucherSeries: r.series,
      damYear: '',
      voucherNumber: r.number,
      voucherNumberEnd: '',
      supplierDocType: r.counterpartyDocType,
      supplierDocNumber: r.counterpartyDoc,
      supplierName: r.counterpartyName,
      baseDg: r.taxAffectation === 'TAXABLE' && !r.noCredit ? r.taxableBase : 0,
      igvDg: r.noCredit ? 0 : r.igv,
      baseDgng: 0,
      igvDgng: 0,
      baseDng: 0,
      igvDng: 0,
      nonTaxedValue:
        r.taxAffectation !== 'TAXABLE' || r.noCredit
          ? roundPenAmount(r.total - (r.noCredit ? 0 : r.igv))
          : 0,
      isc: 0,
      icbper: 0,
      otherTaxes: 0,
      total: r.total,
      currency: r.currency,
      exchangeRate: r.exchangeRate ?? 1,
      modifiedDate: r.modified?.date ?? '',
      modifiedType: r.modified?.type ?? '',
      modifiedSeries: r.modified?.series ?? '',
      modifiedDamCode: '',
      modifiedNumber: r.modified?.number ?? '',
      detractionDate: r.detraction?.date ?? '',
      detractionNumber: r.detraction?.number ?? '',
      retentionMark: '',
      goodsClassification: '',
      contractId: '',
      error1: '',
      error2: '',
      error3: '',
      error4: '',
      paymentMeansIndicator: '',
      // Estado 8.1: 1 con derecho a crédito fiscal en el periodo; 0 sin derecho.
      status: r.noCredit ? '0' : CONTABILIDAD_PLE_STATUS.PERIOD,
    };
  }

  private async collectSalesRows(
    ctx: PeriodCtx,
    options?: { includeCancelled?: boolean },
  ): Promise<RegisterRow[]> {
    const where = { applicationId: ctx.applicationId, periodId: ctx.periodId };
    const withCancelled = Boolean(options?.includeCancelled);
    const noteInclude = {
      customer: { select: { ruc: true, businessName: true } },
      invoice: {
        select: {
          documentType: true,
          series: true,
          number: true,
          issueDate: true,
          currencyCode: true,
          exchangeRate: true,
          taxAffectation: true,
        },
      },
    } as const;
    const [invoices, creditNotes, debitNotes] = await Promise.all([
      this.prisma.contabilidadSalesInvoice.findMany({
        where: {
          ...where,
          ...(withCancelled
            ? {}
            : { status: { not: CONTABILIDAD_SALES_STATUS.CANCELLED } }),
        },
        include: { customer: { select: { ruc: true, businessName: true } } },
      }),
      this.prisma.contabilidadSalesCreditNote.findMany({
        where: {
          ...where,
          ...(withCancelled
            ? {}
            : {
                status: {
                  not: CONTABILIDAD_SALES_CREDIT_NOTE_STATUS.CANCELLED,
                },
              }),
        },
        include: noteInclude,
      }),
      this.prisma.contabilidadSalesDebitNote.findMany({
        where: {
          ...where,
          ...(withCancelled
            ? {}
            : {
                status: { not: CONTABILIDAD_SALES_DEBIT_NOTE_STATUS.CANCELLED },
              }),
        },
        include: noteInclude,
      }),
    ]);
    const rows: RegisterRow[] = [
      ...invoices.map((inv) => ({
        id: inv.id,
        issueDate: formatDateOnly(inv.issueDate),
        dueDate: inv.dueDate ? formatDateOnly(inv.dueDate) : null,
        docType:
          SALES_DOC_TYPE[inv.documentType] ??
          CONTABILIDAD_SUNAT_DOC_TYPE.FACTURA,
        series: inv.series,
        number: inv.number,
        counterpartyDocType: docIdentityType(inv.customer.ruc),
        counterpartyDoc: inv.customer.ruc,
        counterpartyName: inv.customer.businessName,
        taxAffectation: inv.taxAffectation,
        taxableBase: Number(inv.taxableBase),
        igv: Number(inv.igvAmount),
        ipm: Number(inv.ipmAmount ?? 0),
        total: Number(inv.totalAmount),
        status:
          inv.status === CONTABILIDAD_SALES_STATUS.CANCELLED
            ? 'CANCELLED'
            : 'ACTIVE',
        kind: 'INVOICE' as const,
        currency: inv.currencyCode,
        exchangeRate: inv.exchangeRate ? Number(inv.exchangeRate) : null,
        modified: null,
        noCredit: false,
        detraction: null,
      })),
      ...[
        ...creditNotes.map((n) => ({ n, credit: true })),
        ...debitNotes.map((n) => ({ n, credit: false })),
      ].map(({ n, credit }) => {
        return {
          id: n.id,
          issueDate: formatDateOnly(n.issueDate),
          dueDate: null,
          docType: credit
            ? CONTABILIDAD_SUNAT_DOC_TYPE.CREDIT_NOTE
            : CONTABILIDAD_SUNAT_DOC_TYPE.DEBIT_NOTE,
          series: n.series,
          number: n.number,
          counterpartyDocType: docIdentityType(n.customer.ruc),
          counterpartyDoc: n.customer.ruc,
          counterpartyName: n.customer.businessName,
          taxAffectation:
            n.taxAffectation || n.invoice?.taxAffectation || 'TAXABLE',
          taxableBase: signedNoteAmount(Number(n.taxableBase), credit),
          igv: signedNoteAmount(Number(n.igvAmount), credit),
          ipm: signedNoteAmount(Number(n.ipmAmount ?? 0), credit),
          total: signedNoteAmount(Number(n.totalAmount), credit),
          status: n.status === 'CANCELLED' ? 'CANCELLED' : 'ACTIVE',
          kind: credit ? ('CREDIT_NOTE' as const) : ('DEBIT_NOTE' as const),
          currency: n.currencyCode || n.invoice?.currencyCode || 'PEN',
          exchangeRate: n.exchangeRate
            ? Number(n.exchangeRate)
            : n.invoice?.exchangeRate
              ? Number(n.invoice.exchangeRate)
              : null,
          modified: n.invoice
            ? {
                date: formatDateOnly(n.invoice.issueDate),
                type:
                  SALES_DOC_TYPE[n.invoice.documentType] ??
                  CONTABILIDAD_SUNAT_DOC_TYPE.FACTURA,
                series: n.invoice.series,
                number: n.invoice.number,
              }
            : null,
          noCredit: false,
          detraction: null,
        };
      }),
    ];
    return rows.sort((a, b) =>
      `${a.issueDate}|${a.docType}|${a.series}|${a.number}`.localeCompare(
        `${b.issueDate}|${b.docType}|${b.series}|${b.number}`,
      ),
    );
  }

  private async collectPurchaseRows(
    ctx: PeriodCtx,
    options?: { includeCancelled?: boolean },
  ): Promise<RegisterRow[]> {
    const where = { applicationId: ctx.applicationId, periodId: ctx.periodId };
    const withCancelled = Boolean(options?.includeCancelled);
    const noteInclude = {
      supplier: { select: { ruc: true, businessName: true } },
      invoice: {
        select: {
          hasIgvCredit: true,
          documentType: true,
          series: true,
          number: true,
          issueDate: true,
          currencyCode: true,
          exchangeRate: true,
          taxAffectation: true,
        },
      },
    } as const;
    const [invoices, creditNotes, debitNotes] = await Promise.all([
      this.prisma.contabilidadPurchaseInvoice.findMany({
        where: {
          ...where,
          ...(withCancelled
            ? {}
            : { status: { not: CONTABILIDAD_PURCHASE_STATUS.CANCELLED } }),
          // Los no domiciliados van en el RCE (CC 00) / 8.2, no aquí.
          supplier: { isNonDomiciled: false },
        },
        include: {
          supplier: { select: { ruc: true, businessName: true } },
          detracciones: {
            select: {
              certificateNumber: true,
              paidAt: true,
              operationDate: true,
            },
            take: 1,
          },
        },
      }),
      this.prisma.contabilidadPurchaseCreditNote.findMany({
        where: {
          ...where,
          ...(withCancelled
            ? {}
            : {
                status: {
                  not: CONTABILIDAD_PURCHASE_CREDIT_NOTE_STATUS.CANCELLED,
                },
              }),
        },
        include: noteInclude,
      }),
      this.prisma.contabilidadPurchaseDebitNote.findMany({
        where: {
          ...where,
          ...(withCancelled
            ? {}
            : {
                status: {
                  not: CONTABILIDAD_PURCHASE_DEBIT_NOTE_STATUS.CANCELLED,
                },
              }),
        },
        include: noteInclude,
      }),
    ]);
    const rows: RegisterRow[] = [
      ...invoices.map((inv) => {
        const det = inv.detracciones[0];
        return {
          id: inv.id,
          issueDate: formatDateOnly(inv.issueDate),
          dueDate: inv.dueDate ? formatDateOnly(inv.dueDate) : null,
          docType:
            PURCHASE_DOC_TYPE[inv.documentType] ??
            CONTABILIDAD_SUNAT_DOC_TYPE.FACTURA,
          series: inv.series,
          number: inv.number,
          counterpartyDocType: docIdentityType(inv.supplier.ruc),
          counterpartyDoc: inv.supplier.ruc,
          counterpartyName: inv.supplier.businessName,
          taxAffectation: inv.taxAffectation,
          taxableBase: Number(inv.taxableBase),
          igv: Number(inv.igvAmount),
          ipm: Number(inv.ipmAmount ?? 0),
          total: Number(inv.totalAmount),
          status:
            inv.status === CONTABILIDAD_PURCHASE_STATUS.CANCELLED
              ? 'CANCELLED'
              : 'ACTIVE',
          kind: 'INVOICE' as const,
          currency: inv.currencyCode,
          exchangeRate: inv.exchangeRate ? Number(inv.exchangeRate) : null,
          modified: null,
          noCredit: purchaseWithoutCredit(inv),
          detraction: det
            ? {
                date: formatDateOnly(det.paidAt ?? det.operationDate),
                number: det.certificateNumber,
              }
            : null,
        };
      }),
      ...[
        ...creditNotes.map((n) => ({ n, credit: true })),
        ...debitNotes.map((n) => ({ n, credit: false })),
      ].map(({ n, credit }) => {
        return {
          id: n.id,
          issueDate: formatDateOnly(n.issueDate),
          dueDate: null,
          docType: credit
            ? CONTABILIDAD_SUNAT_DOC_TYPE.CREDIT_NOTE
            : CONTABILIDAD_SUNAT_DOC_TYPE.DEBIT_NOTE,
          series: n.series,
          number: n.number,
          counterpartyDocType: docIdentityType(n.supplier.ruc),
          counterpartyDoc: n.supplier.ruc,
          counterpartyName: n.supplier.businessName,
          taxAffectation:
            n.taxAffectation || n.invoice?.taxAffectation || 'TAXABLE',
          taxableBase: signedNoteAmount(Number(n.taxableBase), credit),
          igv: signedNoteAmount(Number(n.igvAmount), credit),
          ipm: signedNoteAmount(Number(n.ipmAmount ?? 0), credit),
          total: signedNoteAmount(Number(n.totalAmount), credit),
          status: n.status === 'CANCELLED' ? 'CANCELLED' : 'ACTIVE',
          kind: credit ? ('CREDIT_NOTE' as const) : ('DEBIT_NOTE' as const),
          currency: n.currencyCode || n.invoice?.currencyCode || 'PEN',
          exchangeRate: n.exchangeRate
            ? Number(n.exchangeRate)
            : n.invoice?.exchangeRate
              ? Number(n.invoice.exchangeRate)
              : null,
          modified: n.invoice
            ? {
                date: formatDateOnly(n.invoice.issueDate),
                type:
                  PURCHASE_DOC_TYPE[n.invoice.documentType] ??
                  CONTABILIDAD_SUNAT_DOC_TYPE.FACTURA,
                series: n.invoice.series,
                number: n.invoice.number,
              }
            : null,
          // La nota sigue al comprobante: sin crédito fiscal si el original no lo tiene.
          noCredit: n.invoice ? purchaseWithoutCredit(n.invoice) : false,
          detraction: null,
        };
      }),
    ];
    return rows.sort((a, b) =>
      `${a.issueDate}|${a.docType}|${a.series}|${a.number}`.localeCompare(
        `${b.issueDate}|${b.docType}|${b.series}|${b.number}`,
      ),
    );
  }
}
