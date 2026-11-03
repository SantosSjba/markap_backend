import type { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import { VentasFinanzasPrismaRepository } from './ventas-finanzas-prisma.repository';

describe('Pago de comisiones sin cuotas', () => {
  it('marca como pagada una comisión sin partes y guarda la cuenta de salida', async () => {
    const update = jest.fn().mockResolvedValue({});
    const tx = {
      saleCommissionPaymentPart: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
      saleCommission: { update },
      companyAccount: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ kind: 'BANK_ACCOUNT', currency: 'PEN' }),
      },
    };
    const prisma = {
      saleCommission: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'commission',
          status: 'PENDING',
          amount: 1000,
          currency: 'PEN',
        }),
      },
      $transaction: (callback: (client: typeof tx) => Promise<void>) =>
        callback(tx),
    };
    const repo = new VentasFinanzasPrismaRepository(
      prisma as unknown as PrismaService,
    );
    const paidAt = new Date('2026-10-24T12:00:00Z');
    await repo.markCommissionPaid('commission', 'app', {
      paidAt,
      accountId: 'acc-bcp',
    });
    expect(tx.companyAccount.findFirst).toHaveBeenCalledWith({
      where: {
        id: 'acc-bcp',
        applicationId: 'app',
        isActive: true,
        deletedAt: null,
      },
      select: { kind: true, currency: true },
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'commission' },
      data: { status: 'PAID', paidAt, paidFromAccountId: 'acc-bcp' },
    });
  });

  it('rechaza una cuenta en otra moneda que la comisión', async () => {
    const tx = {
      companyAccount: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ kind: 'BANK_ACCOUNT', currency: 'USD' }),
      },
    };
    const prisma = {
      saleCommission: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'commission',
          status: 'PENDING',
          amount: 1000,
          currency: 'PEN',
        }),
      },
      $transaction: (callback: (client: typeof tx) => Promise<void>) =>
        callback(tx),
    };
    const repo = new VentasFinanzasPrismaRepository(
      prisma as unknown as PrismaService,
    );
    await expect(
      repo.markCommissionPaid('commission', 'app', { accountId: 'acc-usd' }),
    ).rejects.toThrow('es en USD y el pago es en PEN');
  });
});
