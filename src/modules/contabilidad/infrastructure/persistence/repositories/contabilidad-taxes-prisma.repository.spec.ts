import type { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import { CONTABILIDAD_DEFAULT_TAX_TABLES } from '../../../domain/constants/contabilidad-tax-parameters.defaults';
import type { ContabilidadAccountRepository } from '../../../domain/repositories/contabilidad-account.repository';
import type { ContabilidadJournalRepository } from '../../../domain/repositories/contabilidad-journal.repository';
import type { ContabilidadTaxParametersRepository } from '../../../domain/repositories/contabilidad-tax-parameters.repository';
import type { ContabilidadTreasuryRepository } from '../../../domain/repositories/contabilidad-treasury.repository';
import { ContabilidadTaxesPrismaRepository } from './contabilidad-taxes-prisma.repository';

type Row = Record<string, unknown>;

const dec = (n: number) => ({ toString: () => String(n) });

function salesInvoiceRow(over: Row = {}): Row {
  return {
    id: 'sale-1',
    status: 'PAID',
    totalAmount: 1180,
    collectedAmount: 1144.6,
    creditedAmount: 0,
    debitedAmount: 0,
    retentionAmount: 35.4,
    perceptionAmount: 0,
    detraccionAmount: 0,
    ...over,
  };
}

function purchaseInvoiceRow(over: Row = {}): Row {
  return {
    id: 'pur-1',
    status: 'PENDING',
    journalEntryId: 'je-invoice',
    totalAmount: 1180,
    paidAmount: 0,
    creditedAmount: 0,
    debitedAmount: 0,
    retentionAmount: 0,
    perceptionAmount: 0,
    detraccionAmount: 141.6,
    detraccionPaidAmount: 141.6,
    ...over,
  };
}

function build(records: {
  detraccion?: Row;
  retention?: Row;
  perception?: Row;
  salesInvoice?: Row;
  purchaseInvoice?: Row;
  movement?: Row;
}) {
  const update = (table: string) =>
    jest.fn(({ data }: { data: Row }) =>
      Promise.resolve({
        ...records[table as keyof typeof records],
        ...data,
        createdAt: new Date('2026-11-10T00:00:00Z'),
        operationDate: new Date('2026-11-10T00:00:00Z'),
        issueDate: new Date('2026-11-10T00:00:00Z'),
      }),
    );
  const locks = jest.fn().mockResolvedValue([]);
  const prisma = {
    atomic: (fn: () => Promise<unknown>) => fn(),
    $queryRaw: locks,
    contabilidadDetraccion: {
      findFirst: jest.fn().mockResolvedValue(records.detraccion ?? null),
      update: update('detraccion'),
    },
    contabilidadRetention: {
      findFirst: jest.fn().mockResolvedValue(records.retention ?? null),
      update: update('retention'),
    },
    contabilidadPerception: {
      findFirst: jest.fn().mockResolvedValue(records.perception ?? null),
      update: update('perception'),
    },
    contabilidadSalesInvoice: {
      findUniqueOrThrow: jest.fn().mockResolvedValue(records.salesInvoice),
      update: jest.fn().mockResolvedValue({}),
    },
    contabilidadPurchaseInvoice: {
      findFirst: jest.fn().mockResolvedValue(records.purchaseInvoice ?? null),
      findUniqueOrThrow: jest.fn().mockResolvedValue(records.purchaseInvoice),
      update: jest.fn().mockResolvedValue({}),
    },
    contabilidadTreasuryMovement: {
      findFirst: jest.fn().mockResolvedValue(records.movement ?? null),
    },
  };
  const journal = { reverse: jest.fn().mockResolvedValue({ id: 'rev-1' }) };
  const treasury = {
    cancelLinkedMovement: jest.fn().mockResolvedValue({ id: 'mov-1' }),
  };
  const repo = new ContabilidadTaxesPrismaRepository(
    prisma as unknown as PrismaService,
    journal as unknown as ContabilidadJournalRepository,
    {} as ContabilidadAccountRepository,
    treasury as unknown as ContabilidadTreasuryRepository,
    {} as ContabilidadTaxParametersRepository,
  );
  return { repo, prisma, journal, treasury, locks };
}

const CANCEL = { reason: 'Registrada por error', reversalDate: '2026-12-01' };

describe('Anulación de retenciones', () => {
  it('revierte el asiento (origen DOCUMENT) y devuelve el saldo por cobrar del comprobante', async () => {
    const { repo, prisma, journal, locks } = build({
      retention: {
        id: 'ret-1',
        periodId: 'nov',
        retentionType: 'IGV',
        direction: 'SUFFERED',
        counterpartyRuc: '20100070970',
        counterpartyName: 'Cliente agente SAC',
        documentType: 'FACTURA',
        documentSeries: 'F001',
        documentNumber: '15',
        taxableBase: dec(1180),
        ratePercent: dec(3),
        amount: dec(35.4),
        salesInvoiceId: 'sale-1',
        purchaseInvoiceId: null,
        journalEntryId: 'je-ret',
        status: 'ACTIVE',
      },
      salesInvoice: salesInvoiceRow(),
    });

    const dto = await repo.cancelRetention('app', 'ret-1', CANCEL, 'user-1');

    expect(journal.reverse).toHaveBeenCalledWith('app', 'je-ret', 'user-1', {
      origin: 'DOCUMENT',
      reason: 'Registrada por error',
      reversalDate: '2026-12-01',
    });
    const invoiceUpdate = (
      prisma.contabilidadSalesInvoice.update.mock.calls[0] as [{ data: Row }]
    )[0].data;
    expect(invoiceUpdate.retentionAmount).toBe(0);
    expect(invoiceUpdate.collectedAmount).toBe(1144.6);
    // 1180 − 1144.60 = 35.40 vuelve a estar pendiente de cobro.
    expect(invoiceUpdate.status).toBe('PARTIAL');
    expect(dto.status).toBe('CANCELLED');
    expect(dto.cancelReason).toBe('Registrada por error');
    expect(dto.cancelledBy).toBe('user-1');
    // Fila de la retención y del comprobante bloqueadas dentro de la transacción.
    expect(locks).toHaveBeenCalledTimes(2);
  });

  it('no anula la retención de 4ta registrada con el asiento de la factura', async () => {
    const { repo, journal } = build({
      retention: {
        id: 'ret-4ta',
        amount: dec(80),
        purchaseInvoiceId: 'pur-1',
        salesInvoiceId: null,
        journalEntryId: 'je-invoice',
        status: 'ACTIVE',
      },
      purchaseInvoice: purchaseInvoiceRow(),
    });
    await expect(
      repo.cancelRetention('app', 'ret-4ta', CANCEL, 'user-1'),
    ).rejects.toThrow(
      'Esta retención se registró con el asiento de la factura: anule la factura.',
    );
    expect(journal.reverse).not.toHaveBeenCalled();
  });

  it('rechaza una retención ya anulada', async () => {
    const { repo } = build({
      retention: { id: 'ret-1', status: 'CANCELLED', amount: dec(10) },
    });
    await expect(
      repo.cancelRetention('app', 'ret-1', CANCEL, 'user-1'),
    ).rejects.toThrow('La retención ya está anulada.');
  });
});

describe('Anulación de detracciones', () => {
  const base = {
    id: 'det-1',
    periodId: 'nov',
    purchaseInvoiceId: 'pur-1',
    salesInvoiceId: null,
    rateId: null,
    supplierRuc: '20512345678',
    supplierName: 'Proveedor SAC',
    certificateNumber: 'C-001',
    baseAmount: dec(1180),
    ratePercent: dec(12),
    amount: dec(141.6),
    paidAt: null,
    journalEntryId: null,
  };

  it('practicada depositada: anula el depósito y devuelve la deuda con el proveedor', async () => {
    const { repo, prisma, treasury, journal } = build({
      detraccion: {
        ...base,
        direction: 'PRACTICED',
        status: 'PAID',
        treasuryMovementId: 'mov-det',
      },
      purchaseInvoice: purchaseInvoiceRow(),
    });

    const dto = await repo.cancelDetraccion('app', 'det-1', CANCEL, 'user-1');

    expect(treasury.cancelLinkedMovement).toHaveBeenCalledWith(
      'app',
      'mov-det',
      { reason: 'Registrada por error', reversalDate: '2026-12-01' },
      'user-1',
    );
    expect(journal.reverse).not.toHaveBeenCalled();
    const data = (
      prisma.contabilidadPurchaseInvoice.update.mock.calls[0] as [{ data: Row }]
    )[0].data;
    expect(data.detraccionAmount).toBe(0);
    expect(data.detraccionPaidAmount).toBe(0);
    expect(data.status).toBe('PENDING');
    expect(dto.status).toBe('CANCELLED');
  });

  it('practicada pendiente: solo libera la reserva en la factura', async () => {
    const { repo, prisma, treasury, journal } = build({
      detraccion: {
        ...base,
        direction: 'PRACTICED',
        status: 'PENDING',
        treasuryMovementId: null,
      },
      purchaseInvoice: purchaseInvoiceRow({ detraccionPaidAmount: 0 }),
    });
    await repo.cancelDetraccion('app', 'det-1', CANCEL, 'user-1');
    expect(treasury.cancelLinkedMovement).not.toHaveBeenCalled();
    expect(journal.reverse).not.toHaveBeenCalled();
    const data = (
      prisma.contabilidadPurchaseInvoice.update.mock.calls[0] as [{ data: Row }]
    )[0].data;
    expect(data.detraccionAmount).toBe(0);
    expect(data.detraccionPaidAmount).toBe(0);
  });

  it('sufrida: revierte Dr 1042 / Cr 1212 y devuelve el saldo por cobrar', async () => {
    const { repo, prisma, journal } = build({
      detraccion: {
        ...base,
        purchaseInvoiceId: null,
        salesInvoiceId: 'sale-1',
        direction: 'SUFFERED',
        status: 'PAID',
        treasuryMovementId: null,
        journalEntryId: 'je-det',
      },
      salesInvoice: salesInvoiceRow({
        collectedAmount: 0,
        retentionAmount: 0,
        detraccionAmount: 141.6,
        status: 'PARTIAL',
      }),
    });
    await repo.cancelDetraccion('app', 'det-1', CANCEL, 'user-1');
    expect(journal.reverse).toHaveBeenCalledWith(
      'app',
      'je-det',
      'user-1',
      expect.objectContaining({ origin: 'DOCUMENT' }),
    );
    const data = (
      prisma.contabilidadSalesInvoice.update.mock.calls[0] as [{ data: Row }]
    )[0].data;
    expect(data.detraccionAmount).toBe(0);
    expect(data.status).toBe('PENDING');
  });
});

describe('Anulación de percepciones', () => {
  it('revierte el asiento y quita la percepción del saldo del comprobante', async () => {
    const { repo, prisma, journal, treasury } = build({
      perception: {
        id: 'per-1',
        periodId: 'nov',
        perceptionType: 'VENTA_INTERNA',
        direction: 'PRACTICED',
        customerRuc: '20100070970',
        customerName: 'Cliente SAC',
        salesInvoiceId: 'sale-1',
        purchaseInvoiceId: null,
        taxableBase: dec(1180),
        ratePercent: dec(2),
        amount: dec(23.6),
        treasuryMovementId: null,
        journalEntryId: 'je-per',
        status: 'ACTIVE',
      },
      salesInvoice: salesInvoiceRow({
        collectedAmount: 0,
        retentionAmount: 0,
        perceptionAmount: 23.6,
        status: 'PENDING',
      }),
    });
    await repo.cancelPerception('app', 'per-1', CANCEL, 'user-1');
    expect(treasury.cancelLinkedMovement).not.toHaveBeenCalled();
    expect(journal.reverse).toHaveBeenCalledTimes(1);
    const data = (
      prisma.contabilidadSalesInvoice.update.mock.calls[0] as [{ data: Row }]
    )[0].data;
    expect(data.perceptionAmount).toBe(0);
    expect(data.status).toBe('PENDING');
  });

  it('registro antiguo con cobro en tesorería: anula el movimiento sin revertir dos veces el asiento', async () => {
    const { repo, journal, treasury } = build({
      perception: {
        id: 'per-old',
        amount: dec(23.6),
        salesInvoiceId: null,
        purchaseInvoiceId: null,
        treasuryMovementId: 'mov-old',
        journalEntryId: 'je-mov',
        status: 'ACTIVE',
      },
      movement: { status: 'ACTIVE', journalEntryId: 'je-mov' },
    });
    await repo.cancelPerception('app', 'per-old', CANCEL, 'user-1');
    expect(treasury.cancelLinkedMovement).toHaveBeenCalledTimes(1);
    expect(journal.reverse).not.toHaveBeenCalled();
  });
});

describe('Resumen de IGV: crédito fiscal e IGV / IPM', () => {
  function buildSummary() {
    const groupBy = (rows: Row[]) => jest.fn().mockResolvedValue(rows);
    const period = {
      id: 'nov',
      year: 2026,
      month: 11,
      legalEntityId: 'le-1',
    };
    const prisma = {
      contabilidadPeriod: {
        findFirst: jest.fn().mockResolvedValue(period),
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 'nov', year: 2026, month: 11 }]),
      },
      // Base 1,000 al 18 % (2026: IGV 15.5 % + IPM 2.5 %).
      contabilidadPurchaseInvoice: {
        groupBy: groupBy([
          {
            periodId: 'nov',
            _sum: { igvAmount: 180, ipmAmount: 25, taxableBase: 1000 },
          },
        ]),
      },
      contabilidadPurchaseCreditNote: { groupBy: groupBy([]) },
      contabilidadPurchaseDebitNote: { groupBy: groupBy([]) },
      // Base 2,000 al 18 %.
      contabilidadSalesInvoice: {
        groupBy: groupBy([
          {
            periodId: 'nov',
            _sum: { igvAmount: 360, ipmAmount: 50, taxableBase: 2000 },
          },
        ]),
      },
      contabilidadSalesCreditNote: { groupBy: groupBy([]) },
      contabilidadSalesDebitNote: { groupBy: groupBy([]) },
      contabilidadRetention: { groupBy: groupBy([]) },
      contabilidadPerception: { groupBy: groupBy([]) },
      contabilidadAppSettings: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
    };
    const repo = new ContabilidadTaxesPrismaRepository(
      prisma as unknown as PrismaService,
      {} as ContabilidadJournalRepository,
      {} as ContabilidadAccountRepository,
      {} as ContabilidadTreasuryRepository,
      {
        loadTables: () => Promise.resolve(CONTABILIDAD_DEFAULT_TAX_TABLES),
      },
    );
    return { repo, prisma };
  }

  it('toma el crédito fiscal solo de compras con has_igv_credit y excluye anuladas', async () => {
    const { repo, prisma } = buildSummary();
    await repo.getIgvSummary('app', 'nov', 18);
    const where = (
      prisma.contabilidadPurchaseInvoice.groupBy.mock.calls[0] as [
        { where: Row },
      ]
    )[0].where;
    expect(where.hasIgvCredit).toBe(true);
    expect(where.status).toEqual({ not: 'CANCELLED' });
    expect(where.documentType).toBeUndefined();
    const ncWhere = (
      prisma.contabilidadPurchaseCreditNote.groupBy.mock.calls[0] as [
        { where: Row },
      ]
    )[0].where;
    expect(ncWhere.status).toBe('ACTIVE');
    expect(ncWhere.OR).toEqual([
      { invoiceId: null },
      { invoice: { hasIgvCredit: true } },
    ]);
    const ndWhere = (
      prisma.contabilidadPurchaseDebitNote.groupBy.mock.calls[0] as [
        { where: Row },
      ]
    )[0].where;
    expect(ndWhere.status).toEqual({ not: 'CANCELLED' });
    expect(ndWhere.OR).toBeDefined();
  });

  it('separa IGV e IPM con lo registrado en los comprobantes', async () => {
    const { repo } = buildSummary();
    const dto = await repo.getIgvSummary('app', 'nov', 18);
    expect(dto.salesDebitIgv).toBe('360.00');
    expect(dto.purchaseCreditIgv).toBe('180.00');
    expect(dto.balanceToPay).toBe('180.00');
    expect(dto.split.debit).toEqual({ igv: '310.00', ipm: '50.00' });
    expect(dto.split.credit).toEqual({ igv: '155.00', ipm: '25.00' });
    expect(dto.split.payable).toEqual({ igv: '155.00', ipm: '25.00' });
  });
});
