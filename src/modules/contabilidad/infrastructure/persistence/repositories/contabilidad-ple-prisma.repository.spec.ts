import type { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import type { PleRow } from '../../../domain/utils/contabilidad-ple-layouts.util';
import { ContabilidadPlePrismaRepository } from './contabilidad-ple-prisma.repository';

const ctx = {
  applicationId: 'app',
  periodId: 'nov',
  legalEntityId: 'le-1',
  year: 2026,
  month: 11,
  ruc: '20512345678',
  legalName: 'Markap SAC',
};

type Private = {
  inventoryRows(c: typeof ctx): Promise<PleRow[]>;
  cashRows(c: typeof ctx): Promise<PleRow[]>;
  bankRows(c: typeof ctx): Promise<PleRow[]>;
};

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('PLE 13.1 — inventario permanente valorizado', () => {
  function build() {
    const movementFindMany = jest.fn().mockResolvedValue([
      {
        id: 'mov-open',
        itemId: 'item-1',
        movementDate: d('2026-10-15'),
        movementType: 'IN',
        quantity: 10,
        unitCost: 2,
        reason: 'COMPRA',
        operationType: null,
        documentType: null,
        documentSeries: null,
        documentNumber: null,
      },
      {
        id: 'mov-buy',
        itemId: 'item-1',
        movementDate: d('2026-11-05'),
        movementType: 'IN',
        quantity: 10,
        unitCost: 4,
        reason: 'COMPRA',
        operationType: '02',
        documentType: '01',
        documentSeries: 'F001',
        documentNumber: '456',
      },
      {
        id: 'mov-sale',
        itemId: 'item-1',
        movementDate: d('2026-11-20'),
        movementType: 'OUT',
        quantity: 5,
        unitCost: 0,
        reason: 'VENTA',
        operationType: null,
        documentType: '03',
        documentSeries: 'B001',
        documentNumber: '9',
      },
    ]);
    const prisma = {
      contabilidadInventoryItem: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'item-1',
            code: 'MAD-01',
            description: 'Tablero MDF',
            unit: 'UN',
            stockType: '01',
            costMethod: 'PROMEDIO',
          },
        ]),
      },
      contabilidadInventoryMovement: { findMany: movementFindMany },
    };
    const repo = new ContabilidadPlePrismaRepository(
      prisma as unknown as PrismaService,
    );
    return { repo: repo as unknown as Private, prisma, movementFindMany };
  }

  it('solo lee movimientos vigentes de las existencias de la entidad hasta el cierre del periodo', async () => {
    const { repo, prisma, movementFindMany } = build();
    await repo.inventoryRows(ctx);
    const itemWhere = (
      prisma.contabilidadInventoryItem.findMany.mock.calls[0] as [
        { where: Record<string, unknown> },
      ]
    )[0].where;
    expect(itemWhere).toEqual({ applicationId: 'app', legalEntityId: 'le-1' });
    const where = (
      movementFindMany.mock.calls[0] as [
        { where: Record<string, unknown> & { movementDate: { lte: Date } } },
      ]
    )[0].where;
    expect(where.status).toBe('ACTIVE');
    expect(where.itemId).toEqual({ in: ['item-1'] });
    expect(where.movementDate.lte.toISOString().slice(0, 10)).toBe(
      '2026-11-30',
    );
  });

  it('saldo inicial (tipo 16) y movimientos del mes con documento y tipo de operación (tabla 12)', async () => {
    const { repo } = build();
    const rows = await repo.inventoryRows(ctx);
    expect(rows).toHaveLength(3);
    const [opening, buy, sale] = rows;
    expect(opening).toMatchObject({
      period: '20261100',
      correlative: 'M1',
      documentDate: '2026-11-01',
      operationType: '16',
      qtyIn: 10,
      totalCostIn: 20,
      qtyBalance: 10,
      totalCostBalance: 20,
      unitCode: 'NIU',
      valuationMethod: '1',
      stockType: '01',
      status: '1',
    });
    expect(buy).toMatchObject({
      cuo: 'movbuy',
      correlative: 'M2',
      documentType: '01',
      documentSeries: 'F001',
      documentNumber: '456',
      operationType: '02',
      qtyIn: 10,
      unitCostIn: 4,
      totalCostIn: 40,
      qtyBalance: 20,
      unitCostBalance: 3,
      totalCostBalance: 60,
    });
    // Venta sin tipo de operación guardado: se deduce del motivo (01).
    expect(sale).toMatchObject({
      correlative: 'M3',
      documentType: '03',
      documentSeries: 'B001',
      documentNumber: '9',
      operationType: '01',
      qtyOut: 5,
      unitCostOut: 3,
      totalCostOut: 15,
      qtyBalance: 15,
      totalCostBalance: 45,
    });
  });
});

describe('PLE 1.1 / 1.2 — solo movimientos de tesorería vigentes', () => {
  it('filtra status ACTIVE en caja y bancos', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const repo = new ContabilidadPlePrismaRepository({
      contabilidadTreasuryMovement: { findMany },
    } as unknown as PrismaService) as unknown as Private;
    await repo.cashRows(ctx);
    await repo.bankRows(ctx);
    for (const call of findMany.mock.calls as [
      { where: Record<string, unknown> },
    ][])
      expect(call[0].where.status).toBe('ACTIVE');
  });
});

describe('Registro de ventas / compras — incluye notas y cuadra con el IGV', () => {
  const period = {
    id: 'dic',
    applicationId: 'app',
    legalEntityId: 'le-1',
    year: 2026,
    month: 12,
  };
  const customer = { ruc: '20100070970', businessName: 'Cliente SAC' };
  const supplier = { ruc: '20100070970', businessName: 'Proveedor SAC' };
  const invoiceBase = {
    dueDate: null,
    taxAffectation: 'TAXABLE',
    currencyCode: 'PEN',
    exchangeRate: null,
  };

  function salesPrisma() {
    return {
      contabilidadPeriod: { findFirst: jest.fn().mockResolvedValue(period) },
      contabilidadSalesInvoice: {
        findMany: jest.fn().mockResolvedValue([
          {
            ...invoiceBase,
            id: 'f1',
            documentType: 'FACTURA',
            series: 'F001',
            number: '00000001',
            issueDate: d('2026-12-01'),
            taxableBase: 1000,
            igvAmount: 180,
            ipmAmount: 25,
            totalAmount: 1180,
            status: 'PARTIAL',
            customer,
          },
          {
            ...invoiceBase,
            id: 'b1',
            documentType: 'BOLETA',
            series: 'B001',
            number: '00000001',
            issueDate: d('2026-12-01'),
            taxableBase: 200,
            igvAmount: 36,
            ipmAmount: 5,
            totalAmount: 236,
            status: 'PENDING',
            customer,
          },
          {
            ...invoiceBase,
            id: 'b2',
            documentType: 'BOLETA',
            series: 'B001',
            number: '00000002',
            issueDate: d('2026-12-01'),
            taxableBase: 100,
            igvAmount: 18,
            ipmAmount: 2.5,
            totalAmount: 118,
            status: 'PENDING',
            customer,
          },
          {
            ...invoiceBase,
            id: 'x1',
            documentType: 'FACTURA',
            series: 'F001',
            number: '00000099',
            issueDate: d('2026-12-01'),
            taxableBase: 50,
            igvAmount: 9,
            ipmAmount: 0,
            totalAmount: 59,
            status: 'CANCELLED',
            customer,
          },
        ]),
      },
      contabilidadSalesCreditNote: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'nc1',
            series: 'FC01',
            number: '00000001',
            issueDate: d('2026-12-01'),
            taxableBase: 100,
            igvAmount: 18,
            ipmAmount: 2.5,
            totalAmount: 118,
            taxAffectation: 'TAXABLE',
            currencyCode: 'PEN',
            exchangeRate: null,
            status: 'ACTIVE',
            customer,
            invoice: {
              documentType: 'FACTURA',
              series: 'F001',
              number: '00000001',
              issueDate: d('2026-12-01'),
              currencyCode: 'PEN',
              exchangeRate: null,
              taxAffectation: 'TAXABLE',
            },
          },
        ]),
      },
      contabilidadSalesDebitNote: { findMany: jest.fn().mockResolvedValue([]) },
    };
  }

  it('ventas dic-2026: NC en negativo con documento modificado; débito neto 216', async () => {
    const prisma = salesPrisma();
    const repo = new ContabilidadPlePrismaRepository(
      prisma as unknown as PrismaService,
    );
    const register = await repo.getRegister('app', 'dic', 'SALES');

    expect(register.totals).toEqual({
      count: 4,
      cancelled: 1,
      taxableBase: '1200.00',
      igvAmount: '216.00',
      igvWithCredit: '216.00',
      totalAmount: '1416.00',
    });
    const nc = register.rows.find((r) => r.id === 'nc1')!;
    expect(nc).toMatchObject({
      kind: 'CREDIT_NOTE',
      sunatDocumentCode: '07',
      documentTypeLabel: 'Nota de crédito',
      fullNumber: 'FC01-00000001',
      taxableBase: '-100.00',
      igvAmount: '-18.00',
      ipmAmount: '-2.50',
      totalAmount: '-118.00',
      reference: {
        sunatDocumentCode: '01',
        issueDate: '2026-12-01',
        series: 'F001',
        number: '00000001',
        fullNumber: 'F001-00000001',
      },
    });
    expect(register.rows.find((r) => r.id === 'x1')?.statusLabel).toBe(
      'Anulado',
    );
    // La consulta pide también los anulados (se listan, no suman).
    const [invoiceArgs] = prisma.contabilidadSalesInvoice.findMany.mock
      .calls[0] as [{ where: Record<string, unknown> }];
    expect(invoiceArgs.where).not.toHaveProperty('status');
  });

  it('PLE 14.1 / RVIE: la fuente excluye anulados e incluye la NC negativa', async () => {
    const prisma = salesPrisma();
    const all = (await salesPrisma().contabilidadSalesInvoice.findMany()) as {
      status: string;
    }[];
    prisma.contabilidadSalesInvoice.findMany.mockImplementation(
      (args: { where: { status?: unknown } }) =>
        Promise.resolve(
          args.where.status ? all.filter((r) => r.status !== 'CANCELLED') : all,
        ),
    );
    const repo = new ContabilidadPlePrismaRepository(
      prisma as unknown as PrismaService,
    );
    const rows = await (
      repo as unknown as {
        collectSalesRows(
          c: typeof ctx,
        ): Promise<{ docType: string; igv: number; modified: unknown }[]>;
      }
    ).collectSalesRows({ ...ctx, periodId: 'dic', month: 12 });
    expect(rows).toHaveLength(4);
    const igv = rows.reduce((s, r) => s + r.igv, 0);
    expect(Math.round(igv * 100) / 100).toBe(216);
    expect(rows.find((r) => r.docType === '07')?.modified).toEqual({
      date: '2026-12-01',
      type: '01',
      series: 'F001',
      number: '00000001',
    });
  });

  it('compras: NC de una boleta hereda «sin crédito fiscal»; igvWithCredit separa el IGV con derecho', async () => {
    const prisma = {
      contabilidadPeriod: { findFirst: jest.fn().mockResolvedValue(period) },
      contabilidadPurchaseInvoice: {
        findMany: jest.fn().mockResolvedValue([
          {
            ...invoiceBase,
            id: 'pf',
            documentType: 'FACTURA',
            hasIgvCredit: true,
            series: 'F001',
            number: '4521',
            issueDate: d('2026-12-01'),
            taxableBase: 500,
            igvAmount: 90,
            ipmAmount: 12.5,
            totalAmount: 590,
            status: 'PENDING',
            supplier,
            detracciones: [],
          },
          {
            ...invoiceBase,
            id: 'pb',
            documentType: 'BOLETA',
            hasIgvCredit: false,
            series: 'B001',
            number: '77',
            issueDate: d('2026-12-01'),
            taxableBase: 50,
            igvAmount: 9,
            ipmAmount: 1.25,
            totalAmount: 59,
            status: 'PENDING',
            supplier,
            detracciones: [],
          },
        ]),
      },
      contabilidadPurchaseCreditNote: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'pnc',
            series: 'FC01',
            number: '1',
            issueDate: d('2026-12-02'),
            taxableBase: 10,
            igvAmount: 1.8,
            ipmAmount: 0.25,
            totalAmount: 11.8,
            taxAffectation: 'TAXABLE',
            currencyCode: 'PEN',
            exchangeRate: null,
            status: 'ACTIVE',
            supplier,
            invoice: {
              hasIgvCredit: true,
              documentType: 'FACTURA',
              series: 'F001',
              number: '4521',
              issueDate: d('2026-12-01'),
              currencyCode: 'PEN',
              exchangeRate: null,
              taxAffectation: 'TAXABLE',
            },
          },
        ]),
      },
      contabilidadPurchaseDebitNote: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const repo = new ContabilidadPlePrismaRepository(
      prisma as unknown as PrismaService,
    );
    const register = await repo.getRegister('app', 'dic', 'PURCHASES');
    expect(register.totals).toEqual({
      count: 3,
      cancelled: 0,
      taxableBase: '540.00',
      igvAmount: '97.20',
      igvWithCredit: '88.20',
      totalAmount: '637.20',
    });
    expect(register.rows.find((r) => r.id === 'pb')?.hasIgvCredit).toBe(false);
    expect(register.rows.find((r) => r.id === 'pnc')).toMatchObject({
      igvAmount: '-1.80',
      hasIgvCredit: true,
      reference: { fullNumber: 'F001-4521' },
    });
  });
});

describe('Libro mayor — saldo anterior + movimiento = saldo final', () => {
  it('1011: 4,473 + 40 = 4,513; 40111: −721 − 108.50 = −829.50; cuenta solo con saldo anterior', async () => {
    const line = (
      accountId: string,
      code: string,
      debit: number,
      credit: number,
      entryNumber: number,
    ) => ({
      accountId,
      debit,
      credit,
      description: null,
      account: { id: accountId, code, name: code },
      journalEntry: {
        entryDate: d('2026-12-01'),
        entryNumber,
        description: `Asiento ${entryNumber}`,
      },
    });
    const groupBy = jest.fn().mockResolvedValue([
      { accountId: 'a1011', _sum: { debit: 5000, credit: 527 } },
      { accountId: 'a40111', _sum: { debit: 100, credit: 821 } },
      { accountId: 'a1212', _sum: { debit: 708, credit: 0 } },
    ]);
    const prisma = {
      contabilidadPeriod: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ year: 2026, month: 12, legalEntityId: 'le-1' }),
      },
      contabilidadJournalEntryLine: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            line('a1011', '1011', 100, 0, 1),
            line('a1011', '1011', 0, 60, 2),
            line('a40111', '40111', 0, 108.5, 1),
          ]),
        groupBy,
      },
      contabilidadAccount: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 'a1212', code: '1212', name: '1212' }]),
      },
    };
    const repo = new ContabilidadPlePrismaRepository(
      prisma as unknown as PrismaService,
    );
    const accounts = await repo.getLibroMayor('app', 'dic');
    const byCode = Object.fromEntries(accounts.map((a) => [a.accountCode, a]));

    expect(byCode['1011']).toMatchObject({
      openingBalance: '4473.00',
      totalDebit: '100.00',
      totalCredit: '60.00',
      periodMovement: '40.00',
      balance: '4513.00',
    });
    expect(byCode['1011'].lines.map((l) => l.runningBalance)).toEqual([
      '4573.00',
      '4513.00',
    ]);
    expect(byCode['40111']).toMatchObject({
      openingBalance: '-721.00',
      periodMovement: '-108.50',
      balance: '-829.50',
    });
    expect(byCode['1212']).toMatchObject({
      openingBalance: '708.00',
      periodMovement: '0.00',
      balance: '708.00',
      lines: [],
    });
    // El saldo anterior usa los periodos previos de la misma entidad.
    const [groupArgs] = groupBy.mock.calls[0] as [
      { where: { journalEntry: unknown } },
    ];
    expect(groupArgs.where.journalEntry).toMatchObject({
      legalEntityId: 'le-1',
      period: {
        OR: [{ year: { lt: 2026 } }, { year: 2026, month: { lt: 12 } }],
      },
    });
  });
});
