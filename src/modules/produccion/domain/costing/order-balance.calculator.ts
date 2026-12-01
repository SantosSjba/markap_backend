import { round2 } from '../utils/round';

export function computeOrderBalance(
  total: number,
  payments: {
    kind: 'DEPOSIT' | 'PARTIAL' | 'BALANCE' | 'REFUND';
    amount: number;
    status: 'PAID' | 'VOID';
  }[],
): { paid: number; pending: number; paidPercent: number } {
  const paidRaw = payments
    .filter((p) => p.status === 'PAID')
    .reduce((s, p) => s + (p.kind === 'REFUND' ? -p.amount : p.amount), 0);
  return {
    paid: round2(paidRaw),
    pending: round2(total - paidRaw),
    paidPercent: total <= 0 ? 0 : round2((paidRaw / total) * 100),
  };
}
