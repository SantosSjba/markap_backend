import { BadRequestException, ConflictException } from '@nestjs/common';
import type { ApplicationRepository } from '../../../identity/domain/repositories/application.repository';
import { PRODUCCION_DEFAULT_SETTINGS } from '../../domain/constants/produccion-config.defaults';
import type {
  ProduccionAppSettingsDto,
  ProduccionConfigRepository,
} from '../../domain/repositories/produccion-config.repository';
import { ProduccionConfigOperationsService } from './produccion-config-operations.service';

function setup(opts: { dependents?: boolean } = {}) {
  let settings: ProduccionAppSettingsDto = { ...PRODUCCION_DEFAULT_SETTINGS };
  let materialCategories: Record<string, unknown>[] = [];
  let documentTypes: Record<string, unknown>[] = [];
  let paymentMethods: Record<string, unknown>[] = [];
  const config = {
    ensureDefaults: () => Promise.resolve(),
    getSettings: () => Promise.resolve(settings),
    hasBaseCurrencyDependents: () => Promise.resolve(opts.dependents ?? false),
    updateSettings: (_a: string, data: Partial<ProduccionAppSettingsDto>) => {
      settings = { ...settings, ...data };
      return Promise.resolve(settings);
    },
    listFurnitureCategories: () => Promise.resolve([]),
    listMaterialCategories: () => Promise.resolve(materialCategories),
    replaceMaterialCategories: (
      _a: string,
      rows: Record<string, unknown>[],
    ) => {
      materialCategories = rows.map((r, i) => ({ id: String(i), ...r }));
      return Promise.resolve();
    },
    listProductionStages: () => Promise.resolve([]),
    listUnits: () => Promise.resolve([]),
    listDocumentTypes: () => Promise.resolve(documentTypes),
    replaceDocumentTypes: (_a: string, rows: Record<string, unknown>[]) => {
      documentTypes = rows.map((r, i) => ({ id: String(i), ...r }));
      return Promise.resolve();
    },
    listPaymentMethods: () => Promise.resolve(paymentMethods),
    replacePaymentMethods: (_a: string, rows: Record<string, unknown>[]) => {
      paymentMethods = rows.map((r, i) => ({ id: String(i), ...r }));
      return Promise.resolve();
    },
    listNumberingSeries: () => Promise.resolve([]),
  } as unknown as ProduccionConfigRepository;
  const applications = {
    findBySlug: () => Promise.resolve({ id: 'app1' }),
  } as unknown as ApplicationRepository;
  return new ProduccionConfigOperationsService(config, applications);
}

const FULL = {
  baseCurrency: 'USD',
  defaultQuoteCurrency: 'EUR',
  defaultUtilityPercent: 35,
  defaultDepositPercent: 40,
  quotationValidDays: 10,
  defaultLeadTimeDays: 25,
  igvPercent: 18,
  woodWastePercent: 12,
  pricesIncludeIgv: false,
} as const;

describe('ProduccionConfigOperationsService — parámetros por defecto', () => {
  it('bootstrap devuelve los defaults de diseño', async () => {
    const svc = setup();
    const { settings } = await svc.bootstrap('produccion');
    expect(settings).toEqual({
      baseCurrency: 'PEN',
      defaultQuoteCurrency: 'PEN',
      defaultUtilityPercent: 30,
      defaultDepositPercent: 50,
      quotationValidDays: 15,
      defaultLeadTimeDays: 20,
      igvPercent: 18,
      woodWastePercent: 10,
      pricesIncludeIgv: false,
    });
  });

  it('guarda todos los campos y el bootstrap los devuelve', async () => {
    const svc = setup();
    await svc.updateSettings('produccion', { ...FULL });
    const { settings } = await svc.bootstrap('produccion');
    expect(settings).toEqual(FULL);
  });

  it.each([
    [{ defaultUtilityPercent: 101 }, '% de utilidad'],
    [{ defaultUtilityPercent: -1 }, '% de utilidad'],
    [{ defaultDepositPercent: 150 }, '% de adelanto'],
    [{ igvPercent: 101 }, 'IGV'],
    [{ woodWastePercent: -5 }, 'desperdicio'],
    [{ quotationValidDays: 0 }, 'Vigencia'],
    [{ defaultLeadTimeDays: 0 }, 'plazo'],
    [{ baseCurrency: 'GBP' }, 'moneda base'],
    [{ defaultQuoteCurrency: 'XYZ' }, 'moneda de cotización'],
  ])('rechaza %j con 400', async (body, fragment) => {
    const svc = setup();
    const run = svc.updateSettings('produccion', body as never);
    await expect(run).rejects.toBeInstanceOf(BadRequestException);
    await expect(run).rejects.toThrow(new RegExp(fragment, 'i'));
  });

  it("ignora '' y null en lugar de tomarlos como 0", async () => {
    const svc = setup();
    const r = await svc.updateSettings('produccion', {
      defaultUtilityPercent: '',
      defaultDepositPercent: null,
      igvPercent: 20,
    } as never);
    expect(r).toMatchObject({
      defaultUtilityPercent: 30,
      defaultDepositPercent: 50,
      igvPercent: 20,
    });
  });

  it('acepta los límites 0 y 100', async () => {
    const svc = setup();
    const r = await svc.updateSettings('produccion', {
      defaultUtilityPercent: 0,
      defaultDepositPercent: 100,
    });
    expect(r).toMatchObject({
      defaultUtilityPercent: 0,
      defaultDepositPercent: 100,
    });
  });
});

describe('ProduccionConfigOperationsService — catálogos', () => {
  it('categorías de material guardan appliesWaste', async () => {
    const svc = setup();
    const rows = await svc.replaceMaterialCategories('produccion', {
      categories: [
        {
          code: 'tableros',
          label: 'Tableros',
          sortOrder: 0,
          isActive: true,
          appliesWaste: true,
        },
        { code: 'herrajes', label: 'Herrajes', sortOrder: 1, isActive: true },
      ],
    });
    expect(rows.map((r: { appliesWaste?: boolean }) => r.appliesWaste)).toEqual(
      [true, false],
    );
  });

  it('appliesWaste ausente conserva el valor actual o el default por código', async () => {
    const svc = setup();
    await svc.replaceMaterialCategories('produccion', {
      categories: [
        {
          code: 'custom',
          label: 'Custom',
          sortOrder: 0,
          isActive: true,
          appliesWaste: true,
        },
      ],
    });
    const rows = await svc.replaceMaterialCategories('produccion', {
      categories: [
        { code: 'custom', label: 'Custom', sortOrder: 0, isActive: true },
        { code: 'tableros', label: 'Tableros', sortOrder: 1, isActive: true },
        { code: 'herrajes', label: 'Herrajes', sortOrder: 2, isActive: true },
      ],
    });
    expect(rows.map((r: { appliesWaste?: boolean }) => r.appliesWaste)).toEqual(
      [true, true, false],
    );
  });

  it('tipos de documento y métodos de pago: bootstrap y reemplazo', async () => {
    const svc = setup();
    await svc.replaceDocumentTypes('produccion', {
      documentTypes: [
        { code: 'plano', label: 'Plano', sortOrder: 0, isActive: true },
      ],
    });
    await svc.replacePaymentMethods('produccion', {
      paymentMethods: [
        {
          code: 'yape_plin',
          label: 'Yape / Plin',
          sortOrder: 0,
          isActive: true,
        },
      ],
    });
    const boot = await svc.bootstrap('produccion');
    expect(boot.documentTypes).toHaveLength(1);
    expect(boot.paymentMethods).toHaveLength(1);
    expect(boot.paymentMethods[0]).toMatchObject({
      code: 'yape_plin',
      label: 'Yape / Plin',
    });
  });

  it('rechaza listas vacías o filas sin código/etiqueta', async () => {
    const svc = setup();
    await expect(
      svc.replaceDocumentTypes('produccion', { documentTypes: [] }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      svc.replacePaymentMethods('produccion', {
        paymentMethods: [
          { code: ' ', label: 'x', sortOrder: 0, isActive: true },
        ],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rechaza códigos duplicados', async () => {
    const svc = setup();
    await expect(
      svc.replacePaymentMethods('produccion', {
        paymentMethods: [
          { code: 'a', label: 'A', sortOrder: 0, isActive: true },
          { code: 'A', label: 'B', sortOrder: 1, isActive: true },
        ],
      }),
    ).rejects.toThrow(/repetid/i);
  });
});

describe('ProduccionConfigOperationsService — moneda base bloqueada (B3)', () => {
  it('con movimientos/cotizaciones/pedidos/OT cambiar la moneda base → 409', async () => {
    const svc = setup({ dependents: true });
    await expect(
      svc.updateSettings('produccion', { baseCurrency: 'USD' }),
    ).rejects.toThrow(
      new ConflictException(
        'La moneda base no se puede cambiar cuando ya hay movimientos, cotizaciones, pedidos u OT',
      ),
    );
    const { baseCurrencyLocked } = await svc.bootstrap('produccion');
    expect(baseCurrencyLocked).toBe(true);
  });

  it('reenviar la misma moneda base u otros campos sigue permitido', async () => {
    const svc = setup({ dependents: true });
    const res = await svc.updateSettings('produccion', {
      baseCurrency: 'PEN',
      igvPercent: 10,
    });
    expect(res).toMatchObject({ baseCurrency: 'PEN', igvPercent: 10 });
  });

  it('sin datos dependientes la moneda base se puede cambiar', async () => {
    const svc = setup();
    const res = await svc.updateSettings('produccion', { baseCurrency: 'USD' });
    expect(res.baseCurrency).toBe('USD');
    expect((await svc.bootstrap('produccion')).baseCurrencyLocked).toBe(false);
  });
});
