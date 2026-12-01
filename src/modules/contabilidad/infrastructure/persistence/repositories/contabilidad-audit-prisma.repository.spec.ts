import type { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import {
  auditUserDisplayName,
  ContabilidadAuditPrismaRepository,
} from './contabilidad-audit-prisma.repository';

const log = (id: string, userId: string | null) => ({
  id,
  legalEntityId: 'le1',
  entityType: 'JOURNAL_ENTRY',
  entityId: 'e1',
  action: 'JOURNAL_POST',
  userId,
  summary: 'Asiento 1',
  payload: null,
  createdAt: new Date('2026-11-05T15:00:00.000Z'),
  legalEntity: { code: 'MAIN', ruc: '20601234565' },
});

describe('ContabilidadAuditPrismaRepository.list', () => {
  it('pagina en el servidor, filtra y resuelve el nombre del usuario', async () => {
    const findMany = jest
      .fn()
      .mockResolvedValue([log('a', 'u1'), log('b', null), log('c', 'u2')]);
    const count = jest.fn().mockResolvedValue(45);
    const users = jest
      .fn()
      .mockResolvedValue([
        { id: 'u1', firstName: 'Ana', lastName: 'Pérez', email: 'a@x.pe' },
      ]);
    const prisma = {
      contabilidadAuditLog: { findMany, count },
      user: { findMany: users },
    };
    const repo = new ContabilidadAuditPrismaRepository(
      prisma as unknown as PrismaService,
    );

    const page = await repo.list('app', {
      legalEntityId: 'le1',
      action: 'JOURNAL_POST',
      userId: 'u1',
      search: ' venta ',
      page: 3,
      limit: 20,
    });

    const args = (findMany.mock.calls[0] as [Record<string, unknown>])[0];
    expect(args).toMatchObject({
      where: {
        applicationId: 'app',
        legalEntityId: 'le1',
        action: 'JOURNAL_POST',
        userId: 'u1',
        summary: { contains: 'venta', mode: 'insensitive' },
      },
      skip: 40,
      take: 20,
    });
    expect(page.total).toBe(45);
    expect(page.page).toBe(3);
    expect(page.logs.map((l) => l.userName)).toEqual(['Ana Pérez', null, null]);
  });

  it('acota el tamaño de página a 100', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const prisma = {
      contabilidadAuditLog: { findMany, count: jest.fn().mockResolvedValue(0) },
      user: { findMany: jest.fn() },
    };
    const repo = new ContabilidadAuditPrismaRepository(
      prisma as unknown as PrismaService,
    );
    await repo.list('app', { limit: 1000, page: 0 });
    expect(
      (findMany.mock.calls[0] as [{ skip: number; take: number }])[0],
    ).toMatchObject({ skip: 0, take: 100 });
  });

  it('usa el correo si el usuario no tiene nombre', () => {
    expect(
      auditUserDisplayName({ firstName: ' ', lastName: '', email: 'x@y.pe' }),
    ).toBe('x@y.pe');
  });
});
