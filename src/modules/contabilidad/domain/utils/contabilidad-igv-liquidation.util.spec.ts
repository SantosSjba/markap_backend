import {
  chainIgvLiquidations,
  computeIgvLiquidation,
  type ContabilidadIgvLiquidationInput,
  igvIpmFromDocuments,
} from './contabilidad-igv-liquidation.util';

const zero: ContabilidadIgvLiquidationInput = {
  salesDebitIgv: 0,
  salesCreditNoteIgv: 0,
  purchaseCreditIgv: 0,
  purchaseCreditNoteIgv: 0,
  previousCreditBalance: 0,
  perceptionsSuffered: 0,
  previousPerceptionsBalance: 0,
  retentionsSuffered: 0,
  previousRetentionsBalance: 0,
  retentionsPracticed: 0,
  perceptionsPracticed: 0,
};

describe('computeIgvLiquidation', () => {
  it('caso de auditoría A11: débito 10,000, crédito 8,000, retenciones practicadas 1,000 → IGV 2,000 + PDT 626 1,000', () => {
    const r = computeIgvLiquidation({
      ...zero,
      salesDebitIgv: 10000,
      purchaseCreditIgv: 8000,
      retentionsPracticed: 1000,
    });
    expect(r.igvPropioPorPagar).toBe(2000);
    expect(r.igvAPagar).toBe(2000);
    expect(r.pdt626RetencionesAPagar).toBe(1000);
    expect(r.saldoFavorSiguiente).toBe(0);
  });

  it('notas de crédito reducen débito y crédito', () => {
    const r = computeIgvLiquidation({
      ...zero,
      salesDebitIgv: 5000,
      salesCreditNoteIgv: 500,
      purchaseCreditIgv: 3000,
      purchaseCreditNoteIgv: 200,
    });
    expect(r.debitoFiscal).toBe(4500);
    expect(r.creditoFiscal).toBe(2800);
    expect(r.igvAPagar).toBe(1700);
  });

  it('saldo a favor anterior se resta y el exceso se arrastra', () => {
    const r = computeIgvLiquidation({
      ...zero,
      salesDebitIgv: 1000,
      purchaseCreditIgv: 600,
      previousCreditBalance: 700,
    });
    expect(r.impuestoResultante).toBe(-300);
    expect(r.igvPropioPorPagar).toBe(0);
    expect(r.saldoFavorSiguiente).toBe(300);
    expect(r.igvAPagar).toBe(0);
  });

  it('percepciones y retenciones SUFRIDAS se aplican con arrastre propio; las practicadas no', () => {
    const r = computeIgvLiquidation({
      ...zero,
      salesDebitIgv: 3000,
      purchaseCreditIgv: 1800,
      perceptionsSuffered: 500,
      previousPerceptionsBalance: 100,
      retentionsSuffered: 900,
      previousRetentionsBalance: 0,
      retentionsPracticed: 250,
      perceptionsPracticed: 80,
    });
    expect(r.igvPropioPorPagar).toBe(1200);
    expect(r.percepcionesAplicadas).toBe(600);
    expect(r.saldoPercepcionesSiguiente).toBe(0);
    expect(r.retencionesAplicadas).toBe(600);
    expect(r.saldoRetencionesSiguiente).toBe(300);
    expect(r.igvAPagar).toBe(0);
    expect(r.pdt626RetencionesAPagar).toBe(250);
    expect(r.pdt697PercepcionesAPagar).toBe(80);
  });

  it('sin IGV propio, las sufridas se arrastran completas', () => {
    const r = computeIgvLiquidation({
      ...zero,
      salesDebitIgv: 100,
      purchaseCreditIgv: 400,
      perceptionsSuffered: 50,
      retentionsSuffered: 30,
    });
    expect(r.saldoFavorSiguiente).toBe(300);
    expect(r.saldoPercepcionesSiguiente).toBe(50);
    expect(r.saldoRetencionesSiguiente).toBe(30);
  });
});

describe('chainIgvLiquidations', () => {
  it('arrastra saldo a favor y retenciones al periodo siguiente', () => {
    const [jan, feb] = chainIgvLiquidations([
      {
        salesDebitIgv: 1000,
        salesCreditNoteIgv: 0,
        purchaseCreditIgv: 1500,
        purchaseCreditNoteIgv: 0,
        perceptionsSuffered: 0,
        retentionsSuffered: 200,
        retentionsPracticed: 0,
        perceptionsPracticed: 0,
      },
      {
        salesDebitIgv: 2000,
        salesCreditNoteIgv: 0,
        purchaseCreditIgv: 900,
        purchaseCreditNoteIgv: 0,
        perceptionsSuffered: 0,
        retentionsSuffered: 100,
        retentionsPracticed: 0,
        perceptionsPracticed: 0,
      },
    ]);
    expect(jan.saldoFavorSiguiente).toBe(500);
    expect(jan.saldoRetencionesSiguiente).toBe(200);
    expect(feb.saldoFavorAnterior).toBe(500);
    expect(feb.igvPropioPorPagar).toBe(600);
    expect(feb.retencionesDisponibles).toBe(300);
    expect(feb.retencionesAplicadas).toBe(300);
    expect(feb.igvAPagar).toBe(300);
  });
});

describe('igvIpmFromDocuments', () => {
  const rate2026 = { igvPercent: 15.5, ipmPercent: 2.5 };

  it('usa el IPM registrado en los comprobantes (no la tasa del periodo)', () => {
    // 2025 (16 % + 2 %) registrado y liquidado con tasa 2026: manda lo registrado.
    expect(igvIpmFromDocuments(180, 20, rate2026)).toEqual({
      igv: 160,
      ipm: 20,
    });
  });

  it('notas de crédito: montos netos negativos se separan igual', () => {
    expect(igvIpmFromDocuments(-36, -5, rate2026)).toEqual({
      igv: -31,
      ipm: -5,
    });
  });

  it('registros antiguos sin IPM: reparte proporcionalmente con la tasa', () => {
    expect(igvIpmFromDocuments(180, 0, rate2026)).toEqual({
      igv: 155,
      ipm: 25,
    });
  });

  it('sin IPM en la tasa ni en los comprobantes todo es IGV; cero es cero', () => {
    expect(
      igvIpmFromDocuments(18, 0, { igvPercent: 18, ipmPercent: 0 }),
    ).toEqual({ igv: 18, ipm: 0 });
    expect(igvIpmFromDocuments(0, 0, rate2026)).toEqual({ igv: 0, ipm: 0 });
  });
});
