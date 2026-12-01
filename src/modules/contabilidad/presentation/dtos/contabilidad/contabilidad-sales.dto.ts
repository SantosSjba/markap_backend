import { z } from 'zod';
import {
  amountInput,
  booleanInput,
  dateOnlyInput,
  isProvided,
  optionalValue,
  primitiveText,
} from '../../../../../shared/presentation/validation/input-schemas';

import type {
  CreateCustomerInput,
  CreateSalesCollectionInput,
  CreateSalesCreditNoteInput,
  CreateSalesDebitNoteInput,
  CreateSalesInvoiceInput,
  UpdateCustomerInput,
} from '../../../domain/repositories/contabilidad-sales.repository';

export class CreateSalesCollectionDto implements CreateSalesCollectionInput {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    invoiceId: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «comprobante» debe ser un texto.' })
        .refine(isProvided, {
          error: 'El campo «comprobante» es obligatorio.',
        }),
    ),
    periodId: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «periodo contable» debe ser un texto.' })
        .refine(isProvided, {
          error: 'El campo «periodo contable» es obligatorio.',
        }),
    ),
    amount: amountInput.refine(isProvided, {
      error: 'El campo «importe» es obligatorio.',
    }),
    collectionDate: dateOnlyInput.refine(isProvided, {
      error: 'El campo «fecha de cobro» es obligatorio.',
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
    exchangeRate: optionalValue(amountInput),
  });

  invoiceId!: string;

  periodId!: string;

  /** Importe en la moneda de la caja/cuenta bancaria que recibe el dinero. */
  amount!: number | string;

  /** TC del día (3 decimales); si falta se usa el publicado (compra). */
  exchangeRate?: number | string | null;

  collectionDate!: string;

  description!: string;

  sourceType!: 'CASH' | 'BANK';

  cashBoxId?: string | null;

  bankAccountId?: string | null;
}

export class CreateSalesDebitNoteDto implements CreateSalesDebitNoteInput {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    customerId: optionalValue(
      z.string({ error: 'El campo «cliente» debe ser un texto.' }),
    ),
    invoiceId: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «comprobante» debe ser un texto.' })
        .refine(isProvided, {
          error: 'El campo «comprobante que modifica» es obligatorio.',
        }),
    ),
    periodId: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «periodo contable» debe ser un texto.' })
        .refine(isProvided, {
          error: 'El campo «periodo contable» es obligatorio.',
        }),
    ),
    series: optionalValue(
      z.preprocess(
        primitiveText,
        z.string({ error: 'El campo «serie» debe ser un texto.' }),
      ),
    ),
    number: optionalValue(
      z.preprocess(
        primitiveText,
        z.string({ error: 'El campo «número» debe ser un texto.' }),
      ),
    ),
    issueDate: dateOnlyInput.refine(isProvided, {
      error: 'El campo «fecha de emisión» es obligatorio.',
    }),
    taxableBase: amountInput.refine(isProvided, {
      error: 'El campo «base imponible» es obligatorio.',
    }),
    igvAmount: optionalValue(amountInput),
    reason: optionalValue(
      z.string({ error: 'El campo «motivo» debe ser un texto.' }),
    ),
  });

  /** Se toma del comprobante; si se envía debe coincidir. */
  customerId?: string | null;

  /** Comprobante que modifica (obligatorio). */
  invoiceId!: string;

  periodId!: string;

  /** Si se omiten serie y número se asignan automáticamente (F…/B… según el comprobante). */
  series?: string | null;

  number?: string | null;

  issueDate!: string;

  /** Base en la moneda del comprobante modificado. */
  taxableBase!: number | string;

  igvAmount?: number | string;

  reason?: string | null;
}

export class CreateSalesCreditNoteDto implements CreateSalesCreditNoteInput {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    customerId: optionalValue(
      z.string({ error: 'El campo «cliente» debe ser un texto.' }),
    ),
    invoiceId: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «comprobante» debe ser un texto.' })
        .refine(isProvided, {
          error: 'El campo «comprobante que modifica» es obligatorio.',
        }),
    ),
    periodId: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «periodo contable» debe ser un texto.' })
        .refine(isProvided, {
          error: 'El campo «periodo contable» es obligatorio.',
        }),
    ),
    series: optionalValue(
      z.preprocess(
        primitiveText,
        z.string({ error: 'El campo «serie» debe ser un texto.' }),
      ),
    ),
    number: optionalValue(
      z.preprocess(
        primitiveText,
        z.string({ error: 'El campo «número» debe ser un texto.' }),
      ),
    ),
    issueDate: dateOnlyInput.refine(isProvided, {
      error: 'El campo «fecha de emisión» es obligatorio.',
    }),
    taxableBase: amountInput.refine(isProvided, {
      error: 'El campo «base imponible» es obligatorio.',
    }),
    igvAmount: optionalValue(amountInput),
    reason: optionalValue(
      z.string({ error: 'El campo «motivo» debe ser un texto.' }),
    ),
  });

  /** Se toma del comprobante; si se envía debe coincidir. */
  customerId?: string | null;

  /** Comprobante que modifica (obligatorio). */
  invoiceId!: string;

  periodId!: string;

  /** Si se omiten serie y número se asignan automáticamente (F…/B… según el comprobante). */
  series?: string | null;

  number?: string | null;

  issueDate!: string;

  /** Base en la moneda del comprobante modificado. */
  taxableBase!: number | string;

  igvAmount?: number | string;

  reason?: string | null;
}

export class CreateSalesInvoiceDto implements CreateSalesInvoiceInput {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    customerId: optionalValue(
      z.string({ error: 'El campo «cliente» debe ser un texto.' }),
    ),
    periodId: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «periodo contable» debe ser un texto.' })
        .refine(isProvided, {
          error: 'El campo «periodo contable» es obligatorio.',
        }),
    ),
    documentType: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «tipo de documento» debe ser un texto.' })
        .refine(isProvided, {
          error: 'El campo «tipo de documento» es obligatorio.',
        }),
    ),
    series: optionalValue(
      z.preprocess(
        primitiveText,
        z.string({ error: 'El campo «serie» debe ser un texto.' }),
      ),
    ),
    number: optionalValue(
      z.preprocess(
        primitiveText,
        z.string({ error: 'El campo «número» debe ser un texto.' }),
      ),
    ),
    issueDate: dateOnlyInput.refine(isProvided, {
      error: 'El campo «fecha de emisión» es obligatorio.',
    }),
    dueDate: optionalValue(dateOnlyInput),
    taxAffectation: z.preprocess(
      primitiveText,
      z
        .string({
          error: 'El campo «afectación tributaria» debe ser un texto.',
        })
        .refine(isProvided, {
          error: 'El campo «afectación tributaria» es obligatorio.',
        }),
    ),
    currencyCode: optionalValue(
      z.preprocess(
        primitiveText,
        z.string({ error: 'El campo «moneda» debe ser un texto.' }),
      ),
    ),
    exchangeRate: optionalValue(amountInput),
    foreignTaxableBase: optionalValue(amountInput),
    incomeAccountId: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «cuenta de ingreso» debe ser un texto.' })
        .refine(isProvided, {
          error: 'El campo «cuenta de ingreso» es obligatorio.',
        }),
    ),
    taxableBase: amountInput.refine(isProvided, {
      error: 'El campo «base imponible» es obligatorio.',
    }),
    igvAmount: optionalValue(amountInput),
    notes: optionalValue(
      z.string({ error: 'El campo «notas» debe ser un texto.' }),
    ),
  });

  /** Opcional en boletas menores a S/ 700 (se usa “Clientes varios”). */
  customerId?: string | null;

  periodId!: string;

  /** FACTURA, BOLETA, TICKET, OTRO o su código de la tabla 10 (01, 03, 12, 00). */
  documentType!: string;

  /** Si se omiten se asigna el siguiente correlativo de la serie configurada. */
  series?: string | null;

  number?: string | null;

  issueDate!: string;

  dueDate?: string | null;

  taxAffectation!: string;

  currencyCode?: string;

  exchangeRate?: number | string | null;

  foreignTaxableBase?: number | string | null;

  incomeAccountId!: string;

  taxableBase!: number | string;

  igvAmount?: number | string;

  notes?: string | null;
}

export class UpdateCustomerDto implements UpdateCustomerInput {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    businessName: optionalValue(
      z.preprocess(
        primitiveText,
        z.string({ error: 'El campo «razón social» debe ser un texto.' }),
      ),
    ),
    tradeName: optionalValue(
      z.string({ error: 'El campo «nombre comercial» debe ser un texto.' }),
    ),
    address: optionalValue(
      z.string({ error: 'El campo «dirección» debe ser un texto.' }),
    ),
    email: optionalValue(
      z.string({ error: 'El campo «correo» debe ser un texto.' }),
    ),
    phone: optionalValue(
      z.string({ error: 'El campo «teléfono» debe ser un texto.' }),
    ),
    isActive: optionalValue(booleanInput),
  });

  businessName?: string;

  tradeName?: string | null;

  address?: string | null;

  email?: string | null;

  phone?: string | null;

  isActive?: boolean;
}

export class CreateCustomerDto implements CreateCustomerInput {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z
    .strictObject({
      identityDocType: optionalValue(
        z.enum(['0', '1', '4', '6', '7'], {
          error:
            'El campo «tipo de documento» debe ser 0 (otros), 1 (DNI), 4 (carné de extranjería), 6 (RUC) o 7 (pasaporte).',
        }),
      ),
      documentNumber: optionalValue(
        z.preprocess(
          primitiveText,
          z.string({
            error: 'El campo «número de documento» debe ser un texto.',
          }),
        ),
      ),
      ruc: optionalValue(
        z.preprocess(
          primitiveText,
          z.string({ error: 'El campo «RUC» debe ser un texto.' }),
        ),
      ),
      businessName: z.preprocess(
        primitiveText,
        z
          .string({ error: 'El campo «razón social» debe ser un texto.' })
          .refine(isProvided, {
            error: 'El campo «razón social» es obligatorio.',
          }),
      ),
      tradeName: optionalValue(
        z.string({ error: 'El campo «nombre comercial» debe ser un texto.' }),
      ),
      address: optionalValue(
        z.string({ error: 'El campo «dirección» debe ser un texto.' }),
      ),
      email: optionalValue(
        z.string({ error: 'El campo «correo» debe ser un texto.' }),
      ),
      phone: optionalValue(
        z.string({ error: 'El campo «teléfono» debe ser un texto.' }),
      ),
    })
    .refine(
      (value: { documentNumber?: unknown; ruc?: unknown }) =>
        isProvided(value.documentNumber) || isProvided(value.ruc),
      { error: 'El campo «número de documento» es obligatorio.' },
    );

  /** Tabla 2: 0 otros, 1 DNI, 4 CE, 6 RUC, 7 pasaporte (si falta se deduce del número). */
  identityDocType?: string | null;

  documentNumber?: string | null;

  /** @deprecated Usar documentNumber. */
  ruc?: string | null;

  businessName!: string;

  tradeName?: string | null;

  address?: string | null;

  email?: string | null;

  phone?: string | null;
}
