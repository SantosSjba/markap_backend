import {
  amountToWords,
  assertNoteReferences,
  buildDailySummaryXml,
  buildInvoiceUbl,
  buildNoteUbl,
  buildVoidedDocumentsXml,
  computeCpeTotals,
  cpeSendDeadline,
  inferCustomerDocType,
  type CpeInvoiceDocument,
} from './contabilidad-cpe-ubl.util';

const issuer = {
  docType: '6',
  docNumber: '20601234565',
  name: 'MARKAP DEMO S.A.C.',
  address: 'Av. Ejemplo 123',
  ubigeo: '150122',
};
const customer = {
  docType: '6',
  docNumber: '20100066603',
  name: 'CLIENTE SAC',
};

const invoice: CpeInvoiceDocument = {
  typeCode: '01',
  series: 'F001',
  number: '00000123',
  issueDate: '2026-12-01',
  currencyCode: 'PEN',
  issuer,
  customer,
  igvPercent: 18,
  lines: [
    {
      description: 'Diseño de interiores',
      quantity: 1,
      unitCode: 'ZZ',
      unitValue: 1000,
      affectation: 'TAXABLE',
    },
  ],
};

describe('UBL 2.1 factura', () => {
  it('nodos clave: firma, tipo de operación, forma de pago, IGV por línea y leyenda', () => {
    const { xml, totals, operationType } = buildInvoiceUbl(invoice);
    expect(operationType).toBe('0101');
    expect(totals).toMatchObject({
      lineExtension: 1000,
      igvAmount: 180,
      totalAmount: 1180,
    });
    expect(xml).toContain('<ext:UBLExtensions>');
    expect(xml).toContain('<ext:ExtensionContent/>');
    expect(xml).toContain('<cbc:UBLVersionID>2.1</cbc:UBLVersionID>');
    expect(xml).toMatch(/<cbc:ProfileID[^>]*>0101<\/cbc:ProfileID>/);
    expect(xml).toMatch(/<cbc:InvoiceTypeCode listID="0101"[^>]*>01</);
    expect(xml).toContain('<cbc:PaymentMeansID>Contado</cbc:PaymentMeansID>');
    expect(xml).toContain('<cbc:Percent>18.00</cbc:Percent>');
    expect(xml).toMatch(/<cbc:TaxExemptionReasonCode[^>]*>10</);
    expect(xml).toContain('SON: MIL CIENTO OCHENTA CON 00/100 SOLES');
    expect(xml).toContain(
      '<cbc:PayableAmount currencyID="PEN">1180.00</cbc:PayableAmount>',
    );
    expect(xml).toMatch(/<cbc:ID schemeID="6"[^>]*>20100066603</);
  });

  it('moneda del comprobante en todos los importes (USD) y crédito con cuotas', () => {
    const { xml } = buildInvoiceUbl({
      ...invoice,
      currencyCode: 'USD',
      dueDate: '2026-12-31',
      installments: [{ amount: 1180, dueDate: '2026-12-31' }],
    });
    expect(xml).not.toContain('currencyID="PEN"');
    expect(xml).toContain('<cbc:PaymentMeansID>Credito</cbc:PaymentMeansID>');
    expect(xml).toContain('<cbc:PaymentMeansID>Cuota001</cbc:PaymentMeansID>');
    expect(xml).toContain(
      '<cbc:PaymentDueDate>2026-12-31</cbc:PaymentDueDate>',
    );
    expect(xml).toContain('DÓLARES AMERICANOS');
  });

  it('detracción: tipo 1001, leyenda 2006 y medio de pago con cuenta BN', () => {
    const { xml, operationType } = buildInvoiceUbl({
      ...invoice,
      detraccion: {
        goodsServiceCode: '022',
        ratePercent: 12,
        amountPen: 142,
        bankAccount: '00-000-123456',
      },
    });
    expect(operationType).toBe('1001');
    expect(xml).toContain('languageLocaleID="2006"');
    expect(xml).toContain('<cbc:ID>00-000-123456</cbc:ID>');
    expect(xml).toMatch(/catalogo54">022</);
    expect(xml).toContain('<cbc:Amount currencyID="PEN">142.00</cbc:Amount>');
  });

  it('exonerada (20) e inafecta (30) usan tributos 9997 / 9998 y 0%', () => {
    const totals = computeCpeTotals(
      [
        {
          description: 'a',
          quantity: 1,
          unitCode: 'ZZ',
          unitValue: 100,
          affectation: 'EXEMPT',
        },
        {
          description: 'b',
          quantity: 2,
          unitCode: 'NIU',
          unitValue: 50,
          affectation: 'NON_TAXABLE',
        },
      ],
      18,
    );
    expect(totals).toMatchObject({
      exemptAmount: 100,
      nonTaxableAmount: 100,
      igvAmount: 0,
      totalAmount: 200,
    });
    const { xml } = buildInvoiceUbl({
      ...invoice,
      lines: [
        {
          description: 'a',
          quantity: 1,
          unitCode: 'ZZ',
          unitValue: 100,
          affectation: 'EXEMPT',
        },
      ],
    });
    expect(xml).toMatch(/catalogo07">20</);
    expect(xml).toContain('<cbc:Name>EXO</cbc:Name>');
  });
});

describe('notas de crédito / débito', () => {
  const note = {
    ...invoice,
    kind: 'CREDIT' as const,
    series: 'FC01',
    number: '1',
    reasonCode: '01',
    reasonDescription: 'Anulación de la operación',
    references: [{ typeCode: '01', series: 'F001', number: '00000123' }],
  };

  it('NC con una referencia: DiscrepancyResponse y BillingReference', () => {
    const { xml } = buildNoteUbl(note);
    expect(xml).toContain('<CreditNote ');
    expect(xml).toContain('<cbc:ReferenceID>F001-00000123</cbc:ReferenceID>');
    expect(xml).toMatch(/catalogo09">01</);
    expect(xml).toContain('<cac:InvoiceDocumentReference>');
    expect(xml).toContain('<cac:CreditNoteLine>');
  });

  it('ND usa RequestedMonetaryTotal', () => {
    const { xml } = buildNoteUbl({ ...note, kind: 'DEBIT', reasonCode: '02' });
    expect(xml).toContain('<DebitNote ');
    expect(xml).toContain('<cac:RequestedMonetaryTotal>');
    expect(xml).toMatch(/catalogo10">02</);
  });

  it('desde 01/01/2027 una NC/ND solo modifica un comprobante', () => {
    const two = [
      { typeCode: '01', series: 'F001', number: '1' },
      { typeCode: '01', series: 'F001', number: '2' },
    ];
    expect(() => assertNoteReferences('2026-12-31', two)).not.toThrow();
    expect(() => assertNoteReferences('2027-01-01', two)).toThrow(
      /solo puede modificar un comprobante/,
    );
    expect(() => assertNoteReferences('2026-12-31', [])).toThrow();
  });
});

describe('resumen diario, baja y plazos', () => {
  it('RC y RA con identificador AAAAMMDD-NNNNN', () => {
    const rc = buildDailySummaryXml({
      issuer,
      referenceDate: '2026-12-01',
      issueDate: '2026-12-02',
      correlative: 1,
      lines: [
        {
          typeCode: '03',
          series: 'B001',
          number: '15',
          customer: { docType: '1', docNumber: '12345678', name: '' },
          currencyCode: 'PEN',
          statusCode: '1',
          taxableAmount: 100,
          exemptAmount: 0,
          nonTaxableAmount: 0,
          igvAmount: 18,
          totalAmount: 118,
        },
      ],
    });
    expect(rc.documentId).toBe('RC-20261202-00001');
    expect(rc.xml).toContain(
      '<cbc:ReferenceDate>2026-12-01</cbc:ReferenceDate>',
    );
    expect(rc.xml).toContain('<cbc:ConditionCode>1</cbc:ConditionCode>');
    const ra = buildVoidedDocumentsXml({
      issuer,
      referenceDate: '2026-12-01',
      issueDate: '2026-12-03',
      correlative: 2,
      documents: [
        { typeCode: '01', series: 'F001', number: '9', reason: 'Error' },
      ],
    });
    expect(ra.documentId).toBe('RA-20261203-00002');
    expect(ra.xml).toContain('<sac:DocumentNumberID>9</sac:DocumentNumberID>');
  });

  it('plazos: factura 3 días; boleta, resumen y baja 7 días (desde el día siguiente)', () => {
    expect(cpeSendDeadline('FACTURA', '2026-12-30')).toBe('2027-01-02');
    expect(cpeSendDeadline('BOLETA', '2026-12-01')).toBe('2026-12-08');
    expect(cpeSendDeadline('COMUNICACION_BAJA', '2026-12-01')).toBe(
      '2026-12-08',
    );
  });

  it('monto en letras y tipo de documento del cliente', () => {
    expect(amountToWords(21001.5, 'PEN')).toBe(
      'SON: VEINTIUN MIL UNO CON 50/100 SOLES',
    );
    expect(amountToWords(1000000, 'PEN')).toBe(
      'SON: UN MILLON CON 00/100 SOLES',
    );
    expect(inferCustomerDocType('20100066603')).toBe('6');
    expect(inferCustomerDocType('12345678')).toBe('1');
    expect(inferCustomerDocType('12345678', '4')).toBe('4');
  });
});
