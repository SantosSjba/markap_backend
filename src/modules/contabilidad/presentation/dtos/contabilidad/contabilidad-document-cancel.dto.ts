import { z } from 'zod';
import {
  dateOnlyInput,
  isProvided,
  optionalValue,
  primitiveText,
} from '../../../../../shared/presentation/validation/input-schemas';

/** Anulación de un documento (nota, cobro, pago, movimiento, transferencia). */
export class CancelDocumentDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    reason: z.preprocess(
      primitiveText,
      z
        .string({ error: 'El campo «motivo» debe ser un texto.' })
        .refine(isProvided, { error: 'El campo «motivo» es obligatorio.' })
        .refine((value) => value.trim().length >= 5, {
          error: 'El motivo debe tener al menos 5 caracteres.',
        }),
    ),
    reversalDate: optionalValue(dateOnlyInput),
  });

  reason!: string;

  /** Fecha del asiento de reversión (AAAA-MM-DD); por defecto la del documento si su periodo está abierto. */
  reversalDate?: string | null;
}

/** Anulación con motivo opcional (comprobantes: se mantiene compatible sin cuerpo). */
export class OptionalCancelDocumentDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    reason: optionalValue(
      z.string({ error: 'El campo «motivo» debe ser un texto.' }),
    ),
    reversalDate: optionalValue(dateOnlyInput),
  });

  reason?: string | null;

  reversalDate?: string | null;
}
