import {
  BadRequestException,
  Inject,
  Injectable,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type {
  ContabilidadCpeProvider,
  CpeProviderCapabilities,
  CpeProviderQueryInput,
  CpeProviderSendInput,
  CpeProviderSendOutput,
  CpeProviderTestResult,
  CpeProviderVoidedDocument,
} from '../../../application/ports/contabilidad-cpe-provider.port';
import { CONTABILIDAD_CPE_PROVIDER } from '../../../domain/constants/contabilidad-cpe.defaults';
import type { ContabilidadCpeProviderConfigDto } from '../../../domain/repositories/contabilidad-cpe.repository';
import {
  CONTABILIDAD_CPE_HTTP_TRANSPORT,
  CpeTransportError,
  fetchCpeHttpTransport,
  type CpeHttpTransport,
} from '../cpe-http.transport';
import {
  buildNubefactAnulacion,
  buildNubefactComprobante,
  buildNubefactConsulta,
  buildNubefactConsultaAnulacion,
  mapNubefactResult,
  mergeNubefactResults,
  NUBEFACT_ERROR_CODE,
  NubefactApiError,
  nubefactErrorFrom,
} from './nubefact.mapper';

export interface NubefactProviderOptions {
  timeoutMs: number;
  /** Reintentos ante errores transitorios (red, 5xx, error interno 40). */
  retries: number;
  /** Espera base entre reintentos (se multiplica por el intento). */
  retryDelayMs: number;
}

export const NUBEFACT_PROVIDER_OPTIONS = Symbol('NUBEFACT_PROVIDER_OPTIONS');

const DEFAULT_OPTIONS: NubefactProviderOptions = {
  timeoutMs: 20_000,
  retries: 2,
  retryDelayMs: 800,
};

/** Serie y número ficticios para «Probar conexión» (no se crea nada). */
const TEST_DOCUMENT = { typeCode: '01', series: 'F999', number: '99999999' };

/**
 * Adaptador Nubefact (PSE/OSE). Nubefact arma, firma y envía el XML a SUNAT:
 * se le entrega el comprobante estructurado en JSON (API v1). El token nunca
 * se registra en logs ni en mensajes de error.
 */
@Injectable()
export class ContabilidadCpeNubefactProvider implements ContabilidadCpeProvider {
  readonly code = CONTABILIDAD_CPE_PROVIDER.NUBEFACT;
  readonly capabilities: CpeProviderCapabilities = {
    requiresCredentials: true,
    // Nubefact informa las boletas una por una (y arma el resumen él mismo).
    usesDailySummary: false,
    voidsBoletas: true,
    supportsStatusQuery: true,
  };
  private readonly transport: CpeHttpTransport;
  private readonly options: NubefactProviderOptions;

  constructor(
    @Optional()
    @Inject(CONTABILIDAD_CPE_HTTP_TRANSPORT)
    transport?: CpeHttpTransport,
    @Optional()
    @Inject(NUBEFACT_PROVIDER_OPTIONS)
    options?: Partial<NubefactProviderOptions>,
    @Optional() private readonly logger?: PinoLogger,
  ) {
    this.transport = transport ?? fetchCpeHttpTransport;
    this.options = { ...DEFAULT_OPTIONS, ...(options ?? {}) };
  }

  async send(input: CpeProviderSendInput): Promise<CpeProviderSendOutput> {
    const credentials = this.credentials(input.config, input.apiToken);
    if (input.kind === 'DAILY_SUMMARY') {
      throw new BadRequestException(
        'Con Nubefact las boletas se envían una por una al emitirlas; Nubefact arma el resumen diario. No es necesario enviarlo desde MARKAP.',
      );
    }
    if (input.kind === 'VOIDED_DOCUMENTS') {
      return this.voidDocuments(credentials, input.voided ?? []);
    }
    if (!input.document) {
      throw new BadRequestException(
        'Faltan los datos del comprobante para enviarlo a Nubefact.',
      );
    }
    let body: ReturnType<typeof buildNubefactComprobante>;
    try {
      body = buildNubefactComprobante(input.document);
    } catch (e) {
      throw new BadRequestException(
        e instanceof Error ? e.message : 'Comprobante no válido para Nubefact.',
      );
    }
    const ref = { series: body.serie, number: String(body.numero) };
    const typeCode =
      input.document.kind === 'INVOICE'
        ? input.document.data.typeCode
        : input.document.data.kind === 'CREDIT'
          ? '07'
          : '08';
    try {
      const response = await this.call(credentials, body, input.documentRef);
      return mapNubefactResult(response, new Date());
    } catch (e) {
      // Idempotencia por serie-número: si ya existe (reintento o envío
      // anterior), se consulta su estado en lugar de duplicarlo.
      if (
        e instanceof NubefactApiError &&
        e.code === NUBEFACT_ERROR_CODE.YA_EXISTE
      ) {
        try {
          return await this.consult(credentials, { typeCode, ...ref });
        } catch (inner) {
          throw this.toHttpError(inner);
        }
      }
      // Sin respuesta tras los reintentos: puede haberse creado igual.
      if (e instanceof CpeTransportError) {
        try {
          return await this.consult(credentials, { typeCode, ...ref });
        } catch {
          throw new ServiceUnavailableException(
            `No se pudo conectar con Nubefact (${e.message}). El comprobante no se registró como enviado; vuelva a intentarlo.`,
          );
        }
      }
      throw this.toHttpError(e);
    }
  }

  async queryStatus(
    input: CpeProviderQueryInput,
  ): Promise<CpeProviderSendOutput> {
    const credentials = this.credentials(input.config, input.apiToken);
    try {
      if (input.kind === 'VOIDED_DOCUMENTS') {
        const docs = input.voided ?? [];
        if (!docs.length) {
          throw new BadRequestException(
            'No se encontraron los comprobantes de la baja para consultar.',
          );
        }
        const results: { ref: string; result: CpeProviderSendOutput }[] = [];
        for (const doc of docs) {
          const response = await this.call(
            credentials,
            buildNubefactConsultaAnulacion(doc),
            `${doc.series}-${doc.number}`,
          );
          results.push({
            ref: `${doc.series}-${doc.number}`,
            result: mapNubefactResult(response, new Date()),
          });
        }
        return mergeNubefactResults(results, new Date());
      }
      if (!input.document) {
        throw new BadRequestException(
          'Este registro no tiene un comprobante que consultar.',
        );
      }
      return await this.consult(credentials, input.document);
    } catch (e) {
      throw this.toHttpError(e);
    }
  }

  /**
   * Consulta un comprobante inexistente: si Nubefact responde «no existe» (24)
   * las credenciales son válidas; token/RUTA incorrectos devuelven 10/11 o 401/404.
   */
  async testConnection(input: {
    config: ContabilidadCpeProviderConfigDto;
    apiToken: string | null;
  }): Promise<CpeProviderTestResult> {
    let credentials: { url: string; token: string };
    try {
      credentials = this.credentials(input.config, input.apiToken);
    } catch (e) {
      return {
        ok: false,
        message: e instanceof Error ? e.message : 'Configuración incompleta.',
      };
    }
    try {
      await this.call(
        credentials,
        buildNubefactConsulta(TEST_DOCUMENT),
        'prueba-conexion',
        0,
      );
      return {
        ok: true,
        message: 'Conexión correcta: Nubefact aceptó la RUTA y el TOKEN.',
      };
    } catch (e) {
      return interpretNubefactTestError(e);
    }
  }

  // ----------------------------------------------------------------

  private credentials(
    config: ContabilidadCpeProviderConfigDto,
    apiToken: string | null,
  ): { url: string; token: string } {
    const url = config.apiBaseUrl?.trim() ?? '';
    if (!url) {
      throw new BadRequestException(
        'Falta la RUTA de Nubefact. Cópiela desde el panel de Nubefact, opción «API (Integración)».',
      );
    }
    if (!/^https:\/\/[^\s]+$/i.test(url)) {
      throw new BadRequestException(
        'La RUTA de Nubefact debe empezar con https:// y no tener espacios.',
      );
    }
    const token = apiToken?.trim() ?? '';
    if (!token) {
      throw new BadRequestException(
        'Falta el TOKEN de Nubefact o debe volver a ingresarse. Un administrador debe registrarlo en Facturación electrónica.',
      );
    }
    return { url, token };
  }

  private async voidDocuments(
    credentials: { url: string; token: string },
    docs: CpeProviderVoidedDocument[],
  ): Promise<CpeProviderSendOutput> {
    if (!docs.length) {
      throw new BadRequestException('Seleccione al menos un comprobante.');
    }
    const results: { ref: string; result: CpeProviderSendOutput }[] = [];
    for (const doc of docs) {
      const ref = `${doc.series}-${doc.number}`;
      try {
        const response = await this.call(
          credentials,
          buildNubefactAnulacion(doc),
          ref,
        );
        results.push({ ref, result: mapNubefactResult(response, new Date()) });
      } catch (e) {
        // Anulación ya registrada: se consulta su estado.
        if (
          e instanceof NubefactApiError &&
          e.code === NUBEFACT_ERROR_CODE.YA_EXISTE
        ) {
          try {
            const response = await this.call(
              credentials,
              buildNubefactConsultaAnulacion(doc),
              ref,
            );
            results.push({
              ref,
              result: mapNubefactResult(response, new Date()),
            });
          } catch (inner) {
            throw this.toHttpError(inner);
          }
          continue;
        }
        throw this.toHttpError(e);
      }
    }
    return mergeNubefactResults(results, new Date());
  }

  private async consult(
    credentials: { url: string; token: string },
    doc: { typeCode: string; series: string; number: string },
  ): Promise<CpeProviderSendOutput> {
    const response = await this.call(
      credentials,
      buildNubefactConsulta(doc),
      `${doc.series}-${doc.number}`,
    );
    return mapNubefactResult(response, new Date());
  }

  /** POST con timeout y reintentos ante errores transitorios. */
  private async call(
    credentials: { url: string; token: string },
    body: Record<string, unknown>,
    ref: string,
    retries = this.options.retries,
  ): Promise<unknown> {
    const operation = String(body.operacion);
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (attempt > 0 && this.options.retryDelayMs > 0) {
        await new Promise((r) =>
          setTimeout(r, this.options.retryDelayMs * attempt),
        );
      }
      try {
        const res = await this.transport.postJson(
          credentials.url,
          { Authorization: `Token token="${credentials.token}"` },
          body,
          this.options.timeoutMs,
        );
        const error = nubefactErrorFrom(res.body, res.status);
        if (error) {
          this.logger?.warn(
            {
              event: 'contabilidad.cpe.nubefact.error',
              operation,
              ref,
              httpStatus: res.status,
              code: error.code,
              attempt,
            },
            'Nubefact devolvió un error',
          );
          if (error.retryable && attempt < retries) {
            lastError = error;
            continue;
          }
          throw error;
        }
        this.logger?.info(
          {
            event: 'contabilidad.cpe.nubefact.ok',
            operation,
            ref,
            httpStatus: res.status,
          },
          'Respuesta de Nubefact',
        );
        return res.body;
      } catch (e) {
        if (e instanceof CpeTransportError) {
          this.logger?.warn(
            {
              event: 'contabilidad.cpe.nubefact.transport',
              operation,
              ref,
              timedOut: e.timedOut,
              attempt,
            },
            'Sin conexión con Nubefact',
          );
          lastError = e;
          if (attempt < retries) continue;
        }
        throw e;
      }
    }
    throw lastError;
  }

  private toHttpError(e: unknown): Error {
    if (e instanceof NubefactApiError) {
      return e.retryable
        ? new ServiceUnavailableException(e.message)
        : new BadRequestException(e.message);
    }
    if (e instanceof CpeTransportError) {
      return new ServiceUnavailableException(
        `No se pudo conectar con Nubefact (${e.message}). Vuelva a intentarlo.`,
      );
    }
    return e instanceof Error ? e : new Error('Error desconocido de Nubefact.');
  }
}

/** Interpreta el error de la consulta de prueba (credenciales vs. «no existe»). */
export function interpretNubefactTestError(e: unknown): CpeProviderTestResult {
  if (e instanceof NubefactApiError) {
    if (e.code === NUBEFACT_ERROR_CODE.NO_EXISTE) {
      return {
        ok: true,
        message:
          'Conexión correcta: Nubefact aceptó la RUTA y el TOKEN (consulta de prueba sin comprobante).',
      };
    }
    if (e.isAuthError) return { ok: false, message: e.message };
    if (
      e.code === NUBEFACT_ERROR_CODE.CUENTA_SUSPENDIDA ||
      e.code === NUBEFACT_ERROR_CODE.CUENTA_SUSPENDIDA_PAGO
    ) {
      return { ok: false, message: e.message };
    }
    if (
      e.code === NUBEFACT_ERROR_CODE.FORMATO_INVALIDO ||
      e.code === NUBEFACT_ERROR_CODE.OPERACION_NO_COMPLETADA
    ) {
      // Pasó la autenticación aunque rechazó la consulta ficticia.
      return {
        ok: true,
        message: `Conexión correcta: Nubefact reconoció las credenciales. (${e.message})`,
      };
    }
    return { ok: false, message: e.message };
  }
  if (e instanceof CpeTransportError) {
    return {
      ok: false,
      message: `No se pudo conectar con la RUTA indicada: ${e.message} Revise la dirección y la conexión a internet del servidor.`,
    };
  }
  if (e instanceof Error) return { ok: false, message: e.message };
  return { ok: false, message: 'No se pudo probar la conexión.' };
}
