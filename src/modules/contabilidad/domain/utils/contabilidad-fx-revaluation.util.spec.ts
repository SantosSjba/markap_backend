import {
  buildFxRevaluationJournalLines,
  computeFxRevaluation,
} from './contabilidad-fx-revaluation.util';

const rates = new Map([['USD', { buyRate: 3.745, sellRate: 3.752 }]]);

describe('Diferencia de cambio al cierre', () => {
  it('actualiza activos a compra y pasivos a venta con importes exactos', () => {
    const result = computeFxRevaluation(
      [
        {
          accountId: 'bank',
          accountCode: '1041',
          accountType: 'ASSET',
          currencyCode: 'USD',
          foreignBalance: 1000,
          bookBalancePen: 3700,
        },
        {
          accountId: 'payable',
          accountCode: '421',
          accountType: 'LIABILITY',
          currencyCode: 'USD',
          foreignBalance: -500,
          bookBalancePen: -1850,
        },
      ],
      rates,
    );
    expect(result).toEqual({
      lines: [
        {
          accountId: 'bank',
          accountCode: '1041',
          accountType: 'ASSET',
          currencyCode: 'USD',
          foreignBalance: 1000,
          bookBalancePen: 3700,
          rateSide: 'BUY',
          rate: 3.745,
          revaluedBalancePen: 3745,
          difference: 45,
        },
        {
          accountId: 'payable',
          accountCode: '421',
          accountType: 'LIABILITY',
          currencyCode: 'USD',
          foreignBalance: -500,
          bookBalancePen: -1850,
          rateSide: 'SELL',
          rate: 3.752,
          revaluedBalancePen: -1876,
          difference: -26,
        },
      ],
      totalGain: 45,
      totalLoss: 26,
    });
  });

  it('arma el asiento 676/776 cuadrado y con la moneda en las cuentas ajustadas', () => {
    const result = computeFxRevaluation(
      [
        {
          accountId: 'cxc',
          accountCode: '1212',
          accountType: 'ASSET',
          currencyCode: 'USD',
          foreignBalance: 2360,
          bookBalancePen: 8897.2,
        },
        {
          accountId: 'payable',
          accountCode: '421',
          accountType: 'LIABILITY',
          currencyCode: 'USD',
          foreignBalance: -1180,
          bookBalancePen: -4389.6,
        },
      ],
      rates,
    );
    // 2360 × 3.745 = 8838.20 → pérdida 59.00; −1180 × 3.752 = −4427.36 → pérdida 37.76
    expect(result.totalGain).toBe(0);
    expect(result.totalLoss).toBe(96.76);
    const lines = buildFxRevaluationJournalLines(result, 'g776', 'l676');
    expect(
      lines.map((l) => [l.accountId, l.debit ?? 0, l.credit ?? 0]),
    ).toEqual([
      ['cxc', 0, 59],
      ['payable', 0, 37.76],
      ['l676', 96.76, 0],
    ]);
    expect(lines[0]).toMatchObject({
      foreignCurrency: 'USD',
      foreignAmount: 0,
      exchangeRate: 3.745,
      fxAdjustment: true,
    });
  });

  it('no genera líneas si el saldo ya está al tipo de cierre', () => {
    const result = computeFxRevaluation(
      [
        {
          accountId: 'bank',
          accountCode: '1041',
          accountType: 'ASSET',
          currencyCode: 'USD',
          foreignBalance: 100,
          bookBalancePen: 374.5,
        },
      ],
      rates,
    );
    expect(result).toEqual({ lines: [], totalGain: 0, totalLoss: 0 });
  });

  it('exige el tipo de cambio de cada moneda', () => {
    expect(() =>
      computeFxRevaluation(
        [
          {
            accountId: 'bank',
            accountCode: '1041',
            accountType: 'ASSET',
            currencyCode: 'EUR',
            foreignBalance: 10,
            bookBalancePen: 40,
          },
        ],
        rates,
      ),
    ).toThrow(
      'No hay tipo de cambio registrado para EUR a la fecha de cierre.',
    );
  });
});
