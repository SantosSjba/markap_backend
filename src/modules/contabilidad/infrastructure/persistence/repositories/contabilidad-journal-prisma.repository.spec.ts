import { Prisma } from '@prisma/client';
import type { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import { ContabilidadJournalPrismaRepository } from './contabilidad-journal-prisma.repository';

const D = (v: number) => new Prisma.Decimal(v);

function entryRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'entry-1',
    applicationId: 'app',
    legalEntityId: 'le',
    periodId: 'oct',
    entryNumber: 0,
    entryDate: new Date(Date.UTC(2026, 9, 15)),
    description: 'Asiento',
    status: 'DRAFT',
    entryKind: 'NORMAL',
    sourceType: null,
    sourceId: null,
    totalDebit: D(100),
    totalCredit: D(100),
    reversalOfId: null,
    postedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    lines: [],
    _count: { lines: 2 },
    ...overrides,
  };
}

type CallData = Record<string, unknown>;

/** Datos (`data`) de la primera llamada a un mock de Prisma. */
function firstData(mock: jest.Mock): CallData {
  const [args] = mock.mock.calls[0] as [{ data: CallData }];
  return args.data;
}

function setup() {
  const audit = {
    create: jest.fn().mockResolvedValue({}),
    list: jest.fn(),
    listUsers: jest.fn(),
  };
  /** Bloqueo consultivo de numeración (pg_advisory_xact_lock). */
  const advisoryLock = jest.fn().mockResolvedValue(1);
  const prisma = {
    atomic: jest.fn((work: () => Promise<unknown>) => work()),
    $queryRaw: jest.fn().mockResolvedValue([]),
    $executeRaw: advisoryLock,
    contabilidadJournalEntry: {
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    contabilidadPeriod: { findFirst: jest.fn() },
    contabilidadAccount: {
      findFirst: jest.fn().mockResolvedValue({
        id: 'acc',
        code: '1041',
        isActive: true,
        isMovement: true,
        accountType: 'ASSET',
      }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    contabilidadCostCenter: { findFirst: jest.fn() },
  };
  const repo = new ContabilidadJournalPrismaRepository(
    prisma as unknown as PrismaService,
    audit,
  );
  return { prisma, audit, repo, advisoryLock };
}

const lines = [
  { accountId: 'a', debit: 100 },
  { accountId: 'b', credit: 100 },
];

describe('Libro diario: numeración al contabilizar', () => {
  it('los borradores no consumen número', async () => {
    const { prisma, repo, audit, advisoryLock } = setup();
    prisma.contabilidadPeriod.findFirst.mockResolvedValue({
      legalEntityId: 'le',
    });
    prisma.contabilidadJournalEntry.create.mockResolvedValue(entryRow());
    await repo.createDraft(
      'app',
      {
        periodId: 'oct',
        entryDate: '2026-10-15',
        description: 'Borrador',
        lines,
      },
      'user',
    );
    const data = firstData(prisma.contabilidadJournalEntry.create);
    expect(data.entryNumber).toBe(0);
    expect(data.status).toBe('DRAFT');
    expect(data.entryKind).toBe('NORMAL');
    expect(advisoryLock).not.toHaveBeenCalled();
    expect(audit.create).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'JOURNAL_CREATE', userId: 'user' }),
    );
  });

  it('al contabilizar asigna el siguiente número bajo bloqueo (sin huecos por borradores)', async () => {
    const { prisma, repo, audit, advisoryLock } = setup();
    prisma.contabilidadJournalEntry.findFirst
      .mockResolvedValueOnce(
        entryRow({
          lines: [{ accountId: 'a' }, { accountId: 'b' }],
          period: { status: 'OPEN' },
        }),
      )
      .mockResolvedValueOnce({ entryNumber: 7 });
    prisma.contabilidadJournalEntry.update.mockImplementation(
      (args: { data: Record<string, unknown> }) =>
        Promise.resolve(entryRow({ ...args.data })),
    );

    const posted = await repo.post('app', 'entry-1', 'user');

    expect(advisoryLock).toHaveBeenCalledTimes(1);
    expect(prisma.contabilidadJournalEntry.findFirst).toHaveBeenLastCalledWith({
      where: { legalEntityId: 'le', periodId: 'oct', entryNumber: { gt: 0 } },
      orderBy: { entryNumber: 'desc' },
      select: { entryNumber: true },
    });
    const data = firstData(prisma.contabilidadJournalEntry.update);
    expect(data).toMatchObject({ entryNumber: 8, status: 'POSTED' });
    expect(posted.entryNumber).toBe(8);
    expect(audit.create).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'JOURNAL_POST',
        summary: 'Asiento N° 8 publicado',
      }),
    );
  });

  it('el primer asiento contabilizado del periodo es el N° 1', async () => {
    const { prisma, repo } = setup();
    prisma.contabilidadJournalEntry.findFirst
      .mockResolvedValueOnce(
        entryRow({
          lines: [{ accountId: 'a' }, { accountId: 'b' }],
          period: { status: 'OPEN' },
        }),
      )
      .mockResolvedValueOnce(null);
    prisma.contabilidadJournalEntry.update.mockImplementation(
      (args: { data: Record<string, unknown> }) =>
        Promise.resolve(entryRow({ ...args.data })),
    );
    await repo.post('app', 'entry-1');
    expect(firstData(prisma.contabilidadJournalEntry.update).entryNumber).toBe(
      1,
    );
  });

  it('no contabiliza en un periodo cerrado ni consume número', async () => {
    const { prisma, repo, advisoryLock } = setup();
    prisma.contabilidadJournalEntry.findFirst.mockResolvedValueOnce(
      entryRow({
        lines: [{ accountId: 'a' }, { accountId: 'b' }],
        period: { status: 'CLOSED' },
      }),
    );
    await expect(repo.post('app', 'entry-1')).rejects.toThrow(
      'El periodo contable está cerrado.',
    );
    expect(advisoryLock).not.toHaveBeenCalled();
    expect(prisma.contabilidadJournalEntry.update).not.toHaveBeenCalled();
  });
});

describe('Libro diario: reversión', () => {
  const postedOriginal = (overrides: Record<string, unknown> = {}) =>
    entryRow({
      status: 'POSTED',
      entryNumber: 5,
      lines: [
        {
          accountId: 'a',
          debit: D(100),
          credit: D(0),
          foreignCurrency: null,
          foreignAmount: null,
          exchangeRate: null,
          costCenterId: null,
          auxiliaryRuc: null,
          auxiliaryDoc: null,
          description: null,
        },
        {
          accountId: 'b',
          debit: D(0),
          credit: D(100),
          foreignCurrency: null,
          foreignAmount: null,
          exchangeRate: null,
          costCenterId: null,
          auxiliaryRuc: null,
          auxiliaryDoc: null,
          description: 'Contrapartida',
        },
      ],
      period: { status: 'CLOSED' },
      _count: {},
      ...overrides,
    });

  it('no revierte una reversión', async () => {
    const { prisma, repo } = setup();
    prisma.contabilidadJournalEntry.findFirst.mockResolvedValueOnce(
      postedOriginal({ entryKind: 'REVERSION', reversalOfId: 'x' }),
    );
    await expect(
      repo.reverse('app', 'entry-1', 'user', { origin: 'MANUAL' }),
    ).rejects.toThrow('No se puede revertir un asiento de reversión.');
    expect(prisma.contabilidadJournalEntry.create).not.toHaveBeenCalled();
  });

  it('la reversión manual de un asiento de factura se rechaza', async () => {
    const { prisma, repo } = setup();
    prisma.contabilidadJournalEntry.findFirst.mockResolvedValueOnce(
      postedOriginal({ _count: { salesInvoices: 1 } }),
    );
    await expect(
      repo.reverse('app', 'entry-1', 'user', { origin: 'MANUAL' }),
    ).rejects.toThrow(/anule el documento de origen/);
  });

  it('revierte en el periodo abierto de la fecha indicada aunque el original esté cerrado', async () => {
    const { prisma, repo, audit } = setup();
    prisma.contabilidadJournalEntry.findFirst
      .mockResolvedValueOnce(postedOriginal())
      .mockResolvedValueOnce({ entryNumber: 2 });
    prisma.contabilidadPeriod.findFirst.mockResolvedValue({
      id: 'dec',
      status: 'OPEN',
    });
    prisma.contabilidadJournalEntry.create.mockImplementation(
      (args: { data: Record<string, unknown> }) =>
        Promise.resolve(entryRow({ ...args.data, id: 'rev', lines: [] })),
    );

    await repo.reverse('app', 'entry-1', 'user', {
      origin: 'MANUAL',
      reversalDate: '2026-12-01',
      reason: 'Error de registro',
    });

    expect(prisma.contabilidadPeriod.findFirst).toHaveBeenCalledWith({
      where: {
        applicationId: 'app',
        legalEntityId: 'le',
        year: 2026,
        month: 12,
      },
    });
    const data = firstData(prisma.contabilidadJournalEntry.create);
    expect(data).toMatchObject({
      periodId: 'dec',
      entryNumber: 3,
      entryKind: 'REVERSION',
      reversalOfId: 'entry-1',
      status: 'POSTED',
      description: 'Reversa de asiento N° 5 — Asiento (Error de registro)',
    });
    expect(
      (
        data.lines as {
          create: { debit: Prisma.Decimal; credit: Prisma.Decimal }[];
        }
      ).create.map((l) => [Number(l.debit), Number(l.credit)]),
    ).toEqual([
      [0, 100],
      [100, 0],
    ]);
    expect(prisma.contabilidadJournalEntry.update).toHaveBeenCalledWith({
      where: { id: 'entry-1' },
      data: { status: 'REVERSED' },
    });
    expect(audit.create).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'JOURNAL_REVERSE' }),
    );
  });

  it('rechaza una fecha de reversión en un periodo cerrado', async () => {
    const { prisma, repo } = setup();
    prisma.contabilidadJournalEntry.findFirst.mockResolvedValueOnce(
      postedOriginal(),
    );
    prisma.contabilidadPeriod.findFirst.mockResolvedValue({
      id: 'nov',
      status: 'CLOSED',
    });
    await expect(
      repo.reverse('app', 'entry-1', 'user', {
        origin: 'MANUAL',
        reversalDate: '2026-11-30',
      }),
    ).rejects.toThrow(
      'El periodo de la fecha de reversión está cerrado. Indique una fecha de un periodo abierto.',
    );
  });
});
