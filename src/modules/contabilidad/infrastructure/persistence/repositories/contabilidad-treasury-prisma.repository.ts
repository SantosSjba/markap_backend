import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { parseDateOnly } from '../../../../../shared/domain/utils/peru-date.util';
import {
  Atomic,
  PrismaService,
} from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import { CONTABILIDAD_DOCUMENT_STATUS } from '../../../domain/constants/contabilidad-documents.defaults';
import {
  CONTABILIDAD_JOURNAL_SOURCE_TYPE,
  CONTABILIDAD_JOURNAL_STATUS,
} from '../../../domain/constants/contabilidad-journal.defaults';
import { CONTABILIDAD_ACCOUNTS } from '../../../domain/constants/contabilidad-pcge-accounts';
import {
  CONTABILIDAD_RECONCILIATION_STATUS,
  CONTABILIDAD_TREASURY_DEFAULTS,
  CONTABILIDAD_TREASURY_MOVEMENT_TYPE,
  CONTABILIDAD_TREASURY_ORIGIN_TYPE,
  CONTABILIDAD_TREASURY_SOURCE_TYPE,
} from '../../../domain/constants/contabilidad-treasury.defaults';
import type {
  ContabilidadJournalLineInput,
  ContabilidadJournalRepository,
} from '../../../domain/repositories/contabilidad-journal.repository';
import { CONTABILIDAD_JOURNAL_REPOSITORY } from '../../../domain/repositories/contabilidad-journal.repository';
import type {
  ContabilidadBankAccountDto,
  ContabilidadBankReconciliationDto,
  ContabilidadCashBoxDto,
  ContabilidadTreasuryMovementDto,
  ContabilidadTreasuryRepository,
  CancelTreasuryDocumentInput,
  CloseReconciliationInput,
  CreateBankAccountInput,
  CreateCashBoxInput,
  CreateTreasuryMovementInput,
  CreateTreasuryTransferInput,
  ListTreasuryMovementsFilters,
  UpdateBankAccountInput,
  UpdateCashBoxInput,
  UpsertReconciliationInput,
} from '../../../domain/repositories/contabilidad-treasury.repository';
import {
  parsePenAmount,
  roundPenAmount,
} from '../../../domain/utils/contabilidad-journal-amounts';
import {
  CONTABILIDAD_RATE_NATURE,
  FUNCTIONAL_CURRENCY,
  normalizeCurrencyCode,
} from '../../../domain/utils/contabilidad-multicurrency.util';
import {
  computeReconciliation,
  computeTransferFx,
  reconciliationCloseViolation,
} from '../../../domain/utils/contabilidad-settlement.util';
import { periodReferenceDate } from '../../../domain/utils/contabilidad-tax-params.util';
import {
  resolveDayExchangeRate,
  resolveTreasuryPenAmount,
} from '../helpers/contabilidad-invoice-multicurrency.helper';
import {
  ContabilidadTreasuryPrismaMapper,
  type TreasuryLedgerInfo,
} from '../mappers/contabilidad-treasury-prisma.mapper';
import {
  ledgerBalanceFromSums,
  sharedTreasuryAccountIds,
} from '../../../domain/utils/contabilidad-treasury-ledger.util';

const movementInclude = {
  cashBox: { select: { code: true, name: true } },
  bankAccount: { select: { code: true, bankName: true } },
  offsetAccount: { select: { code: true, name: true } },
} as const;

const reconciliationInclude = {
  bankAccount: {
    select: { code: true, bankName: true, currency: true, accountId: true },
  },
  period: { select: { year: true, month: true } },
} as const;

const cashInclude = {
  account: { select: { code: true, name: true } },
} as const;
const bankInclude = {
  account: { select: { code: true, name: true } },
} as const;

@Injectable()
export class ContabilidadTreasuryPrismaRepository implements ContabilidadTreasuryRepository {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CONTABILIDAD_JOURNAL_REPOSITORY)
    private readonly journal: ContabilidadJournalRepository,
  ) {}

  async ensureDefaults(applicationId: string): Promise<void> {
    const cashCount = await this.prisma.contabilidadCashBox.count({
      where: { applicationId },
    });
    if (cashCount === 0) {
      const cashAccount = await this.prisma.contabilidadAccount.findUnique({
        where: {
          applicationId_code: {
            applicationId,
            code: CONTABILIDAD_TREASURY_DEFAULTS.CASH_ACCOUNT_CODE,
          },
        },
      });
      if (cashAccount) {
        await this.prisma.contabilidadCashBox.create({
          data: {
            applicationId,
            accountId: cashAccount.id,
            code: CONTABILIDAD_TREASURY_DEFAULTS.CASH_CODE,
            name: CONTABILIDAD_TREASURY_DEFAULTS.CASH_NAME,
          },
        });
      }
    }

    const bankCount = await this.prisma.contabilidadBankAccount.count({
      where: { applicationId },
    });
    if (bankCount === 0) {
      const bankAccount = await this.prisma.contabilidadAccount.findUnique({
        where: {
          applicationId_code: {
            applicationId,
            code: CONTABILIDAD_TREASURY_DEFAULTS.BANK_ACCOUNT_CODE,
          },
        },
      });
      if (bankAccount) {
        await this.prisma.contabilidadBankAccount.create({
          data: {
            applicationId,
            accountId: bankAccount.id,
            code: CONTABILIDAD_TREASURY_DEFAULTS.BANK_CODE,
            bankName: CONTABILIDAD_TREASURY_DEFAULTS.BANK_NAME,
            accountNumber: CONTABILIDAD_TREASURY_DEFAULTS.BANK_ACCOUNT_NUMBER,
            cci: null,
            currency: 'PEN',
          },
        });
      }
    }
  }

  private async toBankAccountDto(
    applicationId: string,
    row: Parameters<typeof ContabilidadTreasuryPrismaMapper.toBankAccount>[0],
    ledger?: Map<string, TreasuryLedgerInfo>,
  ): Promise<ContabilidadBankAccountDto> {
    const balances = await this.computeBankBalance(
      applicationId,
      row.id,
      row.currency,
    );
    const ledgerInfo =
      ledger ?? (await this.ledgerBalances(applicationId, [row.accountId]));
    return ContabilidadTreasuryPrismaMapper.toBankAccount(
      row,
      balances.balance,
      balances.balancePen,
      ledgerInfo.get(row.accountId),
    );
  }

  /**
   * Saldo contable acumulado (asientos registrados y revertidos, que se compensan con su
   * reversión) de las cuentas asociadas a cajas y bancos, y si cada cuenta es compartida.
   */
  private async ledgerBalances(
    applicationId: string,
    accountIds: string[],
  ): Promise<Map<string, TreasuryLedgerInfo>> {
    const ids = [...new Set(accountIds)];
    if (!ids.length) return new Map();
    const [sums, boxes, banks] = await Promise.all([
      this.prisma.contabilidadJournalEntryLine.groupBy({
        by: ['accountId'],
        where: {
          accountId: { in: ids },
          journalEntry: {
            applicationId,
            status: {
              in: [
                CONTABILIDAD_JOURNAL_STATUS.POSTED,
                CONTABILIDAD_JOURNAL_STATUS.REVERSED,
              ],
            },
          },
        },
        _sum: { debit: true, credit: true },
      }),
      this.prisma.contabilidadCashBox.findMany({
        where: { applicationId, accountId: { in: ids } },
        select: { accountId: true },
      }),
      this.prisma.contabilidadBankAccount.findMany({
        where: { applicationId, accountId: { in: ids } },
        select: { accountId: true },
      }),
    ]);
    const shared = sharedTreasuryAccountIds(
      [...boxes, ...banks].map((r) => r.accountId),
    );
    const byAccount = new Map(sums.map((s) => [s.accountId, s._sum]));
    return new Map(
      ids.map((id) => {
        const sum = byAccount.get(id);
        return [
          id,
          {
            balance: ledgerBalanceFromSums(
              sum?.debit == null ? 0 : Number(sum.debit),
              sum?.credit == null ? 0 : Number(sum.credit),
            ),
            shared: shared.has(id),
          },
        ];
      }),
    );
  }

  async listCashBoxes(
    applicationId: string,
  ): Promise<ContabilidadCashBoxDto[]> {
    const rows = await this.prisma.contabilidadCashBox.findMany({
      where: { applicationId },
      include: cashInclude,
      orderBy: [{ isActive: 'desc' }, { code: 'asc' }],
    });
    const ledger = await this.ledgerBalances(
      applicationId,
      rows.map((r) => r.accountId),
    );
    return Promise.all(
      rows.map(async (row) =>
        ContabilidadTreasuryPrismaMapper.toCashBox(
          row,
          await this.computeCashBalance(applicationId, row.id),
          ledger.get(row.accountId),
        ),
      ),
    );
  }

  async findCashBoxById(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadCashBoxDto | null> {
    const row = await this.prisma.contabilidadCashBox.findFirst({
      where: { applicationId, id },
      include: cashInclude,
    });
    if (!row) return null;
    const ledger = await this.ledgerBalances(applicationId, [row.accountId]);
    return ContabilidadTreasuryPrismaMapper.toCashBox(
      row,
      await this.computeCashBalance(applicationId, row.id),
      ledger.get(row.accountId),
    );
  }

  async createCashBox(
    applicationId: string,
    input: CreateCashBoxInput,
  ): Promise<ContabilidadCashBoxDto> {
    const row = await this.prisma.contabilidadCashBox.create({
      data: {
        applicationId,
        accountId: input.accountId,
        code: input.code.trim().toUpperCase(),
        name: input.name.trim(),
      },
      include: cashInclude,
    });
    return ContabilidadTreasuryPrismaMapper.toCashBox(row, 0);
  }

  async updateCashBox(
    applicationId: string,
    id: string,
    input: UpdateCashBoxInput,
  ): Promise<ContabilidadCashBoxDto> {
    const row = await this.prisma.contabilidadCashBox.update({
      where: { id },
      data: {
        code: input.code?.trim().toUpperCase(),
        name: input.name?.trim(),
        accountId: input.accountId,
        isActive: input.isActive,
      },
      include: cashInclude,
    });
    if (row.applicationId !== applicationId)
      throw new Error('Caja no encontrada.');
    return ContabilidadTreasuryPrismaMapper.toCashBox(
      row,
      await this.computeCashBalance(applicationId, row.id),
    );
  }

  async listBankAccounts(
    applicationId: string,
  ): Promise<ContabilidadBankAccountDto[]> {
    const rows = await this.prisma.contabilidadBankAccount.findMany({
      where: { applicationId },
      include: bankInclude,
      orderBy: [{ isActive: 'desc' }, { code: 'asc' }],
    });
    const ledger = await this.ledgerBalances(
      applicationId,
      rows.map((r) => r.accountId),
    );
    return Promise.all(
      rows.map(async (row) =>
        this.toBankAccountDto(applicationId, row, ledger),
      ),
    );
  }

  async findBankAccountById(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadBankAccountDto | null> {
    const row = await this.prisma.contabilidadBankAccount.findFirst({
      where: { applicationId, id },
      include: bankInclude,
    });
    if (!row) return null;
    return this.toBankAccountDto(applicationId, row);
  }

  async createBankAccount(
    applicationId: string,
    input: CreateBankAccountInput,
  ): Promise<ContabilidadBankAccountDto> {
    const row = await this.prisma.contabilidadBankAccount.create({
      data: {
        applicationId,
        accountId: input.accountId,
        code: input.code.trim().toUpperCase(),
        bankName: input.bankName.trim(),
        accountNumber: input.accountNumber.trim(),
        cci: input.cci?.trim() || null,
        currency: input.currency?.trim().toUpperCase() || 'PEN',
      },
      include: bankInclude,
    });
    return ContabilidadTreasuryPrismaMapper.toBankAccount(row, 0);
  }

  async updateBankAccount(
    applicationId: string,
    id: string,
    input: UpdateBankAccountInput,
  ): Promise<ContabilidadBankAccountDto> {
    const row = await this.prisma.contabilidadBankAccount.update({
      where: { id },
      data: {
        code: input.code?.trim().toUpperCase(),
        bankName: input.bankName?.trim(),
        accountNumber: input.accountNumber?.trim(),
        cci: input.cci === undefined ? undefined : input.cci?.trim() || null,
        currency: input.currency?.trim().toUpperCase(),
        accountId: input.accountId,
        isActive: input.isActive,
      },
      include: bankInclude,
    });
    if (row.applicationId !== applicationId)
      throw new Error('Cuenta bancaria no encontrada.');
    return this.toBankAccountDto(applicationId, row);
  }

  async listMovements(
    applicationId: string,
    filters: ListTreasuryMovementsFilters,
  ): Promise<ContabilidadTreasuryMovementDto[]> {
    const where: Prisma.ContabilidadTreasuryMovementWhereInput = {
      applicationId,
    };
    if (filters.periodId) where.periodId = filters.periodId;
    if (filters.cashBoxId) where.cashBoxId = filters.cashBoxId;
    if (filters.bankAccountId) where.bankAccountId = filters.bankAccountId;
    if (filters.movementType) where.movementType = filters.movementType;
    if (filters.sourceType) where.sourceType = filters.sourceType;
    if (filters.status) where.status = filters.status;
    if (filters.originType) where.originType = filters.originType;
    if (filters.unreconciledOnly) {
      where.sourceType = CONTABILIDAD_TREASURY_SOURCE_TYPE.BANK;
      where.reconciledAt = null;
      where.status = CONTABILIDAD_DOCUMENT_STATUS.ACTIVE;
    }
    if (filters.dateFrom || filters.dateTo) {
      where.movementDate = {};
      if (filters.dateFrom)
        where.movementDate.gte = parseDateOnly(filters.dateFrom);
      if (filters.dateTo)
        where.movementDate.lte = parseDateOnly(filters.dateTo);
    }
    const q = filters.search?.trim();
    if (q) where.description = { contains: q, mode: 'insensitive' };

    const rows = await this.prisma.contabilidadTreasuryMovement.findMany({
      where,
      include: movementInclude,
      orderBy: [{ movementDate: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map((row) => ContabilidadTreasuryPrismaMapper.toMovement(row));
  }

  async findMovementById(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadTreasuryMovementDto | null> {
    const row = await this.prisma.contabilidadTreasuryMovement.findFirst({
      where: { applicationId, id },
      include: movementInclude,
    });
    return row ? ContabilidadTreasuryPrismaMapper.toMovement(row) : null;
  }

  @Atomic()
  async createMovementWithJournal(
    applicationId: string,
    input: CreateTreasuryMovementInput,
    createdBy?: string | null,
  ): Promise<ContabilidadTreasuryMovementDto> {
    const isIn = input.movementType === CONTABILIDAD_TREASURY_MOVEMENT_TYPE.IN;
    const fx = await resolveTreasuryPenAmount(this.prisma, applicationId, {
      sourceType: input.sourceType,
      bankAccountId: input.bankAccountId,
      amount: input.amount,
      foreignAmount: input.foreignAmount,
      exchangeRate: input.exchangeRate,
      movementDate: input.movementDate,
      nature: isIn
        ? CONTABILIDAD_RATE_NATURE.COLLECTION
        : CONTABILIDAD_RATE_NATURE.PAYMENT,
    });
    const amount = fx.penAmount;
    if (Number.isNaN(amount) || amount <= 0)
      throw new Error('Importe no válido.');

    const ledgerAccountId = await this.resolveLedgerAccountId(
      applicationId,
      input,
    );
    const ledgerLine: ContabilidadJournalLineInput = {
      accountId: ledgerAccountId,
      ...(isIn ? { debit: amount } : { credit: amount }),
      ...(fx.foreignAmount != null
        ? {
            foreignCurrency: fx.currencyCode,
            foreignAmount: fx.foreignAmount,
            exchangeRate: fx.exchangeRate,
          }
        : {}),
      auxiliaryRuc: input.auxiliaryRuc ?? null,
      auxiliaryDoc: input.auxiliaryDoc ?? null,
    };

    let offsetLines: ContabilidadJournalLineInput[];
    if (input.offsetLines?.length) {
      const net = roundPenAmount(
        input.offsetLines.reduce(
          (sum, line) => sum + (line.credit ?? 0) - (line.debit ?? 0),
          0,
        ),
      );
      const expected = isIn ? amount : -amount;
      if (Math.abs(net - expected) > 0.005)
        throw new Error(
          'Las contrapartidas no cuadran con el importe del movimiento.',
        );
      offsetLines = input.offsetLines.map((line) => ({ ...line }));
    } else {
      offsetLines = [
        {
          accountId: input.offsetAccountId,
          ...(isIn ? { credit: amount } : { debit: amount }),
          auxiliaryRuc: input.auxiliaryRuc ?? null,
          auxiliaryDoc: input.auxiliaryDoc ?? null,
        },
      ];
    }

    const movementId = randomUUID();
    const journal = await this.journal.createAndPost(
      applicationId,
      {
        periodId: input.periodId,
        entryDate: input.movementDate,
        description: input.description.trim(),
        lines: isIn
          ? [ledgerLine, ...offsetLines]
          : [...offsetLines, ledgerLine],
        sourceType:
          input.journalSourceType ??
          CONTABILIDAD_JOURNAL_SOURCE_TYPE.TREASURY_MOVEMENT,
        sourceId: input.journalSourceId ?? movementId,
      },
      createdBy,
    );

    const row = await this.prisma.contabilidadTreasuryMovement.create({
      data: {
        id: movementId,
        applicationId,
        periodId: input.periodId,
        movementType: input.movementType,
        sourceType: input.sourceType,
        cashBoxId:
          input.sourceType === CONTABILIDAD_TREASURY_SOURCE_TYPE.CASH
            ? input.cashBoxId
            : null,
        bankAccountId:
          input.sourceType === CONTABILIDAD_TREASURY_SOURCE_TYPE.BANK
            ? input.bankAccountId
            : null,
        offsetAccountId: input.offsetAccountId,
        currencyCode: fx.currencyCode,
        foreignAmount: fx.foreignAmount,
        exchangeRate: fx.exchangeRate,
        amount,
        movementDate: parseDateOnly(input.movementDate),
        description: input.description.trim(),
        originType:
          input.originType ?? CONTABILIDAD_TREASURY_ORIGIN_TYPE.MANUAL,
        journalEntryId: journal.id,
        createdBy: createdBy ?? null,
      },
      include: movementInclude,
    });

    return ContabilidadTreasuryPrismaMapper.toMovement(row);
  }

  @Atomic()
  async createTransferWithJournal(
    applicationId: string,
    input: CreateTreasuryTransferInput,
    createdBy?: string | null,
  ): Promise<ContabilidadTreasuryMovementDto[]> {
    const fromAmount = roundPenAmount(parsePenAmount(input.amount));
    if (Number.isNaN(fromAmount) || fromAmount <= 0)
      throw new Error('Importe no válido.');

    const from = await this.resolveTransferAccount(applicationId, {
      type: input.fromType,
      cashBoxId: input.fromCashBoxId,
      bankAccountId: input.fromBankAccountId,
    });
    const to = await this.resolveTransferAccount(applicationId, {
      type: input.toType,
      cashBoxId: input.toCashBoxId,
      bankAccountId: input.toBankAccountId,
    });
    if (from.key === to.key)
      throw new Error('El origen y el destino deben ser distintos.');

    const sameCurrency = from.currency === to.currency;
    const toAmountRaw =
      input.toAmount != null && input.toAmount !== ''
        ? roundPenAmount(parsePenAmount(input.toAmount))
        : sameCurrency
          ? fromAmount
          : NaN;
    if (Number.isNaN(toAmountRaw) || toAmountRaw <= 0)
      throw new Error(
        'Indique el importe que llega al destino (las monedas son distintas).',
      );

    const rateFor = (currency: string, override?: number | string | null) =>
      currency === FUNCTIONAL_CURRENCY
        ? Promise.resolve(null)
        : resolveDayExchangeRate(
            this.prisma,
            applicationId,
            currency,
            input.movementDate,
            CONTABILIDAD_RATE_NATURE.ASSET,
            override,
          );
    const fromRate = await rateFor(from.currency, input.fromExchangeRate);
    const toRate = sameCurrency
      ? fromRate
      : await rateFor(to.currency, input.toExchangeRate);
    const fx = computeTransferFx({
      fromCurrency: from.currency,
      fromAmount,
      fromRate,
      toCurrency: to.currency,
      toAmount: toAmountRaw,
      toRate,
    });

    const foreignInfo = (
      currency: string,
      amount: number,
      rate: number | null,
    ) =>
      currency === FUNCTIONAL_CURRENCY
        ? {}
        : {
            foreignCurrency: currency,
            foreignAmount: amount,
            exchangeRate: rate,
          };
    const lines: ContabilidadJournalLineInput[] = [
      {
        accountId: to.accountId,
        debit: fx.toPen,
        ...foreignInfo(to.currency, toAmountRaw, toRate),
      },
      {
        accountId: from.accountId,
        credit: fx.fromPen,
        ...foreignInfo(from.currency, fromAmount, fromRate),
      },
    ];
    if (fx.fxDifference !== 0) {
      const fxAccountId = await this.resolveMovementAccountId(
        applicationId,
        fx.fxDifference > 0
          ? CONTABILIDAD_ACCOUNTS.FX_GAIN
          : CONTABILIDAD_ACCOUNTS.FX_LOSS,
      );
      lines.push(
        fx.fxDifference > 0
          ? { accountId: fxAccountId, credit: fx.fxDifference }
          : { accountId: fxAccountId, debit: -fx.fxDifference },
      );
    }

    const transferGroupId = randomUUID();
    const journal = await this.journal.createAndPost(
      applicationId,
      {
        periodId: input.periodId,
        entryDate: input.movementDate,
        description: input.description.trim(),
        lines,
        sourceType: CONTABILIDAD_JOURNAL_SOURCE_TYPE.TREASURY_MOVEMENT,
        sourceId: transferGroupId,
      },
      createdBy,
    );

    const movementDate = parseDateOnly(input.movementDate);
    const base = {
      applicationId,
      periodId: input.periodId,
      transferGroupId,
      movementDate,
      description: input.description.trim(),
      originType: CONTABILIDAD_TREASURY_ORIGIN_TYPE.TRANSFER,
      journalEntryId: journal.id,
      createdBy: createdBy ?? null,
    };

    const outRow = await this.prisma.contabilidadTreasuryMovement.create({
      data: {
        ...base,
        movementType: CONTABILIDAD_TREASURY_MOVEMENT_TYPE.TRANSFER_OUT,
        sourceType: input.fromType,
        cashBoxId: from.cashBoxId,
        bankAccountId: from.bankAccountId,
        currencyCode: from.currency,
        foreignAmount:
          from.currency === FUNCTIONAL_CURRENCY ? null : fromAmount,
        exchangeRate: fromRate,
        amount: fx.fromPen,
      },
      include: movementInclude,
    });

    const inRow = await this.prisma.contabilidadTreasuryMovement.create({
      data: {
        ...base,
        movementType: CONTABILIDAD_TREASURY_MOVEMENT_TYPE.TRANSFER_IN,
        sourceType: input.toType,
        cashBoxId: to.cashBoxId,
        bankAccountId: to.bankAccountId,
        currencyCode: to.currency,
        foreignAmount: to.currency === FUNCTIONAL_CURRENCY ? null : toAmountRaw,
        exchangeRate: toRate,
        amount: fx.toPen,
        fxDifference: fx.fxDifference,
      },
      include: movementInclude,
    });

    return [
      ContabilidadTreasuryPrismaMapper.toMovement(outRow),
      ContabilidadTreasuryPrismaMapper.toMovement(inRow),
    ];
  }

  @Atomic()
  async cancelMovement(
    applicationId: string,
    id: string,
    input: CancelTreasuryDocumentInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadTreasuryMovementDto> {
    const movement = await this.lockMovement(applicationId, id);
    if (movement.originType === CONTABILIDAD_TREASURY_ORIGIN_TYPE.TRANSFER)
      throw new Error('Anule la transferencia completa desde su opción.');
    if (movement.originType !== CONTABILIDAD_TREASURY_ORIGIN_TYPE.MANUAL)
      throw new Error(
        'Este movimiento proviene de un cobro, pago o tributo: anúlelo desde su documento.',
      );
    return this.cancelLinkedMovement(applicationId, id, input, cancelledBy);
  }

  @Atomic()
  async cancelLinkedMovement(
    applicationId: string,
    id: string,
    input: CancelTreasuryDocumentInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadTreasuryMovementDto> {
    const movement = await this.lockMovement(applicationId, id);
    if (movement.status === CONTABILIDAD_DOCUMENT_STATUS.CANCELLED)
      throw new Error('El movimiento ya está anulado.');
    if (movement.reconciledAt)
      throw new Error(
        'El movimiento está conciliado con el extracto bancario. Desmárquelo en la conciliación antes de anularlo.',
      );
    if (movement.journalEntryId)
      await this.journal.reverse(
        applicationId,
        movement.journalEntryId,
        cancelledBy ?? null,
        {
          origin: 'DOCUMENT',
          reason: input.reason ?? null,
          reversalDate: input.reversalDate ?? null,
        },
      );
    const row = await this.prisma.contabilidadTreasuryMovement.update({
      where: { id },
      data: {
        status: CONTABILIDAD_DOCUMENT_STATUS.CANCELLED,
        cancelledAt: new Date(),
        cancelledBy: cancelledBy ?? null,
        cancelReason: input.reason?.trim() || null,
        updatedBy: cancelledBy ?? null,
      },
      include: movementInclude,
    });
    return ContabilidadTreasuryPrismaMapper.toMovement(row);
  }

  @Atomic()
  async cancelTransfer(
    applicationId: string,
    transferGroupId: string,
    input: CancelTreasuryDocumentInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadTreasuryMovementDto[]> {
    await // eslint-disable-next-line no-restricted-properties -- Bloqueo transaccional de lectura; no modifica filas.
    this.prisma
      .$queryRaw`SELECT id FROM contabilidad_treasury_movements WHERE transfer_group_id = ${transferGroupId} FOR UPDATE`;
    const rows = await this.prisma.contabilidadTreasuryMovement.findMany({
      where: { applicationId, transferGroupId },
    });
    if (rows.length === 0) throw new Error('Transferencia no encontrada.');
    if (rows.every((r) => r.status === CONTABILIDAD_DOCUMENT_STATUS.CANCELLED))
      throw new Error('La transferencia ya está anulada.');
    if (rows.some((r) => r.reconciledAt))
      throw new Error(
        'La transferencia está conciliada con el extracto bancario. Desmárquela en la conciliación antes de anularla.',
      );
    const journalIds = [
      ...new Set(rows.map((r) => r.journalEntryId).filter(Boolean)),
    ] as string[];
    for (const journalId of journalIds)
      await this.journal.reverse(
        applicationId,
        journalId,
        cancelledBy ?? null,
        {
          origin: 'DOCUMENT',
          reason: input.reason ?? null,
          reversalDate: input.reversalDate ?? null,
        },
      );
    await this.prisma.contabilidadTreasuryMovement.updateMany({
      where: { applicationId, transferGroupId },
      data: {
        status: CONTABILIDAD_DOCUMENT_STATUS.CANCELLED,
        cancelledAt: new Date(),
        cancelledBy: cancelledBy ?? null,
        cancelReason: input.reason?.trim() || null,
        updatedBy: cancelledBy ?? null,
      },
    });
    const updated = await this.prisma.contabilidadTreasuryMovement.findMany({
      where: { applicationId, transferGroupId },
      include: movementInclude,
      orderBy: { movementType: 'desc' },
    });
    return updated.map((row) =>
      ContabilidadTreasuryPrismaMapper.toMovement(row),
    );
  }

  async getReconciliation(
    applicationId: string,
    bankAccountId: string,
    periodId: string,
  ): Promise<ContabilidadBankReconciliationDto | null> {
    const row = await this.prisma.contabilidadBankReconciliation.findUnique({
      where: {
        applicationId_bankAccountId_periodId: {
          applicationId,
          bankAccountId,
          periodId,
        },
      },
      include: reconciliationInclude,
    });
    if (!row) return null;
    return this.mapReconciliation(applicationId, row);
  }

  async upsertReconciliation(
    applicationId: string,
    input: UpsertReconciliationInput,
  ): Promise<ContabilidadBankReconciliationDto> {
    const statementBalance = parsePenAmount(input.statementBalance);
    if (Number.isNaN(statementBalance))
      throw new Error('Saldo del extracto no válido.');

    const existing =
      await this.prisma.contabilidadBankReconciliation.findUnique({
        where: {
          applicationId_bankAccountId_periodId: {
            applicationId,
            bankAccountId: input.bankAccountId,
            periodId: input.periodId,
          },
        },
      });
    if (existing?.status === CONTABILIDAD_RECONCILIATION_STATUS.CLOSED)
      throw new Error('La conciliación está cerrada.');

    const row = await this.prisma.contabilidadBankReconciliation.upsert({
      where: {
        applicationId_bankAccountId_periodId: {
          applicationId,
          bankAccountId: input.bankAccountId,
          periodId: input.periodId,
        },
      },
      create: {
        applicationId,
        bankAccountId: input.bankAccountId,
        periodId: input.periodId,
        statementBalance,
        notes: input.notes?.trim() || null,
      },
      update: {
        statementBalance,
        notes:
          input.notes === undefined ? undefined : input.notes?.trim() || null,
      },
      include: reconciliationInclude,
    });

    return this.mapReconciliation(applicationId, row);
  }

  @Atomic()
  async toggleMovementReconciled(
    applicationId: string,
    reconciliationId: string,
    movementId: string,
    reconciled: boolean,
  ): Promise<ContabilidadBankReconciliationDto> {
    const reconciliation =
      await this.prisma.contabilidadBankReconciliation.findFirst({
        where: { applicationId, id: reconciliationId },
        include: { period: { select: { year: true, month: true } } },
      });
    if (!reconciliation) throw new Error('Conciliación no encontrada.');
    if (reconciliation.status === CONTABILIDAD_RECONCILIATION_STATUS.CLOSED) {
      throw new Error('La conciliación está cerrada.');
    }
    const periodEnd = parseDateOnly(
      periodReferenceDate(
        reconciliation.period.year,
        reconciliation.period.month,
      ),
    );

    const movement = await this.prisma.contabilidadTreasuryMovement.findFirst({
      where: {
        applicationId,
        id: movementId,
        bankAccountId: reconciliation.bankAccountId,
        movementDate: { lte: periodEnd },
      },
    });
    if (!movement) throw new Error('Movimiento no encontrado.');
    if (movement.status === CONTABILIDAD_DOCUMENT_STATUS.CANCELLED)
      throw new Error('El movimiento está anulado.');
    if (
      movement.reconciliationId &&
      movement.reconciliationId !== reconciliationId
    )
      throw new Error('El movimiento ya fue conciliado en otro periodo.');

    await this.prisma.contabilidadTreasuryMovement.update({
      where: { id: movementId },
      data: {
        reconciliationId: reconciled ? reconciliationId : null,
        reconciledAt: reconciled ? new Date() : null,
      },
    });

    const row = await this.prisma.contabilidadBankReconciliation.findFirst({
      where: { id: reconciliationId },
      include: reconciliationInclude,
    });
    if (!row) throw new Error('Conciliación no encontrada.');
    return this.mapReconciliation(applicationId, row);
  }

  @Atomic()
  async closeReconciliation(
    applicationId: string,
    id: string,
    input: CloseReconciliationInput,
    closedBy?: string | null,
  ): Promise<ContabilidadBankReconciliationDto> {
    await // eslint-disable-next-line no-restricted-properties -- Bloqueo transaccional de lectura; no modifica filas.
    this.prisma
      .$queryRaw`SELECT id FROM contabilidad_bank_reconciliations WHERE id = ${id} FOR UPDATE`;
    const existing = await this.prisma.contabilidadBankReconciliation.findFirst(
      { where: { applicationId, id }, include: reconciliationInclude },
    );
    if (!existing) throw new Error('Conciliación no encontrada.');
    if (existing.status === CONTABILIDAD_RECONCILIATION_STATUS.CLOSED)
      throw new Error('La conciliación ya está cerrada.');
    const current = await this.mapReconciliation(applicationId, existing);
    const difference = Number(current.difference);
    const violation = reconciliationCloseViolation(
      difference,
      input.justification,
    );
    if (violation) throw new Error(violation);

    const row = await this.prisma.contabilidadBankReconciliation.update({
      where: { id },
      data: {
        status: CONTABILIDAD_RECONCILIATION_STATUS.CLOSED,
        closedAt: new Date(),
        closedBy: closedBy ?? null,
        closedBookBalance: Number(current.bookBalance),
        closedDifference: difference,
        justification: input.justification?.trim() || null,
        updatedBy: closedBy ?? null,
      },
      include: reconciliationInclude,
    });
    return this.mapReconciliation(applicationId, row);
  }

  private async mapReconciliation(
    applicationId: string,
    row: {
      id: string;
      bankAccountId: string;
      periodId: string;
      statementBalance: Prisma.Decimal;
      notes: string | null;
      status: string;
      justification: string | null;
      closedDifference: Prisma.Decimal | null;
      closedBookBalance: Prisma.Decimal | null;
      closedBy: string | null;
      closedAt: Date | null;
      createdAt: Date;
      updatedAt: Date;
      bankAccount: {
        code: string;
        bankName: string;
        currency: string;
        accountId: string;
      };
      period: { year: number; month: number };
    },
  ): Promise<ContabilidadBankReconciliationDto> {
    const periodEndDate = periodReferenceDate(
      row.period.year,
      row.period.month,
    );
    const periodEnd = parseDateOnly(periodEndDate);
    const isForeign =
      normalizeCurrencyCode(row.bankAccount.currency) !== FUNCTIONAL_CURRENCY;

    const book = await this.computeBookBalanceAt(applicationId, {
      bankAccountId: row.bankAccountId,
      accountId: row.bankAccount.accountId,
      isForeign,
      periodEnd,
    });

    const movements = await this.prisma.contabilidadTreasuryMovement.findMany({
      where: {
        applicationId,
        bankAccountId: row.bankAccountId,
        status: CONTABILIDAD_DOCUMENT_STATUS.ACTIVE,
        movementDate: { lte: periodEnd },
      },
      select: {
        movementType: true,
        amount: true,
        foreignAmount: true,
        reconciledAt: true,
        periodId: true,
      },
    });
    let pendingIn = 0;
    let pendingOut = 0;
    let reconciledCount = 0;
    let pendingCount = 0;
    for (const m of movements) {
      const value = movementValue(m, isForeign);
      if (m.reconciledAt) {
        if (m.periodId === row.periodId) reconciledCount++;
        continue;
      }
      pendingCount++;
      if (isInflow(m.movementType)) pendingIn += value;
      else pendingOut += value;
    }
    const closed = row.status === CONTABILIDAD_RECONCILIATION_STATUS.CLOSED;
    const bookBalance =
      closed && row.closedBookBalance != null
        ? Number(row.closedBookBalance)
        : book.balance;
    const computed = computeReconciliation({
      bookBalance,
      statementBalance: Number(row.statementBalance),
      pendingIn: roundPenAmount(pendingIn),
      pendingOut: roundPenAmount(pendingOut),
    });
    return ContabilidadTreasuryPrismaMapper.toReconciliation(row, {
      periodEndDate,
      bookBalance,
      bookBalanceSource: book.source,
      pendingIn: roundPenAmount(pendingIn),
      pendingOut: roundPenAmount(pendingOut),
      adjustedBookBalance: computed.adjustedBookBalance,
      difference:
        closed && row.closedDifference != null
          ? Number(row.closedDifference)
          : computed.difference,
      reconciledCount,
      pendingCount,
    });
  }

  /**
   * Saldo en libros de la cuenta bancaria al cierre del periodo. Si la cuenta
   * contable es exclusiva de este banco (y en soles) se toma del libro mayor
   * (asientos registrados y revertidos, que se compensan con su reversión); si
   * no, del auxiliar de movimientos vigentes (en la moneda de la cuenta).
   */
  private async computeBookBalanceAt(
    applicationId: string,
    input: {
      bankAccountId: string;
      accountId: string;
      isForeign: boolean;
      periodEnd: Date;
    },
  ): Promise<{ balance: number; source: 'LEDGER' | 'SUBLEDGER' }> {
    if (!input.isForeign) {
      const [sharedBanks, sharedBoxes] = await Promise.all([
        this.prisma.contabilidadBankAccount.count({
          where: {
            applicationId,
            accountId: input.accountId,
            id: { not: input.bankAccountId },
          },
        }),
        this.prisma.contabilidadCashBox.count({
          where: { applicationId, accountId: input.accountId },
        }),
      ]);
      if (sharedBanks === 0 && sharedBoxes === 0) {
        const sums = await this.prisma.contabilidadJournalEntryLine.aggregate({
          where: {
            accountId: input.accountId,
            journalEntry: {
              applicationId,
              status: {
                in: [
                  CONTABILIDAD_JOURNAL_STATUS.POSTED,
                  CONTABILIDAD_JOURNAL_STATUS.REVERSED,
                ],
              },
              entryDate: { lte: input.periodEnd },
            },
          },
          _sum: { debit: true, credit: true },
        });
        return {
          balance: roundPenAmount(
            Number(sums._sum.debit ?? 0) - Number(sums._sum.credit ?? 0),
          ),
          source: 'LEDGER',
        };
      }
    }
    const movements = await this.prisma.contabilidadTreasuryMovement.findMany({
      where: {
        applicationId,
        bankAccountId: input.bankAccountId,
        status: CONTABILIDAD_DOCUMENT_STATUS.ACTIVE,
        movementDate: { lte: input.periodEnd },
      },
      select: { movementType: true, amount: true, foreignAmount: true },
    });
    return {
      balance: sumMovements(movements, input.isForeign),
      source: 'SUBLEDGER',
    };
  }

  private async computeCashBalance(
    applicationId: string,
    cashBoxId: string,
  ): Promise<number> {
    const movements = await this.prisma.contabilidadTreasuryMovement.findMany({
      where: {
        applicationId,
        cashBoxId,
        status: CONTABILIDAD_DOCUMENT_STATUS.ACTIVE,
      },
      select: { movementType: true, amount: true, foreignAmount: true },
    });
    return sumMovements(movements, false);
  }

  /** Saldo de la cuenta bancaria en su moneda y en soles (movimientos vigentes). */
  private async computeBankBalance(
    applicationId: string,
    bankAccountId: string,
    currency: string,
  ): Promise<{ balance: number; balancePen: number }> {
    const movements = await this.prisma.contabilidadTreasuryMovement.findMany({
      where: {
        applicationId,
        bankAccountId,
        status: CONTABILIDAD_DOCUMENT_STATUS.ACTIVE,
      },
      select: { movementType: true, amount: true, foreignAmount: true },
    });
    const isForeign = normalizeCurrencyCode(currency) !== FUNCTIONAL_CURRENCY;
    return {
      balance: sumMovements(movements, isForeign),
      balancePen: sumMovements(movements, false),
    };
  }

  private async lockMovement(applicationId: string, id: string) {
    await // eslint-disable-next-line no-restricted-properties -- Bloqueo transaccional de lectura; no modifica filas.
    this.prisma
      .$queryRaw`SELECT id FROM contabilidad_treasury_movements WHERE id = ${id} FOR UPDATE`;
    const movement = await this.prisma.contabilidadTreasuryMovement.findFirst({
      where: { applicationId, id },
    });
    if (!movement) throw new Error('Movimiento no encontrado.');
    return movement;
  }

  private async resolveMovementAccountId(
    applicationId: string,
    code: string,
  ): Promise<string> {
    const account = await this.prisma.contabilidadAccount.findUnique({
      where: { applicationId_code: { applicationId, code } },
    });
    if (!account?.isActive || !account.isMovement)
      throw new Error(`Cuenta PCGE ${code} no disponible.`);
    return account.id;
  }

  private async resolveLedgerAccountId(
    applicationId: string,
    input: CreateTreasuryMovementInput,
  ): Promise<string> {
    if (input.sourceType === CONTABILIDAD_TREASURY_SOURCE_TYPE.CASH) {
      if (!input.cashBoxId) throw new Error('Selecciona una caja.');
      const box = await this.prisma.contabilidadCashBox.findFirst({
        where: { applicationId, id: input.cashBoxId, isActive: true },
      });
      if (!box) throw new Error('Caja no encontrada.');
      return box.accountId;
    }
    if (!input.bankAccountId)
      throw new Error('Selecciona una cuenta bancaria.');
    const bank = await this.prisma.contabilidadBankAccount.findFirst({
      where: { applicationId, id: input.bankAccountId, isActive: true },
    });
    if (!bank) throw new Error('Cuenta bancaria no encontrada.');
    return bank.accountId;
  }

  private async resolveTransferAccount(
    applicationId: string,
    input: {
      type: 'CASH' | 'BANK';
      cashBoxId?: string | null;
      bankAccountId?: string | null;
    },
  ): Promise<{
    key: string;
    accountId: string;
    currency: string;
    cashBoxId: string | null;
    bankAccountId: string | null;
  }> {
    if (input.type === CONTABILIDAD_TREASURY_SOURCE_TYPE.CASH) {
      if (!input.cashBoxId) throw new Error('Selecciona una caja.');
      const box = await this.prisma.contabilidadCashBox.findFirst({
        where: { applicationId, id: input.cashBoxId, isActive: true },
      });
      if (!box) throw new Error('Caja no encontrada.');
      return {
        key: `CASH:${box.id}`,
        accountId: box.accountId,
        currency: FUNCTIONAL_CURRENCY,
        cashBoxId: box.id,
        bankAccountId: null,
      };
    }
    if (!input.bankAccountId)
      throw new Error('Selecciona una cuenta bancaria.');
    const bank = await this.prisma.contabilidadBankAccount.findFirst({
      where: { applicationId, id: input.bankAccountId, isActive: true },
    });
    if (!bank) throw new Error('Cuenta bancaria no encontrada.');
    return {
      key: `BANK:${bank.id}`,
      accountId: bank.accountId,
      currency: normalizeCurrencyCode(bank.currency),
      cashBoxId: null,
      bankAccountId: bank.id,
    };
  }
}

function isInflow(movementType: string): boolean {
  return (
    movementType === CONTABILIDAD_TREASURY_MOVEMENT_TYPE.IN ||
    movementType === CONTABILIDAD_TREASURY_MOVEMENT_TYPE.TRANSFER_IN
  );
}

/** Importe del movimiento en la moneda de la cuenta (o en soles). */
function movementValue(
  m: { amount: Prisma.Decimal; foreignAmount: Prisma.Decimal | null },
  inForeign: boolean,
): number {
  return inForeign && m.foreignAmount != null
    ? Number(m.foreignAmount)
    : Number(m.amount);
}

function sumMovements(
  movements: {
    movementType: string;
    amount: Prisma.Decimal;
    foreignAmount: Prisma.Decimal | null;
  }[],
  inForeign: boolean,
): number {
  let balance = 0;
  for (const m of movements) {
    const value = movementValue(m, inForeign);
    balance += isInflow(m.movementType) ? value : -value;
  }
  return roundPenAmount(balance);
}
