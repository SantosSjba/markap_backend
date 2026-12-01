import {
  allocateCorrelative,
  documentNumberViolation,
  formatCorrelative,
  normalizeDocumentType,
  salesSeriesKeyFor,
  seriesFormatViolation,
  seriesKeyFormatViolation,
  sunatDocumentCode,
} from './contabilidad-document-series.util';
import {
  identityDocumentViolation,
  inferIdentityDocType,
  isValidRuc,
  rucCheckDigit,
  salesCustomerViolation,
} from './contabilidad-identity-document.util';

describe('RUC: dígito verificador (módulo 11)', () => {
  it.each([
    '20601234565',
    '20100070970',
    '20131312955',
    '20100047218',
    '10467793549',
  ])('%s es válido', (ruc) => {
    expect(isValidRuc(ruc)).toBe(true);
  });

  it.each([
    ['20601234560', 'dígito verificador incorrecto'],
    ['2060123456', 'menos de 11 dígitos'],
    ['30601234565', 'prefijo inexistente'],
  ])('%s no es válido (%s)', (ruc) => {
    expect(isValidRuc(ruc)).toBe(false);
  });

  it('calcula el dígito con los pesos 5,4,3,2,7,6,5,4,3,2', () => {
    expect(rucCheckDigit('2060123456')).toBe(5);
    expect(rucCheckDigit('2010007097')).toBe(0);
  });
});

describe('Documento de identidad (tabla 2)', () => {
  it('DNI: 8 dígitos', () => {
    expect(identityDocumentViolation('1', '45678912')).toBeNull();
    expect(identityDocumentViolation('1', '4567891')).toBe(
      'El DNI debe tener 8 dígitos.',
    );
  });

  it('RUC con dígito incorrecto', () => {
    expect(identityDocumentViolation('6', '20601234560')).toBe(
      'El RUC no es válido (dígito verificador incorrecto).',
    );
  });

  it('deduce el tipo por la forma del número', () => {
    expect(inferIdentityDocType('20601234565')).toBe('6');
    expect(inferIdentityDocType('45678912')).toBe('1');
    expect(inferIdentityDocType('X1234')).toBe('0');
  });

  it('factura solo a RUC; boleta a DNI o “varios” por debajo de S/ 700', () => {
    expect(
      salesCustomerViolation({
        documentType: 'FACTURA',
        customerDocType: '1',
        totalPen: 100,
      }),
    ).toMatch(/RUC/);
    expect(
      salesCustomerViolation({
        documentType: 'BOLETA',
        customerDocType: '1',
        totalPen: 5000,
      }),
    ).toBeNull();
    expect(
      salesCustomerViolation({
        documentType: 'BOLETA',
        customerDocType: '0',
        totalPen: 699.99,
      }),
    ).toBeNull();
    expect(
      salesCustomerViolation({
        documentType: 'BOLETA',
        customerDocType: '0',
        totalPen: 700,
      }),
    ).toMatch(/identificar al cliente/);
  });
});

describe('Tipos de comprobante (tabla 10) y series', () => {
  it('códigos de la tabla 10 y normalización', () => {
    expect(sunatDocumentCode('FACTURA')).toBe('01');
    expect(sunatDocumentCode('RECIBO_HONORARIOS')).toBe('02');
    expect(sunatDocumentCode('BOLETA')).toBe('03');
    expect(sunatDocumentCode('NOTA_CREDITO')).toBe('07');
    expect(sunatDocumentCode('NOTA_DEBITO')).toBe('08');
    expect(sunatDocumentCode('TICKET')).toBe('12');
    expect(normalizeDocumentType('01')).toBe('FACTURA');
    expect(normalizeDocumentType('3')).toBe('BOLETA');
    expect(normalizeDocumentType('boleta')).toBe('BOLETA');
  });

  it('ventas: F### para facturas, B### para boletas', () => {
    expect(
      seriesFormatViolation({
        context: 'SALES',
        documentType: 'FACTURA',
        series: 'F001',
      }),
    ).toBeNull();
    expect(
      seriesFormatViolation({
        context: 'SALES',
        documentType: 'FACTURA',
        series: 'B001',
      }),
    ).toMatch(/serie F/);
    expect(
      seriesFormatViolation({
        context: 'SALES',
        documentType: 'BOLETA',
        series: 'B001',
      }),
    ).toBeNull();
    expect(
      seriesFormatViolation({
        context: 'SALES',
        documentType: 'BOLETA',
        series: '0001',
      }),
    ).toBeNull();
  });

  it('notas siguen la serie del comprobante que modifican', () => {
    expect(
      seriesFormatViolation({
        context: 'SALES',
        documentType: 'NOTA_CREDITO',
        series: 'FC01',
        referencedDocumentType: 'FACTURA',
      }),
    ).toBeNull();
    expect(
      seriesFormatViolation({
        context: 'SALES',
        documentType: 'NOTA_CREDITO',
        series: 'FC01',
        referencedDocumentType: 'BOLETA',
      }),
    ).toMatch(/serie B/);
    expect(salesSeriesKeyFor('NOTA_CREDITO', 'BOLETA')).toBe(
      'SALES_RECEIPT_CREDIT_NOTE',
    );
    expect(seriesKeyFormatViolation('SALES_RECEIPT', 'F001')).toMatch(
      /serie B/,
    );
  });

  it('compras: E001 en recibos por honorarios y facturas del portal SUNAT', () => {
    expect(
      seriesFormatViolation({
        context: 'PURCHASE',
        documentType: 'RECIBO_HONORARIOS',
        series: 'E001',
      }),
    ).toBeNull();
    expect(
      seriesFormatViolation({
        context: 'PURCHASE',
        documentType: 'FACTURA',
        series: 'E001',
      }),
    ).toBeNull();
    expect(
      seriesFormatViolation({
        context: 'SALES',
        documentType: 'FACTURA',
        series: 'E001',
      }),
    ).not.toBeNull();
  });

  it('número: hasta 8 dígitos', () => {
    expect(documentNumberViolation('FACTURA', '123')).toBeNull();
    expect(documentNumberViolation('FACTURA', '123456789')).not.toBeNull();
    expect(documentNumberViolation('FACTURA', 'A12')).not.toBeNull();
  });
});

describe('Correlativo automático', () => {
  it('formatea con ceros a la izquierda', () => {
    expect(formatCorrelative(7, 8)).toBe('00000007');
    expect(formatCorrelative(7, 0)).toBe('7');
  });

  it('asigna last + 1 y salta números ya usados (con o sin ceros)', async () => {
    const used = new Set(['00000011', '12']);
    const next = await allocateCorrelative(10, 8, (formatted, plain) =>
      Promise.resolve(used.has(formatted) || used.has(plain)),
    );
    expect(next).toEqual({ value: 13, formatted: '00000013' });
  });

  it('primer número de una serie nueva', async () => {
    const next = await allocateCorrelative(0, 8, () => Promise.resolve(false));
    expect(next).toEqual({ value: 1, formatted: '00000001' });
  });
});
