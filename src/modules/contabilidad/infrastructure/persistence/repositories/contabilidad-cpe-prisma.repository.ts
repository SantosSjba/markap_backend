import { Injectable } from '@nestjs/common';
import {
  formatDateOnly,
  parseDateOnly,
} from '../../../../../shared/domain/utils/peru-date.util';
import { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import {
  CONTABILIDAD_CPE_SOURCE_TYPE,
  CONTABILIDAD_CPE_STATUS_LABELS,
} from '../../../domain/constants/contabilidad-cpe.defaults';
import { CONTABILIDAD_SALES_STATUS } from '../../../domain/constants/contabilidad-sales.defaults';
import { CONTABILIDAD_WITHHOLDING_DIRECTION } from '../../../domain/constants/contabilidad-taxes.defaults';
import type {
  ContabilidadCpeDocumentArtifactDto,
  ContabilidadCpeEmitResultDto,
  ContabilidadCpeProviderConfigDto,
  ContabilidadCpeRepository,
  CpeBoletaSummaryRow,
  CpeIssuerInfo,
  CpeLogForStatusQuery,
  CpeProviderArtifacts,
  CpeSalesInvoiceEmitContext,
  CpeSalesNoteEmitContext,
  CpeVoidCandidate,
  UpsertCpeProviderConfigInput,
} from '../../../domain/repositories/contabilidad-cpe.repository';
import {
  CONTABILIDAD_SECRET_MASK,
  decryptSecret,
  encryptSecret,
  isEncryptedSecret,
  requireSecretsKey,
} from '../../security/contabilidad-secret-cipher';

function mapProviderConfig(row: {
  id: string;
  legalEntityId: string;
  providerCode: string;
  apiBaseUrl: string | null;
  apiTokenHint: string | null;
  apiTokenEnc: string | null;
  secretReentryRequired: boolean;
  certificateHint: string | null;
  useSandbox: boolean;
  isActive: boolean;
  autoEmitOnCreate: boolean;
  detractionAccount: string | null;
  lastTestAt: Date | null;
  lastTestOk: boolean | null;
  lastTestMessage: string | null;
  updatedAt: Date;
  legalEntity: { code: string; ruc: string };
}): ContabilidadCpeProviderConfigDto {
  return {
    id: row.id,
    legalEntityId: row.legalEntityId,
    legalEntityCode: row.legalEntity.code,
    legalEntityRuc: row.legalEntity.ruc,
    providerCode: row.providerCode,
    apiBaseUrl: row.apiBaseUrl,
    apiTokenHint: row.apiTokenEnc ? CONTABILIDAD_SECRET_MASK : null,
    hasApiToken: isEncryptedSecret(row.apiTokenEnc),
    secretReentryRequired: row.secretReentryRequired,
    certificateHint: row.certificateHint,
    useSandbox: row.useSandbox,
    isActive: row.isActive,
    autoEmitOnCreate: row.autoEmitOnCreate,
    detractionAccount: row.detractionAccount,
    lastTestAt: row.lastTestAt?.toISOString() ?? null,
    lastTestOk: row.lastTestOk,
    lastTestMessage: row.lastTestMessage,
    updatedAt: row.updatedAt.toISOString(),
  };
}

type LogRowForResult = {
  id: string;
  sourceType: string | null;
  sourceId: string | null;
  documentRef: string;
  sunatStatus: string;
  sunatResponseCode: string | null;
  sunatResponseMessage: string | null;
  xmlHash: string | null;
  cdrReference: string | null;
  isSimulated: boolean;
  sendDeadline: Date | null;
  providerCode: string | null;
  pdfUrl: string | null;
  xmlUrl: string | null;
  cdrUrl: string | null;
  ticket: string | null;
};

function mapEmitResult(log: LogRowForResult): ContabilidadCpeEmitResultDto {
  return {
    logId: log.id,
    sourceType: log.sourceType ?? '',
    sourceId: log.sourceId ?? '',
    documentRef: log.documentRef,
    sunatStatus: log.sunatStatus,
    sunatResponseCode: log.sunatResponseCode,
    sunatResponseMessage: log.sunatResponseMessage,
    xmlHash: log.xmlHash,
    cdrReference: log.cdrReference,
    electronicStatus: log.sunatStatus,
    statusLabel:
      CONTABILIDAD_CPE_STATUS_LABELS[log.sunatStatus] ?? log.sunatStatus,
    isSimulated: log.isSimulated,
    sendDeadline: log.sendDeadline ? formatDateOnly(log.sendDeadline) : null,
    providerCode: log.providerCode,
    pdfUrl: log.pdfUrl,
    xmlUrl: log.xmlUrl,
    cdrUrl: log.cdrUrl,
    ticket: log.ticket,
  };
}

function artifactData(artifacts: CpeProviderArtifacts | undefined) {
  if (!artifacts) return {};
  return {
    providerCode: artifacts.providerCode ?? undefined,
    pdfUrl: artifacts.pdfUrl ?? null,
    xmlUrl: artifacts.xmlUrl ?? null,
    cdrUrl: artifacts.cdrUrl ?? null,
    qrContent: artifacts.qrContent ?? null,
    hashCode: artifacts.hashCode ?? null,
  };
}

@Injectable()
export class ContabilidadCpePrismaRepository implements ContabilidadCpeRepository {
  constructor(private readonly prisma: PrismaService) {}

  async getProviderConfig(
    applicationId: string,
    legalEntityId: string,
  ): Promise<ContabilidadCpeProviderConfigDto | null> {
    const row = await this.prisma.contabilidadCpeProviderConfig.findFirst({
      where: { applicationId, legalEntityId },
      include: { legalEntity: { select: { code: true, ruc: true } } },
    });
    return row ? mapProviderConfig(row) : null;
  }

  async upsertProviderConfig(
    applicationId: string,
    legalEntityId: string,
    input: UpsertCpeProviderConfigInput,
  ): Promise<ContabilidadCpeProviderConfigDto> {
    const existing = await this.prisma.contabilidadCpeProviderConfig.findFirst({
      where: { applicationId, legalEntityId },
    });

    const tokenData =
      input.apiToken !== undefined
        ? input.apiToken?.trim()
          ? {
              apiTokenHint: CONTABILIDAD_SECRET_MASK,
              // Sin CONTABILIDAD_SECRETS_KEY no se guarda (error 422 en español).
              apiTokenEnc: encryptSecret(
                input.apiToken.trim(),
                requireSecretsKey(),
              ),
              secretReentryRequired: false,
            }
          : {
              apiTokenHint: null,
              apiTokenEnc: null,
              secretReentryRequired: false,
            }
        : {};

    const row = existing
      ? await this.prisma.contabilidadCpeProviderConfig.update({
          where: { id: existing.id },
          data: {
            providerCode: input.providerCode?.trim() || existing.providerCode,
            apiBaseUrl:
              input.apiBaseUrl !== undefined
                ? input.apiBaseUrl?.trim() || null
                : undefined,
            certificateHint:
              input.certificateHint !== undefined
                ? input.certificateHint?.trim() || null
                : undefined,
            useSandbox: input.useSandbox ?? undefined,
            isActive: input.isActive ?? undefined,
            autoEmitOnCreate: input.autoEmitOnCreate ?? undefined,
            detractionAccount:
              input.detractionAccount !== undefined
                ? input.detractionAccount?.trim() || null
                : undefined,
            ...tokenData,
          },
          include: { legalEntity: { select: { code: true, ruc: true } } },
        })
      : await this.prisma.contabilidadCpeProviderConfig.create({
          data: {
            applicationId,
            legalEntityId,
            providerCode: input.providerCode?.trim() || 'MOCK',
            apiBaseUrl: input.apiBaseUrl?.trim() || null,
            certificateHint: input.certificateHint?.trim() || null,
            useSandbox: input.useSandbox ?? true,
            isActive: input.isActive ?? true,
            autoEmitOnCreate: input.autoEmitOnCreate ?? false,
            detractionAccount: input.detractionAccount?.trim() || null,
            ...tokenData,
          },
          include: { legalEntity: { select: { code: true, ruc: true } } },
        });

    return mapProviderConfig(row);
  }

  async getSalesInvoiceEmitContext(
    applicationId: string,
    invoiceId: string,
  ): Promise<CpeSalesInvoiceEmitContext | null> {
    const row = await this.prisma.contabilidadSalesInvoice.findFirst({
      where: { applicationId, id: invoiceId },
      include: {
        customer: {
          select: {
            ruc: true,
            businessName: true,
            address: true,
            identityDocType: true,
            email: true,
          },
        },
        detracciones: {
          where: {
            direction: CONTABILIDAD_WITHHOLDING_DIRECTION.SUFFERED,
            cancelledAt: null,
          },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            ratePercent: true,
            amount: true,
            rate: { select: { sunatCode: true } },
          },
        },
        period: {
          select: {
            id: true,
            legalEntityId: true,
            legalEntity: {
              select: {
                ruc: true,
                legalName: true,
                tradeName: true,
                fiscalAddress: true,
                ubigeoCode: true,
              },
            },
          },
        },
      },
    });
    if (!row || row.status === CONTABILIDAD_SALES_STATUS.CANCELLED) return null;

    const fullNumber = `${row.series}-${row.number}`;
    return {
      applicationId,
      legalEntityId: row.period.legalEntityId,
      invoiceId: row.id,
      periodId: row.periodId,
      documentType: row.documentType,
      series: row.series,
      number: row.number,
      fullNumber,
      issueDate: formatDateOnly(row.issueDate),
      taxAffectation: row.taxAffectation,
      currencyCode: row.currencyCode,
      taxableBase: row.taxableBase.toString(),
      igvAmount: row.igvAmount.toString(),
      totalAmount: row.totalAmount.toString(),
      foreignTaxableBase: row.foreignTaxableBase?.toString() ?? null,
      exchangeRate: row.exchangeRate?.toString() ?? null,
      customerEmail: row.customer.email ?? null,
      detraccion:
        row.detracciones[0]?.rate?.sunatCode && row.detracciones[0]
          ? {
              sunatCode: row.detracciones[0].rate.sunatCode,
              ratePercent: row.detracciones[0].ratePercent.toString(),
              amount: row.detracciones[0].amount.toString(),
            }
          : null,
      customerRuc: row.customer.ruc,
      customerName: row.customer.businessName,
      customerAddress: row.customer.address,
      issuerRuc: row.period.legalEntity.ruc,
      issuerLegalName: row.period.legalEntity.legalName,
      issuerTradeName: row.period.legalEntity.tradeName,
      issuerAddress: row.period.legalEntity.fiscalAddress,
      existingLogId: row.electronicLogId,
      currentElectronicStatus: row.electronicStatus,
      dueDate: row.dueDate ? formatDateOnly(row.dueDate) : null,
      // Tipo de documento de identidad del cliente (SUNAT tabla 2).
      customerDocType: row.customer.identityDocType,
      issuerUbigeo: row.period.legalEntity.ubigeoCode || null,
      notes: row.notes,
    };
  }

  async saveEmitResult(input: {
    applicationId: string;
    legalEntityId: string;
    periodId: string | null;
    sourceType: string;
    sourceId: string;
    documentKind: string;
    documentRef: string;
    sunatStatus: string;
    sunatResponseCode: string | null;
    sunatResponseMessage: string | null;
    xmlHash: string;
    xmlContent: string;
    cdrReference: string | null;
    cdrContent: string | null;
    existingLogId: string | null;
    sentAt: Date | null;
    acceptedAt: Date | null;
    isSimulated?: boolean;
    ticket?: string | null;
    sendDeadline?: string | null;
    artifacts?: CpeProviderArtifacts;
    affectedInvoiceIds?: string[];
    affectedInvoiceStatus?: string;
  }): Promise<ContabilidadCpeEmitResultDto> {
    return this.prisma.$transaction(async (tx) => {
      const logData = {
        applicationId: input.applicationId,
        legalEntityId: input.legalEntityId,
        periodId: input.periodId,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        documentKind: input.documentKind,
        documentRef: input.documentRef,
        sunatStatus: input.sunatStatus,
        sunatResponseCode: input.sunatResponseCode,
        sunatResponseMessage: input.sunatResponseMessage,
        xmlHash: input.xmlHash,
        xmlContent: input.xmlContent,
        cdrReference: input.cdrReference,
        cdrContent: input.cdrContent,
        sentAt: input.sentAt,
        acceptedAt: input.acceptedAt,
        isSimulated: input.isSimulated ?? false,
        ticket: input.ticket ?? null,
        sendDeadline: input.sendDeadline
          ? parseDateOnly(input.sendDeadline)
          : null,
        ...artifactData(input.artifacts),
        lastCheckedAt: new Date(),
      };

      const log = input.existingLogId
        ? await tx.contabilidadElectronicDocumentLog.update({
            where: { id: input.existingLogId },
            data: logData,
          })
        : await tx.contabilidadElectronicDocumentLog.create({ data: logData });

      if (input.sourceType === CONTABILIDAD_CPE_SOURCE_TYPE.SALES_INVOICE) {
        await tx.contabilidadSalesInvoice.update({
          where: { id: input.sourceId },
          data: {
            electronicStatus: input.sunatStatus,
            electronicLogId: log.id,
          },
        });
      }

      if (input.affectedInvoiceIds?.length && input.affectedInvoiceStatus) {
        await tx.contabilidadSalesInvoice.updateMany({
          where: {
            applicationId: input.applicationId,
            id: { in: input.affectedInvoiceIds },
          },
          data: { electronicStatus: input.affectedInvoiceStatus },
        });
      }

      return mapEmitResult(log);
    });
  }

  async getSalesNoteEmitContext(
    applicationId: string,
    noteId: string,
    kind: 'CREDIT' | 'DEBIT',
  ): Promise<CpeSalesNoteEmitContext | null> {
    const include = {
      customer: {
        select: {
          ruc: true,
          businessName: true,
          address: true,
          identityDocType: true,
          email: true,
        },
      },
      invoice: {
        select: {
          id: true,
          documentType: true,
          series: true,
          number: true,
          issueDate: true,
          totalAmount: true,
          taxAffectation: true,
          currencyCode: true,
        },
      },
      period: {
        select: {
          legalEntityId: true,
          legalEntity: {
            select: {
              ruc: true,
              legalName: true,
              tradeName: true,
              fiscalAddress: true,
              ubigeoCode: true,
            },
          },
        },
      },
    } as const;
    const row =
      kind === 'CREDIT'
        ? await this.prisma.contabilidadSalesCreditNote.findFirst({
            where: { applicationId, id: noteId },
            include,
          })
        : await this.prisma.contabilidadSalesDebitNote.findFirst({
            where: { applicationId, id: noteId },
            include,
          });
    if (!row || row.status === 'CANCELLED') return null;
    const sourceType =
      kind === 'CREDIT'
        ? CONTABILIDAD_CPE_SOURCE_TYPE.SALES_CREDIT_NOTE
        : CONTABILIDAD_CPE_SOURCE_TYPE.SALES_DEBIT_NOTE;
    const existing = await this.findLogBySource(
      applicationId,
      sourceType,
      row.id,
    );
    const entity = row.period.legalEntity;
    return {
      applicationId,
      legalEntityId: row.period.legalEntityId,
      noteId: row.id,
      kind,
      periodId: row.periodId,
      series: row.series,
      number: row.number,
      fullNumber: `${row.series}-${row.number}`,
      issueDate: formatDateOnly(row.issueDate),
      currencyCode: row.invoice?.currencyCode ?? 'PEN',
      taxableBase: row.taxableBase.toString(),
      igvAmount: row.igvAmount.toString(),
      totalAmount: row.totalAmount.toString(),
      reason: row.reason,
      exchangeRate: row.exchangeRate?.toString() ?? null,
      foreignTotalAmount: row.foreignTotalAmount?.toString() ?? null,
      customerEmail: row.customer.email ?? null,
      customerRuc: row.customer.ruc,
      customerName: row.customer.businessName,
      customerAddress: row.customer.address,
      customerDocType: row.customer.identityDocType,
      issuerRuc: entity.ruc,
      issuerLegalName: entity.legalName,
      issuerTradeName: entity.tradeName,
      issuerAddress: entity.fiscalAddress,
      issuerUbigeo: entity.ubigeoCode || null,
      reference: row.invoice
        ? {
            invoiceId: row.invoice.id,
            documentType: row.invoice.documentType,
            series: row.invoice.series,
            number: row.invoice.number,
            issueDate: formatDateOnly(row.invoice.issueDate),
            totalAmount: row.invoice.totalAmount.toString(),
            taxAffectation: row.invoice.taxAffectation,
          }
        : null,
      existingLogId: existing?.id ?? null,
    };
  }

  async findLogBySource(
    applicationId: string,
    sourceType: string,
    sourceId: string,
  ): Promise<{ id: string; sunatStatus: string } | null> {
    const row = await this.prisma.contabilidadElectronicDocumentLog.findFirst({
      where: { applicationId, sourceType, sourceId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, sunatStatus: true },
    });
    return row ?? null;
  }

  async getIssuer(
    applicationId: string,
    legalEntityId: string,
  ): Promise<CpeIssuerInfo | null> {
    const row = await this.prisma.contabilidadLegalEntity.findFirst({
      where: { applicationId, id: legalEntityId },
    });
    if (!row) return null;
    return {
      legalEntityId: row.id,
      ruc: row.ruc,
      legalName: row.legalName,
      tradeName: row.tradeName,
      address: row.fiscalAddress,
      ubigeo: row.ubigeoCode || null,
    };
  }

  async listBoletasForSummary(
    applicationId: string,
    legalEntityId: string,
    issueDate: string,
  ): Promise<CpeBoletaSummaryRow[]> {
    const rows = await this.prisma.contabilidadSalesInvoice.findMany({
      where: {
        applicationId,
        documentType: 'BOLETA',
        issueDate: parseDateOnly(issueDate),
        period: { legalEntityId },
      },
      include: { customer: { select: { ruc: true, identityDocType: true } } },
      orderBy: [{ series: 'asc' }, { number: 'asc' }],
    });
    return rows.map((row) => ({
      invoiceId: row.id,
      series: row.series,
      number: row.number,
      currencyCode: row.currencyCode,
      taxAffectation: row.taxAffectation,
      taxableBase: row.taxableBase.toString(),
      igvAmount: row.igvAmount.toString(),
      totalAmount: row.totalAmount.toString(),
      customerRuc: row.customer.ruc,
      customerDocType: row.customer.identityDocType,
      status: row.status,
    }));
  }

  async listVoidCandidates(
    applicationId: string,
    invoiceIds: string[],
  ): Promise<CpeVoidCandidate[]> {
    const rows = await this.prisma.contabilidadSalesInvoice.findMany({
      where: { applicationId, id: { in: invoiceIds } },
      include: { period: { select: { legalEntityId: true } } },
    });
    return rows.map((row) => ({
      invoiceId: row.id,
      legalEntityId: row.period.legalEntityId,
      documentType: row.documentType,
      series: row.series,
      number: row.number,
      issueDate: formatDateOnly(row.issueDate),
      electronicStatus: row.electronicStatus,
      status: row.status,
    }));
  }

  async countBatchesOn(
    applicationId: string,
    documentKind: string,
    generationDate: string,
  ): Promise<number> {
    return this.prisma.contabilidadElectronicDocumentLog.count({
      where: {
        applicationId,
        documentKind,
        documentRef: { contains: generationDate.replace(/-/g, '') },
      },
    });
  }

  async readApiToken(
    applicationId: string,
    legalEntityId: string,
  ): Promise<string | null> {
    const row = await this.prisma.contabilidadCpeProviderConfig.findFirst({
      where: { applicationId, legalEntityId },
      select: { apiTokenEnc: true },
    });
    if (!row?.apiTokenEnc) return null;
    return decryptSecret(row.apiTokenEnc, requireSecretsKey());
  }

  async getLogForStatusQuery(
    applicationId: string,
    logId: string,
  ): Promise<CpeLogForStatusQuery | null> {
    const row = await this.prisma.contabilidadElectronicDocumentLog.findFirst({
      where: { applicationId, id: logId },
    });
    if (!row) return null;
    return {
      id: row.id,
      legalEntityId: row.legalEntityId,
      sourceType: row.sourceType,
      sourceId: row.sourceId,
      documentKind: row.documentKind,
      documentRef: row.documentRef,
      sunatStatus: row.sunatStatus,
      ticket: row.ticket,
      xmlContent: row.xmlContent,
      providerCode: row.providerCode,
      isSimulated: row.isSimulated,
      sendDeadline: row.sendDeadline ? formatDateOnly(row.sendDeadline) : null,
    };
  }

  async updateLogStatus(input: {
    applicationId: string;
    logId: string;
    sourceType: string | null;
    sourceId: string | null;
    sunatStatus: string;
    sunatResponseCode: string | null;
    sunatResponseMessage: string | null;
    cdrReference: string | null;
    acceptedAt: Date | null;
    ticket: string | null;
    artifacts?: CpeProviderArtifacts;
    affectedInvoiceIds?: string[];
    affectedInvoiceStatus?: string;
  }): Promise<ContabilidadCpeEmitResultDto> {
    return this.prisma.$transaction(async (tx) => {
      const log = await tx.contabilidadElectronicDocumentLog.update({
        where: { id: input.logId },
        data: {
          sunatStatus: input.sunatStatus,
          sunatResponseCode: input.sunatResponseCode,
          sunatResponseMessage: input.sunatResponseMessage,
          cdrReference: input.cdrReference ?? undefined,
          acceptedAt: input.acceptedAt ?? undefined,
          ticket: input.ticket ?? undefined,
          ...artifactData(input.artifacts),
          lastCheckedAt: new Date(),
        },
      });
      if (
        input.sourceType === CONTABILIDAD_CPE_SOURCE_TYPE.SALES_INVOICE &&
        input.sourceId
      ) {
        await tx.contabilidadSalesInvoice.updateMany({
          where: { applicationId: input.applicationId, id: input.sourceId },
          data: { electronicStatus: input.sunatStatus },
        });
      }
      if (input.affectedInvoiceIds?.length && input.affectedInvoiceStatus) {
        await tx.contabilidadSalesInvoice.updateMany({
          where: {
            applicationId: input.applicationId,
            id: { in: input.affectedInvoiceIds },
          },
          data: { electronicStatus: input.affectedInvoiceStatus },
        });
      }
      return mapEmitResult(log);
    });
  }

  async findInvoiceIdsByRefs(
    applicationId: string,
    legalEntityId: string,
    refs: { series: string; number: string }[],
  ): Promise<string[]> {
    if (!refs.length) return [];
    const rows = await this.prisma.contabilidadSalesInvoice.findMany({
      where: {
        applicationId,
        period: { legalEntityId },
        OR: refs.map((r) => ({ series: r.series, number: r.number })),
      },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  async saveTestResult(
    applicationId: string,
    legalEntityId: string,
    result: { ok: boolean; message: string },
  ): Promise<void> {
    await this.prisma.contabilidadCpeProviderConfig.updateMany({
      where: { applicationId, legalEntityId },
      data: {
        lastTestAt: new Date(),
        lastTestOk: result.ok,
        lastTestMessage: result.message.slice(0, 500),
      },
    });
  }

  async getDocumentArtifact(
    applicationId: string,
    logId: string,
    kind: 'xml' | 'cdr',
  ): Promise<ContabilidadCpeDocumentArtifactDto | null> {
    const row = await this.prisma.contabilidadElectronicDocumentLog.findFirst({
      where: { applicationId, id: logId },
    });
    if (!row) return null;

    const content = kind === 'xml' ? row.xmlContent : row.cdrContent;
    if (!content) return null;

    const safeRef = row.documentRef.replace(/[^a-zA-Z0-9-]/g, '_');

    return {
      logId: row.id,
      documentRef: row.documentRef,
      contentType: 'application/xml',
      filename: kind === 'xml' ? `${safeRef}.xml` : `${safeRef}-CDR.xml`,
      content,
    };
  }
}
