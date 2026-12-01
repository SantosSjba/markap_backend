import { toIsoDate } from '../../../../../shared/domain/utils/peru-date.util';
import type {
  ContabilidadBankAccountDto,
  ContabilidadBankReconciliationDto,
  ContabilidadCashBoxDto,
  ContabilidadTreasuryMovementDto,
} from '../../../domain/repositories/contabilidad-treasury.repository';
import { formatPenAmount } from '../../../domain/utils/contabilidad-journal-amounts';
import {
  formatExchangeRate,
  FUNCTIONAL_CURRENCY,
} from '../../../domain/utils/contabilidad-multicurrency.util';

import { treasuryLedgerDifference } from '../../../domain/utils/contabilidad-treasury-ledger.util';

/** Saldo contable de la cuenta asociada a una caja o cuenta bancaria. */
export interface TreasuryLedgerInfo {
  balance: number;
  shared: boolean;
}

const ledgerFields = (
  ledger: TreasuryLedgerInfo | undefined,
  treasuryPen: number,
) =>
  ledger
    ? {
        ledgerBalance: formatPenAmount(ledger.balance),
        ledgerDifference: formatPenAmount(
          treasuryLedgerDifference(ledger.balance, treasuryPen),
        ),
        ledgerAccountShared: ledger.shared,
      }
    : {};

export const ContabilidadTreasuryPrismaMapper = {
  toCashBox(
    row: {
      id: string;
      accountId: string;
      code: string;
      name: string;
      isActive: boolean;
      account: { code: string; name: string };
    },
    balance: number,
    ledger?: TreasuryLedgerInfo,
  ): ContabilidadCashBoxDto {
    return {
      id: row.id,
      accountId: row.accountId,
      accountCode: row.account.code,
      accountName: row.account.name,
      code: row.code,
      name: row.name,
      isActive: row.isActive,
      balance: formatPenAmount(balance),
      ...ledgerFields(ledger, balance),
    };
  },

  toBankAccount(
    row: {
      id: string;
      accountId: string;
      code: string;
      bankName: string;
      accountNumber: string;
      cci: string | null;
      currency: string;
      isActive: boolean;
      account: { code: string; name: string };
    },
    balance: number,
    balancePen: number = balance,
    ledger?: TreasuryLedgerInfo,
  ): ContabilidadBankAccountDto {
    return {
      id: row.id,
      accountId: row.accountId,
      accountCode: row.account.code,
      accountName: row.account.name,
      code: row.code,
      bankName: row.bankName,
      accountNumber: row.accountNumber,
      cci: row.cci,
      currency: row.currency,
      isActive: row.isActive,
      balance: formatPenAmount(balance),
      balancePen: formatPenAmount(balancePen),
      ...ledgerFields(ledger, balancePen),
    };
  },

  toMovement(row: {
    id: string;
    periodId: string;
    movementType: string;
    sourceType: string;
    cashBoxId: string | null;
    bankAccountId: string | null;
    offsetAccountId: string | null;
    transferGroupId: string | null;
    currencyCode?: string;
    foreignAmount?: { toString(): string } | number | null;
    exchangeRate?: { toString(): string } | number | null;
    amount: { toString(): string } | number;
    fxDifference?: { toString(): string } | number;
    movementDate: Date;
    description: string;
    originType?: string;
    status?: string;
    journalEntryId: string | null;
    reconciliationId: string | null;
    reconciledAt: Date | null;
    cancelledAt?: Date | null;
    cancelledBy?: string | null;
    cancelReason?: string | null;
    createdAt: Date;
    cashBox?: { code: string; name: string } | null;
    bankAccount?: { code: string; bankName: string } | null;
    offsetAccount?: { code: string; name: string } | null;
  }): ContabilidadTreasuryMovementDto {
    return {
      id: row.id,
      periodId: row.periodId,
      movementType: row.movementType,
      sourceType: row.sourceType,
      cashBoxId: row.cashBoxId,
      cashBoxCode: row.cashBox?.code ?? null,
      cashBoxName: row.cashBox?.name ?? null,
      bankAccountId: row.bankAccountId,
      bankCode: row.bankAccount?.code ?? null,
      bankName: row.bankAccount?.bankName ?? null,
      offsetAccountId: row.offsetAccountId,
      offsetAccountCode: row.offsetAccount?.code ?? null,
      offsetAccountName: row.offsetAccount?.name ?? null,
      transferGroupId: row.transferGroupId,
      currencyCode: row.currencyCode ?? FUNCTIONAL_CURRENCY,
      foreignAmount:
        row.foreignAmount != null
          ? formatPenAmount(Number(row.foreignAmount))
          : null,
      exchangeRate:
        row.exchangeRate != null
          ? formatExchangeRate(Number(row.exchangeRate))
          : null,
      amount: formatPenAmount(Number(row.amount)),
      fxDifference: formatPenAmount(Number(row.fxDifference ?? 0)),
      movementDate: toIsoDate(row.movementDate),
      description: row.description,
      originType: row.originType ?? 'MANUAL',
      status: row.status ?? 'ACTIVE',
      journalEntryId: row.journalEntryId,
      reconciliationId: row.reconciliationId,
      reconciledAt: row.reconciledAt?.toISOString() ?? null,
      cancelledAt: row.cancelledAt?.toISOString() ?? null,
      cancelledBy: row.cancelledBy ?? null,
      cancelReason: row.cancelReason ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  },

  toReconciliation(
    row: {
      id: string;
      bankAccountId: string;
      periodId: string;
      statementBalance: { toString(): string } | number;
      notes: string | null;
      status: string;
      justification?: string | null;
      closedDifference?: { toString(): string } | number | null;
      closedBy?: string | null;
      closedAt: Date | null;
      createdAt: Date;
      updatedAt: Date;
      bankAccount: { code: string; bankName: string; currency?: string };
    },
    computed: {
      periodEndDate: string;
      bookBalance: number;
      bookBalanceSource: 'LEDGER' | 'SUBLEDGER';
      pendingIn: number;
      pendingOut: number;
      adjustedBookBalance: number;
      difference: number;
      reconciledCount: number;
      pendingCount: number;
    },
  ): ContabilidadBankReconciliationDto {
    return {
      id: row.id,
      bankAccountId: row.bankAccountId,
      bankCode: row.bankAccount.code,
      bankName: row.bankAccount.bankName,
      periodId: row.periodId,
      periodEndDate: computed.periodEndDate,
      currency: row.bankAccount.currency ?? FUNCTIONAL_CURRENCY,
      statementBalance: formatPenAmount(Number(row.statementBalance)),
      bookBalance: formatPenAmount(computed.bookBalance),
      bookBalanceSource: computed.bookBalanceSource,
      pendingIn: formatPenAmount(computed.pendingIn),
      pendingOut: formatPenAmount(computed.pendingOut),
      adjustedBookBalance: formatPenAmount(computed.adjustedBookBalance),
      difference: formatPenAmount(computed.difference),
      reconciledCount: computed.reconciledCount,
      pendingCount: computed.pendingCount,
      notes: row.notes,
      status: row.status,
      justification: row.justification ?? null,
      closedDifference:
        row.closedDifference != null
          ? formatPenAmount(Number(row.closedDifference))
          : null,
      closedBy: row.closedBy ?? null,
      closedAt: row.closedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  },
};
