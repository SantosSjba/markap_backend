import { Prisma } from '@prisma/client';
import { parseDateOnly } from '../../../../../shared/domain/utils/peru-date.util';
import type { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import { resolveExchangeRate } from './contabilidad-exchange-rate.resolver';

function prismaWith(row: unknown) {
  const findFirst = jest.fn().mockResolvedValue(row);
  return {
    findFirst,
    prisma: {
      contabilidadExchangeRate: { findFirst },
    } as unknown as Pick<PrismaService, 'contabilidadExchangeRate'>,
  };
}

describe('resolveExchangeRate', () => {
  const published = {
    rateDate: parseDateOnly('2026-10-30'),
    buyRate: new Prisma.Decimal('3.745000'),
    sellRate: new Prisma.Decimal('3.752000'),
  };

  it('busca la última publicación igual o anterior a la fecha y marca el respaldo', async () => {
    const { prisma, findFirst } = prismaWith(published);
    const result = await resolveExchangeRate(
      prisma,
      'app',
      'usd',
      '2026-11-01',
      'COLLECTION',
    );
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        applicationId: 'app',
        currencyCode: 'USD',
        rateDate: { lte: parseDateOnly('2026-11-01') },
      },
      orderBy: { rateDate: 'desc' },
    });
    expect(result).toEqual({
      currencyCode: 'USD',
      requestedDate: '2026-11-01',
      rateDate: '2026-10-30',
      isFallback: true,
      buyRate: 3.745,
      sellRate: 3.752,
      nature: 'COLLECTION',
      side: 'BUY',
      rate: 3.745,
    });
  });

  it('usa venta para pagos y no marca respaldo si hay publicación del día', async () => {
    const { prisma } = prismaWith(published);
    const result = await resolveExchangeRate(
      prisma,
      'app',
      'USD',
      '2026-10-30',
      'PAYMENT',
    );
    expect(result.isFallback).toBe(false);
    expect(result.side).toBe('SELL');
    expect(result.rate).toBe(3.752);
  });

  it('falla con mensaje claro si no hay ningún tipo de cambio previo', async () => {
    const { prisma } = prismaWith(null);
    await expect(
      resolveExchangeRate(prisma, 'app', 'USD', '2026-01-02'),
    ).rejects.toThrow(
      'No hay tipo de cambio registrado para USD al 02/01/2026.',
    );
  });
});
