import type { Prisma } from '@prisma/client';
import { parseDateOnly } from '../../../../../shared/domain/utils/peru-date.util';
import type { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import { CONTABILIDAD_STATEMENT_EXCLUDED_ENTRY_KINDS } from '../../../domain/constants/contabilidad-financial-statements.defaults';
import {
  CONTABILIDAD_JOURNAL_EFFECTIVE_STATUSES,
  CONTABILIDAD_JOURNAL_ENTRY_KIND,
  CONTABILIDAD_JOURNAL_SOURCE_TYPE,
  CONTABILIDAD_JOURNAL_STATUS,
} from '../../../domain/constants/contabilidad-journal.defaults';
import type {
  LedgerAccount,
  LedgerEntryLines,
  LedgerFilter,
  LedgerReader,
  LedgerTotals,
} from '../../../domain/utils/contabilidad-statements-engine';

/**
 * Filtro Prisma equivalente a `statementIncludesEntry`: POSTED + REVERSED,
 * sin APERTURA/CIERRE/DESTINO ni sus reversiones, de una sola entidad.
 */
export function statementEntryWhere(
  applicationId: string,
  legalEntityId: string,
  dateFrom: string | null,
  dateTo: string,
): Prisma.ContabilidadJournalEntryWhereInput {
  const excluded = [...CONTABILIDAD_STATEMENT_EXCLUDED_ENTRY_KINDS];
  return {
    applicationId,
    legalEntityId,
    status: { in: [...CONTABILIDAD_JOURNAL_EFFECTIVE_STATUSES] },
    entryKind: { notIn: excluded },
    OR: [
      { reversalOfId: null },
      { reversalOf: { entryKind: { notIn: excluded } } },
    ],
    entryDate: {
      ...(dateFrom ? { gte: parseDateOnly(dateFrom) } : {}),
      lte: parseDateOnly(dateTo),
    },
  };
}

export class ContabilidadPrismaLedgerReader implements LedgerReader {
  constructor(
    private readonly prisma: PrismaService,
    private readonly applicationId: string,
    private readonly legalEntityId: string,
  ) {}

  async accounts(): Promise<LedgerAccount[]> {
    return this.prisma.contabilidadAccount.findMany({
      where: { applicationId: this.applicationId },
      select: {
        id: true,
        code: true,
        name: true,
        accountType: true,
        level: true,
        analyticalDestinationCode: true,
      },
    });
  }

  async totals(filter: LedgerFilter): Promise<LedgerTotals> {
    const grouped = await this.prisma.contabilidadJournalEntryLine.groupBy({
      by: ['accountId'],
      where: {
        journalEntry: statementEntryWhere(
          this.applicationId,
          this.legalEntityId,
          filter.dateFrom,
          filter.dateTo,
        ),
        ...(filter.costCenterId ? { costCenterId: filter.costCenterId } : {}),
      },
      _sum: { debit: true, credit: true },
    });
    return new Map(
      grouped.map((g) => [
        g.accountId,
        {
          debit: Number(g._sum.debit ?? 0),
          credit: Number(g._sum.credit ?? 0),
        },
      ]),
    );
  }

  async entriesTouching(
    filter: { dateFrom: string; dateTo: string },
    accountIds: readonly string[],
  ): Promise<LedgerEntryLines[]> {
    const rows = await this.prisma.contabilidadJournalEntry.findMany({
      where: {
        ...statementEntryWhere(
          this.applicationId,
          this.legalEntityId,
          filter.dateFrom,
          filter.dateTo,
        ),
        lines: { some: { accountId: { in: [...accountIds] } } },
      },
      select: {
        id: true,
        lines: { select: { accountId: true, debit: true, credit: true } },
      },
    });
    return rows.map((r) => ({
      id: r.id,
      lines: r.lines.map((l) => ({
        accountId: l.accountId,
        debit: Number(l.debit),
        credit: Number(l.credit),
      })),
    }));
  }

  async closedYears(): Promise<Set<number>> {
    const rows = await this.prisma.contabilidadJournalEntry.findMany({
      where: {
        applicationId: this.applicationId,
        legalEntityId: this.legalEntityId,
        entryKind: CONTABILIDAD_JOURNAL_ENTRY_KIND.CIERRE,
        status: CONTABILIDAD_JOURNAL_STATUS.POSTED,
        reversalOfId: null,
        sourceType: CONTABILIDAD_JOURNAL_SOURCE_TYPE.PERIOD_CLOSING,
      },
      select: { entryDate: true },
      distinct: ['periodId'],
    });
    return new Set(rows.map((r) => r.entryDate.getUTCFullYear()));
  }

  async firstEntryYear(): Promise<number | null> {
    const agg = await this.prisma.contabilidadJournalEntry.aggregate({
      where: {
        applicationId: this.applicationId,
        legalEntityId: this.legalEntityId,
        status: { in: [...CONTABILIDAD_JOURNAL_EFFECTIVE_STATUSES] },
      },
      _min: { entryDate: true },
    });
    return agg._min.entryDate ? agg._min.entryDate.getUTCFullYear() : null;
  }
}
