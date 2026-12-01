import { Injectable } from '@nestjs/common';
import { CONTABILIDAD_CPE_DOCUMENT_TYPE_CODE } from '../../domain/constants/contabilidad-cpe.defaults';
import type {
  CpeSalesInvoiceEmitContext,
  CpeSalesNoteEmitContext,
} from '../../domain/repositories/contabilidad-cpe.repository';
import {
  buildInvoiceUbl,
  buildNoteUbl,
  computeCpeTotals,
  inferCustomerDocType,
  type CpeBuildResult,
  type CpeDetraccionInfo,
  type CpeInvoiceDocument,
  type CpeLine,
  type CpeNoteDocument,
  type CpeParty,
} from '../../domain/utils/contabilidad-cpe-ubl.util';
import { roundPenAmount } from '../../domain/utils/contabilidad-journal-amounts';

export interface CpeUblInvoicePayload {
  invoiceTypeCode: string;
  documentRef: string;
  issueDate: string;
  currencyCode: string;
  issuerRuc: string;
  issuerLegalName: string;
  customerDocType: string;
  customerRuc: string;
  customerName: string;
  taxableBase: string;
  igvAmount: string;
  totalAmount: string;
  taxAffectation: string;
  igvPercent: number;
  operationType: string;
}

function issuerParty(ctx: {
  issuerRuc: string;
  issuerLegalName: string;
  issuerTradeName: string | null;
  issuerAddress: string;
  issuerUbigeo: string | null;
}): CpeParty {
  return {
    docType: '6',
    docNumber: ctx.issuerRuc,
    name: ctx.issuerLegalName,
    tradeName: ctx.issuerTradeName,
    address: ctx.issuerAddress,
    ubigeo: ctx.issuerUbigeo,
  };
}

/** Línea única que representa el comprobante (los comprobantes contables no tienen ítems). */
function singleLine(
  description: string,
  base: number,
  affectation: string,
): CpeLine {
  return {
    description,
    quantity: 1,
    unitCode: 'ZZ',
    unitValue: roundPenAmount(base),
    affectation,
  };
}

@Injectable()
export class ContabilidadCpeUblService {
  /**
   * XML UBL 2.1 de factura/boleta. `igvPercent` es la tasa total (IGV + IPM)
   * vigente a la fecha de emisión (taxParamsAt), informada como tributo 1000.
   */
  buildSalesInvoiceXml(
    ctx: CpeSalesInvoiceEmitContext,
    igvPercent: number,
    detraccion?: CpeDetraccionInfo | null,
  ): CpeUblInvoicePayload & {
    xml: string;
    build: CpeBuildResult;
    document: CpeInvoiceDocument;
  } {
    const typeCode =
      ctx.documentType === 'BOLETA'
        ? CONTABILIDAD_CPE_DOCUMENT_TYPE_CODE.BOLETA
        : CONTABILIDAD_CPE_DOCUMENT_TYPE_CODE.FACTURA;
    const customerDocType = inferCustomerDocType(
      ctx.customerRuc,
      ctx.customerDocType,
    );
    const base =
      ctx.currencyCode !== 'PEN' && ctx.foreignTaxableBase
        ? Number(ctx.foreignTaxableBase)
        : Number(ctx.taxableBase);
    const lines = [
      singleLine(
        ctx.notes?.trim() || `Venta según comprobante ${ctx.fullNumber}`,
        base,
        ctx.taxAffectation,
      ),
    ];
    // Forma de pago: crédito con una cuota (neto de detracción) cuando el
    // vencimiento es posterior a la emisión; si no, contado.
    const totals = computeCpeTotals(lines, igvPercent);
    const installments =
      ctx.dueDate && ctx.dueDate > ctx.issueDate
        ? [
            {
              amount: roundPenAmount(
                totals.totalAmount -
                  (detraccion && ctx.currencyCode === 'PEN'
                    ? detraccion.amountPen
                    : 0),
              ),
              dueDate: ctx.dueDate,
            },
          ]
        : [];
    const document: CpeInvoiceDocument = {
      typeCode,
      series: ctx.series,
      number: ctx.number,
      issueDate: ctx.issueDate,
      dueDate: ctx.dueDate,
      currencyCode: ctx.currencyCode,
      issuer: issuerParty(ctx),
      customer: {
        docType: customerDocType,
        docNumber: ctx.customerRuc,
        name: ctx.customerName,
        address: ctx.customerAddress,
      },
      lines,
      igvPercent,
      detraccion: detraccion ?? null,
      installments,
    };
    const finalBuild = buildInvoiceUbl(document);
    return {
      invoiceTypeCode: typeCode,
      documentRef: ctx.fullNumber,
      issueDate: ctx.issueDate,
      currencyCode: ctx.currencyCode,
      issuerRuc: ctx.issuerRuc,
      issuerLegalName: ctx.issuerLegalName,
      customerDocType,
      customerRuc: ctx.customerRuc,
      customerName: ctx.customerName,
      taxableBase: finalBuild.totals.lineExtension.toFixed(2),
      igvAmount: finalBuild.totals.igvAmount.toFixed(2),
      totalAmount: finalBuild.totals.totalAmount.toFixed(2),
      taxAffectation: ctx.taxAffectation,
      igvPercent,
      operationType: finalBuild.operationType,
      xml: finalBuild.xml,
      build: finalBuild,
      document,
    };
  }

  /** XML UBL 2.1 de nota de crédito/débito (una sola referencia desde 2027). */
  buildSalesNoteXml(
    ctx: CpeSalesNoteEmitContext,
    igvPercent: number,
    reasonCode: string,
  ): CpeBuildResult & { document: CpeNoteDocument } {
    if (!ctx.reference) {
      throw new Error(
        'La nota no está vinculada a un comprobante: indique el comprobante que modifica.',
      );
    }
    const referenceTypeCode =
      ctx.reference.documentType === 'BOLETA'
        ? CONTABILIDAD_CPE_DOCUMENT_TYPE_CODE.BOLETA
        : CONTABILIDAD_CPE_DOCUMENT_TYPE_CODE.FACTURA;
    const reasonDescription =
      ctx.reason?.trim() ||
      (ctx.kind === 'CREDIT' ? 'Nota de crédito' : 'Nota de débito');
    // En moneda extranjera la base sale del total en esa moneda.
    const base =
      ctx.currencyCode !== 'PEN' && ctx.foreignTotalAmount
        ? ctx.reference.taxAffectation === 'TAXABLE'
          ? roundPenAmount(
              Number(ctx.foreignTotalAmount) / (1 + igvPercent / 100),
            )
          : Number(ctx.foreignTotalAmount)
        : Number(ctx.taxableBase);
    const document: CpeNoteDocument = {
      kind: ctx.kind,
      series: ctx.series,
      number: ctx.number,
      issueDate: ctx.issueDate,
      currencyCode: ctx.currencyCode,
      issuer: issuerParty(ctx),
      customer: {
        docType: inferCustomerDocType(ctx.customerRuc, ctx.customerDocType),
        docNumber: ctx.customerRuc,
        name: ctx.customerName,
        address: ctx.customerAddress,
      },
      lines: [
        singleLine(
          reasonDescription,
          base,
          // La afectación se hereda del comprobante modificado.
          ctx.reference.taxAffectation,
        ),
      ],
      igvPercent,
      reasonCode,
      reasonDescription,
      references: [
        {
          typeCode: referenceTypeCode,
          series: ctx.reference.series,
          number: ctx.reference.number,
        },
      ],
    };
    return { ...buildNoteUbl(document), document };
  }
}
