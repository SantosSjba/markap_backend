import { Prisma } from '@prisma/client';
import { ContabilidadJournalPrismaMapper } from './contabilidad-journal-prisma.mapper';

const row = (over: Record<string, unknown> = {}) => ({
  id: 'e1',
  periodId: 'p1',
  entryNumber: 12,
  entryDate: new Date(Date.UTC(2026, 10, 5, 12)),
  description: 'Venta',
  status: 'REVERSED',
  entryKind: 'NORMAL',
  sourceType: null,
  sourceId: null,
  totalDebit: new Prisma.Decimal(100),
  totalCredit: new Prisma.Decimal(100),
  postedAt: new Date('2026-11-05T15:00:00.000Z'),
  reversalOfId: null,
  createdAt: new Date('2026-11-05T15:00:00.000Z'),
  updatedAt: new Date('2026-11-06T15:00:00.000Z'),
  lines: [],
  ...over,
});

describe('detalle de asiento: vínculo de reversión', () => {
  it('expone el asiento que revirtió al original', () => {
    const dto = ContabilidadJournalPrismaMapper.toDetail(
      row({
        reversals: [
          {
            id: 'e9',
            entryNumber: 30,
            entryDate: new Date(Date.UTC(2026, 10, 20, 12)),
            status: 'POSTED',
          },
        ],
      }),
    );
    expect(dto).toMatchObject({
      reversedById: 'e9',
      reversedByNumber: 30,
      reversedByDate: '2026-11-20',
      reversalOfNumber: null,
    });
  });

  it('en la reversión expone el número del original y sin reversión propia', () => {
    const dto = ContabilidadJournalPrismaMapper.toDetail(
      row({
        id: 'e9',
        status: 'POSTED',
        entryKind: 'REVERSION',
        reversalOfId: 'e1',
        reversalOf: { id: 'e1', entryNumber: 12 },
        reversals: [],
      }),
    );
    expect(dto).toMatchObject({
      reversalOfId: 'e1',
      reversalOfNumber: 12,
      reversedById: null,
      reversedByNumber: null,
      reversedByDate: null,
    });
  });
});
