import { z } from 'zod';
import {
  booleanInput,
  isProvided,
  optionalValue,
  primitiveText,
} from '../../../../../shared/presentation/validation/input-schemas';

import type { UpsertCpeProviderConfigInput } from '../../../domain/repositories/contabilidad-cpe.repository';
import type { UpsertSolCredentialsInput } from '../../../domain/repositories/contabilidad-sol.repository';

export class UpsertSolCredentialsDto implements UpsertSolCredentialsInput {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    solUser: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «solUser» debe ser un texto.' })
        .refine(isProvided, { error: 'El campo «solUser» es obligatorio.' }),
    ),
    solPassword: optionalValue(
      z.string({ error: 'El campo «solPassword» debe ser un texto.' }),
    ),
    useSandbox: optionalValue(booleanInput),
    isActive: optionalValue(booleanInput),
  });

  solUser!: string;

  solPassword?: string | null;

  useSandbox?: boolean;

  isActive?: boolean;
}

export class UpsertCpeProviderConfigDto implements UpsertCpeProviderConfigInput {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    providerCode: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «providerCode» debe ser un texto.' })
        .refine(isProvided, {
          error: 'El campo «providerCode» es obligatorio.',
        }),
    ),
    apiBaseUrl: optionalValue(
      z.string({ error: 'El campo «apiBaseUrl» debe ser un texto.' }),
    ),
    apiToken: optionalValue(
      z.string({ error: 'El campo «apiToken» debe ser un texto.' }),
    ),
    certificateHint: optionalValue(
      z.string({ error: 'El campo «certificateHint» debe ser un texto.' }),
    ),
    useSandbox: optionalValue(booleanInput),
    isActive: optionalValue(booleanInput),
    autoEmitOnCreate: optionalValue(booleanInput),
    detractionAccount: optionalValue(
      z.string({
        error: 'El campo «cuenta de detracciones» debe ser un texto.',
      }),
    ),
  });

  providerCode!: string;

  apiBaseUrl?: string | null;

  apiToken?: string | null;

  certificateHint?: string | null;

  useSandbox?: boolean;

  isActive?: boolean;

  autoEmitOnCreate?: boolean;

  detractionAccount?: string | null;
}

/** «Probar conexión»: datos opcionales del formulario aún sin guardar. */
export class TestCpeProviderConfigDto implements Partial<UpsertCpeProviderConfigInput> {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    providerCode: optionalValue(
      z.preprocess(
        primitiveText,
        z.string({ error: 'El campo «providerCode» debe ser un texto.' }),
      ),
    ),
    apiBaseUrl: optionalValue(
      z.string({ error: 'El campo «apiBaseUrl» debe ser un texto.' }),
    ),
    apiToken: optionalValue(
      z.string({ error: 'El campo «apiToken» debe ser un texto.' }),
    ),
    useSandbox: optionalValue(booleanInput),
  });

  providerCode?: string;

  apiBaseUrl?: string | null;

  apiToken?: string | null;

  useSandbox?: boolean;
}

export class EmitSalesNoteDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    reasonCode: optionalValue(
      z.preprocess(
        primitiveText,
        z.string({ error: 'El campo «motivo» debe ser un texto.' }),
      ),
    ),
  });

  reasonCode?: string | null;
}

export class SendDailySummaryDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    issueDate: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «fecha de emisión» debe ser un texto.' })
        .refine(isProvided, {
          error: 'El campo «fecha de emisión» es obligatorio.',
        }),
    ),
  });

  issueDate!: string;
}

export class VoidSalesInvoicesDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    invoiceIds: z
      .array(z.string({ error: 'Cada comprobante debe ser un texto.' }), {
        error: 'El campo «comprobantes» debe ser una lista.',
      })
      .min(1, { error: 'Seleccione al menos un comprobante.' }),
    reason: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «motivo» debe ser un texto.' })
        .refine(isProvided, { error: 'El campo «motivo» es obligatorio.' }),
    ),
  });

  invoiceIds!: string[];

  reason!: string;
}
