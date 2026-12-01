import { computeDocumentTotals } from './document-totals.calculator';

describe('computeDocumentTotals', () => {
  const lines = [
    { quantity: 2, unitPrice: 500 },
    { quantity: 1, unitPrice: 1200, discountPercent: 10 },
  ];
  it('calcula con IGV', () => {
    expect(
      computeDocumentTotals({
        lines,
        discountAmount: 80,
        igvEnabled: true,
        igvPercent: 18,
        depositPercent: 50,
      }),
    ).toEqual({
      grossSubtotal: 2080,
      subtotal: 2000,
      igv: 360,
      total: 2360,
      suggestedDeposit: 1180,
    });
  });
  it('sin IGV', () => {
    const r = computeDocumentTotals({
      lines,
      discountAmount: 80,
      igvEnabled: false,
      igvPercent: 18,
      depositPercent: 50,
    });
    expect(r.igv).toBe(0);
    expect(r.total).toBe(2000);
  });
});
