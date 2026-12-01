import type { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import type { ContabilidadFinancialRepository } from '../../../domain/repositories/contabilidad-financial.repository';
import type { ContabilidadTaxesRepository } from '../../../domain/repositories/contabilidad-taxes.repository';
import { ContabilidadReportsPrismaRepository } from './contabilidad-reports-prisma.repository';

describe('Flujo de tesorería del periodo', () => {
  it('solo suma movimientos vigentes (los anulados ya tienen su asiento revertido)', async () => {
    const findMany = jest.fn().mockResolvedValue([
      { movementType: 'IN', sourceType: 'CASH', amount: 100 },
      { movementType: 'OUT', sourceType: 'BANK', amount: 40.25 },
      { movementType: 'TRANSFER_IN', sourceType: 'BANK', amount: 10 },
    ]);
    const prisma = {
      contabilidadPeriod: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ year: 2026, month: 11, legalEntityId: 'le-1' }),
      },
      contabilidadTreasuryMovement: { findMany },
    };
    const repo = new ContabilidadReportsPrismaRepository(
      prisma as unknown as PrismaService,
      {} as ContabilidadFinancialRepository,
      {} as ContabilidadTaxesRepository,
    );

    const dto = await repo.getCashFlowTreasury('app', 'nov');

    expect(
      (findMany.mock.calls[0] as [{ where: Record<string, unknown> }])[0].where,
    ).toEqual({ applicationId: 'app', periodId: 'nov', status: 'ACTIVE' });
    expect(dto.totalIn).toBe('110.00');
    expect(dto.totalOut).toBe('40.25');
    expect(dto.netChange).toBe('69.75');
    expect(dto.cashIn).toBe('100.00');
    expect(dto.bankIn).toBe('10.00');
    expect(dto.bankOut).toBe('40.25');
  });
});
