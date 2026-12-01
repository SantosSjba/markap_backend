import type { CpeProviderStructuredDocument } from '../../../application/ports/contabilidad-cpe-provider.port';
import type {
  CpeInvoiceDocument,
  CpeNoteDocument,
} from '../../../domain/utils/contabilidad-cpe-ubl.util';
import {
  buildNubefactAnulacion,
  buildNubefactComprobante,
  buildNubefactConsulta,
  mapNubefactResult,
  mergeNubefactResults,
  nubefactErrorFrom,
} from './nubefact.mapper';

const issuer = {
  docType: '6',
  docNumber: '20601234565',
  name: 'MARKAP DEMO S.A.C.',
};

const factura: CpeInvoiceDocument = {
  typeCode: '01',
  series: 'F001',
  number: '00000123',
  issueDate: '2026-03-15',
  currencyCode: 'PEN',
  issuer,
  customer: {
    docType: '6',
    docNumber: '20100066603',
    name: 'CLIENTE SAC',
    address: 'Av. Lima 100',
  },
  // 2026: IGV 15.5 % + IPM 2.5 % → se informa el tributo 1000 al 18 %.
  igvPercent: 15.5 + 2.5,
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

const asInvoice = (
  data: CpeInvoiceDocument,
  extra: Partial<
    Extract<CpeProviderStructuredDocument, { kind: 'INVOICE' }>
  > = {},
): CpeProviderStructuredDocument => ({
  kind: 'INVOICE',
  data,
  exchangeRate: null,
  ...extra,
});

describe('Nubefact: armado de generar_comprobante', () => {
  it('factura gravada 2026 (IGV + IPM) se informa al 18 %', () => {
    const body = buildNubefactComprobante(asInvoice(factura));
    expect(body).toMatchObject({
      operacion: 'generar_comprobante',
      tipo_de_comprobante: 1,
      serie: 'F001',
      numero: 123,
      sunat_transaction: 1,
      cliente_tipo_de_documento: '6',
      cliente_numero_de_documento: '20100066603',
      cliente_denominacion: 'CLIENTE SAC',
      cliente_direccion: 'Av. Lima 100',
      fecha_de_emision: '15-03-2026',
      moneda: 1,
      tipo_de_cambio: '',
      porcentaje_de_igv: 18,
      total_gravada: 1000,
      total_exonerada: '',
      total_inafecta: '',
      total_igv: 180,
      total: 1180,
      detraccion: false,
      enviar_automaticamente_a_la_sunat: true,
      codigo_unico: 'F001-00000123',
      condiciones_de_pago: 'CONTADO',
    });
    expect(body.items).toEqual([
      expect.objectContaining({
        unidad_de_medida: 'ZZ',
        descripcion: 'Diseño de interiores',
        cantidad: 1,
        valor_unitario: 1000,
        precio_unitario: 1180,
        subtotal: 1000,
        tipo_de_igv: 1,
        igv: 180,
        total: 1180,
      }),
    ]);
    expect(body).not.toHaveProperty('venta_al_credito');
  });

  it('boleta a DNI y boleta a «varios»', () => {
    const boleta: CpeInvoiceDocument = {
      ...factura,
      typeCode: '03',
      series: 'B001',
      number: '45',
      customer: { docType: '1', docNumber: '45678912', name: 'JUAN PÉREZ' },
      lines: [{ ...factura.lines[0], unitValue: 100 }],
    };
    const body = buildNubefactComprobante(asInvoice(boleta));
    expect(body).toMatchObject({
      tipo_de_comprobante: 2,
      serie: 'B001',
      numero: 45,
      cliente_tipo_de_documento: '1',
      cliente_numero_de_documento: '45678912',
      total_gravada: 100,
      total_igv: 18,
      total: 118,
    });
    const varios = buildNubefactComprobante(
      asInvoice({
        ...boleta,
        customer: { docType: '0', docNumber: '', name: '' },
      }),
    );
    expect(varios.cliente_tipo_de_documento).toBe('-');
    expect(varios.cliente_denominacion).toBe('CLIENTES VARIOS');
  });

  it('exonerado e inafecto usan tipo_de_igv 8 y 9', () => {
    const body = buildNubefactComprobante(
      asInvoice({
        ...factura,
        lines: [
          { ...factura.lines[0], affectation: 'EXEMPT', unitValue: 200 },
          { ...factura.lines[0], affectation: 'NON_TAXABLE', unitValue: 50 },
        ],
      }),
    );
    expect(body.items.map((i) => i.tipo_de_igv)).toEqual([8, 9]);
    expect(body).toMatchObject({
      total_gravada: '',
      total_exonerada: 200,
      total_inafecta: 50,
      total_igv: 0,
      total: 250,
    });
  });

  it('nota de crédito que modifica un solo comprobante', () => {
    const note: CpeNoteDocument = {
      kind: 'CREDIT',
      series: 'FC01',
      number: '7',
      issueDate: '2027-01-05',
      currencyCode: 'PEN',
      issuer,
      customer: factura.customer,
      igvPercent: 18,
      lines: [
        {
          description: 'Anulación de la operación',
          quantity: 1,
          unitCode: 'ZZ',
          unitValue: 1000,
          affectation: 'TAXABLE',
        },
      ],
      reasonCode: '01',
      reasonDescription: 'Anulación de la operación',
      references: [{ typeCode: '01', series: 'F001', number: '00000123' }],
    };
    const body = buildNubefactComprobante({
      kind: 'NOTE',
      data: note,
      exchangeRate: null,
    });
    expect(body).toMatchObject({
      tipo_de_comprobante: 3,
      serie: 'FC01',
      numero: 7,
      documento_que_se_modifica_tipo: 1,
      documento_que_se_modifica_serie: 'F001',
      documento_que_se_modifica_numero: 123,
      tipo_de_nota_de_credito: 1,
      tipo_de_nota_de_debito: '',
      observaciones: 'Anulación de la operación',
      total: 1180,
    });
    const debit = buildNubefactComprobante({
      kind: 'NOTE',
      data: {
        ...note,
        kind: 'DEBIT',
        series: 'FD01',
        reasonCode: '02',
        references: [{ typeCode: '03', series: 'B001', number: '45' }],
      },
      exchangeRate: null,
    });
    expect(debit).toMatchObject({
      tipo_de_comprobante: 4,
      documento_que_se_modifica_tipo: 2,
      tipo_de_nota_de_debito: 2,
      tipo_de_nota_de_credito: '',
    });
  });

  it('factura en dólares con tipo de cambio (3 decimales)', () => {
    const usd = { ...factura, currencyCode: 'USD' };
    const body = buildNubefactComprobante(
      asInvoice(usd, { exchangeRate: 3.7564 }),
    );
    expect(body).toMatchObject({
      moneda: 2,
      tipo_de_cambio: 3.756,
      total: 1180,
    });
    expect(() => buildNubefactComprobante(asInvoice(usd))).toThrow(
      /tipo de cambio/,
    );
  });

  it('detracción (servicios 12 %, código 022) a crédito con cuota neta', () => {
    const body = buildNubefactComprobante(
      asInvoice({
        ...factura,
        dueDate: '2026-04-14',
        detraccion: {
          goodsServiceCode: '022',
          ratePercent: 12,
          amountPen: 141.6,
          bankAccount: '00-000-123456',
        },
        installments: [{ amount: 1038.4, dueDate: '2026-04-14' }],
      }),
    );
    expect(body).toMatchObject({
      sunat_transaction: 30,
      detraccion: true,
      detraccion_tipo: 22,
      detraccion_porcentaje: 12,
      detraccion_total: 141.6,
      medio_de_pago_detraccion: 1,
      fecha_de_vencimiento: '14-04-2026',
      condiciones_de_pago: 'CRÉDITO',
      venta_al_credito: [
        { cuota: 1, fecha_de_pago: '14-04-2026', importe: 1038.4 },
      ],
      total: 1180,
    });
  });

  it('consulta y anulación usan tipo, serie y número sin ceros', () => {
    expect(
      buildNubefactConsulta({ typeCode: '03', series: 'B001', number: '045' }),
    ).toEqual({
      operacion: 'consultar_comprobante',
      tipo_de_comprobante: 2,
      serie: 'B001',
      numero: 45,
    });
    expect(
      buildNubefactAnulacion({
        typeCode: '01',
        series: 'F001',
        number: '00000123',
        reason: 'Error en el RUC del cliente',
      }),
    ).toEqual({
      operacion: 'generar_anulacion',
      tipo_de_comprobante: 1,
      serie: 'F001',
      numero: 123,
      motivo: 'Error en el RUC del cliente',
      codigo_unico: '',
    });
  });
});

describe('Nubefact: respuestas', () => {
  const now = new Date('2026-12-01T15:00:00.000Z');

  it('aceptada por SUNAT → ACCEPTED con enlaces, QR y hash', () => {
    const r = mapNubefactResult(
      {
        tipo_de_comprobante: 1,
        serie: 'F001',
        numero: 123,
        enlace: 'https://www.nubefact.com/cpe/abc',
        enlace_del_pdf: 'https://www.nubefact.com/cpe/abc.pdf',
        enlace_del_xml: 'https://www.nubefact.com/cpe/abc.xml',
        enlace_del_cdr: 'https://www.nubefact.com/cpe/abc.cdr',
        aceptada_por_sunat: true,
        sunat_description: 'La Factura numero F001-123, ha sido aceptada',
        sunat_note: null,
        sunat_responsecode: '0',
        sunat_soap_error: '',
        cadena_para_codigo_qr:
          '20601234565 | 01 | F001 | 123 | 180.00 | 1180.00',
        codigo_hash: 'xMLFMnbgp1/bHEy572RKRTE9hPY=',
      },
      now,
    );
    expect(r).toEqual({
      sunatStatus: 'ACCEPTED',
      responseCode: '0',
      responseMessage: 'La Factura numero F001-123, ha sido aceptada',
      cdrReference: 'https://www.nubefact.com/cpe/abc.cdr',
      cdrContent: null,
      ticket: null,
      isSimulated: false,
      sentAt: now,
      acceptedAt: now,
      pdfUrl: 'https://www.nubefact.com/cpe/abc.pdf',
      xmlUrl: 'https://www.nubefact.com/cpe/abc.xml',
      cdrUrl: 'https://www.nubefact.com/cpe/abc.cdr',
      qrContent: '20601234565 | 01 | F001 | 123 | 180.00 | 1180.00',
      hashCode: 'xMLFMnbgp1/bHEy572RKRTE9hPY=',
    });
  });

  it('aceptada con observaciones → OBSERVED', () => {
    const r = mapNubefactResult(
      {
        aceptada_por_sunat: true,
        sunat_description: 'Aceptada',
        sunat_note: '4252 - El dato ingresado como atributo no corresponde',
        sunat_responsecode: '0',
      },
      now,
    );
    expect(r.sunatStatus).toBe('OBSERVED');
    expect(r.responseMessage).toContain('Observaciones: 4252');
  });

  it('rechazada (código 2000–3999) → REJECTED', () => {
    const r = mapNubefactResult(
      {
        aceptada_por_sunat: false,
        sunat_description: 'El numero de RUC del receptor no existe',
        sunat_responsecode: '2017',
        sunat_soap_error: '',
      },
      now,
    );
    expect(r).toMatchObject({
      sunatStatus: 'REJECTED',
      responseCode: '2017',
      acceptedAt: null,
      isSimulated: false,
    });
  });

  it('sin respuesta de SUNAT aún → SENT (pendiente)', () => {
    const r = mapNubefactResult(
      {
        aceptada_por_sunat: false,
        sunat_description: null,
        sunat_responsecode: null,
        sunat_soap_error: '',
        enlace_del_pdf: 'https://www.nubefact.com/cpe/abc.pdf',
      },
      now,
    );
    expect(r).toMatchObject({
      sunatStatus: 'SENT',
      responseCode: '',
      acceptedAt: null,
      pdfUrl: 'https://www.nubefact.com/cpe/abc.pdf',
    });
    expect(r.responseMessage).toMatch(/Consultar estado/);
  });

  it('anulación: ticket y combinación de varias respuestas', () => {
    const a = mapNubefactResult(
      { aceptada_por_sunat: true, sunat_ticket_numero: '1500000000001' },
      now,
    );
    const b = mapNubefactResult(
      { aceptada_por_sunat: false, sunat_ticket_numero: '1500000000002' },
      now,
    );
    expect(a.ticket).toBe('1500000000001');
    const merged = mergeNubefactResults(
      [
        { ref: 'F001-1', result: a },
        { ref: 'F001-2', result: b },
      ],
      now,
    );
    expect(merged.sunatStatus).toBe('SENT');
    expect(merged.ticket).toBe('1500000000001,1500000000002');
    expect(merged.responseMessage).toContain('F001-1:');
  });

  it('errores { errors, codigo } → mensajes en español', () => {
    const token = nubefactErrorFrom(
      { errors: 'El token no es válido', codigo: 10 },
      401,
    );
    expect(token).toMatchObject({
      code: 10,
      isAuthError: true,
      retryable: false,
    });
    expect(token?.message).toMatch(/TOKEN/);
    expect(nubefactErrorFrom({ errors: 'x', codigo: 40 }, 500)?.retryable).toBe(
      true,
    );
    expect(nubefactErrorFrom({}, 404)?.isAuthError).toBe(true);
    expect(nubefactErrorFrom({ aceptada_por_sunat: true }, 200)).toBeNull();
  });
});
