import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { EntityNotFoundException } from '../../../../shared/domain/exceptions/domain.exception';
import { todayDateOnlyLima } from '../../../../shared/domain/utils/peru-date.util';
import {
  CONTABILIDAD_CPE_CREDIT_NOTE_REASON,
  CONTABILIDAD_CPE_DEBIT_NOTE_REASON,
  CONTABILIDAD_CPE_DOCUMENT_KIND,
  CONTABILIDAD_CPE_DOCUMENT_TYPE_CODE,
  CONTABILIDAD_CPE_ELECTRONIC_STATUS,
  CONTABILIDAD_CPE_PROVIDER,
  CONTABILIDAD_CPE_PROVIDER_LABELS,
  CONTABILIDAD_CPE_SOURCE_TYPE,
  CONTABILIDAD_CPE_STATUS_LABELS,
} from '../../domain/constants/contabilidad-cpe.defaults';
import type {
  ContabilidadCpeEmitResultDto,
  ContabilidadCpeProviderConfigDto,
  ContabilidadCpeRepository,
  UpsertCpeProviderConfigInput,
} from '../../domain/repositories/contabilidad-cpe.repository';
import { CONTABILIDAD_CPE_REPOSITORY } from '../../domain/repositories/contabilidad-cpe.repository';
import {
  cpeDocumentKindFromSalesType,
  cpeTypeCodeFromDocumentKind,
  hashXmlContent,
  parseVoidedDocumentsXml,
} from '../../domain/utils/contabilidad-cpe.util';
import {
  buildDailySummaryXml,
  type CpeBuildResult,
  type CpeDetraccionInfo,
  type CpeNoteDocument,
  buildVoidedDocumentsXml,
  cpeSendDeadline,
  inferCustomerDocType,
  isPastDeadline,
} from '../../domain/utils/contabilidad-cpe-ubl.util';
import type {
  CpeProviderSendOutput,
  CpeProviderStructuredDocument,
  CpeProviderVoidedDocument,
  CpeSendKind,
} from '../ports/contabilidad-cpe-provider.port';
import { ContabilidadContextService } from './contabilidad-context.service';
import { ContabilidadCpeEmitterService } from './contabilidad-cpe-emitter.service';
import { ContabilidadCpeUblService } from './contabilidad-cpe-ubl.service';
import { ContabilidadTaxParamsService } from './contabilidad-tax-params.service';

/**
 * Reglas al guardar la configuración: proveedor integrado, simulador solo en
 * pruebas y, con proveedor real, RUTA y TOKEN del ambiente elegido (Nubefact
 * entrega credenciales distintas para pruebas y producción).
 */
export function assertProviderConfigChange(input: {
  providerCode: string;
  useSandbox: boolean;
  apiBaseUrl: string | null | undefined;
  newApiToken: string | null;
  existing: ContabilidadCpeProviderConfigDto | null;
  isIntegrated: (code: string) => boolean;
  requiresCredentials: (code: string) => boolean;
}): void {
  const { providerCode, useSandbox, existing } = input;
  if (
    !Object.values(CONTABILIDAD_CPE_PROVIDER).includes(
      providerCode as (typeof CONTABILIDAD_CPE_PROVIDER)[keyof typeof CONTABILIDAD_CPE_PROVIDER],
    )
  ) {
    throw new BadRequestException('Proveedor de facturación no válido.');
  }
  if (!input.isIntegrated(providerCode)) {
    const label =
      CONTABILIDAD_CPE_PROVIDER_LABELS[providerCode] ?? providerCode;
    throw new BadRequestException(
      `El proveedor ${label} aún no está integrado. Elija «Simulado» o Nubefact.`,
    );
  }
  if (providerCode === CONTABILIDAD_CPE_PROVIDER.MOCK) {
    if (!useSandbox) {
      throw new BadRequestException(
        'El simulador de pruebas solo puede usarse en modo sandbox.',
      );
    }
    return;
  }
  if (!input.requiresCredentials(providerCode)) return;
  const url = input.apiBaseUrl?.trim() ?? '';
  if (!url) {
    throw new BadRequestException(
      'Ingrese la RUTA (URL) que entrega el proveedor para el ambiente elegido.',
    );
  }
  if (!/^https:\/\/[^\s]+$/i.test(url)) {
    throw new BadRequestException(
      'La RUTA del proveedor debe empezar con https:// y no tener espacios.',
    );
  }
  const hasNewToken = Boolean(input.newApiToken?.trim());
  const changedTarget =
    !existing ||
    existing.providerCode !== providerCode ||
    existing.useSandbox !== useSandbox;
  if (changedTarget && !hasNewToken) {
    throw new BadRequestException(
      'Al elegir el proveedor o cambiar de ambiente ingrese el TOKEN de ese ambiente: el de pruebas no sirve en producción (y viceversa).',
    );
  }
  if (
    !hasNewToken &&
    (!existing?.hasApiToken || existing.secretReentryRequired)
  ) {
    throw new BadRequestException('Ingrese el TOKEN del proveedor.');
  }
}

/** Estados que ya no admiten reenvío del mismo comprobante. */
const FINAL_STATUSES = new Set<string>([
  CONTABILIDAD_CPE_ELECTRONIC_STATUS.ACCEPTED,
  CONTABILIDAD_CPE_ELECTRONIC_STATUS.OBSERVED,
  CONTABILIDAD_CPE_ELECTRONIC_STATUS.VOIDED,
]);

@Injectable()
export class ContabilidadCpeOperationsService {
  constructor(
    private readonly context: ContabilidadContextService,
    @Inject(CONTABILIDAD_CPE_REPOSITORY)
    private readonly cpe: ContabilidadCpeRepository,
    private readonly ubl: ContabilidadCpeUblService,
    private readonly emitter: ContabilidadCpeEmitterService,
    private readonly taxParams: ContabilidadTaxParamsService,
  ) {}

  async getProviderConfig(applicationSlug?: string, legalEntityId?: string) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const entityId = await this.context.resolveLegalEntityId(
      applicationId,
      legalEntityId,
    );
    const config = await this.ensureConfig(applicationId, entityId);
    return this.configResponse(config);
  }

  async saveProviderConfig(
    applicationSlug: string | undefined,
    legalEntityId: string | undefined,
    body: UpsertCpeProviderConfigInput,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const entityId = await this.context.resolveLegalEntityId(
      applicationId,
      legalEntityId,
    );
    const providerCode =
      body.providerCode?.trim().toUpperCase() || CONTABILIDAD_CPE_PROVIDER.MOCK;
    const existing = await this.cpe.getProviderConfig(applicationId, entityId);
    const useSandbox = body.useSandbox ?? existing?.useSandbox ?? true;
    assertProviderConfigChange({
      providerCode,
      useSandbox,
      apiBaseUrl:
        body.apiBaseUrl !== undefined
          ? body.apiBaseUrl
          : (existing?.apiBaseUrl ?? null),
      newApiToken: body.apiToken ?? null,
      existing,
      isIntegrated: (code) => this.emitter.isIntegrated(code),
      requiresCredentials: (code) =>
        this.emitter.capabilitiesOf(code).requiresCredentials,
    });
    const config = await this.cpe.upsertProviderConfig(
      applicationId,
      entityId,
      {
        ...body,
        providerCode,
        useSandbox,
      },
    );
    return this.configResponse(config);
  }

  /**
   * «Probar conexión»: llamada inofensiva al proveedor con lo guardado, o con
   * los datos del formulario aún sin guardar (el token vacío usa el guardado).
   */
  async testProviderConnection(
    applicationSlug: string | undefined,
    legalEntityId: string | undefined,
    body?: Partial<UpsertCpeProviderConfigInput>,
  ): Promise<{ ok: boolean; mensaje: string; testedAt: string }> {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const entityId = await this.context.resolveLegalEntityId(
      applicationId,
      legalEntityId,
    );
    const saved = await this.ensureConfig(applicationId, entityId);
    const providerCode =
      body?.providerCode?.trim().toUpperCase() || saved.providerCode;
    const config: ContabilidadCpeProviderConfigDto = {
      ...saved,
      providerCode,
      useSandbox: body?.useSandbox ?? saved.useSandbox,
      apiBaseUrl:
        body?.apiBaseUrl !== undefined
          ? body.apiBaseUrl?.trim() || null
          : saved.apiBaseUrl,
    };
    let apiToken = body?.apiToken?.trim() || null;
    if (!apiToken && providerCode !== CONTABILIDAD_CPE_PROVIDER.MOCK) {
      apiToken = saved.hasApiToken
        ? await this.cpe.readApiToken(applicationId, entityId)
        : null;
    }
    const result = await this.emitter.testConnection(config, apiToken);
    // Solo se recuerda el resultado cuando se probó lo que está guardado.
    const testedSaved =
      providerCode === saved.providerCode &&
      config.apiBaseUrl === saved.apiBaseUrl &&
      config.useSandbox === saved.useSandbox &&
      !body?.apiToken?.trim();
    if (testedSaved) {
      await this.cpe.saveTestResult(applicationId, entityId, result);
    }
    return {
      ok: result.ok,
      mensaje: result.message,
      testedAt: new Date().toISOString(),
    };
  }

  /**
   * Envío automático al registrar la venta (si la configuración lo pide). Nunca
   * hace fallar el registro: devuelve el resultado o el error en español.
   */
  async autoEmitAfterCreate(
    applicationSlug: string | undefined,
    invoiceId: string,
  ): Promise<
    | { attempted: false }
    | { attempted: true; result: ContabilidadCpeEmitResultDto }
    | { attempted: true; error: string }
  > {
    try {
      const applicationId =
        await this.context.resolveApplicationId(applicationSlug);
      const ctx = await this.cpe.getSalesInvoiceEmitContext(
        applicationId,
        invoiceId,
      );
      if (!ctx) return { attempted: false };
      const config = await this.cpe.getProviderConfig(
        applicationId,
        ctx.legalEntityId,
      );
      if (!config?.autoEmitOnCreate || !config.isActive) {
        return { attempted: false };
      }
      const result = await this.emitSalesInvoice(
        applicationSlug,
        ctx.legalEntityId,
        invoiceId,
      );
      return { attempted: true, result };
    } catch (e) {
      return {
        attempted: true,
        error:
          e instanceof Error
            ? e.message
            : 'No se pudo enviar el comprobante al proveedor.',
      };
    }
  }

  /** «Consultar estado» de un envío pendiente (o rechazado) en el proveedor real. */
  async refreshDocumentStatus(
    applicationSlug: string | undefined,
    logId: string,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const log = await this.cpe.getLogForStatusQuery(applicationId, logId);
    if (!log)
      throw new EntityNotFoundException(
        'ContabilidadElectronicDocumentLog',
        logId,
      );
    if (
      log.isSimulated ||
      log.sunatStatus === CONTABILIDAD_CPE_ELECTRONIC_STATUS.SIMULATED
    ) {
      throw new BadRequestException(
        'Este comprobante se generó con el simulador: no se envió a SUNAT y no tiene estado que consultar.',
      );
    }
    if (!log.legalEntityId) {
      throw new BadRequestException(
        'El registro no tiene empresa emisora; no se puede consultar.',
      );
    }
    const config = await this.ensureConfig(applicationId, log.legalEntityId);
    if (log.providerCode && log.providerCode !== config.providerCode) {
      const label =
        CONTABILIDAD_CPE_PROVIDER_LABELS[log.providerCode] ?? log.providerCode;
      throw new BadRequestException(
        `Este comprobante se envió con ${label}, que ya no es el proveedor configurado.`,
      );
    }
    const apiToken =
      config.providerCode === CONTABILIDAD_CPE_PROVIDER.MOCK
        ? null
        : await this.cpe.readApiToken(applicationId, log.legalEntityId);

    const isVoided =
      log.documentKind === CONTABILIDAD_CPE_DOCUMENT_KIND.COMUNICACION_BAJA;
    const voided = isVoided
      ? parseVoidedDocumentsXml(log.xmlContent ?? '')
      : null;
    const typeCode = cpeTypeCodeFromDocumentKind(log.documentKind);
    const [series, ...rest] = log.documentRef.split('-');
    const document =
      !isVoided && typeCode && series && rest.length
        ? { typeCode, series, number: rest.join('-') }
        : null;
    if (!isVoided && !document) {
      throw new BadRequestException(
        'Este tipo de registro no admite consultar estado.',
      );
    }
    const result = await this.emitter.queryStatus({
      kind: isVoided ? 'VOIDED_DOCUMENTS' : 'DOCUMENT',
      documentRef: log.documentRef,
      document,
      voided,
      ticket: log.ticket,
      config,
      apiToken,
    });
    const accepted =
      result.sunatStatus === CONTABILIDAD_CPE_ELECTRONIC_STATUS.ACCEPTED ||
      result.sunatStatus === CONTABILIDAD_CPE_ELECTRONIC_STATUS.OBSERVED;
    const affectedInvoiceIds =
      isVoided && accepted && voided?.length
        ? await this.cpe.findInvoiceIdsByRefs(
            applicationId,
            log.legalEntityId,
            voided.map((d) => ({ series: d.series, number: d.number })),
          )
        : undefined;
    return this.cpe.updateLogStatus({
      applicationId,
      logId: log.id,
      sourceType: log.sourceType,
      sourceId: log.sourceId,
      sunatStatus: result.sunatStatus,
      sunatResponseCode: result.responseCode || null,
      sunatResponseMessage: result.responseMessage,
      cdrReference: result.cdrReference,
      acceptedAt: result.acceptedAt,
      ticket: result.ticket,
      artifacts: this.artifactsOf(config.providerCode, result),
      affectedInvoiceIds,
      affectedInvoiceStatus: affectedInvoiceIds?.length
        ? CONTABILIDAD_CPE_ELECTRONIC_STATUS.VOIDED
        : undefined,
    });
  }

  /** API estable para la oleada 2: emite una factura/boleta de venta. */
  async emitSalesInvoice(
    applicationSlug: string | undefined,
    legalEntityId: string | undefined,
    invoiceId: string,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const ctx = await this.cpe.getSalesInvoiceEmitContext(
      applicationId,
      invoiceId,
    );
    if (!ctx)
      throw new EntityNotFoundException('ContabilidadSalesInvoice', invoiceId);

    const resolvedEntityId = await this.context.resolveLegalEntityId(
      applicationId,
      legalEntityId,
    );
    if (ctx.legalEntityId !== resolvedEntityId) {
      throw new BadRequestException(
        'El comprobante no pertenece a la entidad legal activa.',
      );
    }
    if (FINAL_STATUSES.has(ctx.currentElectronicStatus)) {
      throw new BadRequestException(
        `El comprobante ya tiene estado «${CONTABILIDAD_CPE_STATUS_LABELS[ctx.currentElectronicStatus] ?? ctx.currentElectronicStatus}» y no puede reenviarse.`,
      );
    }

    const config = await this.ensureConfig(applicationId, ctx.legalEntityId);
    const params = await this.taxParams.taxParamsAt(
      applicationId,
      ctx.issueDate,
    );
    const detraccion = this.detraccionInfo(ctx, config);
    const { xml, document } = this.ubl.buildSalesInvoiceXml(
      ctx,
      params.igv.totalPercent,
      detraccion,
    );
    const isBoleta = ctx.documentType === 'BOLETA';
    const typeCode = isBoleta
      ? CONTABILIDAD_CPE_DOCUMENT_TYPE_CODE.BOLETA
      : CONTABILIDAD_CPE_DOCUMENT_TYPE_CODE.FACTURA;
    const sendDeadline = cpeSendDeadline(
      isBoleta ? 'BOLETA' : 'FACTURA',
      ctx.issueDate,
    );

    const result = await this.send(applicationId, ctx.legalEntityId, config, {
      kind: 'DOCUMENT',
      xml,
      documentRef: ctx.fullNumber,
      fileName: `${ctx.issuerRuc}-${typeCode}-${ctx.fullNumber}`,
      document: {
        kind: 'INVOICE',
        data: document,
        exchangeRate: ctx.exchangeRate ? Number(ctx.exchangeRate) : null,
        customerEmail: ctx.customerEmail,
        notes: ctx.notes,
      },
    });

    return this.cpe.saveEmitResult({
      applicationId,
      legalEntityId: ctx.legalEntityId,
      periodId: ctx.periodId,
      sourceType: CONTABILIDAD_CPE_SOURCE_TYPE.SALES_INVOICE,
      sourceId: ctx.invoiceId,
      documentKind: cpeDocumentKindFromSalesType(ctx.documentType),
      documentRef: ctx.fullNumber,
      sunatStatus: result.sunatStatus,
      sunatResponseCode: result.responseCode,
      sunatResponseMessage: this.withDeadlineNote(
        result.responseMessage,
        sendDeadline,
      ),
      xmlHash: hashXmlContent(xml),
      xmlContent: xml,
      cdrReference: result.cdrReference,
      cdrContent: result.cdrContent,
      existingLogId: ctx.existingLogId,
      sentAt: result.sentAt,
      acceptedAt: result.acceptedAt,
      isSimulated: result.isSimulated,
      ticket: result.ticket,
      sendDeadline,
      artifacts: this.artifactsOf(config.providerCode, result),
    });
  }

  /** Emite una nota de crédito o débito de venta (una sola referencia desde 2027). */
  async emitSalesNote(
    applicationSlug: string | undefined,
    legalEntityId: string | undefined,
    noteId: string,
    kind: 'CREDIT' | 'DEBIT',
    reasonCode?: string,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const ctx = await this.cpe.getSalesNoteEmitContext(
      applicationId,
      noteId,
      kind,
    );
    if (!ctx)
      throw new EntityNotFoundException(
        kind === 'CREDIT'
          ? 'ContabilidadSalesCreditNote'
          : 'ContabilidadSalesDebitNote',
        noteId,
      );
    const resolvedEntityId = await this.context.resolveLegalEntityId(
      applicationId,
      legalEntityId,
    );
    if (ctx.legalEntityId !== resolvedEntityId) {
      throw new BadRequestException(
        'La nota no pertenece a la entidad legal activa.',
      );
    }
    const sourceType =
      kind === 'CREDIT'
        ? CONTABILIDAD_CPE_SOURCE_TYPE.SALES_CREDIT_NOTE
        : CONTABILIDAD_CPE_SOURCE_TYPE.SALES_DEBIT_NOTE;
    const existing = await this.cpe.findLogBySource(
      applicationId,
      sourceType,
      noteId,
    );
    if (existing && FINAL_STATUSES.has(existing.sunatStatus)) {
      throw new BadRequestException('La nota ya fue aceptada por SUNAT.');
    }

    const code =
      reasonCode?.trim() ||
      (kind === 'CREDIT'
        ? ctx.reference &&
          Number(ctx.reference.totalAmount) === Number(ctx.totalAmount)
          ? CONTABILIDAD_CPE_CREDIT_NOTE_REASON.ANULACION_OPERACION
          : CONTABILIDAD_CPE_CREDIT_NOTE_REASON.DISMINUCION_VALOR
        : CONTABILIDAD_CPE_DEBIT_NOTE_REASON.AUMENTO_VALOR);

    const config = await this.ensureConfig(applicationId, ctx.legalEntityId);
    const params = await this.taxParams.taxParamsAt(
      applicationId,
      ctx.issueDate,
    );
    let build: CpeBuildResult & { document: CpeNoteDocument };
    try {
      build = this.ubl.buildSalesNoteXml(ctx, params.igv.totalPercent, code);
    } catch (e) {
      throw new BadRequestException(
        e instanceof Error ? e.message : 'Nota no válida.',
      );
    }
    const typeCode =
      kind === 'CREDIT'
        ? CONTABILIDAD_CPE_DOCUMENT_TYPE_CODE.NOTA_CREDITO
        : CONTABILIDAD_CPE_DOCUMENT_TYPE_CODE.NOTA_DEBITO;
    const sendDeadline = cpeSendDeadline('NOTA', ctx.issueDate);
    const result = await this.send(applicationId, ctx.legalEntityId, config, {
      kind: 'DOCUMENT',
      xml: build.xml,
      documentRef: ctx.fullNumber,
      fileName: `${ctx.issuerRuc}-${typeCode}-${ctx.fullNumber}`,
      document: {
        kind: 'NOTE',
        data: build.document,
        exchangeRate: ctx.exchangeRate ? Number(ctx.exchangeRate) : null,
        customerEmail: ctx.customerEmail,
      },
    });
    return this.cpe.saveEmitResult({
      applicationId,
      legalEntityId: ctx.legalEntityId,
      periodId: ctx.periodId,
      sourceType,
      sourceId: ctx.noteId,
      documentKind:
        kind === 'CREDIT'
          ? CONTABILIDAD_CPE_DOCUMENT_KIND.NOTA_CREDITO
          : CONTABILIDAD_CPE_DOCUMENT_KIND.NOTA_DEBITO,
      documentRef: ctx.fullNumber,
      sunatStatus: result.sunatStatus,
      sunatResponseCode: result.responseCode,
      sunatResponseMessage: this.withDeadlineNote(
        result.responseMessage,
        sendDeadline,
      ),
      xmlHash: hashXmlContent(build.xml),
      xmlContent: build.xml,
      cdrReference: result.cdrReference,
      cdrContent: result.cdrContent,
      existingLogId: existing?.id ?? null,
      sentAt: result.sentAt,
      acceptedAt: result.acceptedAt,
      isSimulated: result.isSimulated,
      ticket: result.ticket,
      sendDeadline,
      artifacts: this.artifactsOf(config.providerCode, result),
    });
  }

  /** Resumen diario de boletas emitidas en `issueDate` (plazo: 7 días). */
  async sendDailySummary(
    applicationSlug: string | undefined,
    legalEntityId: string | undefined,
    issueDate: string,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const entityId = await this.context.resolveLegalEntityId(
      applicationId,
      legalEntityId,
    );
    const summaryConfig = await this.ensureConfig(applicationId, entityId);
    if (
      !this.emitter.capabilitiesOf(summaryConfig.providerCode).usesDailySummary
    ) {
      throw new BadRequestException(
        'Con el proveedor configurado las boletas se envían una por una al emitirlas (el proveedor arma el resumen diario). No es necesario enviarlo desde MARKAP.',
      );
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(issueDate ?? '')) {
      throw new BadRequestException(
        'Indique la fecha de las boletas (AAAA-MM-DD).',
      );
    }
    const today = todayDateOnlyLima();
    const deadline = cpeSendDeadline('RESUMEN_DIARIO', issueDate);
    if (isPastDeadline(deadline, today)) {
      throw new BadRequestException(
        `El plazo para enviar el resumen diario de las boletas del ${issueDate} venció el ${deadline}.`,
      );
    }
    const issuer = await this.cpe.getIssuer(applicationId, entityId);
    if (!issuer) throw new EntityNotFoundException('LegalEntity', entityId);
    const rows = await this.cpe.listBoletasForSummary(
      applicationId,
      entityId,
      issueDate,
    );
    if (!rows.length) {
      throw new BadRequestException('No hay boletas emitidas en esa fecha.');
    }
    const correlative =
      (await this.cpe.countBatchesOn(
        applicationId,
        CONTABILIDAD_CPE_DOCUMENT_KIND.RESUMEN_DIARIO,
        today,
      )) + 1;
    const { xml, documentId } = buildDailySummaryXml({
      issuer: {
        docType: '6',
        docNumber: issuer.ruc,
        name: issuer.legalName,
      },
      referenceDate: issueDate,
      issueDate: today,
      correlative,
      lines: rows.map((r) => {
        const base = Number(r.taxableBase);
        return {
          typeCode: CONTABILIDAD_CPE_DOCUMENT_TYPE_CODE.BOLETA,
          series: r.series,
          number: r.number,
          customer: {
            docType: inferCustomerDocType(r.customerRuc, r.customerDocType),
            docNumber: r.customerRuc,
            name: '',
          },
          currencyCode: r.currencyCode,
          statusCode: r.status === 'CANCELLED' ? '3' : '1',
          taxableAmount: r.taxAffectation === 'TAXABLE' ? base : 0,
          exemptAmount: r.taxAffectation === 'EXEMPT' ? base : 0,
          nonTaxableAmount: r.taxAffectation === 'NON_TAXABLE' ? base : 0,
          igvAmount: Number(r.igvAmount),
          totalAmount: Number(r.totalAmount),
        };
      }),
    });
    return this.sendBatch(applicationId, entityId, issuer.ruc, {
      kind: 'DAILY_SUMMARY',
      xml,
      documentId,
      documentKind: CONTABILIDAD_CPE_DOCUMENT_KIND.RESUMEN_DIARIO,
      sourceType: CONTABILIDAD_CPE_SOURCE_TYPE.DAILY_SUMMARY,
      sourceId: `${entityId}:${issueDate}`,
      sendDeadline: deadline,
    });
  }

  /**
   * Comunicación de baja de facturas (plazo: 7 días desde la emisión). Vencido
   * el plazo, la anulación debe hacerse con nota de crédito.
   */
  async voidInvoices(
    applicationSlug: string | undefined,
    legalEntityId: string | undefined,
    invoiceIds: string[],
    reason: string,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const entityId = await this.context.resolveLegalEntityId(
      applicationId,
      legalEntityId,
    );
    if (!invoiceIds?.length) {
      throw new BadRequestException('Seleccione al menos un comprobante.');
    }
    if (!reason?.trim()) {
      throw new BadRequestException('Indique el motivo de la baja.');
    }
    const candidates = await this.cpe.listVoidCandidates(
      applicationId,
      invoiceIds,
    );
    if (candidates.length !== new Set(invoiceIds).size) {
      throw new BadRequestException('Algún comprobante no existe.');
    }
    const voidConfig = await this.ensureConfig(applicationId, entityId);
    const voidsBoletas = this.emitter.capabilitiesOf(
      voidConfig.providerCode,
    ).voidsBoletas;
    const today = todayDateOnlyLima();
    const referenceDates = new Set<string>();
    for (const c of candidates) {
      const ref = `${c.series}-${c.number}`;
      if (c.legalEntityId !== entityId) {
        throw new BadRequestException(
          `El comprobante ${ref} no pertenece a la entidad legal activa.`,
        );
      }
      if (c.documentType === 'BOLETA' && !voidsBoletas) {
        throw new BadRequestException(
          `La boleta ${ref} se anula en el resumen diario, no con comunicación de baja.`,
        );
      }
      if (c.electronicStatus === CONTABILIDAD_CPE_ELECTRONIC_STATUS.NONE) {
        throw new BadRequestException(
          `El comprobante ${ref} no fue emitido electrónicamente.`,
        );
      }
      if (c.electronicStatus === CONTABILIDAD_CPE_ELECTRONIC_STATUS.VOIDED) {
        throw new BadRequestException(
          `El comprobante ${ref} ya fue dado de baja.`,
        );
      }
      const deadline = cpeSendDeadline('COMUNICACION_BAJA', c.issueDate);
      if (isPastDeadline(deadline, today)) {
        throw new BadRequestException(
          `El plazo de baja de ${ref} venció el ${deadline}: emita una nota de crédito.`,
        );
      }
      referenceDates.add(c.issueDate);
    }
    if (referenceDates.size > 1) {
      throw new BadRequestException(
        'Una comunicación de baja solo agrupa comprobantes de la misma fecha de emisión.',
      );
    }
    const referenceDate = [...referenceDates][0];
    const voidedDocuments: CpeProviderVoidedDocument[] = candidates.map(
      (c) => ({
        typeCode:
          c.documentType === 'BOLETA'
            ? CONTABILIDAD_CPE_DOCUMENT_TYPE_CODE.BOLETA
            : CONTABILIDAD_CPE_DOCUMENT_TYPE_CODE.FACTURA,
        series: c.series,
        number: c.number,
        reason: reason.trim(),
      }),
    );
    const issuer = await this.cpe.getIssuer(applicationId, entityId);
    if (!issuer) throw new EntityNotFoundException('LegalEntity', entityId);
    const correlative =
      (await this.cpe.countBatchesOn(
        applicationId,
        CONTABILIDAD_CPE_DOCUMENT_KIND.COMUNICACION_BAJA,
        today,
      )) + 1;
    const { xml, documentId } = buildVoidedDocumentsXml({
      issuer: { docType: '6', docNumber: issuer.ruc, name: issuer.legalName },
      referenceDate,
      issueDate: today,
      correlative,
      documents: voidedDocuments,
    });
    return this.sendBatch(applicationId, entityId, issuer.ruc, {
      kind: 'VOIDED_DOCUMENTS',
      xml,
      documentId,
      documentKind: CONTABILIDAD_CPE_DOCUMENT_KIND.COMUNICACION_BAJA,
      sourceType: CONTABILIDAD_CPE_SOURCE_TYPE.VOIDED_DOCUMENTS,
      sourceId: documentId,
      sendDeadline: cpeSendDeadline('COMUNICACION_BAJA', referenceDate),
      affectedInvoiceIds: candidates.map((c) => c.invoiceId),
      voided: voidedDocuments,
    });
  }

  async downloadArtifact(
    applicationSlug: string | undefined,
    logId: string,
    kind: 'xml' | 'cdr',
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const artifact = await this.cpe.getDocumentArtifact(
      applicationId,
      logId,
      kind,
    );
    if (!artifact)
      throw new EntityNotFoundException(
        'ContabilidadElectronicDocumentLog',
        logId,
      );
    return artifact;
  }

  private async ensureConfig(
    applicationId: string,
    legalEntityId: string,
  ): Promise<ContabilidadCpeProviderConfigDto> {
    const config = await this.cpe.getProviderConfig(
      applicationId,
      legalEntityId,
    );
    if (config) return config;
    return this.cpe.upsertProviderConfig(applicationId, legalEntityId, {
      providerCode: CONTABILIDAD_CPE_PROVIDER.MOCK,
      useSandbox: true,
      isActive: true,
    });
  }

  private async send(
    applicationId: string,
    legalEntityId: string,
    config: ContabilidadCpeProviderConfigDto,
    input: {
      kind: CpeSendKind;
      xml: string;
      documentRef: string;
      fileName: string;
      document?: CpeProviderStructuredDocument;
      voided?: CpeProviderVoidedDocument[];
    },
  ) {
    const apiToken =
      config.providerCode === CONTABILIDAD_CPE_PROVIDER.MOCK
        ? null
        : await this.cpe.readApiToken(applicationId, legalEntityId);
    return this.emitter.send({ ...input, config, apiToken });
  }

  private async sendBatch(
    applicationId: string,
    legalEntityId: string,
    issuerRuc: string,
    input: {
      kind: CpeSendKind;
      xml: string;
      documentId: string;
      documentKind: string;
      sourceType: string;
      sourceId: string;
      sendDeadline: string;
      affectedInvoiceIds?: string[];
      voided?: CpeProviderVoidedDocument[];
    },
  ) {
    const config = await this.ensureConfig(applicationId, legalEntityId);
    const result = await this.send(applicationId, legalEntityId, config, {
      kind: input.kind,
      xml: input.xml,
      documentRef: input.documentId,
      fileName: `${issuerRuc}-${input.documentId}`,
      voided: input.voided,
    });
    const accepted =
      result.sunatStatus === CONTABILIDAD_CPE_ELECTRONIC_STATUS.ACCEPTED ||
      result.sunatStatus === CONTABILIDAD_CPE_ELECTRONIC_STATUS.OBSERVED;
    return this.cpe.saveEmitResult({
      applicationId,
      legalEntityId,
      periodId: null,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      documentKind: input.documentKind,
      documentRef: input.documentId,
      sunatStatus: result.sunatStatus,
      sunatResponseCode: result.responseCode,
      sunatResponseMessage: result.responseMessage,
      xmlHash: hashXmlContent(input.xml),
      xmlContent: input.xml,
      cdrReference: result.cdrReference,
      cdrContent: result.cdrContent,
      existingLogId: null,
      sentAt: result.sentAt,
      acceptedAt: result.acceptedAt,
      isSimulated: result.isSimulated,
      ticket: result.ticket,
      sendDeadline: input.sendDeadline,
      artifacts: this.artifactsOf(config.providerCode, result),
      // Solo una baja ACEPTADA cambia el estado de la factura; la simulada no.
      affectedInvoiceIds: accepted ? input.affectedInvoiceIds : undefined,
      affectedInvoiceStatus: accepted
        ? CONTABILIDAD_CPE_ELECTRONIC_STATUS.VOIDED
        : undefined,
    });
  }

  private configResponse(config: ContabilidadCpeProviderConfigDto) {
    return {
      config,
      providerLabels: CONTABILIDAD_CPE_PROVIDER_LABELS,
      statusLabels: CONTABILIDAD_CPE_STATUS_LABELS,
      providers: this.emitter.listProviders(),
      /** true si los envíos tienen validez (proveedor real en producción). */
      isRealEmission:
        config.providerCode !== CONTABILIDAD_CPE_PROVIDER.MOCK &&
        !config.useSandbox,
    };
  }

  private artifactsOf(providerCode: string, result: CpeProviderSendOutput) {
    return {
      providerCode,
      pdfUrl: result.pdfUrl ?? null,
      xmlUrl: result.xmlUrl ?? null,
      cdrUrl: result.cdrUrl ?? null,
      qrContent: result.qrContent ?? null,
      hashCode: result.hashCode ?? null,
    };
  }

  /**
   * Detracción del comprobante (catálogo 54). Con el simulador solo se informa
   * si hay cuenta del Banco de la Nación configurada (como antes); con un
   * proveedor real siempre (Nubefact toma la cuenta de su panel).
   */
  private detraccionInfo(
    ctx: {
      detraccion: {
        sunatCode: string;
        ratePercent: string;
        amount: string;
      } | null;
    },
    config: ContabilidadCpeProviderConfigDto,
  ): CpeDetraccionInfo | null {
    if (!ctx.detraccion) return null;
    const account = config.detractionAccount?.trim() ?? '';
    if (config.providerCode === CONTABILIDAD_CPE_PROVIDER.MOCK && !account) {
      return null;
    }
    return {
      goodsServiceCode: ctx.detraccion.sunatCode,
      ratePercent: Number(ctx.detraccion.ratePercent),
      amountPen: Number(ctx.detraccion.amount),
      bankAccount: account,
    };
  }

  private withDeadlineNote(message: string, deadline: string): string {
    const today = todayDateOnlyLima();
    return isPastDeadline(deadline, today)
      ? `${message} Atención: el plazo de envío venció el ${deadline}.`
      : message;
  }
}
