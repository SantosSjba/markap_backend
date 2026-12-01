import type { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import type { ContabilidadAccountRepository } from '../../../domain/repositories/contabilidad-account.repository';
import type { ContabilidadJournalRepository } from '../../../domain/repositories/contabilidad-journal.repository';
import type { ContabilidadTreasuryRepository } from '../../../domain/repositories/contabilidad-treasury.repository';
import { ContabilidadPurchasesPrismaRepository } from './contabilidad-purchases-prisma.repository';

const RATE_2026 = { igvPercent: 15.5, ipmPercent: 2.5 };

function build() {
  const invoiceCreate = jest.fn();
  const retentionCreate = jest.fn();
  const prisma = {
    atomic: (fn: () => Promise<unknown>) => fn(),
    contabilidadSupplier: {
      findFirst: jest.fn().mockResolvedValue({
        id: 'sup-1',
        ruc: '10467793549',
        businessName: 'Arq. Pérez',
      }),
    },
    contabilidadPurchaseInvoice: {
      create: invoiceCreate,
      findUniqueOrThrow: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve({
          ...(
            invoiceCreate.mock.calls[0] as [{ data: Record<string, unknown> }]
          )[0].data,
          id: where.id,
          createdAt: new Date(),
          cancelledAt: null,
          supplier: { ruc: '10467793549', businessName: 'Arq. Pérez' },
          expenseAccount: { code: '6329', name: 'Honorarios' },
        }),
      ),
    },
    contabilidadRetention: { create: retentionCreate },
  };
  const accounts = {
    findByCode: jest.fn((_app: string, code: string) =>
      Promise.resolve({ id: `acc-${code}`, isActive: true, isMovement: true }),
    ),
  };
  const journal = {
    createAndPost: jest.fn().mockResolvedValue({ id: 'je-1' }),
  };
  const repo = new ContabilidadPurchasesPrismaRepository(
    prisma as unknown as PrismaService,
    journal as unknown as ContabilidadJournalRepository,
    accounts as unknown as ContabilidadAccountRepository,
    {} as ContabilidadTreasuryRepository,
  );
  return { repo, journal, invoiceCreate, retentionCreate };
}

type Entry = {
  entryDate: string;
  lines: { accountId: string; debit?: number; credit?: number }[];
};

describe('Compras: recibos por honorarios y boletas', () => {
  it('RH S/ 2,000: abono a 424 y retención de 4ta 8% (Dr 424 / Cr 40172)', async () => {
    const { repo, journal, invoiceCreate, retentionCreate } = build();
    const result = await repo.createInvoiceWithJournal(
      'app',
      {
        supplierId: 'sup-1',
        periodId: 'dec',
        documentType: '02',
        series: 'E001',
        number: '45',
        issueDate: '2026-11-28',
        accountingDate: '2026-12-02',
        taxAffectation: 'TAXABLE',
        expenseAccountId: 'acc-6329',
        taxableBase: 2000,
      },
      RATE_2026,
      'user-1',
    );
    const entry = (journal.createAndPost.mock.calls[0] as [string, Entry])[1];
    expect(entry.entryDate).toBe('2026-12-02');
    expect(entry.lines).toEqual([
      expect.objectContaining({ accountId: 'acc-6329', debit: 2000 }),
      expect.objectContaining({ accountId: 'acc-424', credit: 2000 }),
      expect.objectContaining({ accountId: 'acc-424', debit: 160 }),
      expect.objectContaining({ accountId: 'acc-40172', credit: 160 }),
    ]);
    expect(invoiceCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        documentType: 'RECIBO_HONORARIOS',
        igvAmount: 0,
        hasIgvCredit: false,
        retentionAmount: 160,
      }) as unknown,
    });
    expect(retentionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        retentionType: 'RENTA',
        direction: 'PRACTICED',
        amount: 160,
        ratePercent: 8,
        purchaseInvoiceId: result.id,
      }) as unknown,
    });
    expect(result.balanceAmount).toBe('1840.00');
    expect(result.payableAccountCode).toBe('424');
  });

  it('boleta: sin crédito fiscal, el IGV va al costo', async () => {
    const { repo, journal } = build();
    await repo.createInvoiceWithJournal(
      'app',
      {
        supplierId: 'sup-1',
        periodId: 'dec',
        documentType: 'BOLETA',
        series: 'B001',
        number: '10',
        issueDate: '2026-12-02',
        taxAffectation: 'TAXABLE',
        expenseAccountId: 'acc-6569',
        taxableBase: 100,
      },
      RATE_2026,
      'user-1',
    );
    const entry = (journal.createAndPost.mock.calls[0] as [string, Entry])[1];
    expect(entry.lines).toEqual([
      expect.objectContaining({ accountId: 'acc-6569', debit: 118 }),
      expect.objectContaining({ accountId: 'acc-421', credit: 118 }),
    ]);
  });
});
