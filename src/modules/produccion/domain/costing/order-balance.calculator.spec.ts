import { computeOrderBalance } from './order-balance.calculator';

describe('computeOrderBalance', () => {
  const payments = [
    { kind: 'DEPOSIT' as const, amount: 1180, status: 'PAID' as const },
    { kind: 'PARTIAL' as const, amount: 500, status: 'VOID' as const },
    { kind: 'PARTIAL' as const, amount: 200, status: 'PAID' as const },
  ];
  it('suma pagos PAID e ignora VOID', () => {
    expect(computeOrderBalance(2360, payments)).toEqual({
      paid: 1380,
      pending: 980,
      paidPercent: 58.47,
    });
  });
  it('REFUND resta', () => {
    const r = computeOrderBalance(2360, [
      ...payments,
      { kind: 'REFUND', amount: 100, status: 'PAID' },
    ]);
    expect(r.paid).toBe(1280);
    expect(r.pending).toBe(1080);
  });
  it('total 0 da 0% y sobrepago es negativo', () => {
    expect(computeOrderBalance(0, payments).paidPercent).toBe(0);
    expect(
      computeOrderBalance(1000, [
        { kind: 'DEPOSIT', amount: 1200, status: 'PAID' },
      ]).pending,
    ).toBe(-200);
  });
});
