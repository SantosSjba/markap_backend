import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { ApplicationRepository } from '../../../../identity/domain/repositories/application.repository';
import type { ProduccionConfigRepository } from '../../../domain/repositories/produccion-config.repository';
import type {
  FurnitureCostingInputs,
  ProduccionFurnitureCostingRepository,
} from '../../../domain/repositories/produccion-furniture-costing.repository';
import type {
  ProduccionCustomFurnitureWrite,
  ProduccionOrderFromQuotationInput,
  ProduccionQuotationAcceptInput,
  ProduccionQuotationHeaderWrite,
  ProduccionQuotationLineRecord,
  ProduccionQuotationLineWrite,
  ProduccionQuotationListQuery,
  ProduccionQuotationRecord,
  ProduccionQuotationVersionInput,
} from '../../../domain/repositories/produccion-sales.repository';
import {
  addDaysToIsoDate,
  limaTodayIso,
} from '../../../domain/sales/quotation-rules';
import type { ProduccionOrdersSupport } from './produccion-orders.support';
import { ProduccionQuotationsSupport } from './produccion-quotations.support';
import {
  AcceptProduccionQuotationUseCase,
  AddProduccionQuotationLineUseCase,
  CreateProduccionQuotationUseCase,
  DeleteProduccionQuotationLineUseCase,
  CreateProduccionQuotationVersionUseCase,
  GetProduccionQuotationByIdUseCase,
  GetProduccionQuotationVersionsUseCase,
  ListProduccionQuotationsUseCase,
  RejectProduccionQuotationUseCase,
  UpdateProduccionQuotationLineUseCase,
  UpdateProduccionQuotationUseCase,
} from './produccion-quotations.use-cases';

const YEAR = Number(limaTodayIso().slice(0, 4));
const NOT_DRAFT =
  'Solo se puede editar una cotización en borrador; crea una nueva versión';
const RATE = 'Indica el tipo de cambio de la cotización';

type FakeFurniture = {
  id: string;
  code: string;
  name: string;
  isCustom: boolean;
  originQuotationId: string | null;
  customClientName: string | null;
  referencePriceCurrency: string;
  category: string;
  widthCm: number | null;
  depthCm: number | null;
  heightCm: number | null;
  bom: { materialName: string; quantity: number; unitCost: number }[];
  labor: { hours: number; hourlyRate: number }[];
  extras: { amount: number }[];
};

function header(
  over: Partial<ProduccionQuotationRecord> = {},
): ProduccionQuotationRecord {
  return {
    id: 'q1',
    applicationId: 'app1',
    code: `COT-${YEAR}-QUISPE-0001`,
    legacyCode: null,
    status: 'DRAFT',
    clientId: 'c1',
    clientName: 'Juan Quispe Mamani',
    validUntil: `${addDaysToIsoDate(limaTodayIso(), 10)}T00:00:00.000Z`,
    sentAt: null,
    acceptedAt: null,
    rejectedAt: null,
    rejectionReason: null,
    notes: null,
    currency: 'PEN',
    exchangeRate: null,
    discountAmount: 0,
    igvEnabled: true,
    igvPercent: 18,
    depositPercent: 50,
    leadTimeDays: 20,
    deliveryTerms: null,
    version: 1,
    parentQuotationId: null,
    parentQuotationCode: null,
    orderId: null,
    orderCode: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    lines: [],
    ...over,
  };
}

class FakeQuotationRepo {
  quotations = new Map<string, ProduccionQuotationRecord>();
  furniture = new Map<string, FakeFurniture>();
  orders: (ProduccionOrderFromQuotationInput & { id: string })[] = [];
  lastList?: ProduccionQuotationListQuery;
  private seq = 0;

  id(prefix: string) {
    this.seq += 1;
    return `${prefix}${this.seq}`;
  }

  put(q: ProduccionQuotationRecord) {
    this.quotations.set(q.id, q);
    return q;
  }

  list(query: ProduccionQuotationListQuery) {
    this.lastList = query;
    let rows = [...this.quotations.values()];
    if (query.furnitureId)
      rows = rows.filter((q) =>
        q.lines.some((l) => l.furnitureId === query.furnitureId),
      );
    return Promise.resolve({ data: rows, total: rows.length });
  }
  findRecord(id: string) {
    const q = this.quotations.get(id);
    return Promise.resolve(q ? structuredClone(q) : null);
  }
  findRecords(ids: string[]) {
    return Promise.resolve(
      ids.flatMap((id) => {
        const q = this.quotations.get(id);
        return q ? [structuredClone(q)] : [];
      }),
    );
  }
  findClient(_app: string, id: string) {
    return Promise.resolve(
      id === 'c1'
        ? {
            id: 'c1',
            fullName: 'Juan Quispe Mamani',
            documentNumber: '44556677',
            legalRepresentativeName: null,
          }
        : null,
    );
  }
  findFurniture(_app: string, id: string) {
    const f = this.furniture.get(id);
    return Promise.resolve(
      f
        ? {
            id: f.id,
            code: f.code,
            name: f.name,
            isCustom: f.isCustom,
            widthCm: f.widthCm,
            depthCm: f.depthCm,
            heightCm: f.heightCm,
          }
        : null,
    );
  }
  quotationCodeExists(_a: string, code: string) {
    return Promise.resolve(
      [...this.quotations.values()].some((q) => q.code === code),
    );
  }
  furnitureCodeExists(_a: string, code: string) {
    return Promise.resolve(
      [...this.furniture.values()].some((f) => f.code === code),
    );
  }
  orderCodeExists(_a: string, code: string) {
    return Promise.resolve(this.orders.some((o) => o.code === code));
  }
  create(
    applicationId: string,
    data: ProduccionQuotationHeaderWrite & { code: string },
  ) {
    const id = this.id('q');
    this.put(header({ ...data, id, applicationId, lines: [] }));
    return Promise.resolve(id);
  }
  updateHeader(id: string, patch: Partial<ProduccionQuotationHeaderWrite>) {
    const q = this.quotations.get(id)!;
    Object.assign(q, patch);
    return Promise.resolve();
  }
  addLine(
    quotationId: string,
    line: ProduccionQuotationLineWrite,
    custom?: ProduccionCustomFurnitureWrite,
  ) {
    const q = this.quotations.get(quotationId)!;
    let furnitureId = line.furnitureId!;
    if (custom) {
      furnitureId = this.id('f');
      this.furniture.set(furnitureId, {
        id: furnitureId,
        code: custom.code,
        name: custom.name,
        isCustom: true,
        originQuotationId: quotationId,
        customClientName: custom.customClientName,
        referencePriceCurrency: custom.referencePriceCurrency,
        category: custom.category,
        widthCm: custom.widthCm ?? null,
        depthCm: custom.depthCm ?? null,
        heightCm: custom.heightCm ?? null,
        bom: [],
        labor: [],
        extras: [],
      });
    }
    const f = this.furniture.get(furnitureId)!;
    const rec: ProduccionQuotationLineRecord = {
      id: this.id('l'),
      kind: line.kind,
      furnitureId,
      furnitureCode: f.code,
      furnitureName: f.name,
      furnitureIsCustom: f.isCustom,
      description: line.description,
      dimensionsText: line.dimensionsText,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discountPercent: line.discountPercent,
      utilityPercent: line.utilityPercent,
      notes: line.notes,
      sortOrder: line.sortOrder,
      estMaterialsUnitCost: null,
      estLaborUnitCost: null,
      estExtrasUnitCost: null,
      estimatedUnitCost: null,
      estimateBackfilled: false,
    };
    q.lines.push(rec);
    return Promise.resolve(rec.id);
  }
  updateLine(
    quotationId: string,
    lineId: string,
    patch: Partial<ProduccionQuotationLineWrite>,
  ) {
    const l = this.quotations
      .get(quotationId)!
      .lines.find((x) => x.id === lineId)!;
    Object.assign(l, patch);
    return Promise.resolve();
  }
  deleteLine() {
    return Promise.resolve();
  }
  reorderLines() {
    return Promise.resolve();
  }
  markSent() {
    return Promise.resolve();
  }
  reject(id: string, data: { rejectedAt: Date; reason: string }) {
    const q = this.quotations.get(id)!;
    q.status = 'REJECTED';
    q.rejectionReason = data.reason;
    return Promise.resolve();
  }
  accept(id: string, input: ProduccionQuotationAcceptInput) {
    const q = this.quotations.get(id)!;
    q.status = 'ACCEPTED';
    q.acceptedAt = input.acceptedAt.toISOString();
    for (const e of input.estimates) {
      const l = q.lines.find((x) => x.id === e.lineId)!;
      l.estMaterialsUnitCost = e.materials;
      l.estLaborUnitCost = e.labor;
      l.estExtrasUnitCost = e.extras;
      l.estimatedUnitCost = e.total;
      l.estimateBackfilled = false;
    }
    for (const sid of input.supersede?.ids ?? []) {
      const other = this.quotations.get(sid)!;
      if (other.status === 'DRAFT' || other.status === 'SENT') {
        other.status = 'REJECTED';
        other.rejectionReason = input.supersede!.reason;
      }
    }
    let orderId: string | null = null;
    if (input.order) {
      orderId = this.id('o');
      this.orders.push({ ...input.order, id: orderId });
      q.orderId = orderId;
      q.orderCode = input.order.code;
    }
    return Promise.resolve({ orderId });
  }
  findVersionChain(id: string) {
    const all = [...this.quotations.values()];
    const rootOf = (q: ProduccionQuotationRecord): string => {
      let cur = q;
      while (
        cur.parentQuotationId &&
        this.quotations.has(cur.parentQuotationId)
      )
        cur = this.quotations.get(cur.parentQuotationId)!;
      return cur.id;
    };
    const root = rootOf(this.quotations.get(id)!);
    return Promise.resolve(
      all
        .filter((q) => rootOf(q) === root)
        .map((q) => ({ id: q.id, code: q.code, status: q.status })),
    );
  }
  createOrder(order: ProduccionOrderFromQuotationInput) {
    const id = this.id('o');
    this.orders.push({ ...order, id });
    return Promise.resolve(id);
  }
  createVersion(sourceId: string, input: ProduccionQuotationVersionInput) {
    const src = this.quotations.get(sourceId)!;
    const id = this.id('q');
    const clones = new Map<string, string>();
    for (const c of input.customClones) {
      const from = this.furniture.get(c.sourceFurnitureId)!;
      const cloneId = this.id('f');
      this.furniture.set(cloneId, {
        ...structuredClone(from),
        id: cloneId,
        code: c.code,
        originQuotationId: id,
      });
      clones.set(c.sourceFurnitureId, cloneId);
    }
    this.put(
      header({
        ...input.header,
        id,
        code: input.code,
        version: input.version,
        parentQuotationId: sourceId,
        lines: src.lines.map((l) => {
          const fid = clones.get(l.furnitureId) ?? l.furnitureId;
          return {
            ...structuredClone(l),
            id: this.id('l'),
            furnitureId: fid,
            furnitureCode: this.furniture.get(fid)!.code,
            estMaterialsUnitCost: null,
            estLaborUnitCost: null,
            estExtrasUnitCost: null,
            estimatedUnitCost: null,
          };
        }),
      }),
    );
    return Promise.resolve(id);
  }
  delete() {
    return Promise.resolve();
  }
}

function costingFor(repo: FakeQuotationRepo) {
  return {
    getCostingInputs: (
      furnitureId: string,
    ): Promise<FurnitureCostingInputs> => {
      const f = repo.furniture.get(furnitureId)!;
      return Promise.resolve({
        furnitureId,
        settings: {
          baseCurrency: 'PEN',
          defaultUtilityPercent: 30,
          woodWastePercent: 10,
        },
        bom: f.bom.map((b, i) => ({
          id: `b${i}`,
          materialId: null,
          materialName: b.materialName,
          unit: 'und',
          quantity: b.quantity,
          wastePercent: null,
          unitCost: b.unitCost,
          material: null,
        })),
        labor: f.labor,
        extras: f.extras,
      });
    },
  } as unknown as ProduccionFurnitureCostingRepository;
}

function setup(opts: { baseCurrency?: string } = {}) {
  const repo = new FakeQuotationRepo();
  const applications = {
    findBySlug: () => Promise.resolve({ id: 'app1' }),
  } as unknown as ApplicationRepository;
  const series: Record<string, number> = {};
  const config = {
    ensureDefaults: () => Promise.resolve(),
    getSettings: () =>
      Promise.resolve({
        igvPercent: 18,
        woodWastePercent: 10,
        quotationValidDays: 15,
        baseCurrency: opts.baseCurrency ?? 'PEN',
        defaultQuoteCurrency: 'PEN',
        defaultUtilityPercent: 30,
        defaultDepositPercent: 50,
        defaultLeadTimeDays: 20,
        pricesIncludeIgv: false,
      }),
    listNumberingSeries: () =>
      Promise.resolve([
        { seriesKey: 'QUOTATION', prefix: 'COT' },
        { seriesKey: 'ORDER', prefix: 'PED' },
        { seriesKey: 'FURNITURE', prefix: 'MUE' },
      ]),
    allocateNextNumber: (_a: string, key: string) => {
      series[key] = (series[key] ?? 0) + 1;
      return Promise.resolve(series[key]);
    },
  } as unknown as ProduccionConfigRepository;
  const orders = {
    detailById: (id: string) => Promise.resolve({ id, code: 'order' }),
  } as unknown as ProduccionOrdersSupport;
  const support = new ProduccionQuotationsSupport(
    repo,
    costingFor(repo),
    applications,
    config,
    orders,
  );
  // Mueble de catálogo con costo 350 / 130 / 20 = 500.
  repo.furniture.set('cat1', {
    id: 'cat1',
    code: 'MUE-COMEDOR-0001',
    name: 'Mesa comedor',
    isCustom: false,
    originQuotationId: null,
    customClientName: null,
    referencePriceCurrency: 'PEN',
    category: 'comedor',
    widthCm: 180,
    depthCm: 90,
    heightCm: 75,
    bom: [{ materialName: 'Tablero', quantity: 1, unitCost: 350 }],
    labor: [{ hours: 10, hourlyRate: 13 }],
    extras: [{ amount: 20 }],
  });
  return { repo, support, series };
}

function catalogLine(over: Partial<ProduccionQuotationLineRecord> = {}) {
  return {
    id: 'l1',
    kind: 'CATALOG' as const,
    furnitureId: 'cat1',
    furnitureCode: 'MUE-COMEDOR-0001',
    furnitureName: 'Mesa comedor',
    furnitureIsCustom: false,
    description: 'Mesa comedor',
    dimensionsText: '180×90×75 cm',
    quantity: 2,
    unitPrice: 1000,
    discountPercent: null,
    utilityPercent: null,
    notes: null,
    sortOrder: 0,
    estMaterialsUnitCost: null,
    estLaborUnitCost: null,
    estExtrasUnitCost: null,
    estimatedUnitCost: null,
    estimateBackfilled: false,
    ...over,
  };
}

describe('Cotizaciones de Producción', () => {
  it('crea con defaults de configuración y código COT-<año>-<APELLIDO>-nnnn', async () => {
    const s = setup();
    const res = await new CreateProduccionQuotationUseCase(s.support).execute(
      'produccion',
      { clientId: 'c1' },
    );
    expect(res.code).toBe(`COT-${YEAR}-QUISPE-0001`);
    expect(res).toMatchObject({
      currency: 'PEN',
      exchangeRate: null,
      igvEnabled: true,
      igvPercent: 18,
      depositPercent: 50,
      leadTimeDays: 20,
      discountAmount: 0,
      status: 'DRAFT',
    });
    expect(res.validUntil?.slice(0, 10)).toBe(
      addDaysToIsoDate(limaTodayIso(), 15),
    );
  });

  it('moneda distinta de la base sin tipo de cambio responde 400', async () => {
    const s = setup();
    const uc = new CreateProduccionQuotationUseCase(s.support);
    await expect(
      uc.execute('produccion', { clientId: 'c1', currency: 'USD' }),
    ).rejects.toThrow(RATE);
    await expect(
      uc.execute('produccion', { clientId: 'c1', currency: 'USD' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    const ok = await uc.execute('produccion', {
      clientId: 'c1',
      currency: 'USD',
      exchangeRate: 3.75,
    });
    expect(ok).toMatchObject({ currency: 'USD', exchangeRate: 3.75 });
  });

  it('línea CUSTOM crea ficha privada isCustom con originQuotationId y código MED', async () => {
    const s = setup();
    s.repo.put(header());
    const res = await new AddProduccionQuotationLineUseCase(s.support).execute(
      'q1',
      'produccion',
      {
        kind: 'CUSTOM',
        quantity: 1,
        unitPrice: 2500,
        custom: { name: 'Ropero a medida', category: 'dormitorio' },
      },
    );
    const line = res.lines[0];
    const f = s.repo.furniture.get(line.furnitureId)!;
    expect(f).toMatchObject({
      isCustom: true,
      originQuotationId: 'q1',
      customClientName: 'Juan Quispe Mamani',
      referencePriceCurrency: 'PEN',
    });
    expect(f.code).toBe(`MED-${YEAR}-QUISPE-0001`);
    expect(line).toMatchObject({
      kind: 'CUSTOM',
      description: 'Ropero a medida',
      utilityPercent: 30,
      furnitureCode: f.code,
    });
  });

  it('línea CATALOG exige mueble de catálogo y copia nombre y medidas', async () => {
    const s = setup();
    s.repo.put(header());
    const uc = new AddProduccionQuotationLineUseCase(s.support);
    const res = await uc.execute('q1', 'produccion', {
      kind: 'CATALOG',
      furnitureId: 'cat1',
      quantity: 2,
      unitPrice: 1000,
    });
    expect(res.lines[0]).toMatchObject({
      description: 'Mesa comedor',
      dimensionsText: '180×90×75 cm',
      estimatedUnitCost: 500,
      isEstimateFrozen: false,
      suggestedUnitPrice: 650,
      lineSubtotal: 2000,
    });
    expect(res.estimatedMargin).toBe(1000);
    await expect(
      uc.execute('q1', 'produccion', {
        kind: 'CATALOG',
        quantity: 1,
        unitPrice: 1,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('editar una cotización que no está en DRAFT devuelve 409', async () => {
    const s = setup();
    s.repo.put(header({ status: 'SENT', lines: [catalogLine()] }));
    await expect(
      new UpdateProduccionQuotationUseCase(s.support).execute(
        'q1',
        'produccion',
        { notes: 'x' },
      ),
    ).rejects.toThrow(new ConflictException(NOT_DRAFT));
    await expect(
      new AddProduccionQuotationLineUseCase(s.support).execute(
        'q1',
        'produccion',
        { kind: 'CATALOG', furnitureId: 'cat1', quantity: 1, unitPrice: 1 },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      new UpdateProduccionQuotationLineUseCase(s.support).execute(
        'q1',
        'l1',
        'produccion',
        { quantity: 3 },
      ),
    ).rejects.toThrow(NOT_DRAFT);
  });

  it('aceptar congela est* (350/130/20 → 500) y con createOrder los copia al pedido', async () => {
    const s = setup();
    s.repo.put(
      header({
        status: 'SENT',
        discountAmount: 100,
        leadTimeDays: 30,
        lines: [catalogLine()],
      }),
    );
    const res = await new AcceptProduccionQuotationUseCase(s.support).execute(
      'q1',
      'produccion',
      { createOrder: true },
    );
    expect(res.quotation.status).toBe('ACCEPTED');
    expect(res.quotation.lines[0]).toMatchObject({
      estMaterialsUnitCost: 350,
      estLaborUnitCost: 130,
      estExtrasUnitCost: 20,
      estimatedUnitCost: 500,
      isEstimateFrozen: true,
    });
    // Editar el costeo después no cambia el estimado congelado.
    s.repo.furniture.get('cat1')!.extras = [{ amount: 999 }];
    const again = await new GetProduccionQuotationByIdUseCase(
      s.support,
    ).execute('q1', 'produccion');
    expect(again.lines[0].estimatedUnitCost).toBe(500);

    expect(s.repo.orders).toHaveLength(1);
    const order = s.repo.orders[0];
    expect(order.code).toBe(`PED-${YEAR}-QUISPE-0001`);
    expect(order).toMatchObject({
      quotationId: 'q1',
      currency: 'PEN',
      discountAmount: 100,
      igvEnabled: true,
      igvPercent: 18,
      depositPercent: 50,
      promisedDeliveryAt: addDaysToIsoDate(limaTodayIso(), 30),
    });
    expect(order.lines[0]).toMatchObject({
      kind: 'CATALOG',
      description: 'Mesa comedor',
      quantity: 2,
      unitPrice: 1000,
      estMaterialsUnitCost: 350,
      estLaborUnitCost: 130,
      estExtrasUnitCost: 20,
      estimatedUnitCost: 500,
      estimateBackfilled: false,
    });
    expect(res.order).toBeDefined();
  });

  it('aceptar sin createOrder no crea pedido', async () => {
    const s = setup();
    s.repo.put(header({ status: 'SENT', lines: [catalogLine()] }));
    const res = await new AcceptProduccionQuotationUseCase(s.support).execute(
      'q1',
      'produccion',
      {},
    );
    expect(res.order).toBeUndefined();
    expect(s.repo.orders).toHaveLength(0);
  });

  it('SENT vencida se muestra EXPIRED y aceptar responde 409', async () => {
    const s = setup();
    s.repo.put(
      header({
        status: 'SENT',
        validUntil: `${addDaysToIsoDate(limaTodayIso(), -1)}T00:00:00.000Z`,
        lines: [catalogLine()],
      }),
    );
    const detail = await new GetProduccionQuotationByIdUseCase(
      s.support,
    ).execute('q1', 'produccion');
    expect(detail.status).toBe('EXPIRED');
    expect(detail.isExpired).toBe(true);
    await expect(
      new AcceptProduccionQuotationUseCase(s.support).execute(
        'q1',
        'produccion',
        {},
      ),
    ).rejects.toThrow(/nueva versión/);
    await expect(
      new AcceptProduccionQuotationUseCase(s.support).execute(
        'q1',
        'produccion',
        {},
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('aceptar en moneda distinta sin tipo de cambio responde 400', async () => {
    const s = setup();
    s.repo.put(
      header({
        status: 'SENT',
        currency: 'USD',
        exchangeRate: null,
        lines: [catalogLine()],
      }),
    );
    await expect(
      new AcceptProduccionQuotationUseCase(s.support).execute(
        'q1',
        'produccion',
        {},
      ),
    ).rejects.toThrow(RATE);
    const detail = await new GetProduccionQuotationByIdUseCase(
      s.support,
    ).execute('q1', 'produccion');
    expect(detail.lines[0].suggestedUnitPrice).toBeNull();
  });

  it('rechazar sin motivo responde 400', async () => {
    const s = setup();
    s.repo.put(header({ status: 'SENT', lines: [catalogLine()] }));
    const uc = new RejectProduccionQuotationUseCase(s.support);
    await expect(
      uc.execute('q1', 'produccion', { reason: '  ' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      uc.execute('q1', 'produccion', { reason: 'ok' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    const res = await uc.execute('q1', 'produccion', {
      reason: 'Precio alto',
    });
    expect(res.status).toBe('REJECTED');
    expect(res.rejectionReason).toBe('Precio alto');
  });

  it('new-version crea -V2 y clona la ficha a medida (otro id, misma BOM)', async () => {
    const s = setup();
    s.repo.put(header({ status: 'DRAFT' }));
    await new AddProduccionQuotationLineUseCase(s.support).execute(
      'q1',
      'produccion',
      {
        kind: 'CUSTOM',
        quantity: 1,
        unitPrice: 2500,
        custom: { name: 'Ropero', category: 'dormitorio' },
      },
    );
    const original = s.repo.quotations.get('q1')!;
    const customId = original.lines[0].furnitureId;
    s.repo.furniture.get(customId)!.bom = [
      { materialName: 'Melamina', quantity: 3, unitCost: 120 },
    ];
    original.status = 'REJECTED';

    const v2 = await new CreateProduccionQuotationVersionUseCase(
      s.support,
    ).execute('q1', 'produccion');
    expect(v2.code).toBe(`COT-${YEAR}-QUISPE-0001-V2`);
    expect(v2).toMatchObject({
      version: 2,
      parentQuotationId: 'q1',
      status: 'DRAFT',
    });
    const cloneId = v2.lines[0].furnitureId;
    expect(cloneId).not.toBe(customId);
    const clone = s.repo.furniture.get(cloneId)!;
    expect(clone.bom).toEqual(s.repo.furniture.get(customId)!.bom);
    expect(clone.originQuotationId).toBe(v2.id);
    expect(clone.code).toBe(`MED-${YEAR}-QUISPE-0002`);
    expect(s.repo.quotations.get('q1')!.status).toBe('REJECTED');

    s.repo.quotations.get(v2.id)!.status = 'SENT';
    const v3 = await new CreateProduccionQuotationVersionUseCase(
      s.support,
    ).execute(v2.id, 'produccion');
    expect(v3.code).toBe(`COT-${YEAR}-QUISPE-0001-V3`);
  });

  it('versions devuelve la cadena completa (raíz + descendientes) ordenada por versión', async () => {
    const s = setup();
    s.repo.put(
      header({
        status: 'REJECTED',
        lines: [catalogLine({ quantity: 1, unitPrice: 1000 })],
      }),
    );
    s.repo.put(
      header({
        id: 'q2',
        code: 'COT-X-0001-V2',
        version: 2,
        parentQuotationId: 'q1',
        status: 'SENT',
        validUntil: '2099-01-01',
        lines: [catalogLine({ quantity: 1, unitPrice: 1200 })],
      }),
    );
    s.repo.put(
      header({
        id: 'q3',
        code: 'COT-X-0001-V3',
        version: 3,
        parentQuotationId: 'q2',
        status: 'DRAFT',
        lines: [],
      }),
    );
    s.repo.put(header({ id: 'q9', code: 'OTRA', parentQuotationId: null }));
    const r = await new GetProduccionQuotationVersionsUseCase(
      s.support,
    ).execute('q2', 'produccion');
    expect(
      r.map((v) => [v.id, v.version, v.status, v.total, v.isCurrent]),
    ).toEqual([
      ['q1', 1, 'REJECTED', 1180, false],
      ['q2', 2, 'SENT', 1416, true],
      ['q3', 3, 'DRAFT', 0, false],
    ]);
    expect(Object.keys(r[0]).sort()).toEqual(
      [
        'code',
        'createdAt',
        'currency',
        'id',
        'isCurrent',
        'parentQuotationId',
        'status',
        'total',
        'version',
      ].sort(),
    );
    await expect(
      new GetProduccionQuotationVersionsUseCase(s.support).execute(
        'nope',
        'produccion',
      ),
    ).rejects.toThrow('Cotización no encontrada');
  });

  it('new-version desde ACCEPTED responde 409', async () => {
    const s = setup();
    s.repo.put(header({ status: 'ACCEPTED' }));
    await expect(
      new CreateProduccionQuotationVersionUseCase(s.support).execute(
        'q1',
        'produccion',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('lista filtra por furnitureId y status EXPIRED virtual', async () => {
    const s = setup();
    s.repo.put(header({ id: 'q1', lines: [catalogLine()] }));
    s.repo.put(header({ id: 'q2', code: 'COT-X', lines: [] }));
    const uc = new ListProduccionQuotationsUseCase(s.support);
    const res = await uc.execute({
      applicationSlug: 'produccion',
      page: 1,
      limit: 20,
      furnitureId: 'cat1',
    });
    expect(res.data.map((r) => r.id)).toEqual(['q1']);
    expect(res.data[0]).toMatchObject({
      linesCount: 1,
      total: 2360,
      currency: 'PEN',
      version: 1,
      isExpired: false,
    });
    expect(s.repo.lastList?.furnitureId).toBe('cat1');

    await uc.execute({
      applicationSlug: 'produccion',
      page: 1,
      limit: 20,
      status: 'EXPIRED',
    });
    expect(s.repo.lastList).toMatchObject({
      status: 'SENT',
      expiry: 'expired',
      todayIso: limaTodayIso(),
    });
  });

  it('aceptar una versión rechaza las otras versiones abiertas de la cadena', async () => {
    const s = setup();
    s.repo.put(header({ id: 'q1', status: 'SENT' }));
    s.repo.put(
      header({
        id: 'q2',
        code: `COT-${YEAR}-QUISPE-0001-V2`,
        version: 2,
        parentQuotationId: 'q1',
        status: 'SENT',
        lines: [catalogLine()],
      }),
    );
    s.repo.put(
      header({
        id: 'q3',
        code: `COT-${YEAR}-QUISPE-0001-V3`,
        version: 3,
        parentQuotationId: 'q2',
        status: 'DRAFT',
      }),
    );
    s.repo.put(
      header({
        id: 'q4',
        code: 'COT-OTRA',
        status: 'REJECTED',
        rejectionReason: 'Caro',
      }),
    );
    s.repo.put(header({ id: 'q5', code: 'COT-AJENA', status: 'SENT' }));
    await new AcceptProduccionQuotationUseCase(s.support).execute(
      'q2',
      'produccion',
      {},
    );
    const reason = `Reemplazada por COT-${YEAR}-QUISPE-0001-V2`;
    expect(s.repo.quotations.get('q2')!.status).toBe('ACCEPTED');
    expect(s.repo.quotations.get('q1')).toMatchObject({
      status: 'REJECTED',
      rejectionReason: reason,
    });
    expect(s.repo.quotations.get('q3')).toMatchObject({
      status: 'REJECTED',
      rejectionReason: reason,
    });
    expect(s.repo.quotations.get('q4')!.rejectionReason).toBe('Caro');
    expect(s.repo.quotations.get('q5')!.status).toBe('SENT');
  });

  it('línea inexistente responde 404 y PATCH sin vigencia responde 400', async () => {
    const s = setup();
    s.repo.put(header({ lines: [catalogLine()] }));
    await expect(
      new UpdateProduccionQuotationLineUseCase(s.support).execute(
        'q1',
        'nope',
        'produccion',
        { quantity: 1 },
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      new DeleteProduccionQuotationLineUseCase(s.support).execute(
        'q1',
        'nope',
        'produccion',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    for (const validUntil of [null, '', '  ']) {
      await expect(
        new UpdateProduccionQuotationUseCase(s.support).execute(
          'q1',
          'produccion',
          { validUntil },
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
  });

  it('el margen estimado usa el subtotal sin redondear', async () => {
    const s = setup();
    s.repo.put(
      header({
        currency: 'USD',
        exchangeRate: 10,
        lines: [
          catalogLine({
            quantity: 3,
            unitPrice: 33.333,
            estimatedUnitCost: 10,
            estMaterialsUnitCost: 10,
            estLaborUnitCost: 0,
            estExtrasUnitCost: 0,
          }),
        ],
      }),
    );
    const d = await new GetProduccionQuotationByIdUseCase(s.support).execute(
      'q1',
      'produccion',
    );
    expect(d.totals.subtotal).toBe(100);
    // 99.999 × 10 − 3 × 10 = 969.99 (con subtotal redondeado daría 970)
    expect(d.estimatedMargin).toBe(969.99);
  });
});

async function rejectWith(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return e as Error;
  }
  throw new Error('se esperaba un error');
}

describe('Correcciones de revisión final (cotización)', () => {
  it('(B5) descuento de cabecera mayor que el subtotal bruto de líneas → 400', async () => {
    const s = setup();
    // 2 × 1000 con 10 % de descuento de línea = 1800
    s.repo.put(header({ lines: [catalogLine({ discountPercent: 10 })] }));
    const uc = new UpdateProduccionQuotationUseCase(s.support);
    const err = await rejectWith(
      uc.execute('q1', 'produccion', { discountAmount: 1800.5 }),
    );
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.message).toBe(
      'El descuento no puede superar el subtotal de las líneas',
    );
    const ok = await uc.execute('q1', 'produccion', { discountAmount: 1800 });
    expect(ok.discountAmount).toBe(1800);
    await expect(
      new CreateProduccionQuotationUseCase(s.support).execute('produccion', {
        clientId: 'c1',
        discountAmount: 50,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
