import { taxRecordStatusFilter } from './contabilidad-taxes.defaults';

describe('taxRecordStatusFilter', () => {
  it('sin estado lista solo las vigentes; ALL incluye anuladas', () => {
    expect(taxRecordStatusFilter(undefined)).toBe('ACTIVE');
    expect(taxRecordStatusFilter('')).toBe('ACTIVE');
    expect(taxRecordStatusFilter('all')).toBeUndefined();
    expect(taxRecordStatusFilter('cancelled')).toBe('CANCELLED');
  });
});
