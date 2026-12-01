import {
  groupTreasuryTransfers,
  treasuryTransferTotals,
  type TreasuryTransferLegSource,
} from './contabilidad-treasury-transfers.util';

const leg = (
  over: Partial<TreasuryTransferLegSource>,
): TreasuryTransferLegSource => ({
  id: 'm',
  periodId: 'p-11',
  movementType: 'TRANSFER_OUT',
  sourceType: 'BANK',
  cashBoxId: null,
  cashBoxCode: null,
  cashBoxName: null,
  bankAccountId: 'b1',
  bankCode: 'BCP-USD',
  bankName: 'BCP dólares',
  transferGroupId: 'g1',
  currencyCode: 'PEN',
  foreignAmount: null,
  exchangeRate: null,
  amount: '0.00',
  fxDifference: '0.00',
  movementDate: '2026-11-10',
  description: 'Cambio de moneda',
  status: 'ACTIVE',
  journalEntryId: 'j1',
  cancelledAt: null,
  cancelledBy: null,
  cancelReason: null,
  createdAt: '2026-11-10T10:00:00.000Z',
  ...over,
});

describe('groupTreasuryTransfers', () => {
  it('une salida e ingreso con importes por moneda, en soles y diferencia de cambio', () => {
    const transfers = groupTreasuryTransfers([
      leg({
        id: 'in',
        movementType: 'TRANSFER_IN',
        sourceType: 'CASH',
        bankAccountId: null,
        bankCode: null,
        bankName: null,
        cashBoxId: 'c1',
        cashBoxName: 'Caja chica',
        amount: '1880.00',
        fxDifference: '12.50',
      }),
      leg({
        id: 'out',
        currencyCode: 'USD',
        foreignAmount: '500.00',
        exchangeRate: '3.735',
        amount: '1867.50',
      }),
      leg({ id: 'x', transferGroupId: null }),
    ]);

    expect(transfers).toHaveLength(1);
    expect(transfers[0]).toMatchObject({
      transferGroupId: 'g1',
      status: 'ACTIVE',
      statusLabel: 'Vigente',
      fxDifference: '12.50',
      journalEntryId: 'j1',
      from: {
        movementId: 'out',
        label: 'BCP dólares',
        currencyCode: 'USD',
        amount: '500.00',
        amountPen: '1867.50',
        exchangeRate: '3.735',
      },
      to: {
        movementId: 'in',
        label: 'Caja chica',
        currencyCode: 'PEN',
        amount: '1880.00',
        amountPen: '1880.00',
      },
    });
  });

  it('marca anulada si alguna pata está anulada y la excluye de los totales', () => {
    const transfers = groupTreasuryTransfers([
      leg({ id: 'a1', transferGroupId: 'g1', amount: '100.00' }),
      leg({
        id: 'a2',
        transferGroupId: 'g1',
        movementType: 'TRANSFER_IN',
        amount: '100.00',
      }),
      leg({
        id: 'b1',
        transferGroupId: 'g2',
        amount: '40.25',
        movementDate: '2026-11-12',
        status: 'CANCELLED',
        cancelReason: 'Error de cuenta',
        cancelledAt: '2026-11-13T00:00:00.000Z',
      }),
      leg({
        id: 'b2',
        transferGroupId: 'g2',
        movementType: 'TRANSFER_IN',
        amount: '40.25',
        movementDate: '2026-11-12',
        status: 'CANCELLED',
      }),
    ]);
    expect(transfers.map((t) => t.transferGroupId)).toEqual(['g2', 'g1']);
    expect(transfers[0]).toMatchObject({
      status: 'CANCELLED',
      statusLabel: 'Anulada',
      cancelReason: 'Error de cuenta',
    });
    expect(treasuryTransferTotals(transfers)).toEqual({
      count: 1,
      cancelled: 1,
      movedPen: '100.00',
      fxDifference: '0.00',
    });
  });
});
