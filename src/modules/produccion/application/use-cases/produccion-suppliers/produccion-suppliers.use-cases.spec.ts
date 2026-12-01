import type { ApplicationRepository } from '../../../../identity/domain/repositories/application.repository';
import type { ProduccionConfigRepository } from '../../../domain/repositories/produccion-config.repository';
import type {
  CreateProduccionSupplierPayload,
  ProduccionSupplierRepository,
} from '../../../domain/repositories/produccion-supplier.repository';
import { CreateProduccionSupplierUseCase } from './produccion-suppliers.use-cases';

function setup(baseCurrency: string) {
  let created: CreateProduccionSupplierPayload | undefined;
  const repo = {
    create: (_a: string, p: CreateProduccionSupplierPayload) => {
      created = p;
      return Promise.resolve({});
    },
  } as unknown as ProduccionSupplierRepository;
  const applications = {
    findBySlug: () => Promise.resolve({ id: 'app1' }),
  } as unknown as ApplicationRepository;
  const config = {
    getSettings: () => Promise.resolve({ baseCurrency }),
  } as unknown as ProduccionConfigRepository;
  return {
    uc: new CreateProduccionSupplierUseCase(repo, applications, config),
    created: () => created,
  };
}

describe('CreateProduccionSupplierUseCase', () => {
  it('sin moneda usa la moneda base de la configuración', async () => {
    const s = setup('USD');
    await s.uc.execute('produccion', { companyName: 'X', ruc: '20123456789' });
    expect(s.created()?.defaultCurrency).toBe('USD');
  });
  it('respeta la moneda indicada', async () => {
    const s = setup('USD');
    await s.uc.execute('produccion', {
      companyName: 'X',
      ruc: '20123456789',
      defaultCurrency: 'EUR',
    });
    expect(s.created()?.defaultCurrency).toBe('EUR');
  });
});
