import {
  buildSireCar,
  compareSireProposal,
  formatSireLine,
  parseSireProposal,
  SIRE_RCE_FIELDS,
  SIRE_RVIE_FIELDS,
  sireFileBaseName,
  sireFileName,
} from './contabilidad-sire.util';

const RUC = '20601234565';

describe('nombre de archivo SIRE (35 caracteres)', () => {
  it('RVIE reemplazo de la propuesta (CC 02)', () => {
    const base = sireFileBaseName({
      ruc: RUC,
      year: 2026,
      month: 11,
      book: 'RVIE',
      opportunity: '02',
      hasContent: true,
    });
    expect(base).toBe('LE20601234565202611001404000211120' + '0');
    expect(base).toHaveLength(35);
  });

  it('RCE ajuste posterior (CC 03) con correlativo 01, sin información', () => {
    expect(
      sireFileName({
        ruc: RUC,
        year: 2026,
        month: 10,
        book: 'RCE',
        opportunity: '03',
        hasContent: false,
        correlative: 1,
      }),
    ).toBe('LE20601234565202610000804000310120' + '1.txt');
  });

  it('RUC inválido produce error', () => {
    expect(() =>
      sireFileBaseName({
        ruc: '123',
        year: 2026,
        month: 1,
        book: 'RCE',
        opportunity: '02',
        hasContent: true,
      }),
    ).toThrow();
  });
});

describe('CAR SUNAT', () => {
  it('RUC(11) + tipo(2) + serie(4) + número(10) con ceros', () => {
    expect(buildSireCar('20100066603', '01', 'F1', '123')).toBe(
      '201000666030100F10000000123',
    );
    expect(buildSireCar('20100066603', '01', 'F1', '123')).toHaveLength(27);
  });
});

describe('líneas SIRE', () => {
  it('RCE (Anexo 11): 37 campos, CAR vacío', () => {
    expect(SIRE_RCE_FIELDS).toHaveLength(37);
    const line = formatSireLine(SIRE_RCE_FIELDS, {
      ruc: RUC,
      legalName: 'MARKAP DEMO S.A.C.',
      period: '202611',
      car: '',
      issueDate: '2026-11-03',
      docType: '01',
      series: 'F001',
      number: '456',
      supplierDocType: '6',
      supplierDocNumber: '20100066603',
      supplierName: 'PROVEEDOR SAC',
      baseDg: 1000,
      igvDg: 180,
      total: 1180,
      currency: 'PEN',
    });
    expect(line).toBe(
      '20601234565|MARKAP DEMO S.A.C.|202611||03/11/2026||01|F001||456||6|20100066603|PROVEEDOR SAC|1000.00|180.00|0.00|0.00|0.00|0.00|0.00|0.00|0.00|0.00|1180.00|PEN||||||||||||',
    );
    expect(line.split('|')).toHaveLength(38);
  });

  it('RVIE: 40 campos (34–40 vacíos), nota de crédito en negativo', () => {
    expect(SIRE_RVIE_FIELDS).toHaveLength(40);
    const line = formatSireLine(SIRE_RVIE_FIELDS, {
      ruc: RUC,
      legalName: 'MARKAP DEMO S.A.C.',
      period: '202611',
      issueDate: '2026-11-20',
      docType: '07',
      series: 'FC01',
      number: '9',
      customerDocType: '6',
      customerDocNumber: '20100066603',
      customerName: 'CLIENTE SAC',
      taxableBase: -100,
      igv: -18,
      total: -118,
      currency: 'PEN',
      modifiedDate: '2026-11-02',
      modifiedType: '01',
      modifiedSeries: 'F001',
      modifiedNumber: '120',
    });
    expect(line).toBe(
      '20601234565|MARKAP DEMO S.A.C.|202611||20/11/2026||07|FC01|9||6|20100066603|CLIENTE SAC|0.00|-100.00|0.00|-18.00|0.00|0.00|0.00|0.00|0.00|0.00|0.00|0.00|-118.00|PEN||02/11/2026|01|F001|120|||||||||',
    );
  });
});

describe('propuesta SUNAT vs registros', () => {
  const proposalTxt = [
    'Ruc|Razon Social|Periodo|CAR SUNAT|Fecha de emisión|Fecha Vcto/Pago|Tipo CP/Doc.|Serie del CDP|Nro CP o Doc. Nro Inicial (Rango)|Nro Final (Rango)|Tipo Doc Identidad|Nro Doc Identidad|Apellidos Nombres/ Razón Social|Valor Facturado Exportación|BI Gravada|Dscto BI|IGV / IPM|Dscto IGV / IPM|Mto Exonerado|Mto Inafecto|ISC|BI Grav IVAP|IVAP|ICBPER|Otros Tributos|Total CP|Moneda',
    `${RUC}|MARKAP|202611|X|02/11/2026||01|F001|00000120||6|20100066603|CLIENTE SAC|0.00|1000.00|0.00|180.00|0.00|0.00|0.00|0.00|0.00|0.00|0.00|0.00|1180.00|PEN`,
    `${RUC}|MARKAP|202611|X|05/11/2026||01|F001|121||6|20100066603|CLIENTE SAC|0.00|500.00|0.00|90.00|0.00|0.00|0.00|0.00|0.00|0.00|0.00|0.00|590.00|PEN`,
    `${RUC}|MARKAP|202611|X|06/11/2026||01|F001|122||6|20100066603|CLIENTE SAC|0.00|200.00|0.00|36.00|0.00|0.00|0.00|0.00|0.00|0.00|0.00|0.00|236.00|PEN`,
  ].join('\r\n');

  it('lee por nombre de columna y compara (faltantes, sobrantes y montos)', () => {
    const proposal = parseSireProposal(proposalTxt, 'RVIE');
    expect(proposal).toHaveLength(3);
    expect(proposal[0]).toMatchObject({
      docType: '01',
      series: 'F001',
      number: '00000120',
      taxableBase: 1000,
      igv: 180,
      total: 1180,
      issueDate: '2026-11-02',
    });
    const app = [
      { ...proposal[0], number: '120' },
      { ...proposal[1], igv: 91, total: 591 },
      {
        docType: '01',
        series: 'F001',
        number: '130',
        counterpartyDoc: '20100066603',
        counterpartyName: 'CLIENTE SAC',
        issueDate: '2026-11-30',
        taxableBase: 10,
        igv: 1.8,
        total: 11.8,
      },
    ];
    const report = compareSireProposal('RVIE', proposal, app);
    expect(report.matchedCount).toBe(2);
    expect(report.onlyInProposal.map((d) => d.number)).toEqual(['122']);
    expect(report.onlyInApp.map((d) => d.number)).toEqual(['130']);
    expect(report.amountMismatches).toEqual([
      expect.objectContaining({
        number: '121',
        field: 'igv',
        proposal: '90.00',
        app: '91.00',
        difference: '-1.00',
      }),
      expect.objectContaining({ number: '121', field: 'total' }),
    ]);
    expect(report.totals.proposal.total).toBe('2006.00');
  });
});
