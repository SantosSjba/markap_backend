import { Prisma } from '@prisma/client';
import { toIsoDate } from '../../../../../shared/domain/utils/peru-date.util';
import type {
  ContabilidadJournalEntryDetailDto,
  ContabilidadJournalEntryListItemDto,
  ContabilidadJournalLineDto,
} from '../../../domain/repositories/contabilidad-journal.repository';
import { CONTABILIDAD_JOURNAL_SOURCE_TYPE } from '../../../domain/constants/contabilidad-journal.defaults';
import { formatPenAmount } from '../../../domain/utils/contabilidad-journal-amounts';
import { formatExchangeRate } from '../../../domain/utils/contabilidad-multicurrency.util';

type JournalLineRow = {
  id: string;
  lineNumber: number;
  accountId: string;
  debit: Prisma.Decimal;
  credit: Prisma.Decimal;
  foreignCurrency: string | null;
  foreignAmount: Prisma.Decimal | null;
  exchangeRate: Prisma.Decimal | null;
  costCenterId: string | null;
  auxiliaryRuc: string | null;
  auxiliaryDoc: string | null;
  description: string | null;
  account: { code: string; name: string };
  costCenter: { code: string; name: string } | null;
};

/** Relaciones con documentos que se cuentan para saber si el asiento es automático. */
export const journalLinkedSourceCount = {
  treasuryMovements: true,
  purchaseInvoices: true,
  purchaseCreditNotes: true,
  purchaseDebitNotes: true,
  salesInvoices: true,
  salesCreditNotes: true,
  salesDebitNotes: true,
  detracciones: true,
  retentions: true,
  perceptions: true,
  inventoryMovements: true,
} as const;

const LINKED_SOURCE_BY_RELATION: Record<
  keyof typeof journalLinkedSourceCount,
  string
> = {
  treasuryMovements: CONTABILIDAD_JOURNAL_SOURCE_TYPE.TREASURY_MOVEMENT,
  purchaseInvoices: CONTABILIDAD_JOURNAL_SOURCE_TYPE.PURCHASE_INVOICE,
  purchaseCreditNotes: CONTABILIDAD_JOURNAL_SOURCE_TYPE.PURCHASE_CREDIT_NOTE,
  purchaseDebitNotes: CONTABILIDAD_JOURNAL_SOURCE_TYPE.PURCHASE_DEBIT_NOTE,
  salesInvoices: CONTABILIDAD_JOURNAL_SOURCE_TYPE.SALES_INVOICE,
  salesCreditNotes: CONTABILIDAD_JOURNAL_SOURCE_TYPE.SALES_CREDIT_NOTE,
  salesDebitNotes: CONTABILIDAD_JOURNAL_SOURCE_TYPE.SALES_DEBIT_NOTE,
  detracciones: CONTABILIDAD_JOURNAL_SOURCE_TYPE.DETRACCION,
  retentions: CONTABILIDAD_JOURNAL_SOURCE_TYPE.RETENTION,
  perceptions: CONTABILIDAD_JOURNAL_SOURCE_TYPE.PERCEPTION,
  inventoryMovements: CONTABILIDAD_JOURNAL_SOURCE_TYPE.INVENTORY_MOVEMENT,
};

/** Orígenes que no son documentos (no bloquean la reversión manual). */
const NON_DOCUMENT_SOURCES = new Set<string>([
  CONTABILIDAD_JOURNAL_SOURCE_TYPE.PERIOD_CLOSING,
  CONTABILIDAD_JOURNAL_SOURCE_TYPE.FX_REVALUATION,
]);

/** Documentos vinculados a un asiento (relaciones y origen declarado). */
export function journalLinkedSources(row: {
  sourceType?: string | null;
  _count?: Partial<Record<string, number>>;
}): string[] {
  const sources = new Set<string>();
  if (row.sourceType && !NON_DOCUMENT_SOURCES.has(row.sourceType))
    sources.add(row.sourceType);
  for (const [relation, source] of Object.entries(LINKED_SOURCE_BY_RELATION)) {
    if ((row._count?.[relation] ?? 0) > 0) sources.add(source);
  }
  return [...sources];
}

type JournalEntryRow = {
  id: string;
  periodId: string;
  entryNumber: number;
  entryDate: Date;
  description: string;
  status: string;
  entryKind: string;
  sourceType: string | null;
  sourceId: string | null;
  totalDebit: Prisma.Decimal;
  totalCredit: Prisma.Decimal;
  postedAt: Date | null;
  reversalOfId: string | null;
  createdAt: Date;
  updatedAt: Date;
  lines?: JournalLineRow[];
  reversalOf?: { id: string; entryNumber: number } | null;
  reversals?: {
    id: string;
    entryNumber: number;
    entryDate: Date;
    status: string;
  }[];
  _count?: { lines?: number } & Partial<Record<string, number>>;
};

function toLineDto(row: JournalLineRow): ContabilidadJournalLineDto {
  return {
    id: row.id,
    lineNumber: row.lineNumber,
    accountId: row.accountId,
    accountCode: row.account.code,
    accountName: row.account.name,
    debit: formatPenAmount(Number(row.debit)),
    credit: formatPenAmount(Number(row.credit)),
    foreignCurrency: row.foreignCurrency,
    foreignAmount:
      row.foreignAmount != null
        ? formatPenAmount(Number(row.foreignAmount))
        : null,
    exchangeRate:
      row.exchangeRate != null
        ? formatExchangeRate(Number(row.exchangeRate))
        : null,
    costCenterId: row.costCenterId,
    costCenterCode: row.costCenter?.code ?? null,
    costCenterName: row.costCenter?.name ?? null,
    auxiliaryRuc: row.auxiliaryRuc,
    auxiliaryDoc: row.auxiliaryDoc,
    description: row.description,
  };
}

export const ContabilidadJournalPrismaMapper = {
  toListItem(row: JournalEntryRow): ContabilidadJournalEntryListItemDto {
    return {
      id: row.id,
      periodId: row.periodId,
      entryNumber: row.entryNumber,
      entryDate: toIsoDate(row.entryDate),
      description: row.description,
      status: row.status,
      entryKind: row.entryKind,
      sourceType: row.sourceType,
      sourceId: row.sourceId,
      totalDebit: formatPenAmount(Number(row.totalDebit)),
      totalCredit: formatPenAmount(Number(row.totalCredit)),
      lineCount: row._count?.lines ?? row.lines?.length ?? 0,
      postedAt: row.postedAt?.toISOString() ?? null,
      reversalOfId: row.reversalOfId,
    };
  },

  toDetail(row: JournalEntryRow): ContabilidadJournalEntryDetailDto {
    return {
      ...ContabilidadJournalPrismaMapper.toListItem(row),
      lines: (row.lines ?? []).map(toLineDto),
      linkedSources: journalLinkedSources(row),
      reversalOfNumber: row.reversalOf?.entryNumber ?? null,
      reversedById: row.reversals?.[0]?.id ?? null,
      reversedByNumber: row.reversals?.[0]?.entryNumber ?? null,
      reversedByDate: row.reversals?.[0]
        ? toIsoDate(row.reversals[0].entryDate)
        : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  },
};
