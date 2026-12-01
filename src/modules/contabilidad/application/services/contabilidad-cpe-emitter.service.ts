import {
  BadRequestException,
  Inject,
  Injectable,
  Optional,
} from '@nestjs/common';
import { todayDateOnlyLima } from '../../../../shared/domain/utils/peru-date.util';
import {
  CONTABILIDAD_CPE_MOCK_RESPONSE_CODE,
  CONTABILIDAD_CPE_MOCK_RESPONSE_MESSAGE,
  CONTABILIDAD_CPE_PROVIDER,
  CONTABILIDAD_CPE_PROVIDER_LABELS,
} from '../../domain/constants/contabilidad-cpe.defaults';
import { escapeXml } from '../../domain/utils/contabilidad-cpe-ubl.util';
import type { ContabilidadCpeProviderConfigDto } from '../../domain/repositories/contabilidad-cpe.repository';
import {
  CONTABILIDAD_CPE_PROVIDERS,
  type ContabilidadCpeProvider,
  type CpeProviderCapabilities,
  type CpeProviderQueryInput,
  type CpeProviderSendInput,
  type CpeProviderSendOutput,
  type CpeProviderTestResult,
} from '../ports/contabilidad-cpe-provider.port';

export interface CpeProviderOption {
  code: string;
  label: string;
  capabilities: CpeProviderCapabilities;
}

const MOCK_CAPABILITIES: CpeProviderCapabilities = {
  requiresCredentials: false,
  usesDailySummary: true,
  voidsBoletas: false,
  supportsStatusQuery: false,
};

/**
 * Proveedor simulado: NO envía nada a SUNAT. Su respuesta se etiqueta como
 * «Simulado» (estado SIMULATED) y solo se permite en modo sandbox.
 */
export class ContabilidadCpeMockProvider implements ContabilidadCpeProvider {
  readonly code = CONTABILIDAD_CPE_PROVIDER.MOCK;
  readonly capabilities = MOCK_CAPABILITIES;

  send(input: CpeProviderSendInput): Promise<CpeProviderSendOutput> {
    const sentAt = new Date();
    const isBatch = input.kind !== 'DOCUMENT';
    const cdrContent = isBatch
      ? null
      : `<?xml version="1.0" encoding="UTF-8"?>
<!-- CDR SIMULADO: no es una constancia de recepción de SUNAT. -->
<ApplicationResponse xmlns="urn:oasis:names:specification:ubl:schema:xsd:ApplicationResponse-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:ResponseDate>${todayDateOnlyLima(sentAt)}</cbc:ResponseDate>
  <cbc:Note>SIMULADO</cbc:Note>
  <cac:DocumentResponse>
    <cac:Response>
      <cbc:ReferenceID>${escapeXml(input.documentRef)}</cbc:ReferenceID>
      <cbc:ResponseCode>${CONTABILIDAD_CPE_MOCK_RESPONSE_CODE}</cbc:ResponseCode>
      <cbc:Description>${escapeXml(CONTABILIDAD_CPE_MOCK_RESPONSE_MESSAGE)}</cbc:Description>
    </cac:Response>
  </cac:DocumentResponse>
</ApplicationResponse>`;
    return Promise.resolve({
      sunatStatus: 'SIMULATED',
      responseCode: CONTABILIDAD_CPE_MOCK_RESPONSE_CODE,
      responseMessage: CONTABILIDAD_CPE_MOCK_RESPONSE_MESSAGE,
      cdrReference: isBatch ? null : `SIMULADO-${input.fileName}`,
      cdrContent,
      ticket: isBatch ? `SIMULADO-${sentAt.getTime()}` : null,
      isSimulated: true,
      sentAt,
      acceptedAt: null,
      pdfUrl: null,
      xmlUrl: null,
      cdrUrl: null,
    });
  }
}

/** Selecciona el proveedor configurado y aplica las reglas de seguridad del envío. */
@Injectable()
export class ContabilidadCpeEmitterService {
  private readonly providers = new Map<string, ContabilidadCpeProvider>();

  constructor(
    @Optional()
    @Inject(CONTABILIDAD_CPE_PROVIDERS)
    providers?: ContabilidadCpeProvider[],
  ) {
    const mock = new ContabilidadCpeMockProvider();
    this.providers.set(mock.code, mock);
    for (const provider of providers ?? []) {
      this.providers.set(provider.code, provider);
    }
  }

  /** Proveedores integrados (Simulado primero) para la pantalla de configuración. */
  listProviders(): CpeProviderOption[] {
    return [...this.providers.values()].map((p) => ({
      code: p.code,
      label: CONTABILIDAD_CPE_PROVIDER_LABELS[p.code] ?? p.code,
      capabilities: p.capabilities ?? {
        requiresCredentials: true,
        usesDailySummary: true,
        voidsBoletas: false,
        supportsStatusQuery: typeof p.queryStatus === 'function',
      },
    }));
  }

  isIntegrated(code: string): boolean {
    return this.providers.has(code);
  }

  capabilitiesOf(code: string): CpeProviderCapabilities {
    return (
      this.listProviders().find((p) => p.code === code)?.capabilities ??
      MOCK_CAPABILITIES
    );
  }

  /** Reglas comunes de seguridad: activo, simulador solo en pruebas, integrado. */
  assertUsable(
    config: ContabilidadCpeProviderConfigDto,
  ): ContabilidadCpeProvider {
    if (!config.isActive) {
      throw new BadRequestException(
        'El proveedor de facturación electrónica está inactivo.',
      );
    }
    if (
      config.providerCode === CONTABILIDAD_CPE_PROVIDER.MOCK &&
      !config.useSandbox
    ) {
      throw new BadRequestException(
        'El simulador de pruebas solo puede usarse en modo sandbox. Configure un OSE/PSE real para emitir en producción.',
      );
    }
    return this.resolve(config.providerCode);
  }

  async send(input: CpeProviderSendInput): Promise<CpeProviderSendOutput> {
    const provider = this.assertUsable(input.config);
    const result = await provider.send(input);
    return result;
  }

  async queryStatus(
    input: CpeProviderQueryInput,
  ): Promise<CpeProviderSendOutput> {
    const provider = this.resolve(input.config.providerCode);
    if (!provider.queryStatus) {
      throw new BadRequestException(
        'El proveedor configurado no permite consultar el estado de los envíos.',
      );
    }
    return provider.queryStatus(input);
  }

  async testConnection(
    config: ContabilidadCpeProviderConfigDto,
    apiToken: string | null,
  ): Promise<CpeProviderTestResult> {
    if (
      config.providerCode === CONTABILIDAD_CPE_PROVIDER.MOCK &&
      !config.useSandbox
    ) {
      return {
        ok: false,
        message:
          'El simulador no puede usarse en producción. Elija Nubefact u otro OSE/PSE real.',
      };
    }
    if (!this.providers.has(config.providerCode)) {
      return {
        ok: false,
        message: `El proveedor ${CONTABILIDAD_CPE_PROVIDER_LABELS[config.providerCode] ?? config.providerCode} aún no está integrado.`,
      };
    }
    const provider = this.resolve(config.providerCode);
    if (!provider.testConnection) {
      return {
        ok: true,
        message:
          config.providerCode === CONTABILIDAD_CPE_PROVIDER.MOCK
            ? 'Simulado: no hay conexión que probar; los comprobantes no se envían a SUNAT.'
            : 'El proveedor no tiene prueba de conexión; se validará en el primer envío.',
      };
    }
    return provider.testConnection({ config, apiToken });
  }

  private resolve(providerCode: string): ContabilidadCpeProvider {
    const provider = this.providers.get(providerCode);
    if (!provider) {
      const label =
        CONTABILIDAD_CPE_PROVIDER_LABELS[providerCode] ?? providerCode;
      throw new BadRequestException(
        `El proveedor ${label} aún no está integrado. Use el simulador en modo sandbox mientras se configura el OSE/PSE.`,
      );
    }
    return provider;
  }
}
