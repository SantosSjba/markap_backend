import type { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import type { ContabilidadAccountRepository } from '../../../domain/repositories/contabilidad-account.repository';
import type { ContabilidadJournalRepository } from '../../../domain/repositories/contabilidad-journal.repository';
import type {
  ContabilidadTreasuryRepository,
  CreateTreasuryMovementInput,
} from '../../../domain/repositories/contabilidad-treasury.repository';
import { ContabilidadSalesPrismaRepository } from './contabilidad-sales-prisma.repository';

const RATE_2026 = { igvPercent: 15.5, ipmPercent: 2.5 };

function invoiceRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'inv-1',
    applicationId: 'app',
    customerId: 'cus-1',
    documentType: 'FACTURA',
    series: 'F001',
    number: '00000001',
    status: 'PENDING',
    taxAffectation: 'TAXABLE',
    currencyCode: 'PEN',
    exchangeRate: null,
    incomeAccountId: 'acc-701',
    totalAmount: 1180,
    collectedAmount: 0,
    creditedAmount: 0,
    debitedAmount: 0,
    retentionAmount: 0,
    perceptionAmount: 0,
    detraccionAmount: 0,
    customer: { ruc: '20601234565', businessName: 'Cliente SAC' },
    ...overrides,
  };
}

function buildRepo(prismaParts: Record<string, unknown>) {
  const queryRaw = jest.fn().mockResolvedValue([]);
  const prisma = {
    atomic: (fn: () => Promise<unknown>) => fn(),
    ['$queryRaw']: queryRaw,
    ...prismaParts,
  };
  const accounts = {
    findByCode: jest.fn((_app: string, code: string) =>
      Promise.resolve({ id: `acc-${code}`, isActive: true, isMovement: true }),
    ),
  };
  const journal = {
    createAndPost: jest.fn().mockResolvedValue({ id: 'je-1' }),
    reverse: jest.fn().mockResolvedValue({ id: 'je-rev' }),
  };
  const treasury = {
    createMovementWithJournal: jest
      .fn()
      .mockImplementation((_app: string, input: CreateTreasuryMovementInput) =>
        Promise.resolve({ id: 'mov-1', input }),
      ),
    cancelLinkedMovement: jest.fn().mockResolvedValue({ id: 'mov-1' }),
  };
  const repo = new ContabilidadSalesPrismaRepository(
    prisma as unknown as PrismaService,
    journal as unknown as ContabilidadJournalRepository,
    accounts as unknown as ContabilidadAccountRepository,
    treasury as unknown as ContabilidadTreasuryRepository,
  );
  return { repo, queryRaw, journal, treasury };
}

function collectionRowFrom(data: Record<string, unknown>) {
  return {
    ...data,
    collectionDate: new Date('2026-12-10T00:00:00.000Z'),
    createdAt: new Date('2026-12-10T12:00:00.000Z'),
    invoice: {
      series: 'F001',
      number: '00000001',
      customer: { ruc: '20601234565', businessName: 'Cliente SAC' },
    },
    cashBox: null,
    bankAccount: { code: 'BCP-USD' },
    treasuryMovement: { journalEntryId: 'je-mov' },
  };
}

describe('Cobro en moneda extranjera', () => {
  it('USD 1,000 registrada a 3.70 y cobrada a 3.75: banco S/ 3,750, 1212 S/ 3,700 y 776 S/ 50', async () => {
    const invoiceUpdate = jest.fn();
    const usdInvoice = invoiceRow({
      currencyCode: 'USD',
      exchangeRate: 3.7,
      totalAmount: 3700,
    });
    const { repo, treasury } = buildRepo({
      contabilidadSalesInvoice: {
        findFirst: jest.fn().mockResolvedValue(usdInvoice),
        findUniqueOrThrow: jest.fn().mockResolvedValue(usdInvoice),
        update: invoiceUpdate,
      },
      contabilidadBankAccount: {
        findFirst: jest.fn().mockResolvedValue({ currency: 'USD' }),
      },
      contabilidadExchangeRate: {
        findFirst: jest.fn().mockResolvedValue({
          rateDate: new Date('2026-12-10T00:00:00.000Z'),
          buyRate: 3.75,
          sellRate: 3.76,
        }),
      },
      contabilidadSalesCollection: {
        create: jest.fn(({ data }: { data: Record<string, unknown> }) =>
          Promise.resolve(collectionRowFrom(data)),
        ),
      },
    });

    const result = await repo.createCollectionWithTreasury(
      'app',
      {
        invoiceId: 'inv-1',
        periodId: 'dec',
        amount: 1000,
        collectionDate: '2026-12-10',
        description: 'Cobro F001-1',
        sourceType: 'BANK',
        bankAccountId: 'bank-usd',
      },
      'acc-1212',
      'user-1',
    );

    const movementInput = (
      treasury.createMovementWithJournal.mock.calls[0] as [
        string,
        CreateTreasuryMovementInput,
      ]
    )[1];
    // El importe va en la moneda de la cuenta (USD), con el TC compra del día.
    expect(movementInput.amount).toBe(1000);
    expect(movementInput.exchangeRate).toBe(3.75);
    expect(movementInput.originType).toBe('SALES_COLLECTION');
    expect(movementInput.journalSourceType).toBe('SALES_COLLECTION');
    expect(movementInput.offsetLines).toEqual([
      expect.objectContaining({
        accountId: 'acc-1212',
        credit: 3700,
        foreignCurrency: 'USD',
        foreignAmount: 1000,
        exchangeRate: 3.7,
      }),
      expect.objectContaining({ accountId: 'acc-776', credit: 50 }),
    ]);
    expect(invoiceUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          collectedAmount: 3700,
          status: 'PAID',
        }) as unknown,
      }),
    );
    expect(result.amount).toBe('3700.00');
    expect(result.cashAmount).toBe('3750.00');
    expect(result.fxDifference).toBe('50.00');
    expect(result.currencyCode).toBe('USD');
    expect(result.foreignAmount).toBe('1000.00');
  });
});

describe('Anulación de cobro', () => {
  it('revierte el movimiento y restituye el saldo del comprobante', async () => {
    const invoiceUpdate = jest.fn();
    const collectionUpdate = jest.fn(
      ({ data }: { data: Record<string, unknown> }) =>
        Promise.resolve(
          collectionRowFrom({
            id: 'col-1',
            invoiceId: 'inv-1',
            periodId: 'dec',
            amount: 1180,
            description: 'Cobro',
            sourceType: 'BANK',
            cashBoxId: null,
            bankAccountId: 'bank',
            treasuryMovementId: 'mov-1',
            ...data,
          }),
        ),
    );
    const { repo, treasury } = buildRepo({
      contabilidadSalesCollection: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'col-1',
          status: 'ACTIVE',
          invoiceId: 'inv-1',
          amount: 1180,
          treasuryMovementId: 'mov-1',
        }),
        update: collectionUpdate,
      },
      contabilidadSalesInvoice: {
        findUniqueOrThrow: jest
          .fn()
          .mockResolvedValue(
            invoiceRow({ collectedAmount: 1180, status: 'PAID' }),
          ),
        update: invoiceUpdate,
      },
    });

    const result = await repo.cancelCollection(
      'app',
      'col-1',
      { reason: 'Cheque rechazado' },
      'user-1',
    );

    expect(treasury.cancelLinkedMovement).toHaveBeenCalledWith(
      'app',
      'mov-1',
      { reason: 'Cheque rechazado', reversalDate: undefined },
      'user-1',
    );
    expect(invoiceUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          collectedAmount: 0,
          status: 'PENDING',
        }) as unknown,
      }),
    );
    expect(result.status).toBe('CANCELLED');
    expect(result.cancelledBy).toBe('user-1');
    expect(result.cancelReason).toBe('Cheque rechazado');
  });

  it('no anula dos veces', async () => {
    const { repo } = buildRepo({
      contabilidadSalesCollection: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'col-1', status: 'CANCELLED' }),
      },
    });
    await expect(
      repo.cancelCollection('app', 'col-1', { reason: 'x' }, 'u'),
    ).rejects.toThrow('El cobro ya está anulado');
  });
});

describe('Nota de crédito aplicada al comprobante', () => {
  it('rechaza una NC mayor al saldo pendiente (bloqueando el comprobante)', async () => {
    const { repo, queryRaw, journal } = buildRepo({
      contabilidadSalesInvoice: {
        findFirst: jest
          .fn()
          .mockResolvedValue(
            invoiceRow({ totalAmount: 1180, collectedAmount: 1080 }),
          ),
      },
    });
    await expect(
      repo.createCreditNoteWithJournal(
        'app',
        {
          invoiceId: 'inv-1',
          periodId: 'dec',
          issueDate: '2026-12-12',
          taxableBase: 100,
        },
        RATE_2026,
        'user-1',
      ),
    ).rejects.toThrow(
      'La nota de crédito (S/ 118.00) supera el saldo pendiente del comprobante (S/ 100.00).',
    );
    expect(queryRaw).toHaveBeenCalled();
    expect(journal.createAndPost).not.toHaveBeenCalled();
  });

  it('NC dentro del saldo: hereda afectación, separa IGV/IPM y rebaja el saldo', async () => {
    const invoiceUpdate = jest.fn();
    const created = jest.fn();
    const invoice = invoiceRow();
    const { repo, journal, queryRaw } = buildRepo({
      contabilidadSalesInvoice: {
        findFirst: jest.fn().mockResolvedValue(invoice),
        findUniqueOrThrow: jest.fn().mockResolvedValue(invoice),
        update: invoiceUpdate,
      },
      contabilidadDocumentSeries: {
        count: jest.fn().mockResolvedValue(1),
        update: jest.fn(),
      },
      contabilidadSalesCreditNote: {
        count: jest.fn().mockResolvedValue(0),
        create: created,
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'nc-1',
          customerId: 'cus-1',
          invoiceId: 'inv-1',
          periodId: 'dec',
          series: 'FC01',
          number: '00000004',
          issueDate: new Date('2026-12-12T00:00:00.000Z'),
          taxableBase: 500,
          igvAmount: 90,
          ipmAmount: 12.5,
          totalAmount: 590,
          reason: null,
          status: 'ACTIVE',
          journalEntryId: 'je-1',
          createdAt: new Date(),
          customer: { ruc: '20601234565', businessName: 'Cliente SAC' },
          invoice: {
            series: 'F001',
            number: '00000001',
            documentType: 'FACTURA',
          },
        }),
      },
    });
    // Fila de la serie bloqueada con SELECT … FOR UPDATE.
    queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([
      {
        id: 'ser-1',
        sunat_series: 'FC01',
        last_number: 3,
        pad_length: 8,
        is_active: true,
      },
    ]);

    const note = await repo.createCreditNoteWithJournal(
      'app',
      {
        invoiceId: 'inv-1',
        periodId: 'dec',
        issueDate: '2026-12-12',
        taxableBase: 500,
      },
      RATE_2026,
      'user-1',
    );

    const entry = (
      journal.createAndPost.mock.calls[0] as [
        string,
        { lines: { accountId: string; debit?: number; credit?: number }[] },
      ]
    )[1];
    expect(entry.lines).toEqual([
      expect.objectContaining({ accountId: 'acc-701', debit: 500 }),
      expect.objectContaining({ accountId: 'acc-40111', debit: 77.5 }),
      expect.objectContaining({ accountId: 'acc-40112', debit: 12.5 }),
      expect.objectContaining({ accountId: 'acc-1212', credit: 590 }),
    ]);
    expect(created).toHaveBeenCalledWith({
      data: expect.objectContaining({
        series: 'FC01',
        number: '00000004',
        invoiceId: 'inv-1',
        taxAffectation: 'TAXABLE',
        totalAmount: 590,
      }) as unknown,
    });
    expect(invoiceUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          creditedAmount: 590,
          status: 'PARTIAL',
        }) as unknown,
      }),
    );
    expect(note.sunatDocumentCode).toBe('07');
  });
});
