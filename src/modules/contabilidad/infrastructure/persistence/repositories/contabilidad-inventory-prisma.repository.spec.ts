import type { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import type { ContabilidadJournalRepository } from '../../../domain/repositories/contabilidad-journal.repository';
import { ContabilidadInventoryPrismaRepository } from './contabilidad-inventory-prisma.repository';

function repoWith(movements: number) {
  const item = {
    id: 'item',
    applicationId: 'app',
    legalEntityId: 'entity',
    code: 'MER-01',
    description: 'Cemento',
    accountId: 'acc',
    unit: 'UN',
    stockType: '01',
    costMethod: 'PROMEDIO',
    quantityOnHand: 0,
    avgUnitCost: 0,
    stockValue: 0,
    isActive: true,
    account: { id: 'acc', code: '201', name: 'Mercaderías' },
    _count: { movements },
  };
  const update = jest
    .fn()
    .mockImplementation(({ data }: { data: object }) =>
      Promise.resolve({ ...item, ...data }),
    );
  const prisma = {
    contabilidadInventoryItem: {
      findFirst: jest.fn().mockResolvedValue(item),
      update,
    },
  };
  const repo = new ContabilidadInventoryPrismaRepository(
    prisma as unknown as PrismaService,
    {} as ContabilidadJournalRepository,
  );
  return { repo, update };
}

describe('Inventario: método de costeo', () => {
  it('bloquea el cambio de método cuando el ítem ya tiene movimientos', async () => {
    const { repo, update } = repoWith(3);
    await expect(
      repo.updateItem('app', 'item', { costMethod: 'PEPS' }),
    ).rejects.toThrow('No se puede cambiar el método de costeo');
    expect(update).not.toHaveBeenCalled();
  });

  it('permite cambiarlo mientras no haya movimientos', async () => {
    const { repo, update } = repoWith(0);
    const dto = await repo.updateItem('app', 'item', { costMethod: 'peps' });
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { costMethod: 'PEPS' } }),
    );
    expect(dto.costMethod).toBe('PEPS');
  });
});
