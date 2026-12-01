import { BadRequestException } from '@nestjs/common';
import type { PinoLogger } from 'nestjs-pino';
import type { CpeProviderSendInput } from '../../../application/ports/contabilidad-cpe-provider.port';
import type { ContabilidadCpeProviderConfigDto } from '../../../domain/repositories/contabilidad-cpe.repository';
import type { CpeInvoiceDocument } from '../../../domain/utils/contabilidad-cpe-ubl.util';
import {
  CpeTransportError,
  type CpeHttpResponse,
  type CpeHttpTransport,
} from '../cpe-http.transport';
import { ContabilidadCpeNubefactProvider } from './contabilidad-cpe-nubefact.provider';

const RUTA = 'https://api.nubefact.com/api/v1/0f1e2d3c-prueba';
const TOKEN = 'tok_SECRETO_123456';

const config: ContabilidadCpeProviderConfigDto = {
  id: 'cfg',
  legalEntityId: 'le',
  legalEntityCode: 'MAIN',
  legalEntityRuc: '20601234565',
  providerCode: 'NUBEFACT',
  apiBaseUrl: RUTA,
  apiTokenHint: '••••••••',
  hasApiToken: true,
  secretReentryRequired: false,
  certificateHint: null,
  useSandbox: true,
  isActive: true,
  autoEmitOnCreate: false,
  detractionAccount: null,
  lastTestAt: null,
  lastTestOk: null,
  lastTestMessage: null,
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const factura: CpeInvoiceDocument = {
  typeCode: '01',
  series: 'F001',
  number: '00000123',
  issueDate: '2026-12-01',
  currencyCode: 'PEN',
  issuer: { docType: '6', docNumber: '20601234565', name: 'MARKAP' },
  customer: { docType: '6', docNumber: '20100066603', name: 'CLIENTE SAC' },
  igvPercent: 18,
  lines: [
    {
      description: 'Servicio',
      quantity: 1,
      unitCode: 'ZZ',
      unitValue: 100,
      affectation: 'TAXABLE',
    },
  ],
};

const sendInput: CpeProviderSendInput = {
  kind: 'DOCUMENT',
  xml: '<Invoice/>',
  documentRef: 'F001-00000123',
  fileName: '20601234565-01-F001-00000123',
  config,
  apiToken: TOKEN,
  document: { kind: 'INVOICE', data: factura, exchangeRate: null },
};

type Step = CpeHttpResponse | Error;

/** Transporte simulado: responde en orden y guarda cada solicitud. */
function fakeTransport(steps: Step[]) {
  const calls: {
    url: string;
    headers: Record<string, string>;
    body: Record<string, unknown>;
  }[] = [];
  const transport: CpeHttpTransport = {
    postJson(url, headers, body) {
      calls.push({ url, headers, body: body as Record<string, unknown> });
      const step = steps.shift();
      if (!step) throw new Error('Sin respuesta preparada');
      if (step instanceof Error) return Promise.reject(step);
      return Promise.resolve(step);
    },
  };
  return { transport, calls };
}

function fakeLogger() {
  const entries: unknown[] = [];
  const logger = {
    info: (...args: unknown[]) => entries.push(args),
    warn: (...args: unknown[]) => entries.push(args),
  } as unknown as PinoLogger;
  return { logger, entries };
}

const provider = (transport: CpeHttpTransport, logger?: PinoLogger) =>
  new ContabilidadCpeNubefactProvider(
    transport,
    { retries: 2, retryDelayMs: 0, timeoutMs: 1000 },
    logger,
  );

const accepted = {
  status: 200,
  body: {
    aceptada_por_sunat: true,
    sunat_description: 'La Factura numero F001-123, ha sido aceptada',
    sunat_responsecode: '0',
    enlace_del_pdf: 'https://x/pdf',
    enlace_del_xml: 'https://x/xml',
    enlace_del_cdr: 'https://x/cdr',
  },
};

describe('ContabilidadCpeNubefactProvider', () => {
  it('envía a la RUTA con el encabezado Token y mapea la aceptación', async () => {
    const { transport, calls } = fakeTransport([accepted]);
    const { logger, entries } = fakeLogger();
    const out = await provider(transport, logger).send(sendInput);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(RUTA);
    expect(calls[0].headers).toEqual({
      Authorization: `Token token="${TOKEN}"`,
    });
    expect(calls[0].body).toMatchObject({
      operacion: 'generar_comprobante',
      serie: 'F001',
      numero: 123,
    });
    expect(out).toMatchObject({
      sunatStatus: 'ACCEPTED',
      isSimulated: false,
      pdfUrl: 'https://x/pdf',
      cdrUrl: 'https://x/cdr',
    });
    // El token nunca aparece en los logs.
    expect(JSON.stringify(entries)).not.toContain(TOKEN);
    expect(entries.length).toBeGreaterThan(0);
  });

  it('pendiente al enviar y aceptado al consultar estado', async () => {
    const { transport, calls } = fakeTransport([
      {
        status: 200,
        body: { aceptada_por_sunat: false, sunat_responsecode: '' },
      },
      accepted,
    ]);
    const p = provider(transport);
    const first = await p.send(sendInput);
    expect(first.sunatStatus).toBe('SENT');
    const second = await p.queryStatus({
      kind: 'DOCUMENT',
      documentRef: 'F001-00000123',
      document: { typeCode: '01', series: 'F001', number: '00000123' },
      ticket: null,
      config,
      apiToken: TOKEN,
    });
    expect(calls[1].body).toEqual({
      operacion: 'consultar_comprobante',
      tipo_de_comprobante: 1,
      serie: 'F001',
      numero: 123,
    });
    expect(second.sunatStatus).toBe('ACCEPTED');
  });

  it('idempotente: si ya existe (código 23) consulta en lugar de duplicar', async () => {
    const { transport, calls } = fakeTransport([
      { status: 400, body: { errors: 'Este documento ya existe', codigo: 23 } },
      accepted,
    ]);
    const out = await provider(transport).send(sendInput);
    expect(calls.map((c) => c.body.operacion)).toEqual([
      'generar_comprobante',
      'consultar_comprobante',
    ]);
    expect(out.sunatStatus).toBe('ACCEPTED');
  });

  it('reintenta ante caídas de red y responde al tercer intento', async () => {
    const { transport, calls } = fakeTransport([
      new CpeTransportError('Sin respuesta después de 1 s.', true),
      { status: 502, body: {} },
      accepted,
    ]);
    const out = await provider(transport).send(sendInput);
    expect(calls).toHaveLength(3);
    expect(out.sunatStatus).toBe('ACCEPTED');
  });

  it('formato inválido (20) → error 400 en español, sin reintentos', async () => {
    const { transport, calls } = fakeTransport([
      {
        status: 400,
        body: { errors: 'El campo serie es inválido', codigo: 20 },
      },
    ]);
    await expect(provider(transport).send(sendInput)).rejects.toThrow(
      /no cumple el formato.*serie es inválido/,
    );
    expect(calls).toHaveLength(1);
  });

  it('sin token o con RUTA sin https no llama al proveedor', async () => {
    const { transport, calls } = fakeTransport([]);
    await expect(
      provider(transport).send({ ...sendInput, apiToken: null }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      provider(transport).send({
        ...sendInput,
        config: { ...config, apiBaseUrl: 'http://api.nubefact.com/x' },
      }),
    ).rejects.toThrow(/https/);
    expect(calls).toHaveLength(0);
  });

  it('el resumen diario no se envía (Nubefact lo arma)', async () => {
    const { transport } = fakeTransport([]);
    await expect(
      provider(transport).send({ ...sendInput, kind: 'DAILY_SUMMARY' }),
    ).rejects.toThrow(/una por una/);
  });

  it('baja: una anulación por comprobante, con ticket', async () => {
    const { transport, calls } = fakeTransport([
      {
        status: 200,
        body: { aceptada_por_sunat: false, sunat_ticket_numero: '111' },
      },
      {
        status: 200,
        body: { aceptada_por_sunat: false, sunat_ticket_numero: '222' },
      },
    ]);
    const out = await provider(transport).send({
      ...sendInput,
      kind: 'VOIDED_DOCUMENTS',
      document: null,
      voided: [
        { typeCode: '01', series: 'F001', number: '1', reason: 'Error' },
        { typeCode: '03', series: 'B001', number: '2', reason: 'Error' },
      ],
    });
    expect(
      calls.map((c) => [c.body.operacion, c.body.tipo_de_comprobante]),
    ).toEqual([
      ['generar_anulacion', 1],
      ['generar_anulacion', 2],
    ]);
    expect(out).toMatchObject({ sunatStatus: 'SENT', ticket: '111,222' });
  });

  describe('Probar conexión', () => {
    it('«no existe» (24) = credenciales válidas', async () => {
      const { transport, calls } = fakeTransport([
        { status: 400, body: { errors: 'No existe', codigo: 24 } },
      ]);
      const r = await provider(transport).testConnection({
        config,
        apiToken: TOKEN,
      });
      expect(r.ok).toBe(true);
      expect(calls[0].body.operacion).toBe('consultar_comprobante');
    });

    it('token incorrecto (10) o HTTP 401 = falla de autenticación', async () => {
      const a = fakeTransport([
        { status: 401, body: { errors: 'token incorrecto', codigo: 10 } },
      ]);
      const r1 = await provider(a.transport).testConnection({
        config,
        apiToken: TOKEN,
      });
      expect(r1.ok).toBe(false);
      expect(r1.message).toMatch(/TOKEN/);
      const b = fakeTransport([{ status: 401, body: {} }]);
      const r2 = await provider(b.transport).testConnection({
        config,
        apiToken: TOKEN,
      });
      expect(r2.ok).toBe(false);
    });

    it('RUTA incorrecta (11 / 404), cuenta suspendida y sin red', async () => {
      const route = fakeTransport([{ status: 404, body: { codigo: 11 } }]);
      expect(
        (
          await provider(route.transport).testConnection({
            config,
            apiToken: TOKEN,
          })
        ).message,
      ).toMatch(/RUTA/);
      const suspended = fakeTransport([
        { status: 400, body: { errors: 'Suspendida', codigo: 50 } },
      ]);
      expect(
        (
          await provider(suspended.transport).testConnection({
            config,
            apiToken: TOKEN,
          })
        ).ok,
      ).toBe(false);
      const offline = fakeTransport([
        new CpeTransportError('No se pudo conectar.', false),
      ]);
      const r = await provider(offline.transport).testConnection({
        config,
        apiToken: TOKEN,
      });
      expect(r.ok).toBe(false);
      expect(r.message).toMatch(/No se pudo conectar con la RUTA/);
      // La prueba no reintenta.
      expect(offline.calls).toHaveLength(1);
    });

    it('sin token: no llama y explica qué falta', async () => {
      const { transport, calls } = fakeTransport([]);
      const r = await provider(transport).testConnection({
        config,
        apiToken: null,
      });
      expect(r.ok).toBe(false);
      expect(r.message).toMatch(/TOKEN/);
      expect(calls).toHaveLength(0);
    });
  });
});
