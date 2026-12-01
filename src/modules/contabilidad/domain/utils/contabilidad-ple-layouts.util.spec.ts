import {
  buildPleFileContent,
  formatPleLine,
  PLE_LAYOUTS,
  pleClosingPeriod,
  pleFileName,
  pleMandatoryBooks,
  plePeriod,
  validatePleRow,
} from './contabilidad-ple-layouts.util';

const RUC = '20601234565';

describe('nombre de archivo PLE', () => {
  it('libro diario mensual con información (33 caracteres + .txt)', () => {
    const name = pleFileName({
      ruc: RUC,
      year: 2026,
      month: 12,
      bookCode: '050100',
      hasContent: true,
    });
    expect(name).toBe('LE2060123456520261200050100001111.txt');
    expect(name.replace('.txt', '')).toHaveLength(33);
  });

  it('libro vacío → indicador de contenido 0', () => {
    expect(
      pleFileName({
        ruc: RUC,
        year: 2026,
        month: 3,
        bookCode: '060100',
        hasContent: false,
      }),
    ).toBe('LE2060123456520260300060100001011.txt');
  });

  it('3.1 al 31/12 con oportunidad 01 y moneda dólares', () => {
    expect(
      pleFileName({
        ruc: RUC,
        year: 2026,
        month: 12,
        day: 31,
        bookCode: '030100',
        opportunity: '01',
        hasContent: true,
        currency: 'USD',
      }),
    ).toBe('LE2060123456520261231030100011121.txt');
  });

  it('periodos', () => {
    expect(plePeriod(2026, 1)).toBe('20260100');
    expect(pleClosingPeriod(2026, 12)).toBe('20261231');
  });
});

describe('líneas PLE (golden)', () => {
  it('5.1 Libro Diario: 21 campos, | final', () => {
    const line = formatPleLine(PLE_LAYOUTS['050100'], {
      period: '20261200',
      cuo: '15',
      correlative: 'M1',
      accountCode: '1212',
      currency: 'PEN',
      issuerDocType: '6',
      issuerDocNumber: '20100066603',
      voucherType: '01',
      voucherSeries: 'F001',
      voucherNumber: '00000123',
      accountingDate: '2026-12-05',
      operationDate: '2026-12-05',
      description: 'Venta F001-123',
      debit: 1180,
      credit: 0,
      status: '1',
    });
    expect(line).toBe(
      '20261200|15|M1|1212|||PEN|6|20100066603|01|F001|00000123|05/12/2026||05/12/2026|Venta F001-123||1180.00|0.00||1|',
    );
    expect(line.split('|')).toHaveLength(22);
  });

  it('5.2 y 6.1 comparten la estructura de 21 campos', () => {
    expect(PLE_LAYOUTS['050200']).toHaveLength(21);
    expect(PLE_LAYOUTS['060100']).toHaveLength(21);
    const line = formatPleLine(PLE_LAYOUTS['060100'], {
      period: '20261200',
      cuo: '16',
      correlative: 'C2',
      accountCode: '4011',
      currency: 'PEN',
      operationDate: '2026-12-31',
      description: 'Cierre | IGV',
      debit: 0,
      credit: 180.456,
      status: '1',
    });
    expect(line).toBe(
      '20261200|16|C2|4011|||PEN||||||||31/12/2026|Cierre IGV||0.00|180.46||1|',
    );
  });

  it('5.3 / 5.4 plan contable: 8 campos', () => {
    const row = {
      period: '20261200',
      accountCode: '1212',
      accountName: 'Facturas por cobrar',
      chartCode: '01',
      status: '1',
    };
    expect(formatPleLine(PLE_LAYOUTS['050300'], row)).toBe(
      '20261200|1212|Facturas por cobrar|01||||1|',
    );
    expect(formatPleLine(PLE_LAYOUTS['050400'], row)).toBe(
      '20261200|1212|Facturas por cobrar|01||||1|',
    );
  });

  it('1.1 caja: 19 campos', () => {
    expect(
      formatPleLine(PLE_LAYOUTS['010100'], {
        period: '20261200',
        cuo: 'abc',
        correlative: 'M1',
        accountCode: '1011',
        currency: 'PEN',
        accountingDate: '2026-12-10',
        operationDate: '2026-12-10',
        description: 'Cobro en efectivo',
        debit: 250.5,
        credit: 0,
        status: '1',
      }),
    ).toBe(
      '20261200|abc|M1|1011|||PEN||||10/12/2026||10/12/2026|Cobro en efectivo||250.50|0.00||1|',
    );
  });

  it('1.2 cuenta corriente: 15 campos', () => {
    expect(
      formatPleLine(PLE_LAYOUTS['010200'], {
        period: '20261200',
        cuo: 'def',
        correlative: 'M1',
        bankCode: '02',
        bankAccountNumber: '193-1234567-0-12',
        operationDate: '2026-12-10',
        paymentMeans: '001',
        description: 'Cobranza F001-1',
        debit: 500,
        credit: 0,
        status: '1',
      }),
    ).toBe(
      '20261200|def|M1|02|193-1234567-0-12|10/12/2026|001|Cobranza F001-1|||||500.00|0.00|1|',
    );
  });

  it('3.1 estado de situación: 5 campos con periodo AAAAMMDD', () => {
    expect(
      formatPleLine(PLE_LAYOUTS['030100'], {
        period: '20261231',
        catalogCode: '01',
        itemCode: '1D0101',
        balance: 5825,
        status: '1',
      }),
    ).toBe('20261231|01|1D0101|5825.00|1|');
  });

  it('13.1 inventario permanente valorizado: 27 campos', () => {
    const line = formatPleLine(PLE_LAYOUTS['130100'], {
      period: '20261200',
      cuo: 'mov1',
      correlative: 'M1',
      establishmentCode: '0000',
      catalogCode: '9',
      stockType: '01',
      itemCode: 'MDF-18',
      documentDate: '2026-12-02',
      documentType: '00',
      documentSeries: '0',
      documentNumber: 'A1B2C3D4',
      operationType: '02',
      itemDescription: 'Plancha MDF 18 mm',
      unitCode: 'NIU',
      valuationMethod: '1',
      qtyIn: 10,
      unitCostIn: 85.5,
      totalCostIn: 855,
      qtyOut: 0,
      unitCostOut: 0,
      totalCostOut: 0,
      qtyBalance: 12.5,
      unitCostBalance: 84.1234,
      totalCostBalance: 1051.54,
      status: '1',
    });
    expect(line).toBe(
      '20261200|mov1|M1|0000|9|01|MDF-18|||02/12/2026|00|0|A1B2C3D4|02|Plancha MDF 18 mm|NIU|1|10.00|85.50|855.00|0.00|0.00|0.00|12.50|84.1234|1051.54|1|',
    );
    expect(line.split('|')).toHaveLength(28);
  });

  it('14.1 (35 campos) y 8.1 (42 campos) para no obligados a SIRE', () => {
    expect(PLE_LAYOUTS['140100']).toHaveLength(35);
    expect(PLE_LAYOUTS['080100']).toHaveLength(42);
  });
});

describe('contenido del archivo', () => {
  it('CRLF por línea, sin cabecera; vacío → cadena vacía', () => {
    expect(buildPleFileContent(['a|', 'b|'])).toBe('a|\r\nb|\r\n');
    expect(buildPleFileContent([])).toBe('');
  });

  it('valida obligatorios y longitudes', () => {
    const issues = validatePleRow(PLE_LAYOUTS['050300'], {
      period: '20261200',
      accountCode: '',
      accountName: 'X',
      chartCode: '010',
      status: '1',
    });
    expect(issues.map((i) => i.field)).toEqual(['accountCode', 'chartCode']);
  });
});

describe('libros obligatorios por UIT y régimen', () => {
  const uit = 5500;

  it('≤ 300 UIT con SIRE: diario simplificado (5.2 + 5.4); RV/RC en SIRE', () => {
    const r = pleMandatoryBooks({
      regime: 'RMT',
      previousYearIncome: 1_000_000,
      uit,
      sireObligated: true,
    });
    expect(r.bracket).toBe('HASTA_300_UIT');
    expect(r.pleBooks).toEqual(['050200', '050400']);
    expect(r.sireBooks).toEqual(['140400', '080400']);
  });

  it('300–500 UIT: diario, plan contable y mayor', () => {
    expect(
      pleMandatoryBooks({
        regime: 'GENERAL',
        previousYearIncome: 2_000_000,
        uit,
        sireObligated: true,
      }).pleBooks,
    ).toEqual(['050100', '050300', '060100']);
  });

  it('500–1,700 UIT: + inventarios y balances; no obligado a SIRE incluye 14.1 y 8.1', () => {
    expect(
      pleMandatoryBooks({
        regime: 'GENERAL',
        previousYearIncome: 5_000_000,
        uit,
        sireObligated: false,
      }).pleBooks,
    ).toEqual(['030100', '050100', '050300', '060100', '080100', '140100']);
  });

  it('> 1,700 UIT: contabilidad completa con caja y bancos e inventario permanente (> 1,500 UIT)', () => {
    expect(
      pleMandatoryBooks({
        regime: 'GENERAL',
        previousYearIncome: 10_000_000,
        uit,
        sireObligated: true,
      }).pleBooks,
    ).toEqual([
      '010100',
      '010200',
      '030100',
      '050100',
      '050300',
      '060100',
      '130100',
    ]);
  });

  it('RER: solo RV y RC', () => {
    const r = pleMandatoryBooks({
      regime: 'RER',
      previousYearIncome: 300_000,
      uit,
      sireObligated: true,
    });
    expect(r.pleBooks).toEqual([]);
    expect(r.sireBooks).toEqual(['140400', '080400']);
  });
});
