/**
 * Transporte HTTP de los adaptadores CPE (inyectable para pruebas sin red).
 * Usa fetch nativo de Node con timeout por AbortController.
 */
export interface CpeHttpResponse {
  status: number;
  /** Cuerpo JSON (o `{ raw }` si no era JSON). */
  body: unknown;
}

export interface CpeHttpTransport {
  postJson(
    url: string,
    headers: Record<string, string>,
    body: unknown,
    timeoutMs: number,
  ): Promise<CpeHttpResponse>;
}

export const CONTABILIDAD_CPE_HTTP_TRANSPORT = Symbol(
  'CONTABILIDAD_CPE_HTTP_TRANSPORT',
);

/** Error de red o de tiempo de espera (sin respuesta HTTP). */
export class CpeTransportError extends Error {
  constructor(
    message: string,
    readonly timedOut: boolean,
  ) {
    super(message);
    this.name = 'CpeTransportError';
  }
}

export const fetchCpeHttpTransport: CpeHttpTransport = {
  async postJson(url, headers, body, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...headers,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
        redirect: 'error',
      });
      const raw = await res.text();
      let parsed: unknown;
      try {
        parsed = raw ? JSON.parse(raw) : {};
      } catch {
        parsed = { raw: raw.slice(0, 500) };
      }
      return { status: res.status, body: parsed };
    } catch (e) {
      const aborted = e instanceof Error && e.name === 'AbortError';
      throw new CpeTransportError(
        aborted
          ? `Sin respuesta después de ${Math.round(timeoutMs / 1000)} s.`
          : 'No se pudo conectar con el servidor del proveedor.',
        aborted,
      );
    } finally {
      clearTimeout(timer);
    }
  },
};
