import type { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import type { ContabilidadJournalRepository } from '../../../domain/repositories/contabilidad-journal.repository';
import { ContabilidadTreasuryPrismaRepository } from './contabilidad-treasury-prisma.repository';

describe('Conciliación bancaria: corte por periodo', () => {
  it('rechaza movimientos posteriores al cierre del periodo sin modificarlos', async () => {
    const update = jest.fn();
    const movementDate = new Date('2026-11-05T00:00:00.000Z');
    const prisma = {
      atomic: (fn: () => Promise<unknown>) => fn(),
      contabilidadBankReconciliation: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'reconciliation',
          applicationId: 'app',
          bankAccountId: 'bank',
          periodId: 'october',
          status: 'OPEN',
          period: { year: 2026, month: 10 },
        }),
      },
      contabilidadTreasuryMovement: {
        findFirst: jest
          .fn()
          .mockImplementation(
            (query: { where: { movementDate?: { lte: Date } } }) =>
              Promise.resolve(
                query.where.movementDate &&
                  movementDate > query.where.movementDate.lte
                  ? null
                  : { id: 'movement', movementDate, status: 'ACTIVE' },
              ),
          ),
        update,
      },
    };
    const repo = new ContabilidadTreasuryPrismaRepository(
      prisma as unknown as PrismaService,
      {} as ContabilidadJournalRepository,
    );
    await expect(
      repo.toggleMovementReconciled('app', 'reconciliation', 'movement', true),
    ).rejects.toThrow('Movimiento no encontrado.');
    expect(update).not.toHaveBeenCalled();
    const where = (
      prisma.contabilidadTreasuryMovement.findFirst.mock.calls[0] as [
        { where: { movementDate: { lte: Date } } },
      ]
    )[0].where;
    expect(where.movementDate.lte.toISOString().slice(0, 10)).toBe(
      '2026-10-31',
    );
  });

  it('no permite conciliar un movimiento anulado', async () => {
    const update = jest.fn();
    const prisma = {
      atomic: (fn: () => Promise<unknown>) => fn(),
      contabilidadBankReconciliation: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'reconciliation',
          bankAccountId: 'bank',
          periodId: 'october',
          status: 'OPEN',
          period: { year: 2026, month: 10 },
        }),
      },
      contabilidadTreasuryMovement: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'movement',
          status: 'CANCELLED',
          reconciliationId: null,
        }),
        update,
      },
    };
    const repo = new ContabilidadTreasuryPrismaRepository(
      prisma as unknown as PrismaService,
      {} as ContabilidadJournalRepository,
    );
    await expect(
      repo.toggleMovementReconciled('app', 'reconciliation', 'movement', true),
    ).rejects.toThrow('El movimiento está anulado.');
    expect(update).not.toHaveBeenCalled();
  });
});
