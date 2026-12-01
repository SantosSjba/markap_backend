import { z } from 'zod';
import {
  amountInput,
  dateOnlyInput,
  isProvided,
  optionalValue,
  primitiveText,
} from '../../../../../shared/presentation/validation/input-schemas';

import type {
  CreateDetraccionInput,
  CreatePerceptionInput,
  CreateRetentionInput,
  PayDetraccionInput,
} from '../../../domain/repositories/contabilidad-taxes.repository';

export class CreatePerceptionDto implements CreatePerceptionInput {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    periodId: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «periodo contable» debe ser un texto.' })
        .refine(isProvided, {
          error: 'El campo «periodo contable» es obligatorio.',
        }),
    ),
    perceptionType: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «tipo de percepción» debe ser un texto.' })
        .refine(isProvided, {
          error: 'El campo «tipo de percepción» es obligatorio.',
        }),
    ),
    customerRuc: optionalValue(
      z.string({ error: 'El campo «RUC del cliente» debe ser un texto.' }),
    ),
    customerName: optionalValue(
      z.string({ error: 'El campo «nombre del cliente» debe ser un texto.' }),
    ),
    direction: optionalValue(
      z.enum(['PRACTICED', 'SUFFERED'], {
        error:
          'El campo «dirección» debe ser PRACTICED (practicada) o SUFFERED (sufrida).',
      }),
    ),
    salesInvoiceId: optionalValue(
      z.string({ error: 'El campo «comprobante de venta» debe ser un texto.' }),
    ),
    purchaseInvoiceId: optionalValue(
      z.string({
        error: 'El campo «comprobante de compra» debe ser un texto.',
      }),
    ),
    issueDate: dateOnlyInput.refine(isProvided, {
      error: 'El campo «fecha de emisión» es obligatorio.',
    }),
    taxableBase: amountInput.refine(isProvided, {
      error: 'El campo «base imponible» es obligatorio.',
    }),
    ratePercent: optionalValue(amountInput),
    amount: optionalValue(amountInput),
    sourceType: optionalValue(
      z.enum(['CASH', 'BANK'], {
        error: 'El campo «origen de fondos» no es una opción permitida.',
      }),
    ),
    cashBoxId: optionalValue(
      z.string({ error: 'El campo «caja» debe ser un texto.' }),
    ),
    bankAccountId: optionalValue(
      z.string({ error: 'El campo «cuenta bancaria» debe ser un texto.' }),
    ),
    description: optionalValue(
      z.string({ error: 'El campo «descripción» debe ser un texto.' }),
    ),
  });

  periodId!: string;

  perceptionType!: string;

  /** PRACTICED: la empresa es agente (venta, Dr 1212 / Cr 40113). SUFFERED: el proveedor percibió (compra, Dr 40113 / Cr 421). */
  direction?: 'PRACTICED' | 'SUFFERED';

  /** Se toman del comprobante vinculado si se omiten. */
  customerRuc?: string | null;

  customerName?: string | null;

  /** Obligatorio si es practicada. */
  salesInvoiceId?: string | null;

  /** Obligatorio si es sufrida. */
  purchaseInvoiceId?: string | null;

  issueDate!: string;

  taxableBase!: number | string;

  ratePercent?: number | string;

  amount?: number | string;

  /** @deprecated La percepción ya no genera movimiento de caja: se cobra con el comprobante. */
  sourceType?: 'CASH' | 'BANK' | null;

  cashBoxId?: string | null;

  bankAccountId?: string | null;

  description?: string | null;
}

export class CreateRetentionDto implements CreateRetentionInput {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    periodId: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «periodo contable» debe ser un texto.' })
        .refine(isProvided, {
          error: 'El campo «periodo contable» es obligatorio.',
        }),
    ),
    retentionType: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «tipo de retención» debe ser un texto.' })
        .refine(isProvided, {
          error: 'El campo «tipo de retención» es obligatorio.',
        }),
    ),
    counterpartyRuc: optionalValue(
      z.string({
        error: 'El campo «RUC de la contraparte» debe ser un texto.',
      }),
    ),
    counterpartyName: optionalValue(
      z.string({
        error: 'El campo «nombre de la contraparte» debe ser un texto.',
      }),
    ),
    documentType: optionalValue(
      z.string({ error: 'El campo «tipo de documento» debe ser un texto.' }),
    ),
    documentSeries: optionalValue(
      z.string({ error: 'El campo «serie del documento» debe ser un texto.' }),
    ),
    documentNumber: optionalValue(
      z.string({ error: 'El campo «número de documento» debe ser un texto.' }),
    ),
    issueDate: dateOnlyInput.refine(isProvided, {
      error: 'El campo «fecha de emisión» es obligatorio.',
    }),
    taxableBase: amountInput.refine(isProvided, {
      error: 'El campo «base imponible» es obligatorio.',
    }),
    ratePercent: optionalValue(amountInput),
    amount: optionalValue(amountInput),
    purchaseInvoiceId: optionalValue(
      z.string({ error: 'El campo «factura de compra» debe ser un texto.' }),
    ),
    direction: optionalValue(
      z.enum(['PRACTICED', 'SUFFERED'], {
        error:
          'El campo «dirección» debe ser PRACTICED (practicada) o SUFFERED (sufrida).',
      }),
    ),
    salesInvoiceId: optionalValue(
      z.string({ error: 'El campo «comprobante de venta» debe ser un texto.' }),
    ),
  });

  periodId!: string;

  retentionType!: string;

  /** PRACTICED: la empresa retuvo (compra, Dr 421 / Cr 40114). SUFFERED: el cliente retuvo (venta, Dr 40114 / Cr 1212). */
  direction?: 'PRACTICED' | 'SUFFERED';

  /** Obligatorio si es sufrida. */
  salesInvoiceId?: string | null;

  /** Se toman del comprobante vinculado si se omiten. */
  counterpartyRuc?: string | null;

  counterpartyName?: string | null;

  documentType?: string | null;

  documentSeries?: string | null;

  documentNumber?: string | null;

  issueDate!: string;

  taxableBase!: number | string;

  ratePercent?: number | string;

  amount?: number | string;

  purchaseInvoiceId?: string | null;
}

export class PayDetraccionDto implements PayDetraccionInput {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    paymentDate: dateOnlyInput.refine(isProvided, {
      error: 'El campo «fecha de pago» es obligatorio.',
    }),
    description: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «descripción» debe ser un texto.' })
        .refine(isProvided, {
          error: 'El campo «descripción» es obligatorio.',
        }),
    ),
    sourceType: z
      .enum(['CASH', 'BANK'], {
        error: 'El campo «origen de fondos» no es una opción permitida.',
      })
      .refine(isProvided, {
        error: 'El campo «origen de fondos» es obligatorio.',
      }),
    cashBoxId: optionalValue(
      z.string({ error: 'El campo «caja» debe ser un texto.' }),
    ),
    bankAccountId: optionalValue(
      z.string({ error: 'El campo «cuenta bancaria» debe ser un texto.' }),
    ),
  });

  paymentDate!: string;

  description!: string;

  sourceType!: 'CASH' | 'BANK';

  cashBoxId?: string | null;

  bankAccountId?: string | null;
}

export class CreateDetraccionDto implements CreateDetraccionInput {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    periodId: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «periodo contable» debe ser un texto.' })
        .refine(isProvided, {
          error: 'El campo «periodo contable» es obligatorio.',
        }),
    ),
    direction: optionalValue(
      z.enum(['PRACTICED', 'SUFFERED'], {
        error:
          'El campo «dirección» debe ser PRACTICED (practicada) o SUFFERED (sufrida).',
      }),
    ),
    purchaseInvoiceId: optionalValue(
      z.string({ error: 'El campo «factura de compra» debe ser un texto.' }),
    ),
    salesInvoiceId: optionalValue(
      z.string({ error: 'El campo «comprobante de venta» debe ser un texto.' }),
    ),
    rateId: optionalValue(
      z.string({ error: 'El campo «tasa» debe ser un texto.' }),
    ),
    supplierRuc: optionalValue(
      z.string({ error: 'El campo «RUC del proveedor» debe ser un texto.' }),
    ),
    supplierName: optionalValue(
      z.string({ error: 'El campo «nombre del proveedor» debe ser un texto.' }),
    ),
    certificateNumber: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «número de constancia» debe ser un texto.' })
        .refine(isProvided, {
          error: 'El campo «número de constancia» es obligatorio.',
        }),
    ),
    operationDate: dateOnlyInput.refine(isProvided, {
      error: 'El campo «fecha de operación» es obligatorio.',
    }),
    baseAmount: amountInput.refine(isProvided, {
      error: 'El campo «monto base» es obligatorio.',
    }),
    ratePercent: optionalValue(amountInput),
    amount: optionalValue(amountInput),
  });

  periodId!: string;

  /** PRACTICED: compra (la empresa deposita al proveedor). SUFFERED: venta (el cliente depositó en la cuenta BN de la empresa). */
  direction?: 'PRACTICED' | 'SUFFERED';

  /** Obligatorio si es practicada. */
  purchaseInvoiceId?: string | null;

  /** Obligatorio si es sufrida. */
  salesInvoiceId?: string | null;

  rateId?: string | null;

  /** Se toman del comprobante vinculado si se omiten. */
  supplierRuc?: string | null;

  supplierName?: string | null;

  certificateNumber!: string;

  operationDate!: string;

  baseAmount!: number | string;

  ratePercent?: number | string;

  amount?: number | string;
}
