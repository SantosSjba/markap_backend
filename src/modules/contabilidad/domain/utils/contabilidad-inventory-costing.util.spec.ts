import {
  buildFormat131Lines,
  InsufficientStockError,
  type InventoryFact,
  inventoryPostingPlan,
  replayInventory,
  toFormat131Movement,
  validateInventoryReason,
} from './contabilidad-inventory-costing.util';

const inn = (id: string, date: string, quantity: number, unitCost: number) =>
  ({ id, date, direction: 'IN', quantity, unitCost }) as InventoryFact;
const out = (id: string, date: string, quantity: number) =>
  ({ id, date, direction: 'OUT', quantity }) as InventoryFact;

describe('Costeo de existencias', () => {
  describe('PEPS', () => {
    it('IN 10@1, IN 10@3, OUT 10 → la salida cuesta 10 y el saldo vale 30 (Σ restante × costo)', () => {
      const r = replayInventory('PEPS', [
        inn('a', '2026-02-01', 10, 1),
        inn('b', '2026-02-02', 10, 3),
        out('c', '2026-02-03', 10),
      ]);
      const sale = r.lines[2];
      expect([sale.unitCost, sale.totalAmount]).toEqual([1, 10]);
      expect([r.quantity, r.value, r.unitCost]).toEqual([10, 30, 3]);
      expect(r.layers).toEqual([
        { movementId: 'b', remainingQty: 10, unitCost: 3 },
      ]);
      // Kárdex = valorizado: el último saldo del kárdex es el valor del stock.
      expect(sale.runningValue).toBe(r.value);
      expect(sale.runningQuantity).toBe(r.quantity);
      expect(r.lines.map((l) => l.runningValue)).toEqual([10, 40, 30]);
    });

    it('salida que consume dos capas', () => {
      const r = replayInventory('PEPS', [
        inn('a', '2026-02-01', 10, 1),
        inn('b', '2026-02-02', 10, 3),
        out('c', '2026-02-03', 15),
      ]);
      expect([r.lines[2].totalAmount, r.lines[2].unitCost]).toEqual([
        25, 1.6667,
      ]);
      expect([r.quantity, r.value]).toEqual([5, 15]);
    });
  });

  describe('Promedio ponderado', () => {
    it('la salida se valoriza al promedio y la que agota el stock se lleva el saldo exacto', () => {
      const r = replayInventory('PROMEDIO', [
        inn('a', '2026-02-01', 10, 1),
        inn('b', '2026-02-02', 10, 3),
        out('c', '2026-02-03', 10),
        inn('d', '2026-02-04', 5, 4),
        out('e', '2026-02-05', 15),
      ]);
      expect(r.lines.map((l) => [l.unitCost, l.totalAmount])).toEqual([
        [1, 10],
        [3, 30],
        [2, 20],
        [4, 20],
        [2.6667, 40],
      ]);
      expect(r.lines.map((l) => l.runningUnitCost)).toEqual([
        1, 2, 2, 2.6667, 0,
      ]);
      expect([r.quantity, r.value]).toEqual([0, 0]);
    });

    it('rechaza una salida sin stock suficiente', () => {
      expect(() =>
        replayInventory('PROMEDIO', [
          inn('a', '2026-02-01', 5, 1),
          out('b', '2026-02-02', 6),
        ]),
      ).toThrow(InsufficientStockError);
    });
  });

  describe('Asiento PCGE por motivo', () => {
    it.each([
      ['201', 'IN', 'COMPRA', null, 'DEBIT', ['6111', '611']],
      ['201', 'IN', 'COMPRA', 'PAYABLE', 'DEBIT', ['4212', '421']],
      ['252', 'IN', 'COMPRA', null, 'DEBIT', ['6131', '613']],
      ['201', 'IN', 'DEVOLUCION_CLIENTE', null, 'DEBIT', ['6911', '691']],
      ['211', 'IN', 'PRODUCCION', null, 'DEBIT', ['7111', '711', '71']],
      ['201', 'IN', 'AJUSTE', null, 'DEBIT', ['7599', '759']],
      ['201', 'OUT', 'VENTA', null, 'CREDIT', ['6911', '691']],
      ['211', 'OUT', 'VENTA', null, 'CREDIT', ['6921', '692']],
      ['252', 'OUT', 'CONSUMO', null, 'CREDIT', ['6131', '613']],
      ['201', 'OUT', 'MERMA', null, 'CREDIT', ['659']],
      ['201', 'OUT', 'AJUSTE', null, 'CREDIT', ['659']],
      ['201', 'OUT', 'DEVOLUCION_PROVEEDOR', null, 'CREDIT', ['6111', '611']],
    ] as const)(
      '%s %s %s (%s) → inventario al %s contra %j',
      (stock, direction, reason, offset, side, candidates) => {
        expect(
          inventoryPostingPlan({
            stockAccountCode: stock,
            direction,
            reason,
            offsetType: offset,
          }),
        ).toEqual({
          inventorySide: side,
          counterpartCandidates: [...candidates],
        });
      },
    );

    it('el saldo inicial no genera asiento (va en la apertura contable)', () => {
      expect(
        inventoryPostingPlan({
          stockAccountCode: '201',
          direction: 'IN',
          reason: 'SALDO_INICIAL',
        }),
      ).toBeNull();
    });

    it('valida el motivo según la dirección', () => {
      expect(validateInventoryReason('VENTA', 'IN')).toMatch(/no corresponde/);
      expect(validateInventoryReason('MERMA', 'OUT')).toBeNull();
    });
  });

  describe('Formato 13.1', () => {
    it('saldo inicial (tabla 12: 16), comprobante, tipo de operación y saldo costo unitario', () => {
      const lines = buildFormat131Lines({
        year: 2026,
        month: 2,
        items: [
          {
            id: 'item',
            code: 'MER-01',
            description: 'Cemento',
            unit: 'UN',
            stockType: '01',
            costMethod: 'PEPS',
            movements: [
              { ...inn('a', '2026-01-20', 10, 1), reason: 'COMPRA' },
              {
                ...inn('b', '2026-02-03', 10, 3),
                reason: 'COMPRA',
                documentType: '01',
                documentSeries: 'F001',
                documentNumber: '123',
              },
              {
                ...out('c', '2026-02-10', 10),
                reason: 'VENTA',
                documentType: '01',
                documentSeries: 'F001',
                documentNumber: '77',
              },
            ],
          },
        ],
      });
      expect(lines).toEqual([
        expect.objectContaining({
          period: '20260200',
          correlative: 'M1',
          movementId: null,
          isOpening: true,
          operationType: '16',
          documentDate: '2026-02-01',
          qtyIn: 10,
          unitCostIn: 1,
          totalCostIn: 10,
          qtyBalance: 10,
          unitCostBalance: 1,
          totalCostBalance: 10,
          unitCode: 'NIU',
          valuationMethod: '2',
          stockType: '01',
          establishmentCode: '0000',
          catalogCode: '9',
        }),
        expect.objectContaining({
          correlative: 'M2',
          movementId: 'b',
          documentType: '01',
          documentSeries: 'F001',
          documentNumber: '123',
          operationType: '02',
          qtyIn: 10,
          unitCostIn: 3,
          totalCostIn: 30,
          qtyBalance: 20,
          unitCostBalance: 2,
          totalCostBalance: 40,
        }),
        expect.objectContaining({
          correlative: 'M3',
          movementId: 'c',
          documentNumber: '77',
          operationType: '01',
          qtyOut: 10,
          unitCostOut: 1,
          totalCostOut: 10,
          qtyBalance: 10,
          unitCostBalance: 3,
          totalCostBalance: 30,
        }),
      ]);
    });
  });
});

describe('toFormat131Movement', () => {
  it('compra con documento y tipo de operación propios', () => {
    expect(
      toFormat131Movement({
        id: 'm1',
        movementDate: '2026-11-03',
        movementType: 'IN',
        quantity: 10,
        unitCost: 2.5,
        reason: 'COMPRA',
        operationType: '02',
        documentType: '01',
        documentSeries: 'F001',
        documentNumber: '123',
      }),
    ).toEqual({
      id: 'm1',
      date: '2026-11-03',
      direction: 'IN',
      quantity: 10,
      unitCost: 2.5,
      reason: 'COMPRA',
      operationType: '02',
      documentType: '01',
      documentSeries: 'F001',
      documentNumber: '123',
    });
  });

  it('ajuste negativo antiguo: salida por la cantidad absoluta, motivo AJUSTE y sin costo', () => {
    expect(
      toFormat131Movement({
        id: 'm2',
        movementDate: '2026-11-04',
        movementType: 'ADJUST',
        quantity: -3,
        unitCost: 9,
      }),
    ).toEqual({
      id: 'm2',
      date: '2026-11-04',
      direction: 'OUT',
      quantity: 3,
      unitCost: null,
      reason: 'AJUSTE',
      operationType: null,
      documentType: null,
      documentSeries: null,
      documentNumber: null,
    });
  });
});
