import { BadRequestException } from '@nestjs/common';
import type { ApplicationRepository } from '../../../../identity/domain/repositories/application.repository';
import type { ProduccionConfigRepository } from '../../../domain/repositories/produccion-config.repository';
import type {
  CreateProduccionPurchaseOrderInput,
  ProduccionPurchaseOrderDetail,
  ProduccionPurchaseOrderRepository,
  UpdateProduccionPurchaseOrderPayload,
} from '../../../domain/repositories/produccion-purchase-order.repository';
import type { ProduccionSupplierRepository } from '../../../domain/repositories/produccion-supplier.repository';
import {
  CreateProduccionPurchaseOrderUseCase,
  UpdateProduccionPurchaseOrderUseCase,
} from './produccion-purchase-orders.use-cases';

const RATE_MSG = 'Indica el tipo de cambio de la orden de compra';

function po(
  over: Partial<ProduccionPurchaseOrderDetail> = {},
): ProduccionPurchaseOrderDetail {
  return {
    id: 'po1',
    code: 'OC-2026-MADERERA-0001',
    status: 'DRAFT',
    supplierId: 's1',
    supplierName: 'Maderera Lima SAC',
    supplierRuc: '20123456789',
    orderedAt: new Date().toISOString(),
    expectedAt: null,
    notes: null,
    lines: [],
    currency: 'PEN',
    exchangeRate: null,
    igvEnabled: true,
    igvPercent: 18,
    workOrderId: null,
    subtotal: 0,
    igv: 0,
    total: 0,
    totalAmount: 0,
    legacyCode: null,
    updatedAt: new Date().toISOString(),
    ...over,
  };
}

class FakePoRepo {
  current = po();
  created?: CreateProduccionPurchaseOrderInput;
  updated?: UpdateProduccionPurchaseOrderPayload;
  takenCodes = new Set<string>();
  invalid = false;
  validateCreate() {
    return this.invalid
      ? Promise.reject(
          new BadRequestException('Uno o más materiales no son válidos'),
        )
      : Promise.resolve();
  }
  codeExists(_a: string, code: string) {
    return Promise.resolve(this.takenCodes.has(code));
  }
  create(_a: string, input: CreateProduccionPurchaseOrderInput) {
    this.created = input;
    return Promise.resolve(
      po({
        code: input.code,
        currency: input.currency,
        exchangeRate: input.exchangeRate,
      }),
    );
  }
  findById() {
    return Promise.resolve(this.current);
  }
  update(_id: string, payload: UpdateProduccionPurchaseOrderPayload) {
    this.updated = payload;
    return Promise.resolve(this.current);
  }
}

function setup(
  opts: { supplierCurrency?: string; baseCurrency?: string } = {},
) {
  const repo = new FakePoRepo();
  const applications = {
    findBySlug: () => Promise.resolve({ id: 'app1' }),
  } as unknown as ApplicationRepository;
  const suppliers = {
    findById: () =>
      Promise.resolve({
        id: 's1',
        companyName: 'Maderera Lima S.A.C.',
        defaultCurrency: opts.supplierCurrency ?? 'PEN',
      }),
  } as unknown as ProduccionSupplierRepository;
  let seq = 2;
  const allocate = { calls: 0 };
  const config = {
    getSettings: () =>
      Promise.resolve({ baseCurrency: opts.baseCurrency ?? 'PEN' }),
    listNumberingSeries: () =>
      Promise.resolve([{ seriesKey: 'PURCHASE_ORDER', prefix: 'OC' }]),
    allocateNextNumber: () => {
      allocate.calls++;
      return Promise.resolve(++seq);
    },
    ensureDefaults: () => Promise.resolve(),
  } as unknown as ProduccionConfigRepository;
  return { repo, applications, suppliers, config, allocate };
}

const lines = [{ materialId: 'm1', quantityOrdered: 5, unitPrice: 34.6667 }];

describe('CreateProduccionPurchaseOrderUseCase', () => {
  function uc(s: ReturnType<typeof setup>) {
    return new CreateProduccionPurchaseOrderUseCase(
      s.repo as unknown as ProduccionPurchaseOrderRepository,
      s.applications,
      s.suppliers,
      s.config,
    );
  }

  it('moneda distinta de la base sin tipo de cambio responde 400', async () => {
    const s = setup();
    const run = uc(s).execute('produccion', {
      supplierId: 's1',
      currency: 'USD',
      lines,
    });
    await expect(run).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      uc(s).execute('produccion', {
        supplierId: 's1',
        currency: 'USD',
        exchangeRate: 0,
        lines,
      }),
    ).rejects.toThrow(RATE_MSG);
    expect(s.repo.created).toBeUndefined();
  });

  it('hereda la moneda del proveedor y exige TC cuando difiere de la base', async () => {
    const s = setup({ supplierCurrency: 'USD' });
    await expect(
      uc(s).execute('produccion', { supplierId: 's1', lines }),
    ).rejects.toThrow(RATE_MSG);
    await uc(s).execute('produccion', {
      supplierId: 's1',
      exchangeRate: 3.75,
      lines,
    });
    expect(s.repo.created).toMatchObject({
      currency: 'USD',
      exchangeRate: 3.75,
      igvEnabled: true,
    });
  });

  it('en moneda base ignora el TC y genera OC-<año>-<PROVEEDOR>-nnnn', async () => {
    const s = setup();
    await uc(s).execute('produccion', {
      supplierId: 's1',
      exchangeRate: 3.7,
      igvEnabled: false,
      lines,
    });
    expect(s.repo.created).toMatchObject({
      currency: 'PEN',
      exchangeRate: null,
      igvEnabled: false,
    });
    expect(s.repo.created?.code).toBe(
      `OC-${new Date().getFullYear()}-MADERERA-0003`,
    );
  });

  it('una creación rechazada no consume correlativo', async () => {
    const s = setup();
    s.repo.invalid = true;
    await expect(
      uc(s).execute('produccion', { supplierId: 's1', lines }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(s.allocate.calls).toBe(0);
  });

  it('reintenta el correlativo si el código ya existe', async () => {
    const s = setup();
    s.repo.takenCodes.add(`OC-${new Date().getFullYear()}-MADERERA-0003`);
    await uc(s).execute('produccion', { supplierId: 's1', lines });
    expect(s.repo.created?.code).toBe(
      `OC-${new Date().getFullYear()}-MADERERA-0004`,
    );
  });
});

describe('UpdateProduccionPurchaseOrderUseCase', () => {
  function uc(s: ReturnType<typeof setup>) {
    return new UpdateProduccionPurchaseOrderUseCase(
      s.repo as unknown as ProduccionPurchaseOrderRepository,
      s.applications,
      s.config,
    );
  }

  it('cambiar a USD sin TC responde 400', async () => {
    const s = setup();
    await expect(
      uc(s).execute('po1', 'produccion', { currency: 'USD' }),
    ).rejects.toThrow(RATE_MSG);
    expect(s.repo.updated).toBeUndefined();
  });

  it('cambiar a USD con TC lo normaliza', async () => {
    const s = setup();
    await uc(s).execute('po1', 'produccion', {
      currency: 'USD',
      exchangeRate: 3.8,
    });
    expect(s.repo.updated).toMatchObject({
      currency: 'USD',
      exchangeRate: 3.8,
    });
  });

  it('editar solo notas no revalida moneda', async () => {
    const s = setup();
    s.repo.current = po({ currency: 'USD', exchangeRate: null });
    await uc(s).execute('po1', 'produccion', { notes: 'x' });
    expect(s.repo.updated).toEqual({ notes: 'x' });
  });

  it('volver a la moneda base descarta el TC', async () => {
    const s = setup();
    s.repo.current = po({ currency: 'USD', exchangeRate: 3.75 });
    await uc(s).execute('po1', 'produccion', { currency: 'PEN' });
    expect(s.repo.updated).toMatchObject({
      currency: 'PEN',
      exchangeRate: null,
    });
  });
});
