import type { ContabilidadCpeProviderConfigDto } from '../../domain/repositories/contabilidad-cpe.repository';
import { parseVoidedDocumentsXml } from '../../domain/utils/contabilidad-cpe.util';
import { buildVoidedDocumentsXml } from '../../domain/utils/contabilidad-cpe-ubl.util';
import type {
  ContabilidadCpeProvider,
  CpeProviderSendInput,
} from '../ports/contabilidad-cpe-provider.port';
import { ContabilidadCpeEmitterService } from './contabilidad-cpe-emitter.service';
import { assertProviderConfigChange } from './contabilidad-cpe-operations.service';

const base: ContabilidadCpeProviderConfigDto = {
  id: 'cfg',
  legalEntityId: 'le',
  legalEntityCode: 'MAIN',
  legalEntityRuc: '20601234565',
  providerCode: 'MOCK',
  apiBaseUrl: null,
  apiTokenHint: null,
  hasApiToken: false,
  secretReentryRequired: false,
  certificateHint: null,
  useSandbox: true,
  isActive: true,
  autoEmitOnCreate: false,
  detractionAccount: null,
  lastTestAt: null,
  lastTestOk: null,
  lastTestMessage: null,
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const input = (
  config: ContabilidadCpeProviderConfigDto,
): CpeProviderSendInput => ({
  kind: 'DOCUMENT',
  xml: '<Invoice/>',
  documentRef: 'F001-1',
  fileName: '20601234565-01-F001-1',
  config,
  apiToken: null,
});

const nubefactStub: ContabilidadCpeProvider = {
  code: 'NUBEFACT',
  capabilities: {
    requiresCredentials: true,
    usesDailySummary: false,
    voidsBoletas: true,
    supportsStatusQuery: true,
  },
  send: jest.fn(),
  testConnection: jest.fn().mockResolvedValue({ ok: true, message: 'ok' }),
};

describe('ContabilidadCpeEmitterService', () => {
  const emitter = new ContabilidadCpeEmitterService([nubefactStub]);

  it('Simulado funciona en pruebas y queda marcado como simulado', async () => {
    const out = await emitter.send(input(base));
    expect(out).toMatchObject({ sunatStatus: 'SIMULATED', isSimulated: true });
  });

  it('Simulado bloqueado en producción (envío y prueba de conexión)', async () => {
    const prod = { ...base, useSandbox: false };
    await expect(emitter.send(input(prod))).rejects.toThrow(/sandbox/);
    const test = await emitter.testConnection(prod, null);
    expect(test.ok).toBe(false);
    expect(test.message).toMatch(/producción/);
  });

  it('proveedores no integrados no se usan', async () => {
    await expect(
      emitter.send(input({ ...base, providerCode: 'BIZLINKS' })),
    ).rejects.toThrow(/aún no está integrado/);
    expect(emitter.isIntegrated('NUBEFACT')).toBe(true);
    expect(emitter.listProviders().map((p) => p.code)).toEqual([
      'MOCK',
      'NUBEFACT',
    ]);
    expect(emitter.capabilitiesOf('NUBEFACT').usesDailySummary).toBe(false);
    expect(emitter.capabilitiesOf('MOCK').usesDailySummary).toBe(true);
  });

  it('delegates la prueba de conexión al proveedor real', async () => {
    const r = await emitter.testConnection(
      { ...base, providerCode: 'NUBEFACT' },
      'tok',
    );
    expect(r).toEqual({ ok: true, message: 'ok' });
    const mock = await emitter.testConnection(base, null);
    expect(mock.ok).toBe(true);
    expect(mock.message).toMatch(/Simulado/);
  });
});

describe('assertProviderConfigChange', () => {
  const rules = {
    isIntegrated: (c: string) => c === 'MOCK' || c === 'NUBEFACT',
    requiresCredentials: (c: string) => c === 'NUBEFACT',
  };

  it('Simulado nunca en producción', () => {
    expect(() =>
      assertProviderConfigChange({
        ...rules,
        providerCode: 'MOCK',
        useSandbox: false,
        apiBaseUrl: null,
        newApiToken: null,
        existing: base,
      }),
    ).toThrow(/sandbox/);
  });

  it('proveedor no integrado se rechaza al guardar', () => {
    expect(() =>
      assertProviderConfigChange({
        ...rules,
        providerCode: 'SUNAT',
        useSandbox: true,
        apiBaseUrl: null,
        newApiToken: null,
        existing: base,
      }),
    ).toThrow(/aún no está integrado/);
  });

  it('Nubefact exige RUTA https y el TOKEN del ambiente elegido', () => {
    const nubefact = {
      ...base,
      providerCode: 'NUBEFACT',
      apiBaseUrl: 'https://api.nubefact.com/api/v1/x',
      hasApiToken: true,
    };
    expect(() =>
      assertProviderConfigChange({
        ...rules,
        providerCode: 'NUBEFACT',
        useSandbox: true,
        apiBaseUrl: '',
        newApiToken: 'tok',
        existing: base,
      }),
    ).toThrow(/RUTA/);
    // Cambiar a producción sin TOKEN nuevo.
    expect(() =>
      assertProviderConfigChange({
        ...rules,
        providerCode: 'NUBEFACT',
        useSandbox: false,
        apiBaseUrl: nubefact.apiBaseUrl,
        newApiToken: null,
        existing: nubefact,
      }),
    ).toThrow(/TOKEN de ese ambiente/);
    // Mismo ambiente: conserva el token guardado.
    expect(() =>
      assertProviderConfigChange({
        ...rules,
        providerCode: 'NUBEFACT',
        useSandbox: true,
        apiBaseUrl: nubefact.apiBaseUrl,
        newApiToken: null,
        existing: nubefact,
      }),
    ).not.toThrow();
    // Token borrado en la migración: debe reingresarse.
    expect(() =>
      assertProviderConfigChange({
        ...rules,
        providerCode: 'NUBEFACT',
        useSandbox: true,
        apiBaseUrl: nubefact.apiBaseUrl,
        newApiToken: null,
        existing: {
          ...nubefact,
          hasApiToken: false,
          secretReentryRequired: true,
        },
      }),
    ).toThrow(/TOKEN/);
  });
});

describe('parseVoidedDocumentsXml', () => {
  it('recupera los comprobantes de una comunicación de baja', () => {
    const { xml } = buildVoidedDocumentsXml({
      issuer: { docType: '6', docNumber: '20601234565', name: 'MARKAP' },
      referenceDate: '2026-12-01',
      issueDate: '2026-12-02',
      correlative: 1,
      documents: [
        { typeCode: '01', series: 'F001', number: '123', reason: 'Error RUC' },
        { typeCode: '03', series: 'B001', number: '9', reason: 'Duplicado' },
      ],
    });
    expect(parseVoidedDocumentsXml(xml)).toEqual([
      { typeCode: '01', series: 'F001', number: '123', reason: 'Error RUC' },
      { typeCode: '03', series: 'B001', number: '9', reason: 'Duplicado' },
    ]);
  });
});
