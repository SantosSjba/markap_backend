import {
  ledgerBalanceFromSums,
  sharedTreasuryAccountIds,
  treasuryLedgerDifference,
} from './contabilidad-treasury-ledger.util';

describe('contabilidad-treasury-ledger.util', () => {
  it('detecta cuentas contables compartidas entre cajas y bancos', () => {
    expect([
      ...sharedTreasuryAccountIds(['1011', '1041', '1011', '1061']),
    ]).toEqual(['1011']);
    expect(sharedTreasuryAccountIds(['1011', '1041']).size).toBe(0);
  });

  it('saldo contable = debe − haber con 2 decimales', () => {
    expect(ledgerBalanceFromSums(5013.1, 500.1)).toBe(4513);
    expect(ledgerBalanceFromSums(null, 106)).toBe(-106);
    expect(ledgerBalanceFromSums(undefined, undefined)).toBe(0);
  });

  it('diferencia contable − tesorería (caso QA: caja 4,513 vs 4,413; bancos 894 vs 835)', () => {
    expect(treasuryLedgerDifference(4513, 4413)).toBe(100);
    expect(treasuryLedgerDifference(894, 835)).toBe(59);
    expect(treasuryLedgerDifference(835.1, 835.3)).toBe(-0.2);
  });
});
