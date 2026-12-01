import type { ApplicationRepository } from '../../../identity/domain/repositories/application.repository';
import type { ContabilidadAccountRepository } from '../../domain/repositories/contabilidad-account.repository';
import type { ContabilidadConfigRepository } from '../../domain/repositories/contabilidad-config.repository';
import type { ContabilidadLegalEntityRepository } from '../../domain/repositories/contabilidad-legal-entity.repository';
import type { ContabilidadPeriodRepository } from '../../domain/repositories/contabilidad-period.repository';
import type { ContabilidadTaxesRepository } from '../../domain/repositories/contabilidad-taxes.repository';
import type { ContabilidadTreasuryRepository } from '../../domain/repositories/contabilidad-treasury.repository';
import type { PeriodTransactionPort } from '../ports/period-transaction.port';
import type { ContabilidadAuditOperationsService } from './contabilidad-audit-operations.service';
import { ContabilidadConfigOperationsService } from './contabilidad-config-operations.service';
import type { ContabilidadContextService } from './contabilidad-context.service';

const entity = {
  id: 'le1',
  code: 'MAIN',
  ruc: '20601234565',
  legalName: 'MARKAP',
  tradeName: null,
  fiscalAddress: '',
  district: '',
  province: '',
  department: '',
  ubigeoCode: '',
  isDefault: true,
  isActive: true,
};

function build(opts: { hasConfig: boolean; periodCount: number }) {
  const config = {
    ensureDefaults: jest.fn(),
    hasDefaults: jest.fn().mockResolvedValue(opts.hasConfig),
    getCompanyProfile: jest.fn().mockResolvedValue({ ruc: '20601234565' }),
    getSettings: jest.fn().mockResolvedValue({ taxRegime: 'GENERAL' }),
    listDocumentSeries: jest.fn().mockResolvedValue([]),
  };
  const legalEntities = {
    ensureDefaults: jest.fn(),
    list: jest.fn().mockResolvedValue(opts.hasConfig ? [entity] : []),
  };
  const periods = {
    ensureYearPeriods: jest.fn().mockResolvedValue([{ id: 'p' }]),
    listPeriods: jest.fn().mockResolvedValue([]),
    countPeriods: jest.fn().mockResolvedValue(opts.periodCount),
    ensureDefaultCostCenters: jest.fn(),
  };
  const accounts = { ensurePcgeSeed: jest.fn() };
  const treasury = { ensureDefaults: jest.fn() };
  const taxes = { ensureDefaults: jest.fn() };
  const audit = { log: jest.fn() };
  const context = { resolveLegalEntityId: jest.fn().mockResolvedValue('le1') };
  const transactions = {
    run: jest.fn((work: () => Promise<unknown>) => work()),
  };
  const service = new ContabilidadConfigOperationsService(
    config as unknown as ContabilidadConfigRepository,
    {
      findBySlug: jest.fn().mockResolvedValue({ id: 'app' }),
    } as unknown as ApplicationRepository,
    legalEntities as unknown as ContabilidadLegalEntityRepository,
    periods as unknown as ContabilidadPeriodRepository,
    accounts as unknown as ContabilidadAccountRepository,
    treasury as unknown as ContabilidadTreasuryRepository,
    taxes as unknown as ContabilidadTaxesRepository,
    context as unknown as ContabilidadContextService,
    audit as unknown as ContabilidadAuditOperationsService,
    transactions as unknown as PeriodTransactionPort,
  );
  return { service, config, periods, legalEntities, audit };
}

describe('Configuración contable: bootstrap sin efectos y setup explícito', () => {
  it('GET bootstrap no crea periodos ni catálogos', async () => {
    const { service, config, periods, legalEntities } = build({
      hasConfig: true,
      periodCount: 24,
    });
    const result = await service.bootstrap('contabilidad', undefined, 2026);
    expect(result.setupRequired).toBe(false);
    expect(result.defaultLegalEntityId).toBe('le1');
    expect(periods.ensureYearPeriods).not.toHaveBeenCalled();
    expect(config.ensureDefaults).not.toHaveBeenCalled();
    expect(legalEntities.ensureDefaults).not.toHaveBeenCalled();
    expect(periods.listPeriods).toHaveBeenCalledWith('app', 'le1', 2026);
  });

  it('indica setupRequired si falta la configuración o la entidad no tiene periodos', async () => {
    const fresh = build({ hasConfig: false, periodCount: 0 });
    const r1 = await fresh.service.bootstrap('contabilidad', undefined, 2026);
    expect(r1).toMatchObject({ setupRequired: true, company: null });
    expect(fresh.config.getCompanyProfile).not.toHaveBeenCalled();

    const noPeriods = build({ hasConfig: true, periodCount: 0 });
    const r2 = await noPeriods.service.bootstrap('contabilidad', 'le1', 2026);
    expect(r2.setupRequired).toBe(true);
  });

  it('POST setup crea los periodos del año anterior, actual y siguiente (auditado)', async () => {
    const { service, periods, audit } = build({
      hasConfig: true,
      periodCount: 0,
    });
    await service.setup('contabilidad', 'le1', 2026, 'user-1');
    expect(
      periods.ensureYearPeriods.mock.calls.map((c: unknown[]) => c[2]),
    ).toEqual([2025, 2026, 2027]);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'INITIAL_SETUP',
        userId: 'user-1',
        payload: { year: 2026, created: 3 },
      }),
    );
  });
});
